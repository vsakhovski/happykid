import { z } from 'zod';

const database = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return (
      /^postgres(ql)?:\/\//i.test(value) &&
      !!url.hostname &&
      /^\/[\w.-]+$/.test(url.pathname) &&
      !url.search &&
      !url.hash &&
      url.port !== '0'
    );
  } catch {
    return false;
  }
});

const settings = z.object({
  DATABASE_URL: database,
  PROVIDER_MODE: z.literal('fixture').default('fixture'),
  DEFAULT_POSTAL_RADIUS_KM: z.coerce
    .number()
    .positive()
    .max(Number.MAX_VALUE / 1000)
    .default(10),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']).default('info'),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
  BROWSER_DIAGNOSTICS_ENABLED: z.enum(['true', 'false']).default('false'),
});

export function config(env = process.env) {
  const result = settings.safeParse(env);
  if (!result.success) {
    throw new Error(
      'Invalid configuration: ' + result.error.issues.map((i) => i.path[0]).join(', '),
    );
  }
  return result.data;
}

export function testDatabase(env = process.env) {
  const dev = config(env).DATABASE_URL;
  const test = database.safeParse(env.TEST_DATABASE_URL);
  const target = (value: string) => {
    const { hostname, port, pathname } = new URL(value);
    const host = ['localhost', '127.0.0.1', '[::1]'].includes(hostname.toLowerCase())
      ? 'local'
      : hostname.toLowerCase();
    return host + ':' + (port || '5432') + pathname;
  };
  if (!test.success || target(test.data) === target(dev)) {
    throw new Error('TEST_DATABASE_URL must identify a separate database');
  }
  return test.data;
}
