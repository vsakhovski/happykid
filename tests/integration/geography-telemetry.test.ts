import http from 'node:http';
import https from 'node:https';

import { defined } from '@happykid/shared/defined';
import type { Attributes, AttributeValue, SpanStatus } from '@opentelemetry/api';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import type { TimedEvent } from '@opentelemetry/sdk-trace-base';
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { expect, test, vi } from 'vitest';

import { buildApp } from '../../apps/api/src/app.js';
import { readFixtures } from '../../apps/api/src/catalog/fixtures.js';
import { restoreCatalog } from '../../apps/api/src/catalog/persist.js';
import { createGeography } from '../../apps/api/src/geography/index.js';
import { withCatalog } from './catalog-db.js';

test('geography is offline, reports only bounded outcomes and survives exporter failure', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    await restoreCatalog(db, await readFixtures());
    const logs: string[] = [];
    const traces = new InMemorySpanExporter();
    const metrics = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter: metrics });
    const sdk = new NodeSDK({
      autoDetectResources: false,
      logRecordProcessors: [],
      metricReader: reader,
      spanProcessors: [new SimpleSpanProcessor(traces)],
    });
    sdk.start();
    const { lookup, candidates } = createGeography(db, { DEFAULT_POSTAL_RADIUS_KM: 10 });
    const app = buildApp({
      lookup,
      check: async (): Promise<true> => true,
      sink: { write: (msg): number => logs.push(msg) },
    });
    const forbid = (): never => {
      throw Error('unexpected network request');
    };
    const requests = [
      vi.spyOn(globalThis, 'fetch').mockImplementation(forbid),
      vi.spyOn(http, 'request').mockImplementation(forbid),
      vi.spyOn(https, 'request').mockImplementation(forbid),
    ];
    const criteria = { location: { kind: 'postalCode', placeId: 'fixture:bonn:53111' } };
    try {
      expect((await app.inject('/api/places?q=53111')).statusCode).toBe(200);
      expect((await app.inject('/api/places?q=SECRET_LOCATION')).json().status).toBe('unknown');
      await candidates(criteria);
      const timeout = (): never => {
        throw Object.assign(Error('SECRET_SQL 50.73'), { code: 'ETIMEDOUT' });
      };
      vi.spyOn(db, 'query').mockImplementationOnce(timeout).mockImplementationOnce(timeout);
      expect((await app.inject('/api/places?q=53111')).statusCode).toBe(503);
      await expect(candidates(criteria)).rejects.toMatchObject({ code: 'ETIMEDOUT' });
      await reader.forceFlush();
      const spans = traces.getFinishedSpans();
      const parent = defined(spans.find((s): boolean => s.name === 'GET /api/places'));
      const lookups = spans.filter((s): boolean => s.name === 'geography.lookup');
      expect(defined(lookups[0]).parentSpanContext?.spanId).toBe(parent.spanContext().spanId);
      expect(lookups.map((s): AttributeValue | undefined => s.attributes.outcome)).toEqual([
        'resolved',
        'unknown',
        'unavailable',
      ]);
      const queries = spans.filter((s): boolean => s.name === 'geography.candidates');
      expect(defined(queries[0]).attributes).toMatchObject({
        area: 'postalCode',
        'candidate.count': 21,
      });
      expect(defined(queries[1]).attributes.outcome).toBe('unavailable');
      const data = metrics.getMetrics();
      expect(JSON.stringify(data)).toContain('geography.duration');
      expect(JSON.stringify(data)).toContain('geography.candidates');
      const events = spans.map((s): (string | Attributes | TimedEvent[] | SpanStatus)[] => [
        s.name,
        s.attributes,
        s.events,
        s.status,
      ]);
      // Check textual fields without matching random trace IDs or numeric timestamps.
      const dimensions = data.flatMap((batch): Attributes[] =>
        batch.scopeMetrics.flatMap((scope): Attributes[] =>
          scope.metrics.flatMap((metric): Attributes[] =>
            metric.dataPoints.map((point): Attributes => point.attributes),
          ),
        ),
      );
      expect(JSON.stringify([events, dimensions])).not.toMatch(/SECRET|53111|fixture:bonn|50\.73/);
      expect(logs.join('')).not.toMatch(/SECRET|fixture:bonn|\?q=|"53111"/);
      traces.export = (_, cb): void => cb({ code: 1, error: Error('offline') });
      expect((await app.inject('/api/places?q=53111')).statusCode).toBe(200);
      expect((await candidates(criteria)).candidates).toHaveLength(21);
      for (const request of requests) expect(request).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
      await app.close();
      await sdk.shutdown();
    }
  }));
