import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-proto';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace-base';

/**
 * Start telemetry when an exporter is configured.
 *
 * @param endpoint - Optional telemetry destination.
 * @param serviceName - Service identifier.
 * @returns SDK for shutdown when enabled.
 */
export function startTelemetry(
  endpoint?: string,
  serviceName = 'happykid-api',
): NodeSDK | undefined {
  if (!endpoint) return;
  const base = endpoint.replace(/\/$/, '');
  const sdk = new NodeSDK({
    serviceName,
    autoDetectResources: false,
    logRecordProcessors: [],
    spanProcessors: [
      new BatchSpanProcessor(
        new OTLPTraceExporter({ url: base + '/v1/traces', timeoutMillis: 1500 }),
        { maxQueueSize: 512, maxExportBatchSize: 64, exportTimeoutMillis: 2000 },
      ),
    ],
    metricReader: new PeriodicExportingMetricReader({
      exporter: new OTLPMetricExporter({ url: base + '/v1/metrics', timeoutMillis: 1500 }),
      exportTimeoutMillis: 2000,
    }),
  });
  sdk.start();
  return sdk;
}
