import { eventDraft } from '@happykid/shared/criteria';
import { defined } from '@happykid/shared/defined';
import type { PlaceResolution } from '@happykid/shared/geography';
import { planRequest, planResponse, sample } from '@happykid/shared/planning';
import { expect, test } from 'vitest';

import { interpret } from '../../apps/api/src/planning.js';
import { inferSuggestions } from '../../apps/api/src/planning/suggestions.js';
import { badges, cents, clearBadge } from '../../apps/web/src/app/planner.js';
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

test('estimates respect explicit totals, stated ages and uncertain attendance', (): void => {
  const infer = (statement: string): ReturnType<typeof inferSuggestions> =>
    inferSuggestions(statement, '2026-12-22');
  expect(
    infer(
      'Our daughter turns eleven in two weeks on Friday with three classmates and her sister aged seven',
    ),
  ).toEqual({
    date: '2027-01-08',
    childCount: 5,
    childAges: { min: 7, max: 11 },
  });
  expect(
    infer('She turns 11 with 3 classmates and a sister aged 7, 5 children total ages 7-12'),
  ).toEqual({});
  expect(infer('About eight kids and roughly two adults')).toEqual({
    childCount: 8,
    adultCount: 2,
  });
  expect(infer('In two weeks')).toEqual({ date: '2027-01-05' });
  expect(infer('Turns 11 in two weeks, party on 9 January 2027')).toEqual({});
  expect(infer('Maybe five or six children')).toEqual({});
  expect(infer('She turns 11 with 3 friends and a sibling')).toEqual({ childCount: 5 });
});

test('an incomplete list of ages never erases an explicit total', async (): Promise<void> => {
  const quote = '5 children including two aged 11 and 7';
  const request = planRequest.parse({
    message: quote,
    revision: 1,
    criteria: {},
    hasCurrentResults: false,
    conversationVersion: 2,
  });
  const result = await interpret(
    request,
    async (): Promise<never> => {
      throw Error('Unexpected lookup');
    },
    async (): Promise<import('../../apps/api/src/planning/recordings.js').Observations> => [
      { field: 'children', value: '5', quote, strength: 'preferred' },
      { field: 'ages', value: '11,7', quote, strength: 'preferred' },
    ],
  );
  expect(result.patch).toEqual({ childCount: 5 });
  expect(result.reply).not.toContain('How many children');
  expect(result.reply).toContain('ages');
});
