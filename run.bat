@echo off
where docker >nul 2>&1 || (echo [ERROR] Docker is not installed/running. Please start Docker Desktop! & pause & exit /b 1)
docker compose up -d
timeout /t 3 /nobreak >nul
start http://localhost:3000
echo Web: http://localhost:3000 ^| API: http://localhost:4000/docs
echo Demo: alice@fincore.test / DemoPass123!
pause
