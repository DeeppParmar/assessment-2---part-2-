@echo off
if not exist evidence mkdir evidence
docker compose up -d && timeout /t 4 /nobreak >nul
echo Running Capstone and Incident Simulation...
docker compose exec -T api node dist/scripts/capstone.js > evidence\capstone.log && type evidence\capstone.log
docker compose exec -T api node dist/scripts/incident-sim.js > evidence\incident-sim.log && type evidence\incident-sim.log
pause
