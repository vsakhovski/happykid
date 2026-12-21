import { expect, test } from 'vitest';
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base';
import {
  InMemoryMetricExporter,
  PeriodicExportingMetricReader,
  AggregationTemporality,
} from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { buildApp } from '../../apps/api/src/app.js';

test('liveness survives missing migration, extension, outage and recovery', async () => {
  let check = async () => false;
  const app = buildApp({ level: 'silent', check: () => check() });
  try {
    expect((await app.inject('/health/live')).json()).toEqual({ status: 'ok' });
    expect((await app.inject('/health/ready')).statusCode).toBe(503);
    check = async () => {
      throw Error('private database details');
    };
    const failure = await app.inject('/health/ready');
    expect(failure.json()).toEqual({ status: 'unavailable', providerMode: 'fixture' });
    expect((await app.inject('/health/live')).statusCode).toBe(200);
    check = async () => true;
    expect((await app.inject('/health/ready')).json()).toEqual({
      status: 'ready',
      providerMode: 'fixture',
    });
  } finally {
    await app.close();
  }
});

test('readiness deadline bounds an unresponsive probe', async () => {
  const app = buildApp({ level: 'silent', check: () => new Promise(() => {}) });
  try {
    const start = Date.now();
    expect((await app.inject('/health/ready')).statusCode).toBe(503);
    expect(Date.now() - start).toBeLessThan(2500);
  } finally {
    await app.close();
  }
});

test('correlates sanitized telemetry and ignores exporter failure', async () => {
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
  const app = buildApp({ sink: { write: (msg) => logs.push(msg) }, check: async () => true });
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
    const parent = spans.find((s) => s.name === 'GET /health/ready')!;
    const child = spans.find((s) => s.name === 'database.readiness')!;
    expect(child.parentSpanContext?.spanId).toBe(parent.spanContext().spanId);
    expect(logs).toHaveLength(1);
    expect(JSON.parse(logs[0]!)).toMatchObject({
      reqId: res.headers['x-request-id'],
      traceId: parent.spanContext().traceId,
      spanId: parent.spanContext().spanId,
      route: '/health/ready',
      status: 200,
    });
    const data = metrics.getMetrics();
    expect(JSON.stringify(data)).toContain('http.server.request.duration');
    expect(
      JSON.stringify([logs, spans.map((s) => [s.name, s.attributes, s.events]), data]),
    ).not.toContain('SECRET_MARKER');
    traces.export = (_, cb) => cb({ code: 1, error: Error('test exporter offline') });
    expect((await app.inject('/health/ready')).statusCode).toBe(200);
  } finally {
    await app.close();
    await sdk.shutdown();
  }
});
