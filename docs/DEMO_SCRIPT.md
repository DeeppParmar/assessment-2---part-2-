# FinCore End-to-End Video Recording & Testing Guide

1. **Launch Everything (1 File)**: Double-click `run_local.bat`. Wait ~15s while it starts PostgreSQL, seeds all 5 roles, launches Risk (`uvicorn`), API, and Web, runs `pytest` + `benchmark.py` + `capstone.js` + `incident-sim.js`, builds `submission_package.zip`, and opens `http://localhost:3000`.
2. **Customer Login (`/login`)**: Sign in with `alice@fincore.test` / `DemoPass123!`.
3. **Dashboard (`/`)**: Show the `SIMULATED FUNDS` badge, wallet balance, state chips (`POSTED`, `REVERSED`), and state filter dropdown.
4. **Beneficiaries (`/beneficiaries`)**: View saved beneficiary (`Bob Vance`) or add one using step-up password `DemoPass123!`.
5. **Transfer (`/transfer`)**: Send `25.0000` to `20000000-0000-4000-8000-000000000002` -> show `POSTED` status and updated balance. Enter `1500.0000` to demonstrate step-up re-authentication requirement.
6. **Statements (`/statements`)**: Select wallet, show Credits/Debits/Closing Balance, and click **Export CSV**.
7. **Disputes (`/disputes`)**: Open a dispute on a transfer ID and show `OPEN` state chip.
8. **Ops Console (`/ops`)**: Sign out, sign in as `ops@fincore.test` / `DemoPass123!`, open **Ops Console** -> show Risk Alerts (`decision support, not proof of fraud`), Reconciliation (`MISMATCH`), and Append-only Audit Trail.
9. **API & Evidence**: Show `http://localhost:4000/docs` (Swagger), `http://localhost:8000/docs` (FastAPI), and `submission_package.zip` in the project folder.
