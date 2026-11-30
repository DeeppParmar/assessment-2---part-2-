import crypto from 'crypto';
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config';
import { pool, withTx } from '../db/pool';
import { AppError } from '../middleware/errorHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { decodeCursor, encodeCursor, paginationQuerySchema } from '../utils/pagination';
import { fromScaled, moneyStringSchema, toScaled } from '../utils/money';
import { recordAudit } from '../utils/audit';
import { evaluateTransferRisk } from '../services/riskClient';
import { notificationQueue } from '../services/queue';

export const transfersRouter = Router();

const createTransferSchema = z
  .object({
    senderWalletId: z.string().uuid(),
    receiverWalletId: z.string().uuid().optional(),
    receiverEmail: z.string().email().optional(),
    amount: moneyStringSchema,
    description: z.string().max(200).optional(),
  })
  .refine((d) => Boolean(d.receiverWalletId || d.receiverEmail), {
    message: 'Either receiverWalletId or receiverEmail is required',
  });

function checkStepUpForLargeAmount(req: import('express').Request, amountScaled: bigint): void {
  if (amountScaled < 1000n * 10000n) return;
  const stepUpHeader = req.header('x-step-up-token');
  if (stepUpHeader) {
    try {
      const payload = jwt.verify(stepUpHeader, config.JWT_SECRET) as { id: string; stepUp: boolean };
      if (payload.stepUp && payload.id === req.user?.id) return;
    } catch {
      // fall through
    }
  }
  if (req.user?.stepUpAt && Date.now() - req.user.stepUpAt <= 5 * 60 * 1000) return;
  throw new AppError(403, 'STEP_UP_REQUIRED', 'Transfers >= 1000.0000 require step-up re-authentication');
}

transfersRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const { limit, cursor } = paginationQuerySchema.parse(req.query);
    const decoded = decodeCursor(cursor);
    const stateFilter = typeof req.query.state === 'string' ? req.query.state : null;
    const isStaff = ['support_agent', 'ops_analyst', 'finance_admin', 'platform_admin'].includes(req.user!.role);

    const params: unknown[] = [];
    const conditions: string[] = [];
    if (!isStaff) {
      params.push(req.user!.id);
      conditions.push(
        `(t.initiated_by = $${params.length} OR sw.user_id = $${params.length} OR rw.user_id = $${params.length})`
      );
    }
    if (stateFilter) {
      params.push(stateFilter);
      conditions.push(`t.state = $${params.length}`);
    }
    if (decoded) {
      params.push(decoded.createdAt, decoded.id);
      conditions.push(`(t.created_at, t.id) < ($${params.length - 1}, $${params.length})`);
    }
    params.push(limit + 1);
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT t.id, t.sender_wallet_id, t.receiver_wallet_id, t.initiated_by,
              t.amount::text, t.fee_amount::text, t.currency, t.state,
              t.idempotency_key, t.journal_id, t.reversal_journal_id, t.failure_reason,
              t.created_at, t.updated_at
         FROM transfers t
         JOIN wallets sw ON sw.id = t.sender_wallet_id
         JOIN wallets rw ON rw.id = t.receiver_wallet_id
         ${where}
        ORDER BY t.created_at DESC, t.id DESC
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

transfersRouter.post('/', requireAuth, async (req, res, next) => {
  try {
    const idemKey = req.header('idempotency-key');
    if (!idemKey || idemKey.length < 4 || idemKey.length > 128) {
      throw new AppError(400, 'MISSING_IDEMPOTENCY_KEY', 'Idempotency-Key header (4-128 chars) is required');
    }
    const body = createTransferSchema.parse(req.body);
    let receiverWalletId = body.receiverWalletId;
    if (!receiverWalletId && body.receiverEmail) {
      const rwRes = await pool.query(
        `SELECT w.id FROM wallets w
           JOIN users u ON u.id = w.user_id
          WHERE u.email = $1 AND w.wallet_type = 'USER'
          ORDER BY w.created_at ASC LIMIT 1`,
        [body.receiverEmail.toLowerCase()]
      );
      if (!rwRes.rows[0]) {
        throw new AppError(404, 'RECEIVER_NOT_FOUND', `No wallet found for ${body.receiverEmail}`);
      }
      receiverWalletId = rwRes.rows[0].id;
    }
    if (body.senderWalletId === receiverWalletId) {
      throw new AppError(400, 'SAME_WALLET', 'Sender and receiver wallets must differ');
    }
    const amountScaled = toScaled(body.amount);
    if (amountScaled <= 0n) {
      throw new AppError(400, 'INVALID_AMOUNT', 'Transfer amount must be positive');
    }
    checkStepUpForLargeAmount(req, amountScaled);

    const requestHash = crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex');

    const result = await withTx(async (client) => {
      const existingIdem = await client.query(
        'SELECT request_hash, status_code, response_body FROM idempotency_keys WHERE user_id = $1 AND idem_key = $2 FOR UPDATE',
        [req.user!.id, idemKey]
      );
      if (existingIdem.rows[0]) {
        if (existingIdem.rows[0].request_hash !== requestHash) {
          throw new AppError(422, 'IDEMPOTENCY_MISMATCH', 'Idempotency-Key already used with a different request body');
        }
        return { replay: true, statusCode: existingIdem.rows[0].status_code, body: existingIdem.rows[0].response_body };
      }

      // Lock both wallets in deterministic ID order to prevent deadlocks
      const [firstId, secondId] = [body.senderWalletId, receiverWalletId!].sort();
      const wRes = await client.query(
        'SELECT id, user_id, currency, wallet_type, balance::text, status FROM wallets WHERE id IN ($1, $2) ORDER BY id FOR UPDATE',
        [firstId, secondId]
      );
      const sender = wRes.rows.find((w) => w.id === body.senderWalletId);
      const receiver = wRes.rows.find((w) => w.id === receiverWalletId);
      if (!sender || !receiver) {
        throw new AppError(404, 'WALLET_NOT_FOUND', 'Sender or receiver wallet not found');
      }
      if (sender.user_id !== req.user!.id && req.user!.role !== 'platform_admin') {
        throw new AppError(403, 'FORBIDDEN', 'You do not own the sender wallet');
      }
      if (sender.status !== 'ACTIVE' || receiver.status !== 'ACTIVE') {
        throw new AppError(409, 'WALLET_INACTIVE', 'Both wallets must be ACTIVE');
      }
      if (sender.currency !== receiver.currency) {
        throw new AppError(400, 'CURRENCY_MISMATCH', 'Cross-currency transfers are not supported');
      }

      const senderBal = toScaled(sender.balance);
      if (senderBal < amountScaled) {
        throw new AppError(409, 'INSUFFICIENT_FUNDS', 'Insufficient wallet balance');
      }

      const transferRes = await client.query(
        `INSERT INTO transfers (sender_wallet_id, receiver_wallet_id, initiated_by, amount, currency, state, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, 'PENDING', $6)
         RETURNING id`,
        [sender.id, receiver.id, req.user!.id, fromScaled(amountScaled), sender.currency, idemKey]
      );
      const transferId = transferRes.rows[0].id;

      const jRes = await client.query(
        `INSERT INTO journals (reference_type, reference_id, description)
         VALUES ('TRANSFER', $1, $2)
         RETURNING id`,
        [transferId, body.description || 'Wallet-to-wallet transfer']
      );
      const journalId = jRes.rows[0].id;

      const amountStr = fromScaled(amountScaled);
      await client.query(
        `INSERT INTO entries (journal_id, wallet_id, direction, amount, currency) VALUES
         ($1, $2, 'DEBIT', $3, $4),
         ($1, $5, 'CREDIT', $3, $4)`,
        [journalId, sender.id, amountStr, sender.currency, receiver.id]
      );

      const newSenderBal = fromScaled(senderBal - amountScaled);
      const newReceiverBal = fromScaled(toScaled(receiver.balance) + amountScaled);
      await client.query('UPDATE wallets SET balance = $1 WHERE id = $2', [newSenderBal, sender.id]);
      await client.query('UPDATE wallets SET balance = $1 WHERE id = $2', [newReceiverBal, receiver.id]);

      const finalTransferRes = await client.query(
        `UPDATE transfers
            SET state = 'POSTED', journal_id = $1, updated_at = now()
          WHERE id = $2
          RETURNING id, sender_wallet_id, receiver_wallet_id, initiated_by, amount::text, fee_amount::text, currency, state, idempotency_key, journal_id, created_at`,
        [journalId, transferId]
      );
      const transfer = finalTransferRes.rows[0];

      await recordAudit(
        {
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: 'TRANSFER_POSTED',
          resourceType: 'transfer',
          resourceId: transfer.id,
          requestId: req.requestId,
          metadata: { amount: amountStr, currency: sender.currency },
        },
        client
      );

      const responseBody = { transfer };
      await client.query(
        `INSERT INTO idempotency_keys (user_id, idem_key, request_hash, status_code, response_body)
         VALUES ($1, $2, $3, 201, $4)`,
        [req.user!.id, idemKey, requestHash, JSON.stringify(responseBody)]
      );

      return { replay: false, statusCode: 201, body: responseBody, currency: sender.currency, receiverId: receiver.id };
    });

    if (!result.replay) {
      const t = result.body.transfer;
      // Non-blocking risk evaluation & notification enqueue
      const benCheck = await pool.query(
        'SELECT 1 FROM beneficiaries WHERE user_id = $1 AND target_wallet_id = $2',
        [req.user!.id, t.receiver_wallet_id]
      );
      const recentStats = await pool.query(
        `SELECT COUNT(*)::int AS cnt, COALESCE(AVG(amount), 0)::text AS avg_amt
           FROM transfers
          WHERE initiated_by = $1 AND created_at > now() - interval '30 days'`,
        [req.user!.id]
      );
      const risk = await evaluateTransferRisk({
        user_id: req.user!.id,
        amount: t.amount,
        currency: t.currency,
        is_new_beneficiary: benCheck.rowCount === 0,
        recent_tx_count_1h: recentStats.rows[0]?.cnt || 1,
        avg_amount_30d: recentStats.rows[0]?.avg_amt || t.amount,
      });
      if (risk.score >= 50) {
        await pool.query(
          `INSERT INTO risk_alerts (entity_type, entity_id, user_id, score, flags, advisory)
           VALUES ('TRANSFER', $1, $2, $3, $4, $5)`,
          [t.id, req.user!.id, risk.score, JSON.stringify(risk.flags), risk.advisory]
        );
      }
      notificationQueue
        .add('transfer-posted', {
          type: 'TRANSFER_POSTED',
          userId: req.user!.id,
          email: req.user!.email,
          transferId: t.id,
          amount: t.amount,
          currency: t.currency,
        })
        .catch(() => {});
    }

    res.status(result.statusCode).json(result.body);
  } catch (err) {
    next(err);
  }
});

transfersRouter.post(
  '/:id/reverse',
  requireAuth,
  requireRole('ops_analyst', 'finance_admin', 'platform_admin'),
  async (req, res, next) => {
    try {
      const { reason } = z.object({ reason: z.string().min(3).max(200).default('Operational reversal') }).parse(req.body || {});
      const reversed = await withTx(async (client) => {
        const tRes = await client.query('SELECT * FROM transfers WHERE id = $1 FOR UPDATE', [req.params.id]);
        const t = tRes.rows[0];
        if (!t) throw new AppError(404, 'NOT_FOUND', 'Transfer not found');
        if (t.state !== 'POSTED') {
          throw new AppError(409, 'INVALID_STATE', `Cannot reverse transfer in state ${t.state}`);
        }

        const [firstId, secondId] = [t.sender_wallet_id, t.receiver_wallet_id].sort();
        const wRes = await client.query(
          'SELECT id, balance::text FROM wallets WHERE id IN ($1, $2) ORDER BY id FOR UPDATE',
          [firstId, secondId]
        );
        const sender = wRes.rows.find((w) => w.id === t.sender_wallet_id);
        const receiver = wRes.rows.find((w) => w.id === t.receiver_wallet_id);
        const amt = toScaled(t.amount);
        if (toScaled(receiver.balance) < amt) {
          throw new AppError(409, 'RECEIVER_INSUFFICIENT_FUNDS', 'Receiver wallet lacks funds to reverse transfer');
        }

        const jRes = await client.query(
          `INSERT INTO journals (reference_type, reference_id, description)
           VALUES ('REVERSAL', $1, $2) RETURNING id`,
          [t.id, reason]
        );
        const revJournalId = jRes.rows[0].id;
        const amtStr = fromScaled(amt);

        await client.query(
          `INSERT INTO entries (journal_id, wallet_id, direction, amount, currency) VALUES
           ($1, $2, 'DEBIT', $3, $4),
           ($1, $5, 'CREDIT', $3, $4)`,
          [revJournalId, receiver.id, amtStr, t.currency, sender.id]
        );

        await client.query('UPDATE wallets SET balance = $1 WHERE id = $2', [
          fromScaled(toScaled(receiver.balance) - amt),
          receiver.id,
        ]);
        await client.query('UPDATE wallets SET balance = $1 WHERE id = $2', [
          fromScaled(toScaled(sender.balance) + amt),
          sender.id,
        ]);

        const upd = await client.query(
          `UPDATE transfers SET state = 'REVERSED', reversal_journal_id = $1, updated_at = now()
            WHERE id = $2
            RETURNING id, state, reversal_journal_id, updated_at`,
          [revJournalId, t.id]
        );

        await recordAudit(
          {
            actorId: req.user!.id,
            actorRole: req.user!.role,
            action: 'TRANSFER_REVERSED',
            resourceType: 'transfer',
            resourceId: t.id,
            requestId: req.requestId,
            metadata: { reason, amount: amtStr },
          },
          client
        );
        return upd.rows[0];
      });
      res.json({ transfer: reversed });
    } catch (err) {
      next(err);
    }
  }
);
