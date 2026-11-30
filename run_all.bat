@echo off
where docker >nul 2>&1 || (echo [ERROR] Docker Desktop is not running! & pause & exit /b 1)
call setup.bat <nul
call run.bat <nul
call test.bat <nul
call demo.bat <nul
call collect.bat <nul
start http://localhost:3000
pause
