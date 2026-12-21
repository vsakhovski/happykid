import { config } from './config.js';
import { startTelemetry } from './observability/instrumentation.js';

async function main(): Promise<void> {
  const settings = config();
  const sdk = startTelemetry(settings.OTEL_EXPORTER_OTLP_ENDPOINT);
  const { buildApp } = await import('./app.js');
  const { database, probe } = await import('./db/database.js');
  const pool = database(settings.DATABASE_URL);
  const { createGeography } = await import('./geography/index.js');
  const geography = createGeography(pool, settings);
  const { createSearch } = await import('./search/index.js');
  const { planningProvider } = await import('./planning/live.js');
  const app = buildApp({
    planning: planningProvider(pool),
    radius: settings.DEFAULT_POSTAL_RADIUS_KM,
    search: createSearch(pool, settings.DEFAULT_POSTAL_RADIUS_KM),
    level: settings.LOG_LEVEL,
    check: (): Promise<boolean> => probe(pool),
    lookup: geography.lookup,
  });
  app.addHook('onClose', async (): Promise<void> => {
    await pool.end();
  });
  let closing = false;
  async function close(): Promise<void> {
    if (closing) return;
    closing = true;
    const timer = setTimeout((): never => process.exit(1), 5000);
    timer.unref();
    await app.close();
    await sdk?.shutdown().catch((): void => console.warn('Telemetry shutdown failed'));
    process.disconnect?.();
  }
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
  process.on('message', (msg): void => {
    if (msg === 'stop') void close();
  });
  try {
    await app.listen({ port: settings.PORT, host: '127.0.0.1' });
    process.send?.('ready');
  } catch {
    await close();
    throw Error('API startup failed. Check PORT for conflicts.');
  }
}
main().catch((error): void => {
  console.error(
    error.message.startsWith('Invalid configuration:')
      ? error.message
      : 'API startup failed. Check PORT for conflicts.',
  );
  process.exitCode = 1;
});
