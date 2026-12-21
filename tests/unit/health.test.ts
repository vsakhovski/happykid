import { defined } from '@happykid/shared/defined';
import type { Attributes } from '@opentelemetry/api';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import type { TimedEvent } from '@opentelemetry/sdk-trace-base';
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { expect, test } from 'vitest';

import { buildApp } from '../../apps/api/src/app.js';

test('liveness survives missing migration, extension, outage and recovery', async (): Promise<void> => {
  let check = async (): Promise<boolean> => false;
  const logs: string[] = [];
  const app = buildApp({
    sink: { write: (msg): number => logs.push(msg) },
    check: (): Promise<boolean> => check(),
  });
  try {
    expect((await app.inject('/health/live')).json()).toEqual({ status: 'ok' });
    expect((await app.inject('/health/ready')).statusCode).toBe(503);
    check = async (): Promise<never> => {
      throw Error('private database details');
    };
    const failure = await app.inject('/health/ready');
    expect(JSON.parse(defined(logs.at(-1)))).toMatchObject({
      event: 'http.completed',
      level: 50,
      status: 503,
      reqId: failure.headers['x-request-id'],
    });
    expect(logs.join('')).not.toContain('private database details');
    expect(failure.json()).toEqual({ status: 'unavailable', providerMode: 'fixture' });
    expect((await app.inject('/health/live')).statusCode).toBe(200);
    check = async (): Promise<true> => true;
    expect((await app.inject('/health/ready')).json()).toEqual({
      status: 'ready',
      providerMode: 'fixture',
    });
  } finally {
    await app.close();
  }
});

test('readiness deadline bounds an unresponsive probe', async (): Promise<void> => {
  const app = buildApp({
    level: 'silent',
    check: (): Promise<boolean> => new Promise((): void => {}),
  });
  try {
    const start = Date.now();
    expect((await app.inject('/health/ready')).statusCode).toBe(503);
    expect(Date.now() - start).toBeLessThan(2500);
  } finally {
    await app.close();
  }
});

test('correlates sanitized telemetry and ignores exporter failure', async (): Promise<void> => {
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
  const app = buildApp({
    sink: { write: (msg): number => logs.push(msg) },
    check: async (): Promise<true> => true,
  });
  try {
    const res = await app.inject({
      url: '/health/ready?q=SECRET_MARKER',
      headers: {
        authorization: 'SECRET_MARKER',
        'x-request-id': 'SECRET_MARKER',
      },
    });
    expect(res.statusCode).toBe(200);
    await reader.forceFlush();
    const spans = traces.getFinishedSpans();
    const parent = defined(spans.find((s): boolean => s.name === 'GET /health/ready'));
    const child = defined(spans.find((s): boolean => s.name === 'database.readiness'));
    expect(child.parentSpanContext?.spanId).toBe(parent.spanContext().spanId);
    expect(logs).toHaveLength(1);
    expect(JSON.parse(defined(logs[0]))).toMatchObject({
      event: 'http.completed',
      msg: 'request completed',
      level: 30,
      method: 'GET',
      elapsed: expect.any(Number),
      reqId: res.headers['x-request-id'],
      traceId: parent.spanContext().traceId,
      spanId: parent.spanContext().spanId,
      route: '/health/ready',
      status: 200,
    });
    const data = metrics.getMetrics();
    expect(JSON.stringify(data)).toContain('http.server.request.duration');
    expect(
      JSON.stringify([
        logs,
        spans.map((s): (string | Attributes | TimedEvent[])[] => [s.name, s.attributes, s.events]),
        data,
      ]),
    ).not.toContain('SECRET_MARKER');
    traces.export = (_, cb): void => cb({ code: 1, error: Error('test exporter offline') });
    expect((await app.inject('/health/ready')).statusCode).toBe(200);
  } finally {
    await app.close();
    await sdk.shutdown();
  }
});
