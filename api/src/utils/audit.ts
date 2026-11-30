import { PoolClient } from 'pg';
import { pool } from '../db/pool';

export interface AuditEntry {
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  requestId?: string | null;
  metadata?: Record<string, unknown>;
}

export async function recordAudit(entry: AuditEntry, client?: PoolClient): Promise<void> {
  const db = client || pool;
  await db.query(
    `INSERT INTO audit_log (actor_id, actor_role, action, resource_type, resource_id, request_id, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      entry.actorId ?? null,
      entry.actorRole ?? null,
      entry.action,
      entry.resourceType,
      entry.resourceId,
      entry.requestId ?? null,
      JSON.stringify(entry.metadata ?? {}),
    ]
  );
}
