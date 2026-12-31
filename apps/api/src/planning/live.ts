import { randomUUID } from 'node:crypto';

import { defaultPlanningTimeoutMs, planningTimeoutMs } from '@happykid/shared';
import { metrics } from '@opentelemetry/api';
import type { Pool } from 'pg';
import { z } from 'zod';

import { planningPrompt } from './prompt.js';
import { type Interpreter, type Observations, observations } from './recordings.js';

const hints = {
  configuration_invalid:
    'check PLANNING_MODE, OPENAI_API_KEY, PLANNING_MODEL, PLANNING_TIMEOUT_MS, token limits, rates and daily limits',
  migration_missing:
    'provider_usage table missing | run npm.cmd run db:migrate against the api database',
  database_error:
    'usage accounting failed | check database connectivity and provider_usage permissions',
  usage_limit: 'usage limit reached | check reserved spend, daily request and spending limits',
  input_limit:
    'request exceeds input allowance | shorten the message or check PLANNING_MAX_INPUT_TOKENS',
  provider_error: 'provider rejected request | check provider status and model configuration',
  authentication_failed:
    'provider authentication failed | check OPENAI_API_KEY and restart the api',
  access_denied: 'provider denied access | check project and model permissions',
  rate_limited: 'provider limit reached | check provider quota and rate limits',
  model_unavailable: 'provider resource missing | check PLANNING_MODEL and model access',
  provider_timeout: 'provider deadline exceeded | check connectivity and provider latency',
  connection_failed: 'provider connection failed | check network connectivity',
  invalid_response:
    'provider output failed validation | check structured output support and output limits',
};

/**
 * Carries only predefined diagnostics across the provider boundary.
 *
 * @example
 * `throw new PlanningFailure('usage_limit');`
 */
export class PlanningFailure extends Error {
  constructor(
    readonly reason: keyof typeof hints,
    readonly providerStatus?: number,
    readonly timing?: { timeoutMs: number; elapsedMs: number },
  ) {
    super(hints[reason]);
  }
}

const meter = metrics.getMeter('planning');
const elapsed = meter.createHistogram('planning.duration', { unit: 's' });
const usage = meter.createCounter('planning.tokens');

const planningOutput = z.strictObject({ edits: observations });

// Keep size limits in local validation and preserve the provider's existing schema subset.
const { $schema: _dialect, ...schema } = z.toJSONSchema(planningOutput, {
  override({ jsonSchema }): void {
    // Zod still checks safe integer bounds locally.
    delete jsonSchema.minimum;
    delete jsonSchema.maximum;
    delete jsonSchema.default;
    delete jsonSchema.minLength;
    delete jsonSchema.maxLength;
    delete jsonSchema.maxItems;
  },
});
export { schema as planningSchema };

/**
 * Select the interpreter and enforce live usage caps.
 *
 * @param db - Database query service.
 * @param env - Server environment settings.
 * @param transport - HTTP transport for model requests.
 * @param run - Optional evaluation budget scope.
 * @returns Active mode and optional live interpreter.
 */
export function planningProvider(
  db: Pool,
  env = process.env,
  transport = fetch,
  run?: string,
):
  | { mode: 'fixture'; interpret?: undefined }
  | { mode: 'live' | 'unavailable'; interpret: Interpreter; timeoutMs?: number } {
  const offline = env.CI || env.NODE_ENV === 'test' || process.argv.includes('--offline');
  if (offline || !env.PLANNING_MODE?.trim() || env.PLANNING_MODE === 'fixture')
    return { mode: 'fixture' as const };
  const key = env.OPENAI_API_KEY,
    model = env.PLANNING_MODEL;
  const input = Number(env.PLANNING_MAX_INPUT_TOKENS),
    output = Number(env.PLANNING_MAX_OUTPUT_TOKENS);
  const rateIn = Number(env.PLANNING_INPUT_USD_PER_MILLION),
    rateOut = Number(env.PLANNING_OUTPUT_USD_PER_MILLION);
  const limit = Number(env.PLANNING_DAILY_REQUESTS),
    daily = Number(env.PLANNING_DAILY_USD) * 1e6;
  const runLimit = Number(env.PLANNING_RUN_USD) * 1e6;
  const reserve = Math.ceil(input * rateIn + output * rateOut);
  const timeout = planningTimeoutMs.safeParse(
    Number(env.PLANNING_TIMEOUT_MS ?? defaultPlanningTimeoutMs),
  );
  const unavailable: Interpreter = async (): Promise<never> => {
    throw new PlanningFailure('configuration_invalid');
  };
  if (
    env.PLANNING_MODE !== 'live' ||
    !timeout.success ||
    !model ||
    !key ||
    ![rateIn, rateOut].every((v): boolean => Number.isFinite(v) && v > 0) ||
    ![input, output, limit, daily, reserve, ...(run ? [runLimit] : [])].every(
      (v): boolean => Number.isSafeInteger(v) && v > 0,
    )
  )
    return { mode: 'unavailable' as const, interpret: unavailable };
  const timeoutMs = timeout.data;
  const messagesOnly = process.argv.includes('--debug-openai-messages');
  const debug =
    !run &&
    env.NODE_ENV !== 'production' &&
    process.stderr.isTTY &&
    (messagesOnly || process.argv.includes('--debug-openai'));
  if (debug)
    process.stderr.write(
      'OpenAI inspection enabled for this session. Use fictional messages only.\n',
    );

  // Keep payloads out of normal logs, trace exporters and redirected output.
  const secret = key;
  function inspect(id: string, direction: 'request' | 'response', payload: unknown): void {
    const text = JSON.stringify(
      payload,
      (field, value: unknown): unknown => {
        if (typeof value === 'string' && ['input', 'text', 'body'].includes(field)) {
          try {
            return JSON.parse(value);
          } catch {
            return value;
          }
        }
        return value;
      },
      2,
    )
      .replaceAll(secret, '[redacted]')
      .replace(/sk-[\w-]{8,}/g, '[redacted]');
    process.stderr.write(`\n[OpenAI ${direction} ${id}]\n${text}\n`);
  }

  async function account(
    day: string,
    actual?: { tokensIn: number; tokensOut: number },
  ): Promise<void> {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      for (const [scope, max] of [
        [day, daily],
        ...(run ? [[run, runLimit] as const] : []),
      ] as const) {
        if (!actual) {
          await client.query(
            'INSERT INTO provider_usage(scope) VALUES ($1) ON CONFLICT DO NOTHING',
            [scope],
          );
          const r = await client.query(
            'UPDATE provider_usage SET requests=requests+1,reserved=reserved+$2 WHERE scope=$1 AND requests<$3 AND spent+reserved+$2<=$4',
            [scope, reserve, limit, max],
          );
          if (!r.rowCount) throw new PlanningFailure('usage_limit');
        } else {
          const { tokensIn, tokensOut } = actual;
          await client.query(
            'UPDATE provider_usage SET reserved=reserved-$2,spent=spent+$3,input_tokens=input_tokens+$4,output_tokens=output_tokens+$5 WHERE scope=$1',
            [
              scope,
              reserve,
              Math.ceil(tokensIn * rateIn + tokensOut * rateOut),
              tokensIn,
              tokensOut,
            ],
          );
        }
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }
  const interpret: Interpreter = async (
    q,
    _reject,
    today = '2027-04-01',
    observe,
  ): Promise<Observations> => {
    const day = new Date().toISOString().slice(0, 10),
      start = performance.now();
    let outcome = 'failure';
    let providerStart = 0;
    let deadline: AbortSignal | undefined;
    let stage: 'accounting' | 'provider' | 'validation' = 'validation';
    try {
      const { occasion, date, childCount, adultCount, budget } = q.criteria;
      const body = JSON.stringify({
        model,
        store: false,
        instructions: planningPrompt,
        max_output_tokens: output,
        input: JSON.stringify({
          today,
          occasion,
          date,
          childCount,
          adultCount,
          budgetBasis: budget?.basis,
          interestCount: q.criteria.interests.length,
          food: Object.keys(q.criteria.food ?? {}),
          adultPlan: q.criteria.adultPlan?.value,
          preferredTime: q.criteria.preferredTime?.value,
          durationMinutes: q.criteria.durationMinutes?.value,
          pending:
            q.pendingQuestion?.kind === 'resolve'
              ? {
                  kind: q.pendingQuestion.kind,
                  missing: q.pendingQuestion.missing,
                  intent: q.pendingQuestion.intent,
                  places: q.pendingQuestion.places?.map(({ label, parentLabel }): string =>
                    [label, parentLabel].filter(Boolean).join(', '),
                  ),
                }
              : q.pendingQuestion,
          actions: q.actions,
          message: q.message,
        }),
        text: { format: { type: 'json_schema', name: 'planning', strict: true, schema } },
      });
      if (Buffer.byteLength(body) + 512 > input) throw new PlanningFailure('input_limit');
      stage = 'accounting';
      await account(day);
      const debugId = debug ? randomUUID() : undefined;
      if (debugId)
        inspect(
          debugId,
          'request',
          messagesOnly
            ? { message: q.message }
            : {
                method: 'POST',
                path: '/v1/responses',
                body: JSON.parse(body),
              },
        );
      stage = 'provider';
      providerStart = performance.now();
      deadline = AbortSignal.timeout(timeoutMs);
      const response = await transport('https://api.openai.com/v1/responses', {
        method: 'POST',
        redirect: 'error',
        signal: deadline,
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body,
      });
      if (!response.ok || !response.body) {
        if (debugId) inspect(debugId, 'response', { status: response.status });
        const reasons: Record<number, keyof typeof hints> = {
          401: 'authentication_failed',
          403: 'access_denied',
          404: 'model_unavailable',
          429: 'rate_limited',
        };
        throw new PlanningFailure(reasons[response.status] ?? 'provider_error', response.status);
      }
      const reader = response.body.getReader(),
        chunks: Uint8Array[] = [];
      let size = 0;
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        if ((size += chunk.value.length) > 131072) {
          await reader.cancel();
          throw new PlanningFailure('invalid_response');
        }
        chunks.push(chunk.value);
      }
      stage = 'validation';
      const raw = Buffer.concat(chunks).toString();
      const data = JSON.parse(raw);
      if (debugId && !messagesOnly)
        inspect(debugId, 'response', { status: response.status, body: data });
      const tokensIn = data.usage?.input_tokens,
        tokensOut = data.usage?.output_tokens;
      if ([tokensIn, tokensOut].every((v): boolean => Number.isSafeInteger(v) && v >= 0)) {
        stage = 'accounting';
        await account(day, { tokensIn, tokensOut });
        stage = 'validation';
        if (run && (tokensIn > input || tokensOut > output))
          throw new PlanningFailure('usage_limit');
        usage.add(tokensIn + tokensOut);
      } else if (run) {
        // Keep the reservation and stop the evaluation before another paid turn.
        throw new PlanningFailure('invalid_response');
      }
      const parts = data.output
        ?.filter((x: { type: string }): boolean => x.type === 'message')
        .flatMap((x: { content: unknown[] }): unknown[] => x.content);
      if (debugId && messagesOnly) {
        inspect(debugId, 'response', {
          content:
            parts?.map((part: { type: string; text?: string; refusal?: string }): unknown => {
              if (part?.type === 'output_text') return { text: part.text };
              if (part?.type === 'refusal') return { refusal: part.refusal };
              return null;
            }) ?? [],
        });
      }
      if (data.status !== 'completed' || parts?.length !== 1 || parts[0].type !== 'output_text')
        throw Error('invalid response');
      const { edits: result } = planningOutput.parse(JSON.parse(parts[0].text));
      // Score synthetic extraction before evidence and policy checks on this same attempt.
      observe?.(result);
      outcome = 'success';
      return result;
    } catch (error) {
      if (error instanceof PlanningFailure) throw error;
      if (stage === 'accounting') {
        const missing = error instanceof Error && 'code' in error && error.code === '42P01';
        throw new PlanningFailure(missing ? 'migration_missing' : 'database_error');
      }
      if (stage === 'provider') {
        throw new PlanningFailure(
          deadline?.aborted || (error instanceof Error && error.name === 'TimeoutError')
            ? 'provider_timeout'
            : 'connection_failed',
          undefined,
          { timeoutMs, elapsedMs: Math.round(performance.now() - providerStart) },
        );
      }
      throw new PlanningFailure('invalid_response');
    } finally {
      elapsed.record((performance.now() - start) / 1000, { outcome });
    }
  };
  return { mode: 'live' as const, interpret, timeoutMs };
}
