@echo off
if not exist evidence mkdir evidence
echo Running API, Risk, Web, and E2E tests...
docker compose run --rm api npm test > evidence\api-test.log 2>&1
docker compose run --rm risk pytest -v --cov=app > evidence\risk-test.log 2>&1
docker compose run --rm web npm test > evidence\web-test.log 2>&1
docker compose --profile e2e run --rm e2e > evidence\e2e-test.log 2>&1
echo Tests finished. Logs saved to evidence\*.log
pause
