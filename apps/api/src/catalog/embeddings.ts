import { readFile } from 'node:fs/promises';
import type pg from 'pg';
import { z } from 'zod';
import { fixturePrefix, fixtureTime, normalizeDescription } from './fixtures.js';

const dimensions = 1536;
const batchSize = 16;
export interface EmbeddingProvider {
  modelId: string;
  embed(texts: string[]): Promise<(number[] | undefined)[]>;
}

const vectors = z.record(z.string(), z.array(z.number()).min(1).max(dimensions));
const responses = z.strictObject({ descriptions: vectors, queries: vectors });

// The JSON stores leading components only. Every remaining component is zero.
export function fixtureEmbeddings(): EmbeddingProvider {
  let matches: Map<string, number[]> | undefined;
  return {
    modelId: 'fixture-v1',
    async embed(texts) {
      if (!matches) {
        const input = JSON.parse(await readFile('database/fixtures/embeddings.json', 'utf8'));
        const { descriptions, queries } = responses.parse(input);
        matches = new Map(Object.entries({ ...descriptions, ...queries }));
      }
      return texts.map((text) => {
        const prefix = matches!.get(normalizeDescription(text));
        return prefix && prefix.concat(Array(dimensions - prefix.length).fill(0));
      });
    },
  };
}

export function validVector(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === dimensions &&
    value.every((n) => typeof n === 'number' && Number.isFinite(Math.fround(n))) &&
    value.some((n) => Math.fround(n) !== 0)
  );
}

type Candidate = { id: string; description: string; description_hash: string };

// Keep provider calls outside transactions. One statement locks and rechecks just the
// matching venues, so a concurrent edit or archival wins over a delayed response.
export async function backfill(client: pg.PoolClient, provider: EmbeddingProvider) {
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
    cursor = rows.at(-1)!.id;
    let results;
    try {
      results = await provider.embed(rows.map((row) => row.description));
    } catch {
      failed += rows.length;
      continue;
    }
    if (!Array.isArray(results) || results.length !== rows.length) {
      failed += rows.length;
      continue;
    }
    const ready = rows.flatMap(({ id, description_hash }, i) => {
      const vector = results[i];
      if (!validVector(vector)) return [];
      return [{ id, description_hash, embedding: JSON.stringify(vector.map(Math.fround)) }];
    });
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
    generated += saved.rowCount!;
    discarded += ready.length - saved.rowCount!;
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
