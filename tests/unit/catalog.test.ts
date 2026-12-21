import { offeringSchema, placeSchema, priceRules, venueSchema } from '@happykid/shared/catalog';
import { expect, test } from 'vitest';

import { descriptionHash, normalizeDescription } from '../../apps/api/src/catalog/fixtures.js';

const offer = {
  id: 'o',
  venue_id: 'v',
  title: 'Clay',
  format_id: 'workshop',
  occasion_ids: ['birthday'],
};
test('catalog preserves unknowns, false and zero separately', (): void => {
  const unknown = offeringSchema.parse(offer);
  expect(unknown.price_rules).toBeUndefined();
  expect(unknown.supervision).toBeUndefined();
  const free = {
    ...offer,
    price_rules: [{ basis: 'free' }],
    food_policy: { outsideCake: false },
    supervision: { minAdults: 0 },
  };
  expect(offeringSchema.parse(free)).toEqual(free);
  expect(
    placeSchema.parse({
      id: 'p',
      market: 'de-bonn',
      kind: 'postalCode',
      postal_code: '01234',
      canonical_name: 'Test',
      reference_point: [7, 50],
    }).postal_code,
  ).toBe('01234');
});

test('rejects invalid ages, counts, dates, time, charges and policy fields', (): void => {
  for (const change of [
    { min_age: 9, max_age: 8 },
    { min_children: 8, max_children: 7 },
    { min_participants: 3, max_participants: 1 },
    { duration_minutes: 0 },
    { valid_from: '2027-04-04', valid_until: '2027-04-03' },
    { valid_from: '2027-02-29' },
    { schedule: { sun: ['25:00'] } },
    { occasion_ids: [] },
    { food_policy: { outsideCake: 'maybe' } },
    { budget: 20 },
  ]) {
    expect(offeringSchema.safeParse({ ...offer, ...change }).success).toBe(false);
  }
  for (const rule of [
    { basis: 'free', amount: 3 },
    { basis: 'package', amount: 1.5 },
    { basis: 'perChild', amount: -1 },
    { basis: 'package', amount: 200, extraAdult: -10 },
    { basis: 'range', amount: 500, maximum: 400 },
  ]) {
    expect(priceRules.safeParse([rule]).success).toBe(false);
  }
});

test('validates coordinates, hours, and description consistency before storage', (): void => {
  const venue = {
    id: 'v',
    name: 'Demo',
    admin_place_id: 'p',
    street_address: 'Demo 1',
    location: [7, 50],
    timezone: 'Europe/Berlin',
    last_verified_at: '2027-04-01T10:00:00+02:00',
  };
  expect(venueSchema.safeParse(venue).success).toBe(true);
  for (const change of [
    { location: [181, 0] },
    { location: [7, -91] },
    { description_language: 'de' },
    { description: 'text' },
    { weekly_hours: { sun: [['13:00', '12:00']] } },
  ]) {
    expect(venueSchema.safeParse({ ...venue, ...change }).success).toBe(false);
  }
  expect(normalizeDescription('  To\u0308pfern\n  mit Ton ')).toBe('Töpfern mit Ton');
  expect(descriptionHash('  To\u0308pfern\n  mit Ton ')).toBe(descriptionHash('Töpfern mit Ton'));
});
