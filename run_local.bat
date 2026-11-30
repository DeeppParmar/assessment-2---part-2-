@echo off
set DATABASE_URL=postgres://fincore:fincore_dev_pass@127.0.0.1:5432/fincore
set RISK_SERVICE_URL=http://127.0.0.1:8000
start "FinCore-Postgres" /min cmd /c "cd /d %~dp0api && node dist/scripts/local-pg.js"
timeout /t 8 /nobreak >nul
cd /d %~dp0api && node dist/db/migrate-seed.js
start "FinCore-Risk" /min cmd /c "cd /d %~dp0risk && python -m uvicorn app.main:app --host 0.0.0.0 --port 8000"
start "FinCore-API" /min cmd /c "cd /d %~dp0api && node dist/server.js" & start "FinCore-Web" /min cmd /c "cd /d %~dp0web && npm start"
timeout /t 4 /nobreak >nul & start http://localhost:3000 & cd /d %~dp0risk && python -m pytest -v --cov=app > ..\evidence\risk-test.log && python benchmark.py > ..\evidence\risk-benchmark.log & cd /d %~dp0api && node dist/scripts/capstone.js > ..\evidence\capstone.log & type ..\evidence\capstone.log & node dist/scripts/incident-sim.js > ..\evidence\incident-sim.log & cd /d %~dp0 && call collect.bat <nul
pause
