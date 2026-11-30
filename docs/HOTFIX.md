# FinCore Hotfix Workflow [A10]

1. Branch from the latest production release tag (`vX.Y.Z`):
   `git checkout -b hotfix/ledger-fix v1.0.0`
2. Implement minimal fix + regression test; run `test.bat` to verify all suites pass.
3. Open PR to `main` (requires `CODEOWNERS` approval for `/db/migrations/`, `/api/src/routes/transfers.ts`, `/risk/app/calculations.py`).
4. Merge, tag `v1.0.1`, and cherry-pick/merge back to `staging` so fixes are never lost.
5. `deploy.yml` deploys `v1.0.1` to staging, awaits manual production approval, and runs `/ready` health check with auto-rollback on failure.
