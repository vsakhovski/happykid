import pg from 'pg';

import { config } from '../config.js';
import { diagnostics } from '../diagnostics.js';
import { migrate, readMigrations } from './migrate.js';

async function main(): Promise<void> {
  const pool = new pg.Pool({
    connectionString: config().DATABASE_URL,
    connectionTimeoutMillis: 5000,
    statement_timeout: 60000,
    max: 1,
  });
  try {
    const client = await pool.connect();
    try {
      await migrate(client, await readMigrations());
      const { rows } = await client.query(`SELECT current_database() AS database,
        current_setting('server_version') AS postgres, postgis_lib_version() AS postgis,
        (SELECT extversion FROM pg_extension WHERE extname='vector') AS vector,
        1 - ('[1,0]'::vector <=> '[1,0]'::vector) AS similarity,
        ST_DWithin('SRID=4326;POINT(7 50)'::geography, 'SRID=4326;POINT(7 50.001)'::geography, 150) AS spatial_ok`);
      if (!rows[0].spatial_ok) throw Error('Spatial check failed');
      if (rows[0].similarity !== 1) throw Error('Vector check failed');
      console.log(
        JSON.stringify({ event: 'database.migrated', msg: 'database up to date', ...rows[0] }),
      );
    } finally {
      client.release(true);
    }
  } finally {
    await pool.end();
  }
}
main().catch((error: unknown): void => {
  const migration = error instanceof Error && 'migration' in error ? error.migration : undefined;
  const code = error instanceof Error && 'code' in error ? error.code : undefined;
  const logger = diagnostics.child({ event: 'database.migration_failed' });
  if (migration === '0002_pgvector.sql' || migration === '0001_postgis.sql') {
    const extension = migration === '0002_pgvector.sql' ? 'vector' : 'postgis';
    logger.error(
      { migration, extension, command: 'CREATE EXTENSION IF NOT EXISTS ' + extension },
      'ask the database administrator to install and enable the extension | rerun npm run db:migrate',
    );
  } else if (code === '42501') {
    logger.error(
      { code },
      'check schema privileges for the migration role | rerun npm run db:migrate',
    );
  } else if (error instanceof Error && error.message.startsWith('Invalid configuration:')) {
    logger.error('invalid configuration | check environment settings');
  } else if (error instanceof Error && error.message.startsWith('Applied migration mismatch:')) {
    logger.error('applied migration mismatch | check migration history');
  } else {
    logger.error('migration failed | check DATABASE_URL, server access and migration history');
  }
  process.exitCode = 1;
});
