@echo off
if not exist evidence mkdir evidence
echo Creating encrypted Postgres backup...
docker compose exec -T postgres sh -c "pg_dump -U fincore fincore | openssl enc -aes-256-cbc -pbkdf2 -pass pass:dev_backup_passphrase_change_me" > evidence\backup.sql.enc
echo Backup saved to evidence\backup.sql.enc
pause
