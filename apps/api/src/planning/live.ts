import { randomUUID } from 'node:crypto';

import { defaultPlanningTimeoutMs, planningTimeoutMs } from '@happykid/shared';
import { interests } from '@happykid/shared/criteria';
import { defined } from '@happykid/shared/defined';
import { metrics } from '@opentelemetry/api';
import type { Pool } from 'pg';
import { z } from 'zod';

import { evidence, numberWords } from './language.js';
import { planningPrompt } from './prompt.js';
import {
  containsQuote,
  type Interpreter,
  normalize,
  type Observations,
  observations,
  type RejectionReason,
} from './recordings.js';
import { attendanceTotal } from './suggestions.js';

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

function numericText(text: string): string {
  const ordinals =
    'zeroth first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth'.split(
      ' ',
    );
  return numberWords(
    text
      .replace(/[a-z]+/g, (w): string => (ordinals.includes(w) ? String(ordinals.indexOf(w)) : w))
      .replace(/\b(no|none)\b/g, '0')
      .replace(/\b(both|couple)\b/g, '2')
      .replace(/\bdozen\b/g, '12'),
  );
}

// Test the whole turn as well as the quote. A short quote can omit a conflicting unit.
function matchesQuantity(
  full: string,
  pattern: RegExp,
  expected: number,
  unambiguous: boolean,
): boolean {
  const amounts = [...full.matchAll(pattern)].map((match): number =>
    Number((match[1] ?? match[2] ?? '').replace(',', '.')),
  );
  return amounts.length ? amounts.every((n): boolean => n === expected) : unambiguous;
}

function supported(edit: Observations[number], birthday: boolean, message = edit.quote): boolean {
  const { quote, field, value } = edit;
  const original = normalize(quote);
  const text = evidence(original);
  if (!text) return false;
  const numbers = numericText(text);
  const full = numericText(evidence(normalize(message)));
  const values = (numbers.match(/\d+(?:[.,]\d{1,2})?/g) ?? []).map((x): number =>
    Number(x.replace(',', '.')),
  );
  const basisWords: Record<string, RegExp> = {
    total: /\b(total|group|everyone|overall|altogether|whole|entire|all of us|in all)\b/,
    perChild: /\b(per|each|a|for every) (child|kid)\b/,
    perParticipant: /\b(per|each|a|for every) (person|participant|guest|head)\b/,
  };
  if (field === 'basis') return Object.hasOwn(basisWords, value) && !!basisWords[value]?.test(text);
  if (field === 'budget') {
    const [amount, unit, ...extra] = value.split('@');
    const expected = Number(amount?.replace(',', '.'));
    const priced = /€\s*(\d+(?:[.,]\d{1,2})?)|\b(\d+(?:[.,]\d{1,2})?)\s*(?:€|euros?\b|eur\b)/g;
    if (
      !matchesQuantity(
        full,
        priced,
        expected,
        values.length === 1 && !/\b\d+ (?:children|adults?|kids?|hours?|minutes?)\b/.test(numbers),
      )
    )
      return false;
    if (
      (basisWords.perChild?.test(full) && unit !== 'perChild') ||
      (basisWords.perParticipant?.test(full) && unit !== 'perParticipant')
    )
      return false;
    return (
      !extra.length &&
      /^\d+([.,]\d{1,2})?$/.test(defined(amount)) &&
      Number.isSafeInteger(Math.round(Number(defined(amount).replace(',', '.')) * 100)) &&
      (!unit || (Object.hasOwn(basisWords, unit) && !!basisWords[unit]?.test(text))) &&
      values.includes(Number(defined(amount).replace(',', '.'))) &&
      (/[€]|\b(eur|euros?|budget|spend|cost|price|limit|maximum|max|cap|afford)\b/.test(text) ||
        /^\d+([.,]\d+)?$/.test(text))
    );
  }
  if (field === 'composition')
    return ['boys', 'girls', 'mixed'].includes(value) && text.includes(value);
  if (field === 'groupActivity')
    return /\b(activit(?:y|ies)|outing|trip|visit|family|day out|workshop|class|excursion|group|get-together)\b/.test(
      text,
    );
  if (field === 'duration')
    return (
      Number.isInteger(Number(value)) &&
      Number(value) > 0 &&
      Number(value) <= 2147483647 &&
      [...numbers.matchAll(/\b(\d+(?:[.,]\d+)?)\s*[- ]?\s*(minutes?|mins?|hours?|hrs?)\b/g)].some(
        (m): boolean =>
          Number(m[1]?.replace(',', '.')) * (m[2]?.startsWith('h') ? 60 : 1) === Number(value),
      )
    );
  if (field === 'start') {
    const clock = numbers.match(/\b(\d{1,2})(?:[:.](\d\d))?\s*uhr\b/);
    if (clock) return value === defined(clock[1]).padStart(2, '0') + (clock[2] ?? '00');
    const m =
      numbers.match(/\b(\d{1,2})(?::?(\d\d))?\s*(am|pm)\b/) ??
      numbers.match(/\b(\d{1,2}):(\d\d)\b/) ??
      numbers.match(/^(?:at |start at |um )?(\d{1,2})(\d\d)?$/);
    if (!m) return false;
    const hour = m[3] ? (Number(m[1]) % 12) + (m[3] === 'pm' ? 12 : 0) : Number(m[1]);
    return value === String(hour).padStart(2, '0') + (m[2] ?? '00');
  }
  if (field === 'adultPlan')
    return (
      ['together', 'someSeparate', 'allSeparate'].includes(value) &&
      /\b(adults?|parents?|we|us|together|separately|drop[- ]?off)\b/.test(text)
    );
  if (['turning', 'children', 'adults'].includes(field)) {
    if (
      !/^\d+$/.test(value) ||
      Number(value) > (field === 'turning' ? 32767 : 2147483646) ||
      (field === 'children' && Number(value) === 0)
    )
      return false;
    if (/\b(maybe|roughly|probably|approximately|about|between|or)\b/.test(text)) return false;
    // Check an inferred total without rewriting it. A short quote can omit a sibling.
    if (field === 'children') {
      const expected = attendanceTotal(message, birthday);
      if (expected !== undefined)
        return expected === Number(value) && /\b(children|kids?|friends?|classmates?)\b/.test(text);
    }
    if (
      field === 'adults' &&
      !/\b(adults?|parents?|grown[- ]?ups?|supervisors?|both of us|mum|dad)\b/.test(text)
    )
      return false;
    if (
      field === 'children' &&
      !/\b(children|child|kids?|boys?|girls?|son|daughter|little ones?|youngsters?|young|year[- ]olds?)\b/.test(
        text,
      )
    )
      return false;
    if (
      field === 'adults' &&
      !matchesQuantity(
        full,
        /\b(\d+)\s+(?:adults?|parents?|grown[- ]?ups?|supervisors?)\b|\badults?\s*[:=]\s*(\d+)/g,
        Number(value),
        values.length === 1,
      )
    )
      return false;
    if (
      field === 'turning' &&
      (!/birthday|turn|year|aged?|son|daughter/.test(text) ||
        !matchesQuantity(
          full,
          /\b(?:turns?|turning)\s+(\d+)\b|\b(\d+)\s+(?:birthday|years? old)\b/g,
          Number(value),
          values.length === 1,
        ))
    )
      return false;
    return (
      /^\d+$/.test(value) &&
      (values.includes(Number(value)) || (value === '1' && /\b(just|only|alone)\b/.test(text)))
    );
  }
  if (field === 'ages') {
    const ages = full.replace(
      /\b\d{4}-\d\d-\d\d\b|\b\d{1,2}:\d\d\b|\b\d+(?:[.,]\d+)?\s*(?:children|adults?|kids?|minutes?|hours?|euros?|eur|am|pm|uhr)\b|€\s*\d+(?:[.,]\d+)?/g,
      '',
    );
    return (
      /^(?:\d+(?:-\d+)?|\d+(?:,\s*\d+)+)$/.test(value) &&
      value
        .split(/[,-]/)
        .every(
          (age): boolean =>
            Number(age) <= 32767 &&
            !!numbers.match(/\d+/g)?.includes(age.trim()) &&
            !!ages.match(/\d+/g)?.includes(age.trim()),
        )
    );
  }
  if (field === 'location') return containsQuote(quote, value);
  if (field === 'date') {
    if (original.includes('morgen') && /\bam morgen\b/.test(normalize(message))) return false;
    if (original === normalize(value)) return true;
    if (/^\d{4}-\d\d-\d\d$/.test(value) && /^\d{1,2}\.\s*\d{1,2}\.\s*\d{4}$/.test(original)) {
      edit.value = original;
      return true;
    }
    const relative = text.match(/\b(today|tomorrow|this sunday)\b/g);
    if (relative?.length === 1 && !/\b(or|not|after|before)\b/.test(text)) {
      edit.value = defined(relative[0]);
      return true;
    }
    if (relative) return false;
    if (!/^\d{4}-\d\d-\d\d$/.test(value)) return original.includes(normalize(value));
    if (/\b\d{1,2}\/\d{1,2}\b/.test(text)) return false;
    const [year, month, day] = value.split('-').map(Number);
    return (
      text.includes(value) ||
      (values.includes(defined(year)) &&
        values.includes(defined(day)) &&
        text.includes(
          'january february march april may june july august september october november december'
            .split(' ')
            [defined(month) - 1]?.slice(0, 3) ?? 'invalid',
        ))
    );
  }
  if (field === 'birthday') return /\b(birthday|b[ -]?day|turning|turns)\b/.test(text);
  if (field === 'action')
    return value === 'widen'
      ? /\b(widen|whole|surroundings|broader|expand|elsewhere)\b/.test(text) &&
          !/\b(no|not|dont)\b/.test(text)
      : value === 'back'
        ? /\b(back|return|previous)\b/.test(text)
        : value === 'cancel'
          ? /\b(cancel|forget|withdraw)\b/.test(text)
          : /\b(no|keep|stay)\b/.test(text);
  if (field === 'interest' || field === 'description')
    return (
      !/\b(no|not|avoid|never|hate|dont|doesnt)\b/.test(text) &&
      (!/\b(boys|girls|daughter|son)\b/.test(text) || original.includes(value.toLowerCase()))
    );
  if (field === 'clear')
    return /\b(remove|forget|clear|without|drop|cancel|no|instead|enough|not|dont)\b/.test(text);
  return true;
}

const meter = metrics.getMeter('planning');
const elapsed = meter.createHistogram('planning.duration', { unit: 's' });
const usage = meter.createCounter('planning.tokens');

const planningOutput = z.strictObject({ edits: observations });

// Keep size limits in local validation and preserve the provider's existing schema subset.
const { $schema: _dialect, ...schema } = z.toJSONSchema(planningOutput, {
  override({ jsonSchema }): void {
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
    reject,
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
          interests: q.criteria.interests
            .map((wish): string => wish.value)
            .filter((value): boolean => interests.includes(value)),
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
      const birthday =
        (q.criteria.occasion === 'birthday' &&
          !result.some(
            (o): boolean =>
              o.field === 'groupActivity' &&
              containsQuote(q.message, o.quote) &&
              supported(o, false),
          )) ||
        result.some(
          (o): boolean =>
            o.field === 'birthday' && containsQuote(q.message, o.quote) && supported(o, false),
        );
      const accepted = result.filter((o): boolean => {
        let reason: RejectionReason | undefined;
        if (!containsQuote(q.message, o.quote)) reason = 'quote_mismatch';
        else if (
          o.strength === 'required' &&
          o.field !== 'food' &&
          !/\b(must|require[d]?|only|need|at most|never more|cannot|exactly|maximum|max|limit|cap|no more|essential|have to|under|up to)\b/.test(
            evidence(normalize(o.quote)),
          )
        )
          reason = 'priority_mismatch';
        else if (!supported(o, birthday, q.message))
          reason = [
            'turning',
            'children',
            'adults',
            'ages',
            'budget',
            'duration',
            'start',
          ].includes(o.field)
            ? 'numeric_evidence_mismatch'
            : 'unverified_intent';
        if (!reason) return true;
        reject?.(o, reason);
        return false;
      });
      outcome = 'success';
      return accepted;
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
