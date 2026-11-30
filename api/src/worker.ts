import { Worker, Job } from 'bullmq';
import nodemailer from 'nodemailer';
import { config } from './config';
import { logger } from './logger';
import { pool } from './db/pool';
import { notificationQueue, redisConnection } from './services/queue';

const mailer = nodemailer.createTransport({
  host: config.SMTP_HOST,
  port: config.SMTP_PORT,
  secure: false,
});

const notificationWorker = new Worker(
  'notifications',
  async (job: Job) => {
    const { type, email, transferId, amount, currency, simulateFailure } = job.data as {
      type: string;
      email?: string;
      transferId?: string;
      amount?: string;
      currency?: string;
      simulateFailure?: boolean;
    };

    if (simulateFailure) {
      throw new Error('Simulated notification delivery failure for dead-letter test');
    }

    if (email) {
      await mailer.sendMail({
        from: 'noreply@fincore.test',
        to: email,
        subject: `FinCore Notification: ${type}`,
        text: `Transfer ${transferId || 'N/A'} for ${amount || '0.0000'} ${currency || 'USD'} (${type})`,
      });
    }

    // MOCK SMS sandbox provider (logged, no external SMS gateway)
    logger.info({ mockSms: true, type, transferId }, 'MOCK SMS dispatched');
  },
  { connection: redisConnection as never }
);

notificationWorker.on('failed', async (job, err) => {
  if (!job) return;
  const maxAttempts = job.opts.attempts || 1;
  if (job.attemptsMade >= maxAttempts) {
    await pool
      .query(
        `INSERT INTO failed_jobs (queue_name, job_id, payload, error_message, attempts)
         VALUES ($1, $2, $3, $4, $5)`,
        ['notifications', String(job.id), JSON.stringify(job.data), err.message, job.attemptsMade]
      )
      .catch((dbErr) => logger.error({ dbErr }, 'Failed to record dead-letter job'));
  }
});

const reconciliationWorker = new Worker(
  'reconciliation',
  async () => {
    const { rows: intents } = await pool.query(
      "SELECT provider_intent_id AS id, amount::text FROM payment_intents WHERE state = 'POSTED'"
    );
    const { rows: events } = await pool.query(
      `SELECT payload->>'providerIntentId' AS id,
              COALESCE(payload->>'settledAmount', '0.0000') AS amount
         FROM provider_events
        WHERE event_type = 'payment_intent.succeeded'`
    );

    const res = await fetch(`${config.RISK_SERVICE_URL}/calc/reconcile`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Service-Token': config.RISK_SERVICE_TOKEN,
      },
      body: JSON.stringify({ internal_records: intents, provider_records: events }),
    });
    if (!res.ok) throw new Error(`Reconciliation risk service error: ${res.status}`);
    const report = (await res.json()) as {
      mismatches: Array<{ id: string; internal_amount: string; provider_amount: string }>;
      missing_provider: Array<{ id: string; internal_amount: string }>;
      missing_internal: Array<{ id: string; provider_amount: string }>;
    };

    for (const m of report.mismatches) {
      await pool.query(
        `INSERT INTO settlements (provider, provider_event_id, expected_amount, settled_amount, status, details)
         VALUES ($1, $2, $3, $4, 'MISMATCH', $5)`,
        [config.PAYMENT_PROVIDER, m.id, m.internal_amount, m.provider_amount, JSON.stringify(m)]
      );
    }
    for (const mp of report.missing_provider) {
      await pool.query(
        `INSERT INTO settlements (provider, provider_event_id, expected_amount, settled_amount, status, details)
         VALUES ($1, $2, $3, 0.0000, 'MISSING_PROVIDER', $4)`,
        [config.PAYMENT_PROVIDER, mp.id, mp.internal_amount, JSON.stringify(mp)]
      );
    }
    logger.info(
      { mismatches: report.mismatches.length, missingProvider: report.missing_provider.length },
      'Reconciliation job completed'
    );
  },
  { connection: redisConnection as never }
);

logger.info('FinCore BullMQ workers started');

async function shutdown(signal: string) {
  logger.info({ signal }, 'Worker shutting down');
  await notificationWorker.close();
  await reconciliationWorker.close();
  await notificationQueue.close();
  await pool.end().catch(() => {});
  await redisConnection.quit().catch(() => {});
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
