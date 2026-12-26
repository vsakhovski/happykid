import { explorationCriteria } from '@happykid/shared/criteria';
import { defined } from '@happykid/shared/defined';
import { evaluateOffering, type OfferingFacts } from '@happykid/shared/eligibility';
import { expect, test } from 'vitest';

import { prepareOfferings } from '../../apps/api/src/catalog/evidence.js';
import { fixtureTime, readFixtures } from '../../apps/api/src/catalog/fixtures.js';
import { type Item, order, score } from '../../apps/api/src/search/rank.js';

const base = {
  occasion: 'birthday',
  date: '2027-04-18',
  location: { kind: 'city', placeId: 'fixture:bonn:city' },
};
const facts = prepareOfferings(await readFixtures(), fixtureTime);
const clay = defined(facts.find((f): boolean => f.offer.id.endsWith('clay:party')));
function item(input: object, f: OfferingFacts = clay): Item {
  const c = explorationCriteria.parse({ ...base, ...input });
  const row: Item = {
    facts: f,
    result: evaluateOffering(c, f),
    format: 'creative',
    title: 'Workshop',
  };
  score(row, c);
  return row;
}
test('semantic fit orders custom interests without claiming a verified match', (): void => {
  const criteria = explorationCriteria.parse({ ...base, interests: [{ value: 'paper marbling' }] });
  const row = item(criteria);
  expect(row.score).toBeUndefined();
  score(row, criteria, 0.82);
  expect(row.score).toBeCloseTo(0.82);
  expect(row.result.matches).toContainEqual(
    expect.objectContaining({ criterion: 'interest', value: 'paper marbling', match: 'unknown' }),
  );
});

const count = { childCount: 6, adultCount: 4 };
const cap = { basis: 'total', strength: 'required', amountMinor: 25000 };
const time = (
  at: string,
  strength = 'preferred',
): { preferredTime: { strength: string; value: { earliest: string; latest: string } } } => ({
  preferredTime: { strength, value: { earliest: at, latest: at } },
});
const cases: [string, object, string, number?][] = [
  ['essentials', {}, 'eligible'],
  ['too few', { childCount: 5 }, 'excluded'],
  ['large group', { childCount: 11 }, 'excluded'],
  ['capacity', { childCount: 10 }, 'eligible'],
  ['too young', { childAges: [5, 9] }, 'excluded'],
  ['too old', { childAges: [9, 13] }, 'excluded'],
  ['allowed ages', { childAges: [6, 12] }, 'eligible'],
  ['no adults', { adultCount: 0 }, 'excluded'],
  ['one adult', { adultCount: 1 }, 'eligible'],
  ['budget uncertain', { childCount: 6, budget: cap }, 'needsConfirmation'],
  ['strict cap', { ...count, budget: cap }, 'alternative'],
  ['inclusive cap', { ...count, budget: { ...cap, amountMinor: 25200 } }, 'eligible'],
  ['target', { ...count, budget: { ...cap, strength: 'preferred' } }, 'eligible', 0.96],
  ['per child', { ...count, budget: { basis: 'perChild', amountMinor: 4200 } }, 'eligible', 1],
  ['flexible', { ...count, budget: { basis: 'flexible' } }, 'eligible'],
  ['general food', { food: { bringOwnFood: 'preferred' } }, 'eligible', 1],
  ['snacks unknown', { food: { outsideSnacks: 'required' } }, 'eligible'],
  ['drinks open', { food: { outsideDrinks: 'preferred' } }, 'eligible'],
  ['cake', { food: { outsideCake: 'required' } }, 'eligible'],
  ['leave', { adultPlan: { value: 'allSeparate', strength: 'required' } }, 'alternative'],
  ['prefer leave', { adultPlan: { value: 'allSeparate' } }, 'eligible', 0],
  ['exact start', time('11:00'), 'eligible', 1],
  ['near start', time('11:15'), 'eligible', 0.9],
  ['late start', time('14:00'), 'eligible', 0],
  ['required start', time('14:00', 'required'), 'alternative'],
  ['duration', { durationMinutes: { value: { min: 150 } } }, 'eligible', 0.75],
  ['painting', { interests: [{ value: 'painting' }] }, 'eligible', 1],
  [
    'unverified interest',
    { interests: [{ value: 'swimming', strength: 'required' }] },
    'needsConfirmation',
  ],
];
test.each(cases)('%s', (_, input, status, value): void => {
  const row = item(input);
  expect(row.result.eligibility).toBe(status);
  if (value !== undefined) expect(row.score).toBeCloseTo(value);
});
test('importance changes the trade-off and legacy food requirements remain advisory', (): void => {
  const alternative = structuredClone(clay);
  alternative.offer.food_policy = { outsideMeals: false };
  alternative.offer.price_rules = [{ basis: 'package', amount: 27000 }];
  const expensive = structuredClone(clay);
  expensive.offer.price_rules = [{ basis: 'package', amount: 30000 }];
  const search = (strength: string): Item[] =>
    [expensive, alternative].map((f): Item =>
      item(
        {
          ...count,
          budget: { basis: 'total', amountMinor: 25000 },
          food: { outsideMeals: strength },
        },
        f,
      ),
    );
  expect(order(search('preferred'))[0]?.facts).toBe(alternative);
  expect(order(search('important'))[0]?.facts).toBe(expensive);
  expect(search('required')[1]?.result.eligibility).toBe('eligible');
});
test('overlapping guidance, different group composition and flexible hours', (): void => {
  const f = {
    ...clay,
    guidance: { min: 9, max: 12 },
    sessions: {
      mode: 'flexible' as const,
      windows: { sun: [['11:00', '14:00'] as [string, string]] },
    },
  };
  expect(defined(item({ childAges: [7, 10, 10] }, f).score)).toBeGreaterThan(
    defined(item({ childAges: [7, 7, 10] }, f).score),
  );
  expect(item(time('11:15'), f).score).toBe(1);
});
