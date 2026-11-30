@echo off
if not exist submission_package mkdir submission_package
if not exist evidence mkdir evidence
git log --oneline -n 50 > evidence\git-history.txt 2>nul
if exist api\dist\scripts\gen-postman.js (node api\dist\scripts\gen-postman.js > docs\postman_collection.json) else (docker compose exec -T api node dist/scripts/gen-postman.js > docs\postman_collection.json 2>nul)
xcopy /E /I /Y docs submission_package\docs >nul && xcopy /E /I /Y evidence submission_package\evidence >nul
xcopy /E /I /Y .github submission_package\.github >nul && copy /Y README.md submission_package\ >nul && copy /Y docker-compose*.yml submission_package\ >nul
powershell -Command "Compress-Archive -Path 'submission_package\*' -DestinationPath 'submission_package.zip' -Force"
echo Submission bundle ready: submission_package.zip
pause
