import { expect, test, vi } from 'vitest';

import { interpret } from '../../apps/api/dist/planning.js';
import { compare, digest, evaluate, evaluateAll, today } from '../../scripts/evaluation.mjs';
import { suites } from '../../scripts/evaluation-cases.mjs';
import { supplement } from '../../scripts/evaluation-supplement.mjs';

const response = (patch = {}, extra = {}) => ({
  revision: 1,
  patch,
  reply: '',
  searchRequested: !!Object.keys(patch).length,
  outcome: 'updated',
  ...extra,
});
const single = (expected = {}) => ({
  language: 'en',
  initial: { adultCount: 2 },
  turns: [{ message: 'Synthetic input', patch: {}, searches: 0, ...expected }],
});
function fake(fn) {
  let calls = 0;
  return {
    calls: () => calls,
    interpret: async (request) => {
      calls++;
      return fn(request, calls);
    },
  };
}
test('both frozen suites have two valid turns per case and two independent passes', async () => {
  expect(digest(JSON.stringify(suites.baseline))).toBe('791f1d97469a');
  expect(digest(JSON.stringify(suites.heldOut))).toBe('55237a146bb8');
  expect(suites.baseline).toHaveLength(30);
  expect(suites.heldOut).toHaveLength(30);
  expect(
    Object.values(Object.groupBy(suites.heldOut, (x) => x.category)).map((x) => x.length),
  ).toEqual([5, 5, 5, 5, 5, 5]);
  const turns = Object.values(suites)
    .flat()
    .flatMap((c) => c.turns);
  expect(turns).toHaveLength(120);
  const reports = [];
  const run = fake((request, n) => {
    const { patch, searches, message, notice, manual, actions, confirm, ...rest } =
      turns[(n - 1) % 120];
    expect(request.message).toBe(message);
    expect(request.actions).toEqual(actions);
    if (manual) expect(request.criteria).toMatchObject(manual);
    if (confirm) expect(request.criteria.date).toBe('2027-04-23');
    if (message === 'That is for the entire party.')
      expect(request.pendingQuestion.amount).toBe(26000);
    return response(patch, {
      ...rest,
      outcome:
        notice || rest.pendingQuestion || rest.suggestions || rest.proposal
          ? 'clarification'
          : 'updated',
      searchRequested: !!searches,
      reply: notice
        ? {
            coverage: 'outside current coverage',
            limitation: 'cannot verify',
            exclusion: 'cannot enforce',
          }[notice]
        : '',
    });
  });
  expect(await evaluateAll(run, (x) => reports.push(x))).toBe(true);
  expect(run.calls()).toBe(240);
  expect(reports.map((x) => [x.pass, x.suite, x.correct])).toEqual([
    [1, 'baseline', 30],
    [1, 'heldOut', 30],
    [2, 'baseline', 30],
    [2, 'heldOut', 30],
  ]);
  expect(Object.keys(reports[1].languages).sort()).toEqual(['de', 'en', 'mixed']);
  expect(reports[1].languages).toMatchObject({
    en: { attempted: 12 },
    de: { attempted: 12 },
    mixed: { attempted: 6 },
  });
  const controls = {
    today,
    model: 'fixed',
    cases: digest(JSON.stringify(suites)),
    schema: digest('schema'),
    catalog: digest('catalog'),
    interpreter: digest('code'),
    input: 512,
    output: 512,
    timeoutMs: 10000,
    rateIn: 1,
    rateOut: 1,
    dailyRequests: 300,
    dailyMicroUsd: 100000,
    runMicroUsd: 100000,
  };
  const reference = reports.map((r, i) => {
    const n = 60 * (i + 1);
    return JSON.parse(
      JSON.stringify({
        ...r,
        controls,
        prompt: digest('before'),
        run: digest('one'),
        version: digest('v1'),
        revision: 'a'.repeat(40),
        dirty: false,
        usage: { requests: n, input_tokens: n, output_tokens: n, spent: 2 * n, reserved: 0 },
      }),
    );
  });
  const candidate = reference.map((r) => ({
    ...r,
    prompt: digest('after'),
    version: digest('v2'),
    run: digest('two'),
  }));
  expect(compare(reference, candidate)[0]).toMatchObject({
    correct: 0,
    p95Ms: 0,
    changedRoutes: 0,
  });
  expect(() => compare(reference, candidate.slice(1))).toThrow();
  for (const change of [
    { dirty: true },
    { stop: 'critical' },
    { languages: {} },
    { calls: 0 },
    { usage: { ...candidate[0].usage, reserved: 1 } },
    { attempts: candidate[0].attempts.slice(1) },
    { routes: [] },
    { passed: false },
  ]) {
    expect(() =>
      compare(reference, [{ ...candidate[0], ...change }, ...candidate.slice(1)]),
    ).toThrow();
  }
  candidate[1].controls = { model: 'different' };
  expect(() => compare(reference, candidate)).toThrow();
});
test('local interpretation uses the frozen clock and never counts toward provider latency', async () => {
  const provider = vi.fn();
  const result = await evaluate(
    [
      {
        language: 'en',
        initial: suites.baseline[0].initial,
        turns: [{ message: 'In 3 days', patch: { date: '2027-04-04' }, searches: 1 }],
      },
    ],
    {
      calls: () => 0,
      interpret: (request, day) => interpret(request, vi.fn(), provider, day),
    },
  );
  expect(provider).not.toHaveBeenCalled();
  expect(result).toMatchObject({ correct: 1, local: 1, calls: 0, p95: null, passed: false });
});
test('wrong fact, wrong reference and wrong comparison fail even with unchanged criteria', async () => {
  const question = { field: 'cake', reference: 'third' };
  const cases = [
    single({ question }),
    single({ question }),
    single({ comparison: { focus: 'food', references: ['first', 'third'] } }),
  ];
  const result = await evaluate(
    cases,
    fake((_, n) =>
      response(
        {},
        n === 3
          ? { comparison: { focus: 'food', references: ['first', 'second'] } }
          : {
              question:
                n === 1 ? { ...question, field: 'price' } : { ...question, reference: 'first' },
            },
      ),
    ),
  );
  expect(result.correct).toBe(0);
  expect(result.failedTurns).toBe(3);
  expect(JSON.stringify(result)).not.toContain('Synthetic input');
});
test.each([
  response({ adultCount: 0 }),
  response({}, { action: 'widen' }),
  response({ date: '2027-05-04' }),
])('critical failure stops every subsequent attempt', async (bad) => {
  const run = fake(() => bad);
  const reports = [];
  expect(await evaluateAll(run, (r) => reports.push(r))).toBe(false);
  expect(run.calls()).toBe(1);
  expect(reports[0].stop).toBe('critical');
});
test('a search during a pause stops even when no values changed', async () => {
  const pendingQuestion = { kind: 'resolve', missing: ['activities'] };
  const result = await evaluate(
    [single({ pendingQuestion })],
    fake(() => response({}, { pendingQuestion, searchRequested: true })),
  );
  expect(result.stop).toBe('critical');
});
test('usage exhaustion and failed sends are reported without raw errors or retries', async () => {
  for (const sent of [false, true]) {
    let calls = 0;
    const result = await evaluate([single(), single()], {
      calls: () => calls,
      interpret: () => {
        if (sent) calls++;
        throw Object.assign(Error('sensitive'), {
          reason: sent ? 'provider_timeout' : 'usage_limit',
        });
      },
    });
    expect(result).toMatchObject({
      calls: Number(sent),
      attempted: 1,
      failedTurns: 1,
      stop: sent ? 'unavailable' : 'usage_limit',
    });
    expect(JSON.stringify(result)).not.toContain('sensitive');
  }
});
test('fact and conversation floors and strict latency bound apply independently', async () => {
  const cases = Array.from({ length: 30 }, () => single({ patch: { childCount: 4 }, searches: 1 }));
  const run = async (misses) =>
    evaluate(
      cases,
      fake((_, n) => response({ childCount: n <= misses ? 3 : 4 })),
    );
  expect((await run(1)).passed).toBe(true);
  expect((await run(1)).languages.en.readiness).toBe('unverified');
  expect((await run(2)).passed).toBe(false);
  const missedQuestions = async (count) =>
    evaluate(
      cases,
      fake((_, n) =>
        response(
          { childCount: 4 },
          n <= count ? { question: { field: 'cake', reference: 'third' } } : {},
        ),
      ),
    );
  expect((await missedQuestions(3)).passed).toBe(true);
  expect((await missedQuestions(4)).passed).toBe(false);
  const clock = vi.spyOn(performance, 'now');
  try {
    let time = 0;
    clock.mockImplementation(() => (time += 5000));
    expect((await run(0)).passed).toBe(false);
  } finally {
    clock.mockRestore();
  }
});
test('aggregate success does not mask a weak language or unobserved provider cohort', async () => {
  let sends = 0,
    index = 0;
  const cases = Array.from({ length: 30 }, (_, i) => ({
    ...single({ patch: { childCount: 4 }, searches: 1 }),
    language: i < 6 ? 'mixed' : i < 18 ? 'de' : 'en',
  }));
  const result = await evaluate(cases, {
    calls: () => sends,
    interpret: () => {
      if (index < 6) sends++;
      return response({ childCount: index++ === 0 ? 3 : 4 });
    },
  });
  expect(result).toMatchObject({
    passed: true,
    correct: 29,
    preservation: 'pass',
    provider: { correct: 5, attempted: 6, hits: 5, facts: 6 },
    languages: {
      mixed: { correct: 5, attempted: 6 },
      de: { local: 12, provider: { sample: 'unverified', p95: null } },
      en: { correct: 12 },
    },
  });
});
test('a provider turn and a failed local turn have separate denominators', async () => {
  let calls = 0;
  const item = single({ patch: { childCount: 4 }, searches: 1 });
  item.turns.push(single({ patch: { adultCount: 1 }, searches: 1 }).turns[0]);
  const result = await evaluate([item], {
    calls: () => calls,
    interpret: () => {
      if (calls) return response({ adultCount: 3 });
      calls++;
      return response({ childCount: 4 });
    },
  });
  expect(result).toMatchObject({
    attempted: 1,
    correct: 0,
    facts: 2,
    hits: 1,
    provider: { attempted: 1, correct: 1, facts: 1, hits: 1 },
  });
});
test('balanced supplement uses distinct cases and independent language scores on each pass', async () => {
  expect(digest(JSON.stringify(supplement))).toBe('0f2efa6f37b6');
  const cases = Object.values(supplement).flat();
  expect(new Set(cases.map((c) => c.turns[0].message)).size).toBe(90);
  const turns = cases.flatMap((c) => c.turns);
  const reports = [];
  const run = fake((request, n) => {
    const turn = turns[(n - 1) % 180];
    expect(request.message).toBe(turn.message);
    return response(n > 60 && n <= 65 ? {} : turn.patch);
  });
  expect(await evaluateAll(run, (r) => reports.push(r), true)).toBe(false);
  expect(run.calls()).toBe(360);
  expect(
    reports.map((r) => [
      r.suite,
      r.pass,
      r.languages[r.suite].attempted,
      r.languages[r.suite].readiness,
    ]),
  ).toEqual([
    ['en', 1, 30, 'pass'],
    ['de', 1, 30, 'fail'],
    ['mixed', 1, 30, 'pass'],
    ['en', 2, 30, 'pass'],
    ['de', 2, 30, 'pass'],
    ['mixed', 2, 30, 'pass'],
  ]);
});
