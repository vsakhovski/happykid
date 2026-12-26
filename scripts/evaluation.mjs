import { createHash } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';

import { eventDraft } from '@happykid/shared/criteria';
import { planRequest, planResponse } from '@happykid/shared/planning';

import { suites } from './evaluation-cases.mjs';

export const today = '2027-04-01';
export const digest = (value) => createHash('sha256').update(value).digest('hex').slice(0, 12);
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
    facts: facts.length,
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
function totals() {
  return {
    attempted: 0,
    correct: 0,
    facts: 0,
    hits: 0,
    local: 0,
    calls: 0,
    failedTurns: 0,
    times: [],
  };
}
function summary({ times, ...counts }) {
  times.sort((a, b) => a - b);
  const percentile = (p) => times[Math.ceil(times.length * p) - 1] ?? null;
  return { ...counts, p50: percentile(0.5), p95: percentile(0.95) };
}
/**
 * Evaluate one suite once. The caller counts actual transport sends, including failures.
 * @param cases - Fixed synthetic conversations.
 * @param run - Interpreter and transport counter.
 * @returns Aggregate metrics and bounded failure identifiers.
 */
export async function evaluate(cases, run) {
  const total = totals(),
    languages = {},
    failures = [],
    routes = [];
  let stop;
  for (const [index, item] of cases.entries()) {
    const language = (languages[item.language] ??= totals());
    const groups = [total, language];
    let criteria = eventDraft.parse(item.initial),
      pendingQuestion,
      groupComposition,
      proposal;
    let correct = true;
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
        hasCurrentResults: !!(criteria.date && criteria.location && criteria.occasion),
        actions: expected.actions,
      });
      const before = run.calls(),
        start = performance.now();
      let actual;
      try {
        actual = planResponse.parse(await run.interpret(request, today));
      } catch (error) {
        stop = error?.reason === 'usage_limit' ? 'usage_limit' : 'unavailable';
      }
      const elapsed = performance.now() - start;
      const calls = run.calls() - before;
      const scorecard = score(expected, actual, criteria);
      const { facts, hits, reasons, critical } = scorecard;
      routes.push(calls ? 'provider' : actual ? 'local' : 'blocked');
      for (const g of groups) {
        g.facts += facts;
        g.hits += hits;
        g.calls += calls;
        if (calls) g.times.push(elapsed);
        else if (actual) g.local++;
        if (reasons.length) g.failedTurns++;
      }
      if (reasons.length) {
        correct = false;
        failures.push({ case: index + 1, turn: i + 1, language: item.language, reasons, critical });
      }
      if (critical) stop = 'critical';
      if (stop) break;
      criteria = eventDraft.parse({ ...criteria, ...actual.patch });
      pendingQuestion = actual.pendingQuestion;
      proposal = actual.proposal;
      if (actual.groupComposition !== undefined) groupComposition = actual.groupComposition;
    }
    for (const g of groups) {
      g.attempted++;
      if (correct) g.correct++;
    }
    if (stop) break;
  }
  const metrics = summary(total);
  const passed =
    !stop &&
    total.attempted === 30 &&
    total.correct >= 27 &&
    total.facts > 0 &&
    total.hits >= 0.95 * total.facts &&
    metrics.p95 !== null &&
    metrics.p95 < 5000;
  return {
    ...metrics,
    passed,
    stop,
    languages: Object.fromEntries(Object.entries(languages).map(([k, v]) => [k, summary(v)])),
    routes,
    failures,
  };
}

/**
 * Run first attempts in a fixed order, stopping both suites on a critical failure.
 * @param run - Interpreter and transport counter.
 * @param report - Persist each completed or interrupted pass.
 * @returns Whether every suite passed twice.
 */
export async function evaluateAll(run, report) {
  let passed = true;
  for (let pass = 1; pass <= 2; pass++) {
    for (const [suite, cases] of Object.entries(suites)) {
      const result = await evaluate(cases, run);
      await report({ pass, suite, ...result });
      if (!result.passed) passed = false;
      if (result.stop) return false;
    }
  }
  return passed;
}

/**
 * Compare two complete two-pass reports without submitting messages again.
 * @param before - JSON lines parsed from the reference run.
 * @param after - JSON lines parsed from the candidate run.
 * @returns Candidate minus reference, by suite and pass.
 */
export function compare(before, after) {
  const controls = before[0]?.controls;
  if (!controls || before[0]?.prompt === after[0]?.prompt) throw Error('versions');
  for (const rows of [before, after]) {
    if (
      rows.length !== 4 ||
      !rows.every(
        (r, i) =>
          r.suite === (i % 2 ? 'heldOut' : 'baseline') &&
          r.pass === Math.floor(i / 2) + 1 &&
          r.prompt === rows[0].prompt &&
          !!r.prompt &&
          same(r.controls, controls) &&
          !r.stop &&
          r.attempted === 30 &&
          r.routes?.length === 60 &&
          r.facts > 0 &&
          Number.isFinite(r.p95),
      )
    )
      throw Error('incompatible');
  }
  return after.map((row, i) => {
    const base = before[i];
    return {
      suite: row.suite,
      pass: row.pass,
      correct: row.correct - base.correct,
      accuracyPoints: 100 * (row.hits / row.facts - base.hits / base.facts),
      calls: row.calls - base.calls,
      p95Ms: row.p95 - base.p95,
      changedRoutes: row.routes.filter((route, index) => route !== base.routes[index]).length,
      passed: row.passed === true,
    };
  });
}
