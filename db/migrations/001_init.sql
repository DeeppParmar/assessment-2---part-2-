CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Users & Auth
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('customer','support_agent','ops_analyst','finance_admin','platform_admin')),
  full_name TEXT NOT NULL,
  phone TEXT,
  mfa_secret TEXT,
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SUSPENDED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_users_role ON users(role);

CREATE TABLE refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_refresh_tokens_user ON refresh_tokens(user_id);

-- 2. Wallets & Double-Entry Ledger
CREATE TABLE wallets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  wallet_type TEXT NOT NULL DEFAULT 'USER' CHECK (wallet_type IN ('USER','SYSTEM_TREASURY','SYSTEM_CLEARING','SYSTEM_FEES')),
  normal_side TEXT NOT NULL DEFAULT 'CREDIT' CHECK (normal_side IN ('DEBIT','CREDIT')),
  balance NUMERIC(19,4) NOT NULL DEFAULT 0.0000 CHECK (balance >= 0),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','FROZEN','CLOSED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, currency, wallet_type)
);
CREATE INDEX idx_wallets_user ON wallets(user_id);

CREATE TABLE journals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_type TEXT NOT NULL CHECK (reference_type IN ('TRANSFER','PAYMENT_INTENT','REFUND','REVERSAL','SEED','FEE')),
  reference_id UUID NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_journals_ref ON journals(reference_type, reference_id);

CREATE TABLE entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_id UUID NOT NULL REFERENCES journals(id),
  wallet_id UUID NOT NULL REFERENCES wallets(id),
  direction TEXT NOT NULL CHECK (direction IN ('DEBIT','CREDIT')),
  amount NUMERIC(19,4) NOT NULL CHECK (amount > 0),
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_entries_wallet_created ON entries(wallet_id, created_at DESC);
CREATE INDEX idx_entries_journal ON entries(journal_id);

-- Append-only enforcement on journals & entries
CREATE OR REPLACE FUNCTION forbid_update_delete() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION '% is append-only; % is not permitted', TG_TABLE_NAME, TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_journals_immutable BEFORE UPDATE OR DELETE ON journals
  FOR EACH ROW EXECUTE FUNCTION forbid_update_delete();

CREATE TRIGGER trg_entries_immutable BEFORE UPDATE OR DELETE ON entries
  FOR EACH ROW EXECUTE FUNCTION forbid_update_delete();

-- Deferrable invariant: SUM(DEBIT) = SUM(CREDIT) per journal at COMMIT
CREATE OR REPLACE FUNCTION check_journal_balanced() RETURNS TRIGGER AS $$
DECLARE
  v_debit NUMERIC(19,4);
  v_credit NUMERIC(19,4);
  v_count INT;
BEGIN
  SELECT COUNT(*),
         COALESCE(SUM(CASE WHEN direction = 'DEBIT' THEN amount ELSE 0 END), 0),
         COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount ELSE 0 END), 0)
    INTO v_count, v_debit, v_credit
    FROM entries
   WHERE journal_id = COALESCE(NEW.journal_id, OLD.journal_id);

  IF v_count < 2 OR v_debit <> v_credit THEN
    RAISE EXCEPTION 'Unbalanced journal %: debits=% credits=% count=%',
      COALESCE(NEW.journal_id, OLD.journal_id), v_debit, v_credit, v_count;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_entries_balanced
  AFTER INSERT ON entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_journal_balanced();

-- Deferrable invariant: wallet.balance = sum of entries at COMMIT
CREATE OR REPLACE FUNCTION check_wallet_balance_matches_entries() RETURNS TRIGGER AS $$
DECLARE
  v_expected NUMERIC(19,4);
  v_actual NUMERIC(19,4);
BEGIN
  SELECT w.balance,
         COALESCE(SUM(CASE WHEN e.direction = w.normal_side THEN e.amount ELSE -e.amount END), 0)
    INTO v_actual, v_expected
    FROM wallets w
    LEFT JOIN entries e ON e.wallet_id = w.id
   WHERE w.id = NEW.id
   GROUP BY w.id, w.balance;

  IF v_actual <> v_expected THEN
    RAISE EXCEPTION 'Wallet % balance mismatch: actual=% expected=%', NEW.id, v_actual, v_expected;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_wallet_balance_invariant
  AFTER INSERT OR UPDATE OF balance ON wallets
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_wallet_balance_matches_entries();

-- 3. Beneficiaries & Transfers
CREATE TABLE beneficiaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  target_wallet_id UUID NOT NULL REFERENCES wallets(id),
  is_verified BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, target_wallet_id)
);
CREATE INDEX idx_beneficiaries_user ON beneficiaries(user_id);

CREATE TABLE idempotency_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  idem_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  status_code INT NOT NULL,
  response_body JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, idem_key)
);

CREATE TABLE transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_wallet_id UUID NOT NULL REFERENCES wallets(id),
  receiver_wallet_id UUID NOT NULL REFERENCES wallets(id),
  initiated_by UUID NOT NULL REFERENCES users(id),
  amount NUMERIC(19,4) NOT NULL CHECK (amount > 0),
  fee_amount NUMERIC(19,4) NOT NULL DEFAULT 0.0000 CHECK (fee_amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  state TEXT NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING','POSTED','FAILED','REVERSED')),
  idempotency_key TEXT NOT NULL,
  journal_id UUID REFERENCES journals(id),
  reversal_journal_id UUID REFERENCES journals(id),
  failure_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (sender_wallet_id <> receiver_wallet_id)
);
CREATE INDEX idx_transfers_sender ON transfers(sender_wallet_id, created_at DESC);
CREATE INDEX idx_transfers_receiver ON transfers(receiver_wallet_id, created_at DESC);
CREATE INDEX idx_transfers_state ON transfers(state);

CREATE OR REPLACE FUNCTION enforce_transfer_state_transition() RETURNS TRIGGER AS $$
BEGIN
  IF OLD.state = NEW.state THEN
    RETURN NEW;
  END IF;
  IF OLD.state = 'PENDING' AND NEW.state IN ('POSTED','FAILED') THEN
    RETURN NEW;
  END IF;
  IF OLD.state = 'POSTED' AND NEW.state = 'REVERSED' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Invalid transfer state transition: % -> %', OLD.state, NEW.state;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_transfer_state BEFORE UPDATE OF state ON transfers
  FOR EACH ROW EXECUTE FUNCTION enforce_transfer_state_transition();

-- 4. Holds, Payment Intents, Refunds, Provider Events, Reconciliation
CREATE TABLE holds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id UUID NOT NULL REFERENCES wallets(id),
  amount NUMERIC(19,4) NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','RELEASED','CAPTURED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_holds_wallet ON holds(wallet_id);

CREATE TABLE payment_intents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  wallet_id UUID NOT NULL REFERENCES wallets(id),
  amount NUMERIC(19,4) NOT NULL CHECK (amount > 0),
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  provider TEXT NOT NULL DEFAULT 'MOCK',
  provider_intent_id TEXT UNIQUE,
  state TEXT NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING','POSTED','FAILED','REVERSED')),
  journal_id UUID REFERENCES journals(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_payment_intents_user ON payment_intents(user_id, created_at DESC);

CREATE TABLE refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_intent_id UUID NOT NULL REFERENCES payment_intents(id),
  amount NUMERIC(19,4) NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING','POSTED','FAILED')),
  journal_id UUID REFERENCES journals(id),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE provider_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL,
  provider_event_id TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  processed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL,
  provider_event_id TEXT,
  expected_amount NUMERIC(19,4) NOT NULL,
  settled_amount NUMERIC(19,4) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL CHECK (status IN ('MATCHED','MISMATCH','MISSING_INTERNAL','MISSING_PROVIDER')),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Disputes, Risk Alerts, Notifications, Audit Log
CREATE TABLE disputes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  transfer_id UUID NOT NULL REFERENCES transfers(id),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','UNDER_REVIEW','RESOLVED_REFUND','RESOLVED_REJECTED')),
  resolution_note TEXT,
  assigned_to UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_disputes_user ON disputes(user_id, created_at DESC);
CREATE INDEX idx_disputes_status ON disputes(status);

CREATE TABLE risk_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  user_id UUID REFERENCES users(id),
  score NUMERIC(5,2) NOT NULL,
  flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  advisory TEXT NOT NULL DEFAULT 'decision support, not proof of fraud',
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','REVIEWED','DISMISSED','ESCALATED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_risk_alerts_status ON risk_alerts(status, created_at DESC);

CREATE TABLE failed_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_name TEXT NOT NULL,
  job_id TEXT NOT NULL,
  payload JSONB NOT NULL,
  error_message TEXT NOT NULL,
  attempts INT NOT NULL DEFAULT 1,
  replayed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES users(id),
  actor_role TEXT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  request_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_log_created ON audit_log(created_at DESC);
CREATE INDEX idx_audit_log_actor ON audit_log(actor_id, created_at DESC);

CREATE TRIGGER trg_audit_immutable BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION forbid_update_delete();
