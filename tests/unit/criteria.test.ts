import { eventDraft, explorationCriteria } from '@happykid/shared/criteria';
import { expect, test } from 'vitest';

const essentials = {
  occasion: 'birthday',
  date: '2027-04-18',
  location: { kind: 'city', placeId: 'fixture:bonn:city' },
};

test('a blank draft is editable and exploration requires only the three essentials', (): void => {
  const draft = eventDraft.parse({});
  expect(draft).toMatchObject({
    childCount: null,
    childAges: null,
    adultCount: null,
    budget: null,
    interests: [],
  });
  for (const field of Object.keys(essentials)) {
    const result = explorationCriteria.safeParse({ ...essentials, [field]: null });
    expect(result.error?.issues.map((i): PropertyKey[] => i.path)).toEqual([[field]]);
  }
  expect(explorationCriteria.parse(essentials)).toEqual({ ...draft, ...essentials });
  const group = explorationCriteria.parse({
    ...essentials,
    childCount: 6,
    childAges: { min: 7, max: 10 },
  });
  expect(group.adultCount).toBeNull();
  expect(group.budget).toBeNull();
  expect(explorationCriteria.parse({ ...essentials, childAges: [7, 9] }).childCount).toBeNull();
});

test('preserves explicit zero, clears and flexibility with separate location intent', (): void => {
  const draft = explorationCriteria.parse({
    ...essentials,
    adultCount: 0,
    locationPreference: 'required',
    budget: { basis: 'total', amountMinor: 0 },
    interests: [{ value: 'painting' }],
    preferredTime: { value: { earliest: '14:00' } },
    food: { outsideCake: 'important' },
  });
  expect(draft).toMatchObject({
    adultCount: 0,
    locationPreference: 'required',
    food: { outsideCake: 'important' },
    budget: { strength: 'preferred', amountMinor: 0 },
    interests: [{ strength: 'preferred' }],
    preferredTime: { strength: 'preferred' },
  });
  expect(eventDraft.parse({ ...draft, adultCount: null }).adultCount).toBeNull();
  expect(eventDraft.parse({ ...draft, budget: { basis: 'flexible' } }).budget).toEqual({
    basis: 'flexible',
  });
});

test('invalid supplied facts identify their fields', (): void => {
  for (const change of [
    { childCount: 0 },
    { childAges: [] },
    { childAges: { min: 10, max: 7 } },
    { childAges: [7], childCount: 2 },
    { adultCount: -1 },
    { childCount: 1.5 },
    { date: '2027-02-29' },
    { occasion: 'other' },
    { locationPreference: 'important' },
    { budget: { basis: 'total', amountMinor: 0.5 } },
    { budget: { amountMinor: 0 } },
    { food: { outsideCake: true } },
    { durationMinutes: { value: {} } },
    { durationMinutes: { value: { min: 120, max: 60 } } },
    { preferredTime: { value: { earliest: '14:00', latest: '13:00' } } },
    { preferredTime: { value: { latest: '26:00' } } },
  ]) {
    const result = explorationCriteria.safeParse({ ...essentials, ...change });
    expect(result.error?.issues[0]?.path[0]).toBe(Object.keys(change)[0]);
  }
});
