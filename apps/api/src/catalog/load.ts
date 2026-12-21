import type pg from 'pg';

import { probe } from '../db/database.js';
import { backfill, fixtureEmbeddings } from './embeddings.js';
import { FixtureError, parseFixtures, readFixtures } from './fixtures.js';
import { restoreCatalog } from './persist.js';

// Session-level lock spans catalog publication and backfill without holding a long transaction.
// As for migrations, the dedicated session must be destroyed after use.
export const fixtureLock = 456127002;
/**
 * Serialize catalog restoration and vector backfill.
 *
 * @param client - Database session.
 * @param input - Input to validate.
 * @param provider - Provider for this operation.
 * @returns Record and embedding counts.
 */
export async function loadFixtures(
  client: pg.PoolClient,
  input?: unknown,
  provider = fixtureEmbeddings(),
): Promise<{
  places: number;
  venues: number;
  offerings: number;
  sources: number;
  evidence: number;
  embeddings: {
    skipped: number;
    generated: number;
    failed: number;
    discarded: number;
    covered: number;
    pending: number;
    reused: number;
  };
}> {
  const data = input === undefined ? await readFixtures() : parseFixtures(input);
  if (!(await probe(client))) throw new FixtureError('schema_not_ready');
  const lock = await client.query('SELECT pg_try_advisory_lock($1) AS acquired', [fixtureLock]);
  if (!lock.rows[0].acquired) throw new FixtureError('busy');
  try {
    await restoreCatalog(client, data);
    const embeddings = await backfill(client, provider);
    return {
      places: data.places.length,
      venues: data.venues.length,
      offerings: data.offerings.length,
      sources: data.sources.length,
      evidence: data.evidence.length,
      embeddings: {
        ...embeddings,
        skipped: data.venues.length - embeddings.covered - embeddings.pending,
      },
    };
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [fixtureLock]);
  }
}
