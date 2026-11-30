import { app } from './app';
import { config } from './config';
import { logger } from './logger';
import { pool } from './db/pool';
import { redisConnection } from './services/queue';

const server = app.listen(config.PORT, () => {
  logger.info({ port: config.PORT }, 'FinCore API listening');
});

async function shutdown(signal: string) {
  logger.info({ signal }, 'Graceful shutdown initiated');
  server.close(async () => {
    await pool.end().catch(() => {});
    await redisConnection.quit().catch(() => {});
    logger.info('Shutdown complete');
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
