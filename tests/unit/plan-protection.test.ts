import { eventDraft } from '@happykid/shared/criteria';
import { type PlanRequest, planRequest, planResponse } from '@happykid/shared/planning';
import { expect, test, vi } from 'vitest';

import { interpret } from '../../apps/api/src/planning.js';
import { resolveDay } from '../../apps/api/src/planning/calendar.js';
import { containsQuote, type Observation } from '../../apps/api/src/planning/recordings.js';
const criteria = {
  occasion: 'birthday',
  date: '2027-04-02',
  location: { kind: 'city', placeId: 'test:city' },
};
const quote = 'A synthetic turn';
function edit(
  field: Observation['field'],
  value: Observation['value'],
  options: Partial<Observation> = {},
): Observation {
  return { field, value, quote, strength: 'preferred', ...options };
}
function run(
  edits: Observation[],
  saved: object = {},
  other: Partial<PlanRequest> = {},
): ReturnType<typeof interpret> {
  return interpret(
    planRequest.parse({
      revision: 2,
      conversationVersion: 3,
      criteria: { ...criteria, ...saved },
      message: quote,
      hasCurrentResults: true,
      ...other,
    }),
    vi.fn(),
    async (): Promise<Observation[]> => edits,
  );
}
const tomorrow = { anchor: 'today', days: 1, weekday: 5 } as const;
test('legacy readers receive no unsupported restriction, refresh or lost pause', async (): Promise<void> => {
  for (const conversationVersion of [undefined, 2])
    for (const message of [
      'Anything but painting would be fine',
      'We definitely cannot come tomorrow',
    ]) {
      const pendingQuestion = { kind: 'groupBudget' } as const;
      const result = await interpret(
        planRequest.parse({
          revision: 2,
          message,
          criteria,
          conversationVersion,
          hasCurrentResults: true,
          pendingQuestion,
        }),
        vi.fn(),
      );
      expect(planResponse.parse(result)).toMatchObject({
        pendingQuestion,
        outcome: 'unsupported',
        patch: {},
        searchRequested: false,
      });
      expect(result).not.toHaveProperty('unavailableDates');
    }
});
test('exclusion is atomic, idempotent and distinct from removing a wish', async (): Promise<void> => {
  const interests = [{ value: 'Malen', key: 'painting' }];
  const exclude = edit('exclude', 'painting');
  const result = await run([exclude, edit('interest', 'synthetic')], { interests });
  expect(result.patch).toEqual({
    interests: [{ value: 'synthetic', strength: 'preferred' }],
    excludedInterests: ['painting'],
  });
  expect((await run([exclude], result.patch)).patch).toEqual({});
  expect((await run([edit('allow', 'painting')], result.patch)).proposal).toEqual({
    excludedInterests: [],
  });
  expect((await run([edit('removeInterest', 1)], { interests })).patch).toEqual({ interests: [] });
  const protectedResult = await run([exclude, edit('adults', 0)], {
    interests: [{ value: 'painting', strength: 'required' }],
  });
  expect(protectedResult.patch).toEqual({ adultCount: 0 });
  expect(protectedResult.proposal).toEqual({ interests: [], excludedInterests: ['painting'] });
  expect((await run([edit('exclude', 'face painting')])).pendingQuestion).toMatchObject({
    missing: ['activities'],
  });
  expect(eventDraft.safeParse({ interests, excludedInterests: ['painting'] }).success).toBe(false);
});
test('calendar uses only injected anchors, validates leap days, rollover and weekdays', (): void => {
  const day = (value: Observation['value']): string | undefined =>
    resolveDay(value, '2027-12-31', '2028-02-28');
  expect(day({ anchor: 'selected', days: 1, weekday: null })).toBe('2028-02-29');
  expect(day({ year: null, month: 1, day: 1, weekday: 6 })).toBe('2028-01-01');
  expect(day({ year: 2028, month: 1, day: 1, weekday: 0 })).toBeUndefined();
  expect(day('2027-12-30')).toBeUndefined();
  expect(day('2029-02-29')).toBeUndefined();
  expect(day('2028-02-30')).toBeUndefined();
  expect(day({ anchor: 'today', days: Number.MAX_SAFE_INTEGER, weekday: null })).toBeUndefined();
});
test('a rejected day never becomes a positive date or suggestion', async (): Promise<void> => {
  const no = edit('unavailableDate', tomorrow);
  for (const values of [
    [no],
    [no, edit('date', tomorrow)],
    [edit('date', tomorrow, { tentative: true }), no],
  ]) {
    const result = await run(values);
    expect(result).toMatchObject({ unavailableDates: ['2027-04-02'], patch: { date: null } });
    expect(result.suggestions).toBeUndefined();
  }
  expect((await run([no], { date: '2027-04-05' })).patch).toEqual({});
  expect((await run([no, edit('date', '2027-04-03')])).patch).toEqual({ date: '2027-04-03' });
});
test('preserves independent values while rejecting conflicts, invented evidence and invalid arithmetic', async (): Promise<void> => {
  expect(containsQuote('15 kids', '5 kids')).toBe(false);
  expect(containsQuote('Grüße', 'Grüße')).toBe(true);
  const conflicting = [edit('adults', 4), edit('adultsDelta', 1)];
  for (const list of [conflicting, [...conflicting].reverse()]) {
    const r = await run(
      [
        ...list,
        edit('children', { total: 7, parts: [2, 4, 1] }),
        edit('interest', 'fabrication'),
        edit('duration', 30, { quote: 'missing' }),
      ],
      { adultCount: 2 },
    );
    expect(r.patch).toEqual({ childCount: 7 });
    expect(r.pendingQuestion).toMatchObject({ missing: ['duration'] });
  }
  expect((await run([edit('adultsDelta', 4)], { adultCount: 2 })).patch).toEqual({ adultCount: 6 });
  expect((await run([edit('adults', 4)], { adultCount: 2 })).patch).toEqual({ adultCount: 4 });
  expect(
    (await run([edit('children', { total: 6, parts: [2, 4, 1] }), edit('adultsDelta', 1)])).patch,
  ).toEqual({});
  expect((await run([edit('children', 5), edit('ages', [11, 7])])).patch).toEqual({
    childCount: 5,
  });
  expect(
    (
      await run([
        edit('children', 5, { tentative: true }),
        edit('ages', { min: 7, max: 11 }, { tentative: true }),
      ])
    ).suggestions,
  ).toEqual({ childCount: 5, childAges: { min: 7, max: 11 } });
});
test('windows and amounts retain precision, require a base and guard hard constraints', async (): Promise<void> => {
  const budget = { amountMinor: 2500, basis: 'perChild', strength: 'required' };
  const r = await run(
    [
      edit('budgetPercent', 20),
      edit('start', { min: 900, max: 1400 }),
      edit('duration', { min: 60, max: null }),
    ],
    { budget },
  );
  expect(r.proposal).toEqual({ budget: { ...budget, amountMinor: 3000 } });
  expect(r.patch).toMatchObject({
    preferredTime: { value: { earliest: '09:00', latest: '14:00' } },
    durationMinutes: { value: { min: 60 } },
  });
  for (const saved of [{}, { budget: { ...budget, amountMinor: 1234 } }])
    expect((await run([edit('budgetPercent', 20)], saved)).pendingQuestion).toMatchObject({
      missing: ['budget'],
    });
  expect((await run([edit('start', 2460), edit('duration', -1)])).patch).toEqual({});
  expect(
    (await run([edit('budget', 500), edit('basis', 'perChild', { quote: 'missing' })])).patch,
  ).toEqual({});
  expect((await run([edit('clear', 'budget')], { budget })).proposal).toEqual({ budget: null });
});
test('resolve local positions and reject missing positions, forged references and unavailable actions', async (): Promise<void> => {
  const interests = [{ value: 'unknown hobby' }, { value: 'painting' }];
  const r = await run(
    [
      edit('replaceInterest', { label: 'synthetic', position: 2 }),
      edit('question', { topic: 'price', references: ['2'] }),
    ],
    { interests },
  );
  expect(r.patch.interests?.map((i): string => i.value)).toEqual(['unknown hobby', 'synthetic']);
  expect(r.question).toEqual({ field: 'price', reference: '2' });
  expect((await run([edit('removeInterest', 3)], { interests })).patch).toEqual({});
  expect(
    (await run([edit('compare', { topic: 'price', references: ['forged'] })])).comparison,
  ).toBeUndefined();
  expect((await run([edit('action', 'widen')])).action).toBeUndefined();
  expect((await run([edit('find', '')])).refreshRequested).toBe(true);
});
test('no text shortcut, unknown demo turns do nothing and pending matters survive', async (): Promise<void> => {
  const pendingQuestion = { kind: 'resolve', missing: ['time'] } as const;
  const q = planRequest.parse({
    message: 'In three days',
    criteria,
    revision: 0,
    conversationVersion: 3,
    hasCurrentResults: true,
    pendingQuestion,
  });
  const provider = vi.fn(async (): Promise<Observation[]> => []);
  expect(await interpret(q, vi.fn(), provider)).toMatchObject({
    patch: {},
    pendingQuestion,
    outcome: 'unsupported',
  });
  expect(provider).toHaveBeenCalledOnce();
  expect(await interpret(q, vi.fn())).toMatchObject({
    patch: {},
    pendingQuestion,
    outcome: 'unsupported',
  });
});

test('invalid named widening never authorizes a fallback action', async (): Promise<void> => {
  const result = await run(
    [edit('action', 'widen'), edit('location', 'Bonn', { quote: 'missing' }), edit('adults', 0)],
    {},
    { actions: ['widen'] },
  );
  expect(result.action).toBeUndefined();
  expect(result.patch).toEqual({ adultCount: 0 });
  expect(result.pendingQuestion).toMatchObject({ missing: ['location'] });
});
test('a budget percentage cannot silently change the existing basis', async (): Promise<void> => {
  const result = await run([edit('budgetPercent', 20), edit('basis', 'perChild')], {
    budget: { basis: 'total', amountMinor: 25000 },
  });
  expect(result.patch).toEqual({});
  expect(result.pendingQuestion).toMatchObject({ missing: ['budget'] });
});
test('the legacy request reader rejects v3-only restrictions', (): void => {
  for (const conversationVersion of [undefined, 2])
    expect(
      planRequest.safeParse({
        revision: 2,
        conversationVersion,
        message: quote,
        hasCurrentResults: true,
        criteria: { ...criteria, excludedInterests: ['painting'] },
      }).success,
    ).toBe(false);
});

test('reaffirming an existing count dismisses a conflicting estimate without a new search', async (): Promise<void> => {
  const result = await run([edit('children', 5)], { childCount: 5 });
  expect(result.patch).toEqual({});
  expect(result.resolvedEstimates).toEqual(['childCount']);
  expect(result.refreshRequested).toBeUndefined();
});
