import pg from 'pg';
import { config } from '../config.js';
import { migrate, readMigrations } from './migrate.js';

async function main() {
  const pool = new pg.Pool({connectionString: config().DATABASE_URL, connectionTimeoutMillis: 5000,
    statement_timeout: 60000, max: 1});
  try {
    const client = await pool.connect();
    try {
      await migrate(client, await readMigrations());
      const {rows} = await client.query(`SELECT current_database() AS database,
        current_setting('server_version') AS postgres, postgis_lib_version() AS postgis,
        (SELECT default_version FROM pg_available_extensions WHERE name='vector') AS available_vector,
        ST_DWithin('SRID=4326;POINT(7 50)'::geography, 'SRID=4326;POINT(7 50.001)'::geography, 150) AS spatial_ok`);
      if (!rows[0].spatial_ok) throw Error('Spatial check failed');
      console.log('Database up to date', rows[0]);
    } finally { client.release(true); }
  } finally { await pool.end(); }
}
main().catch(error => {
  if (['42501','0A000','58P01'].includes(error.code)) {
    console.error('Check schema privileges. Ask the database administrator to install PostGIS and run CREATE EXTENSION IF NOT EXISTS postgis; in the target database, then rerun npm run db:migrate.');
  } else if (error.message.startsWith('Invalid configuration:') || error.message.startsWith('Applied migration mismatch:')) {
    console.error(error.message);
  } else {
    console.error('Migration failed. Check DATABASE_URL, server access and migration history.', error.code ?? '');
  }
  process.exitCode = 1;
});
