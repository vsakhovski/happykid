import { type EventDraft, eventDraft } from '@happykid/shared/criteria';
import { defined } from '@happykid/shared/defined';
import { type PlanRequest, planResponse, sample } from '@happykid/shared/planning';
import { expect, test } from 'vitest';

import { buildApp } from '../../apps/api/src/app.js';
import { readFixtures } from '../../apps/api/src/catalog/fixtures.js';
import { restoreCatalog } from '../../apps/api/src/catalog/persist.js';
import { createGeography } from '../../apps/api/src/geography/index.js';
import { interpret } from '../../apps/api/src/planning.js';
import { createSearch } from '../../apps/api/src/search/index.js';
import { withCatalog } from '../integration/catalog-db.js';

type Step = [string, object, boolean?, object?];
const beuel = { location: { placeId: 'fixture:bonn:beuel' } },
  cake = { food: { outsideCake: 'preferred' } };
const cases: Step[][] = [
  [
    [
      sample,
      { childCount: 6, childAges: { min: 7, max: 10 }, ...cake },
      false,
      { pendingQuestion: { missing: ['location', 'date'] } },
    ],
    ['Bonn, 18 April 2027', { date: '2027-04-18' }, true],
  ],
  [
    ['five children in total', { childCount: 5 }, true],
    ['actually eight children', { childCount: 8 }, true],
  ],
  [
    ['group activity', { occasion: 'groupActivity' }, true],
    ['5 children', { childCount: 5, occasion: 'groupActivity' }, true],
  ],
  [
    ['six or seven', { childCount: null }],
    ['6 children', { childCount: 6 }, true],
  ],
  [
    ['3 children', { childCount: 3 }, true],
    ['ages 7,8,9', { childAges: [7, 8, 9] }, true],
    ['4 children', { childCount: 3 }, false, { outcome: 'unsupported' }],
    ['ages 7-9', { childAges: { min: 7, max: 9 } }, true],
    ['4 children', { childCount: 4 }, true],
  ],
  [
    [
      'we live in beuel but celebrate in bonn center',
      { location: { placeId: 'fixture:bonn:mitte' } },
      true,
    ],
    ['Godesberg', { location: { placeId: 'fixture:bonn:bad' } }, true],
  ],
  [
    ['only demo quarter', {}, false, { outcome: 'clarification' }],
    ['Beuel', { ...beuel, locationPreference: 'required' }, true],
  ],
  [
    ['01234', {}, false, { outcome: 'clarification' }],
    ['53225', { location: { kind: 'postalCode' } }, true],
  ],
  [
    ['only within 5 km of Beuel', {}, false, { outcome: 'clarification' }],
    ['Beuel', beuel, true],
  ],
  [
    ['in Beuel', { ...beuel, locationPreference: null }, true],
    ['preferably Beuel', { locationPreference: 'preferred' }, true],
    ['only Beuel', { locationPreference: 'required' }, true],
  ],
  [
    ['tomorrow', { date: '2027-04-02' }, true],
    ['this Sunday', { date: '2027-04-04' }, true],
  ],
  [
    ['next weekend', {}, false, { outcome: 'clarification' }],
    ['17 April 2027', { date: '2027-04-17' }, true],
  ],
  [
    ['31 April 2027', {}, false, { outcome: 'clarification' }],
    ['cancel this change', { date: '2027-04-18' }],
  ],
  [
    ['04/05', {}, false, { outcome: 'clarification' }],
    ['4 May 2027', { date: '2027-05-04' }, true],
  ],
  [
    ['prefer 11 am for two hours', { durationMinutes: { value: { min: 120 } } }, true],
    [
      'at exactly 11 am',
      { preferredTime: { strength: 'required' }, durationMinutes: { strength: 'preferred' } },
      true,
    ],
  ],
  [
    [sample, { food: { bringOwnFood: 'preferred' } }, true],
    ['cake is enough', cake, true],
  ],
  [
    ['we must bring our own food', { food: { bringOwnFood: 'important' } }, true],
    ['4 adults', { adultCount: 4 }, true],
    ['snacks and cake', { adultCount: 4, food: { outsideSnacks: 'preferred' } }, true],
  ],
  [
    ['we must bring snacks', { food: { outsideSnacks: 'important' } }, true],
    ['bring snacks', { food: { outsideSnacks: 'important' } }],
  ],
  [
    ['maximum €35.50', {}, false, { outcome: 'clarification' }],
    ['per child', { budget: { amountMinor: 3550, basis: 'perChild', strength: 'required' } }, true],
    ['remove the budget', {}, false, { proposal: { budget: null } }],
  ],
  [
    ['around €250', { budget: { basis: 'total' } }, true],
    ['4 adults', { adultCount: 4 }, true],
    ['maximum €250', { budget: { strength: 'required' } }, true],
  ],
  [
    ['she loves painting', { interests: [{ value: 'painting' }] }, true],
    ['painting is especially important', { interests: [{ strength: 'important' }] }, true],
    ['add climbing', { interests: [{ strength: 'important' }, { value: 'climbing' }] }, true],
  ],
  [
    ['make a keepsake', { activityDescription: { value: 'make a keepsake' } }, true],
    ['a quiet craft', { activityDescription: { value: 'a quiet craft' } }, true],
  ],
  [
    ['no adults', { adultCount: 0 }, true],
    ['2 adults', { adultCount: 2 }, true],
    ['all adults separate', { adultPlan: { value: 'allSeparate' } }, true],
  ],
  [
    ['preferably Beuel', beuel, true],
    ['widen', {}, false, { action: 'widen' }],
    ['maximum €250 for everyone', { budget: { basis: 'total' } }, true],
    ['back', {}, false, { action: 'back' }],
  ],
  [
    ['preferably Beuel', beuel, true],
    ['keep Beuel', {}, false, { action: 'decline' }],
    ['3 adults', {}, true],
    ['yes', beuel, false, { outcome: 'unsupported' }],
  ],
  [
    ['she loves painting', {}, true],
    ['she loves painting', { interests: [{ value: 'painting' }] }],
  ],
  [
    ['5 children', { childCount: 5 }, true],
    ['4 adults', { childCount: 5, adultCount: 4 }, true],
  ],
  [
    ['meals, drinks and catering', { food: { outsideDrinks: 'preferred' } }, true],
    ['remove drinks', { food: { outsideMeals: 'preferred', catering: 'preferred' } }, true],
  ],
  [
    ['unmapped text', {}, false, { outcome: 'unsupported' }],
    ['3 adults', { adultCount: 3 }, true],
  ],
  [
    [
      'maximum €250 and conflicting start times',
      {},
      false,
      { pendingQuestion: { missing: ['time', 'budget'] } },
    ],
    ['per child', {}, false, { pendingQuestion: { missing: ['time'] } }],
  ],
  [
    [
      'Just our son, who’s turning eight, and both of us. Something we can do together in Bonn on 18 April 2027 for his birthday.',
      { childCount: 1, birthdayChildAge: 8, adultCount: 2 },
      true,
    ],
    ['what is the pottery price', {}, false, { question: { field: 'price' } }],
  ],
  [
    ['turning 8', { birthdayChildAge: 8 }, true],
    ['ages 7-10', { childAges: { min: 7, max: 10 } }, true],
    ['turning 9', { birthdayChildAge: 9, childAges: { min: 7, max: 10 } }, true],
  ],
  [
    ['all girls', {}, false, { groupComposition: 'girls' }],
    ['all boys', {}, false, { groupComposition: 'boys' }],
  ],
  [
    ['six or seven', { childCount: null }],
    ['5 children', { childCount: 5 }, true],
    ['3 children', { childCount: 3 }, true],
  ],
  [
    ['she loves painting', {}, true],
    ['we did pottery last year', {}, false, { outcome: 'unsupported' }],
    ['remove painting', { interests: [] }, true],
  ],
  [
    ['does the second one allow cake', {}, false, { question: { reference: '2' } }],
    ['what is the pottery price', {}, false, { question: { reference: 'pottery' } }],
  ],
  [
    ['at exactly 3 pm', { preferredTime: { strength: 'required' } }, true],
    [
      'prefer 11 am for two hours',
      {},
      true,
      { proposal: { preferredTime: { strength: 'preferred' } } },
    ],
  ],
  [
    [
      'eight children, four adults and painting',
      { childCount: 8, adultCount: 4, interests: [{ value: 'painting' }] },
      true,
    ],
    ['remove painting', { adultCount: 4, interests: [] }, true],
  ],
  [
    [
      'Compare the first three',
      {},
      false,
      { comparison: { focus: 'overall', references: ['first three'] } },
    ],
  ],
  [['Compare the first two', {}, false, { comparison: { references: ['first two'] } }]],
  [['Compare these', {}, false, { comparison: { references: [] } }]],
  [['Which of these is cheaper?', {}, false, { comparison: { focus: 'price' } }]],
  [
    [
      'Which would be better if we bring our own cake?',
      {},
      false,
      { comparison: { focus: 'food' } },
    ],
  ],
  [
    [
      'Compare Clay Studio with Paper House',
      {},
      false,
      { comparison: { references: ['clay studio', 'paper house'] } },
    ],
  ],
  [['Compare the first and third', {}, false, { comparison: { references: ['first', 'third'] } }]],
  [['Compare ages', {}, false, { comparison: { focus: 'ages' } }]],
  [['Compare supervision', {}, false, { comparison: { focus: 'supervision' } }]],
  [['Compare start times', {}, false, { comparison: { focus: 'time' } }]],
];

test(
  '48 independent conversations through the planning and catalog routes',
  (): Promise<void> =>
    withCatalog(async (db): Promise<void> => {
      expect(cases).toHaveLength(48);
      await restoreCatalog(db, await readFixtures());
      const app = buildApp({
        level: 'silent',
        check: async (): Promise<true> => true,
        lookup: createGeography(db, { DEFAULT_POSTAL_RADIUS_KM: 10 }).lookup,
        search: createSearch(db, 10),
        radius: 10,
      });
      try {
        for (const [index, steps] of cases.entries()) {
          let criteria: EventDraft = eventDraft.parse(
            index === 0 || index === 30
              ? {}
              : {
                  occasion: 'birthday',
                  date: '2027-04-18',
                  location: { kind: 'city', placeId: 'fixture:bonn:city' },
                },
          );
          let pendingQuestion: PlanRequest['pendingQuestion'] =
            index === 19 ? { kind: 'groupBudget' } : undefined;
          let revision = 1;
          for (const [message, expected, submit = false, extra = {}] of steps) {
            const result = await app.inject({
              method: 'POST',
              url: '/api/plan',
              payload: {
                criteria,
                revision,
                message,
                conversationVersion: 2,
                pendingQuestion,
                hasCurrentResults: !!criteria.date,
                actions: ['widen', 'decline', 'back'],
              },
            });
            const reply = planResponse.parse(result.json());
            expect(reply, message).toMatchObject({ revision, searchRequested: submit, ...extra });
            if (index >= 38) expect(reply.patch).toEqual({});
            pendingQuestion = reply.pendingQuestion;
            criteria = eventDraft.parse({ ...criteria, ...reply.patch });
            expect(criteria, message).toMatchObject(expected);
            if (!submit) continue;
            const page = await app.inject({
              method: 'POST',
              url: '/api/search',
              payload: { criteria, revision: ++revision },
            });
            expect(page.statusCode, message).toBe(200);
            const data = JSON.parse(defined(page.body.split('\n')[0]));
            if (index === 30) {
              expect(data.eligibleVenueCount).toBeGreaterThanOrEqual(3);
              expect(
                data.recommendations.find(
                  (r: { title: string }): boolean => r.title === 'Family pottery session',
                )?.price.maximumMinor,
              ).toBe(3500);
            }
            if (index === 33) expect(data.eligibleVenueCount).toBeGreaterThan(0);
            if (index === 36 && message === 'at exactly 3 pm') {
              expect(data.alternativeOfferingCount).toBeGreaterThan(0);
              expect(data.alternatives[0].unmetCriteria).toEqual(
                expect.arrayContaining([
                  expect.objectContaining({
                    criterion: 'startTime',
                    requestedWindow: { earliest: '15:00', latest: '15:00' },
                    differenceMinutes: expect.any(Number),
                  }),
                ]),
              );
            }
          }
        }
      } finally {
        await app.close();
      }
    }),
  60000,
);
test.each([
  [
    'Six children and two adults',
    'Sechs Kinder und zwei Erwachsene',
    'Six children und zwei Erwachsene',
    { childCount: 6, adultCount: 2 },
  ],
  [
    'Maximum €25 per child',
    'Höchstens 25 Euro pro Kind',
    'Höchstens 25 Euro per child',
    { budget: { amountMinor: 2500, basis: 'perChild', strength: 'required' } },
  ],
  [
    'We want to bring our own cake',
    'Wir möchten unseren eigenen Kuchen mitbringen',
    'Wir möchten unseren eigenen Kuchen mitbringen',
    { food: { outsideCake: 'preferred' } },
  ],
  ['No climbing', 'Kein Klettern', 'Kein Klettern', {}],
] as const)('preserves the meaning of %s', async (en, de, mixed, expected): Promise<void> => {
  for (const message of new Set([en, de, mixed])) {
    const q: PlanRequest = {
      message,
      revision: 1,
      hasCurrentResults: true,
      conversationVersion: 2,
      criteria: eventDraft.parse({
        occasion: 'birthday',
        date: '2027-05-01',
        location: { kind: 'city', placeId: 'test:city' },
      }),
    };
    const r = await interpret(q, async (): Promise<never> => {
      throw Error('Unexpected lookup');
    });
    expect(r.patch).toEqual(expected);
    expect(r.searchRequested).toBe(!!Object.keys(expected).length);
    if (!r.searchRequested) expect(r.reply).toContain('exclusion');
  }
});
test('paired follow-ups use local dates, exact interests and catalog widening', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    await restoreCatalog(db, await readFixtures());
    const geography = createGeography(db, { DEFAULT_POSTAL_RADIUS_KM: 10 });
    for (const german of [false, true]) {
      let criteria = eventDraft.parse({
        occasion: 'birthday',
        date: '2027-05-03',
        location: { kind: 'district', placeId: 'fixture:bonn:beuel' },
        interests: [{ value: german ? 'Malen' : 'painting' }, { value: 'Origami' }],
      });
      const queries: string[] = [];
      const turn = async (message: string): Promise<ReturnType<typeof planResponse.parse>> => {
        const reply = planResponse.parse(
          await interpret(
            {
              message,
              criteria,
              revision: 1,
              hasCurrentResults: true,
              conversationVersion: 2,
              actions: ['widen'],
            },
            (query, origin): ReturnType<typeof geography.lookup> => {
              queries.push(query);
              return geography.lookup(query, undefined, origin);
            },
            undefined,
            '2027-04-01',
          ),
        );
        criteria = eventDraft.parse({ ...criteria, ...reply.patch });
        return reply;
      };
      expect(
        await turn(german ? 'Vielleicht nächsten Samstag' : 'Maybe next Saturday'),
      ).toMatchObject({ proposal: { date: '2027-04-03' }, searchRequested: false });
      expect(await turn(german ? 'Am nächsten Tag' : 'The next day')).toMatchObject({
        patch: { date: '2027-05-04' },
        searchRequested: true,
      });
      const removed = await turn(german ? 'Malen bitte entfernen' : 'Remove painting');
      expect(removed.patch.interests).toEqual([{ value: 'Origami', strength: 'preferred' }]);
      expect(removed.searchRequested).toBe(true);
      expect(await turn(german ? 'Vielleicht Suche erweitern' : 'Maybe widen')).toMatchObject({
        proposal: { location: { placeId: 'fixture:bonn:city' } },
        searchRequested: false,
      });
      expect((await turn(german ? 'Suche erweitern' : 'Widen')).action).toBe('widen');
      const postal = await turn(german ? 'Suche auf 01067 erweitern' : 'Widen search to 01067');
      expect(postal.patch).toEqual({});
      expect(queries.at(-1)).toBe('01067');
      expect(postal.action).toBeUndefined();
      expect(postal.searchRequested).toBe(false);
      expect(postal.reply).toContain('outside current coverage');
      const outside = await turn(
        german
          ? 'Wir wohnen in Düsseldorf, feiern aber in Köln'
          : 'We live in Düsseldorf but celebrate in Köln',
      );
      expect(outside.patch).toEqual({});
      expect(queries.at(-1)).toBe('Köln');
      expect(outside.searchRequested).toBe(false);
      expect(outside.reply).toContain('outside current coverage');
    }
  }));
