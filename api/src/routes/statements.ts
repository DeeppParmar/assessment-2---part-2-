import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { AppError } from '../middleware/errorHandler';
import { requireAuth } from '../middleware/auth';
import { fromScaled, toScaled } from '../utils/money';

export const statementsRouter = Router();

statementsRouter.get('/:walletId', requireAuth, async (req, res, next) => {
  try {
    const query = z
      .object({
        from: z.string().optional(),
        to: z.string().optional(),
        format: z.enum(['json', 'csv']).default('json'),
      })
      .parse(req.query);

    const wRes = await pool.query('SELECT id, user_id, currency, balance::text FROM wallets WHERE id = $1', [req.params.walletId]);
    const wallet = wRes.rows[0];
    if (!wallet) throw new AppError(404, 'NOT_FOUND', 'Wallet not found');
    const isStaff = ['support_agent', 'ops_analyst', 'finance_admin', 'platform_admin'].includes(req.user!.role);
    if (!isStaff && wallet.user_id !== req.user!.id) {
      throw new AppError(403, 'FORBIDDEN', 'Cannot access another user statement');
    }

    const fromDate = query.from ? new Date(query.from) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const toDate = query.to ? new Date(query.to) : new Date();

    const { rows: entries } = await pool.query(
      `SELECT e.id, e.journal_id, e.direction, e.amount::text, e.currency, j.reference_type, j.description, e.created_at
         FROM entries e
         JOIN journals j ON j.id = e.journal_id
        WHERE e.wallet_id = $1 AND e.created_at >= $2 AND e.created_at <= $3
        ORDER BY e.created_at ASC, e.id ASC`,
      [wallet.id, fromDate, toDate]
    );

    let totalCredits = 0n;
    let totalDebits = 0n;
    for (const e of entries) {
      const amt = toScaled(e.amount);
      if (e.direction === 'CREDIT') totalCredits += amt;
      else totalDebits += amt;
    }

    const statement = {
      walletId: wallet.id,
      currency: wallet.currency,
      periodStart: fromDate.toISOString(),
      periodEnd: toDate.toISOString(),
      totalCredits: fromScaled(totalCredits),
      totalDebits: fromScaled(totalDebits),
      netChange: fromScaled(totalCredits - totalDebits),
      closingBalance: wallet.balance,
      entryCount: entries.length,
      entries,
    };

    if (query.format === 'csv') {
      const header = 'id,created_at,direction,amount,currency,reference_type,description\n';
      const lines = entries.map(
        (e) => `${e.id},${new Date(e.created_at).toISOString()},${e.direction},${e.amount},${e.currency},${e.reference_type},"${String(e.description).replace(/"/g, '""')}"`
      );
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="statement-${wallet.id}.csv"`);
      res.send(header + lines.join('\n'));
      return;
    }

    res.json({ statement });
  } catch (err) {
    next(err);
  }
});
