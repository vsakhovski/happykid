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
import { attendanceTotal, inferSuggestions } from '../../apps/api/src/planning/suggestions.js';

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
  const ambiguous = await turn('Is cake allowed at the second activity or the first?', [
    ['question', 'cake@second'],
  ]);
  expect(ambiguous.question).toEqual({ field: 'cake', reference: '' });
  expect(ambiguous.searchRequested).toBe(false);
  for (const reference of ['option two', 'zweite', 'dritte', 'second']) {
    const r = await turn('Is cake allowed at ' + reference + '?', [
      ['food', 'outsideCake', 'cake'],
    ]);
    expect(r.question).toEqual({ field: 'cake', reference });
    expect(r.searchRequested).toBe(false);
  }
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
test('only an explicit decision releases the matching pause', async (): Promise<void> => {
  const pending: PlanRequest['pendingQuestion'] = {
    kind: 'resolve',
    missing: ['activities', 'budget'],
    amount: 800,
    cap: true,
  };
  for (const [message, field, value] of [
    ['She likes origami', 'interest', 'origami'],
    ['A quiet activity', 'description', 'quiet activity'],
    ['Cancel this change', 'action', 'cancel'],
  ] as const) {
    expect(await turn(message, [[field, value]], pending)).toMatchObject({
      pendingQuestion: pending,
      searchRequested: false,
    });
  }
  const remaining = await turn('For everyone', [['basis', 'total']], pending);
  expect(remaining.pendingQuestion).toEqual({ kind: 'resolve', missing: ['activities'] });
  expect(remaining.searchRequested).toBe(false);
  const released = await turn(
    'Cancel this change',
    [['action', 'cancel']],
    remaining.pendingQuestion,
  );
  expect(released.pendingQuestion).toBeUndefined();
  expect(released.patch).toEqual({});
});
test('rejects negated and hypothetical actions even with truncated quotes', async (): Promise<void> => {
  const pending: PlanRequest['pendingQuestion'] = {
    kind: 'resolve',
    missing: ['budget'],
    amount: 800,
    cap: true,
  };
  for (const message of [
    'Do not cancel the change',
    'What if we cancel?',
    'Bitte nicht abbrechen',
  ]) {
    const verb = message.includes('abbrechen') ? 'abbrechen' : 'cancel';
    const result = await turn(message, [['action', 'cancel', verb]], pending);
    expect(result.pendingQuestion).toEqual(pending);
    expect(result.reply).not.toContain('location');
  }
  for (const message of [
    'Please do not search',
    'What happens if we search?',
    'Bitte nicht suchen',
  ]) {
    expect((await turn(message, [['find', '']])).searchRequested).toBe(false);
  }
  expect((await turn('Please search now', [['find', '']])).searchRequested).toBe(true);
});
test('separates questions from unrelated edits and budget requests', async (): Promise<void> => {
  const r = await turn(
    'Can we bring cake to the second activity, and please change the group to eight children?',
    [
      ['food', 'outsideCake', 'cake'],
      ['children', '8', 'eight children'],
      ['question', 'cake@second', 'cake to the second activity'],
    ],
  );
  expect(r.question).toEqual({ field: 'cake', reference: 'second' });
  expect(r.patch).toEqual({ childCount: 8 });
  expect(r.searchRequested).toBe(true);
  const reversed = await turn('Set the group to nine children. Can we bring cake?', [
    ['children', '9', 'nine children'],
    ['food', 'outsideCake', 'cake'],
  ]);
  expect(reversed.question?.field).toBe('cake');
  expect(reversed.patch).toEqual({ childCount: 9 });
  const budget = await turn('Would it be possible to stay under 240 euros in total?', [
    ['budget', '240@total'],
  ]);
  expect(budget.question).toBeUndefined();
  expect(budget.patch.budget).toMatchObject({ amountMinor: 24000 });
});
test('checks uncertainty and residence outside the location quote', async (): Promise<void> => {
  expect(
    await turn('Eight children; maybe Bonn', [
      ['children', '8', 'Eight children'],
      ['location', 'Bonn', 'Bonn'],
    ]),
  ).toMatchObject({
    patch: { childCount: 8 },
    proposal: { location: { placeId: 'city' } },
    searchRequested: true,
  });
  for (const message of [
    'Bitte vielleicht Bonn',
    'Wäre vielleicht Bonn möglich?',
    'Could we perhaps try Bonn?',
  ]) {
    expect(await turn(message, [['location', 'Bonn', 'Bonn']])).toMatchObject({
      proposal: { location: { placeId: 'city' } },
      patch: {},
      searchRequested: false,
    });
  }
  for (const message of [
    'We live in Bonn but celebrate in Köln',
    'Wir wohnen in Bonn, feiern aber in Köln',
  ]) {
    expect(await turn(message, [['location', 'Bonn', 'Bonn']])).toMatchObject({
      patch: {},
      searchRequested: false,
    });
  }
});
test('does not double count hosts or overlap', (): void => {
  expect(
    inferSuggestions(
      'Group outing with three classmates and a sister, she turns nine',
      '2027-04-01',
    ).childCount,
  ).toBe(4);
  expect(
    inferSuggestions('She turns nine with three classmates and a sister', '2027-04-01', true)
      .childCount,
  ).toBe(4);
  for (const sentence of [
    'Our twins invite four friends',
    'Unsere Zwillinge laden vier Freunde ein',
    'Wir feiern mit unseren Zwillingen und vier Freunden',
    'Our birthday child plus three friends and two sisters',
    'Unser Geburtstagskind plus drei Freunde und zwei Schwestern',
    'Our twins invite vier Freunde',
    'Joint birthday for our son and daughter with four classmates',
    'Our child with three friends plus two classmates',
  ])
    expect(attendanceTotal(sentence, true), sentence).toBe(6);
  expect(attendanceTotal('Eight children total including our twins and four friends', true)).toBe(
    8,
  );
  expect(attendanceTotal('Three friends and two sisters', false)).toBe(5);
  expect(attendanceTotal('Our twins invite four friends each', true)).toBeNull();
  expect(attendanceTotal('Three friends and siblings', true)).toBeNull();
  expect(attendanceTotal('Twelve children invited, seven confirmed', true)).toBeNull();
  expect(
    inferSuggestions('Birthday for twins with 4 friends and a sister', '2027-04-01').childCount,
  ).toBe(7);
  expect(
    inferSuggestions('Birthday for twins with 4 friends including a sister', '2027-04-01')
      .childCount,
  ).toBeUndefined();
});

test('resolves ordered custom interests locally without leaking them or guessing missing positions', async (): Promise<void> => {
  const request = planRequest.parse({
    revision: 4,
    conversationVersion: 2,
    hasCurrentResults: true,
    message: 'Replace the first interest with pottery',
    criteria: {
      occasion: 'birthday',
      date: '2027-04-18',
      location: { kind: 'city', placeId: 'test:city' },
      adultCount: 0,
      interests: [
        { value: 'Japanese calligraphy' },
        { value: 'marine biology', strength: 'important' },
      ],
    },
  });
  const forbid = async (): Promise<never> => {
    throw Error('unexpected external call');
  };
  for (const message of [
    request.message,
    'Ersetze das erste Interesse durch pottery',
    'Replace interest 1 with pottery',
    'Replace Japanese calligraphy with pottery',
  ]) {
    const result = await interpret({ ...request, message }, forbid, forbid);
    expect(result.patch).toEqual({
      interests: [
        { value: 'pottery', strength: 'preferred' },
        { value: 'marine biology', strength: 'important' },
      ],
    });
    expect(result.searchRequested).toBe(true);
  }
  request.criteria.interests.shift();
  for (const message of [
    'Remove the second interest',
    'Ersetze das dritte Interesse durch Malen',
    'Replace the first interest with pottery and six children',
    'Replace the first interest with marine biology',
  ]) {
    expect(await interpret({ ...request, message }, forbid, forbid)).toMatchObject({
      patch: {},
      searchRequested: false,
    });
  }
  expect(
    (await interpret({ ...request, message: 'Remove the first interest' }, forbid, forbid)).patch,
  ).toEqual({ interests: [] });
});
