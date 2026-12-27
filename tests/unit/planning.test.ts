import { eventDraft } from '@happykid/shared/criteria';
import { defined } from '@happykid/shared/defined';
import type { PlaceResolution } from '@happykid/shared/geography';
import { planRequest, planResponse, positionOf, sample } from '@happykid/shared/planning';
import { expect, test } from 'vitest';

import { interpret } from '../../apps/api/src/planning.js';
import type { Observations } from '../../apps/api/src/planning/recordings.js';
import { inferSuggestions } from '../../apps/api/src/planning/suggestions.js';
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
      { field: 'children', value: '4', quote: 'four children', strength: 'preferred' },
      { field: 'adults', value: '0', quote: 'no adults', strength: 'preferred' },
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

async function refineDistrictPlan(
  message: string,
  field: 'start' | 'clear',
  value: string,
  quote = message,
): ReturnType<typeof interpret> {
  const request = planRequest.parse({
    revision: 2,
    conversationVersion: 2,
    message,
    criteria: {
      occasion: 'birthday',
      date: '2027-06-17',
      location: { kind: 'district', placeId: 'test:district' },
      locationPreference: 'required',
      preferredTime: { value: { earliest: '12:00', latest: '12:00' } },
    },
    hasCurrentResults: true,
  });
  const result = await interpret(
    request,
    async (): Promise<never> => {
      throw Error('Unexpected location lookup');
    },
    async (): Promise<Observations> => [{ field, value, quote, strength: 'preferred' }],
  );
  return planResponse.parse(result);
}

test.each([
  ['What if we start at 4 pm?', true],
  ['And what if we start at 4 pm?', true],
  ['Sounds good! How about starting at 4 pm?', true],
  ['And could we start at 4 pm?', false],
] as const)(
  'checks the full turn before changing a saved time for %s',
  async (message, tentative): Promise<void> => {
    const result = await refineDistrictPlan(message, 'start', '1600', '4 pm');
    const change = {
      preferredTime: { value: { earliest: '16:00', latest: '16:00' }, strength: 'preferred' },
    };
    expect(result.patch).toEqual(tentative ? {} : change);
    expect(result.proposal).toEqual(tentative ? change : undefined);
    expect(result.searchRequested).toBe(!tentative);
  },
);

test('clearing a location restriction keeps the district and refreshes the search', async (): Promise<void> => {
  const result = await refineDistrictPlan(
    'Remove the location restriction but keep the same district',
    'clear',
    'locationPreference',
  );
  expect(result.patch).toEqual({ locationPreference: null });
  expect(result.pendingQuestion).toBeUndefined();
  expect(result.searchRequested).toBe(true);
});

test('clearing the destination also removes its restriction and pauses search', async (): Promise<void> => {
  const result = await refineDistrictPlan('Remove the event location', 'clear', 'location');
  expect(result.patch).toEqual({ location: null, locationPreference: null });
  expect(result.pendingQuestion).toMatchObject({ kind: 'essentials', missing: ['location'] });
  expect(result.searchRequested).toBe(false);
});

test('manual plans distinguish a correction, a hypothetical move and a venue question', async (): Promise<void> => {
  const criteria = eventDraft.parse({
    occasion: 'birthday',
    date: '2027-06-17',
    location: { kind: 'city', placeId: 'test:city' },
    adultCount: 0,
    childCount: 4,
    budget: { amountMinor: 17500, basis: 'total', strength: 'required' },
  });
  const location = { kind: 'district', placeId: 'test:district' } as const;
  const turn = async (
    message: string,
    field: 'location' | 'question',
    value: string,
  ): ReturnType<typeof interpret> => {
    const request = planRequest.parse({
      message,
      criteria,
      revision: 2,
      conversationVersion: 2,
      hasCurrentResults: true,
    });
    const response = await interpret(
      request,
      async (query): Promise<PlaceResolution> => {
        expect(query).toBe('Köln-Ehrenfeld');
        return { status: 'resolved', places: [{ ...location, label: query }] };
      },
      async (): Promise<Observations> => [{ field, value, quote: message, strength: 'preferred' }],
    );
    return planResponse.parse(response);
  };
  const move = await turn(
    'Could we move the party to Köln-Ehrenfeld?',
    'location',
    'Köln-Ehrenfeld',
  );
  expect(move.patch).toEqual({ location });
  expect(move.searchRequested).toBe(true);
  const tentative = await turn(
    'What if we celebrate in Köln-Ehrenfeld?',
    'location',
    'Köln-Ehrenfeld',
  );
  expect(tentative.patch).toEqual({});
  expect(tentative.proposal).toEqual({ location });
  expect(tentative.searchRequested).toBe(false);
  const question = await turn(
    'Can we bring a cake to the second activity?',
    'question',
    'cake@second',
  );
  expect(question.question).toEqual({ field: 'cake', reference: 'second' });
  expect(question.patch).toEqual({});
  expect(question.proposal).toBeUndefined();
  expect(question.searchRequested).toBe(false);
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

const city = { kind: 'city', placeId: 'bonn' } as const;
test.each([
  ['Maybe widen', {}, { location: city }],
  ['Perhaps search the Bonn area', {}, { location: city }],
  ['Maybe Bonn, 24 April', {}, { location: city, date: '2027-04-24' }],
  ['Bonn, 5 children', { location: city, childCount: 5 }, undefined],
  ['Beuel, 2 adults', { adultCount: 2 }, undefined],
  ['Bonn, 5 balloons', {}, undefined],
  ['Maybe Bonn, 31 April', {}, undefined],
  ['Bonn, 24 April', { location: city, date: '2027-04-24' }, undefined],
] as const)(
  'keeps date, attendance and tentative location changes separate for %s',
  async (message, patch, proposal): Promise<void> => {
    const q = planRequest.parse({
      revision: 2,
      conversationVersion: 2,
      message,
      actions: ['widen'],
      hasCurrentResults: true,
      criteria: {
        occasion: 'birthday',
        date: '2027-04-18',
        location: { kind: 'district', placeId: 'beuel' },
      },
    });

    const result = planResponse.parse(
      await interpret(q, async (query): Promise<PlaceResolution> => ({
        status: 'resolved',
        places: [
          query.toLowerCase() === 'beuel'
            ? { kind: 'district', placeId: 'beuel', label: 'Beuel' }
            : { ...city, label: 'Bonn' },
        ],
      })),
    );
    expect(result.pendingQuestion).toBeUndefined();
    expect(result.action).toBeUndefined();
    expect(result.suggestions).toBeUndefined();
    expect(result.patch).toEqual(patch);
    expect(result.searchRequested).toBe(Object.keys(patch).length > 0);
    expect(result.proposal).toEqual(proposal);
  },
);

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
      { field: 'location', value: 'the whole of Bonn', strength: 'preferred', quote: q.message },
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

test.each([
  ['Please change the event date to 24 April 2027', '2027-04-24', false],
  ['Move it to May 2nd, 2027', '2027-05-02', false],
  ['Reschedule the party for 25.04.2027', '2027-04-25', false],
  ['Change the date to Saturday, 24 April 2027', '2027-04-24', false],
  ['Move it to Sunday 24 April 2027', '2027-04-24', true],
  ['Change the date to 04/05', undefined, false],
  ['Maybe change the date to 2027-05-01', '2027-05-01', true],
  ['Move it to 24 April', '2027-04-24', false],
  ['Change the date to next Friday', '2027-04-02', true],
  ['Move it a week later', '2027-04-25', false],
  ['In 2 weeks', '2027-04-15', false],
  ['Next week on suturday', '2027-04-10', false],
  ['Search on the next day', '2027-04-19', false],
  ['19 March', '2028-03-19', true],
  ['Change the event date to 31 April 2027', undefined, false],
  ['Move the date to next weekend', undefined, false],
  ['Change the date to 18 April 2027', undefined, false],
] as const)('handles a date refinement: %s', async (message, date, confirm): Promise<void> => {
  const q = planRequest.parse({
    revision: 2,
    conversationVersion: 2,
    message,
    criteria: {
      occasion: 'birthday',
      date: '2027-04-18',
      location: { kind: 'district', placeId: 'beuel' },
      adultCount: 0,
    },
    hasCurrentResults: true,
  });
  const result = await interpret(q, async (): Promise<never> => {
    throw Error('Unexpected location lookup');
  });
  expect(result.patch).toEqual(!confirm && date ? { date } : {});
  expect(result.proposal).toEqual(confirm ? { date } : undefined);
  expect(result.searchRequested).toBe(!!date && !confirm);
  if (date) expect(result.pendingQuestion).toBeUndefined();
  else if (!message.includes('18 April'))
    expect(result.pendingQuestion).toMatchObject({ missing: ['date'] });
});

test('an inferred replacement date stays unconfirmed during a budget clarification', async (): Promise<void> => {
  const pendingQuestion = { kind: 'resolve', missing: ['budget'], amount: 25000, cap: true };
  const q = planRequest.parse({
    revision: 2,
    conversationVersion: 2,
    message: 'Maybe move it to April 24',
    criteria: {
      occasion: 'birthday',
      date: '2027-04-18',
      location: { kind: 'city', placeId: 'bonn' },
    },
    hasCurrentResults: false,
    pendingQuestion,
  });
  const result = await interpret(q, async (): Promise<never> => {
    throw Error('Unexpected location lookup');
  });
  expect(result).toMatchObject({
    patch: {},
    pendingQuestion,
    suggestions: { date: '2027-04-24' },
    searchRequested: false,
  });
  expect(result.patch).not.toHaveProperty('date');
});

test.each([
  ['next week on Saturday', '2027-01-02'],
  ['search on the next day', '2026-12-28'],
  ['January 3', '2027-01-03'],
] as const)(
  'uses the injected local date without a selected date for %s',
  async (message, date): Promise<void> => {
    const q = planRequest.parse({
      revision: 1,
      conversationVersion: 2,
      message,
      criteria: { occasion: 'birthday', location: { kind: 'city', placeId: 'bonn' } },
      hasCurrentResults: false,
    });
    const result = await interpret(
      q,
      async (): Promise<never> => {
        throw Error('Unexpected lookup');
      },
      undefined,
      '2026-12-27',
    );
    expect(result.patch).toEqual({ date });
    expect(result.searchRequested).toBe(true);
  },
);

test('keeps grounded animal interests and other verbatim activity wishes', async (): Promise<void> => {
  const q = planRequest.parse({
    revision: 2,
    conversationVersion: 2,
    message: 'They like animals and origami',
    criteria: {},
    hasCurrentResults: false,
  });
  const result = await interpret(
    q,
    async (): Promise<never> => {
      throw Error('Unexpected lookup');
    },
    async (): Promise<import('../../apps/api/src/planning/recordings.js').Observations> => [
      { field: 'description', value: 'Animals', quote: 'animals', strength: 'preferred' },
      { field: 'interest', value: 'origami', quote: 'origami', strength: 'important' },
    ],
  );
  expect(result.patch).toMatchObject({
    interests: [{ value: 'animals' }, { value: 'origami', strength: 'important' }],
  });
  const labels = badges(eventDraft.parse(result.patch), '').map((b): string => b.label);
  expect(labels).toEqual(['animals', 'origami']);
});

test('adds, deduplicates and removes individual interests without overwriting fields', async (): Promise<void> => {
  const q = planRequest.parse({
    revision: 2,
    conversationVersion: 2,
    message: 'They like origami, date and paper marbling',
    criteria: { date: '2027-04-25', activityDescription: { value: 'quiet indoor fun' } },
    hasCurrentResults: false,
  });
  const lookup = async (): Promise<never> => {
    throw Error('Unexpected lookup');
  };
  const first = await interpret(q, lookup);
  q.criteria = eventDraft.parse({ ...q.criteria, ...first.patch });
  expect(q.criteria.interests.map((i): string => i.value)).toEqual([
    'origami',
    'date',
    'paper marbling',
  ]);
  const badge = defined(badges(q.criteria, '').find((b): boolean => b.label === 'date'));
  expect(clearBadge(q.criteria, badge)).toMatchObject({
    date: '2027-04-25',
    interests: [{ value: 'origami' }, { value: 'paper marbling' }],
  });
  q.message = 'She likes Origami';
  expect((await interpret(q, lookup)).patch).toEqual({});
  q.message = 'Remove paper marbling';
  expect((await interpret(q, lookup)).patch).toEqual({
    interests: q.criteria.interests.slice(0, 2),
  });
});

test.each([
  ['Dungeons and Dragons', ['Dungeons and Dragons']],
  ['arts and crafts, painting and origami', ['arts and crafts', 'painting', 'origami']],
  ['"Tom and Jerry" and puzzles', ['Tom and Jerry', 'puzzles']],
  ['origami and Japanese calligraphy', ['origami', 'Japanese calligraphy']],
] as const)('offline interests preserve names in %s', async (list, expected): Promise<void> => {
  const result = await offlineLikes(list);
  expect(result.patch.interests?.map((i): string => i.value)).toEqual(expected);
  expect(result.searchRequested).toBe(true);
});

async function offlineLikes(
  list: string,
): Promise<import('@happykid/shared/planning').PlanResponse> {
  return interpret(
    planRequest.parse({
      message: 'She likes ' + list,
      conversationVersion: 2,
      revision: 1,
      hasCurrentResults: true,
      criteria: { occasion: 'birthday', date: '2027-04-25', location: city },
    }),
    async (): Promise<never> => {
      throw Error('Unexpected location lookup');
    },
  );
}

test('offline interest lists separate attendance, cake and budget from hobbies', async (): Promise<void> => {
  const interests = [{ value: 'origami', strength: 'preferred' }];
  expect((await offlineLikes('origami, 5 children and 2 adults')).patch).toEqual({
    interests,
    childCount: 5,
    adultCount: 2,
  });
  expect((await offlineLikes('origami and we need room for 6 children')).patch).toEqual({
    interests,
    childCount: 6,
  });
  expect((await offlineLikes('origami and wants to bring cake')).patch).toEqual({
    interests,
    food: { outsideCake: 'preferred' },
  });
  const result = await offlineLikes('origami and the budget is €200');
  expect(result.patch).toEqual({ interests });
  expect(result.pendingQuestion).toMatchObject({ amount: 20000 });
});

test.each([
  'origami and climbing. Can we bring cake?',
  'origami and we prefer Bonn',
  'origami, 5 children and 8 children',
])('offline chat asks for clarification on %s', async (list): Promise<void> => {
  const result = await offlineLikes(list);
  expect(result.patch).toEqual({});
  expect(result.searchRequested).toBe(false);
  expect(result.reply).toContain('separately');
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
