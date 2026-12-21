import pg from 'pg';

export function database(connectionString: string) {
  const pool = new pg.Pool({
    connectionString,
    connectionTimeoutMillis: 900,
    statement_timeout: 800,
    query_timeout: 950,
    lock_timeout: 700,
  });
  pool.on('error', () => console.error('{"event":"database.idle_connection_error"}'));
  return pool;
}

export async function probe(pool: pg.Pool | pg.PoolClient): Promise<boolean> {
  const { rows } = await pool.query(`
    SELECT (SELECT count(*) FROM happykid_migrations WHERE version IN
              ('0001_postgis.sql', '0002_pgvector.sql', '0003_catalog.sql')) = 3
       AND (SELECT count(*) FROM pg_extension WHERE extname IN ('postgis', 'vector')) = 2
       AND NOT EXISTS (SELECT FROM unnest(ARRAY['places','venues','offerings','sources','evidence',
                         'venue_embeddings']) AS catalog(name) WHERE to_regclass(name) IS NULL) AS ready
  `);
  return rows[0]?.ready === true;
}
