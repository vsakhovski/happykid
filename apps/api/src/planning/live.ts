import { defined } from '@happykid/shared/defined';
import { metrics } from '@opentelemetry/api';
import type { Pool } from 'pg';
import { z } from 'zod';

import { planningPrompt } from './prompt.js';
import { type Interpreter, normalize, type Observations, observations } from './recordings.js';

// An observed quote is necessary but insufficient for numerical or binding edits.
function supported({ quote, field, value, strength }: Observations[number]): boolean {
  const text = normalize(quote);
  if (!text) return false;
  const words =
    'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(
      ' ',
    );
  const ordinals =
    'zeroth first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth'.split(
      ' ',
    );
  const numbers = text
    .replace(/[a-z]+/g, (w): string => (ordinals.includes(w) ? String(ordinals.indexOf(w)) : w))
    .replace(/\b(no|none)\b/g, '0')
    .replace(/\b(both|couple)\b/g, '2')
    .replace(/\bdozen\b/g, '12')
    .replace(/[a-z]+/g, (word): string =>
      words.includes(word) ? String(words.indexOf(word)) : word,
    );
  const values = (numbers.match(/\d+(?:[.,]\d{1,2})?/g) ?? []).map((x): number =>
    Number(x.replace(',', '.')),
  );
  if (
    strength === 'required' &&
    !/\b(must|require[d]?|only|need|at most|never more|cannot|exactly|maximum|max|limit|cap|no more|essential|have to|under|up to)\b/.test(
      text,
    )
  )
    return false;
  const basisWords: Record<string, RegExp> = {
    total: /\b(total|group|everyone|overall|altogether|whole|entire|all of us|in all)\b/,
    perChild: /\b(per|each|a|for every) (child|kid)\b/,
    perParticipant: /\b(per|each|a|for every) (person|participant|guest|head)\b/,
  };
  if (field === 'basis') return !!basisWords[value]?.test(text);
  if (field === 'budget') {
    const [amount, unit, ...extra] = value.split('@');
    return (
      !extra.length &&
      (!unit || !!basisWords[unit]?.test(text)) &&
      values.includes(Number(defined(amount).replace(',', '.'))) &&
      (/[€]|\b(eur|euros?|budget|spend|cost|price|limit|maximum|max|cap|afford)\b/.test(text) ||
        /^\d+([.,]\d+)?$/.test(text))
    );
  }
  if (field === 'composition')
    return ['boys', 'girls', 'mixed'].includes(value) && text.includes(value);
  if (field === 'groupActivity')
    return /\b(activity|activities|outing|trip|visit|family day|day out|workshop|class|excursion)\b/.test(
      text,
    );
  if (field === 'duration')
    return values.some(
      (n): boolean =>
        (n === Number(value) && /min/.test(text)) ||
        (60 * n === Number(value) && /hour|hr/.test(text)),
    );
  if (field === 'start') {
    const m = numbers.match(/\b(\d{1,2})(?::?(\d\d))?\s*(am|pm)?\b/);
    if (!m) return false;
    const hour = m[3] ? (Number(m[1]) % 12) + (m[3] === 'pm' ? 12 : 0) : Number(m[1]);
    return value === String(hour).padStart(2, '0') + (m[2] ?? '00');
  }
  if (field === 'adultPlan')
    return (
      /\b(adults?|parents?|we|us)\b/.test(text) &&
      (value === 'together'
        ? /stay|together|join/.test(text)
        : /separate|leave|drop|apart|away/.test(text))
    );
  if (['turning', 'children', 'friends', 'adults'].includes(field)) {
    if (
      field === 'adults' &&
      !/\b(adults?|parents?|grown[- ]?ups?|supervisors?|both of us|mum|dad)\b/.test(text)
    )
      return false;
    if (field === 'friends' && !/\b(friends?|invite|invited|guests?|classmates?)\b/.test(text))
      return false;
    if (
      field === 'children' &&
      !/\b(children|child|kids?|boys?|girls?|son|daughter|little ones?|youngsters?|young|year[- ]olds?)\b/.test(
        text,
      )
    )
      return false;
    if (field === 'turning' && !/birthday|turn|year|aged?|son|daughter/.test(text)) return false;
    if (/\b(maybe|roughly|probably|about|between|or)\b/.test(text)) return false;
    return (
      /^\d+$/.test(value) &&
      (values.includes(Number(value)) || (value === '1' && /\b(just|only|alone)\b/.test(text)))
    );
  }
  if (field === 'ages')
    return value
      .split(/[,-]/)
      .every((age): boolean | undefined => numbers.match(/\d+/g)?.includes(age.trim()));
  if (field === 'location') return normalize(value).length > 0 && text.includes(normalize(value));
  if (field === 'date') {
    if (!/^\d{4}-\d\d-\d\d$/.test(value)) return text.includes(normalize(value));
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
  if (field === 'birthday') return /\b(birthday|b-day|bday|turning|turns)\b/.test(text);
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
    return !/\b(boys|girls|daughter|son)\b/.test(text) || text.includes(value.toLowerCase());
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
  | { mode: 'live' | 'unavailable'; interpret: Interpreter } {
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
  const unavailable: Interpreter = async (): Promise<never> => {
    throw Error('planning unavailable');
  };
  if (
    env.PLANNING_MODE !== 'live' ||
    !model ||
    !key ||
    ![rateIn, rateOut].every((v): boolean => Number.isFinite(v) && v > 0) ||
    ![input, output, limit, daily, reserve, ...(run ? [runLimit] : [])].every(
      (v): boolean => Number.isSafeInteger(v) && v > 0,
    )
  )
    return { mode: 'unavailable' as const, interpret: unavailable };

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
          if (!r.rowCount) throw Error('usage limit');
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
  const interpret: Interpreter = async (q): Promise<Observations> => {
    const day = new Date().toISOString().slice(0, 10),
      start = performance.now();
    let outcome = 'failure';
    try {
      const { occasion, date, childCount, adultCount, budget } = q.criteria;
      const body = JSON.stringify({
        model,
        store: false,
        instructions: planningPrompt,
        max_output_tokens: output,
        input: JSON.stringify({
          today: '2027-04-01',
          occasion,
          date,
          childCount,
          adultCount,
          budgetBasis: budget?.basis,
          pending: q.pendingQuestion,
          actions: q.actions,
          message: q.message,
        }),
        text: { format: { type: 'json_schema', name: 'planning', strict: true, schema } },
      });
      if (Buffer.byteLength(body) + 512 > input) throw Error('input bound');
      await account(day);
      const response = await transport('https://api.openai.com/v1/responses', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body,
      });
      if (!response.ok || !response.body) throw Error('provider');
      const reader = response.body.getReader(),
        chunks: Uint8Array[] = [];
      let size = 0;
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        if ((size += chunk.value.length) > 131072) {
          await reader.cancel();
          throw Error('response bound');
        }
        chunks.push(chunk.value);
      }
      const data = JSON.parse(Buffer.concat(chunks).toString());
      const tokensIn = data.usage?.input_tokens,
        tokensOut = data.usage?.output_tokens;
      if ([tokensIn, tokensOut].every((v): boolean => Number.isSafeInteger(v) && v >= 0)) {
        await account(day, { tokensIn, tokensOut });
        usage.add(tokensIn + tokensOut);
      }
      const parts = data.output
        ?.filter((x: { type: string }): boolean => x.type === 'message')
        .flatMap((x: { content: unknown[] }): unknown[] => x.content);
      if (data.status !== 'completed' || parts?.length !== 1 || parts[0].type !== 'output_text')
        throw Error('invalid response');
      const { edits: result } = planningOutput.parse(JSON.parse(parts[0].text));
      if (result.some((o): boolean => !q.message.includes(o.quote) || !supported(o)))
        throw Error('unsupported');
      outcome = 'success';
      return result;
    } finally {
      elapsed.record((performance.now() - start) / 1000, { outcome });
    }
  };
  return { mode: 'live' as const, interpret };
}
