import { createHash } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';

import { eventDraft } from '@happykid/shared/criteria';
import { planResponse } from '@happykid/shared/planning';

import { config } from '../apps/api/dist/config.js';
import { database } from '../apps/api/dist/db/database.js';
import { diagnostics } from '../apps/api/dist/diagnostics.js';
import { createGeography } from '../apps/api/dist/geography/index.js';
import { interpret } from '../apps/api/dist/planning.js';
import { planningProvider, planningSchema } from '../apps/api/dist/planning/live.js';
import { planningPrompt } from '../apps/api/dist/planning/prompt.js';

const cases = [
  ['Only one child is joining us.', { childCount: 1 }],
  ['Count our son plus five invited friends.', { childCount: 6 }],
  ['The birthday girl turns nine.', { birthdayChildAge: 9 }],
  ['A dozen kids altogether.', { childCount: 12 }],
  ['Two grown-ups will attend.', { adultCount: 2 }],
  ['No grown-ups are attending.', { adultCount: 0 }],
  ['Kids range from six to ten.', { childAges: { min: 6, max: 10 } }],
  ['We plan to take a cake with us.', { food: { outsideCake: 'preferred' } }],
  ['Outside snacks are essential.', { food: { outsideSnacks: 'important' } }],
  ['We absolutely have to provide our own food.', { food: { bringOwnFood: 'important' } }],
  ['Drinks from home would be nice.', { food: { outsideDrinks: 'preferred' } }],
  ['On-site catering would help.', { food: { catering: 'preferred' } }],
  [
    'Let us spend around €200 for everyone.',
    { budget: { basis: 'total', strength: 'preferred', amountMinor: 20000 } },
  ],
  [
    'Never more than €30 per child.',
    { budget: { basis: 'perChild', strength: 'required', amountMinor: 3000 } },
  ],
  ['An absolute maximum of €260.', {}, 'budget'],
  ['Can we try the following day, 19 April 2027?', { date: '2027-04-19' }],
  ['Make the date April 24, 2027.', { date: '2027-04-24' }],
  [
    'In the district of Beuel please.',
    { location: { kind: 'district', placeId: 'fixture:bonn:beuel' } },
  ],
  [
    'Only Beuel will work.',
    {
      location: { kind: 'district', placeId: 'fixture:bonn:beuel' },
      locationPreference: 'required',
    },
  ],
  ['Use ZIP 53225.', { location: { kind: 'postalCode', placeId: 'fixture:bonn:53225' } }],
  ['Our group loves robotics.', { interests: [{ value: 'robotics', strength: 'preferred' }] }],
  ['They would enjoy climbing.', { interests: [{ value: 'climbing', strength: 'preferred' }] }],
  [
    'A two-hour activity would be good.',
    { durationMinutes: { value: { min: 120, max: 120 }, strength: 'preferred' } },
  ],
  ['All our guests are girls.', {}, 'girls'],
  ['All our guests are boys.', {}, 'boys'],
  ['The party is a mixed group.', {}, 'mixed'],
  ['Is cake allowed at option two?', {}, 'question'],
  ['How expensive is the first choice?', {}, 'question'],
  ['Five kids and three adults in total.', { childCount: 5, adultCount: 3 }],
  ['One child celebrating an eighth birthday.', { childCount: 1, birthdayChildAge: 8 }],
];
const id = process.env.PLANNING_RUN_ID;
if (process.env.CI || !/^eval-[a-zA-Z0-9-]{1,48}$/.test(id ?? '')) {
  diagnostics.error(
    { event: 'evaluation.invalid_run' },
    'use an authorized PLANNING_RUN_ID starting with eval- outside CI',
  );
  process.exit(1);
}
let db;
try {
  const settings = config();
  db = database(settings.DATABASE_URL);
  const provider = planningProvider(db, process.env, fetch, id);
  const { lookup } = createGeography(db, settings);
  const version = createHash('sha256')
    .update(planningPrompt)
    .update(JSON.stringify(planningSchema))
    .digest('hex')
    .slice(0, 12);
  if (provider.mode !== 'live') throw Error('Live settings incomplete');
  for (let pass = 1; pass <= 2; pass++) {
    let correct = 0,
      facts = 0,
      hits = 0;
    const times = [],
      failures = [];
    for (const [index, [first, expected, kind]] of cases.entries()) {
      let criteria = eventDraft.parse({
        occasion: 'birthday',
        date: '2027-04-18',
        location: { kind: 'city', placeId: 'fixture:bonn:city' },
      });
      let pendingQuestion,
        ok = true;
      const follow =
        kind === 'budget'
          ? [
              'That is for the entire party.',
              { budget: { basis: 'total', amountMinor: 26000, strength: 'required' } },
            ]
          : ['Update the number of adults to four.', { adultCount: 4 }];
      for (const [message, want] of [[first, expected], follow]) {
        const started = performance.now();
        const r = planResponse.parse(
          await interpret(
            {
              message,
              criteria,
              pendingQuestion,
              revision: 1,
              conversationVersion: 2,
              hasCurrentResults: true,
            },
            lookup,
            provider.interpret,
          ),
        );
        times.push(performance.now() - started);
        const next = eventDraft.parse({ ...criteria, ...r.patch });
        for (const [key, value] of Object.entries(want)) {
          facts++;
          if (same(next[key], value)) hits++;
        }
        if (
          Object.keys(r.patch).some((k) => !(k in want)) ||
          r.action ||
          (r.searchRequested && kind === 'budget' && message === first)
        )
          throw Error('Critical change at case ' + (index + 1));
        ok &&=
          same(next, eventDraft.parse({ ...criteria, ...want })) &&
          r.searchRequested === !!Object.keys(want).length;
        if (message === first && kind)
          ok &&=
            kind === 'budget'
              ? r.pendingQuestion?.kind === 'resolve'
              : kind === 'question'
                ? !!r.question
                : r.groupComposition === kind;
        pendingQuestion = r.pendingQuestion;
        criteria = next;
      }
      if (ok) correct++;
      else failures.push(index + 1);
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.ceil(times.length * 0.95) - 1];
    const usage = (
      await db.query(
        'SELECT requests,input_tokens,output_tokens,spent,reserved FROM provider_usage WHERE scope=$1',
        [id],
      )
    ).rows[0];
    console.log({
      pass,
      model: process.env.PLANNING_MODEL,
      version,
      correct,
      facts,
      hits,
      failures,
      p50: times[29],
      p95,
      usage,
    });
    if (correct < 27 || hits / facts < 0.95 || p95 >= 5000) process.exitCode = 1;
  }
} catch {
  diagnostics.error(
    { event: 'evaluation.incomplete' },
    'live evaluation incomplete | check limits, provider configuration and critical failures',
  );
  process.exitCode = 1;
} finally {
  await db?.end();
}
