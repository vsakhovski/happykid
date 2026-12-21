import pg from 'pg';
import { config } from '../config.js';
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
      console.log('Database up to date', rows[0]);
    } finally {
      client.release(true);
    }
  } finally {
    await pool.end();
  }
}
main().catch((error): void => {
  if (error.migration === '0002_pgvector.sql') {
    console.error(
      'Ask the database administrator to install pgvector and run CREATE EXTENSION IF NOT EXISTS vector; in the target database, then rerun npm run db:migrate.',
    );
  } else if (error.migration === '0001_postgis.sql') {
    console.error(
      'Ask the database administrator to install PostGIS and run CREATE EXTENSION IF NOT EXISTS postgis; in the target database, then rerun npm run db:migrate.',
    );
  } else if (error.code === '42501') {
    console.error('Check schema privileges for the migration role, then rerun npm run db:migrate.');
  } else if (
    error.message.startsWith('Invalid configuration:') ||
    error.message.startsWith('Applied migration mismatch:')
  ) {
    console.error(error.message);
  } else {
    console.error(
      'Migration failed. Check DATABASE_URL, server access and migration history.',
      error.code ?? '',
    );
  }
  process.exitCode = 1;
});
