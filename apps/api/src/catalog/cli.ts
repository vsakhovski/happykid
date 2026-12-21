import pg from 'pg';
import { config } from '../config.js';
import { startTelemetry } from '../observability/instrumentation.js';

async function main(): Promise<void> {
  const settings = config();
  let sdk;
  try {
    sdk = startTelemetry(settings.OTEL_EXPORTER_OTLP_ENDPOINT, 'happykid-catalog');
  } catch {
    console.warn('{"event":"catalog.telemetry_unavailable"}');
  }
  const pool = new pg.Pool({
    connectionString: settings.DATABASE_URL,
    connectionTimeoutMillis: 5000,
    statement_timeout: 60000,
    max: 1,
  });
  try {
    const { reportLoad } = await import('./report.js');
    const { loadFixtures } = await import('./load.js');
    const summary = await reportLoad(async (): ReturnType<typeof loadFixtures> => {
      const client = await pool.connect();
      try {
        return await loadFixtures(client);
      } finally {
        client.release(true);
      }
    });
    console.log(JSON.stringify(summary));
    if (summary.outcome !== 'success') process.exitCode = 1;
  } finally {
    await pool.end();
    await sdk
      ?.shutdown()
      .catch((): void => console.warn('{"event":"catalog.telemetry_unavailable"}'));
  }
}
main().catch((): void => {
  console.error(
    '{"event":"catalog.startup_failed","hint":"Check DATABASE_URL and PROVIDER_MODE=fixture"}',
  );
  process.exitCode = 1;
});
