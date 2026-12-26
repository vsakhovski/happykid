import type { PlaceResolution, SearchLocation } from '@happykid/shared/geography';
import { context, metrics, type Span, SpanStatusCode, trace } from '@opentelemetry/api';

import type { config } from '../config.js';
import { geographicCandidates, type GeographicResult, InvalidLocation } from './candidates.js';
import { type Database, databaseUnavailable, lookupPlaces } from './lookup.js';

/**
 * Bind place resolution and candidate queries to a database.
 *
 * @param db - Database query service.
 * @param settings - Geographic search settings.
 * @returns Instrumented lookup and candidate operations.
 */
export function createGeography(
  db: Database,
  settings: Pick<ReturnType<typeof config>, 'DEFAULT_POSTAL_RADIUS_KM'>,
): {
  lookup: (
    query: string,
    parent?: Span,
    widerThan?: SearchLocation,
  ) => ReturnType<typeof lookupPlaces>;
  candidates: (criteria: unknown, parent?: Span) => ReturnType<typeof geographicCandidates>;
} {
  const tracer = trace.getTracer('happykid-api');
  const meter = metrics.getMeter('happykid-api');
  const duration = meter.createHistogram('geography.duration', { unit: 's' });
  const count = meter.createHistogram('geography.candidates', { unit: '{venue}' });

  async function observe<T extends PlaceResolution | GeographicResult>(
    operation: 'lookup' | 'candidates',
    run: () => Promise<T>,
    parent?: Span,
  ): Promise<T> {
    const span = tracer.startSpan(
      'geography.' + operation,
      {},
      parent ? trace.setSpan(context.active(), parent) : context.active(),
    );
    const started = performance.now();
    const attributes = { operation, outcome: 'success', area: 'unknown' };
    try {
      const result = await run();
      if ('status' in result) {
        attributes.outcome = result.status;
      } else {
        attributes.area = result.area.mode;
        const total = result.candidates.length;
        count.record(total, { area: attributes.area });
        span.setAttribute('candidate.count', total);
      }
      return result;
    } catch (error) {
      attributes.outcome =
        error instanceof InvalidLocation
          ? 'invalid_location'
          : databaseUnavailable(error)
            ? 'unavailable'
            : 'error';
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally {
      duration.record((performance.now() - started) / 1000, attributes);
      span.setAttributes(attributes);
      span.end();
    }
  }

  return {
    lookup: (
      query: string,
      parent?: Span,
      widerThan?: SearchLocation,
    ): Promise<import('@happykid/shared/geography').PlaceResolution> =>
      observe(
        'lookup',
        (): Promise<import('@happykid/shared/geography').PlaceResolution> =>
          lookupPlaces(db, query, widerThan),
        parent,
      ),
    candidates: (criteria: unknown, parent?: Span): Promise<GeographicResult> =>
      observe(
        'candidates',
        (): Promise<GeographicResult> =>
          geographicCandidates(db, criteria, settings.DEFAULT_POSTAL_RADIUS_KM),
        parent,
      ),
  };
}
