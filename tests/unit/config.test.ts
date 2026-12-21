import { expect, test } from 'vitest';

import { config, testDatabase } from '../../apps/api/src/config.js';
import { readiness } from '../../packages/shared/src/health.js';

const env = { DATABASE_URL: 'postgresql://dev@localhost/demo' };
test('defaults and public contract', (): void => {
  expect(config(env)).toMatchObject({ PORT: 3000, PROVIDER_MODE: 'fixture', LOG_LEVEL: 'info' });
  expect(readiness.safeParse({ status: 'unknown', providerMode: 'fixture' }).success).toBe(false);
});
test('rejects invalid settings by name only', (): void => {
  for (const key of [
    'DATABASE_URL',
    'PORT',
    'PROVIDER_MODE',
    'OTEL_EXPORTER_OTLP_ENDPOINT',
    'LOG_LEVEL',
    'BROWSER_DIAGNOSTICS_ENABLED',
  ]) {
    expect((): unknown => config({ ...env, [key]: 'private-marker' })).toThrow(
      'Invalid configuration: ' + key,
    );
  }
  expect((): unknown => config({})).toThrow('DATABASE_URL');
  expect((): unknown => config({ ...env, PORT: '65536' })).toThrow('PORT');
});
test('isolates database targets', (): void => {
  for (const value of [
    undefined,
    'postgres://test@localhost:5432/demo',
    'postgres://127.0.0.1/demo',
    'postgres://localhost/test?database=demo',
  ]) {
    expect((): unknown => testDatabase({ ...env, TEST_DATABASE_URL: value })).toThrow(
      'TEST_DATABASE_URL',
    );
  }
  expect(testDatabase({ ...env, TEST_DATABASE_URL: 'postgres://localhost/test' })).toBe(
    'postgres://localhost/test',
  );
});
