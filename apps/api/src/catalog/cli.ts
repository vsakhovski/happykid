import pg from 'pg';

import { config } from '../config.js';
import { diagnostics } from '../diagnostics.js';
import { startTelemetry } from '../observability/instrumentation.js';

async function main(): Promise<void> {
  const settings = config();
  let sdk;
  try {
    sdk = startTelemetry(settings.OTEL_EXPORTER_OTLP_ENDPOINT, 'happykid-catalog');
  } catch {
    diagnostics.warn(
      { event: 'catalog.telemetry_unavailable', phase: 'startup' },
      'catalog telemetry unavailable',
    );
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
      .catch((): void =>
        diagnostics.warn(
          { event: 'catalog.telemetry_unavailable', phase: 'shutdown' },
          'telemetry shutdown failed',
        ),
      );
  }
}
main().catch((): void => {
  diagnostics.error(
    { event: 'catalog.startup_failed' },
    'catalog startup failed | check DATABASE_URL and PROVIDER_MODE=fixture',
  );
  process.exitCode = 1;
});
