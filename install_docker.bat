@echo off
echo Checking Docker Desktop installation...
where docker >nul 2>&1 || (echo Installing Docker Desktop via winget... & winget install -e --id Docker.DockerDesktop --accept-package-agreements --accept-source-agreements)
if exist "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" start "" "%ProgramFiles%\Docker\Docker\Docker Desktop.exe"
echo Waiting for Docker engine to become ready...
:wait
timeout /t 5 /nobreak >nul
docker info >nul 2>&1 || goto wait
echo Docker is running and ready.
pause
