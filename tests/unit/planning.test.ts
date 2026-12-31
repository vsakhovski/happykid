import { eventDraft } from '@happykid/shared/criteria';
import { defined } from '@happykid/shared/defined';
import type { PlaceResolution } from '@happykid/shared/geography';
import { planRequest, planResponse, positionOf, sample } from '@happykid/shared/planning';
import { expect, test } from 'vitest';

import { interpret } from '../../apps/api/src/planning.js';
import type { Observations } from '../../apps/api/src/planning/recordings.js';
import { badges, cents, clearBadge } from '../../apps/web/src/app/planner.js';

test('only complete positional references select an activity', (): void => {
  for (const ref of ['option two', '2nd', 'zweite', '2. Angebot', 'die zweite Aktivität'])
    expect(positionOf(ref)).toBe(2);
  for (const title of ['Second Chance', 'The First Workshop', 'First and second', 'zwei oder drei'])
    expect(positionOf(title)).toBeUndefined();
});

test('a first outing keeps the destination ZIP and explicit zero adults', async (): Promise<void> => {
  const request = planRequest.parse({
    revision: 1,
    conversationVersion: 2,
    message: 'A group outing in 01067 on 17 June 2027 for four children and no adults.',
    criteria: {},
    hasCurrentResults: false,
  });
  const location = { kind: 'postalCode', placeId: 'test:postal' } as const;
  const result = await interpret(
    request,
    async (query): Promise<PlaceResolution> => {
      expect(query).toBe('01067');
      return { status: 'resolved', places: [{ ...location, label: query }] };
    },
    async (): Promise<Observations> => [
      { field: 'groupActivity', value: '', quote: 'group outing', strength: 'preferred' },
      { field: 'location', value: '01067', quote: '01067', strength: 'preferred' },
      { field: 'date', value: '2027-06-17', quote: '17 June 2027', strength: 'preferred' },
      { field: 'children', value: 4, quote: 'four children', strength: 'preferred' },
      { field: 'adults', value: 0, quote: 'no adults', strength: 'preferred' },
    ],
  );
  expect(result.patch).toEqual({
    occasion: 'groupActivity',
    location,
    date: '2027-06-17',
    childCount: 4,
    adultCount: 0,
  });
  expect(result.pendingQuestion).toBeUndefined();
  expect(result.searchRequested).toBe(true);
});
test('recorded requests resume once, preserve unrelated values and explicit zero', async (): Promise<void> => {
  const lookup = async (): Promise<PlaceResolution> => ({
    status: 'resolved',
    places: [{ kind: 'city', placeId: 'fixture:bonn:city', label: 'Bonn' }],
  });
  const q = planRequest.parse({
    revision: 2,
    message: sample,
    criteria: { adultCount: 0 },
    hasCurrentResults: false,
  });
  const run = async (): Promise<import('@happykid/shared/planning').PlanResponse> =>
    planResponse.parse(await interpret(q, lookup));
  const first = await run();
  expect(first.pendingQuestion).toMatchObject({ missing: ['location', 'date'] });
  expect(first.searchRequested).toBe(false);
  q.criteria = eventDraft.parse({ ...q.criteria, ...first.patch });
  expect(q.criteria.childCount).toBe(6);
  q.pendingQuestion = first.pendingQuestion;
  q.message = 'Bonn, 18 April 2027';
  expect((await run()).searchRequested).toBe(true);
  const cake = defined(badges(q.criteria, '').find((x): boolean => x.key === 'outsideCake'));
  expect(clearBadge(q.criteria, cake)).toMatchObject({
    adultCount: 0,
    food: { bringOwnFood: 'preferred' },
  });
  q.message = 'unexpected';
  expect((await run()).patch).toEqual({});
  expect(cents('9,09')).toBe(909);
  expect((): unknown => cents('0.009')).toThrow();
});

test('a named widening and another edit form one patch, even when the model also emits an action', async (): Promise<void> => {
  const q = planRequest.parse({
    revision: 2,
    conversationVersion: 2,
    message: 'Expand to the whole of Bonn and add painting',
    criteria: {
      occasion: 'birthday',
      date: '2027-04-18',
      location: { kind: 'district', placeId: 'beuel' },
    },
    hasCurrentResults: true,
    actions: ['widen'],
  });
  const reply = await interpret(
    q,
    async (query): Promise<PlaceResolution> => {
      expect(query).toBe('Bonn');
      return { status: 'resolved', places: [{ kind: 'city', placeId: 'bonn', label: 'Bonn' }] };
    },
    async (): Promise<import('../../apps/api/src/planning/recordings.js').Observations> => [
      { field: 'action', value: 'widen', strength: 'preferred', quote: q.message },
      { field: 'location', value: 'Bonn', strength: 'preferred', quote: q.message },
      { field: 'interest', value: 'painting', strength: 'preferred', quote: q.message },
    ],
  );
  expect(reply.patch).toMatchObject({
    location: { placeId: 'bonn' },
    interests: [{ value: 'painting' }],
  });
  expect(reply.searchRequested).toBe(true);
  expect(reply.pendingQuestion).toBeUndefined();
  expect(reply.action).toBeUndefined();
  expect(reply.reply).not.toContain('separately');
});
test('projects every confirmed search preference into a distinct removable badge', (): void => {
  const draft = eventDraft.parse({
    occasion: 'birthday',
    date: '2027-04-25',
    location: { kind: 'district', placeId: 'beuel' },
    locationPreference: 'preferred',
    childCount: 5,
    childAges: { min: 7, max: 11 },
    birthdayChildAge: 11,
    adultCount: 2,
    adultPlan: { value: 'together' },
    interests: [{ value: 'animals' }, { value: 'painting' }],
    activityDescription: { value: 'a quiet craft' },
    food: { outsideCake: 'preferred', outsideDrinks: 'important' },
    budget: { basis: 'total', amountMinor: 25000, strength: 'preferred' },
    preferredTime: { value: { earliest: '14:00', latest: '15:00' } },
    durationMinutes: { value: { min: 90, max: 120 } },
  });
  const all = badges(draft, 'Beuel');
  expect(all.map((b): string => b.key).sort()).toEqual(
    [
      'occasion',
      'date',
      'location',
      'childCount',
      'childAges',
      'birthdayChildAge',
      'adultCount',
      'adultPlan',
      'interest:animals',
      'interest:painting',
      'activityDescription',
      'outsideCake',
      'outsideDrinks',
      'budget',
      'preferredTime',
      'durationMinutes',
    ].sort(),
  );
  for (const badge of all)
    expect(
      badges(clearBadge(draft, badge), 'Beuel').some((b): boolean => b.key === badge.key),
    ).toBe(false);
});
