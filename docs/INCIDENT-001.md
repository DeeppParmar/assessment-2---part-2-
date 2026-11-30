# INCIDENT-001: Financial Incident Simulation & Recovery Report

## Summary
Controlled incident drills executed via `demo.bat` (`api/src/scripts/incident-sim.ts`) covering duplicate provider events, settlement mismatch, unbalanced ledger attempt, and downstream risk-service latency/timeout.

## Timeline & Findings
1. **Duplicate Payment Event (`INC-1`)**: Replayed `provider_event_id` was rejected by `UNIQUE(provider_event_id)` on `provider_events` (`secondInsertCount=0`), preventing double-crediting.
2. **Settlement Mismatch (`INC-2`)**: Simulated `expected=100.0000` vs `settled=95.0000` was flagged as `MISMATCH` in `settlements` and surfaced in `/ops/reconciliation` and `risk_alerts`.
3. **Unbalanced Ledger Attempt (`INC-3`)**: Single-sided `CREDIT` without matching `DEBIT` was rolled back at `COMMIT` by deferrable constraint trigger `trg_entries_balanced`.
4. **Risk Service Latency / Timeout (`INC-4`)**: `AbortController` 1500ms timeout + bounded retry (max 2 attempts) prevented transfer thread starvation and returned safe fallback advisory (`decision support, not proof of fraud`).

## Root Cause & Corrective Actions
- **Prevention**: Database-level `UNIQUE` constraints, deferrable double-entry triggers, `FOR UPDATE` deterministic lock ordering, and bounded timeouts with circuit-safe fallbacks.
- **Proof of Recovery**: Run `demo.bat` and inspect `evidence/incident-sim.log` and `evidence/capstone.log`.
