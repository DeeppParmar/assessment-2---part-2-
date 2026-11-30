import fs from 'fs';
import path from 'path';
import argon2 from 'argon2';
import { pool } from './pool';
import { logger } from '../logger';

async function main() {
  const dbDir = fs.existsSync('/app/db') ? '/app/db' : path.resolve(__dirname, '../../../db');
  const initSql = fs.readFileSync(path.join(dbDir, 'migrations/001_init.sql'), 'utf8');
  const seedSql = fs.readFileSync(path.join(dbDir, 'seed.sql'), 'utf8');

  const check = await pool.query("SELECT to_regclass('public.users') AS exists");
  if (!check.rows[0].exists) {
    logger.info('Applying 001_init.sql...');
    await pool.query(initSql);
  }

  logger.info('Applying seed.sql...');
  await pool.query(seedSql);

  const demoHash = await argon2.hash('DemoPass123!', { type: argon2.argon2id });
  await pool.query("UPDATE users SET password_hash = $1 WHERE password_hash = 'SEED_NEEDS_ARGON2'", [demoHash]);
  logger.info('Database migration and seed complete.');
  await pool.end();
}

main().catch((err) => {
  logger.error({ err }, 'Migration/seed failed');
  process.exit(1);
});
