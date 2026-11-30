# FinCore Deployment & Recovery Guide [A14]

## Environments
- **Local**: `.env.local.example` -> `.env`, `docker-compose.yml`
- **Staging**: `.env.staging.example`, `docker-compose.prod.yml`
- **Production-like**: `.env.prod.example`, `docker-compose.prod.yml` + `Caddyfile` (HTTPS via Let's Encrypt or local TLS; Postgres & Redis are on private `fincore_net` with zero published ports).

## Deploy Steps
1. Copy `.env.prod.example` to `.env` and populate real secrets (never commit `.env`).
2. Start stack: `docker compose -f docker-compose.prod.yml up -d --build`
3. Run migrations: `docker compose -f docker-compose.prod.yml run --rm api node dist/db/migrate-seed.js`
4. Verify `/ready` and `/metrics` endpoints.

## Encrypted Backup & Restore Drill
- Backup: run `backup.bat` -> writes AES-256-CBC encrypted dump to `evidence\backup.sql.enc`.
- Restore & Verify: run `restore.bat` -> decrypts, restores, and runs journal/wallet balance verification query.
