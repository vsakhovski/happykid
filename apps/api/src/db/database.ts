import type { FastifyBaseLogger } from 'fastify';
import pg from 'pg';

import { diagnostics } from '../diagnostics.js';

/**
 * Create a PostgreSQL pool with bounded query and connection times.
 *
 * @param connectionString - PostgreSQL connection string.
 * @returns Configured connection pool.
 */
export function database(connectionString: string): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    connectionTimeoutMillis: 900,
    statement_timeout: 800,
    query_timeout: 950,
    lock_timeout: 700,
  });
  pool.on('error', (): void =>
    diagnostics.error(
      { event: 'database.idle_connection_error' },
      'idle database connection failed',
    ),
  );
  return pool;
}

/**
 * Check catalog and usage accounting migrations, tables and extensions.
 *
 * @param pool - Database connection or pool.
 * @param logger - Request logger for safe schema diagnostics.
 * @returns Whether the database is ready.
 */
export async function probe(
  pool: pg.Pool | pg.PoolClient,
  logger?: Pick<FastifyBaseLogger, 'error'>,
): Promise<boolean> {
  const { rows } = await pool.query(`
    SELECT (SELECT count(*) FROM happykid_migrations WHERE version IN
              ('0001_postgis.sql', '0002_pgvector.sql', '0003_catalog.sql')) = 3
       AND (SELECT count(*) FROM pg_extension WHERE extname IN ('postgis', 'vector')) = 2
       AND NOT EXISTS (SELECT FROM unnest(ARRAY['places','venues','offerings','sources','evidence',
                         'venue_embeddings']) AS catalog(name) WHERE to_regclass(name) IS NULL) AS catalog_ready,
       EXISTS (SELECT FROM happykid_migrations WHERE version = '0004_provider_usage.sql') AS migrated,
       EXISTS (SELECT FROM pg_class
               WHERE oid = to_regclass('provider_usage') AND relkind = 'r'
                 AND relnamespace = (SELECT relnamespace FROM pg_class
                                     WHERE oid = 'happykid_migrations'::regclass)) AS usage_table
  `);
  const state = rows[0];
  if (!state?.migrated || !state.usage_table) {
    logger?.error(
      {
        event: 'database.schema_not_ready',
        migration: '0004_provider_usage.sql',
        table: 'provider_usage',
      },
      state?.migrated
        ? 'provider_usage missing from the migrated schema | check database schema and migration history'
        : 'usage migration missing | run npm.cmd run db:migrate against the api database',
    );
    return false;
  }
  return state.catalog_ready === true;
}
