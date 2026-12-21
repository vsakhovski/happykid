import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type pg from 'pg';

/**
 * Read versioned SQL files in application order.
 *
 * @param dir - Directory containing SQL migrations.
 * @returns Ordered migration scripts.
 */
export async function readMigrations(
  dir = 'database/migrations',
): Promise<{ version: string; sql: string }[]> {
  const files = (await readdir(dir)).filter((f): boolean => f.endsWith('.sql')).sort();
  if (
    !files.length ||
    files.some(
      (f, i): boolean =>
        !/^\d{4}_[a-z0-9_]+\.sql$/.test(f) || f.slice(0, 4) === files[i - 1]?.slice(0, 4),
    )
  )
    throw Error('Invalid migration sequence');
  return Promise.all(
    files.map(async (version): Promise<{ version: string; sql: string }> => ({
      version,
      sql: (await readFile(join(dir, version), 'utf8')).replaceAll('\r\n', '\n'),
    })),
  );
}

/**
 * Apply outstanding schema changes on one database session.
 *
 * @param client - Database session.
 * @param migrations - Ordered migration scripts.
 */
export async function migrate(
  client: pg.PoolClient,
  migrations: { version: string; sql: string }[],
): Promise<void> {
  // The caller must destroy the dedicated session even if unlock fails.
  await client.query('SELECT pg_advisory_lock(456127001)');
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS happykid_migrations (
      version text PRIMARY KEY, checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now())`);
    const { rows } = await client.query(
      'SELECT version, checksum FROM happykid_migrations ORDER BY version',
    );
    if (rows.length > migrations.length) throw Error('Missing applied migration');
    for (const [i, { version, sql }] of migrations.entries()) {
      const checksum = createHash('sha256').update(sql).digest('hex');
      if (rows[i]) {
        if (version !== rows[i].version || checksum !== rows[i].checksum) {
          throw Error('Applied migration mismatch: ' + version);
        }
        continue;
      }
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO happykid_migrations(version, checksum) VALUES ($1,$2)', [
          version,
          checksum,
        ]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        if (error instanceof Error) Object.assign(error, { migration: version });
        throw error;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(456127001)');
  }
}
