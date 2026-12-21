import { randomUUID } from 'node:crypto';

import { metrics, SpanStatusCode, trace } from '@opentelemetry/api';

import { FixtureError } from './fixtures.js';
import type { loadFixtures } from './load.js';

type Summary = Awaited<ReturnType<typeof loadFixtures>>;

function failure(
  error: unknown,
): { reason: string; field: string | undefined } | { reason: string; field?: undefined } {
  if (error instanceof FixtureError) return { reason: error.reason, field: error.field };
  if (error instanceof SyntaxError) return { reason: 'invalid_json' };
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  if (code === 'ENOENT') return { reason: 'missing_fixture_file' };
  if (code === '42P01') return { reason: 'schema_not_ready' };
  if (code === '23503' || code === '23505') return { reason: 'ownership_conflict' };
  return { reason: 'database_error' };
}

// Return one bounded event. Never serialize exception messages, input records or SQL parameters.
/**
 * Measure a catalog load without recording raw input.
 *
 * @param run - Operation to execute.
 * @returns Bounded operational summary.
 */
export async function reportLoad(run: () => Promise<Summary>): Promise<
  Partial<Summary> & {
    event: string;
    runId: string;
    providerMode: string;
    outcome: string;
    elapsedMs: number;
    externalProviderCalls: number;
    costEurCents: number;
    reason?: string;
    field?: string;
  }
> {
  const started = performance.now();
  const runId = randomUUID();
  const span = trace.getTracer('happykid-catalog').startSpan('catalog.fixtures.load', {
    attributes: { 'job.id': runId, 'provider.mode': 'fixture' },
  });
  let result: Summary | undefined;
  let error;
  try {
    result = await run();
  } catch (cause) {
    error = failure(cause);
  }
  const elapsedMs = Math.round(performance.now() - started);
  const outcome = !result ? 'failed' : result.embeddings.pending ? 'partial' : 'success';
  const reason = error?.reason ?? (outcome === 'partial' ? 'embedding_incomplete' : undefined);
  const meter = metrics.getMeter('happykid-catalog');
  try {
    meter.createHistogram('catalog.load.duration', { unit: 'ms' }).record(elapsedMs, { outcome });
    span.setAttribute('job.outcome', outcome);
    if (reason) {
      meter.createCounter('catalog.load.failures').add(1, { reason });
      span.setAttribute('error.type', reason);
      span.setStatus({ code: SpanStatusCode.ERROR });
    }
    if (result) {
      const { embeddings, ...totals } = result;
      const records = meter.createGauge('catalog.load.records');
      const coverage = meter.createGauge('catalog.load.embeddings');
      for (const [table, count] of Object.entries(totals)) records.record(count, { table });
      for (const [state, count] of Object.entries(embeddings)) coverage.record(count, { state });
      span.setAttribute('embeddings.pending', embeddings.pending);
    }
    span.end();
  } catch {
    /* Export failure cannot change the database result. */
  }
  return {
    event: 'catalog.fixtures.load',
    runId,
    providerMode: 'fixture',
    outcome,
    elapsedMs,
    externalProviderCalls: 0,
    costEurCents: 0,
    reason,
    field: error?.field,
    ...result,
  };
}
