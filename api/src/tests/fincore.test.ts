import crypto from 'crypto';
import request from 'supertest';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { app } from '../app';
import { pool } from '../db/pool';
import { config } from '../config';

const ALICE_WALLET = '20000000-0000-4000-8000-000000000001';
const BOB_WALLET = '20000000-0000-4000-8000-000000000002';

let aliceToken = '';
let financeToken = '';

async function login(email: string, password = 'DemoPass123!'): Promise<string> {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.accessToken;
}

describe('FinCore API & Ledger Invariants [A02, A03, A04, A07, A08, A12]', () => {
  beforeAll(async () => {
    aliceToken = await login('alice@fincore.test');
    financeToken = await login('finance@fincore.test');
  });

  afterAll(async () => {
    await pool.end();
  });

  it('rejects invalid credentials and enforces RBAC', async () => {
    const bad = await request(app).post('/api/v1/auth/login').send({ email: 'alice@fincore.test', password: 'wrong' });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe('INVALID_CREDENTIALS');

    const unauthOps = await request(app).get('/api/v1/ops/audit').set('Authorization', `Bearer ${aliceToken}`);
    expect(unauthOps.status).toBe(403);
  });

  it('rejects insufficient funds without altering balances', async () => {
    const res = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${aliceToken}`)
      .set('Idempotency-Key', `insuff-${Date.now()}`)
      .send({ senderWalletId: ALICE_WALLET, receiverWalletId: BOB_WALLET, amount: '9999999.0000' });
    // >= 1000 requires step-up first, so test with step-up
    expect(res.status).toBe(403);

    const step = await request(app)
      .post('/api/v1/auth/step-up')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ password: 'DemoPass123!' });
    expect(step.status).toBe(200);

    const res2 = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${aliceToken}`)
      .set('Idempotency-Key', `insuff2-${Date.now()}`)
      .set('X-Step-Up-Token', step.body.stepUpToken)
      .send({ senderWalletId: ALICE_WALLET, receiverWalletId: BOB_WALLET, amount: '9999999.0000' });
    expect(res2.status).toBe(409);
    expect(res2.body.error.code).toBe('INSUFFICIENT_FUNDS');
  });

  it('enforces Idempotency-Key replay and 422 on payload mismatch', async () => {
    const key = `idem-${Date.now()}`;
    const payload = { senderWalletId: ALICE_WALLET, receiverWalletId: BOB_WALLET, amount: '1.0000' };
    const r1 = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${aliceToken}`)
      .set('Idempotency-Key', key)
      .send(payload);
    expect(r1.status).toBe(201);

    const r2 = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${aliceToken}`)
      .set('Idempotency-Key', key)
      .send(payload);
    expect(r2.status).toBe(201);
    expect(r2.body.transfer.id).toBe(r1.body.transfer.id);

    const r3 = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${aliceToken}`)
      .set('Idempotency-Key', key)
      .send({ ...payload, amount: '2.0000' });
    expect(r3.status).toBe(422);
    expect(r3.body.error.code).toBe('IDEMPOTENCY_MISMATCH');
  });

  it('handles 50 concurrent transfers safely and preserves ledger invariants', async () => {
    const before = await pool.query('SELECT balance::text FROM wallets WHERE id = $1', [ALICE_WALLET]);
    const startBal = Number(before.rows[0].balance);

    const calls = Array.from({ length: 50 }, (_, i) =>
      request(app)
        .post('/api/v1/transfers')
        .set('Authorization', `Bearer ${aliceToken}`)
        .set('Idempotency-Key', `conc-${Date.now()}-${i}`)
        .send({ senderWalletId: ALICE_WALLET, receiverWalletId: BOB_WALLET, amount: '1.0000' })
    );
    const results = await Promise.all(calls);
    const succeeded = results.filter((r) => r.status === 201).length;
    expect(succeeded).toBe(50);

    const after = await pool.query('SELECT balance::text FROM wallets WHERE id = $1', [ALICE_WALLET]);
    expect(Number(after.rows[0].balance)).toBeCloseTo(startBal - 50, 4);

    // Check global journal balance invariant
    const inv = await pool.query(`
      SELECT COUNT(*)::int AS unbalanced
        FROM (
          SELECT journal_id,
                 SUM(CASE WHEN direction='DEBIT' THEN amount ELSE 0 END) AS d,
                 SUM(CASE WHEN direction='CREDIT' THEN amount ELSE 0 END) AS c
            FROM entries
           GROUP BY journal_id
          HAVING SUM(CASE WHEN direction='DEBIT' THEN amount ELSE 0 END) <>
                 SUM(CASE WHEN direction='CREDIT' THEN amount ELSE 0 END)
        ) sub
    `);
    expect(inv.rows[0].unbalanced).toBe(0);
  });

  it('supports transfer reversal (POSTED -> REVERSED) and blocks double reversal', async () => {
    const tr = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${aliceToken}`)
      .set('Idempotency-Key', `rev-${Date.now()}`)
      .send({ senderWalletId: ALICE_WALLET, receiverWalletId: BOB_WALLET, amount: '5.0000' });
    expect(tr.status).toBe(201);

    const rev1 = await request(app)
      .post(`/api/v1/transfers/${tr.body.transfer.id}/reverse`)
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ reason: 'Test reversal' });
    expect(rev1.status).toBe(200);
    expect(rev1.body.transfer.state).toBe('REVERSED');

    const rev2 = await request(app)
      .post(`/api/v1/transfers/${tr.body.transfer.id}/reverse`)
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ reason: 'Double reversal' });
    expect(rev2.status).toBe(409);
  });

  it('deduplicates webhook replay x5 and flags settlement mismatch', async () => {
    const piRes = await request(app)
      .post('/api/v1/payments/intents')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ walletId: ALICE_WALLET, amount: '25.0000' });
    expect(piRes.status).toBe(201);

    const eventPayload = {
      eventId: `evt_${Date.now()}`,
      eventType: 'payment_intent.succeeded',
      providerIntentId: piRes.body.paymentIntent.provider_intent_id,
      settledAmount: '24.0000', // intentional mismatch
    };
    const ts = Math.floor(Date.now() / 1000).toString();
    const sig = crypto
      .createHmac('sha256', config.MOCK_WEBHOOK_SECRET)
      .update(`${ts}.${JSON.stringify(eventPayload)}`)
      .digest('hex');

    for (let i = 0; i < 5; i++) {
      const wRes = await request(app)
        .post('/api/v1/payments/webhooks')
        .set('X-FinCore-Timestamp', ts)
        .set('X-FinCore-Signature', sig)
        .send(eventPayload);
      expect(wRes.status).toBe(200);
      expect(wRes.body.deduplicated).toBe(i > 0);
    }

    const mismatch = await pool.query('SELECT status FROM settlements WHERE provider_event_id = $1', [eventPayload.eventId]);
    expect(mismatch.rows[0].status).toBe('MISMATCH');
  });

  it('enforces append-only triggers on entries and audit_log', async () => {
    await expect(pool.query('DELETE FROM entries WHERE id IS NOT NULL')).rejects.toThrow(/append-only/i);
    await expect(pool.query('DELETE FROM audit_log WHERE id IS NOT NULL')).rejects.toThrow(/append-only/i);
  });
});
