import { expect, test } from 'vitest';
import { readFixtures, parseFixtures, fixtureTime } from '../../apps/api/src/catalog/fixtures.js';

test('Bonn baseline covers the demo, named categories and deliberate unknowns', async () => {
  const data = await readFixtures();
  const active = data.venues.filter((v) => !v.archived_at);
  const offers = data.offerings.filter((o) => !o.archived_at);
  expect(active.length).toBeGreaterThanOrEqual(20);
  expect(offers.length).toBeGreaterThanOrEqual(30);
  expect(new Set(offers.map((o) => o.format_id)).size).toBeGreaterThanOrEqual(5);
  expect(new Set(active.map((v) => v.description_language))).toEqual(
    new Set(['de', 'en', undefined]),
  );
  expect(active.some((v) => v.date_exceptions?.['2027-04-18']?.length === 0)).toBe(true);
  expect(data.venues.some((v) => v.archived_at)).toBe(true);
  const clay = offers.find((o) => o.id === 'fixture:bonn:clay:party')!;
  expect(clay).toMatchObject({
    min_age: 6,
    max_age: 12,
    duration_minutes: 120,
    food_policy: { outsideCake: true },
    price_rules: [{ basis: 'package', amount: 22000, includedChildren: 10, extraAdult: 800 }],
  });
  expect(offers.find((o) => o.id === 'fixture:bonn:paper:party')?.price_rules).toMatchObject([
    { basis: 'package', amount: 16000, includedChildren: 12, includedAdults: 4 },
  ]);
  expect(offers.some((o) => !o.price_rules && !o.food_policy)).toBe(true);
  expect(offers.some((o) => o.price_rules?.some((r) => r.basis === 'free'))).toBe(true);
  expect(data.evidence.some((e) => Date.parse(e.expires_at) < Date.parse(fixtureTime))).toBe(true);
  const conflict = data.evidence.filter(
    (e) => e.offering_id === 'fixture:bonn:bounce:party' && e.fact_key === 'food.outsideCake',
  );
  expect(new Set(conflict.map((e) => e.normalized_value))).toEqual(new Set([true, false]));
  expect(new Set(conflict.map((e) => e.source_id)).size).toBe(2);
  expect(data.sources.every((s) => new URL(s.canonical_url).hostname === 'demo.invalid')).toBe(
    true,
  );
  for (const row of [...data.venues, ...data.offerings]) {
    expect(
      data.evidence.some(
        (e) => (e.venue_id === row.id || e.offering_id === row.id) && e.fact_key === 'identity',
      ),
    ).toBe(true);
  }
});

test('baseline covers every active address ZIP and validates nested ancestry independently of ZIP coverage', async () => {
  const data = await readFixtures();
  const codes = data.places.filter((p) => p.kind === 'postalCode').map((p) => p.postal_code);
  for (const venue of data.venues) {
    if (!venue.archived_at && venue.postal_code) expect(codes).toContain(venue.postal_code);
  }
  const child = data.places.find((p) => p.canonical_name === 'Beuel-Mitte')!;
  expect(child.parent_id).toBe('fixture:bonn:beuel');
  expect(data.venues.find((v) => v.name === 'Demo Paper House')?.admin_place_id).toBe(child.id);
  expect(() =>
    parseFixtures({ ...data, places: data.places.filter((p) => p.postal_code !== '53117') }),
  ).not.toThrow();
  const changeParent = (id: string, parent_id: string) =>
    parseFixtures({
      ...data,
      places: data.places.map((p) => (p.id === id ? { ...p, parent_id } : p)),
    });
  expect(() => changeParent(child.id, 'fixture:bonn:missing')).toThrow('invalid_parent');
  expect(() => changeParent(child.id, 'fixture:bonn:53117')).toThrow('invalid_parent');
  expect(() => changeParent(child.id, child.id)).toThrow();
  expect(() => changeParent(child.parent_id!, child.id)).toThrow('invalid_parent');
});

test('rejects invalid ownership and references, including postal membership and replacement cycles', async () => {
  const data = await readFixtures();
  const district = data.places.find((p) => p.kind === 'district')!;
  const postal = data.places.find((p) => p.kind === 'postalCode')!;
  const old = data.evidence.find((e) => e.superseded_by_id)!;
  const current = data.evidence.find((e) => e.id === old.superseded_by_id)!;
  const replace = (e: typeof old, changes: object) => ({
    ...data,
    evidence: data.evidence.map((row) => (row === e ? { ...row, ...changes } : row)),
  });
  for (const change of [
    { ...data, venues: [{ ...data.venues[0], id: 'external' }, ...data.venues.slice(1)] },
    { ...data, offerings: [...data.offerings, data.offerings[0]] },
    { ...data, venues: data.venues.map((v) => ({ ...v, admin_place_id: postal.id })) },
    { ...data, places: data.places.map((p) => (p === district ? { ...p, market: 'other' } : p)) },
    { ...data, evidence: data.evidence.filter((e) => e.fact_key !== 'description') },
    { ...data, offerings: data.offerings.map((o) => ({ ...o, price_rules: [{ basis: 'free' }] })) },
    replace(old, { superseded_by_id: old.id }),
    replace(old, { offering_id: data.offerings[1]!.id }),
    replace(current, { superseded_by_id: old.id }),
    replace(current, { source_id: 'missing' }),
    replace(current, { venue_id: data.venues[0]!.id }),
    replace(current, { offering_id: undefined }),
  ])
    expect(() => parseFixtures(change)).toThrow();
});
