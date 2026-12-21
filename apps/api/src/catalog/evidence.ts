import { isDeepStrictEqual } from 'node:util';

import { defined } from '@happykid/shared/defined';
import type { OfferingFacts } from '@happykid/shared/eligibility';

import type { Catalog } from './fixtures.js';

type Observation = Catalog['evidence'][number];
type EvidenceMatch = { present: boolean; ids: string[]; row: Observation | undefined };
type Key = Observation['fact_key'];

// The fixture identity excerpts bundle these fields. Cake and price always need dedicated evidence.
const venueFields = ['weekly_hours', 'date_exceptions', 'amenities'] as const;
const offerFields = [
  'occasion_ids',
  'interest_ids',
  'min_age',
  'max_age',
  'min_children',
  'max_children',
  'min_participants',
  'max_participants',
  'valid_from',
  'valid_until',
  'duration_minutes',
] as const;

function covered<T, K extends keyof T>(source: T, keys: readonly K[]): Partial<Pick<T, K>> {
  const values: Partial<Pick<T, K>> = {};
  for (const key of keys) values[key] = source[key];
  return values;
}

function indexEvidence(
  rows: Observation[],
  now: number,
): (kind: 'venue' | 'offer', subject: string, fact: Key) => EvidenceMatch {
  const index = new Map<string, Observation[]>();
  const key = (kind: 'venue' | 'offer', subject: string, fact: Key): string =>
    kind + ':' + subject + ':' + fact;
  for (const row of rows) {
    const id = row.offering_id
      ? key('offer', row.offering_id, row.fact_key)
      : key('venue', defined(row.venue_id), row.fact_key);
    // Keep an empty entry for stale dedicated evidence to prevent fallback to a bundled field.
    let group = index.get(id);
    if (!group) index.set(id, (group = []));
    if (
      !row.superseded_by_id &&
      Date.parse(row.observed_at) <= now &&
      now < Date.parse(row.expires_at)
    )
      group.push(row);
  }
  return (kind: 'venue' | 'offer', subject: string, fact: Key): EvidenceMatch => {
    const group = index.get(key(kind, subject, fact));
    const first = group?.[0];
    const conflict = group?.some(
      (row): boolean => !isDeepStrictEqual(row.normalized_value, first?.normalized_value),
    );
    return {
      present: group !== undefined,
      ids: group?.map((row): string => row.id).sort() ?? [],
      row: conflict ? undefined : first,
    };
  };
}

/**
 * Resolve current evidence for each catalog offer.
 *
 * @param catalog - Catalog records to evaluate.
 * @param asOf - Evidence validity instant.
 * @returns Supported facts in input order.
 */
export function prepareOfferings(
  catalog: Pick<Catalog, 'venues' | 'offerings' | 'evidence'>,
  asOf: string,
): OfferingFacts[] {
  const now = Date.parse(asOf);
  if (!Number.isFinite(now)) throw new RangeError('Invalid evidence clock');
  const lookup = indexEvidence(catalog.evidence, now);
  const venues = new Map(
    catalog.venues.map((v): readonly [string, { venue: OfferingFacts['venue']; ids: string[] }] => {
      const identity = lookup('venue', v.id, 'identity');
      const supported =
        identity.row?.normalized_value === v.name && identity.ids.includes(v.id + ':identity');
      const venue = {
        id: v.id,
        archived_at: v.archived_at,
        ...(supported && covered(v, venueFields)),
      };
      return [v.id, { venue, ids: identity.ids }] as const;
    }),
  );
  return catalog.offerings.map((o): OfferingFacts => {
    const parent = venues.get(o.venue_id);
    if (!parent) throw new Error('Missing offering venue');
    const get = (fact: Key): EvidenceMatch => lookup('offer', o.id, fact);
    const identity = get('identity');
    const supported =
      identity.row?.normalized_value === o.title && identity.ids.includes(o.id + ':identity');
    const price = get('price');
    const snacks = get('food.outsideSnacks'),
      drinks = get('food.outsideDrinks'),
      provides = get('food.venueProvides');
    const cake = get('food.outsideCake');
    const meals = get('food.outsideMeals');
    const catering = get('food.catering');
    const supervision = get('supervision');
    const schedule = get('schedule');
    const guidance = get('ageGuidance');
    const bundled = (fact: typeof identity): string[] => (fact.present ? fact.ids : identity.ids);
    const supervisionValue =
      supervision.row?.fact_key === 'supervision'
        ? supervision.row.normalized_value
        : !supervision.present && supported
          ? o.supervision
          : undefined;
    const sessions =
      schedule.row?.fact_key === 'schedule'
        ? schedule.row.normalized_value
        : !schedule.present && supported && o.schedule
          ? { mode: 'fixed' as const, starts: o.schedule }
          : undefined;

    return {
      venue: parent.venue,
      offer: {
        id: o.id,
        venue_id: o.venue_id,
        archived_at: o.archived_at,
        ...(supported && covered(o, offerFields)),
        supervision: supervisionValue,
        food_policy: {
          outsideSnacks:
            snacks.row?.fact_key === 'food.outsideSnacks' ? snacks.row.normalized_value : undefined,
          outsideDrinks:
            drinks.row?.fact_key === 'food.outsideDrinks' ? drinks.row.normalized_value : undefined,
          venueProvides:
            provides.row?.fact_key === 'food.venueProvides'
              ? provides.row.normalized_value
              : undefined,
          outsideCake:
            cake.row?.fact_key === 'food.outsideCake' ? cake.row.normalized_value : undefined,
          outsideMeals:
            meals.row?.fact_key === 'food.outsideMeals'
              ? meals.row.normalized_value
              : !meals.present && supported
                ? o.food_policy?.outsideMeals
                : undefined,
          catering:
            catering.row?.fact_key === 'food.catering'
              ? catering.row.normalized_value
              : !catering.present && supported
                ? o.food_policy?.catering
                : undefined,
        },
        price_rules:
          price.row?.fact_key === 'price' &&
          isDeepStrictEqual(price.row.normalized_value, o.price_rules)
            ? price.row.normalized_value
            : undefined,
      },
      sessions,
      guidance:
        guidance.row?.fact_key === 'ageGuidance' ? guidance.row.normalized_value : undefined,
      ids: {
        venue: parent.ids,
        offer: identity.ids,
        sessions: bundled(schedule),
        price: price.ids,
        outsideSnacks: snacks.ids,
        outsideDrinks: drinks.ids,
        venueProvides: provides.ids,
        guidance: guidance.ids,
        supervision: bundled(supervision),
        outsideCake: cake.ids,
        catering: bundled(catering),
        outsideMeals: bundled(meals),
      },
    };
  });
}
