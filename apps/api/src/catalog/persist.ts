import type pg from 'pg';

import { type Catalog, descriptionHash, fixturePrefix, normalizeDescription } from './fixtures.js';

// SQL identifiers come exclusively from this list. Each payload is bound as a single parameter.
const columns = {
  places: 'market kind canonical_name aliases parent_id postal_code reference_point',
  venues:
    'name admin_place_id street_address postal_code location timezone description description_language description_hash amenities weekly_hours date_exceptions last_verified_at archived_at',
  offerings:
    'venue_id title format_id occasion_ids interest_ids min_age max_age min_children max_children min_participants max_participants duration_minutes valid_from valid_until schedule supervision food_policy price_rules archived_at',
  sources:
    'canonical_url language last_checked_at last_success_at last_failure_code etag last_modified content_hash',
  evidence:
    'source_id venue_id offering_id fact_key normalized_value excerpt observed_at verification_method expires_at superseded_by_id',
} as const;
const order = Object.keys(columns) as (keyof Catalog)[];
const point = ([longitude, latitude]: [number, number]): string =>
  `SRID=4326;POINT(${longitude} ${latitude})`;

// One transaction restores the reserved namespace and invalidates obsolete vectors.
// The caller holds the fixture lock across this transaction and the subsequent backfill.
/**
 * Replace records in the reserved fixture namespace atomically.
 *
 * @param client - Database session.
 * @param data - Validated catalog records.
 */
export async function restoreCatalog(client: pg.PoolClient, data: Catalog): Promise<void> {
  const payloads = {
    ...data,
    places: data.places.map(
      (p): Omit<typeof p, 'reference_point'> & { reference_point: string } => ({
        ...p,
        reference_point: point(p.reference_point),
      }),
    ),
    venues: data.venues.map(
      (v): Omit<typeof v, 'location'> & { location: string; description_hash?: string } => ({
        ...v,
        location: point(v.location),
        description: v.description && normalizeDescription(v.description),
        description_hash: v.description && descriptionHash(v.description),
      }),
    ),
  };
  await client.query('BEGIN');
  try {
    for (const table of order) {
      const fields = columns[table].split(' ');
      const names = ['id', ...fields].join(', ');
      const updates = fields.map((f): string => f + ' = EXCLUDED.' + f).join(', ');
      await client.query(
        `INSERT INTO ${table} (${names})
        SELECT ${names} FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb)
        ON CONFLICT (id) DO UPDATE SET ${updates}`,
        [JSON.stringify(payloads[table])],
      );
    }
    for (const table of [...order].reverse()) {
      await client.query(
        `DELETE FROM ${table} WHERE starts_with(id, $1) AND id <> ALL($2::text[])`,
        [fixturePrefix, data[table].map((row): string => row.id)],
      );
    }
    await client.query(
      `DELETE FROM venue_embeddings e USING venues v
      WHERE e.venue_id = v.id AND starts_with(v.id, $1)
      AND (e.description_hash IS DISTINCT FROM v.description_hash OR v.archived_at IS NOT NULL)`,
      [fixturePrefix],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
