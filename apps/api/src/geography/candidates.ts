import {
  type EffectiveSearchArea,
  effectiveSearchArea,
  geographicCriteria,
  type SearchLocation,
} from '@happykid/shared/geography';

import { fixturePrefix } from '../catalog/fixtures.js';
import { cityId, type Database, market } from './lookup.js';

/**
 * Identifies a venue relative to the selected area.
 */
export interface GeographicCandidate {
  /** Catalog venue identifier. */
  venueId: string;
  /** Whether the venue lies inside the requested boundary. */
  withinSelectedArea: boolean;
}

/**
 * Describes the effective area and candidate venues.
 */
export interface GeographicResult {
  /** Resolved search area. */
  area: EffectiveSearchArea;
  /** Venues available for geographic comparison. */
  candidates: GeographicCandidate[];
  /** Broader boundary available with consent. */
  wideningTarget?: SearchLocation;
}

/**
 * Signals an unsupported or inconsistent search location.
 *
 * @example
 * `throw new InvalidLocation();`
 */
export class InvalidLocation extends Error {
  constructor() {
    super('Invalid or unresolved location');
  }
}

type CandidateRow = {
  city_id: string | null;
  label: string;
  parent_label: string | null;
  venue_id: string | null;
  is_local: boolean | null;
};

// A recursive UNION over IDs alone visits each nested area at most once.
const descendants = `,
  descendants(id) AS (
    SELECT id FROM origin
    UNION
    SELECT p.id FROM places p JOIN descendants d ON p.parent_id=d.id
    WHERE p.market=$1 AND starts_with(p.id,$2) AND p.kind='district'
  )`;

// Only fixed SQL fragments vary by mode. A strict search keeps the spatial predicate
// in WHERE so PostgreSQL can use the location index instead of scanning the market.
function candidateQuery(
  location: SearchLocation,
  required: boolean,
  radiusKm: number,
): { text: string; values: (string | number)[] } {
  const values: (string | number)[] = [
    market,
    fixturePrefix,
    location.placeId,
    location.kind,
    cityId,
  ];
  const target =
    required || location.kind === 'city'
      ? 'NULL'
      : "(SELECT id FROM places WHERE market=$1 AND id=$5 AND kind='city')";
  let membership = 'TRUE';
  if (location.kind === 'postalCode') {
    // Allow 10 nanometres for geodesic round-off at the inclusive boundary.
    values.push(radiusKm * 1000 + 1e-8);
    membership = 'ST_DWithin(v.location, origin.reference_point, $6)';
  } else if (location.kind === 'district') {
    membership = 'v.admin_place_id IN (SELECT id FROM descendants)';
  }
  const text = `
    WITH RECURSIVE origin AS (
      SELECT p.id, p.canonical_name, p.reference_point, parent.canonical_name AS parent_label
      FROM places p
      LEFT JOIN places parent ON parent.id=p.parent_id AND parent.market=p.market AND starts_with(parent.id,$2)
      WHERE p.market=$1 AND starts_with(p.id,$2) AND p.id=$3 AND p.kind=$4
        AND (p.kind <> 'city' OR p.id=$5)
    )${location.kind === 'district' ? descendants : ''},
    candidates AS (
      SELECT v.id, ${required ? 'TRUE' : membership} AS is_local
      FROM origin CROSS JOIN venues v JOIN places a ON a.id=v.admin_place_id
      WHERE a.market=$1 AND starts_with(a.id,$2) AND starts_with(v.id,$2)
        AND v.archived_at IS NULL AND ${required ? membership : 'TRUE'}
    )
    SELECT origin.canonical_name AS label, origin.parent_label, c.id AS venue_id, c.is_local,
           ${target} AS city_id
    FROM origin LEFT JOIN candidates c ON TRUE ORDER BY c.id`;
  return { text, values };
}

/**
 * Resolve the search boundary and query venue membership.
 *
 * @param db - Database query service.
 * @param criteria - Requested event criteria.
 * @param radiusKm - Default postal radius in kilometres.
 * @returns Scoped venues and possible widening.
 */
export async function geographicCandidates(
  db: Database,
  criteria: unknown,
  radiusKm: number,
): Promise<GeographicResult> {
  const parsed = geographicCriteria.safeParse(criteria);
  if (!parsed.success || !parsed.data.location) throw new InvalidLocation();
  const { location, locationPreference } = parsed.data;
  const query = candidateQuery(location, locationPreference === 'required', radiusKm);
  const { rows } = await db.query<CandidateRow>(query.text, query.values);
  // A valid but empty area retains its origin, unlike an invalid or removed place.
  const origin = rows[0];
  if (!origin) throw new InvalidLocation();
  const area = effectiveSearchArea.parse({
    mode: location.kind === 'city' ? 'metroWide' : location.kind,
    place: { ...location, label: origin.label, parentLabel: origin.parent_label ?? undefined },
    ...(location.kind === 'postalCode' ? { defaultRadiusKm: radiusKm } : {}),
  });
  const candidates = rows.flatMap((row): { venueId: string; withinSelectedArea: boolean }[] =>
    row.venue_id === null
      ? []
      : [{ venueId: row.venue_id, withinSelectedArea: row.is_local === true }],
  );
  const result: GeographicResult = { area, candidates };
  if (origin.city_id) result.wideningTarget = { kind: 'city', placeId: origin.city_id };
  return result;
}
