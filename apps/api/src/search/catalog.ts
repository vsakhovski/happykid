import type { EventCriteria } from '@happykid/shared/criteria';
import { defined } from '@happykid/shared/defined';
import { evaluateOfferings } from '@happykid/shared/eligibility';
import type { SearchCard } from '@happykid/shared/search';

import { prepareOfferings } from '../catalog/evidence.js';
import { type Catalog, fixturePrefix, fixtureTime } from '../catalog/fixtures.js';
import type { Database } from '../geography/lookup.js';
import type { Item } from './rank.js';

type Venue = Catalog['venues'][number] & { district: string };
type Evidence = Catalog['evidence'][number] & { canonical_url: string };
/**
 * Load catalog facts and prepare evidence-backed cards.
 *
 * @param db - Database query service.
 * @param ids - Candidate venue identifiers.
 * @param criteria - Requested event criteria.
 * @returns Evaluated items and a card builder.
 */
export async function load(
  db: Database,
  ids: string[],
  criteria: EventCriteria,
): Promise<{
  items: Item[];
  card: (i: Item, featured: boolean, angle?: string) => SearchCard;
  hydrate: (page: Item[]) => Promise<void>;
}> {
  const venues = (
    await db.query<Venue>(
      `SELECT v.id,v.name,v.street_address,v.description,
    v.amenities,v.weekly_hours,v.date_exceptions,p.canonical_name district
    FROM venues v JOIN places p ON p.id=v.admin_place_id
    WHERE v.id=ANY($1) AND v.archived_at IS NULL`,
      [ids],
    )
  ).rows;
  const byId = new Map(venues.map((v): [string, Venue] => [v.id, v]));
  const offerings = (
    await db.query<Catalog['offerings'][number]>(
      `SELECT o.*,valid_from::text,valid_until::text
    FROM offerings o WHERE venue_id=ANY($1) AND archived_at IS NULL AND starts_with(id,$2)
    ORDER BY id`,
      [[...byId.keys()], fixturePrefix],
    )
  ).rows;
  // SQL null means absent to the shared catalog evaluator.
  for (const row of [...venues, ...offerings])
    for (const [key, value] of Object.entries(row)) {
      if (value === null) Reflect.deleteProperty(row, key);
    }
  const evidence = (
    await db.query<Evidence>(
      `SELECT id,venue_id,offering_id,fact_key,normalized_value,
    observed_at::text,expires_at::text,superseded_by_id FROM evidence
    WHERE (venue_id=ANY($1) OR offering_id=ANY($2)) AND starts_with(id,$3)`,
      [ids, offerings.map((o): string => o.id), fixturePrefix],
    )
  ).rows;
  const facts = prepareOfferings({ venues, offerings, evidence }, fixtureTime);
  const results = evaluateOfferings(criteria, facts);
  const current = new Map<string, Evidence[]>();
  const now = Date.parse(fixtureTime);
  for (const e of evidence) {
    if (
      e.fact_key !== 'description' ||
      e.superseded_by_id ||
      Date.parse(e.observed_at) > now ||
      Date.parse(e.expires_at) <= now
    )
      continue;
    const id = defined(e.venue_id);
    if (!current.has(id)) current.set(id, []);
    defined(current.get(id)).push(e);
  }
  const items: Item[] = results.map((result, i): Item => {
    const venue = defined(byId.get(result.venueId));
    const proof = current.get(venue.id)?.filter((e): boolean => e.fact_key === 'description');
    const verified =
      proof?.length && proof.every((e): boolean => e.normalized_value === venue.description);
    return {
      result,
      facts: defined(facts[i]),
      format: defined(offerings[i]).format_id,
      title: defined(offerings[i]).title,
      description: verified ? venue.description : undefined,
      descriptionId: verified ? defined(proof[0]).id : undefined,
    };
  });
  // Hydrate excerpts and original source actions only for the visible page.
  const details = new Map<string, Evidence[]>();
  async function hydrate(page: Item[]): Promise<void> {
    if (!page.length) return;
    const { rows } = await db.query<Evidence>(
      `SELECT e.*,s.canonical_url FROM evidence e
      JOIN sources s ON s.id=e.source_id WHERE (venue_id=ANY($1) OR offering_id=ANY($2))
      AND starts_with(e.id,$3) AND observed_at <= $4 AND expires_at > $4 AND superseded_by_id IS NULL
      ORDER BY observed_at DESC,e.source_id,e.id`,
      [
        page.map((i): string => i.result.venueId),
        page.map((i): string => i.result.offeringId),
        fixturePrefix,
        fixtureTime,
      ],
    );
    for (const e of rows) {
      const id = e.offering_id ?? defined(e.venue_id);
      if (!details.has(id)) details.set(id, []);
      defined(details.get(id)).push(e);
    }
  }
  function card(i: Item, featured: boolean, angle?: string): SearchCard {
    const v = defined(byId.get(i.result.venueId));
    const rows = [...(details.get(i.result.offeringId) ?? []), ...(details.get(v.id) ?? [])];
    const sources = rows.filter(
      (e): boolean =>
        e.fact_key === 'identity' && e.canonical_url.startsWith('https://demo.invalid/'),
    );
    const source =
      sources.find((e): string | undefined => e.offering_id) ??
      sources.find((e): boolean => e.canonical_url.includes('birthday')) ??
      sources[0];
    const labels: Record<string, string> = {
      outsideMeals: 'bring meals',
      outsideDrinks: 'bring drinks',
      outsideSnacks: 'bring snacks',
      outsideCake: 'bring cake',
      catering: 'catering available',
      ageGuidance: 'recommended ages',
      adultPlan: 'adult arrangement',
      startTime: 'start time',
      duration: 'duration',
      budget: 'within budget',
      bringOwnFood: 'bring food',
    };
    const strengths = i.result.matches
      .filter((m): boolean => m.match === 'strong')
      .map((m): string => labels[m.criterion] ?? m.value ?? m.criterion);
    return {
      ...i.result,
      unmetCriteria: i.result.matches.filter(
        (m): boolean => m.strength === 'required' && m.match === 'mismatch',
      ),
      name: v.name,
      title: i.title,
      address: v.street_address,
      district: v.district,
      format: i.format,
      featured,
      description: i.description,
      food: i.facts.offer.food_policy,
      amenities: i.facts.venue.amenities,
      guidance: i.facts.guidance,
      references: i.facts.ids,
      explanation:
        (angle ? angle + ' — ' : '') +
        i.title +
        (strengths.length ? ' · Matches ' + strengths.join(', ') : ''),
      source: source
        ? {
            kind: source.offering_id
              ? 'offer'
              : source.canonical_url.includes('birthday')
                ? 'birthday'
                : 'venue',
            previewId: source.source_id,
          }
        : undefined,
      evidence: rows.map(
        ({
          id,
          excerpt,
          source_id,
          observed_at,
          expires_at,
        }): {
          id: string;
          excerpt: string;
          source_id: string;
          observed_at: string;
          expires_at: string;
        } => ({
          id,
          excerpt,
          source_id,
          observed_at: new Date(observed_at).toISOString(),
          expires_at: new Date(expires_at).toISOString(),
        }),
      ),
    };
  }
  return { items, card, hydrate };
}
