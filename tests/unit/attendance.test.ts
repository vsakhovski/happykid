import type { Offering } from '@happykid/shared/catalog';
import { explorationCriteria } from '@happykid/shared/criteria';
import { defined } from '@happykid/shared/defined';
import type { Eligibility, ReasonCode, VenueRequirement } from '@happykid/shared/eligibility';
import { assessAttendance, classify, type CriterionMatch } from '@happykid/shared/eligibility';
import { expect, test } from 'vitest';

import { readFixtures } from '../../apps/api/src/catalog/fixtures.js';

const base = {
  occasion: 'birthday',
  date: '2027-04-18',
  location: { kind: 'city', placeId: 'fixture:bonn:city' },
};
const offer: Partial<Offering> = {
  occasion_ids: ['birthday'],
  min_age: 6,
  max_age: 12,
  min_children: 6,
  max_children: 10,
  supervision: { minAdults: 1 },
};
function check(
  input: object,
  terms = offer,
): {
  eligibility: Eligibility;
  requirements: VenueRequirement[];
  matches: CriterionMatch[];
  requiredAdults: number | null;
  adultFloor: number;
} {
  const result = assessAttendance(
    explorationCriteria.parse({ ...base, ...input }),
    terms,
    ['id'],
    { min: 7, max: 10 },
    ['guide'],
  );
  return { ...result, eligibility: classify(result.requirements, result.matches) };
}

test('missing answers leave size and age unchecked, supplied limits are inclusive', (): void => {
  const open = check({});
  expect(open.eligibility).toBe('eligible');
  expect(open.matches).toEqual([]);
  expect(
    open.requirements
      .filter((r): boolean => r.status === 'unchecked')
      .map((r): ReasonCode => r.reasonCode),
  ).toEqual(['admission_age', 'child_capacity', 'supervision']);
  for (const childCount of [6, 10]) expect(check({ childCount }).eligibility).toBe('eligible');
  for (const input of [
    { childCount: 5 },
    { childCount: 11 },
    { occasion: 'groupActivity' },
    { childAges: [7, 5, 10] },
    { childAges: { min: 7, max: 13 } },
    { adultCount: 0 },
  ]) {
    expect(check(input).eligibility).toBe('excluded');
  }
  expect(check({ childCount: 6 }, { ...offer, max_children: undefined }).eligibility).toBe(
    'needsConfirmation',
  );
  expect(check({ childAges: [6, 12] }).matches[0]).toMatchObject({
    match: 'mismatch',
    evidenceIds: ['guide'],
  });
  expect(check({ childAges: { min: 6, max: 12 } }).matches[0]?.match).toBe('partial');
  expect(check({ childAges: [7, 10] }).matches[0]?.match).toBe('strong');
  expect(check({ childAges: [6, 12] }).eligibility).toBe('eligible');
});

test('both climbing packages require supervising adults to stay and respect total capacity', async (): Promise<void> => {
  const data = await readFixtures();
  const climbing = data.offerings.filter(
    (o): boolean => !o.id.endsWith(':visit') && o.venue_id === 'fixture:bonn:climb',
  );
  expect(climbing).toHaveLength(2);
  for (const item of climbing) {
    expect(item.supervision).toEqual({ childrenPerAdult: 5, adultsMayLeave: false });
    expect(
      data.evidence.find((e): boolean => e.offering_id === item.id && e.fact_key === 'identity')
        ?.excerpt,
    ).toContain('One supervising adult per five children must stay');
    const unresolved = check({ childCount: 10, occasion: 'groupActivity' }, item);
    expect(unresolved.requiredAdults).toBe(2);
    expect(unresolved.eligibility).toBe('needsConfirmation');
    expect(unresolved.requirements).toContainEqual(
      expect.objectContaining({
        reasonCode: 'total_capacity',
        status: 'unresolved',
        minimumAttendance: 12,
        max: 14,
      }),
    );
  }
  const group = defined(climbing.find((o): boolean => o.id.endsWith(':group')));
  expect(check({ occasion: 'groupActivity', childCount: 4 }, group)).toMatchObject({
    requiredAdults: 1,
    adultFloor: 4,
    eligibility: 'needsConfirmation',
  });
  for (const [children, adults, expected] of [
    [6, 1, 'excluded'],
    [6, 2, 'eligible'],
    [10, 4, 'eligible'],
    [10, 5, 'excluded'],
    [11, 3, 'eligible'],
    [11, 2, 'excluded'],
    [12, null, 'excluded'],
    [4, 1, 'excluded'],
    [4, 4, 'eligible'],
  ] as const) {
    expect(
      check({ occasion: 'groupActivity', childCount: children, adultCount: adults }, group)
        .eligibility,
    ).toBe(expected);
  }
  expect(
    check({ childCount: 6 }, { ...offer, supervision: { minAdults: 3, childrenPerAdult: 5 } })
      .requiredAdults,
  ).toBe(3);
});

test('a known hard conflict takes precedence over missing facts and preferences never exclude', (): void => {
  const incomplete = check({}, { ...offer, supervision: undefined });
  expect(incomplete.eligibility).toBe('eligible');
  expect(check({ adultCount: 0 }, { ...offer, supervision: undefined }).eligibility).toBe(
    'needsConfirmation',
  );
  const wish: CriterionMatch = {
    criterion: 'outsideMeals',
    strength: 'important',
    match: 'mismatch',
    reasonCode: 'food_policy',
    evidenceIds: ['id'],
  };
  expect(classify([], [wish])).toBe('eligible');
  expect(classify([], [{ ...wish, strength: 'required', match: 'unknown' }])).toBe('eligible');
  expect(classify(incomplete.requirements, [{ ...wish, strength: 'required' }])).toBe('eligible');
  expect(check({ adultCount: 0 }, { ...offer, supervision: { minAdults: 0 } }).eligibility).toBe(
    'eligible',
  );
});
