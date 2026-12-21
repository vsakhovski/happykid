# Phase 01 · Project foundation

**Status** Verified on 2026-12-18 · **Dependencies** None · Phase 02 remains unstarted.

The first deliverable is a local HappyKid shell that can prove the browser, API and spatial database work together without calling a paid service. A developer should be able to start it from a clean checkout, see the active mode and distinguish a database outage from an application failure.

This is the first part of [MVP milestone 1](../MVP.md#delivery-milestones). Phases 02–05 complete the searchable catalog. See the [roadmap](README.md), [architecture](../ARCHITECTURE.md) and [decision records](../DECISIONS.md).

## Starting point and boundaries

The initial workspace contained `AGENTS.md` only. Planning found Node.js 24.19.0 and npm 11.17.0 on Windows. Neither `psql` nor Docker was on the inspected PATH. Database connectivity has yet to be verified. No workspace manifest, lockfile, app, CI or test runner exists.

- Cover the foundations of [NFR-I18N-01, NFR-OBS-01, NFR-PRIV-01 and NFR-RUN-01](../PRODUCT.md#operational-requirements).
- Preserve the existing documentation and `AGENTS.md`. Review the proposed dependency set with the owner before introducing major dependencies.
- Deliver only the application shell, shared health contract, configuration, migration mechanism, PostGIS check, baseline telemetry and smoke tests.
- Leave venue tables, fixtures, recommendations, conversational extraction, discovery, scheduled execution, paid integrations and production deployment to later phases. No production credentials are needed.

## Implemented files and ownership

| Location                                                          | Responsibility                                                                                |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `package.json`, `package-lock.json`, `.gitignore`, `.env.example` | Private npm workspace, pinned resolutions, local configuration template and root commands     |
| `tsconfig.base.json` and project TypeScript configs               | Shared strict checks with separate browser and Node targets                                   |
| `packages/shared/src/health.ts`                                   | Runtime-validated public health response and inferred TypeScript type                         |
| `apps/api/src/config.ts`, `app.ts`, `server.ts`                   | Environment validation, testable Fastify app factory and executable entry point               |
| `apps/api/src/db/` and `database/migrations/`                     | Connection pool, migration command, migration history and PostGIS bootstrap                   |
| `apps/api/src/observability/`                                     | Telemetry initialization, sanitized logging and request duration                              |
| `apps/web/src/app/` and `apps/web/proxy.conf.mjs`                 | Standalone Angular shell, English labels, loading/error states and same-origin local requests |
| `scripts/dev.mjs`                                                 | Start and stop the two local processes together on Windows and Linux                          |
| `tests/integration/` and `tests/e2e/`                             | Real database checks and browser smoke test                                                   |

## Implementation sequence

Each step has an independent check. Record the command, outcome and any deviation in the [verification record](#verification-record) before moving on.

### 1. Establish the workspace

- [x] Create a private npm root with workspaces `apps/web`, `apps/api` and `packages/shared`. Use one root lockfile. Keep the existing repository root intact.
- [x] Target Node.js 24, npm 11, Angular 22 and a TypeScript version compatible with its compiler. Use ESM in Node, strict TypeScript and strict Angular template checking. Use the Angular CLI directly without Nx or a second workspace manager.
- [x] Use Fastify for HTTP, `pg` for PostgreSQL, Zod for validated contracts, Vitest for unit and integration tests and Playwright for the browser smoke test. Keep server dependencies out of the web bundle.
- [x] Export compiled JavaScript and type declarations from the shared package. Build shared first, then API and web. Keep database and environment access inside the API.
- [x] Ignore local secrets, generated output, dependencies, test artifacts and editor caches. Track the lockfile, migrations and environment template.

**Check** — A clean `npm ci` followed by `npm run build` and `npm test` succeeds without an API key or database connection. A contract test rejects an unexpected health status.

### 2. Establish configuration and safe defaults

- [x] Load the root environment on the server. Validate it once at process startup. Document the settings below in `.env.example` using non-secret placeholders.
- [x] Distinguish invalid configuration from unavailable infrastructure. Missing or malformed database configuration fails startup with the field name only. A temporarily unreachable, correctly configured database leaves the process live and unready.
- [x] Keep `fixture` as the only usable provider mode in this phase. Reject unsupported modes explicitly. Later provider implementations must never fall back from fixtures to live traffic.
- [x] Set the UI language to English and formatting locale to `en-GB`. Keep EUR, Bonn and `Europe/Berlin` in market settings. Expose no credential, database URL or OTLP secret to the browser.

| Setting                       | Phase 01 behavior                                                                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                | Required for API and migration commands. Use a dedicated local development database.                                                       |
| `TEST_DATABASE_URL`           | Required for database tests only. Refuse a missing target or the same host, port and database as development, even with a different login. |
| `PROVIDER_MODE`               | Defaults to `fixture`. No OpenAI or geocoding credentials.                                                                                 |
| `PORT`                        | Default 3000, bound to loopback in local development. Web dev server uses 4200.                                                            |
| `LOG_LEVEL`                   | Default `info`. Validate against supported Pino levels.                                                                                    |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Optional. If absent, do not start a network exporter.                                                                                      |
| `BROWSER_DIAGNOSTICS_ENABLED` | Defaults to false. Browser diagnostics arrive in Phase 12.                                                                                 |

**Check** — Exercise valid defaults, invalid ports and URLs, unsupported provider mode, isolated test targets and missing variables. Test that sentinel credentials are absent from returned errors and logs.

### 3. Prove spatial database access

- [x] Document how to point the app at a PostgreSQL instance with PostGIS installed. Support an existing server. A container runtime is optional.
- [x] Add `npm run db:migrate`. Use one dedicated connection, an advisory lock, ordered SQL files and a migration history table with version and checksum. Apply each pending migration in a transaction. Release the lock and close the connection on every exit.
- [x] In `0001_postgis.sql` enable PostGIS if available and permitted. When the role cannot enable the extension, provide a precise operator instruction to enable PostGIS in that database, then rerun the command. Do not retry with elevated credentials automatically.
- [x] Verify a WGS84 geography point and `ST_DWithin` using a small spatial query. No venue or parent data is needed.
- [x] Check `SELECT name, default_version FROM pg_available_extensions WHERE name = 'vector'` in both databases. Record availability for Phase 02. Do not block Phase 01 readiness on pgvector. Phase 02 owns enabling the approved extension and migrating vector storage. See [ADR-018](../DECISIONS.md#adr-018--semantic-similarity-in-postgresql).
- [x] Keep migrations explicit. Starting the API must never modify the schema. Reject edits to an applied migration and use the next numbered migration for corrections.

**Check** — On a dedicated test database, migrate twice and verify a single application of the migration. Test rollback using a deliberately failing migration in an isolated test schema. Confirm spatial operations work. A database outage must complete the readiness check with a bounded error.

### 4. Implement a small, testable HTTP boundary

- [x] Separate `buildApp` from process startup so tests can inject the readiness probe and log sink. Use one connection pool per API process.
- [x] Provide the two routes below. Validate public output with the shared schema. Keep failure details in sanitized server diagnostics.
- [x] Limit the database readiness probe to two seconds including connection acquisition. Check connectivity, required migration and PostGIS availability. Bound the query itself and return the connection on every path.
- [x] Stop accepting requests, close Fastify and release database resources on normal shutdown. No external monitoring or AI service participates in readiness.

| Request             | Successful response                               | Failure behavior                                                                                                          |
| ------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `GET /health/live`  | `200 {"status":"ok"}`                             | Independent of the database. A stopped process cannot answer.                                                             |
| `GET /health/ready` | `200 {"status":"ready","providerMode":"fixture"}` | `503 {"status":"unavailable","providerMode":"fixture"}` for a missing migration, missing PostGIS or unavailable database. |

**Check** — Use Fastify injection for success, timeout and missing-extension paths. Verify live stays 200 while ready is 503. Restore the dependency and verify readiness recovers without restarting the API.

### 5. Add baseline observability

- [x] Configure sanitized Pino JSON logs. Generate a request ID, return it in `X-Request-Id` and add trace and span identifiers when sampled. Record route template, method, status and elapsed time.
- [x] Initialize the OpenTelemetry SDK before the instrumented application code. Start with one HTTP server span, a readiness probe span and a request-duration histogram. Use in-memory exporters during tests.
- [x] Avoid duplicate default access logs, raw URLs, query strings, SQL values, headers, message bodies, stack traces containing user input and environment dumps. Do not use request IDs as metric labels.
- [x] Bound exporter retries and shutdown time. A failed exporter must leave HTTP behavior unchanged. Phase 12 owns full instrumentation and incident scenarios.

**Check** — Assert correlation across one ready request, one trace and a duration measurement. Send a unique privacy sentinel in a query and header and verify it never appears in logs, spans or metrics. Repeat the smoke request with export disabled and a failing test exporter.

### 6. Connect the browser shell

- [x] Create a standalone Angular screen with a HappyKid heading, an **Internal fixture demo** label, readiness status and a retry action. Use typed English messages and a visible status region accessible to assistive technology.
- [x] Request `/health/ready` once on load and on explicit retry. Show loading, ready and unavailable states. Handle a malformed body or lost connection as unavailable. Do not poll continuously.
- [x] Proxy `/health` and future `/api` requests through the Angular dev server. Use relative URLs so the browser needs no server secrets or permissive CORS configuration.
- [x] Make `npm run dev` start both processes, print the local URL and stop both on interruption or startup failure. Surface port conflicts clearly.
- [x] Add a Playwright smoke test for the ready path and an intercepted 503 followed by a successful retry. Check desktop and a 375 px viewport. Block unexpected external browser requests.

**Check** — From a clean checkout, complete the setup sequence below. A user can reach the ready state without any model, discovery or monitoring account.

## Verification sequence

These commands reproduce the checks after setting up the prerequisites in the [root guide](../../README.md#phase-01-local-setup). Configure distinct development and test URLs before the database steps.

```powershell
npm.cmd ci
if (-not (Test-Path .env)) { Copy-Item -LiteralPath .env.example -Destination .env }
npm.cmd run build
npm.cmd test
npm.cmd run db:migrate
npm.cmd run db:migrate
npm.cmd run test:integration
npx.cmd playwright install chromium
npm.cmd run test:e2e
npm.cmd run dev
```

The browser install is a one-time tool setup when Chromium is absent. Tests should start their own isolated local servers. With the final development server running, check `http://localhost:4200` and both health routes through the proxy.

## Failure handling and recovery

| Failure                                   | Expected action                                                                                                                |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Unsupported Node or compiler version      | Report the compatibility problem before scaffolding further packages. Pin compatible versions without forcing peer resolution. |
| Database tools absent locally             | Use the configured PostgreSQL service through `pg`. Record any unmet PostGIS prerequisite.                                     |
| Migration fails                           | Roll back the current transaction, leave earlier history intact and exit nonzero. No automatic drops or resets.                |
| API unavailable while the browser is open | Preserve the page and show a retry option. Never present an offline dependency as healthy.                                     |
| Exporter unreachable                      | Keep serving. Emit a bounded diagnostic without exposing the destination credentials.                                          |

## Definition of done

- [x] All six checks pass, including the real PostGIS integration test and browser smoke test. Explicitly record anything blocked.
- [x] Clean installation is reproducible with one lockfile and no paid-provider access. No secrets appear in source, logs or browser assets.
- [x] `npm run dev` and shutdown work on the target Windows workspace. Readiness is distinct from liveness.
- [x] Replace the planned portions of the [root setup guide](../../README.md) with verified instructions for this phase only. Keep later commands marked as planned.
- [x] Update the [phase index](README.md), record dependency decisions and hand Phase 02 a working migration path, isolated database tests and shared runtime contracts.

## Verification record

Verified on Windows with Node.js 24.19.0 and npm 11.17.0. All checks used local resources after tool installation. No AI, source retrieval or phase 02 work was performed.

| Step | Evidence to record                                         | Outcome                                                                                                                                                                                                                         |
| ---- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | `npm ci --no-audit --no-fund`, `npm run build`, `npm test` | Passed. Angular 22.3.4, TypeScript 6.0.3, Fastify 5.12.10. Browser and API compiled.                                                                                                                                            |
| 2    | `npm test`                                                 | Passed. Three contract/configuration tests cover fixture defaults, invalid settings and target isolation. `.env` is ignored.                                                                                                    |
| 3    | `npm run db:migrate` twice, `npm run test:integration`     | Passed against `happykid_dev` and `happykid_test`. PostgreSQL 17.12, PostGIS 3.7.0. Spatial probe true, one migration, checksum rejection and isolated rollback verified. Both database checks reported vector 1.0.0 available. |
| 4    | `npm test` and loopback outage check                       | Passed. Live 200 and ready 503 with unavailable database, injected recovery to 200, two-second deadline.                                                                                                                        |
| 5    | `npm test` with in-memory OTel exporters                   | Passed. Correlated request and probe spans, sanitized log and histogram, exporter failure and disabled-export paths. Six unit tests total across steps 2, 4 and 5.                                                              |
| 6    | `npm run test:e2e`, `npm run dev`, direct proxy requests   | Four Chromium tests passed at 1280 and 375 px. Verified HTTP 200 on both proxy routes, Ctrl+C and released ports. Port conflict exits with code 1.                                                                              |

## Implementation notes and deviations

- The approved dependencies were installed using the root lockfile. The newest OpenTelemetry packages had incompatible peer requirements. The SDK and exporters use 0.212.0 with 2.5.1 metrics and tracing. See [ADR-014](../DECISIONS.md#adr-014--vendor-neutral-observability) for npm deprecation notices.
- Angular uses `proxy.conf.mjs` instead of static JSON to honor a configurable API port separately from the browser port. E2E uses ports 13000 and 14200. The launcher disconnects parent IPC during shutdown to avoid hanging on startup failure.
- Initial database credentials were unavailable. Temporary test clusters were cleaned up. The recorded database results come from the configured development and test databases.
- No pgvector migration, venue schema or fixture dataset was created. The only migration is `0001_postgis.sql`. Browser diagnostics remain deferred.
