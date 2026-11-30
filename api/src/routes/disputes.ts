import { Router } from 'express';
import { z } from 'zod';
import { pool, withTx } from '../db/pool';
import { AppError } from '../middleware/errorHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { decodeCursor, encodeCursor, paginationQuerySchema } from '../utils/pagination';
import { fromScaled, toScaled } from '../utils/money';
import { recordAudit } from '../utils/audit';

export const disputesRouter = Router();

disputesRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const { limit, cursor } = paginationQuerySchema.parse(req.query);
    const decoded = decodeCursor(cursor);
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : null;
    const isStaff = ['support_agent', 'ops_analyst', 'finance_admin', 'platform_admin'].includes(req.user!.role);

    const params: unknown[] = [];
    const conditions: string[] = [];
    if (!isStaff) {
      params.push(req.user!.id);
      conditions.push(`d.user_id = $${params.length}`);
    }
    if (statusFilter) {
      params.push(statusFilter);
      conditions.push(`d.status = $${params.length}`);
    }
    if (decoded) {
      params.push(decoded.createdAt, decoded.id);
      conditions.push(`(d.created_at, d.id) < ($${params.length - 1}, $${params.length})`);
    }
    params.push(limit + 1);
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT d.id, d.user_id, d.transfer_id, t.amount::text AS transfer_amount, d.reason, d.status, d.resolution_note, d.created_at, d.updated_at
         FROM disputes d
         JOIN transfers t ON t.id = d.transfer_id
         ${where}
        ORDER BY d.created_at DESC, d.id DESC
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

disputesRouter.post('/', requireAuth, async (req, res, next) => {
  try {
    const body = z
      .object({
        transferId: z.string().uuid(),
        reason: z.string().min(5).max(300),
      })
      .parse(req.body);

    const tRes = await pool.query('SELECT id, initiated_by FROM transfers WHERE id = $1', [body.transferId]);
    if (!tRes.rows[0]) throw new AppError(404, 'TRANSFER_NOT_FOUND', 'Transfer not found');
    if (tRes.rows[0].initiated_by !== req.user!.id && req.user!.role === 'customer') {
      throw new AppError(403, 'FORBIDDEN', 'You can only dispute your own transfers');
    }

    const existingOpen = await pool.query(
      "SELECT id FROM disputes WHERE transfer_id = $1 AND status IN ('OPEN','UNDER_REVIEW')",
      [body.transferId]
    );
    if (existingOpen.rowCount && existingOpen.rowCount > 0) {
      throw new AppError(409, 'DISPUTE_EXISTS', 'An active dispute already exists for this transfer');
    }

    const { rows } = await pool.query(
      `INSERT INTO disputes (user_id, transfer_id, reason)
       VALUES ($1, $2, $3)
       RETURNING id, user_id, transfer_id, reason, status, created_at`,
      [req.user!.id, body.transferId, body.reason]
    );
    await recordAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'DISPUTE_OPENED',
      resourceType: 'dispute',
      resourceId: rows[0].id,
      requestId: req.requestId,
    });
    res.status(201).json({ dispute: rows[0] });
  } catch (err) {
    next(err);
  }
});

disputesRouter.patch(
  '/:id',
  requireAuth,
  requireRole('support_agent', 'ops_analyst', 'finance_admin', 'platform_admin'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          status: z.enum(['UNDER_REVIEW', 'RESOLVED_REFUND', 'RESOLVED_REJECTED']),
          resolutionNote: z.string().min(3).max(300),
        })
        .parse(req.body);

      const updated = await withTx(async (client) => {
        const { rows } = await client.query(
          `UPDATE disputes
              SET status = $1, resolution_note = $2, assigned_to = $3, updated_at = now()
            WHERE id = $4
            RETURNING id, user_id, transfer_id, reason, status, resolution_note, updated_at`,
          [body.status, body.resolutionNote, req.user!.id, req.params.id]
        );
        if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'Dispute not found');

        if (body.status === 'RESOLVED_REFUND') {
          const tRes = await client.query('SELECT * FROM transfers WHERE id = $1 FOR UPDATE', [rows[0].transfer_id]);
          const t = tRes.rows[0];
          if (t && t.state === 'POSTED') {
            const [firstId, secondId] = [t.sender_wallet_id, t.receiver_wallet_id].sort();
            const wRes = await client.query(
              'SELECT id, balance::text FROM wallets WHERE id IN ($1, $2) ORDER BY id FOR UPDATE',
              [firstId, secondId]
            );
            const sender = wRes.rows.find((w) => w.id === t.sender_wallet_id);
            const receiver = wRes.rows.find((w) => w.id === t.receiver_wallet_id);
            const amt = toScaled(t.amount);
            if (toScaled(receiver.balance) < amt) {
              throw new AppError(409, 'RECEIVER_INSUFFICIENT_FUNDS', 'Receiver lacks funds for dispute refund');
            }
            const jRes = await client.query(
              `INSERT INTO journals (reference_type, reference_id, description)
               VALUES ('REVERSAL', $1, $2) RETURNING id`,
              [t.id, `Dispute refund: ${body.resolutionNote}`]
            );
            const revJId = jRes.rows[0].id;
            const amtStr = fromScaled(amt);
            await client.query(
              `INSERT INTO entries (journal_id, wallet_id, direction, amount, currency) VALUES
               ($1, $2, 'DEBIT', $3, $4),
               ($1, $5, 'CREDIT', $3, $4)`,
              [revJId, receiver.id, amtStr, t.currency, sender.id]
            );
            await client.query('UPDATE wallets SET balance = $1 WHERE id = $2', [
              fromScaled(toScaled(receiver.balance) - amt),
              receiver.id,
            ]);
            await client.query('UPDATE wallets SET balance = $1 WHERE id = $2', [
              fromScaled(toScaled(sender.balance) + amt),
              sender.id,
            ]);
            await client.query(
              "UPDATE transfers SET state = 'REVERSED', reversal_journal_id = $1, updated_at = now() WHERE id = $2",
              [revJId, t.id]
            );
          }
        }

        await recordAudit(
          {
            actorId: req.user!.id,
            actorRole: req.user!.role,
            action: 'DISPUTE_UPDATED',
            resourceType: 'dispute',
            resourceId: rows[0].id,
            requestId: req.requestId,
            metadata: { status: body.status },
          },
          client
        );
        return rows[0];
      });
      res.json({ dispute: updated });
    } catch (err) {
      next(err);
    }
  }
);
