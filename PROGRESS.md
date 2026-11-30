# FinCore Implementation Progress

## P0: Scaffold, Compose, Migrations, Seed, Bats [A03, A09]
- [x] Monorepo dirs (`web/ api/ risk/ db/migrations/ scripts/ docs/ evidence/ .github/`)
- [x] `.env.example`, `.env.local.example`, `.env.staging.example`, `.env.prod.example`
- [x] `docker-compose.yml` (postgres, redis, mailpit, api, risk, worker, web; non-root, private net, healthchecks)
- [x] `db/migrations/001_init.sql` (NUMERIC(19,4), append-only ledger triggers, balance=sum invariant, states)
- [x] `db/seed.sql` (all 5 roles, wallets, beneficiaries, initial balances)
- [x] `setup.bat`, `run.bat`, `test.bat`, `demo.bat`, `stop.bat`, `collect.bat` (<=10 lines each)

## P1: Core API [A02, A04, A07]
- [x] Express + TS + pg + zod + pino + prom-client + `/health` + `/ready` + graceful shutdown
- [x] Auth: argon2, JWT 15m, rotating hashed refresh tokens, TOTP MFA (otplib), step-up re-auth, rate limit
- [x] RBAC (5 roles) + ownership checks + append-only `audit_log`
- [x] Customers, wallets, beneficiaries, transfers (FOR UPDATE ordered by id, Idempotency-Key), payment-intents, refunds, reversals, disputes, statements
- [x] Consistent `{error:{code,message,requestId}}`, cursor pagination, filters

## P2: Risk & Financial Calculations Service [A05, A06]
- [x] FastAPI + Pydantic + Decimal (`ROUND_HALF_EVEN`) + `/health`
- [x] Fee, interest, statement, reconciliation calculations + boundary tests
- [x] Risk scoring (velocity, outlier, round-amount, new-beneficiary+large) + "decision support, not proof of fraud"
- [x] `risk/benchmark.py` with sample I/O

## P3: Payments, Sandbox Notifications, Worker, Reconciliation [A08]
- [x] Payment provider adapter (MOCK HMAC-SHA256 signed webhooks + optional Stripe test mode)
- [x] Webhook handler (`UNIQUE(provider_event_id)` dedupe, timestamp tolerance)
- [x] BullMQ worker (email via Mailpit, SMS logged MOCK, dead-letter queue, reconciliation job)

## P4: Next.js Frontend & Ops Console [A01]
- [x] Login (+ MFA/step-up), Dashboard ("SIMULATED FUNDS" badge, state chips)
- [x] Beneficiaries, Transfer, Paginated History, Disputes, Statements
- [x] Ops Console (risk alerts, reconciliation, disputes, audit log) + role nav + a11y

## P5: Tests, Capstone, Incident Sim [A12, A15]
- [x] API + Risk + Web + 1 Playwright E2E tests (insufficient funds, dupes, 50 concurrent transfers, reversal, webhook x5, rounding, failed settlement, invariants)
- [x] `scripts/capstone.mjs` (PASS/FAIL table) & `scripts/incident-sim.mjs` & `docs/INCIDENT-001.md`

## P6: DevOps & Recovery [A10, A11, A14]
- [x] `.github/workflows/ci.yml` & `deploy.yml`, `CODEOWNERS`, PR template, `commitlint.config.cjs`
- [x] `docker-compose.prod.yml` + `Caddyfile`, `backup.bat`, `restore.bat`, `docs/HOTFIX.md`, `docs/DEPLOY.md`

## P7: Docs & Submission Package [A13]
- [x] `docs/openapi.yaml` (served at `/docs`), `scripts/gen-postman.mjs`, `README.md` (Mermaid diagrams, data-ownership, trade-offs)
- [x] `docs/A01.md`-`docs/A15.md` (<=20 lines each), `docs/LIMITATIONS.md`, `docs/MANUAL_STEPS.md`
