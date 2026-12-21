import { explorationCriteria } from '@happykid/shared/criteria';
import { estimatePrice } from '@happykid/shared/pricing';
import { expect, test } from 'vitest';

import { ageFit, budgetFit, timeFit } from '../../apps/api/src/search/rank.js';
const c = explorationCriteria.parse({
  occasion: 'birthday',
  date: '2027-04-18',
  location: { kind: 'city', placeId: 'bonn' },
  childCount: 6,
});
test.each([
  [6, 12, 1],
  [8, 12, 0.9],
  [6, 9, 0.8],
  [9, 13, 0.584],
  [10, 14, 0.382],
  [4, 7, 0.316],
  [3, 5, 0.016],
])('ages %i-%i', (min, max, v): void => {
  expect(ageFit({ min: 7, max: 10 }, { min, max })).toBeCloseTo(v);
  expect(ageFit([7, 8, 9, 10], { min, max })).toBeCloseTo(v);
});
test.each([
  [0, 1],
  [15, 0.9],
  [30, 0.75],
  [45, 0.625],
  [60, 0.5],
  [120, 0],
])('time %i', (d, v): void => expect(timeFit(d)).toBeCloseTo(v));
test.each([
  [200, 1],
  [250, 1],
  [252, 0.96],
  [260, 0.8],
  [275, 0.5],
  [300, 0],
])('target %i', (n, v): void => {
  expect(
    budgetFit(25000, estimatePrice(c, [{ basis: 'package', amount: n * 100 }], 0, [])),
  ).toBeCloseTo(v);
});
test('bill eight without changing attendance', (): void => {
  const price = estimatePrice(
    c,
    [{ basis: 'perChild', minimumBillableChildren: 8, amount: 900, extraAdult: 0 }],
    0,
    [],
  );
  expect(price.minimumMinor).toBe(7200);
  expect(c.childCount).toBe(6);
});
