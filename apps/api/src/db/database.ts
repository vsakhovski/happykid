import pg from 'pg';

export function database(connectionString: string) {
  const pool = new pg.Pool({connectionString, connectionTimeoutMillis: 900,
    statement_timeout: 800, query_timeout: 950, lock_timeout: 700});
  pool.on('error', () => console.error('{"event":"database.idle_connection_error"}'));
  return pool;
}

export async function probe(pool: pg.Pool): Promise<boolean> {
  const { rows } = await pool.query(`
    SELECT EXISTS (SELECT FROM happykid_migrations WHERE version='0001_postgis.sql')
       AND EXISTS (SELECT FROM pg_extension WHERE extname='postgis') AS ready
  `);
  return rows[0]?.ready === true;
}
