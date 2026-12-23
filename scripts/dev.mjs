import { fork, spawnSync } from 'node:child_process';

import { config, testDatabase } from '../apps/api/dist/config.js';
import { diagnostics } from '../apps/api/dist/diagnostics.js';

const testing = process.argv.includes('--test');
if (testing || process.argv.includes('--offline') || process.env.CI) {
  process.env.PLANNING_MODE = 'fixture';
  delete process.env.OPENAI_API_KEY;
}
const webPort = testing ? '14200' : '4200';
let settings;
try {
  if (testing) {
    process.env.DATABASE_URL = testDatabase();
    process.env.PORT = '13000';
    delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
    const migration = spawnSync(process.execPath, ['apps/api/dist/db/cli.js'], {
      stdio: 'inherit',
    });
    if (migration.status !== 0) process.exit(1);
    const loaded = spawnSync(process.execPath, ['apps/api/dist/catalog/cli.js'], {
      stdio: 'inherit',
    });
    if (loaded.status !== 0) process.exit(1);
  }
  settings = config();
} catch {
  diagnostics.error(
    { event: 'dev.configuration_invalid', testing },
    'check environment settings and separate test database',
  );
  process.exit(1);
}
const debugOpenAI =
  process.env.PLANNING_MODE === 'live'
    ? process.argv.filter((arg) => arg === '--debug-openai' || arg === '--debug-openai-messages')
    : [];
const api = fork('apps/api/dist/server.js', debugOpenAI, {
  execArgv: [],
});
let web;
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  if (process.connected) process.disconnect();
  if (web?.exitCode === null) web.kill();
  if (api.connected) api.send('stop', () => {});
  setTimeout(() => {
    if (api.exitCode === null) api.kill();
  }, 6000).unref();
}

function monitor(child, label) {
  child.once('error', () => {
    diagnostics.error(
      { event: 'dev.startup_failed', component: label },
      'component startup failed',
    );
    stop(1);
  });
  child.once('exit', (code) => {
    if (!stopping) {
      diagnostics.error(
        { event: 'dev.unexpected_exit', component: label, code },
        'component exited | check for port conflicts',
      );
      stop(code || 1);
    }
  });
}
monitor(api, 'API');
api.once('message', (message) => {
  if (message !== 'ready' || stopping) return;
  const env = {
    ...process.env,
    PORT: webPort,
    HK_API_PORT: String(settings.PORT),
    NG_CLI_ANALYTICS: 'false',
  };
  for (const key of [
    'OPENAI_API_KEY',
    'DATABASE_URL',
    'TEST_DATABASE_URL',
    'OTEL_EXPORTER_OTLP_ENDPOINT',
  ])
    delete env[key];
  web = fork(
    '../../node_modules/@angular/cli/bin/ng.js',
    ['serve', '--host', '127.0.0.1', '--port', webPort],
    { cwd: 'apps/web', execArgv: [], env, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] },
  );
  monitor(web, 'Angular');
  diagnostics.info(
    { event: 'dev.starting', address: 'http://127.0.0.1:' + webPort },
    'starting planner',
  );
});
process.once('SIGINT', () => stop(0));
process.once('SIGTERM', () => stop(0));
if (process.connected)
  process.once('message', (msg) => {
    if (msg === 'stop') stop(0);
  });
