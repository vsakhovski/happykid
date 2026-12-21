import { explorationCriteria } from '@happykid/shared/criteria';
import { defined } from '@happykid/shared/defined';
import type { Match } from '@happykid/shared/eligibility';
import { assessPreferences, classify, type OfferingFacts } from '@happykid/shared/eligibility';
import { expect, test } from 'vitest';

import { prepareOfferings } from '../../apps/api/src/catalog/evidence.js';
import { fixtureTime, parseFixtures, readFixtures } from '../../apps/api/src/catalog/fixtures.js';

const base = { occasion: 'birthday', date: '2027-04-18', location: { kind: 'city', placeId: 'c' } };
const find = (all: OfferingFacts[], key: string): OfferingFacts =>
  defined(all.find((f): boolean => f.offer.id === 'fixture:bonn:' + key + ':party'));

test('keeps all food wishes advisory, preserves false, handles stale, missing and conflicting observations', async (): Promise<void> => {
  const all = prepareOfferings(await readFixtures(), fixtureTime);
  const preferred = explorationCriteria.parse({ ...base, food: { outsideCake: 'preferred' } });
  const required = explorationCriteria.parse({ ...base, food: { outsideCake: 'required' } });
  for (const [key, expected] of [
    ['clay', 'eligible'],
    ['bread', 'eligible'],
    ['unknown', 'eligible'],
    ['bounce', 'eligible'],
    ['drum', 'eligible'],
  ] as const) {
    const facts = find(all, key);
    expect(classify([], assessPreferences(preferred, facts, null))).toBe('eligible');
    expect(classify([], assessPreferences(required, facts, null))).toBe(expected);
  }
  expect(find(all, 'bounce').ids.outsideCake).toHaveLength(2);
  expect(find(all, 'drum').ids.outsideCake).toEqual([]);
  const clay = find(all, 'clay');
  expect(clay.ids.price).toEqual(['fixture:bonn:clay:party:price']);
  expect(clay.offer.price_rules?.[0]).toMatchObject({ amount: 22000 });
  const wishes = explorationCriteria.parse({
    ...base,
    food: { catering: 'important', outsideMeals: 'required', outsideCake: 'preferred' },
  });
  expect(assessPreferences(wishes, find(all, 'paper'), 0).map((m): Match => m.match)).toEqual([
    'mismatch',
    'mismatch',
    'strong',
  ]);
});

test('evidence is independent by subject, key and search instant, including the expiry boundary', async (): Promise<void> => {
  const data = await readFixtures();
  data.evidence = data.evidence.filter((e): boolean => e.fact_key !== 'ageGuidance');
  const clay = find(prepareOfferings(data, '2027-04-02T08:00:00Z'), 'clay');
  expect(clay.offer.price_rules).toBeUndefined();
  expect(clay.offer.food_policy?.outsideCake).toBe(true);
  const before = find(prepareOfferings(data, '2027-03-01T10:00:00Z'), 'clay');
  expect(before.offer.supervision).toBeUndefined();
  expect(before.sessions).toBeUndefined();
  const identity = defined(
    data.evidence.find((e): boolean => e.id === 'fixture:bonn:clay:party:identity'),
  );
  const additional = (
    fact_key: string,
    normalized_value: unknown,
  ): Omit<typeof identity, 'fact_key' | 'normalized_value'> & {
    fact_key: string;
    normalized_value: unknown;
  } => ({
    ...identity,
    id: identity.id + ':' + fact_key,
    fact_key,
    normalized_value,
  });
  const changed = parseFixtures({
    ...data,
    evidence: [
      ...data.evidence,
      additional('ageGuidance', { min: 7, max: 10 }),
      additional('schedule', { mode: 'byArrangement', days: ['sun'] }),
      additional('food.outsideSnacks', true),
      additional('food.outsideDrinks', false),
      additional('food.venueProvides', { meals: true }),
      additional('supervision', { minAdults: 2 }),
      additional('food.outsideMeals', false),
    ],
  });
  const terms = find(prepareOfferings(changed, fixtureTime), 'clay');
  expect(terms.offer.food_policy).toMatchObject({
    outsideSnacks: true,
    outsideDrinks: false,
    venueProvides: { meals: true },
  });
  const wishes = assessPreferences(
    explorationCriteria.parse({
      ...base,
      food: { bringOwnFood: 'preferred', outsideDrinks: 'required' },
    }),
    terms,
    2,
  );
  expect(wishes.map((w): Match => w.match)).toEqual(['mismatch', 'partial']);
  expect(classify([], wishes)).toBe('eligible');
  expect(terms.guidance).toEqual({ min: 7, max: 10 });
  expect(terms.sessions?.mode).toBe('byArrangement');
  expect(terms.offer.supervision?.minAdults).toBe(2);
  expect(terms.offer.food_policy?.outsideMeals).toBe(false);
  identity.expires_at = '2027-04-01T10:00:00+02:00';
  identity.observed_at = '2027-03-29T10:00:00+02:00';
  const expired = find(prepareOfferings(data, fixtureTime), 'clay');
  expect(expired.offer.min_age).toBeUndefined();
  expect(expired.offer.food_policy?.outsideCake).toBe(true);
  expect(expired.offer.price_rules).toBeDefined();
  expect((): unknown =>
    parseFixtures({
      ...data,
      evidence: [...data.evidence, additional('ageGuidance', { min: 12, max: 6 })],
    }),
  ).toThrow();
});

test('separation needs explicit permission, enough supervisors and a verified facility', async (): Promise<void> => {
  const all = prepareOfferings(await readFixtures(), fixtureTime);
  const clay = find(all, 'clay');
  const result = (
    facts: OfferingFacts,
    value: string,
    adultCount: number | null,
    min: number,
  ): Match | undefined => {
    const criteria = explorationCriteria.parse({
      ...base,
      adultCount,
      adultPlan: { value, strength: 'required' },
    });
    return assessPreferences(criteria, facts, min)[0]?.match;
  };
  expect(result(clay, 'allSeparate', 4, 1)).toBe('mismatch');
  expect(result(clay, 'together', 1, 1)).toBe('strong');
  expect(result(clay, 'together', 2, 1)).toBe('unknown');
  expect(result(find(all, 'garden'), 'allSeparate', 2, 0)).toBe('strong');
  expect(result(find(all, 'paper'), 'allSeparate', 2, 0)).toBe('unknown');
  const partial = {
    ...clay,
    offer: { ...clay.offer, supervision: { minAdults: 1, adultsMayLeave: true } },
  };
  expect(result(partial, 'someSeparate', 1, 1)).toBe('mismatch');
  expect(result(partial, 'someSeparate', null, 1)).toBe('unknown');
  expect(result(partial, 'someSeparate', 2, 1)).toBe('strong');
  expect(result(partial, 'allSeparate', 2, 1)).toBe('mismatch');
});
