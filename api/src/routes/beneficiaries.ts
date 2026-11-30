import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { AppError } from '../middleware/errorHandler';
import { requireAuth, requireStepUp } from '../middleware/auth';
import { decodeCursor, encodeCursor, paginationQuerySchema } from '../utils/pagination';
import { recordAudit } from '../utils/audit';

export const beneficiariesRouter = Router();

beneficiariesRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const { limit, cursor } = paginationQuerySchema.parse(req.query);
    const decoded = decodeCursor(cursor);
    const params: unknown[] = [req.user!.id];
    let cursorSql = '';
    if (decoded) {
      params.push(decoded.createdAt, decoded.id);
      cursorSql = `AND (b.created_at, b.id) < ($${params.length - 1}, $${params.length})`;
    }
    params.push(limit + 1);
    const { rows } = await pool.query(
      `SELECT b.id, b.name, b.target_wallet_id, w.currency, u.email AS target_email, b.is_verified, b.created_at
         FROM beneficiaries b
         JOIN wallets w ON w.id = b.target_wallet_id
         JOIN users u ON u.id = w.user_id
        WHERE b.user_id = $1 ${cursorSql}
        ORDER BY b.created_at DESC, b.id DESC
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

const createBeneficiarySchema = z
  .object({
    name: z.string().min(2).max(100),
    targetWalletId: z.string().uuid().optional(),
    targetEmail: z.string().email().optional(),
  })
  .refine((d) => Boolean(d.targetWalletId || d.targetEmail), {
    message: 'Either targetWalletId or targetEmail is required',
  });

beneficiariesRouter.post('/', requireAuth, requireStepUp, async (req, res, next) => {
  try {
    const body = createBeneficiarySchema.parse(req.body);
    let targetWalletId = body.targetWalletId;
    if (!targetWalletId && body.targetEmail) {
      const uRes = await pool.query(
        `SELECT w.id FROM wallets w JOIN users u ON u.id = w.user_id
          WHERE u.email = $1 AND w.wallet_type = 'USER' LIMIT 1`,
        [body.targetEmail.toLowerCase()]
      );
      if (!uRes.rows[0]) throw new AppError(404, 'TARGET_WALLET_NOT_FOUND', `No wallet found for ${body.targetEmail}`);
      targetWalletId = uRes.rows[0].id;
    }
    const wRes = await pool.query("SELECT id, user_id FROM wallets WHERE id = $1 AND wallet_type = 'USER'", [targetWalletId]);
    if (!wRes.rows[0]) throw new AppError(404, 'TARGET_WALLET_NOT_FOUND', 'Target wallet not found');
    if (wRes.rows[0].user_id === req.user!.id) {
      throw new AppError(400, 'SELF_BENEFICIARY', 'Cannot add your own wallet as a beneficiary');
    }
    const { rows } = await pool.query(
      `INSERT INTO beneficiaries (user_id, name, target_wallet_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, target_wallet_id) DO UPDATE SET name = EXCLUDED.name
       RETURNING id, user_id, name, target_wallet_id, is_verified, created_at`,
      [req.user!.id, body.name, targetWalletId]
    );
    await recordAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'BENEFICIARY_ADDED',
      resourceType: 'beneficiary',
      resourceId: rows[0].id,
      requestId: req.requestId,
    });
    res.status(201).json({ beneficiary: rows[0] });
  } catch (err) {
    next(err);
  }
});

beneficiariesRouter.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    const resDel = await pool.query('DELETE FROM beneficiaries WHERE id = $1 AND user_id = $2 RETURNING id', [
      req.params.id,
      req.user!.id,
    ]);
    if (!resDel.rowCount) throw new AppError(404, 'NOT_FOUND', 'Beneficiary not found');
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});
