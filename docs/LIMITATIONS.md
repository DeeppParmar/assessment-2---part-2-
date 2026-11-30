# FinCore Known Limitations & Mocks

1. **MOCK Payment Provider (`api/src/routes/payments.ts`)**: Default `PAYMENT_PROVIDER=MOCK` generates synthetic `mock_pi_*` intent IDs and verifies HMAC-SHA256 webhooks signed with `MOCK_WEBHOOK_SECRET`. Optional `PAYMENT_PROVIDER=STRIPE` uses a test-mode stub identifier without live Stripe API calls unless extended.
2. **MOCK SMS Sandbox (`api/src/worker.ts`)**: SMS notifications are logged as structured `MOCK SMS dispatched` events instead of calling a paid carrier gateway. Email notifications use the local Mailpit SMTP sandbox (`http://localhost:8025`).
3. **Risk Engine (`risk/app/risk_engine.py`)**: Rule-based scoring on synthetic features; every response explicitly states `"decision support, not proof of fraud"`.
4. **Simulated Funds**: All seeded balances and ledger entries represent synthetic test funds only; no real banking rails or credentials are used.
5. **Staging/Prod Deployment (`deploy.yml`)**: Staging/production SSH/cloud host commands are templated because no external cloud VM/DNS is provisioned in this local repository.
