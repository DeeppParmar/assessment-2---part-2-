@echo off
where docker >nul 2>&1 || call install_docker.bat
docker info >nul 2>&1 || (if exist "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" start "" "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" & timeout /t 15 /nobreak >nul)
docker compose up -d
timeout /t 3 /nobreak >nul
start http://localhost:3000
echo Web: http://localhost:3000 ^| API: http://localhost:4000/docs
echo Demo: alice@fincore.test / DemoPass123!
pause
