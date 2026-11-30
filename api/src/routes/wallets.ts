import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { AppError } from '../middleware/errorHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { decodeCursor, encodeCursor, paginationQuerySchema } from '../utils/pagination';
import { recordAudit } from '../utils/audit';

export const walletsRouter = Router();

walletsRouter.get('/customers', requireAuth, requireRole('support_agent', 'ops_analyst', 'finance_admin', 'platform_admin'), async (req, res, next) => {
  try {
    const { limit, cursor } = paginationQuerySchema.parse(req.query);
    const decoded = decodeCursor(cursor);
    const roleFilter = typeof req.query.role === 'string' ? req.query.role : null;

    const params: unknown[] = [];
    const conditions: string[] = [];
    if (roleFilter) {
      params.push(roleFilter);
      conditions.push(`role = $${params.length}`);
    }
    if (decoded) {
      params.push(decoded.createdAt, decoded.id);
      conditions.push(`(created_at, id) < ($${params.length - 1}, $${params.length})`);
    }
    params.push(limit + 1);
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT id, email, role, full_name, status, mfa_enabled, created_at
         FROM users ${where}
        ORDER BY created_at DESC, id DESC
        LIMIT $${params.length}`,
      params
    );
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? encodeCursor(items[items.length - 1].created_at, items[items.length - 1].id) : null;
    res.json({ items, nextCursor });
  } catch (err) {
    next(err);
  }
});

walletsRouter.get('/wallets', requireAuth, async (req, res, next) => {
  try {
    const { limit, cursor } = paginationQuerySchema.parse(req.query);
    const decoded = decodeCursor(cursor);
    const isStaff = ['support_agent', 'ops_analyst', 'finance_admin', 'platform_admin'].includes(req.user!.role);

    const params: unknown[] = [];
    const conditions: string[] = [];
    if (!isStaff) {
      params.push(req.user!.id);
      conditions.push(`w.user_id = $${params.length} AND w.wallet_type = 'USER'`);
    }
    if (decoded) {
      params.push(decoded.createdAt, decoded.id);
      conditions.push(`(w.created_at, w.id) < ($${params.length - 1}, $${params.length})`);
    }
    params.push(limit + 1);
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT w.id, w.user_id, u.email AS owner_email, w.currency, w.wallet_type, w.balance::text, w.status, w.created_at
         FROM wallets w
         JOIN users u ON u.id = w.user_id
         ${where}
        ORDER BY w.created_at DESC, w.id DESC
        LIMIT $${params.length}`,
      params
    );
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? encodeCursor(items[items.length - 1].created_at, items[items.length - 1].id) : null;
    res.json({ items, nextCursor });
  } catch (err) {
    next(err);
  }
});

walletsRouter.post('/wallets', requireAuth, async (req, res, next) => {
  try {
    const { currency } = z.object({ currency: z.enum(['USD', 'EUR', 'GBP']).default('USD') }).parse(req.body);
    const existing = await pool.query(
      "SELECT id FROM wallets WHERE user_id = $1 AND currency = $2 AND wallet_type = 'USER'",
      [req.user!.id, currency]
    );
    if (existing.rowCount && existing.rowCount > 0) {
      throw new AppError(409, 'WALLET_EXISTS', `User already has a ${currency} wallet`);
    }
    const { rows } = await pool.query(
      `INSERT INTO wallets (user_id, currency, wallet_type, normal_side, balance)
       VALUES ($1, $2, 'USER', 'CREDIT', 0.0000)
       RETURNING id, user_id, currency, wallet_type, balance::text, status, created_at`,
      [req.user!.id, currency]
    );
    await recordAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'WALLET_CREATED',
      resourceType: 'wallet',
      resourceId: rows[0].id,
      requestId: req.requestId,
    });
    res.status(201).json({ wallet: rows[0] });
  } catch (err) {
    next(err);
  }
});

walletsRouter.get('/wallets/:id/entries', requireAuth, async (req, res, next) => {
  try {
    const { limit, cursor } = paginationQuerySchema.parse(req.query);
    const decoded = decodeCursor(cursor);
    const wRes = await pool.query('SELECT id, user_id FROM wallets WHERE id = $1', [req.params.id]);
    const wallet = wRes.rows[0];
    if (!wallet) throw new AppError(404, 'NOT_FOUND', 'Wallet not found');
    const isStaff = ['support_agent', 'ops_analyst', 'finance_admin', 'platform_admin'].includes(req.user!.role);
    if (!isStaff && wallet.user_id !== req.user!.id) {
      throw new AppError(403, 'FORBIDDEN', 'Cannot access another user wallet entries');
    }

    const params: unknown[] = [wallet.id];
    let cursorSql = '';
    if (decoded) {
      params.push(decoded.createdAt, decoded.id);
      cursorSql = `AND (e.created_at, e.id) < ($${params.length - 1}, $${params.length})`;
    }
    params.push(limit + 1);
    const { rows } = await pool.query(
      `SELECT e.id, e.journal_id, e.direction, e.amount::text, e.currency, j.reference_type, j.reference_id, j.description, e.created_at
         FROM entries e
         JOIN journals j ON j.id = e.journal_id
        WHERE e.wallet_id = $1 ${cursorSql}
        ORDER BY e.created_at DESC, e.id DESC
        LIMIT $${params.length}`,
      params
    );
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? encodeCursor(items[items.length - 1].created_at, items[items.length - 1].id) : null;
    res.json({ items, nextCursor });
  } catch (err) {
    next(err);
  }
});
