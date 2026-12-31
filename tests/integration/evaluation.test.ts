import http from 'node:http';
import https from 'node:https';

import { defined } from '@happykid/shared/defined';
import type { Match } from '@happykid/shared/eligibility';
import { evaluateOfferings, type OfferingEvaluation } from '@happykid/shared/eligibility';
import { expect, test, vi } from 'vitest';

import { prepareOfferings } from '../../apps/api/src/catalog/evidence.js';
import { fixtureTime, parseFixtures, readFixtures } from '../../apps/api/src/catalog/fixtures.js';
import { restoreCatalog } from '../../apps/api/src/catalog/persist.js';
import { withCatalog } from './catalog-db.js';

const essentials = {
  occasion: 'birthday',
  date: '2027-04-18',
  location: { kind: 'city', placeId: 'fixture:bonn:city' },
};
const family = {
  ...essentials,
  childCount: 6,
  childAges: { min: 7, max: 10 },
  food: { outsideMeals: 'preferred', outsideCake: 'preferred' },
};
const party = (results: OfferingEvaluation[], id: string): OfferingEvaluation =>
  defined(results.find((r): boolean => r.offeringId === 'fixture:bonn:' + id + ':party'));

test('two catalog replays preserve every assessment, no queries or providers during evaluation', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    const input = await readFixtures();
    const expected = evaluateOfferings(family, prepareOfferings(input, fixtureTime));
    for (let i = 0; i < 2; i++) {
      await restoreCatalog(db, input);
      // Reconstruct just the fixture projection with database JSONB and local dates.
      const {
        rows: [row],
      } = await db.query(`SELECT
        (SELECT jsonb_agg(jsonb_strip_nulls(to_jsonb(o)) ORDER BY id) FROM offerings o) AS offerings,
        (SELECT jsonb_agg(jsonb_strip_nulls(to_jsonb(v) - 'description_hash' - 'location') ||
          jsonb_build_object('location',jsonb_build_array(ST_X(location::geometry),ST_Y(location::geometry))))
          FROM venues v) AS venues,
        (SELECT jsonb_agg(jsonb_strip_nulls(to_jsonb(e))) FROM evidence e) AS evidence`);
      const catalog = parseFixtures({ ...input, ...row });
      const original = structuredClone({ catalog, family });
      const forbid = (): never => {
        throw Error('unexpected IO');
      };
      const requests = [
        vi.spyOn(db, 'query').mockImplementation(forbid),
        vi.spyOn(globalThis, 'fetch').mockImplementation(forbid),
        vi.spyOn(http, 'request').mockImplementation(forbid),
        vi.spyOn(https, 'request').mockImplementation(forbid),
      ];
      try {
        const facts = prepareOfferings(catalog, fixtureTime);
        const snapshot = structuredClone(facts);
        const results = evaluateOfferings(family, facts);
        expect(results).toHaveLength(45);
        expect(new Set(results.map((r): string => r.offeringId)).size).toBe(45);
        expect(results).toEqual(evaluateOfferings(family, facts));
        expect(results).toEqual(expect.arrayContaining(expected));
        expect({ catalog, family }).toEqual(original);
        expect(facts).toEqual(snapshot);
        for (const request of requests) expect(request).not.toHaveBeenCalled();
      } finally {
        vi.restoreAllMocks();
      }
    }
  }));

test('minimal exploration and six-child wishes retain alternatives until a requirement is explicit', async (): Promise<void> => {
  const facts = prepareOfferings(await readFixtures(), fixtureTime);
  const initial = evaluateOfferings(essentials, facts);
  expect(initial.filter((r): boolean => r.eligibility === 'eligible')).toHaveLength(31);
  expect(
    initial.every(
      (r): false | 'range' | 'minimum' | 'unknown' | 'exact' | 'free' | 'partial' =>
        r.bookingAvailability === 'unconfirmed' && r.price.status,
    ),
  ).toBe(true);
  expect(party(initial, 'clay').requirements).toContainEqual(
    expect.objectContaining({
      reasonCode: 'child_capacity',
      status: 'unchecked',
      min: 6,
      max: 10,
    }),
  );
  const results = evaluateOfferings(family, facts);
  expect(results.filter((r): boolean => r.eligibility === 'eligible')).toHaveLength(20);
  expect(party(results, 'clay')).toMatchObject({
    eligibility: 'eligible',
    requiredAdults: 1,
    price: { minimumMinor: 22800, maximumMinor: null, status: 'partial' },
  });
  for (const id of ['clay', 'edge', 'music']) {
    expect(
      party(results, id)
        .matches.filter((m): boolean => m.reasonCode === 'food_policy')
        .map((m): Match => m.match),
    ).toEqual(['strong', 'strong']);
  }
  expect(party(results, 'paper').eligibility).toBe('eligible');
  expect(party(results, 'paper').matches).toContainEqual(
    expect.objectContaining({
      criterion: 'outsideMeals',
      match: 'mismatch',
      strength: 'preferred',
    }),
  );
  const strict = evaluateOfferings({ ...family, food: { outsideMeals: 'required' } }, facts);
  expect(party(strict, 'clay').eligibility).toBe('eligible');
  expect(party(strict, 'paper').eligibility).toBe('eligible');
  expect(party(strict, 'paper').price).toEqual(party(results, 'paper').price);
  expect(party(strict, 'unknown').eligibility).toBe('eligible');
  const cake = evaluateOfferings({ ...family, food: { outsideCake: 'required' } }, facts);
  for (const id of ['bounce', 'drum', 'unknown']) {
    expect(party(cake, id).eligibility).toBe('eligible');
    expect(party(cake, id).uncertainties).toContainEqual(
      expect.objectContaining({
        criterion: 'outsideCake',
        ask: 'venue',
        blocking: false,
      }),
    );
  }
  expect(party(cake, 'bread').eligibility).toBe('eligible');
  expect(
    party(cake, 'bounce').uncertainties.find((q): boolean => q.criterion === 'outsideCake')
      ?.evidenceIds,
  ).toHaveLength(2);
});

test('ten-child fixture regression checks closures, admission, supervision, prices and budget edits', async (): Promise<void> => {
  const facts = prepareOfferings(await readFixtures(), fixtureTime);
  const ten = { ...essentials, childCount: 10, childAges: { min: 7, max: 9 } };
  const results = evaluateOfferings(ten, facts);
  for (const [id, reasonCode] of Object.entries({
    lake: 'closed',
    maze: 'child_capacity',
    team: 'admission_age',
    quiet: 'admission_age',
    retired: 'inactive',
  })) {
    expect(party(results, id).eligibility).toBe('excluded');
    expect(party(results, id).requirements).toContainEqual(
      expect.objectContaining({ reasonCode, status: 'contradicted' }),
    );
  }
  expect(party(results, 'garden')).toMatchObject({
    eligibility: 'eligible',
    price: { status: 'free' },
  });
  expect(party(results, 'unknown')).toMatchObject({
    eligibility: 'eligible',
    price: { status: 'unknown' },
  });
  expect(party(results, 'climb')).toMatchObject({
    eligibility: 'needsConfirmation',
    requiredAdults: 2,
    price: { minimumMinor: 18000 },
  });
  expect(party(results, 'climb').uncertainties).toContainEqual(
    expect.objectContaining({
      reasonCode: 'adult_count',
      ask: 'parent',
      blocking: true,
    }),
  );
  const budget = { basis: 'total', strength: 'required', amountMinor: 25000 };
  const unresolved = party(evaluateOfferings({ ...ten, budget }, facts), 'clay');
  expect(unresolved.eligibility).toBe('needsConfirmation');
  expect(unresolved.uncertainties).toContainEqual(
    expect.objectContaining({ criterion: 'budget', ask: 'parent' }),
  );
  const adults = { ...ten, adultCount: 4 };
  const priced = evaluateOfferings(adults, facts);
  expect(party(priced, 'paper').price.maximumMinor).toBe(16000);
  expect(party(priced, 'clay').price.maximumMinor).toBe(25200);
  expect(party(evaluateOfferings({ ...adults, budget }, facts), 'clay').eligibility).toBe(
    'alternative',
  );
  expect(
    party(
      evaluateOfferings({ ...adults, budget: { ...budget, strength: 'preferred' } }, facts),
      'clay',
    ).eligibility,
  ).toBe('eligible');
  expect(party(evaluateOfferings({ ...ten, adultCount: 0 }, facts), 'clay').eligibility).toBe(
    'excluded',
  );
});

test('typed guidance, arrangement and triggered fees survive JSONB publication and expiry independently', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    const data = await readFixtures();
    const clay = defined(data.offerings.find((o): boolean => o.id === 'fixture:bonn:clay:party'));
    const identity = defined(data.evidence.find((e): boolean => e.id === clay.id + ':identity'));
    const price = defined(data.evidence.find((e): boolean => e.id === clay.id + ':price'));
    if (price.fact_key !== 'price') throw Error('Missing fixture price');
    clay.price_rules = [
      {
        basis: 'package',
        amount: 22000,
        services: [{ id: 'meal', basis: 'perChild', amount: 1200, whenRequired: 'catering' }],
      },
    ];
    price.normalized_value = clay.price_rules;
    const updated = parseFixtures({
      ...data,
      evidence: [
        ...data.evidence.filter((e): boolean => e.fact_key !== 'ageGuidance'),
        {
          ...identity,
          id: clay.id + ':guide',
          fact_key: 'ageGuidance',
          normalized_value: { min: 8, max: 9 },
        },
        {
          ...identity,
          id: clay.id + ':sessions',
          fact_key: 'schedule',
          normalized_value: { mode: 'byArrangement', days: ['sun'] },
        },
      ],
    });
    await restoreCatalog(db, updated);
    const {
      rows: [row],
    } = await db.query(
      `SELECT
      (SELECT price_rules FROM offerings WHERE id=$1) AS rules,
      (SELECT jsonb_agg(jsonb_strip_nulls(to_jsonb(e))) FROM evidence e WHERE offering_id=$1) AS evidence`,
      [clay.id],
    );
    expect(row.rules).toEqual(clay.price_rules);
    const catalog = parseFixtures({
      ...data,
      evidence: [
        ...data.evidence.filter((e): boolean => e.offering_id !== clay.id),
        ...row.evidence,
      ],
    });
    const facts = prepareOfferings(catalog, fixtureTime);
    const result = party(
      evaluateOfferings(
        { ...family, food: { catering: 'required' }, interests: [{ value: 'painting' }] },
        facts,
      ),
      'clay',
    );
    expect(result.eligibility).toBe('eligible');
    expect(result.price.maximumMinor).toBe(22000);
    expect(result.matches).toContainEqual(
      expect.objectContaining({ criterion: 'ageGuidance', match: 'partial' }),
    );
    expect(result.matches).toContainEqual(
      expect.objectContaining({ criterion: 'interest', match: 'strong' }),
    );
    const later = prepareOfferings(catalog, '2027-04-03T08:00:00Z');
    const stale = party(
      evaluateOfferings(
        { ...family, budget: { basis: 'total', strength: 'required', amountMinor: 30000 } },
        later,
      ),
      'clay',
    );
    expect(stale.price.status).toBe('unknown');
    expect(stale.eligibility).toBe('needsConfirmation');
    expect(stale.requirements).toContainEqual(
      expect.objectContaining({ reasonCode: 'schedule', status: 'satisfied' }),
    );
  }));

test('only evidenced participation excludes an offering and never the venue', async (): Promise<void> => {
  const catalog = await readFixtures();
  const request = {
    ...family,
    occasion: 'groupActivity',
    date: '2027-04-17',
    childAges: { min: 8, max: 8 },
    excludedInterests: ['painting'],
  };
  const evaluate = (): OfferingEvaluation[] =>
    evaluateOfferings(request, prepareOfferings(catalog, fixtureTime));
  const mixed = defined(catalog.offerings.find((o): boolean => o.id === 'fixture:bonn:clay:party'));
  mixed.interest_ids = ['sculpting', 'painting'];
  const results = evaluate();
  expect(party(results, 'clay').eligibility).toBe('excluded');
  expect(
    results.find((o): boolean => o.offeringId === 'fixture:bonn:clay:group')?.eligibility,
  ).not.toBe('excluded');
  const proof = defined(catalog.evidence.find((e): boolean => e.id === mixed.id + ':identity'));
  proof.expires_at = '2027-04-01T08:00:00Z';
  expect(party(evaluate(), 'clay').matches).toContainEqual(
    expect.objectContaining({ reasonCode: 'excluded_activity', match: 'unknown' }),
  );
});
