import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';

import {
  ageGuidance,
  identifier,
  language,
  offeringSchema,
  placeSchema,
  priceRules,
  sessionPolicy,
  venueSchema,
} from '@happykid/shared/catalog';
import { defined } from '@happykid/shared/defined';
import { experienceCode } from '@happykid/shared/search';
import { z } from 'zod';

export const fixturePrefix = 'fixture:bonn:';
export const fixtureTime = '2027-04-01T10:00:00+02:00';

/**
 * Canonicalize description text for embedding reuse.
 *
 * @param value - Input value to process.
 * @returns Normalized text.
 */
export function normalizeDescription(value: string): string {
  return value.normalize('NFC').trim().replace(/\s+/gu, ' ');
}
/**
 * Fingerprint the description used for an embedding.
 *
 * @param value - Input value to process.
 * @returns Description digest.
 */
export function descriptionHash(value: string): string {
  return createHash('sha256').update(normalizeDescription(value)).digest('hex');
}

const instant = z.iso.datetime({ offset: true });
const source = z
  .strictObject({
    id: identifier,
    canonical_url: z.url({ protocol: /^https$/ }),
    language,
    last_checked_at: instant.optional(),
    last_success_at: instant.optional(),
    last_failure_code: z.enum(['timeout', 'unavailable', 'missing', 'invalid']).optional(),
    etag: z.string().optional(),
    last_modified: z.string().optional(),
    content_hash: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
  })
  .refine(
    (s): boolean | '' | undefined =>
      !s.last_success_at ||
      (s.last_checked_at && Date.parse(s.last_success_at) <= Date.parse(s.last_checked_at)),
    'Invalid check times',
  );

const observation = {
  id: identifier,
  source_id: identifier,
  venue_id: identifier.optional(),
  offering_id: identifier.optional(),
  excerpt: z.string().trim().min(1),
  observed_at: instant,
  verification_method: z.literal('fixture'),
  expires_at: instant,
  superseded_by_id: identifier.optional(),
};
const evidence = z
  .discriminatedUnion('fact_key', [
    z.strictObject({
      ...observation,
      fact_key: z.literal('food.venueProvides'),
      normalized_value: z.partialRecord(z.enum(['cake', 'snacks', 'drinks', 'meals']), z.boolean()),
    }),
    z.strictObject({
      ...observation,
      fact_key: z.literal('highlight'),
      normalized_value: experienceCode,
    }),
    z.strictObject({
      ...observation,
      fact_key: z.literal('source.kind'),
      normalized_value: z.enum(['offer', 'birthday', 'venue']),
    }),
    z.strictObject({
      ...observation,
      fact_key: z.literal('identity'),
      normalized_value: z.string().trim().min(1),
    }),
    z.strictObject({
      ...observation,
      fact_key: z.literal('description'),
      normalized_value: z.string().trim().min(1),
    }),
    z.strictObject({ ...observation, fact_key: z.literal('price'), normalized_value: priceRules }),
    z.strictObject({
      ...observation,
      fact_key: z.enum([
        'food.outsideCake',
        'food.outsideSnacks',
        'food.outsideDrinks',
        'food.outsideMeals',
        'food.catering',
      ]),
      normalized_value: z.boolean(),
    }),
    z.strictObject({
      ...observation,
      fact_key: z.literal('ageGuidance'),
      normalized_value: ageGuidance,
    }),
    z.strictObject({
      ...observation,
      fact_key: z.literal('schedule'),
      normalized_value: sessionPolicy,
    }),
    z.strictObject({
      ...observation,
      fact_key: z.literal('supervision'),
      normalized_value: offeringSchema.shape.supervision.unwrap(),
    }),
  ])
  .refine(
    (e): boolean => Boolean(e.venue_id) !== Boolean(e.offering_id),
    'Exactly one evidence subject is required',
  )
  .refine((e): boolean => Date.parse(e.expires_at) > Date.parse(e.observed_at), 'Invalid expiry');

const catalog = z.strictObject({
  places: z.array(placeSchema).min(1),
  venues: z.array(venueSchema).min(1),
  offerings: z.array(offeringSchema).min(1),
  sources: z.array(source).min(1),
  evidence: z.array(evidence).min(1),
});
export type Catalog = z.infer<typeof catalog>;

// Only bounded reason codes and field names may reach logs. Omit rejected values.
/**
 * Reports a safe catalog validation or loading failure.
 *
 * @example
 * `throw new FixtureError('schema_not_ready');`
 */
export class FixtureError extends Error {
  constructor(
    public readonly reason: string,
    public readonly field?: string,
  ) {
    super(field ? reason + ' at ' + field : reason);
  }
}

function index<T extends { id: string }>(records: T[], table: string): Map<string, T> {
  const entries = new Map<string, T>();
  for (const [i, row] of records.entries()) {
    if (!row.id.startsWith(fixturePrefix) || row.id === fixturePrefix)
      throw new FixtureError('ownership', table + '.' + i + '.id');
    if (entries.has(row.id)) throw new FixtureError('duplicate_id', table + '.' + i + '.id');
    entries.set(row.id, row);
  }
  return entries;
}

/**
 * Validate catalog records and cross-record references.
 *
 * @param input - Input to validate.
 * @returns Consistent fixture catalog.
 */
export function parseFixtures(input: unknown): Catalog {
  const parsed = catalog.safeParse(input);
  if (!parsed.success) {
    const issue = defined(parsed.error.issues[0]);
    // Dynamic record keys (such as dates) are untrusted. Report only table and row.
    const [table, row, field] = issue.path;
    throw new FixtureError(
      'invalid_field',
      [table, row, field].filter((v): boolean => v !== undefined).join('.') || 'catalog',
    );
  }
  const data = parsed.data;
  const places = index(data.places, 'places');
  const venues = index(data.venues, 'venues');
  const offers = index(data.offerings, 'offerings');
  const sources = index(data.sources, 'sources');
  const facts = index(data.evidence, 'evidence');
  const postcodes = new Set<string>();
  const rooted = new Set<string>();
  for (const [i, p] of data.places.entries()) {
    const chain = new Set<string>();
    let node = p;
    while (node.kind === 'district' && !rooted.has(node.id)) {
      const parent = places.get(defined(node.parent_id));
      if (
        !parent ||
        parent.kind === 'postalCode' ||
        parent.market !== p.market ||
        chain.has(node.id)
      ) {
        throw new FixtureError('invalid_parent', 'places.' + i);
      }
      chain.add(node.id);
      node = parent;
    }
    for (const id of chain) rooted.add(id);
    if (p.postal_code) {
      const key = p.market + ':' + p.postal_code;
      if (postcodes.has(key)) throw new FixtureError('duplicate_postal', 'places.' + i);
      postcodes.add(key);
    }
  }
  if (new Set(data.sources.map((s): string => s.canonical_url)).size !== sources.size)
    throw new FixtureError('duplicate_url');
  for (const [i, o] of data.offerings.entries()) {
    if (!venues.has(o.venue_id)) throw new FixtureError('missing_venue', 'offerings.' + i);
  }
  const described = new Set<string>();
  const priced = new Set<string>();
  for (const [i, e] of data.evidence.entries()) {
    const field = 'evidence.' + i;
    const venue = e.venue_id && venues.get(e.venue_id);
    const offer = e.offering_id && offers.get(e.offering_id);
    if (!sources.has(e.source_id) || (!venue && !offer))
      throw new FixtureError('missing_reference', field);
    if (
      (e.fact_key === 'description' && !venue) ||
      (!['description', 'identity', 'source.kind'].includes(e.fact_key) && !offer)
    ) {
      throw new FixtureError('invalid_subject', field);
    }
    if (e.superseded_by_id) {
      const next = facts.get(e.superseded_by_id);
      if (
        next?.source_id !== e.source_id ||
        next.venue_id !== e.venue_id ||
        next.offering_id !== e.offering_id ||
        next.fact_key !== e.fact_key ||
        Date.parse(next.observed_at) <= Date.parse(e.observed_at)
      ) {
        throw new FixtureError('invalid_replacement', field);
      }
    } else if (
      e.fact_key === 'description' &&
      venue &&
      venue.description &&
      normalizeDescription(e.normalized_value) === normalizeDescription(venue.description)
    ) {
      described.add(venue.id);
    } else if (
      e.fact_key === 'price' &&
      offer &&
      isDeepStrictEqual(e.normalized_value, offer.price_rules)
    ) {
      priced.add(offer.id);
    }
  }
  for (const [i, v] of data.venues.entries()) {
    const place = places.get(v.admin_place_id);
    if (!place || place.kind === 'postalCode')
      throw new FixtureError('invalid_membership', 'venues.' + i);
    if (v.description && !described.has(v.id))
      throw new FixtureError('missing_description_evidence', 'venues.' + i);
  }
  for (const [i, o] of data.offerings.entries()) {
    if (o.price_rules && !priced.has(o.id))
      throw new FixtureError('missing_price_evidence', 'offerings.' + i);
  }
  return data;
}

/**
 * Read and validate the bundled Bonn catalog.
 *
 * @returns Parsed fixtures.
 */
export async function readFixtures(): Promise<Catalog> {
  const text = await readFile('database/fixtures/bonn.json', 'utf8');
  return parseFixtures(JSON.parse(text));
}
