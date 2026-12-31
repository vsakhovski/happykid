import { defined } from '@happykid/shared/defined';
import { planRequest, type PlanResponse, planResponse } from '@happykid/shared/planning';
import type { Pool } from 'pg';
import { expect, test, vi } from 'vitest';

import { buildApp } from '../../apps/api/src/app.js';
import { interpret } from '../../apps/api/src/planning.js';
import { planningProvider } from '../../apps/api/src/planning/live.js';
import { planningPrompt } from '../../apps/api/src/planning/prompt.js';
import { fields } from '../../apps/api/src/planning/recordings.js';
import { withCatalog } from './catalog-db.js';

const env = {
  PLANNING_MODE: 'live',
  OPENAI_API_KEY: 'synthetic-secret',
  PLANNING_MODEL: 'mock',
  PLANNING_MAX_INPUT_TOKENS: '8192',
  PLANNING_MAX_OUTPUT_TOKENS: '1000',
  PLANNING_INPUT_USD_PER_MILLION: '2',
  PLANNING_OUTPUT_USD_PER_MILLION: '5',
  PLANNING_DAILY_USD: '1',
  PLANNING_DAILY_REQUESTS: '10',
};
const q = planRequest.parse({
  revision: 1,
  criteria: {},
  hasCurrentResults: false,
  message: '5 children',
});
test('message inspection pairs redacted chat content without provider metadata', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    const pool = {
      connect: async (): Promise<{ query: typeof db.query; release(): void }> => ({
        query: db.query.bind(db),
        release(): void {},
      }),
    } as unknown as Pool;
    const send = async (): Promise<Response> =>
      Response.json({
        status: 'completed',
        output: [
          { type: 'reasoning', text: 'private metadata' },
          {
            type: 'message',
            content: [
              { type: 'output_text', text: '{"edits":[]}', annotations: ['private metadata'] },
            ],
          },
        ],
        usage: { input_tokens: 100, output_tokens: 15 },
      });
    const tty = Object.getOwnPropertyDescriptor(process.stderr, 'isTTY');
    const output: string[] = [];
    const writer = vi.spyOn(process.stderr, 'write').mockImplementation((chunk): boolean => {
      output.push(String(chunk));
      return true;
    });
    process.argv.push('--debug-openai-messages');
    try {
      Object.defineProperty(process.stderr, 'isTTY', { value: true, configurable: true });
      const live = defined(planningProvider(pool, env, send).interpret);
      await live({ ...q, message: 'hello ' + env.OPENAI_API_KEY });
    } finally {
      process.argv.pop();
      writer.mockRestore();
      if (tty) Object.defineProperty(process.stderr, 'isTTY', tty);
      else Reflect.deleteProperty(process.stderr, 'isTTY');
    }
    const log = output.join('');
    expect(log).toMatch(
      /OpenAI request ([a-f0-9-]+)\][\s\S]*hello \[redacted\][\s\S]*OpenAI response \1\][\s\S]*"edits": \[\]/,
    );
    expect(log).not.toContain(env.OPENAI_API_KEY);
    expect(log).not.toMatch(/private metadata|instructions|input_tokens/);
  }));
test('live mode is isolated, bounded and survives restart', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    const pool = {
      connect: async (): Promise<{ query: typeof db.query; release(): void }> => ({
        query: db.query.bind(db),
        release(): void {},
      }),
    } as unknown as Pool;
    const edit = { field: 'children', value: '5', quote: '5 children', strength: 'preferred' };
    const message = (
      items: unknown[],
    ): {
      status: string;
      output: { type: string; content: { type: string; text: string }[] }[];
      usage: { input_tokens: number; output_tokens: number };
    } => ({
      status: 'completed',
      output: [
        {
          type: 'message',
          content: [{ type: 'output_text', text: JSON.stringify({ edits: items }) }],
        },
      ],
      usage: { input_tokens: 100, output_tokens: 15 },
    });
    let data: unknown = message([edit]);
    const send = vi.fn(async (_url: unknown, _init?: RequestInit): Promise<Response> =>
      Response.json(data),
    );
    expect(planningProvider(pool, { ...env, CI: 'true' }, send).mode).toBe('fixture');
    expect(planningProvider(pool, { ...env, PLANNING_MODE: '' }, send).mode).toBe('fixture');
    expect(planningProvider(pool, { ...env, OPENAI_API_KEY: '' }, send).mode).toBe('unavailable');
    expect(send).not.toHaveBeenCalled();
    const live = defined(planningProvider(pool, env, send).interpret);
    expect(planningProvider(pool, env, send)).toMatchObject({ timeoutMs: 30000 });
    for (const value of ['0', '-1', '1.5', 'invalid', '2147483648']) {
      expect(planningProvider(pool, { ...env, PLANNING_TIMEOUT_MS: value }, send).mode).toBe(
        'unavailable',
      );
    }
    const refinement = planRequest.parse({
      ...q,
      pendingQuestion: {
        kind: 'resolve',
        missing: ['location', 'budget'],
        amount: 14999,
        places: [
          { kind: 'district', label: 'North', parentLabel: 'Demo', placeId: 'internal:place' },
        ],
      },
      criteria: {
        interests: [{ value: 'painting' }, { value: 'unlisted personal text' }],
        food: { outsideCake: 'preferred' },
        activityDescription: { value: 'private activity notes' },
      },
    });
    expect(await live(refinement)).toEqual([edit]);
    expect(send).toHaveBeenCalledOnce();
    const request = JSON.parse(String(defined(send.mock.calls[0])[1]?.body));
    expect(request).toMatchObject({
      model: env.PLANNING_MODEL,
      store: false,
      instructions: planningPrompt,
      text: { format: { type: 'json_schema', name: 'planning', strict: true } },
    });
    expect(planningPrompt).not.toMatch(/\b(Bonn|Beuel|fictional|synthetic)\b/i);
    expect(planningPrompt).toContain('locationPreference');
    for (const field of fields) expect(planningPrompt).toMatch(new RegExp(`\\b${field}\\b`));
    const submitted = request.input;
    expect(JSON.parse(submitted)).toMatchObject({ interests: ['painting'], food: ['outsideCake'] });
    expect(submitted).not.toContain('private activity notes');
    expect(JSON.parse(submitted).pending).toEqual({
      kind: 'resolve',
      missing: ['location', 'budget'],
      places: ['North, Demo'],
    });
    expect(submitted).not.toContain('unlisted personal text');
    const { schema } = request.text.format;
    expect(schema).toMatchObject({
      type: 'object',
      additionalProperties: false,
      required: ['edits'],
    });
    expect(schema).not.toHaveProperty('$schema');
    expect(schema.properties.edits.items.properties.field.enum).not.toContain('friends');
    expect(schema.properties.edits.items).toMatchObject({
      additionalProperties: false,
      required: ['field', 'value', 'quote', 'strength'],
      properties: {
        field: { enum: expect.arrayContaining(['children']) },
        quote: { type: 'string' },
      },
    });
    for (data of [
      message([{ ...edit, field: 'adults' }]),
      message([{ ...edit, value: '7' }]),
      message([{ ...edit, strength: 'required' }]),
      message([{ ...edit, quote: 'someone else' }]),
    ]) {
      const reject = vi.fn();
      expect(await live(q, reject)).toEqual([]);
      expect(reject).toHaveBeenCalledOnce();
    }
    for (data of [
      { status: 'incomplete' },
      message([{ field: 'sql' }]),
      { status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal' }] }] },
    ]) {
      await expect(live(q)).rejects.toThrow();
    }
    await expect(
      defined(
        planningProvider(pool, env, async (): Promise<never> => {
          throw Error('timeout');
        }).interpret,
      )(q),
    ).rejects.toThrow();
    const restart = planningProvider(pool, { ...env, PLANNING_DAILY_REQUESTS: '9' }, send);
    await expect(defined(restart.interpret)(q)).rejects.toThrow('usage limit');
    expect(send).toHaveBeenCalledTimes(8);
    const record = (await db.query('SELECT * FROM provider_usage')).rows[0];
    expect(record.requests).toBe('9');
    expect(Number(record.reserved)).toBeGreaterThan(0);
    expect(JSON.stringify(record)).not.toContain('children');
    const evaluation = planningProvider(
      pool,
      { ...env, PLANNING_RUN_USD: '1' },
      async (): Promise<Response> => Response.json({ ...message([edit]), usage: undefined }),
      'eval-missing-usage',
    );
    await expect(defined(evaluation.interpret)(q)).rejects.toMatchObject({
      reason: 'invalid_response',
    });
    const run = await db.query('SELECT reserved FROM provider_usage WHERE scope=$1', [
      'eval-missing-usage',
    ]);
    expect(Number(run.rows[0].reserved)).toBeGreaterThan(0);
    const overLimit = planningProvider(
      pool,
      { ...env, PLANNING_DAILY_REQUESTS: '12', PLANNING_RUN_USD: '1' },
      async (): Promise<Response> =>
        Response.json({ ...message([edit]), usage: { input_tokens: 8193, output_tokens: 1 } }),
      'eval-over-limit',
    );
    await expect(defined(overLimit.interpret)(q)).rejects.toMatchObject({ reason: 'usage_limit' });
    const usage = await db.query(
      'SELECT requests,spent,reserved FROM provider_usage WHERE scope=$1',
      ['eval-over-limit'],
    );
    expect(usage.rows[0]).toEqual({ requests: '1', spent: '16391', reserved: '0' });
  }));

test('planning diagnostics identify the failure without exposing private data', async (): Promise<void> => {
  const logs: string[] = [];
  let missing = true;
  const pool = {
    connect: async (): Promise<unknown> => ({
      query: async (sql: string): Promise<{ rowCount: number }> => {
        if (missing && sql.includes('provider_usage'))
          throw Object.assign(Error('private database details'), { code: '42P01' });
        return { rowCount: 1 };
      },
      release(): void {},
    }),
  } as unknown as Pool;
  const send = vi
    .fn(async (_url: unknown, init?: RequestInit): Promise<Response> => {
      const signal = defined(init?.signal);
      signal.throwIfAborted();
      return new Promise<Response>((_, reject): void => {
        signal.addEventListener('abort', (): void => reject(signal.reason), { once: true });
      });
    })
    .mockResolvedValueOnce(new Response('private provider response', { status: 401 }));
  const app = buildApp({
    planning: planningProvider(pool, { ...env, PLANNING_TIMEOUT_MS: '50' }, send),
    check: async (): Promise<boolean> => true,
    sink: { write: (line): number => logs.push(line) },
  });
  try {
    expect((await app.inject('/health/ready')).json().planningTimeoutMs).toBe(50);
    for (const [attempt, expected] of [
      {
        event: 'planning.migration_missing',
        sqlState: '42P01',
        msg: expect.stringContaining('db:migrate'),
      },
      {
        event: 'planning.authentication_failed',
        providerStatus: 401,
        msg: expect.stringContaining('OPENAI_API_KEY'),
      },
      { event: 'planning.provider_timeout', timeoutMs: 50, elapsedMs: expect.any(Number) },
    ].entries()) {
      logs.length = 0;
      const res = await app.inject({
        method: 'POST',
        url: '/api/plan',
        headers: { origin: 'http://localhost:4200' },
        payload: { ...q, message: 'private family details' },
      });
      expect(res.statusCode).toBe(503);
      expect(res.json()).toEqual({ code: 'planning_unavailable' });
      expect(JSON.parse(defined(logs[0]))).toMatchObject({
        ...expected,
        reqId: res.headers['x-request-id'],
        level: 50,
      });
      expect(logs.join('')).not.toMatch(/private|synthetic-secret/);
      expect(send).toHaveBeenCalledTimes(attempt);
      missing = false;
    }
  } finally {
    await app.close();
  }
});
test('live edits keep independent facts, clarify disputed values and resume once', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    const pool = {
      connect: async (): Promise<{ query: typeof db.query; release(): void }> => ({
        query: db.query.bind(db),
        release(): void {},
      }),
    } as unknown as Pool;
    const logs: string[] = [];
    const edit = (
      field: string,
      value: string,
      quote: string,
      strength = 'preferred',
    ): { field: string; value: string; quote: string; strength: string } => ({
      field,
      value,
      quote,
      strength,
    });
    let edits = [
      edit('birthday', '', 'birthday'),
      edit('children', '6', 'five friends'),
      edit('ages', '7-10', 'aged 7-10'),
      edit('adults', '7', 'two adults'),
      edit('interest', 'painting', 'SHE LOVES PAINTING'),
      edit('food', 'outsideCake', "we'd like cake", 'required'),
    ];
    const send = vi.fn(async (_url: unknown, _init?: RequestInit): Promise<Response> =>
      Response.json({
        status: 'completed',
        output: [
          { type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ edits }) }] },
        ],
        usage: { input_tokens: 100, output_tokens: 40 },
      }),
    );
    const app = buildApp({
      planning: planningProvider(pool, { ...env, PLANNING_DAILY_REQUESTS: '65' }, send),
      check: async (): Promise<boolean> => true,
      sink: { write: (line): number => logs.push(line) },
    });
    const criteria = {
      location: { kind: 'city', placeId: 'fixture:bonn:city' },
      date: '2027-04-18',
      adultCount: 1,
    };
    const turn = async (message: string, pendingQuestion?: unknown): Promise<PlanResponse> => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/plan',
        headers: { origin: 'http://localhost:4200' },
        payload: {
          ...q,
          criteria,
          message,
          conversationVersion: 2,
          pendingQuestion,
          hasCurrentResults: true,
        },
      });
      expect(res.statusCode).toBe(200);
      const reply = planResponse.parse(res.json());
      Object.assign(criteria, reply.patch);
      return reply;
    };
    try {
      const first = await turn(
        'Birthday, five friends aged 7\u201310, two adults. She   loves painting. We\u2019d like cake.',
      );
      expect(first.patch).toMatchObject({
        occasion: 'birthday',
        childCount: 6,
        childAges: { min: 7, max: 10 },
        interests: [{ value: 'painting' }],
        food: { outsideCake: 'important' },
      });
      expect(first.patch).not.toHaveProperty('adultCount');
      expect(first.searchRequested).toBe(true);
      expect(first.reply).toContain('How many adults');
      expect(logs.join('')).toContain('numeric_evidence_mismatch');
      expect(logs.join('')).not.toMatch(/five friends|two adults|painting|synthetic-secret/);
      edits = [edit('date', '2027-04-19', 'next weekend'), edit('adults', '2', 'two adults')];
      const hold = await turn('Two adults next weekend');
      expect(hold.patch).toEqual({ adultCount: 2 });
      expect(hold.searchRequested).toBe(false);
      expect(hold.pendingQuestion).toMatchObject({ kind: 'resolve', missing: ['date'] });
      expect(hold.reply).toContain('exact date');
      edits = [edit('date', '2027-04-07', 'tomorrow')];
      expect(await turn('Tomorrow', hold.pendingQuestion)).toMatchObject({
        patch: { date: '2027-04-02' },
        searchRequested: true,
      });
      edits = [
        edit('children', '5', '5 children'),
        edit('budget', '900@total', 'maximum 200 euros total', 'required'),
        edit('interest', 'robotics', 'invented quote'),
      ];
      const cap = await turn('15 children, maximum 200 euros total');
      expect(cap.patch).toEqual({});
      expect(cap.pendingQuestion).toMatchObject({ missing: ['budget'] });
      expect(cap.searchRequested).toBe(false);
      expect(logs.join('')).toContain('quote_mismatch');
      edits = [edit('children', '5', '5 kids'), edit('children', '7', '7 kids')];
      const conflict = await turn('5 kids or 7 kids');
      expect(conflict.patch).toEqual({});
      expect(conflict.reply).toContain('How many children');
      expect(send).toHaveBeenCalledTimes(5);
      edits = [edit('compare', 'overall@first two', 'Compare the first two')];
      const pending = { kind: 'groupBudget' };
      expect(await turn('Compare the first two', pending)).toMatchObject({
        comparison: { focus: 'overall', references: ['first two'] },
        pendingQuestion: pending,
        patch: {},
        searchRequested: false,
      });
      edits = [edit('compare', 'overall@forged', 'Compare the first two')];
      expect(await turn('Compare the first two')).not.toHaveProperty('comparison');
      // A context echo is not evidence that the parent is changing an established fact.
      const refinement = 'she likes to solve problems';
      edits = [
        edit('birthday', '', 'birthday'),
        edit('children', '6', refinement),
        edit('date', '2027-04-02', '2027-04-02'),
        edit('description', 'solve problems', refinement),
      ];
      const refined = await turn(refinement);
      expect(refined.pendingQuestion).toBeUndefined();
      expect(refined.searchRequested).toBe(true);
      expect(refined.reply).not.toMatch(/birthday|how many|which exact date/i);
      expect(refined.patch).toEqual({
        interests: [
          { value: 'painting', strength: 'preferred' },
          { value: 'puzzles', strength: 'preferred' },
        ],
      });
      edits = [
        edit('interest', 'origami', 'origami'),
        edit('interest', 'Japanese calligraphy', 'Japanese calligraphy'),
        edit('interest', 'scuba diving', 'origami'),
      ];
      const hobby = await turn('She likes origami and Japanese calligraphy');
      expect(hobby.patch.interests?.map((i): string => i.value)).toEqual([
        'painting',
        'puzzles',
        'origami',
        'Japanese calligraphy',
      ]);
      expect(hobby.patch.activityDescription).toBeUndefined();
      const family =
        'Our daughter turns 11 in 2 weeks on Friday and she wants to selebrate it with 3 Friends (all Girls from her class) and a smaller sister aged 7.';
      edits = [
        edit('birthday', '', 'turns 11'),
        edit('turning', '11', 'turns 11'),
        edit('children', '5', family),
        edit('ages', '11,7', family),
        edit('date', '2027-04-24', 'in 2 weeks on Friday'),
      ];
      const siblings = await turn(family);
      expect(siblings.patch).toEqual({ birthdayChildAge: 11, childAges: null });
      expect(siblings.suggestions).toEqual({
        childCount: 5,
        childAges: { min: 7, max: 11 },
        date: '2027-04-16',
      });
      expect(siblings.searchRequested).toBe(false);
      expect(siblings.reply).not.toContain('How many children');
      expect(siblings.reply).toContain('counted 5');
      edits = [edit('children', '4', '3 Friends')];
      expect((await turn(family)).patch).not.toHaveProperty('childCount');
      edits = [edit('children', '4', '4 children in total including 3 friends')];
      expect((await turn('4 children in total including 3 friends')).patch).toMatchObject({
        childCount: 4,
      });
      const twins = 'Our twins are inviting four friends';
      edits = [edit('children', '5', 'four friends')];
      expect((await turn(twins)).patch).toEqual({});
      edits = [edit('children', '6', twins)];
      expect((await turn(twins)).patch).toEqual({ childCount: 6 });
      edits = [edit('children', '12', '12 children invited')];
      const uncertain = await turn('12 children invited, seven confirmed');
      expect(uncertain.patch).toEqual({});
      expect(uncertain.reply).toContain('How many children');
      edits = [edit('budget', '250@total', 'maximum €250 total', 'required')];
      await turn('maximum €250 total');
      edits = [edit('clear', 'budget', 'Remove painting')];
      expect((await turn('Remove painting')).patch).toEqual({});
      edits = [edit('budget', '300@total', '€300 total')];
      expect((await turn('Change to €300 total')).patch.budget).toMatchObject({
        amountMinor: 30000,
        strength: 'required',
      });
      edits = [edit('food', 'outsideCake', 'bring a cake')];
      const question = await turn('Can we bring a cake?');
      expect(question.patch).toEqual({});
      expect(question.searchRequested).toBe(false);
      expect(question.question?.field).toBe('cake');
      edits = [
        edit('interest', 'pottery', 'pottery'),
        edit('unsupported', '', 'wheelchair access'),
      ];
      const access = await turn('We like pottery and need wheelchair access');
      expect(access.reply).toMatch(/wheelchair access/i);
      expect(access.searchRequested).toBe(false);
      expect(access.pendingQuestion?.kind).toBe('resolve');

      Object.assign(criteria, { childCount: 4, adultCount: 1 });
      edits = [edit('children', '6', 'sechs Kinder'), edit('adults', '2', 'zwei Erwachsene')];
      expect((await turn('Sechs Kinder und zwei Erwachsene')).patch).toEqual({
        childCount: 6,
        adultCount: 2,
      });
      edits = [edit('children', '7', 'sieben Kinder'), edit('adults', '0', 'keine Erwachsenen')];
      expect((await turn('Sieben Kinder and keine Erwachsenen')).patch).toEqual({
        childCount: 7,
        adultCount: 0,
      });
      edits = [edit('budget', '25.50@perChild', 'Höchstens 25,50 Euro pro Kind', 'required')];
      expect((await turn('Höchstens 25,50 Euro pro Kind')).patch.budget).toEqual({
        amountMinor: 2550,
        basis: 'perChild',
        strength: 'required',
      });
      edits = [edit('budget', '30@total', 'maximal 30 Euro pro Kind', 'required')];
      expect((await turn('maximal 30 Euro pro Kind')).patch).toEqual({});
      edits = [edit('start', '1530', 'um 15:30 Uhr'), edit('duration', '120', 'zwei Stunden')];
      expect((await turn('um 15:30 Uhr für zwei Stunden')).patch).toMatchObject({
        preferredTime: { value: { earliest: '15:30' } },
        durationMinutes: { value: { min: 120 } },
      });
      edits = [edit('interest', 'Malen', 'Malen')];
      expect((await turn('Sie mag Malen')).patch.interests).toContainEqual({
        value: 'Malen',
        strength: 'preferred',
      });
      edits = [edit('clear', 'interest:Malen', 'Malen bitte nicht entfernen')];
      expect((await turn('Malen bitte nicht entfernen')).patch).toEqual({});
      edits = [edit('clear', 'interest:Malen', 'Malen bitte entfernen')];
      expect(
        (await turn('Malen bitte entfernen')).patch.interests?.map((w): string => w.value),
      ).not.toContain('Malen');
      edits = [edit('interest', 'Klettern', 'Klettern')];
      expect((await turn('Kein Klettern')).patch).toEqual({});
      edits = [edit('food', 'outsideDrinks', 'eigene Getränke')];
      expect((await turn('Wir möchten eigene Getränke mitbringen')).patch.food?.outsideDrinks).toBe(
        'preferred',
      );
      edits = [edit('food', 'outsideCake', 'Kuchen')];
      expect((await turn('Dürfen wir Kuchen mitbringen?')).question?.field).toBe('cake');
      expect((await turn('Kein Kuchen')).patch).toEqual({});
      edits = [edit('date', 'tomorrow', 'Morgen')];
      expect((await turn('Lieber am Morgen')).patch).toEqual({});
      Object.assign(criteria, { adultCount: 1 });
      const familyNumbers = 'Only five children, no adults';
      edits = [edit('adults', '5', familyNumbers), edit('children', '5', 'five children')];
      expect((await turn(familyNumbers)).patch).toEqual({ childCount: 5 });
      edits = [edit('adults', '0', familyNumbers)];
      expect((await turn(familyNumbers)).patch).toEqual({ adultCount: 0 });
      const amounts = 'Höchstens 20 € pro Kind für sechs Kinder';
      edits = [edit('budget', '6@perChild', amounts, 'required')];
      expect((await turn(amounts)).patch).toEqual({});
      edits = [edit('budget', '20@perChild', amounts, 'required')];
      expect((await turn(amounts)).patch.budget).toMatchObject({ amountMinor: 2000 });
      const compound = 'Two adults, maximum €25 per child, six children';
      edits = [
        edit('adults', '2', compound),
        edit('budget', '25@perChild', compound, 'required'),
        edit('children', '6', compound),
      ];
      expect((await turn(compound)).patch).toMatchObject({
        adultCount: 2,
        childCount: 6,
        budget: { amountMinor: 2500 },
      });
      Object.assign(criteria, { birthdayChildAge: 9, childAges: null, durationMinutes: null });
      const timing = 'Four adults, children aged 7 to 10, start at 4 pm for two hours';
      edits = [
        edit('start', '1600', timing),
        edit('duration', '240', timing),
        edit('ages', '4-10', timing),
      ];
      const timed = await turn(timing);
      expect(timed.patch).toEqual({
        preferredTime: { value: { earliest: '16:00', latest: '16:00' }, strength: 'preferred' },
      });
      edits = [edit('ages', '7-10', timing), edit('duration', '120', timing)];
      expect((await turn(timing)).patch).toEqual({
        childAges: { min: 7, max: 10 },
        durationMinutes: { value: { min: 120, max: 120 }, strength: 'preferred' },
      });
      for (const sentence of [
        'Our twins invite four friends',
        'Unsere Zwillinge laden vier Freunde ein',
        'Wir feiern mit unseren Zwillingen und vier Freunden',
        'Our birthday child plus three friends and two sisters',
      ]) {
        Object.assign(criteria, { childCount: 3 });
        edits = [edit('children', '5', sentence)];
        expect((await turn(sentence)).patch).toEqual({});
        edits = [edit('children', '6', sentence)];
        const recorded = await interpret(
          planRequest.parse({ ...q, criteria, message: sentence, conversationVersion: 2 }),
          async (): Promise<never> => {
            throw Error('unexpected lookup');
          },
        );
        const live = await turn(sentence);
        expect(live).toEqual(recorded);
        expect(live.patch.childCount ?? live.suggestions?.childCount).toBe(6);
        expect(live.searchRequested).toBe(live.patch.childCount === 6);
        if (!sentence.includes('sisters')) expect(live.reply).toContain('2 birthday children');
      }
      const german = 'Was kostet das dritte Angebot?';
      edits = [edit('question', 'price@das dritte Angebot', german)];
      expect((await turn(german)).question).toEqual({
        field: 'price',
        reference: 'das dritte Angebot',
      });
      const calls = send.mock.calls.length;
      Object.assign(criteria, {
        interests: [{ value: 'Japanese calligraphy' }, { value: 'marine biology' }],
      });
      expect(
        (await turn('Replace the first interest with pottery')).patch.interests?.[0]?.value,
      ).toBe('pottery');
      expect(send.mock.calls).toHaveLength(calls);
      await turn(german);
      const body = String(defined(send.mock.calls.at(-1))[1]?.body);
      Object.assign(criteria, { interests: [] });
      await turn(german);
      expect(body).toEqual(String(defined(send.mock.calls.at(-1))[1]?.body));
      expect(body).not.toContain('marine biology');
    } finally {
      await app.close();
    }
  }));
