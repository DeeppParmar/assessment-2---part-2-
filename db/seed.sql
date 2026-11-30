-- Deterministic synthetic seed data for FinCore (Demo password: DemoPass123!)
BEGIN;

INSERT INTO users (id, email, password_hash, role, full_name, phone, mfa_enabled)
VALUES
  ('10000000-0000-4000-8000-000000000001', 'alice@fincore.test', 'SEED_NEEDS_ARGON2', 'customer', 'Alice Mercer', '+15550000001', FALSE),
  ('10000000-0000-4000-8000-000000000002', 'bob@fincore.test', 'SEED_NEEDS_ARGON2', 'customer', 'Bob Vance', '+15550000002', FALSE),
  ('10000000-0000-4000-8000-000000000003', 'support@fincore.test', 'SEED_NEEDS_ARGON2', 'support_agent', 'Samira Support', '+15550000003', FALSE),
  ('10000000-0000-4000-8000-000000000004', 'ops@fincore.test', 'SEED_NEEDS_ARGON2', 'ops_analyst', 'Omar Ops', '+15550000004', FALSE),
  ('10000000-0000-4000-8000-000000000005', 'finance@fincore.test', 'SEED_NEEDS_ARGON2', 'finance_admin', 'Fiona Finance', '+15550000005', FALSE),
  ('10000000-0000-4000-8000-000000000006', 'admin@fincore.test', 'SEED_NEEDS_ARGON2', 'platform_admin', 'Paul Platform', '+15550000006', FALSE),
  ('10000000-0000-4000-8000-000000000007', 'carol@fincore.test', 'SEED_NEEDS_ARGON2', 'customer', 'Carol Chen', '+15550000007', FALSE)
ON CONFLICT (email) DO NOTHING;

-- System wallets (Treasury uses DEBIT normal_side so funding credits users and debits treasury, keeping all balances >= 0)
INSERT INTO wallets (id, user_id, currency, wallet_type, normal_side, balance)
VALUES
  ('20000000-0000-4000-8000-000000000000', '10000000-0000-4000-8000-000000000006', 'USD', 'SYSTEM_TREASURY', 'DEBIT', 0.0000),
  ('20000000-0000-4000-8000-000000000098', '10000000-0000-4000-8000-000000000006', 'USD', 'SYSTEM_CLEARING', 'CREDIT', 0.0000),
  ('20000000-0000-4000-8000-000000000099', '10000000-0000-4000-8000-000000000006', 'USD', 'SYSTEM_FEES', 'CREDIT', 0.0000),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'USD', 'USER', 'CREDIT', 0.0000),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'USD', 'USER', 'CREDIT', 0.0000),
  ('20000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000007', 'USD', 'USER', 'CREDIT', 0.0000)
ON CONFLICT (id) DO NOTHING;

-- Initial balanced funding journal if Alice has 0 balance
DO $$
DECLARE
  v_bal NUMERIC(19,4);
  v_jid UUID := '30000000-0000-4000-8000-000000000001';
BEGIN
  SELECT balance INTO v_bal FROM wallets WHERE id = '20000000-0000-4000-8000-000000000001';
  IF v_bal = 0 THEN
    INSERT INTO journals (id, reference_type, reference_id, description)
    VALUES (v_jid, 'SEED', v_jid, 'Initial synthetic wallet funding');

    INSERT INTO entries (journal_id, wallet_id, direction, amount, currency) VALUES
      (v_jid, '20000000-0000-4000-8000-000000000000', 'DEBIT', 5000.0000, 'USD'),
      (v_jid, '20000000-0000-4000-8000-000000000001', 'CREDIT', 5000.0000, 'USD'),
      (v_jid, '20000000-0000-4000-8000-000000000000', 'DEBIT', 2500.0000, 'USD'),
      (v_jid, '20000000-0000-4000-8000-000000000002', 'CREDIT', 2500.0000, 'USD');

    UPDATE wallets SET balance = 7500.0000 WHERE id = '20000000-0000-4000-8000-000000000000';
    UPDATE wallets SET balance = 5000.0000 WHERE id = '20000000-0000-4000-8000-000000000001';
    UPDATE wallets SET balance = 2500.0000 WHERE id = '20000000-0000-4000-8000-000000000002';
  END IF;
END $$;

DO $$
DECLARE
  v_cbal NUMERIC(19,4);
  v_cjid UUID := '30000000-0000-4000-8000-000000000007';
BEGIN
  SELECT balance INTO v_cbal FROM wallets WHERE id = '20000000-0000-4000-8000-000000000007';
  IF v_cbal = 0 THEN
    INSERT INTO journals (id, reference_type, reference_id, description)
    VALUES (v_cjid, 'SEED', v_cjid, 'Initial synthetic wallet funding (Carol)');

    INSERT INTO entries (journal_id, wallet_id, direction, amount, currency) VALUES
      (v_cjid, '20000000-0000-4000-8000-000000000000', 'DEBIT', 1000.0000, 'USD'),
      (v_cjid, '20000000-0000-4000-8000-000000000007', 'CREDIT', 1000.0000, 'USD');

    UPDATE wallets SET balance = balance + 1000.0000 WHERE id = '20000000-0000-4000-8000-000000000000';
    UPDATE wallets SET balance = 1000.0000 WHERE id = '20000000-0000-4000-8000-000000000007';
  END IF;
END $$;

INSERT INTO beneficiaries (id, user_id, name, target_wallet_id, is_verified)
VALUES
  ('40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Bob Vance (USD)', '20000000-0000-4000-8000-000000000002', TRUE)
ON CONFLICT (user_id, target_wallet_id) DO NOTHING;

COMMIT;
