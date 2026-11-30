@echo off
where docker >nul 2>&1 || call install_docker.bat
docker info >nul 2>&1 || (if exist "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" start "" "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" & timeout /t 15 /nobreak >nul)
call setup.bat <nul
call run.bat <nul
call test.bat <nul
call demo.bat <nul
call collect.bat <nul
start http://localhost:3000
pause
