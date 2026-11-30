@echo off
where docker >nul 2>&1 || (echo [ERROR] Docker is not installed/running. Please start Docker Desktop! & pause & exit /b 1)
if not exist .env copy .env.local.example .env
docker compose build && docker compose up -d postgres redis
timeout /t 5 /nobreak >nul
docker compose run --rm api node dist/db/migrate-seed.js
echo Setup complete. Run run.bat or run_all.bat.
pause
