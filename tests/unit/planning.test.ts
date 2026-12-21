import { eventDraft } from '@happykid/shared/criteria';
import { defined } from '@happykid/shared/defined';
import type { PlaceResolution } from '@happykid/shared/geography';
import { planRequest, planResponse, sample } from '@happykid/shared/planning';
import { expect, test } from 'vitest';

import { interpret } from '../../apps/api/src/planning.js';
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
