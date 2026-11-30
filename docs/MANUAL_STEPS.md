# Manual Steps Checklist (Cannot Be Automated Locally)

1. **GitHub Repository Settings**:
   - Push this repo to `https://github.com/DeeppParmar/assessment-2---part-2-.git`.
   - Enable Branch Protection on `main`: require PR reviews (1+), require `CODEOWNERS` review, require status checks (`api-test`, `risk-test`, `web-test`, `security-scan`), disallow force pushes.
   - Create GitHub Environments `staging` and `production`; add required reviewers on `production` for manual deployment approval.
2. **Cloud Hosting / DNS / HTTPS (A14)**:
   - Provision a cloud VM (e.g., Ubuntu + Docker) with ports `80`/`443` open and `5432`/`6379` closed.
   - Point DNS `A` record to the VM IP, set `FINCORE_DOMAIN` in `.env`, and run `docker compose -f docker-compose.prod.yml up -d --build` (Caddy auto-provisions Let's Encrypt HTTPS).
3. **Screenshots & Demo Video (Submission Package)**:
   - Run `setup.bat`, then `run.bat`, then `test.bat`, then `demo.bat`.
   - Capture screenshots of: Web Dashboard (`http://localhost:3000`), Transfer + Ops Console, Mailpit (`http://localhost:8025`), Swagger Docs (`http://localhost:4000/docs`), and GitHub Actions CI run.
   - Record a short screen walkthrough demonstrating A01–A15 and `demo.bat` output.
   - Run `collect.bat` to bundle `docs/`, `evidence/`, and `README.md` into `submission_package.zip`.
