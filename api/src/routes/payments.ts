import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config';
import { pool, withTx } from '../db/pool';
import { AppError } from '../middleware/errorHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { fromScaled, moneyStringSchema, toScaled } from '../utils/money';
import { decodeCursor, encodeCursor, paginationQuerySchema } from '../utils/pagination';
import { recordAudit } from '../utils/audit';

export const paymentsRouter = Router();

// MOCK payment provider adapter (Stripe test mode optional via PAYMENT_PROVIDER=STRIPE)
function createProviderIntent(amount: string, currency: string): { provider: string; providerIntentId: string } {
  if (config.PAYMENT_PROVIDER === 'STRIPE' && config.STRIPE_SECRET_KEY) {
    // Minimal Stripe-compatible test-mode stub identifier when key is configured
    return { provider: 'STRIPE', providerIntentId: `pi_test_${crypto.randomBytes(12).toString('hex')}` };
  }
  return { provider: 'MOCK', providerIntentId: `mock_pi_${crypto.randomBytes(12).toString('hex')}` };
}

paymentsRouter.get('/intents', requireAuth, async (req, res, next) => {
  try {
    const { limit, cursor } = paginationQuerySchema.parse(req.query);
    const decoded = decodeCursor(cursor);
    const isStaff = ['ops_analyst', 'finance_admin', 'platform_admin'].includes(req.user!.role);
    const params: unknown[] = [];
    const conditions: string[] = [];
    if (!isStaff) {
      params.push(req.user!.id);
      conditions.push(`user_id = $${params.length}`);
    }
    if (decoded) {
      params.push(decoded.createdAt, decoded.id);
      conditions.push(`(created_at, id) < ($${params.length - 1}, $${params.length})`);
    }
    params.push(limit + 1);
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT id, user_id, wallet_id, amount::text, currency, provider, provider_intent_id, state, journal_id, created_at
         FROM payment_intents ${where}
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

paymentsRouter.post('/intents', requireAuth, async (req, res, next) => {
  try {
    const body = z
      .object({
        walletId: z.string().uuid(),
        amount: moneyStringSchema,
      })
      .parse(req.body);

    const wRes = await pool.query('SELECT id, user_id, currency, status FROM wallets WHERE id = $1', [body.walletId]);
    const wallet = wRes.rows[0];
    if (!wallet) throw new AppError(404, 'WALLET_NOT_FOUND', 'Wallet not found');
    if (wallet.user_id !== req.user!.id) throw new AppError(403, 'FORBIDDEN', 'Wallet ownership mismatch');

    const { provider, providerIntentId } = createProviderIntent(body.amount, wallet.currency);
    const { rows } = await pool.query(
      `INSERT INTO payment_intents (user_id, wallet_id, amount, currency, provider, provider_intent_id, state)
       VALUES ($1, $2, $3, $4, $5, $6, 'PENDING')
       RETURNING id, user_id, wallet_id, amount::text, currency, provider, provider_intent_id, state, created_at`,
      [req.user!.id, wallet.id, fromScaled(toScaled(body.amount)), wallet.currency, provider, providerIntentId]
    );
    await recordAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'PAYMENT_INTENT_CREATED',
      resourceType: 'payment_intent',
      resourceId: rows[0].id,
      requestId: req.requestId,
    });
    res.status(201).json({ paymentIntent: rows[0] });
  } catch (err) {
    next(err);
  }
});

// HMAC-SHA256 signed webhook with timestamp tolerance (300s) & UNIQUE(provider_event_id) dedupe
paymentsRouter.post('/webhooks', async (req, res, next) => {
  try {
    const sigHeader = req.header('x-fincore-signature');
    const tsHeader = req.header('x-fincore-timestamp');
    if (!sigHeader || !tsHeader) {
      throw new AppError(401, 'MISSING_SIGNATURE', 'Webhook signature and timestamp headers are required');
    }
    const ts = Number(tsHeader);
    if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) {
      throw new AppError(401, 'TIMESTAMP_OUT_OF_RANGE', 'Webhook timestamp outside 300s tolerance');
    }
    const rawBody = JSON.stringify(req.body);
    const expectedSig = crypto
      .createHmac('sha256', config.MOCK_WEBHOOK_SECRET)
      .update(`${tsHeader}.${rawBody}`)
      .digest('hex');

    if (sigHeader.length !== expectedSig.length || !crypto.timingSafeEqual(Buffer.from(sigHeader), Buffer.from(expectedSig))) {
      throw new AppError(401, 'INVALID_SIGNATURE', 'Webhook HMAC signature verification failed');
    }

    const event = z
      .object({
        eventId: z.string().min(4),
        eventType: z.enum(['payment_intent.succeeded', 'payment_intent.failed']),
        providerIntentId: z.string().min(4),
        settledAmount: moneyStringSchema.optional(),
      })
      .parse(req.body);

    const outcome = await withTx(async (client) => {
      const ins = await client.query(
        `INSERT INTO provider_events (provider, provider_event_id, event_type, payload, processed)
         VALUES ($1, $2, $3, $4, FALSE)
         ON CONFLICT (provider_event_id) DO NOTHING
         RETURNING id`,
        [config.PAYMENT_PROVIDER, event.eventId, event.eventType, JSON.stringify(req.body)]
      );
      if (ins.rowCount === 0) {
        return { deduplicated: true };
      }

      const piRes = await client.query('SELECT * FROM payment_intents WHERE provider_intent_id = $1 FOR UPDATE', [
        event.providerIntentId,
      ]);
      const pi = piRes.rows[0];
      if (!pi) {
        await client.query(
          `INSERT INTO settlements (provider, provider_event_id, expected_amount, settled_amount, status, details)
           VALUES ($1, $2, 0.0000, $3, 'MISSING_INTERNAL', $4)`,
          [config.PAYMENT_PROVIDER, event.eventId, event.settledAmount || '0.0000', JSON.stringify(event)]
        );
        await client.query('UPDATE provider_events SET processed = TRUE WHERE id = $1', [ins.rows[0].id]);
        return { deduplicated: false, status: 'MISSING_INTERNAL' };
      }

      if (event.eventType === 'payment_intent.failed') {
        await client.query("UPDATE payment_intents SET state = 'FAILED', updated_at = now() WHERE id = $1", [pi.id]);
        await client.query('UPDATE provider_events SET processed = TRUE WHERE id = $1', [ins.rows[0].id]);
        return { deduplicated: false, status: 'FAILED' };
      }

      const settledScaled = toScaled(event.settledAmount || pi.amount);
      const expectedScaled = toScaled(pi.amount);
      if (settledScaled !== expectedScaled) {
        await client.query(
          `INSERT INTO settlements (provider, provider_event_id, expected_amount, settled_amount, currency, status, details)
           VALUES ($1, $2, $3, $4, $5, 'MISMATCH', $6)`,
          [config.PAYMENT_PROVIDER, event.eventId, pi.amount, fromScaled(settledScaled), pi.currency, JSON.stringify(event)]
        );
        await client.query(
          `INSERT INTO risk_alerts (entity_type, entity_id, user_id, score, flags, advisory)
           VALUES ('SETTLEMENT', $1, $2, 85.00, '["SETTLEMENT_AMOUNT_MISMATCH"]', 'decision support, not proof of fraud')`,
          [pi.id, pi.user_id]
        );
      } else {
        await client.query(
          `INSERT INTO settlements (provider, provider_event_id, expected_amount, settled_amount, currency, status)
           VALUES ($1, $2, $3, $4, $5, 'MATCHED')`,
          [config.PAYMENT_PROVIDER, event.eventId, pi.amount, pi.amount, pi.currency]
        );
      }

      if (pi.state === 'PENDING') {
        const clearingRes = await client.query(
          "SELECT id, balance::text FROM wallets WHERE wallet_type = 'SYSTEM_TREASURY' AND currency = $1 FOR UPDATE",
          [pi.currency]
        );
        const userWRes = await client.query('SELECT id, balance::text FROM wallets WHERE id = $1 FOR UPDATE', [pi.wallet_id]);
        const treasury = clearingRes.rows[0];
        const userWallet = userWRes.rows[0];

        const jRes = await client.query(
          `INSERT INTO journals (reference_type, reference_id, description)
           VALUES ('PAYMENT_INTENT', $1, 'Payment intent settlement deposit') RETURNING id`,
          [pi.id]
        );
        const journalId = jRes.rows[0].id;
        await client.query(
          `INSERT INTO entries (journal_id, wallet_id, direction, amount, currency) VALUES
           ($1, $2, 'DEBIT', $3, $4),
           ($1, $5, 'CREDIT', $3, $4)`,
          [journalId, treasury.id, pi.amount, pi.currency, userWallet.id]
        );
        const amt = toScaled(pi.amount);
        await client.query('UPDATE wallets SET balance = $1 WHERE id = $2', [
          fromScaled(toScaled(treasury.balance) + amt),
          treasury.id,
        ]);
        await client.query('UPDATE wallets SET balance = $1 WHERE id = $2', [
          fromScaled(toScaled(userWallet.balance) + amt),
          userWallet.id,
        ]);
        await client.query("UPDATE payment_intents SET state = 'POSTED', journal_id = $1, updated_at = now() WHERE id = $2", [
          journalId,
          pi.id,
        ]);
      }

      await client.query('UPDATE provider_events SET processed = TRUE WHERE id = $1', [ins.rows[0].id]);
      return { deduplicated: false, status: 'POSTED' };
    });

    res.json(outcome);
  } catch (err) {
    next(err);
  }
});

paymentsRouter.post(
  '/refunds',
  requireAuth,
  requireRole('finance_admin', 'platform_admin'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          paymentIntentId: z.string().uuid(),
          reason: z.string().min(3).max(200),
        })
        .parse(req.body);

      const refund = await withTx(async (client) => {
        const piRes = await client.query('SELECT * FROM payment_intents WHERE id = $1 FOR UPDATE', [body.paymentIntentId]);
        const pi = piRes.rows[0];
        if (!pi) throw new AppError(404, 'NOT_FOUND', 'Payment intent not found');
        if (pi.state !== 'POSTED') throw new AppError(409, 'INVALID_STATE', 'Only POSTED payment intents can be refunded');

        const treasuryRes = await client.query(
          "SELECT id, balance::text FROM wallets WHERE wallet_type = 'SYSTEM_TREASURY' AND currency = $1 FOR UPDATE",
          [pi.currency]
        );
        const userWRes = await client.query('SELECT id, balance::text FROM wallets WHERE id = $1 FOR UPDATE', [pi.wallet_id]);
        const treasury = treasuryRes.rows[0];
        const userWallet = userWRes.rows[0];
        const amt = toScaled(pi.amount);
        if (toScaled(userWallet.balance) < amt) {
          throw new AppError(409, 'INSUFFICIENT_FUNDS', 'User wallet lacks funds for refund');
        }

        const jRes = await client.query(
          `INSERT INTO journals (reference_type, reference_id, description)
           VALUES ('REFUND', $1, $2) RETURNING id`,
          [pi.id, body.reason]
        );
        const jId = jRes.rows[0].id;
        await client.query(
          `INSERT INTO entries (journal_id, wallet_id, direction, amount, currency) VALUES
           ($1, $2, 'DEBIT', $3, $4),
           ($1, $5, 'CREDIT', $3, $4)`,
          [jId, userWallet.id, pi.amount, pi.currency, treasury.id]
        );
        await client.query('UPDATE wallets SET balance = $1 WHERE id = $2', [
          fromScaled(toScaled(userWallet.balance) - amt),
          userWallet.id,
        ]);
        await client.query('UPDATE wallets SET balance = $1 WHERE id = $2', [
          fromScaled(toScaled(treasury.balance) - amt),
          treasury.id,
        ]);
        await client.query("UPDATE payment_intents SET state = 'REVERSED', updated_at = now() WHERE id = $1", [pi.id]);

        const refRes = await client.query(
          `INSERT INTO refunds (payment_intent_id, amount, reason, state, journal_id, created_by)
           VALUES ($1, $2, $3, 'POSTED', $4, $5)
           RETURNING id, payment_intent_id, amount::text, reason, state, journal_id, created_at`,
          [pi.id, pi.amount, body.reason, jId, req.user!.id]
        );
        await recordAudit(
          {
            actorId: req.user!.id,
            actorRole: req.user!.role,
            action: 'REFUND_POSTED',
            resourceType: 'refund',
            resourceId: refRes.rows[0].id,
            requestId: req.requestId,
          },
          client
        );
        return refRes.rows[0];
      });
      res.status(201).json({ refund });
    } catch (err) {
      next(err);
    }
  }
);
