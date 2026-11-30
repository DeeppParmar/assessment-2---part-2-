import crypto from 'crypto';
import { pool } from '../db/pool';
import { config } from '../config';

const BASE = `http://localhost:${config.PORT}/api/v1`;
const ALICE_WALLET = '20000000-0000-4000-8000-000000000001';
const BOB_WALLET = '20000000-0000-4000-8000-000000000002';

async function api(path: string, opts: RequestInit = {}) {
  const res = await fetch(`${BASE}${path}`, opts);
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

async function main() {
  const rows: Array<{ check: string; status: 'PASS' | 'FAIL'; detail: string }> = [];

  const aLogin = await api('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'alice@fincore.test', password: 'DemoPass123!' }),
  });
  const fLogin = await api('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'finance@fincore.test', password: 'DemoPass123!' }),
  });
  const aliceToken = aLogin.body.accessToken;
  const financeToken = fLogin.body.accessToken;

  // 1. Concurrent transfers (20x)
  const conc = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      api('/transfers', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${aliceToken}`,
          'Idempotency-Key': `cap-conc-${Date.now()}-${i}`,
        },
        body: JSON.stringify({ senderWalletId: ALICE_WALLET, receiverWalletId: BOB_WALLET, amount: '1.0000' }),
      })
    )
  );
  const concOk = conc.filter((r) => r.status === 201).length === 20;
  rows.push({ check: '20 Concurrent Transfers', status: concOk ? 'PASS' : 'FAIL', detail: `${conc.filter((r) => r.status === 201).length}/20 posted` });

  // 2. Duplicate webhook x5
  const pi = await api('/payments/intents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
    body: JSON.stringify({ walletId: ALICE_WALLET, amount: '15.0000' }),
  });
  const evt = {
    eventId: `cap_evt_${Date.now()}`,
    eventType: 'payment_intent.succeeded',
    providerIntentId: pi.body.paymentIntent.provider_intent_id,
    settledAmount: '15.0000',
  };
  const ts = Math.floor(Date.now() / 1000).toString();
  const sig = crypto.createHmac('sha256', config.MOCK_WEBHOOK_SECRET).update(`${ts}.${JSON.stringify(evt)}`).digest('hex');
  const whResults = [];
  for (let i = 0; i < 5; i++) {
    whResults.push(
      await api('/payments/webhooks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-FinCore-Timestamp': ts, 'X-FinCore-Signature': sig },
        body: JSON.stringify(evt),
      })
    );
  }
  const dedupeOk = whResults[0].body.deduplicated === false && whResults.slice(1).every((r) => r.body.deduplicated === true);
  rows.push({ check: 'Webhook Replay x5 Dedupe', status: dedupeOk ? 'PASS' : 'FAIL', detail: '1 processed, 4 deduplicated' });

  // 3. Failed settlement
  const piFail = await api('/payments/intents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
    body: JSON.stringify({ walletId: ALICE_WALLET, amount: '10.0000' }),
  });
  const evtFail = {
    eventId: `cap_fail_${Date.now()}`,
    eventType: 'payment_intent.failed',
    providerIntentId: piFail.body.paymentIntent.provider_intent_id,
  };
  const sigFail = crypto.createHmac('sha256', config.MOCK_WEBHOOK_SECRET).update(`${ts}.${JSON.stringify(evtFail)}`).digest('hex');
  const whFail = await api('/payments/webhooks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-FinCore-Timestamp': ts, 'X-FinCore-Signature': sigFail },
    body: JSON.stringify(evtFail),
  });
  rows.push({ check: 'Failed Settlement Handling', status: whFail.body.status === 'FAILED' ? 'PASS' : 'FAIL', detail: `status=${whFail.body.status}` });

  // 4. Reversal
  const revTarget = conc[0].body.transfer.id;
  const rev = await api(`/transfers/${revTarget}/reverse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${financeToken}` },
    body: JSON.stringify({ reason: 'Capstone reversal check' }),
  });
  rows.push({ check: 'Transfer Reversal', status: rev.body.transfer?.state === 'REVERSED' ? 'PASS' : 'FAIL', detail: `state=${rev.body.transfer?.state}` });

  // 5. Ledger invariants
  const inv = await pool.query(`
    SELECT COUNT(*)::int AS unbalanced
      FROM (
        SELECT journal_id
          FROM entries
         GROUP BY journal_id
        HAVING SUM(CASE WHEN direction='DEBIT' THEN amount ELSE 0 END) <>
               SUM(CASE WHEN direction='CREDIT' THEN amount ELSE 0 END)
      ) s
  `);
  const balCheck = await pool.query(`
    SELECT COUNT(*)::int AS mismatches
      FROM wallets w
      LEFT JOIN entries e ON e.wallet_id = w.id
     GROUP BY w.id, w.balance, w.normal_side
    HAVING w.balance <> COALESCE(SUM(CASE WHEN e.direction = w.normal_side THEN e.amount ELSE -e.amount END), 0)
  `);
  const invOk = inv.rows[0].unbalanced === 0 && balCheck.rowCount === 0;
  rows.push({ check: 'Ledger Balance Invariants', status: invOk ? 'PASS' : 'FAIL', detail: `unbalanced=${inv.rows[0].unbalanced}` });

  console.log('\n=== FinCore Capstone Verification ===');
  console.table(rows);
  await pool.end();
  if (rows.some((r) => r.status === 'FAIL')) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
