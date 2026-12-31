import { eventDraft, strength } from '@happykid/shared/criteria';
import { planRequest } from '@happykid/shared/planning';
import { expect, test, vi } from 'vitest';
import { z } from 'zod';

import { interpret } from '../../apps/api/dist/planning.js';
import { planningProvider } from '../../apps/api/dist/planning/live.js';
import { resolveCard } from '../../apps/web/src/app/offer-presentation.ts';
import { evaluate, today } from '../../scripts/evaluation.mjs';

// Offline size experiment only. Sparse final values, one literal excerpt per item.
const values = eventDraft.shape;
const quote = z.string().min(1).max(2000);
const proposal = z.strictObject({
  changes: z
    .array(
      z.union([
        z.strictObject({
          field: z.enum(['childCount', 'adultCount', 'birthdayChildAge']),
          value: z.int().nonnegative(),
          quote,
        }),
        z.strictObject({
          field: z.literal('occasion'),
          value: values.occasion.unwrap().unwrap(),
          quote,
        }),
        z.strictObject({
          field: z.enum(['date', 'unavailableDate']),
          value: z.union([
            z.iso.date(),
            z.strictObject({ anchor: z.enum(['today', 'selected']), days: z.int() }),
          ]),
          quote,
        }),
        z.strictObject({
          field: z.enum(['interest', 'excludedInterest']),
          value: z.string(),
          catalogKey: z.string().nullable(),
          strength,
          quote,
        }),
        z.strictObject({
          field: z.literal('budget'),
          value: values.budget.unwrap().unwrap(),
          quote,
        }),
        z.strictObject({
          field: z.enum(['location', 'clarify', 'clear', 'question']),
          value: z.string(),
          quote,
        }),
      ]),
    )
    .max(25),
});
const schema = z.toJSONSchema(proposal, {
  override({ jsonSchema }) {
    for (const key of ['minLength', 'maxLength', 'maxItems']) delete jsonSchema[key];
  },
});
delete schema.$schema;
const instructions =
  'Interpret English, German and mixed event planning. Return final changed values only, with exact current excerpts including negation. Keep unknown fields unchanged. Distinguish zero, clears, estimates, forbidden days and excluded activities. Return original labels. Clarify conflicts. Never authorize actions, supply venue facts or infer interests from gender.';
const env = {
  PLANNING_MODE: 'live',
  PLANNING_MODEL: 'mock',
  OPENAI_API_KEY: 'synthetic',
  PLANNING_MAX_INPUT_TOKENS: '8192',
  PLANNING_MAX_OUTPUT_TOKENS: '1200',
  PLANNING_INPUT_USD_PER_MILLION: '2',
  PLANNING_OUTPUT_USD_PER_MILLION: '5',
  PLANNING_DAILY_USD: '1',
  PLANNING_DAILY_REQUESTS: '100',
};
const base = { revision: 1, criteria: {}, hasCurrentResults: false, message: 'Three adults' };
const draft = {
  occasion: 'birthday',
  date: '2027-04-02',
  childCount: 6,
  birthdayChildAge: 9,
  location: { kind: 'district', placeId: 'internal' },
  locationPreference: 'required',
  budget: { basis: 'total', strength: 'required', amountMinor: 25000 },
  interests: [{ value: 'Japanese calligraphy' }, { value: 'painting' }],
};
const full = {
  ...base,
  criteria: draft,
  hasCurrentResults: true,
  reviewingDate: true,
  pendingQuestion: { kind: 'resolve', missing: ['activities'] },
};
function capture(edits = []) {
  const connect = vi.fn(async () => ({ query: async () => ({ rowCount: 1 }), release() {} }));
  const send = vi.fn(async () =>
    Response.json({
      status: 'completed',
      output: [
        { type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ edits }) }] },
      ],
      usage: { input_tokens: 1, output_tokens: 1 },
    }),
  );
  const { interpret } = planningProvider({ connect }, env, send);
  return { send, connect, interpret };
}
async function request(q) {
  const { send, interpret } = capture();
  await interpret(planRequest.parse(q), undefined, today);
  return JSON.parse(send.mock.calls[0][1].body);
}
function candidate(body, q) {
  const context = JSON.parse(body.input);
  delete context.interests;
  return {
    ...body,
    instructions,
    input: JSON.stringify({
      ...context,
      interestCount: q.criteria.interests?.length ?? 0,
      hasCurrentResults: q.hasCurrentResults,
      reviewingDate: !!q.reviewingDate,
      locationKind: q.criteria.location?.kind,
      requiredArea: q.criteria.locationPreference === 'required',
      bindingBudget: q.criteria.budget?.strength === 'required',
      birthdayChildAge: q.criteria.birthdayChildAge,
    }),
    text: { format: { ...body.text.format, schema } },
  };
}
test('pairs isolate invisible context and retain local order without transmitting custom labels', async () => {
  const original = await request(full);
  for (const other of [
    { ...full, hasCurrentResults: false },
    { ...full, reviewingDate: undefined },
    ...[
      { locationPreference: 'preferred' },
      { location: { ...draft.location, kind: 'city' }, locationPreference: null },
      { budget: { ...draft.budget, strength: 'preferred' } },
      { birthdayChildAge: 10 },
    ].map((change) => ({ ...full, criteria: { ...draft, ...change } })),
  ]) {
    const pair = await request(other);
    expect(pair).toEqual(original);
    expect(candidate(pair, other)).not.toEqual(candidate(original, full));
  }
  const reversed = { ...full, criteria: { ...draft, interests: [...draft.interests].reverse() } };
  expect(await request(reversed)).toEqual(original);
  const proposed = candidate(original, full);
  expect(candidate(original, reversed)).toEqual(proposed);
  expect(JSON.parse(proposed.input).interestCount).toBe(2);
  expect(proposed.input).not.toMatch(/Japanese|internal|painting|25000/);
});
test('measure request matrix and enforce the real pre-accounting guard', async () => {
  const rows = [];
  for (const q of [base, full]) {
    const template = await request(q);
    for (const [language, seed] of Object.entries({
      en: 'Please plan something. ',
      de: 'Schöne Grüße für nächste Woche. ',
      mixed: 'Morgen please für fünf. ',
      escaped: '"\\',
    })) {
      for (const size of [12, 1000, 1500, 2000]) {
        const message = seed.repeat(size).slice(0, size - 1) + 'x';
        const turn = { ...q, message };
        const live = {
          ...template,
          input: JSON.stringify({ ...JSON.parse(template.input), message }),
        };
        const probe = capture();
        const bytes = (body) => Buffer.byteLength(JSON.stringify(body));
        const remaining = (body) => Number(env.PLANNING_MAX_INPUT_TOKENS) - 512 - bytes(body);
        if (language !== 'escaped') expect(remaining(live)).toBeGreaterThanOrEqual(0);
        const call = probe.interpret(planRequest.parse(turn), undefined, today);
        if (remaining(live) < 0) {
          await expect(call).rejects.toMatchObject({ reason: 'input_limit' });
          expect(probe.connect).not.toHaveBeenCalled();
          expect(probe.send).not.toHaveBeenCalled();
        } else {
          await call;
          expect(probe.send).toHaveBeenCalledTimes(1);
          expect(probe.send.mock.calls[0][1].body).toBe(JSON.stringify(live));
        }
        const trial = candidate(live, turn);
        if (language !== 'escaped' || remaining(live) >= 0)
          expect(remaining(trial)).toBeGreaterThanOrEqual(0);
        rows.push([
          q === base ? 'empty' : 'full',
          language,
          size,
          bytes(live),
          remaining(live),
          bytes(trial),
          remaining(trial),
        ]);
      }
    }
  }
  const message = 'No painting, three adults, tomorrow is impossible.';
  const body = await request({ ...full, message });
  const baselineOutput = {
    edits: [
      { field: 'unsupported', value: '', strength: 'required', quote: 'No painting' },
      { field: 'adults', value: '3', strength: 'preferred', quote: 'three adults' },
      { field: 'unsupported', value: '', strength: 'required', quote: 'tomorrow is impossible' },
    ],
  };
  const output = proposal.parse({
    changes: [
      {
        field: 'excludedInterest',
        value: 'painting',
        catalogKey: 'painting',
        strength: 'required',
        quote: 'No painting',
      },
      { field: 'adultCount', value: 3, quote: 'three adults' },
      {
        field: 'unavailableDate',
        value: { anchor: 'today', days: 1 },
        quote: 'tomorrow is impossible',
      },
    ],
  });
  expect(
    proposal.safeParse({ changes: [{ field: 'adultCount', value: 0, quote: '' }] }).success,
  ).toBe(false);
  const bytes = (value) => Buffer.byteLength(JSON.stringify(value));
  const summary = [body, candidate(body, full)].map((b) => [
    Buffer.byteLength(b.instructions),
    bytes(b.text.format.schema),
    bytes(b),
  ]);
  const reserve = Math.ceil(
    env.PLANNING_MAX_INPUT_TOKENS * env.PLANNING_INPUT_USD_PER_MILLION +
      env.PLANNING_MAX_OUTPUT_TOKENS * env.PLANNING_OUTPUT_USD_PER_MILLION,
  );
  expect(reserve).toBe(22384);
  expect(rows).toHaveLength(32);
  if (process.env.MEASURE_PLANNING === '1')
    process.stdout.write(
      JSON.stringify({
        summary,
        outputBytes: [bytes(baselineOutput), bytes(output)],
        reserve,
        rows,
      }) + '\n',
    );
});
test('scores the same fake provider attempt before and after rejecting unsupported evidence', async () => {
  const provider = capture([
    { field: 'adults', value: 4, quote: 'private unrelated quote', strength: 'preferred' },
  ]);
  const result = await evaluate(
    [
      {
        language: 'en',
        initial: draft,
        turns: [
          {
            message: 'Four adults will join us.',
            hasCurrentResults: true,
            patch: { adultCount: 4 },
            searches: 1,
          },
        ],
      },
    ],
    {
      calls: () => provider.send.mock.calls.length,
      interpret: (q, day, hooks) =>
        interpret(
          q,
          vi.fn(),
          (request, reject, date) => provider.interpret(request, reject, date, hooks.observe),
          day,
          hooks.reject,
        ),
    },
  );
  expect(result.calls).toBe(1);
  expect(result.attempts[0].diagnostics).toEqual(
    expect.arrayContaining([
      { stage: 'extraction', field: 'adults', reason: 'matched' },
      { stage: 'validation', field: 'adults', reason: 'quote_mismatch' },
    ]),
  );
  expect(result.hits).toBe(0);
  expect(JSON.stringify(result)).not.toMatch(/Four adults|private unrelated/);
});
test('equivalence requires a unique offering in the visible snapshot', () => {
  const cards = [
    {
      offeringId: 'fixture:bonn:clay:party',
      name: 'Clay Studio',
      title: 'Paint a pottery keepsake',
    },
    { offeringId: 'fixture:bonn:clay:group', name: 'Clay Studio', title: 'Clay animal workshop' },
  ];
  expect(resolveCard(cards, 'second')?.offeringId).toBe(cards[1].offeringId);
  expect(resolveCard(cards, cards[1].title)?.offeringId).toBe(cards[1].offeringId);
  expect(resolveCard(cards, 'first')?.offeringId).not.toBe(cards[1].offeringId);
  expect(resolveCard(cards, 'Clay Studio')).toBeUndefined();
  expect(resolveCard(cards.slice(0, 1), 'second')).toBeUndefined();
});
