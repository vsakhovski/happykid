import { defined } from '@happykid/shared/defined';
import { planRequest, planResponseV3 } from '@happykid/shared/planning';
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
    const edit = {
      field: 'children',
      value: 5,
      tentative: false,
      quote: '5 children',
      strength: 'preferred',
    };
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
    expect(JSON.parse(submitted)).toMatchObject({ interestCount: 2, food: ['outsideCake'] });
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
      required: ['field', 'value', 'quote', 'strength', 'tentative'],
      properties: {
        field: { enum: expect.arrayContaining(['children']) },
        quote: { type: 'string' },
      },
    });
    for (data of [
      message([{ ...edit, value: '7' }]),
      message([{ ...edit, value: -1 }]),
      message([{ ...edit, value: 0 }]),
      message([{ ...edit, quote: 'someone else' }]),
    ]) {
      const reject = vi.fn();
      expect((await interpret(q, vi.fn(), live, undefined, reject)).patch).toEqual({});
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

test('v3 routes fake structured output through shared guards with one call and safe errors', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    const pool = {
      connect: async (): Promise<{ query: typeof db.query; release(): void }> => ({
        query: db.query.bind(db),
        release(): void {},
      }),
    } as unknown as Pool;
    let edits: unknown[] = [];
    const send = vi.fn(async (): Promise<Response> =>
      Response.json({
        status: 'completed',
        output: [
          { type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ edits }) }] },
        ],
        usage: { input_tokens: 100, output_tokens: 30 },
      }),
    );
    const app = buildApp({
      planning: planningProvider(pool, { ...env, PLANNING_DAILY_REQUESTS: '3' }, send),
      today: (): string => '2027-04-01',
      check: async (): Promise<boolean> => true,
    });
    const turn = (message: string, conversationVersion = 3): ReturnType<typeof app.inject> =>
      app.inject({
        method: 'POST',
        url: '/api/plan',
        headers: { origin: 'http://localhost:4200' },
        payload: { ...q, message, conversationVersion, criteria: { date: '2027-04-02' } },
      });
    try {
      expect((await turn('test', 4)).statusCode).toBe(400);
      expect((await turn('x'.repeat(2001))).json()).toEqual({ code: 'input_limit' });
      expect(send).not.toHaveBeenCalled();
      const quote = 'Anything but painting would be fine';
      edits = [
        { field: 'exclude', value: 'painting', quote, strength: 'required', tentative: false },
      ];
      expect(planResponseV3.parse((await turn(quote)).json()).patch).toEqual({
        excludedInterests: ['painting'],
      });
      const message = 'We definitely cannot come tomorrow.';
      edits = [
        {
          field: 'unavailableDate',
          value: { anchor: 'today', days: 1, weekday: null },
          strength: 'required',
          quote: message,
          tentative: false,
        },
      ];
      expect(planResponseV3.parse((await turn(message)).json())).toMatchObject({
        unavailableDates: ['2027-04-02'],
        patch: { date: null },
      });
      edits = [
        {
          field: 'children',
          value: 6,
          quote: 'six children',
          strength: 'preferred',
          tentative: false,
        },
        { field: 'adults', value: 2, quote: 'wrong', strength: 'preferred', tentative: false },
      ];
      expect(planResponseV3.parse((await turn('six children')).json()).patch).toEqual({
        childCount: 6,
      });
      expect((await turn('test')).json()).toEqual({ code: 'usage_limit' });
      expect(send).toHaveBeenCalledTimes(3);
    } finally {
      await app.close();
    }
  }));
