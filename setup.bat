@echo off
where docker >nul 2>&1 || call install_docker.bat
docker info >nul 2>&1 || (if exist "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" start "" "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" & timeout /t 15 /nobreak >nul)
if not exist .env copy .env.local.example .env
docker compose build && docker compose up -d postgres redis
timeout /t 5 /nobreak >nul
docker compose run --rm api node dist/db/migrate-seed.js
echo Setup complete. Run run.bat or run_all.bat.
pause
