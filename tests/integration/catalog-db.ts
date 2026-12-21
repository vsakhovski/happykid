import { randomUUID } from 'node:crypto';

import pg from 'pg';

import { testDatabase } from '../../apps/api/src/config.js';
import { migrate, readMigrations } from '../../apps/api/src/db/migrate.js';

// Isolate each test, including its second connection for contention tests.
/**
 * Run a test against an isolated catalog session.
 *
 * @param run - Operation to execute.
 */
export async function withCatalog(
  run: (client: pg.PoolClient, other: pg.PoolClient) => Promise<void>,
): Promise<void> {
  const pool = new pg.Pool({
    connectionString: testDatabase(),
    connectionTimeoutMillis: 3000,
    max: 2,
  });
  const schema = 'test_' + randomUUID().replaceAll('-', '');
  try {
    const client = await pool.connect();
    try {
      const files = await readMigrations();
      await migrate(client, files); // Install database-wide extensions once in public.
      await client.query('CREATE SCHEMA ' + schema);
      try {
        await client.query('SET search_path TO ' + schema);
        await migrate(client, []); // Isolate history before making public types visible.
        await client.query('SET search_path TO ' + schema + ', public');
        await migrate(client, files);
        const other = await pool.connect();
        try {
          await other.query('SET search_path TO ' + schema + ', public');
          await run(client, other);
        } finally {
          other.release(true);
        }
      } finally {
        await client.query('ROLLBACK');
        await client.query('DROP SCHEMA ' + schema + ' CASCADE');
      }
    } finally {
      client.release(true);
    }
  } finally {
    await pool.end();
  }
}
