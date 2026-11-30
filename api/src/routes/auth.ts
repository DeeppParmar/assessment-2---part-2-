import crypto from 'crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { authenticator } from 'otplib';
import { z } from 'zod';
import { config } from '../config';
import { pool, withTx } from '../db/pool';
import { AppError } from '../middleware/errorHandler';
import { requireAuth, Role } from '../middleware/auth';
import { recordAudit } from '../utils/audit';

export const authRouter = Router();

const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      error: { code: 'RATE_LIMITED', message: 'Too many login attempts, try again later', requestId: req.requestId },
    });
  },
});

function sha256(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function signAccessToken(user: { id: string; email: string; role: Role }, stepUpAt?: number): string {
  return jwt.sign({ id: user.id, email: user.email, role: user.role, stepUpAt }, config.JWT_SECRET, {
    expiresIn: '15m',
  });
}

async function issueRefreshToken(userId: string): Promise<string> {
  const raw = crypto.randomBytes(48).toString('hex');
  const hash = sha256(raw);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await pool.query('INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)', [
    userId,
    hash,
    expiresAt,
  ]);
  return raw;
}

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  fullName: z.string().min(2).max(120),
  phone: z.string().min(6).max(20).optional(),
});

authRouter.post('/register', async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body);
    const hash = await argon2.hash(body.password, { type: argon2.argon2id });

    const user = await withTx(async (client) => {
      const existing = await client.query('SELECT id FROM users WHERE email = $1', [body.email.toLowerCase()]);
      if (existing.rowCount && existing.rowCount > 0) {
        throw new AppError(409, 'EMAIL_EXISTS', 'Email already registered');
      }
      const uRes = await client.query(
        `INSERT INTO users (email, password_hash, role, full_name, phone)
         VALUES ($1, $2, 'customer', $3, $4)
         RETURNING id, email, role, full_name, created_at`,
        [body.email.toLowerCase(), hash, body.fullName, body.phone ?? null]
      );
      const u = uRes.rows[0];
      await client.query(
        `INSERT INTO wallets (user_id, currency, wallet_type, normal_side, balance)
         VALUES ($1, 'USD', 'USER', 'CREDIT', 0.0000)`,
        [u.id]
      );
      await recordAudit(
        { actorId: u.id, actorRole: u.role, action: 'USER_REGISTERED', resourceType: 'user', resourceId: u.id, requestId: req.requestId },
        client
      );
      return u;
    });

    const accessToken = signAccessToken(user);
    const refreshToken = await issueRefreshToken(user.id);
    res.status(201).json({ user, accessToken, refreshToken });
  } catch (err) {
    next(err);
  }
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  totpCode: z.string().optional(),
});

authRouter.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const { rows } = await pool.query(
      'SELECT id, email, password_hash, role, full_name, mfa_enabled, mfa_secret, status FROM users WHERE email = $1',
      [body.email.toLowerCase()]
    );
    const user = rows[0];
    if (!user || !(await argon2.verify(user.password_hash, body.password))) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }
    if (user.status !== 'ACTIVE') {
      throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Account is suspended');
    }
    if (user.mfa_enabled) {
      if (!body.totpCode) {
        res.status(200).json({ mfaRequired: true });
        return;
      }
      if (!user.mfa_secret || !authenticator.check(body.totpCode, user.mfa_secret)) {
        throw new AppError(401, 'INVALID_MFA', 'Invalid TOTP code');
      }
    }
    const accessToken = signAccessToken({ id: user.id, email: user.email, role: user.role });
    const refreshToken = await issueRefreshToken(user.id);
    await recordAudit({
      actorId: user.id,
      actorRole: user.role,
      action: 'USER_LOGIN',
      resourceType: 'user',
      resourceId: user.id,
      requestId: req.requestId,
    });
    res.json({
      user: { id: user.id, email: user.email, role: user.role, full_name: user.full_name, mfa_enabled: user.mfa_enabled },
      accessToken,
      refreshToken,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', async (req, res, next) => {
  try {
    const { refreshToken } = z.object({ refreshToken: z.string().min(10) }).parse(req.body);
    const hash = sha256(refreshToken);
    const { rows } = await pool.query(
      `SELECT rt.id, rt.user_id, rt.expires_at, rt.revoked_at, u.email, u.role
         FROM refresh_tokens rt
         JOIN users u ON u.id = rt.user_id
        WHERE rt.token_hash = $1`,
      [hash]
    );
    const row = rows[0];
    if (!row) throw new AppError(401, 'INVALID_REFRESH', 'Invalid refresh token');
    if (row.revoked_at) {
      await pool.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [row.user_id]);
      throw new AppError(401, 'TOKEN_REUSE_DETECTED', 'Refresh token was already used; all sessions revoked');
    }
    if (new Date(row.expires_at) < new Date()) {
      throw new AppError(401, 'REFRESH_EXPIRED', 'Refresh token expired');
    }
    await pool.query('UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1', [row.id]);
    const newAccess = signAccessToken({ id: row.user_id, email: row.email, role: row.role });
    const newRefresh = await issueRefreshToken(row.user_id);
    res.json({ accessToken: newAccess, refreshToken: newRefresh });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', async (req, res, next) => {
  try {
    const { refreshToken } = z.object({ refreshToken: z.string().min(10) }).parse(req.body);
    await pool.query('UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL', [
      sha256(refreshToken),
    ]);
    res.json({ status: 'ok' });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      'SELECT id, email, role, full_name, phone, mfa_enabled, status, created_at FROM users WHERE id = $1',
      [req.user!.id]
    );
    if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'User not found');
    res.json({ user: rows[0] });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/mfa/setup', requireAuth, async (req, res, next) => {
  try {
    const secret = authenticator.generateSecret();
    await pool.query('UPDATE users SET mfa_secret = $1 WHERE id = $2', [secret, req.user!.id]);
    const otpauthUrl = authenticator.keyuri(req.user!.email, 'FinCore', secret);
    res.json({ secret, otpauthUrl });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/mfa/verify', requireAuth, async (req, res, next) => {
  try {
    const { code } = z.object({ code: z.string().length(6) }).parse(req.body);
    const { rows } = await pool.query('SELECT mfa_secret FROM users WHERE id = $1', [req.user!.id]);
    const secret = rows[0]?.mfa_secret;
    if (!secret || !authenticator.check(code, secret)) {
      throw new AppError(400, 'INVALID_MFA', 'Invalid TOTP verification code');
    }
    await pool.query('UPDATE users SET mfa_enabled = TRUE WHERE id = $1', [req.user!.id]);
    await recordAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'MFA_ENABLED',
      resourceType: 'user',
      resourceId: req.user!.id,
      requestId: req.requestId,
    });
    res.json({ mfaEnabled: true });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/step-up', requireAuth, async (req, res, next) => {
  try {
    const { password, totpCode } = z.object({ password: z.string().optional(), totpCode: z.string().optional() }).parse(req.body);
    const { rows } = await pool.query('SELECT password_hash, mfa_enabled, mfa_secret FROM users WHERE id = $1', [req.user!.id]);
    const u = rows[0];
    if (!u) throw new AppError(404, 'NOT_FOUND', 'User not found');

    let verified = false;
    if (password && (await argon2.verify(u.password_hash, password))) verified = true;
    if (!verified && totpCode && u.mfa_secret && authenticator.check(totpCode, u.mfa_secret)) verified = true;
    if (!verified) throw new AppError(401, 'STEP_UP_FAILED', 'Invalid credentials for step-up re-authentication');

    const stepUpToken = jwt.sign({ id: req.user!.id, stepUp: true }, config.JWT_SECRET, { expiresIn: '5m' });
    await recordAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'STEP_UP_VERIFIED',
      resourceType: 'user',
      resourceId: req.user!.id,
      requestId: req.requestId,
    });
    res.json({ stepUpToken, expiresInSeconds: 300 });
  } catch (err) {
    next(err);
  }
});
