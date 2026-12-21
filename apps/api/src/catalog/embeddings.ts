import { readFile } from 'node:fs/promises';

import { defined } from '@happykid/shared/defined';
import type pg from 'pg';
import { z } from 'zod';

import { fixturePrefix, fixtureTime, normalizeDescription } from './fixtures.js';

const dimensions = 1536;
const batchSize = 16;
/**
 * Supplies compatible description and query vectors.
 */
export interface EmbeddingProvider {
  /** Stable identifier of the vector model. */
  modelId: string;
  embed(texts: string[]): Promise<(number[] | undefined)[]>;
}

const vectors = z.record(z.string(), z.array(z.number()).min(1).max(dimensions));
const responses = z.strictObject({ descriptions: vectors, queries: vectors });

// The JSON stores leading components only. Every remaining component is zero.
/**
 * Read deterministic vectors without contacting a provider.
 *
 * @returns Fixture embedding provider.
 */
export function fixtureEmbeddings(): EmbeddingProvider {
  let matches: Map<string, number[]> | undefined;
  return {
    modelId: 'fixture-v1',
    async embed(texts): Promise<(number[] | undefined)[]> {
      if (!matches) {
        const input = JSON.parse(await readFile('database/fixtures/embeddings.json', 'utf8'));
        const { descriptions, queries } = responses.parse(input);
        matches = new Map(Object.entries({ ...descriptions, ...queries }));
      }
      return texts.map((text): number[] | undefined => {
        const prefix = defined(matches).get(normalizeDescription(text));
        return prefix?.concat(Array(dimensions - prefix.length).fill(0));
      });
    },
  };
}

/**
 * Check vector dimensions and numeric validity.
 *
 * @param value - Input value to process.
 * @returns Whether the vector can be stored.
 */
export function validVector(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === dimensions &&
    value.every((n): boolean => typeof n === 'number' && Number.isFinite(Math.fround(n))) &&
    value.some((n): boolean => Math.fround(n) !== 0)
  );
}

type Candidate = { id: string; description: string; description_hash: string };

// Keep provider calls outside transactions. One statement locks and rechecks just the
// matching venues, so a concurrent edit or archival wins over a delayed response.
/**
 * Refresh missing vectors while checking for concurrent changes.
 *
 * @param client - Database session.
 * @param provider - Provider for this operation.
 * @returns Embedding coverage and write counts.
 */
export async function backfill(
  client: pg.PoolClient,
  provider: EmbeddingProvider,
): Promise<{
  generated: number;
  failed: number;
  discarded: number;
  covered: number;
  pending: number;
  reused: number;
}> {
  let cursor = '';
  let generated = 0;
  let failed = 0;
  let discarded = 0;
  for (;;) {
    const { rows } = await client.query<Candidate>(
      `
      SELECT v.id, v.description, v.description_hash FROM venues v
      WHERE starts_with(v.id, $1) AND v.id > $2 AND v.archived_at IS NULL AND v.description IS NOT NULL
      AND NOT EXISTS (SELECT FROM venue_embeddings e WHERE e.venue_id = v.id
        AND e.model_id = $3 AND e.description_hash = v.description_hash)
      ORDER BY v.id LIMIT $4`,
      [fixturePrefix, cursor, provider.modelId, batchSize],
    );
    if (!rows.length) break;
    cursor = defined(rows.at(-1)).id;
    let results;
    try {
      results = await provider.embed(rows.map((row): string => row.description));
    } catch {
      failed += rows.length;
      continue;
    }
    if (!Array.isArray(results) || results.length !== rows.length) {
      failed += rows.length;
      continue;
    }
    const ready = rows.flatMap(
      (
        { id, description_hash },
        i,
      ): { id: string; description_hash: string; embedding: string }[] => {
        const vector = results[i];
        if (!validVector(vector)) return [];
        return [{ id, description_hash, embedding: JSON.stringify(vector.map(Math.fround)) }];
      },
    );
    failed += rows.length - ready.length;
    if (!ready.length) continue;
    const saved = await client.query(
      `
      WITH current_inputs AS (
        SELECT v.id, v.description_hash, r.embedding
        FROM jsonb_to_recordset($1::jsonb) AS r(id text,description_hash text,embedding text)
        JOIN venues v ON v.id = r.id AND v.description_hash = r.description_hash
        WHERE v.archived_at IS NULL ORDER BY v.id FOR UPDATE OF v
      )
      INSERT INTO venue_embeddings (venue_id,model_id,description_hash,embedding,generated_at)
      SELECT id,$2,description_hash,embedding::vector,$3 FROM current_inputs
      ON CONFLICT (venue_id,model_id) DO UPDATE SET description_hash=EXCLUDED.description_hash,
        embedding=EXCLUDED.embedding, generated_at=EXCLUDED.generated_at
      WHERE venue_embeddings.description_hash IS DISTINCT FROM EXCLUDED.description_hash`,
      [JSON.stringify(ready), provider.modelId, fixtureTime],
    );
    generated += defined(saved.rowCount);
    discarded += ready.length - defined(saved.rowCount);
  }

  const {
    rows: [coverage],
  } = await client.query(
    `
    SELECT count(*)::int AS eligible, count(e.venue_id)::int AS covered
    FROM venues v LEFT JOIN venue_embeddings e ON e.venue_id=v.id AND e.model_id=$2
      AND e.description_hash=v.description_hash
    WHERE starts_with(v.id,$1) AND v.archived_at IS NULL AND v.description IS NOT NULL`,
    [fixturePrefix, provider.modelId],
  );
  return {
    generated,
    failed,
    discarded,
    covered: coverage.covered as number,
    pending: coverage.eligible - coverage.covered,
    reused: coverage.covered - generated,
  };
}
