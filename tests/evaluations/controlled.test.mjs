import { expect, test, vi } from 'vitest';

import { interpret } from '../../apps/api/dist/planning.js';
import { compare, evaluate, evaluateAll } from '../../scripts/evaluation.mjs';
import { suites } from '../../scripts/evaluation-cases.mjs';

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
  const reference = reports.map((r) => ({ ...r, prompt: 'before', controls: { model: 'fixed' } }));
  const candidate = reference.map((r) => ({ ...r, prompt: 'after' }));
  expect(compare(reference, candidate)[0]).toMatchObject({
    correct: 0,
    p95Ms: 0,
    changedRoutes: 0,
  });
  expect(() => compare(reference, candidate.slice(1))).toThrow();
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
