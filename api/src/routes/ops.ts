import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { AppError } from '../middleware/errorHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { decodeCursor, encodeCursor, paginationQuerySchema } from '../utils/pagination';
import { recordAudit } from '../utils/audit';
import { notificationQueue, reconciliationQueue } from '../services/queue';

export const opsRouter = Router();

opsRouter.get(
  '/audit',
  requireAuth,
  requireRole('ops_analyst', 'finance_admin', 'platform_admin'),
  async (req, res, next) => {
    try {
      const { limit, cursor } = paginationQuerySchema.parse(req.query);
      const decoded = decodeCursor(cursor);
      const actionFilter = typeof req.query.action === 'string' ? req.query.action : null;
      const params: unknown[] = [];
      const conditions: string[] = [];
      if (actionFilter) {
        params.push(actionFilter);
        conditions.push(`action = $${params.length}`);
      }
      if (decoded) {
        params.push(decoded.createdAt, decoded.id);
        conditions.push(`(created_at, id) < ($${params.length - 1}, $${params.length})`);
      }
      params.push(limit + 1);
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const { rows } = await pool.query(
        `SELECT id, actor_id, actor_role, action, resource_type, resource_id, request_id, metadata, created_at
           FROM audit_log ${where}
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
  }
);

opsRouter.get(
  '/risk-alerts',
  requireAuth,
  requireRole('ops_analyst', 'finance_admin', 'platform_admin'),
  async (req, res, next) => {
    try {
      const { limit, cursor } = paginationQuerySchema.parse(req.query);
      const decoded = decodeCursor(cursor);
      const statusFilter = typeof req.query.status === 'string' ? req.query.status : null;
      const params: unknown[] = [];
      const conditions: string[] = [];
      if (statusFilter) {
        params.push(statusFilter);
        conditions.push(`status = $${params.length}`);
      }
      if (decoded) {
        params.push(decoded.createdAt, decoded.id);
        conditions.push(`(created_at, id) < ($${params.length - 1}, $${params.length})`);
      }
      params.push(limit + 1);
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const { rows } = await pool.query(
        `SELECT id, entity_type, entity_id, user_id, score::text, flags, advisory, status, created_at
           FROM risk_alerts ${where}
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
  }
);

opsRouter.patch(
  '/risk-alerts/:id',
  requireAuth,
  requireRole('ops_analyst', 'finance_admin', 'platform_admin'),
  async (req, res, next) => {
    try {
      const { status } = z.object({ status: z.enum(['REVIEWED', 'DISMISSED', 'ESCALATED']) }).parse(req.body);
      const { rows } = await pool.query(
        'UPDATE risk_alerts SET status = $1 WHERE id = $2 RETURNING id, status',
        [status, req.params.id]
      );
      if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'Risk alert not found');
      await recordAudit({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'RISK_ALERT_UPDATED',
        resourceType: 'risk_alert',
        resourceId: rows[0].id,
        requestId: req.requestId,
        metadata: { status },
      });
      res.json({ alert: rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

opsRouter.get(
  '/reconciliation',
  requireAuth,
  requireRole('ops_analyst', 'finance_admin', 'platform_admin'),
  async (req, res, next) => {
    try {
      const { limit, cursor } = paginationQuerySchema.parse(req.query);
      const decoded = decodeCursor(cursor);
      const params: unknown[] = [];
      let cursorSql = '';
      if (decoded) {
        params.push(decoded.createdAt, decoded.id);
        cursorSql = `WHERE (created_at, id) < ($1, $2)`;
      }
      params.push(limit + 1);
      const { rows } = await pool.query(
        `SELECT id, provider, provider_event_id, expected_amount::text, settled_amount::text, currency, status, details, created_at
           FROM settlements ${cursorSql}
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
  }
);

opsRouter.post(
  '/reconciliation/run',
  requireAuth,
  requireRole('finance_admin', 'platform_admin'),
  async (req, res, next) => {
    try {
      await reconciliationQueue.add('manual-recon', { triggeredBy: req.user!.id });
      res.status(202).json({ queued: true });
    } catch (err) {
      next(err);
    }
  }
);

opsRouter.get(
  '/failed-jobs',
  requireAuth,
  requireRole('ops_analyst', 'platform_admin'),
  async (_req, res, next) => {
    try {
      const { rows } = await pool.query(
        'SELECT id, queue_name, job_id, payload, error_message, attempts, replayed, created_at FROM failed_jobs ORDER BY created_at DESC LIMIT 50'
      );
      res.json({ items: rows });
    } catch (err) {
      next(err);
    }
  }
);

opsRouter.post(
  '/failed-jobs/:id/replay',
  requireAuth,
  requireRole('ops_analyst', 'platform_admin'),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query('SELECT * FROM failed_jobs WHERE id = $1', [req.params.id]);
      const job = rows[0];
      if (!job) throw new AppError(404, 'NOT_FOUND', 'Failed job not found');
      const payload = { ...(job.payload || {}), simulateFailure: false };
      await notificationQueue.add('replay', payload);
      await pool.query('UPDATE failed_jobs SET replayed = TRUE WHERE id = $1', [job.id]);
      await recordAudit({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'FAILED_JOB_REPLAYED',
        resourceType: 'failed_job',
        resourceId: job.id,
        requestId: req.requestId,
      });
      res.json({ replayed: true });
    } catch (err) {
      next(err);
    }
  }
);
