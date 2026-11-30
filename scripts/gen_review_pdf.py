import html
import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EVIDENCE = ROOT / "evidence"


def read_text(path: Path, fallback: str = "(not yet generated)") -> str:
    if path.exists():
        return path.read_text(encoding="utf-8", errors="replace").strip()
    return fallback


def git_log() -> str:
    try:
        out = subprocess.check_output(["git", "log", "--oneline", "-n", "25"], cwd=ROOT, text=True)
        return out.strip()
    except Exception:
        return read_text(EVIDENCE / "git-history.txt")


def main() -> None:
    capstone_log = html.escape(read_text(EVIDENCE / "capstone.log"))
    incident_log = html.escape(read_text(EVIDENCE / "incident-sim.log"))
    risk_test_log = html.escape(read_text(EVIDENCE / "risk-test.log"))
    risk_bench_log = html.escape(read_text(EVIDENCE / "risk-benchmark.log"))
    commits = html.escape(git_log())

    doc_html = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>FinCore — Submission, Evidence & Technical Review</title>
<style>
  @page {{ size: A4; margin: 14mm; }}
  body {{ font-family: 'Segoe UI', Arial, sans-serif; color: #1e293b; font-size: 10.5pt; line-height: 1.45; }}
  h1 {{ color: #0f172a; border-bottom: 2px solid #0f172a; padding-bottom: 6px; margin-bottom: 8px; font-size: 18pt; }}
  h2 {{ color: #1e3a8a; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; margin-top: 16px; font-size: 13pt; page-break-after: avoid; }}
  h3 {{ color: #334155; margin-top: 10px; font-size: 11pt; page-break-after: avoid; }}
  table {{ width: 100%; border-collapse: collapse; margin: 8px 0 12px; font-size: 9pt; }}
  th, td {{ border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; vertical-align: top; }}
  th {{ background: #f1f5f9; font-weight: 600; }}
  pre {{ background: #0f172a; color: #e2e8f0; padding: 8px 10px; border-radius: 5px; font-size: 8.2pt; overflow-x: auto; white-space: pre-wrap; page-break-inside: avoid; }}
  .badge {{ display: inline-block; background: #fef3c7; color: #92400e; padding: 2px 7px; border-radius: 4px; font-weight: 700; font-size: 8.5pt; }}
  .pass {{ color: #15803d; font-weight: 700; }}
  .box {{ background: #f8fafc; border-left: 3px solid #1e3a8a; padding: 8px 10px; margin: 8px 0; }}
  ul {{ margin: 4px 0 10px 18px; }}
</style>
</head>
<body>

<h1>Project 02: FinCore — Submission &amp; Technical Review</h1>
<p>
  <span class="badge">SIMULATED FUNDS / SANDBOX ONLY</span>
  &nbsp; <strong>Repository:</strong> https://github.com/DeeppParmar/assessment-2---part-2-.git
</p>
<div class="box">
  <strong>Stack:</strong> Next.js 15 App Router (TypeScript, Tailwind, TanStack Query, RHF+Zod) &bull;
  Express 4 (Node 22, TypeScript, raw <code>pg</code>, Zod, Pino, prom-client) &bull;
  FastAPI (Python 3.12+, Pydantic, <code>Decimal ROUND_HALF_EVEN</code>) &bull;
  PostgreSQL 16 &bull; Redis 7 / BullMQ &bull; Mailpit &bull; Docker Compose &amp; GitHub Actions.
</div>

<h2>1. What Was Built — File Inventory &amp; Inside Each Module</h2>
<table>
  <thead><tr><th style="width:26%">Module / Path</th><th>What Is Inside</th></tr></thead>
  <tbody>
    <tr><td><code>db/migrations/001_init.sql</code><br><code>db/seed.sql</code></td><td>PostgreSQL schema using <code>NUMERIC(19,4)</code>; append-only triggers blocking <code>UPDATE/DELETE</code> on <code>journals</code>, <code>entries</code>, and <code>audit_log</code>; deferrable constraint triggers enforcing <code>SUM(DEBIT)=SUM(CREDIT)</code> and <code>wallet.balance = sum(entries)</code>; transfer state-machine trigger (<code>PENDING&rarr;POSTED|FAILED</code>, <code>POSTED&rarr;REVERSED</code>); seeded 5 roles + 3 test customers (Alice $5000, Bob $2500, Carol $1000).</td></tr>
    <tr><td><code>api/src/routes/auth.ts</code><br><code>api/src/middleware/auth.ts</code></td><td>Argon2id password hashing, 15-min JWT access tokens, rotating SHA-256 hashed refresh tokens with reuse revocation, <code>otplib</code> TOTP MFA setup/verify, step-up re-authentication (<code>X-Step-Up-Token</code>) for large transfers (&ge;$1000) and new beneficiaries, login rate limiting, and 5-role RBAC + ownership checks.</td></tr>
    <tr><td><code>api/src/routes/transfers.ts</code><br><code>api/src/routes/disputes.ts</code></td><td>Atomic double-entry transfers in a single DB transaction locking both wallets <code>FOR UPDATE</code> ordered by UUID; <code>Idempotency-Key</code> with SHA-256 request-hash replay or <code>422</code> mismatch; email or UUID receiver resolution; operational reversal (<code>POSTED&rarr;REVERSED</code>); dispute creation (no duplicate open disputes) and <code>RESOLVED_REFUND</code> auto-reversal.</td></tr>
    <tr><td><code>api/src/routes/payments.ts</code><br><code>api/src/worker.ts</code></td><td>MOCK payment provider adapter (optional Stripe test-mode flag); HMAC-SHA256 webhook verification with 300s timestamp tolerance and <code>UNIQUE(provider_event_id)</code> deduplication; BullMQ worker sending Mailpit emails, logging <code>MOCK SMS</code>, writing exhausted jobs to <code>failed_jobs</code> dead-letter table, and running settlement reconciliation.</td></tr>
    <tr><td><code>api/src/routes/wallets.ts</code><br><code>beneficiaries.ts</code>, <code>statements.ts</code>, <code>ops.ts</code></td><td>Cursor-paginated wallet, ledger entry, beneficiary, statement (JSON + CSV export), risk-alert, settlement, dead-letter replay, and audit-log endpoints; consistent <code>{{error:{{code,message,requestId}}}}</code> errors; <code>/health</code>, <code>/ready</code>, <code>/metrics</code>, and Swagger <code>/docs</code>.</td></tr>
    <tr><td><code>risk/app/calculations.py</code><br><code>risk/app/risk_engine.py</code><br><code>risk/app/main.py</code></td><td>Stateless FastAPI service using Python <code>Decimal</code> (<code>ROUND_HALF_EVEN</code>) for fees, interest, statements, and batch reconciliation; rule-based risk scoring (velocity, 3x outlier, round-amount, new-beneficiary+large) always returning <code>"decision support, not proof of fraud"</code>; protected by <code>X-Service-Token</code>.</td></tr>
    <tr><td><code>web/src/app/*</code><br><code>web/src/components/*</code></td><td>Next.js App Router UI: Login (+MFA), Dashboard (<code>SIMULATED FUNDS</code> badge, state chips, copyable IDs, cursor pagination), Transfer (saved beneficiary quick-select + email/UUID + step-up), Beneficiaries, Disputes, Statements (CSV export), and Ops Console (risk alerts, transfer Reverse, dispute Refund/Reject, reconciliation, audit trail).</td></tr>
    <tr><td><code>api/src/scripts/*</code><br><code>api/src/tests/fincore.test.ts</code><br><code>e2e/tests/smoke.spec.ts</code></td><td>Integration tests (50 concurrent transfers, insufficient funds, idempotency, reversal, 5x webhook replay, DB triggers), Playwright E2E smoke test, <code>capstone.ts</code> (5-check PASS/FAIL verifier), <code>incident-sim.ts</code> (4-drill simulator), <code>gen-postman.ts</code>, and <code>local-pg.ts</code> (embedded Postgres 16).</td></tr>
    <tr><td><code>.github/*</code>, <code>docker-compose*.yml</code><br><code>Caddyfile</code>, <code>*.bat</code></td><td>CI pipeline (lint, Postgres/Redis test services, pytest, gitleaks, npm/pip audit, trivy), Staging&rarr;Approval&rarr;Prod deploy pipeline, CODEOWNERS, Caddy HTTPS reverse proxy (DB private), AES-256-CBC <code>backup.bat</code>/<code>restore.bat</code>, and one-click <code>run_local.bat</code> / <code>collect.bat</code>.</td></tr>
  </tbody>
</table>

<h2>2. Assessments A01–A15 Coverage Summary</h2>
<table>
  <thead><tr><th>ID</th><th>Assessment</th><th>Key Implementation &amp; Verification</th></tr></thead>
  <tbody>
    <tr><td>A01</td><td>Customer &amp; Ops Frontend</td><td>Next.js App Router pages, <code>SIMULATED FUNDS</code> badge, state chips, RTL + Playwright E2E tests.</td></tr>
    <tr><td>A02</td><td>Financial REST APIs</td><td><code>/api/v1</code> routes, Zod validation, cursor pagination, structured errors with <code>requestId</code>.</td></tr>
    <tr><td>A03</td><td>Double-Entry Ledger DB</td><td><code>001_init.sql</code>: <code>NUMERIC(19,4)</code>, append-only triggers, deferrable balance invariants.</td></tr>
    <tr><td>A04</td><td>Identity &amp; Authorization</td><td>Argon2id, 15m JWT, rotating refresh tokens, <code>otplib</code> MFA, step-up re-auth, 5-role RBAC, <code>audit_log</code>.</td></tr>
    <tr><td>A05</td><td>Python Financial Calcs</td><td><code>Decimal ROUND_HALF_EVEN</code> fee/interest/statement/reconcile + boundary tests + <code>benchmark.py</code>.</td></tr>
    <tr><td>A06</td><td>FastAPI Risk Analytics</td><td>Velocity/outlier/round/new-beneficiary scoring; <code>"decision support, not proof of fraud"</code>.</td></tr>
    <tr><td>A07</td><td>Transfer Consistency</td><td>Ordered <code>FOR UPDATE</code> locks, <code>Idempotency-Key</code> replay/422, <code>PENDING&rarr;POSTED|FAILED&rarr;REVERSED</code>.</td></tr>
    <tr><td>A08</td><td>Payments &amp; Notifications</td><td>HMAC-SHA256 webhooks, <code>UNIQUE(provider_event_id)</code>, Mailpit + MOCK SMS, dead-letter queue.</td></tr>
    <tr><td>A09</td><td>Containerized Stack</td><td>Non-root Dockerfiles, private <code>fincore_net</code>, healthchecks, volumes, <code>.env.*.example</code>.</td></tr>
    <tr><td>A10</td><td>Git &amp; Change Governance</td><td><code>CODEOWNERS</code>, PR template, <code>commitlint.config.cjs</code>, <code>docs/HOTFIX.md</code>, semantic commits.</td></tr>
    <tr><td>A11</td><td>Secure CI/CD</td><td><code>ci.yml</code> (tests, gitleaks, audits, trivy) &amp; <code>deploy.yml</code> (staging &rarr; manual approval &rarr; prod).</td></tr>
    <tr><td>A12</td><td>Ledger &amp; Payment Testing</td><td><code>fincore.test.ts</code>, <code>test_calculations_and_risk.py</code>, <code>LoginForm.test.tsx</code>, <code>smoke.spec.ts</code>.</td></tr>
    <tr><td>A13</td><td>Financial API Contracts</td><td><code>docs/openapi.yaml</code> served at <code>/docs</code>, generated <code>docs/postman_collection.json</code>, <code>README.md</code>.</td></tr>
    <tr><td>A14</td><td>Deployment &amp; Recovery</td><td><code>docker-compose.prod.yml</code> + <code>Caddyfile</code> HTTPS, <code>backup.bat</code> &amp; <code>restore.bat</code> with verify query.</td></tr>
    <tr><td>A15</td><td>Incident Simulation</td><td><code>incident-sim.ts</code> 4 drills + <code>docs/INCIDENT-001.md</code> postmortem + proof of recovery.</td></tr>
  </tbody>
</table>

<h2>3. Captured Execution Logs &amp; Test Evidence</h2>

<h3>3.1 Capstone Verification (<code>evidence/capstone.log</code>)</h3>
<pre>{capstone_log}</pre>

<h3>3.2 Incident Simulation Drills (<code>evidence/incident-sim.log</code>)</h3>
<pre>{incident_log}</pre>

<h3>3.3 Python Risk &amp; Calculations Pytest + Coverage (<code>evidence/risk-test.log</code>)</h3>
<pre>{risk_test_log}</pre>

<h3>3.4 Python Decimal &amp; Risk Benchmark (<code>evidence/risk-benchmark.log</code>)</h3>
<pre>{risk_bench_log}</pre>

<h3>3.5 Git Commit History</h3>
<pre>{commits}</pre>

<h2>4. Live Technical Review — Architecture, Trade-Offs &amp; Mocks</h2>
<ul>
  <li><strong>End-to-End Journey Trace:</strong> Browser submits <code>POST /api/v1/transfers</code> with <code>Idempotency-Key</code> &rarr; Express validates JWT &amp; Zod schema &rarr; Postgres <code>BEGIN</code> checks <code>idempotency_keys</code>, locks both wallets <code>ORDER BY id FOR UPDATE</code>, inserts <code>PENDING</code> transfer, <code>journal</code>, <code>DEBIT</code>+<code>CREDIT</code> <code>entries</code>, updates balances, transitions to <code>POSTED</code>, writes <code>audit_log</code> &rarr; <code>COMMIT</code> fires deferrable balance triggers &rarr; API calls FastAPI <code>/risk/score</code> (1.5s timeout, max 2 retries) and returns <code>201</code>.</li>
  <li><strong>Raw <code>pg</code> vs ORM:</strong> Chosen for explicit transaction boundaries, deterministic <code>FOR UPDATE</code> lock ordering, and zero hidden N+1 queries.</li>
  <li><strong>Python <code>Decimal</code> + SQL <code>NUMERIC(19,4)</code>:</strong> Prevents binary floating-point rounding drift using banker's rounding (<code>ROUND_HALF_EVEN</code>) and string JSON serialization.</li>
  <li><strong>Mocks Clearly Labeled (<code>docs/LIMITATIONS.md</code>):</strong> Default <code>MOCK</code> payment provider (HMAC-SHA256 webhooks) and logged <code>MOCK SMS</code>; email uses local Mailpit sandbox; all funds are synthetic.</li>
</ul>

<h2>5. Learner Completion Checklist</h2>
<ul>
  <li>[<span class="pass">&check;</span>] All 15 assessments (A01–A15) and capstone implemented and documented.</li>
  <li>[<span class="pass">&check;</span>] Meaningful commit history with no committed secrets (only <code>.env.*.example</code> templates).</li>
  <li>[<span class="pass">&check;</span>] Automated tests, capstone verifier, and incident simulation executed with captured logs.</li>
  <li>[<span class="pass">&check;</span>] OpenAPI spec, Postman collection, architecture/ER/data-flow diagrams, and limitations documented.</li>
</ul>

</body>
</html>
"""

    html_path = ROOT / "evidence" / "review_report.html"
    html_path.write_text(doc_html, encoding="utf-8")

    out_pdf_root = ROOT / "FinCore_Submission_Review.pdf"
    out_pdf_docs = ROOT / "docs" / "FinCore_Submission_Review.pdf"
    edge = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"

    subprocess.run(
        [
            edge,
            "--headless",
            "--disable-gpu",
            f"--print-to-pdf={out_pdf_root}",
            "--no-pdf-header-footer",
            html_path.as_uri(),
        ],
        check=True,
    )
    out_pdf_docs.write_bytes(out_pdf_root.read_bytes())
    html_path.unlink(missing_ok=True)
    print(f"Generated {out_pdf_root} ({out_pdf_root.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
