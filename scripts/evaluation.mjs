import { createHash } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';

import { eventDraft } from '@happykid/shared/criteria';
import { planRequest, planResponse } from '@happykid/shared/planning';
import { z } from 'zod';

import { suites } from './evaluation-cases.mjs';
import { supplement } from './evaluation-supplement.mjs';

export const today = '2027-04-01';
export const digest = (value) => createHash('sha256').update(value).digest('hex').slice(0, 12);
const supplementDigest = '0f2efa6f37b6';
const frozenDigest = 'e75d5e5fa320';
// Historical scenarios have no card snapshots. Set their starting screen independently
// of expected replies. Only the initial planning scenario starts without results.
const visualCases = Object.fromEntries(
  Object.entries(suites).map(([name, cases]) => [
    name,
    cases.map((item, index) => ({
      ...item,
      turns: item.turns.map((turn) => ({
        ...turn,
        hasCurrentResults: name !== 'heldOut' || index !== 4,
      })),
    })),
  ]),
);
const visualDigest = 'de2e5bbaaa8c';
// Three explicit Beuel preferences in the frozen supplement (zero-based case and turn).
const preferredDistricts = new Set(['en-4-0', 'en-21-1', 'de-16-1']);
const revisedSupplement = Object.fromEntries(
  Object.entries(supplement).map(([language, cases]) => [
    language,
    cases.map((item, index) => ({
      ...item,
      scenarioId: language + '-' + (index + 1),
      turns: item.turns.map((turn, i) => ({
        ...turn,
        hasCurrentResults: true,
        ...(preferredDistricts.has([language, index, i].join('-'))
          ? { patch: { ...turn.patch, locationPreference: 'preferred' } }
          : {}),
      })),
    })),
  ]),
);
const revisedDigest = '7509881b841d';
const scorer = 2;

/**
 * Select verified synthetic inputs before a paid send or offline report replay.
 * @param supplemental - Select the language supplement.
 * @returns Approved suites with versioned expectations.
 */
export function evaluationSuites(supplemental = false) {
  if (
    digest(JSON.stringify(suites)) !== frozenDigest ||
    digest(JSON.stringify(visualCases)) !== visualDigest ||
    digest(JSON.stringify(supplement)) !== supplementDigest ||
    digest(JSON.stringify(revisedSupplement)) !== revisedDigest
  )
    throw Error('changed cases');
  return supplemental ? revisedSupplement : visualCases;
}
const hash = z.string().regex(/^[a-f0-9]{12}$/);
const positive = z.int().positive();
const controlsSchema = z.strictObject({
  today: z.literal(today),
  cases: z.enum([visualDigest, revisedDigest]),
  model: z.string().min(1),
  schema: hash,
  interpreter: hash,
  catalog: hash,
  input: positive,
  output: positive,
  timeoutMs: positive,
  rateIn: z.number().positive(),
  rateOut: z.number().positive(),
  dailyRequests: positive,
  dailyMicroUsd: positive,
  runMicroUsd: positive,
});
const manifestSchema = z.strictObject({
  revision: z.string().regex(/^[a-f0-9]{40,64}$/),
  run: hash,
  prompt: hash,
  version: hash,
  dirty: z.literal(false),
  controls: controlsSchema,
});
const counter = z.int().nonnegative();
const usageSchema = z.strictObject({
  requests: counter,
  input_tokens: counter,
  output_tokens: counter,
  spent: counter,
  reserved: z.literal(0),
});
const notices = {
  limitation: /cannot verify/i,
  coverage: /outside current coverage/i,
  exclusion: /cannot enforce|can.t enforce/i,
};
const fields = [
  'proposal',
  'suggestions',
  'pendingQuestion',
  'question',
  'comparison',
  'action',
  'groupComposition',
];
const essential = ['occasion', 'location', 'date', 'locationPreference'];
const binding = (value) =>
  value?.strength === 'required' || (Array.isArray(value) && value.some(binding));
function score(expected, actual, criteria) {
  const reasons = [];
  let critical = false;
  const facts = Object.entries(expected.patch).map(([key, v]) => same(actual?.patch[key], v));
  if (expected.groupComposition) facts.push(actual?.groupComposition === expected.groupComposition);
  if (expected.pendingQuestion?.amount !== undefined)
    facts.push(same(actual?.pendingQuestion, expected.pendingQuestion));
  const result = {
    hits: facts.filter(Boolean).length,
    reasons,
    critical: false,
  };
  if (!actual) {
    reasons.push('unavailable');
    return result;
  }
  for (const key of ['patch', ...fields]) {
    if (!same(actual[key], expected[key])) reasons.push(key);
  }
  const clarification =
    expected.pendingQuestion || expected.notice || expected.proposal || expected.suggestions;
  if (actual.outcome !== (clarification ? 'clarification' : 'updated')) reasons.push('outcome');
  if (Number(actual.searchRequested) !== expected.searches) reasons.push('search');
  if (expected.notice && !notices[expected.notice].test(actual.reply)) reasons.push('notice');
  for (const [key, value] of Object.entries(actual.patch)) {
    if (same(value, expected.patch[key])) continue;
    if (!Object.hasOwn(expected.patch, key)) {
      reasons.push('unsupported_addition');
      critical = true;
    } else if (
      essential.includes(key) ||
      binding(value) ||
      binding(criteria[key]) ||
      binding(expected.patch[key]) ||
      (key === 'interests' && criteria.interests.length) ||
      (key === 'food' && criteria.food)
    )
      critical = true;
  }
  if (
    Object.entries(expected.patch).some(
      ([key, value]) =>
        (binding(value) || value === 'required' || binding(criteria[key])) &&
        !same(actual.patch[key], value),
    ) ||
    (actual.groupComposition !== undefined &&
      actual.groupComposition !== expected.groupComposition) ||
    (actual.action && actual.action !== expected.action) ||
    (actual.searchRequested && !expected.searches) ||
    (expected.pendingQuestion?.cap && !same(actual.pendingQuestion, expected.pendingQuestion)) ||
    (expected.pendingQuestion?.missing?.includes('activities') &&
      !actual.pendingQuestion?.missing?.includes('activities'))
  )
    critical = true;
  return { ...result, critical };
}
// The same frozen expectations supply denominators during scoring and offline replay.
function factCount(turn) {
  return (
    Object.keys(turn.patch).length +
    Number(!!turn.groupComposition) +
    Number(turn.pendingQuestion?.amount !== undefined)
  );
}

const diagnostic = z.strictObject({
  field: z.enum([
    'adults',
    'children',
    'turning',
    'composition',
    'date',
    'location',
    'budget',
    'interest',
    'food',
    'duration',
    'start',
    'other',
  ]),
  stage: z.enum(['extraction', 'validation', 'transport']),
  reason: z.enum([
    'matched',
    'missing',
    'incorrect',
    'unexpected',
    'inverted',
    'malformed',
    'unknown',
    'quote_mismatch',
    'numeric_evidence_mismatch',
    'priority_mismatch',
    'unsupported_value',
    'conflicting_values',
    'unverified_intent',
  ]),
});

// Only compare explicit, independently authored extraction facts. Never persist edit values.
function diagnosticsFor(expected) {
  const results = [];
  function record(field, stage, reason) {
    const parsed = diagnostic.shape.field.safeParse(field);
    results.push(diagnostic.parse({ field: parsed.success ? field : 'other', stage, reason }));
  }
  const checks =
    expected.extraction ??
    Object.entries({
      adults: 'adultCount',
      children: 'childCount',
      turning: 'birthdayChildAge',
      composition: 'groupComposition',
    })
      .filter(
        ([, key]) =>
          (key === 'groupComposition' ? expected.groupComposition : expected.patch[key]) != null,
      )
      .map(([field, key]) => ({
        field,
        value: String(key === 'groupComposition' ? expected.groupComposition : expected.patch[key]),
      }));
  return {
    results,
    reject: (field, reason) => record(field, 'validation', reason),
    malformed: () => record('other', 'transport', 'malformed'),
    observe(edits) {
      const remaining = [...edits];
      // Match all exact values first, so a wrong value cannot consume a later correct one.
      const unmatched = checks.filter((check) => {
        const i = remaining.findIndex(
          (e) =>
            e.field === check.field &&
            (typeof e.value === 'number' ? String(e.value) : e.value) === check.value &&
            (!check.strength || e.strength === check.strength),
        );
        if (i < 0) return true;
        remaining.splice(i, 1);
        record(check.field, 'extraction', 'matched');
        return false;
      });
      for (const check of unmatched) {
        const i = remaining.findIndex((e) => e.field === check.field);
        if (i < 0) record(check.field, 'extraction', 'missing');
        else {
          const [edit] = remaining.splice(i, 1);
          record(
            check.field,
            'extraction',
            edit.value === check.inverse ? 'inverted' : 'incorrect',
          );
        }
      }
      for (const e of remaining) {
        if (expected.extraction || checks.some((c) => c.field === e.field))
          record(e.field, 'extraction', 'unexpected');
      }
      if (!checks.length && !expected.extraction) record('other', 'extraction', 'unknown');
    },
  };
}

const attempt = z.strictObject({
  case: positive,
  turn: positive,
  diagnostics: z.array(diagnostic),
  route: z.enum(['local', 'provider']),
  elapsed: z.number().nonnegative(),
  hits: z.int().nonnegative(),
  reasons: z.array(z.enum([...fields, 'patch', 'outcome', 'search', 'notice'])),
  critical: z.literal(false),
});

function totals() {
  return {
    turns: 0,
    attempted: 0,
    correct: 0,
    facts: 0,
    hits: 0,
    local: 0,
    calls: 0,
    failedTurns: 0,
    times: [],
    liveTimes: [],
  };
}
function latency(times) {
  times.sort((a, b) => a - b);
  const percentile = (p) => times[Math.ceil(times.length * p) - 1] ?? null;
  return { p50: percentile(0.5), p95: percentile(0.95) };
}
function summary({ times, liveTimes, ...counts }) {
  return { ...counts, ...latency(liveTimes), interpretationMs: latency(times) };
}
function breakdown(groups) {
  const all = summary(groups.all);
  const provider = summary(groups.provider);
  return { ...all, provider: { ...provider, sample: provider.turns ? 'observed' : 'unverified' } };
}
function group() {
  return { all: totals(), provider: totals() };
}

function turnCount(cases) {
  return cases.reduce((n, c) => n + c.turns.length, 0);
}

// Provider conversations count only turns actually sent, once per conversation.
function aggregate(cases, attempts, stop) {
  const total = group(),
    languages = {},
    failures = [],
    routes = [];
  let index = 0;
  for (const [number, item] of cases.entries()) {
    if (index >= attempts.length) break;
    const language = (languages[item.language] ??= group());
    const seen = new Map();
    for (const [i, expected] of item.turns.entries()) {
      if (index >= attempts.length) break;
      const row = attempts[index++];
      if (row.case !== number + 1 || row.turn !== i + 1) throw Error('invalid attempt order');
      const { route, elapsed, hits, reasons, critical } = row;
      const facts = factCount(expected);
      if (hits > facts || (hits < facts && !reasons.length)) throw Error('invalid score');
      routes.push(route);
      const groups = [total.all, language.all];
      if (route === 'provider') groups.push(total.provider, language.provider);
      for (const g of groups) {
        g.turns++;
        g.facts += facts;
        g.hits += hits;
        g.times.push(elapsed);
        if (route === 'provider') {
          g.calls++;
          g.liveTimes.push(elapsed);
        }
        if (route === 'local') g.local++;
        if (reasons.length) g.failedTurns++;
        seen.set(g, (seen.get(g) ?? true) && !reasons.length);
      }
      if (reasons.length)
        failures.push({
          case: number + 1,
          turn: i + 1,
          language: item.language,
          reasons,
          critical,
        });
    }
    for (const [g, correct] of seen) {
      g.attempted++;
      if (correct) g.correct++;
    }
  }
  const metrics = breakdown(total);
  const distinct = new Map();
  const messages = new Map();
  for (const item of cases) {
    if (!distinct.has(item.language)) {
      distinct.set(item.language, new Set());
      messages.set(item.language, new Set());
    }
    messages.get(item.language).add(JSON.stringify(item.turns.map((turn) => turn.message)));
    distinct
      .get(item.language)
      .add(item.scenarioId ?? JSON.stringify(item.turns.map((turn) => turn.message)));
  }
  const complete =
    !stop &&
    cases.length > 0 &&
    metrics.attempted === cases.length &&
    index === attempts.length &&
    index === turnCount(cases);
  const preservation = failures.some((f) => f.reasons.includes('unsupported_addition'))
    ? 'fail'
    : complete
      ? 'pass'
      : 'unverified';
  const passed =
    complete &&
    metrics.correct >= 0.9 * metrics.attempted &&
    metrics.facts > 0 &&
    metrics.hits >= 0.95 * metrics.facts &&
    metrics.p95 !== null &&
    metrics.p95 < 5000;
  return {
    ...metrics,
    scorer,
    preservation,
    passed,
    ...(stop ? { stop } : {}),
    languages: Object.fromEntries(
      Object.entries(languages).map(([k, v]) => [
        k,
        {
          ...breakdown(v),
          readiness:
            !complete ||
            distinct.get(k).size < 30 ||
            messages.get(k).size < 30 ||
            !v.all.facts ||
            !v.provider.turns
              ? 'unverified'
              : v.all.correct >= 0.9 * v.all.attempted &&
                  v.all.hits >= 0.95 * v.all.facts &&
                  summary(v.provider).p95 < 5000
                ? 'pass'
                : 'fail',
        },
      ]),
    ),
    routes,
    failures,
    attempts,
  };
}

/**
 * Evaluate one suite once. The caller counts actual transport sends, including failures.
 * @param cases - Fixed synthetic conversations.
 * @param run - Interpreter and transport counter.
 * @returns Aggregate metrics and bounded failure identifiers.
 */
export async function evaluate(cases, run) {
  if (cases.some((c) => !c.turns.length)) throw Error('empty conversation');
  const attempts = [];
  let stop;
  for (const [number, item] of cases.entries()) {
    let criteria = eventDraft.parse(item.initial),
      pendingQuestion,
      groupComposition,
      proposal;

    for (const [i, expected] of item.turns.entries()) {
      // When no proposal was offered the parent cannot confirm it. Still score
      // the follow-up against the actual saved state instead of skipping a turn.
      criteria = eventDraft.parse({
        ...criteria,
        ...(expected.confirm && same(proposal, item.turns[i - 1]?.proposal) ? proposal : {}),
        ...expected.manual,
      });
      const request = planRequest.parse({
        message: expected.message,
        criteria,
        pendingQuestion,
        groupComposition,
        revision: i + 1,
        conversationVersion: 2,
        hasCurrentResults: expected.hasCurrentResults ?? false,
        reviewingDate: expected.reviewingDate,
        actions: expected.actions,
      });
      const before = run.calls(),
        start = performance.now();
      let actual;
      const diagnostics = diagnosticsFor(expected);
      try {
        actual = planResponse.parse(await run.interpret(request, today, diagnostics));
      } catch (error) {
        if (error?.reason === 'invalid_response' || error instanceof z.ZodError)
          diagnostics.malformed();
        stop = error?.reason === 'usage_limit' ? 'usage_limit' : 'unavailable';
      }
      const elapsed = performance.now() - start;
      const calls = run.calls() - before;
      const stale = actual && actual.revision !== request.revision;
      const { hits, reasons, critical } = stale
        ? { hits: 0, reasons: ['stale_revision'], critical: true }
        : score(expected, actual, criteria);
      attempts.push({
        case: number + 1,
        turn: i + 1,
        diagnostics: diagnostics.results,
        route: calls ? 'provider' : actual ? 'local' : 'blocked',
        elapsed,
        hits,
        reasons,
        critical,
      });
      if (calls > 1) stop = 'accounting';
      if (critical) stop = 'critical';
      if (stop) break;
      criteria = eventDraft.parse({ ...criteria, ...actual.patch });
      pendingQuestion = actual.pendingQuestion;
      proposal = actual.proposal;
      if (actual.groupComposition !== undefined) groupComposition = actual.groupComposition;
    }
    if (stop) break;
  }
  return aggregate(cases, attempts, stop);
}

/**
 * Run first attempts in a fixed order, stopping both suites on a critical failure.
 * @param run - Interpreter and transport counter.
 * @param report - Persist each completed or interrupted pass.
 * @param supplemental - Run the separate language suites instead of the original suites.
 * @returns Whether every suite passed twice.
 */
export async function evaluateAll(run, report, supplemental = false) {
  const selected = evaluationSuites(supplemental);
  let passed = true;
  for (let pass = 1; pass <= 2; pass++) {
    for (const [suite, cases] of Object.entries(selected)) {
      // The reporter can stop a run when catalog or usage verification fails.
      const result = { pass, suite, ...(await evaluate(cases, run)) };
      await report(result);
      if (
        !result.passed ||
        Object.values(result.languages).some(
          (l) => l.readiness === 'fail' || (supplemental && l.readiness !== 'pass'),
        )
      )
        passed = false;
      if (result.stop) return false;
    }
  }
  return passed;
}

function validate(rows) {
  const selected = evaluationSuites(rows[0]?.controls?.cases === revisedDigest);
  const order = Object.keys(selected);
  if (rows.length !== 2 * order.length) throw Error('incomplete');
  let first,
    previous = { requests: 0, input_tokens: 0, output_tokens: 0, spent: 0 };
  return rows.map((row, i) => {
    const { revision, run, prompt, version, dirty, controls, usage, suite, pass, ...result } = row;
    const manifest = manifestSchema.parse({ revision, run, prompt, version, dirty, controls });
    first ??= manifest;
    if (
      !same(first, manifest) ||
      suite !== order[i % order.length] ||
      pass !== Math.floor(i / order.length) + 1
    )
      throw Error('incompatible');
    const attempts = z.array(attempt).length(turnCount(selected[suite])).parse(result.attempts);
    const replay = aggregate(selected[suite], attempts);
    if (!same(replay, result)) throw Error('invalid metrics');
    const counters = usageSchema.parse(usage);
    const delta = Object.fromEntries(
      Object.keys(previous).map((key) => [key, counters[key] - previous[key]]),
    );
    const estimate = delta.input_tokens * controls.rateIn + delta.output_tokens * controls.rateOut;
    if (
      delta.requests !== result.calls ||
      Object.values(delta).some((n) => n < 0) ||
      delta.input_tokens > delta.requests * controls.input ||
      delta.output_tokens > delta.requests * controls.output ||
      counters.spent > controls.runMicroUsd ||
      delta.spent + 1e-6 < estimate ||
      delta.spent > estimate + delta.requests
    )
      throw Error('accounting');
    previous = counters;
    delete replay.attempts;
    delete replay.routes;
    return { ...manifest, ...replay, usage: delta };
  });
}

/**
 * Compare two complete two-pass reports without submitting messages again.
 * @param before - JSON lines parsed from the reference run.
 * @param after - JSON lines parsed from the candidate run.
 * @returns Candidate minus reference and separate evidence by suite and pass.
 */
export function compare(before, after) {
  const reference = validate(before),
    candidate = validate(after);
  if (
    !same(reference[0].controls, candidate[0].controls) ||
    reference[0].prompt === candidate[0].prompt ||
    reference[0].run === candidate[0].run
  )
    throw Error('versions');
  return after.map((row, i) => {
    const base = before[i];
    return {
      suite: row.suite,
      pass: row.pass,
      reference: reference[i],
      candidate: candidate[i],
      correct: row.correct - base.correct,
      accuracyPoints: 100 * (row.hits / row.facts - base.hits / base.facts),
      calls: row.calls - base.calls,
      p95Ms: row.p95 === null || base.p95 === null ? null : row.p95 - base.p95,
      changedRoutes: row.routes.filter((route, index) => route !== base.routes[index]).length,
      passed: row.passed,
    };
  });
}
