# FinCore — Simulated Digital Wallet, Ledger & Payment Platform

> **Educational / Sandbox Only**: All funds, balances, payment intents, and risk scores use synthetic data. Real banking credentials are prohibited.

## Prerequisites (Host)
- **Docker Desktop** (with Docker Compose v2)
- **Git**

All builds, migrations, tests, and servers run inside Docker containers via `.bat` scripts.

## Quick Start
1. **Setup (build, migrate, seed all 5 roles)**: run `setup.bat`
2. **Start stack & view URLs/logins**: run `run.bat`
   - Web UI: `http://localhost:3000`
   - API Swagger Docs: `http://localhost:4000/docs`
   - Risk FastAPI Docs: `http://localhost:8000/docs`
   - Mailpit Email Sandbox: `http://localhost:8025`
3. **Run all test suites** (Vitest API, pytest Risk, RTL Web, Playwright E2E -> `evidence/*.log`): run `test.bat`
4. **Run Capstone & Incident Simulation** (prints PASS/FAIL table -> `evidence/`): run `demo.bat`
5. **Collect submission bundle** (`submission_package.zip`): run `collect.bat`
6. **Stop stack**: run `stop.bat`

### Demo Logins (Password: `DemoPass123!`)
| Email | Role |
|---|---|
| `alice@fincore.test` | `customer` |
| `bob@fincore.test` | `customer` |
| `carol@fincore.test` | `customer` |
| `support@fincore.test` | `support_agent` |
| `ops@fincore.test` | `ops_analyst` |
| `finance@fincore.test` | `finance_admin` |
| `admin@fincore.test` | `platform_admin` |

## Architecture

```mermaid
flowchart LR
  User["Browser (Next.js Web :3000)"] -->|"REST /api/v1"| API["Express API (:4000)"]
  API -->|"SQL Transactions & Locks"| PG[("PostgreSQL 16")]
  API -->|"Queues (BullMQ)"| Redis[("Redis 7")]
  API -->|"HTTP + X-Service-Token"| Risk["FastAPI Risk & Calc (:8000)"]
  Worker["BullMQ Worker"] -->|"Consume Jobs"| Redis
  Worker -->|"SMTP"| Mailpit["Mailpit (:8025)"]
  Worker -->|"Reconcile / Dead-letter"| PG
```

## Database ER Diagram

```mermaid
erDiagram
  users ||--o{ wallets : owns
  users ||--o{ beneficiaries : saves
  wallets ||--o{ entries : records
  journals ||--|{ entries : balances
  wallets ||--o{ transfers : sends_receives
  users ||--o{ disputes : opens
  payment_intents ||--o{ refunds : has
```

## Transfer Data-Flow

```mermaid
sequenceDiagram
  participant C as Client
  participant A as Express API
  participant DB as PostgreSQL
  participant R as FastAPI Risk
  C->>A: POST /transfers (Idempotency-Key)
  A->>DB: BEGIN -> Check idempotency_keys
  A->>DB: SELECT wallets ORDER BY id FOR UPDATE
  A->>DB: INSERT transfer, journal, 2x entries, audit_log -> COMMIT
  A->>R: POST /risk/score (timeout 1.5s, 2 attempts)
  R-->>A: score + "decision support, not proof of fraud"
  A-->>C: 201 Created
```

## Data Ownership & Trade-Offs
| Service | Owns | Rationale |
|---|---|---|
| `api` (Express + `pg`) | `users`, `wallets`, `journals`, `entries`, `transfers`, `payment_intents`, `disputes`, `audit_log` | Raw `pg` chosen over ORM for explicit `SELECT ... FOR UPDATE` deterministic lock ordering and zero hidden N+1 queries. |
| `risk` (FastAPI) | Stateless (no DB tables) | Python `Decimal` (`ROUND_HALF_EVEN`) avoids JS IEEE-754 float precision bugs and isolates scoring/reconciliation math. |
| `worker` (BullMQ) | Async delivery & reconciliation | Retries transient failures, writes exhausted jobs to `failed_jobs` dead-letter table for controlled replay. |

## Deployment & Recovery
See [docs/DEPLOY.md](docs/DEPLOY.md), [docs/HOTFIX.md](docs/HOTFIX.md), [docs/LIMITATIONS.md](docs/LIMITATIONS.md), and [docs/MANUAL_STEPS.md](docs/MANUAL_STEPS.md).
