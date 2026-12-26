import { execFileSync } from 'node:child_process';

import { config } from '../apps/api/dist/config.js';
import { database } from '../apps/api/dist/db/database.js';
import { diagnostics } from '../apps/api/dist/diagnostics.js';
import { createGeography } from '../apps/api/dist/geography/index.js';
import { interpret } from '../apps/api/dist/planning.js';
import { planningProvider, planningSchema } from '../apps/api/dist/planning/live.js';
import { planningPrompt } from '../apps/api/dist/planning/prompt.js';
import { digest, evaluateAll, today } from './evaluation.mjs';
import { suites } from './evaluation-cases.mjs';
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

  let calls = 0;
  const provider = planningProvider(
    db,
    process.env,
    (...args) => {
      calls++;
      return fetch(...args);
    },
    id,
  );
  if (provider.mode !== 'live') throw Error('configuration');
  const { lookup } = createGeography(db, settings);
  const usage = async () =>
    (
      await db.query(
        'SELECT requests,input_tokens,output_tokens,spent,reserved FROM provider_usage WHERE scope=$1',
        [id],
      )
    ).rows[0];
  if (await usage()) throw Error('reused run');
  const schema = JSON.stringify(planningSchema);
  const manifest = {
    revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    dirty: !!execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim(),
    prompt: digest(planningPrompt),
    version: digest(planningPrompt + schema),
    controls: {
      today,
      model: process.env.PLANNING_MODEL,
      schema: digest(schema),
      cases: digest(JSON.stringify(suites)),
      timeoutMs: provider.timeoutMs,
      input: Number(process.env.PLANNING_MAX_INPUT_TOKENS),
      output: Number(process.env.PLANNING_MAX_OUTPUT_TOKENS),
      rateIn: Number(process.env.PLANNING_INPUT_USD_PER_MILLION),
      rateOut: Number(process.env.PLANNING_OUTPUT_USD_PER_MILLION),
    },
  };
  const run = {
    calls: () => calls,
    interpret: (request, day) =>
      interpret(
        request,
        (query, origin) => lookup(query, undefined, origin),
        provider.interpret,
        day,
      ),
  };
  const passed = await evaluateAll(run, async (result) => {
    const counters = await usage().catch(() => undefined);
    if (
      !counters ||
      Number(counters.requests) !== calls ||
      Number(counters.reserved) !== 0 ||
      Number(counters.spent) > Number(process.env.PLANNING_RUN_USD) * 1e6
    ) {
      result.passed = false;
      result.stop ??= 'accounting';
    }
    console.log(JSON.stringify({ ...manifest, ...result, usage: counters }));
    if (result.stop === 'accounting') throw Error('accounting');
  });
  if (!passed) process.exitCode = 1;
} catch {
  diagnostics.error(
    { event: 'evaluation.incomplete' },
    'live evaluation incomplete | check limits, provider configuration and critical failures',
  );
  process.exitCode = 1;
} finally {
  await db?.end();
}
