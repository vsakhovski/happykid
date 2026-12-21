import { defined } from '@happykid/shared/defined';
import { planRequest } from '@happykid/shared/planning';
import type { Pool } from 'pg';
import { expect, test, vi } from 'vitest';

import { planningProvider } from '../../apps/api/src/planning/live.js';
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
    expect(await live(q)).toEqual([edit]);
    const { schema } = JSON.parse(String(defined(send.mock.calls[0])[1]?.body)).text.format;
    expect(schema).toMatchObject({
      type: 'object',
      additionalProperties: false,
      required: ['edits'],
    });
    expect(schema).not.toHaveProperty('$schema');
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
      { status: 'incomplete' },
      message([{ ...edit, quote: 'someone else' }]),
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
  }));
