import type { PlaceResolution } from '@happykid/shared/geography';
import {
  type PlanRequest,
  planRequest,
  type PlanResponse,
  planResponse,
} from '@happykid/shared/planning';
import { expect, test } from 'vitest';
test('keeps individual wishes and protects other saved values in a compound request', async (): Promise<void> => {
  const result = await turn('Remove painting but keep the budget', [
    ['clear', 'budget'],
    ['clear', 'interest:painting'],
  ]);
  expect(result.patch).toEqual({ interests: [] });
  const kept = await turn('No adults and pottery', [['interest', 'pottery', 'pottery']]);
  expect(kept.patch.interests?.map((item): string => item.value)).toEqual(['painting', 'pottery']);
  const denied = await turn('Do not widen to Bonn', [['location', 'Bonn', 'Bonn']]);
  expect(denied.patch).toEqual({});
  expect(denied.pendingQuestion).toBeUndefined();
  expect(denied.searchRequested).toBe(false);
});

import { interpret } from '../../apps/api/src/planning.js';
import type { Observation, Observations } from '../../apps/api/src/planning/recordings.js';
import { inferSuggestions } from '../../apps/api/src/planning/suggestions.js';

function turn(
  message: string,
  edits: [Observation['field'], string, string?][],
  pendingQuestion?: PlanRequest['pendingQuestion'],
): Promise<PlanResponse> {
  const q = planRequest.parse({
    revision: 2,
    conversationVersion: 2,
    hasCurrentResults: true,
    actions: ['widen'],
    message,
    pendingQuestion,
    criteria: {
      occasion: 'birthday',
      date: '2027-05-01',
      location: { kind: 'district', placeId: 'district' },
      childCount: 3,
      adultCount: 0,
      interests: [{ value: 'painting' }],
      budget: { amountMinor: 25000, basis: 'total', strength: 'required' },
    },
  });
  return interpret(
    q,
    async (): Promise<PlaceResolution> => ({
      status: 'resolved',
      places: [{ kind: 'city', placeId: 'city', label: 'Bonn' }],
    }),
    async (): Promise<Observations> =>
      edits.map(([field, value, quote]): Observation => ({
        field,
        value,
        quote: quote ?? message,
        strength: 'preferred',
      })),
  ).then((r): PlanResponse => planResponse.parse(r));
}
test('checks both the requested removal and its target', async (): Promise<void> => {
  expect((await turn('Remove painting', [['clear', 'budget']])).patch).toEqual({});
  expect((await turn('Remove painting', [['clear', 'interest:painting']])).patch).toEqual({
    interests: [],
  });
  expect((await turn('Remove the budget', [['clear', 'budget']])).patch).toEqual({ budget: null });
  expect(
    (await turn('Do not remove the budget', [['clear', 'budget', 'remove the budget']])).patch,
  ).toEqual({});
});
test('checks questions and consent against the full message', async (): Promise<void> => {
  for (const message of ['Do not widen the search', 'What happens if we widen the search?']) {
    const r = await turn(message, [['action', 'widen', 'widen']]);
    expect(r.action).toBeUndefined();
    expect(r.searchRequested).toBe(false);
  }
  expect((await turn('Please widen the search', [['action', 'widen']])).action).toBe('widen');
  const q = await turn('Is the second activity available on Saturday?', [
    ['date', 'Saturday', 'Saturday'],
  ]);
  expect(q.question).toEqual({ field: 'time', reference: 'second' });
  expect(q.searchRequested).toBe(false);
  expect(q.proposal).toBeUndefined();
  expect((await turn('Could we switch to Saturday?', [])).proposal?.date).toBeTruthy();
});
test('keeps preferences advisory and exclusions distinct', async (): Promise<void> => {
  const food = await turn('We must bring our own food and cake', [
    ['food', 'bringOwnFood'],
    ['food', 'outsideCake'],
    ['food', 'catering'],
  ]);
  expect(food.patch.food).toEqual({ bringOwnFood: 'preferred', outsideCake: 'preferred' });
  expect(food.searchRequested).toBe(true);
  for (const message of ['No climbing', 'kein Klettern']) {
    const interest = message.split(' ')[1] ?? '';
    const r = await turn(message, [['interest', interest, interest]]);
    expect(r.patch).toEqual({});
    expect(r.reply).toMatch(/exclusion|cannot verify/i);
  }
});
test('preserves pending issues and keeps proposals atomic', async (): Promise<void> => {
  const pending = { kind: 'resolve', missing: ['time'], amount: 800, cap: true } as const;
  const r = await turn('Remove painting', [['clear', 'interest:painting']], {
    ...pending,
    missing: ['time', 'budget'],
  });
  expect(r.pendingQuestion).toMatchObject({ amount: 800, missing: ['time', 'budget'] });
  expect(r.searchRequested).toBe(false);
  const proposal = await turn('Maybe Bonn and four children', [
    ['location', 'Bonn'],
    ['children', '4'],
  ]);
  expect(proposal.patch).toEqual({});
  expect(proposal.searchRequested).toBe(false);
  expect(proposal.proposal).toMatchObject({ childCount: 4, location: { placeId: 'city' } });
  expect((await turn('Vielleicht Bonn', [['location', 'Bonn']])).proposal?.location).toBeDefined();
});
test('does not double count hosts or overlap', (): void => {
  expect(
    inferSuggestions('Birthday for twins with 4 friends and a sister', '2027-04-01').childCount,
  ).toBe(7);
  expect(
    inferSuggestions('Birthday for twins with 4 friends including a sister', '2027-04-01')
      .childCount,
  ).toBeUndefined();
});
