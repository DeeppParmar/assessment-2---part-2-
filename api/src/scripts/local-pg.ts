// eslint-disable-next-line @typescript-eslint/no-var-requires
const EmbeddedPostgres = require('embedded-postgres').default;
import net from 'net';
import path from 'path';

function isPortOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.createConnection({ port, host: '127.0.0.1' });
    s.on('connect', () => {
      s.destroy();
      resolve(true);
    });
    s.on('error', () => resolve(false));
  });
}

async function main() {
  if (await isPortOpen(5432)) {
    console.log('PostgreSQL already listening on 127.0.0.1:5432');
    process.stdin.resume();
    return;
  }

  const pg = new EmbeddedPostgres({
    databaseDir: path.resolve(__dirname, '../../../.pgdata'),
    user: 'fincore',
    password: 'fincore_dev_pass',
    port: 5432,
    persistent: true,
  });

  try {
    await pg.initialise();
  } catch {
    // Already initialised
  }
  await pg.start();
  try {
    await pg.createDatabase('fincore');
  } catch {
    // Database already exists
  }
  console.log('Local PostgreSQL 16 ready on 127.0.0.1:5432 (db=fincore)');

  const stop = async () => {
    await pg.stop().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.stdin.resume();
}

main().catch((err) => {
  console.error('Failed to start local Postgres:', err);
  process.exit(1);
});
