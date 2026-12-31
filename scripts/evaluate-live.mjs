import { execFileSync } from 'node:child_process';

import { config } from '../apps/api/dist/config.js';
import { database } from '../apps/api/dist/db/database.js';
import { diagnostics } from '../apps/api/dist/diagnostics.js';
import { createGeography } from '../apps/api/dist/geography/index.js';
import { interpret } from '../apps/api/dist/planning.js';
import { planningProvider, planningSchema } from '../apps/api/dist/planning/live.js';
import { planningPrompt } from '../apps/api/dist/planning/prompt.js';
import { digest, evaluateAll, evaluationSuites, today } from './evaluation.mjs';
const supplemental = process.argv.includes('--supplement');
const id = process.env.PLANNING_RUN_ID;
if (
  process.env.CI ||
  process.argv.length !== (supplemental ? 3 : 2) ||
  !/^eval-[a-zA-Z0-9-]{1,48}$/.test(id ?? '')
) {
  diagnostics.error(
    { event: 'evaluation.invalid_run' },
    'use an authorized PLANNING_RUN_ID starting with eval- outside CI | only --supplement is supported',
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

  const schema = JSON.stringify(planningSchema);
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  if (git('status', '--porcelain')) throw Error('dirty');
  const interpreter = digest(
    git(
      'ls-tree',
      '-r',
      'HEAD',
      'apps/api/src',
      'packages/shared/src',
      'scripts',
      'package-lock.json',
    )
      .split(/\r?\n/)
      .filter((line) => !line.endsWith('\tapps/api/src/planning/prompt.ts'))
      .join('\n'),
  );
  const catalog = async () => {
    const { rows } = await db.query(
      'SELECT id,market,kind,canonical_name,aliases,postal_code,parent_id FROM places ORDER BY id',
    );
    if (!rows.length) throw Error('empty catalog');
    return digest(JSON.stringify(rows));
  };
  const manifest = {
    revision: git('rev-parse', 'HEAD'),
    dirty: false,
    run: digest(id),
    prompt: digest(planningPrompt),
    version: digest(planningPrompt + schema),
    controls: {
      today,
      interpreter,
      catalog: await catalog(),
      dailyRequests: Number(process.env.PLANNING_DAILY_REQUESTS),
      dailyMicroUsd: Number(process.env.PLANNING_DAILY_USD) * 1e6,
      runMicroUsd: Number(process.env.PLANNING_RUN_USD) * 1e6,
      model: process.env.PLANNING_MODEL,
      schema: digest(schema),
      cases: digest(JSON.stringify(evaluationSuites(supplemental))),
      timeoutMs: provider.timeoutMs,
      input: Number(process.env.PLANNING_MAX_INPUT_TOKENS),
      output: Number(process.env.PLANNING_MAX_OUTPUT_TOKENS),
      rateIn: Number(process.env.PLANNING_INPUT_USD_PER_MILLION),
      rateOut: Number(process.env.PLANNING_OUTPUT_USD_PER_MILLION),
    },
  };
  // Claim before the first turn so concurrent launches cannot share an allowance.
  const claim = await db.query(
    'INSERT INTO provider_usage(scope) VALUES ($1) ON CONFLICT DO NOTHING',
    [id],
  );
  if (!claim.rowCount) throw Error('reused run');
  const run = {
    calls: () => calls,
    interpret: (request, day, diagnostics) =>
      interpret(
        request,
        (query, origin) => lookup(query, undefined, origin),
        (q, reject, date) => provider.interpret(q, reject, date, diagnostics.observe),
        day,
        diagnostics.reject,
      ),
  };
  const passed = await evaluateAll(
    run,
    async (result) => {
      const raw = await usage().catch(() => undefined);
      const counters =
        raw && Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Number(v)]));
      if ((await catalog().catch(() => null)) !== manifest.controls.catalog) {
        result.stop ??= 'catalog';
        result.passed = false;
      }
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
    },
    supplemental,
  );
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
