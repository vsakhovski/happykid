import { placeResolution, type SearchLocation } from '@happykid/shared/geography';
import type pg from 'pg';

import { fixturePrefix } from '../catalog/fixtures.js';
import { type LookupPlace, resolvePlace } from './resolve.js';

export const market = 'de-bonn';
export const cityId = fixturePrefix + 'city';
export type Database = pg.Pool | pg.PoolClient;

// Load the small supported gazetteer once per request. A raw location query never goes to SQL.
/**
 * Look up a postal code or place name in the catalog.
 *
 * @param db - Database query service.
 * @param query - Destination entered by the parent.
 * @param widerThan - Resolve the market city for this active local search instead of matching text.
 * @returns Resolution and matching places.
 */
export async function lookupPlaces(
  db: Database,
  query: string,
  widerThan?: SearchLocation,
): Promise<import('@happykid/shared/geography').PlaceResolution> {
  const { rows } = await db.query<LookupPlace>(
    `
    SELECT p.id AS "placeId", p.kind, p.canonical_name AS label, p.aliases,
           p.postal_code AS "postalCode", parent.canonical_name AS "parentLabel"
    FROM places p
    LEFT JOIN places parent ON parent.id=p.parent_id AND parent.market=p.market AND starts_with(parent.id,$2)
    WHERE p.market=$1 AND starts_with(p.id,$2)
      AND (p.kind <> 'city' OR p.id=$3)`,
    [market, fixturePrefix, cityId],
  );
  for (const row of rows) {
    if (row.parentLabel == null) delete row.parentLabel;
  }
  if (widerThan) {
    const origin = rows.find(
      (place): boolean => place.placeId === widerThan.placeId && place.kind === widerThan.kind,
    );
    const city = rows.find((place): boolean => place.placeId === cityId && place.kind === 'city');
    if (!origin || origin.kind === 'city' || !city)
      return { status: 'unknown', reason: 'unknown_place', places: [] };
    return {
      status: 'resolved',
      places: [{ kind: 'city', placeId: city.placeId, label: city.label }],
    };
  }
  return placeResolution.parse(resolvePlace(query, rows));
}

/**
 * Recognize database failures that prevent lookup.
 *
 * @param error - Failure to inspect.
 * @returns Whether the failure indicates an outage.
 */
export function databaseUnavailable(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = 'code' in error ? String(error.code) : '';
  return (
    code.startsWith('08') ||
    [
      'ECONNREFUSED',
      'ECONNRESET',
      'ETIMEDOUT',
      'EPIPE',
      'EAI_AGAIN',
      'ENOTFOUND',
      '57P01',
      '57P02',
      '57P03',
      '57014',
      '55P03',
      '53300',
    ].includes(code) ||
    /connection (terminated|timeout)|timeout exceeded when trying to connect|query read timeout/i.test(
      error.message,
    )
  );
}
