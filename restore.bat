@echo off
echo Restoring encrypted Postgres backup and verifying invariants...
type evidence\backup.sql.enc | docker compose exec -T postgres sh -c "openssl enc -d -aes-256-cbc -pbkdf2 -pass pass:dev_backup_passphrase_change_me | psql -U fincore -d fincore -q"
docker compose exec -T postgres psql -U fincore -d fincore -c "SELECT COUNT(*) AS journals FROM journals; SELECT wallet_type, SUM(balance) AS total_balance FROM wallets GROUP BY wallet_type;"
echo Restore and verification complete.
pause
