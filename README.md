# HappyKid

HappyKid helps parents find a children's birthday venue or hosted group activity in Bonn. A parent describes the occasion, checks the details in an editable form and compares offers by price, suitability and evidence from the venue.

**Phases 01–08 are implemented locally. Live verification is pending.** The mobile-first Angular planner supports manual search and recorded conversations and configurable live chat. The [local setup](#local-setup) loads a synthetic Bonn catalog with PostGIS coordinates and pgvector embeddings. The API resolves places. Internal functions filter geographic candidates, evaluate offerings and estimate prices. The search API returns ranked cards and widening suggestions. Local comparisons and editable enquiries are available. Automated venue discovery and maintenance remain [MVP goals](docs/MVP.md).

> “We’re planning a birthday for our daughter. She wants to invite five friends. They’re all aged 7–10. We’d like to bring our own food and cake.”

Choose **Try an example**, review the message and send it. Reply **Bonn, 18 April 2027** to see the activities. Try **She loves painting** or **There will be four adults** to refine the results. Use **+** to edit any preference, including those outside the recorded chat examples. Saving the last essential or editing a preference automatically refreshes results. Use the area badge to widen a local search or go back. Prices appear even without a budget, and the venue still needs to confirm the slot. The [Phase 06 plan](docs/plans/06-mobile-first-conversational-planner.md) covers a recorded birthday example and the complete manual search.

## Search API

After local setup, fixture loading and `npm.cmd run dev`, try the API directly in PowerShell.

```powershell
$body = '{"revision":1,"criteria":{"occasion":"birthday","date":"2027-04-18","location":{"kind":"city","placeId":"fixture:bonn:city"}}}'
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3000/api/search -ContentType application/json -Body $body
```

Read each response line as JSON. Expect 20 eligible offers, five initial recommendations and a terminal `done` event. Send `nextCursor` as `cursor` with unchanged criteria and revision to load more. Restart from page one on HTTP 409. All venues, curator picks and embeddings are synthetic. See [Phase 05](docs/plans/05-venue-search-and-ranking.md) for checks and tuning assumptions.

## Documentation

| If you want to…                                            | Read                                                               |
| ---------------------------------------------------------- | ------------------------------------------------------------------ |
| Understand the intended experience and scope               | [Product requirements](docs/PRODUCT.md)                            |
| See what the first release must demonstrate                | [Bonn MVP](docs/MVP.md)                                            |
| Understand the entire application, contracts and data flow | [Technical architecture](docs/ARCHITECTURE.md)                     |
| Understand the trade-offs behind the design                | [Decision records](docs/DECISIONS.md)                              |
| Find dependencies, tasks, tests and progress               | [Implementation plan index](docs/plans/README.md)                  |
| Inspect the foundation and verification results            | [01 · Project foundation](docs/plans/01-project-foundation.md)     |
| Inspect the six tables, relationships and fixture workflow | [02 · Database and catalog](docs/plans/02-database-and-catalog.md) |

## Initial local setup on Windows

Use steps 1–7 for the local application and integration tests. Builds and unit tests need no database.

### 1. Check the development tools

Open PowerShell and check for Node.js 24, npm 11 and Git.

```powershell
node --version
npm.cmd --version
git --version
```

The planning environment had Node.js 24.19.0, npm 11.17.0 and Git 2.55.0. Docker, global Angular and TypeScript installations, paid API keys and a monitoring account are optional for local fixture development.

### 2. Clone the HappyKid repository

In PowerShell, navigate to the folder where you want to keep the project. Clone the [HappyKid repository](https://github.com/vsakhovski/happykid) and enter the project folder.

```powershell
git clone https://github.com/vsakhovski/happykid.git
Set-Location .\happykid
```

If you already cloned the repository, open PowerShell in the existing project folder and continue with step 3.

### 3. Install PostgreSQL and PostGIS

1. Use the [PostgreSQL Windows installer](https://www.postgresql.org/download/windows/). PostgreSQL 17 is the suggested local version. Select PostgreSQL Server, pgAdmin 4, Stack Builder and Command Line Tools.
2. Keep port `5432` if available. Save the administrator password securely.
3. Open Stack Builder, select the installed PostgreSQL instance and choose **Spatial Extensions → PostGIS**. Alternatively, use the [matching PostGIS Windows installer](https://postgis.net/documentation/getting_started/install_windows/).

If you already have a compatible PostgreSQL server with PostGIS available, use it for the next step.

Semantic search also uses [pgvector](#6-install-pgvector-on-windows) in the same PostgreSQL instance. Phase 01 checks availability. Phase 02 requires the extension in both databases.

### 4. Create separate development and test databases

In pgAdmin, connect as the administrator. Under **Login/Group Roles**, create a role named `happykid`, set a unique local password and enable **Can login**. Leave superuser privileges disabled.

Open the Query Tool for the administrative `postgres` database. With auto-commit enabled, select and execute each statement separately.

```sql
CREATE DATABASE happykid_dev OWNER happykid;
CREATE DATABASE happykid_test OWNER happykid;
```

Use these databases only for HappyKid. Fixture loading and automated tests can change their contents.

### 5. Enable and verify PostGIS in both databases

Open the Query Tool for `happykid_dev` as the administrator and run the following SQL. Repeat in `happykid_test`. PostGIS must be enabled separately in each database.

```sql
CREATE EXTENSION IF NOT EXISTS postgis;
SELECT current_database(), version(), PostGIS_Full_Version();
```

Confirm that each result shows the expected database name and both version strings. If PostgreSQL reports that the extension is unavailable, check that Stack Builder installed PostGIS for the selected server version.

### 6. Install pgvector on Windows

Install the extension files **once per PostgreSQL installation** on the machine running the database. In pgAdmin, run this query against the target server first.

```sql
SELECT name, default_version, installed_version
FROM pg_available_extensions
WHERE name = 'vector';
```

If you see a row, skip the build and continue to step 7. A blank `installed_version` means the server has the files but the current database still needs the extension enabled.

If the query returns no rows, follow these [official pgvector Windows build instructions](https://github.com/pgvector/pgvector#windows), adapted for 64-bit PostgreSQL 17.

1. In Visual Studio Installer, install or modify Visual Studio or [Build Tools for Visual Studio](https://visualstudio.microsoft.com/downloads/). Select **Desktop development with C++**, including the MSVC x64 tools and Windows SDK.
2. From the Start menu, open **x64 Native Tools Command Prompt for VS** as administrator. The following commands use **Command Prompt** syntax. Run them one at a time and stop if any command fails.
3. Set `PGROOT` to the PostgreSQL installation directory containing `bin`, `include` and `lib`. Adjust the path if you installed another version or used a custom location.

```bat
set "PGROOT=C:\Program Files\PostgreSQL\17"
"%PGROOT%\bin\pg_config.exe" --version
dir "%PGROOT%\include\server\postgres.h"
where cl
where nmake
where git
```

Confirm that the major version matches the server from step 5, the header exists and all three tools are available. Build [pgvector v1.0.0](https://github.com/pgvector/pgvector/releases/tag/v1.0.0) in a fresh temporary directory outside the HappyKid workspace.

```bat
cd /d "%TEMP%"
git clone --branch v1.0.0 --depth 1 https://github.com/pgvector/pgvector.git happykid-pgvector-1.0.0
cd happykid-pgvector-1.0.0
nmake /F Makefile.win
nmake /F Makefile.win install
```

If the clone directory already exists, choose a fresh name in both commands. Rerun the availability query in pgAdmin. If it still returns no rows, confirm that pgAdmin is connected to the PostgreSQL installation identified by `PGROOT`.

### 7. Enable and verify pgvector in both databases

As the database administrator, run this block in the pgAdmin Query Tool for `happykid_dev`, then repeat it for `happykid_test`. The SQL extension name is `vector`.

```sql
CREATE EXTENSION IF NOT EXISTS vector;
SELECT current_database(), extversion
FROM pg_extension WHERE extname = 'vector';
SELECT 1 - ('[1,0,0]'::vector <=> '[1,0,0]'::vector) AS cosine_similarity;
```

Check that each database reports its own name, an extension version and a cosine similarity of `1` for the identical vectors. The [semantic search demo](docs/ARCHITECTURE.md#semantic-search-over-venue-descriptions) uses deterministic fixture embeddings and requires no separate vector server or embedding API key.

| Build problem                                                       | What to check                                                                                                                                              |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Missing `postgres.h`                                                | Verify `PGROOT` and the PostgreSQL server headers.                                                                                                         |
| Missing `cl` or `nmake`                                             | Verify the C++ workload and reopen the x64 Native Tools prompt.                                                                                            |
| Access denied during installation                                   | Run the x64 Native Tools prompt as administrator.                                                                                                          |
| Unresolved `float_to_shortest_decimal_bufn` on PostgreSQL 17.0–17.2 | Update to PostgreSQL 17.3 or later as described in the [Windows troubleshooting notes](https://github.com/pgvector/pgvector#installation-notes---windows). |

<a id="phase-01-local-setup"></a>

## Local setup

Use Node 24 (24.15 or newer), npm 11 and the two databases from steps 3–7. Both need PostGIS and pgvector. See the [Phase 03 verification record](docs/plans/03-geographical-search.md#verification-record).

### First run

From the project root in PowerShell, install the locked dependencies and create the local environment file if absent.

```powershell
npm.cmd ci
if (-not (Test-Path -LiteralPath .env)) {
    Copy-Item -LiteralPath .env.example -Destination .env
}
```

Edit `.env` before running migrations. Replace `PASSWORD` with the URL-encoded password for the `happykid` role. Adjust both ports if you changed the PostgreSQL default.

```dotenv
DATABASE_URL=postgresql://happykid:PASSWORD@localhost:5432/happykid_dev
TEST_DATABASE_URL=postgresql://happykid:PASSWORD@localhost:5432/happykid_test
PROVIDER_MODE=fixture
DEFAULT_POSTAL_RADIUS_KM=10
PORT=3000
LOG_LEVEL=info
BROWSER_DIAGNOSTICS_ENABLED=false
```

Keep `.env` out of version control. Leave `OTEL_EXPORTER_OTLP_ENDPOINT` unset for console-only development. The [demo runbook](docs/MVP.md#demo-runbook) describes the synthetic Bonn catalog and clock.

Before the first browser test, run `npx.cmd playwright install chromium` once after the project's Playwright dependency is installed.

### Load the catalog and start the application

Run these commands in PowerShell from the repository root.

```powershell
npm.cmd run db:migrate
npm.cmd run fixtures:load
npm.cmd run dev
```

Open `http://127.0.0.1:4200`. Expect **Internal fixture demo** and the planner. Connection failures show **Retry**. The Angular server proxies `/health` and `/api` to the loopback API on `PORT`. The browser reloads frontend changes. Restart the command after changing API or shared TypeScript. Stop both servers with Ctrl+C.

A 200 from `/health/live` indicates the API is running. A 503 from `/health/ready` means the connection, migrations, catalog tables or extensions need attention. Check the URL and both extensions, run the migration explicitly, then select **Retry**. Readiness works with an empty migrated catalog. Only simple PostgreSQL URLs without query parameters are supported.

### Check place lookup

After upgrading from Phase 02, rerun `npm.cmd run fixtures:load` to add Beuel-Mitte, the 53117 postal center and the new center aliases. With the development servers running, try these requests in another PowerShell window.

```powershell
Invoke-RestMethod 'http://127.0.0.1:4200/api/places?q=Beu'
Invoke-RestMethod 'http://127.0.0.1:4200/api/places?q=Bonn%20center'
Invoke-RestMethod 'http://127.0.0.1:4200/api/places?q=53117'
```

Expect suggestions for Beuel and Beuel-Mitte, then resolved results for Bonn-Zentrum and 53117 Bonn. Try `Demo%20quarter` for ambiguity or `01234` for an unsupported ZIP. A place lookup never selects a partial match.

The internal candidate query uses `DEFAULT_POSTAL_RADIUS_KM` only for ZIP searches. Omit it for 10 km or supply a positive, finite number and restart the API. Districts include nested areas. Bonn covers the supported market. The [Phase 03 plan](docs/plans/03-geographical-search.md) describes the API and internal filtering rules.

### Check offering evaluation

After upgrading from Phase 03, reload the fixtures to correct both climbing supervision policies. Run `npm.cmd test` for the evaluation rules and `npm.cmd run test:integration` for the database replay. The [Phase 04 plan](docs/plans/04-eligibility-and-pricing.md) covers the six-child birthday example, estimated prices and conditions needing confirmation. This phase exposes no new HTTP route or browser controls.

### Fixture replay and recovery

`npm run fixtures:load` requires `PROVIDER_MODE=fixture` and uses `DATABASE_URL`. It restores the reserved `fixture:bonn:` records from [bonn.json](database/fixtures/bonn.json). Local edits to those records will be replaced. Other records are preserved. The dates use 1 April 2027 at 10:00 Europe/Berlin as the demo clock.

The JSON summary should show `outcome: "success"`, 9 places, 22 venues, 45 offerings, 29 sources and 278 evidence rows. The first run generates 20 vectors. A repeat reuses all 20. One venue is archived and one has no description. Reload the planner to start a new session.

| Result                          | Recovery                                                                                                                                                                      |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema_not_ready`              | Run `npm run db:migrate` against the same database.                                                                                                                           |
| `busy`                          | Let the other fixture load finish, then retry.                                                                                                                                |
| Validation or ownership failure | Check the reported field or conflicting identity. The previous catalog remains intact.                                                                                        |
| `partial` with pending vectors  | Publication succeeded. Check the description entries in [embeddings.json](database/fixtures/embeddings.json) and rerun. Unlisted text never triggers a live provider request. |

Failed or incomplete loads exit with a nonzero code. The loader requires no model credentials. All fixture URLs identify synthetic sources whose excerpts are stored locally.

### Verify the workspace

```powershell
npm.cmd run build
npm.cmd test
npm.cmd run test:integration
npm.cmd run test:e2e
```

Integration and browser tests migrate the separate test database. Playwright starts its own local servers on ports 13000 and 14200. No live model or telemetry account is required. Leave the optional OTLP endpoint unset for offline use.

### Command reference

| Command                                 | Purpose                                                                                                      |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `npm run build`                         | Build the frontend and API                                                                                   |
| `npm run lint`                          | Check TypeScript, JavaScript and Angular templates with ESLint                                               |
| `npm run lint:fix`                      | Apply automatic ESLint fixes across the workspace                                                            |
| `npm run format:check`                  | Check formatting with Prettier without writing files                                                         |
| `npm run format`                        | Rewrite all supported workspace files with Prettier. Use `npx prettier --write path/to/file.ts` for one file |
| `npm run db:migrate`                    | Apply ordered migrations and verify spatial and vector operations                                            |
| `npm run fixtures:load`                 | Restore the synthetic catalog and backfill missing description vectors                                       |
| `npm run dev`                           | Start the Angular planner and Fastify API                                                                    |
| `npm test`                              | Run unit and shared contract tests                                                                           |
| `npm run test:integration`              | Exercise PostgreSQL, PostGIS, pgvector, catalog loading and telemetry                                        |
| `npm run test:evaluations`              | Replay 48 offline conversational cases                                                                       |
| `npm run test:e2e`                      | Seed the isolated test catalog and check desktop and mobile planner journeys, timing and recovery            |
| `npm run benchmark:search`              | Measure search over 10,000 synthetic offers in an isolated test schema                                       |
| `npm run catalog -- discover --dry-run` | Planned · Preview fixture discovery changes without catalog writes                                           |
| `npm run catalog -- discover --due`     | Planned · Run due discovery and maintenance tasks once, then exit                                            |
| `npm run catalog -- review`             | Planned · Inspect unresolved source candidates                                                               |

On Windows, use `npm.cmd` where PowerShell restricts the npm script shim. The [phase index](docs/plans/README.md) identifies when each capability becomes available.

### Provider modes

The MVP exercises real planning, pricing, database, discovery and validation code against deterministic external responses. Fixture mode must never fall through to a network provider. Original source links in sample cards open local evidence previews.

### Phase 08 comparisons and enquiries

For an existing synthetic development database, rerun `npm.cmd run fixtures:load` to install the new experience and page evidence. This replaces local edits under the reserved fixture prefix. Restart the API after updating shared code.

Use **Compare** in the results heading or ask **Compare the first three**. Under **Change activities**, choose two or three displayed activities. Expand **Other options** first to include alternatives. Open **View details** for individual evidence and a local page preview. **Draft enquiry** works independently of chat from either details or comparison. Review and copy the text yourself. **Resume enquiry** restores the one in-memory draft. Reset or reload clears it.

See the [Phase 08 implementation record](docs/plans/08-recommendations-evidence-and-enquiries.md).

### Phase 07 chat and verification

After upgrading, run `npm.cmd run db:migrate` and `npm.cmd run fixtures:load` against the dedicated local catalog before starting the planner. The migration adds aggregate provider counters. Reloading fixtures installs the family offers. Restart servers and refresh any open planner page.

- `npm.cmd run demo` forces recorded chat. Try the birthday example above or use the form. The demo clock starts on 1 April 2027 in Bonn. Recorded chat recognizes scripted examples. Try “Group activity in Bonn on 17 April 2027 for six children aged eight” followed by “Anything but painting would be fine”. Enter “2 April 2027” and then “We definitely cannot come tomorrow.” to try date recovery. The form works independently. Reload the development fixtures after upgrading to [validation milestone 8.2](docs/plans/07-validation-refactoring.md) to pick up corrected activity tags. This replaces local edits under the reserved fixture prefix.
- `npm.cmd run dev` uses recorded chat by default. To enable OpenAI Responses locally set `PLANNING_MODE=live` in the ignored root `.env`. Keep `PROVIDER_MODE=fixture`. Set `OPENAI_API_KEY`, a structured-output capable `PLANNING_MODEL`, both token limits, the two current USD prices per million tokens and explicit daily request and USD caps shown in `.env.example`. Incomplete live settings disable chat. Restart with `PLANNING_MODE=fixture` to switch back.
- Live chat defaults to a 30-second provider deadline. To change it, set `PLANNING_TIMEOUT_MS=30000` to the desired positive integer in milliseconds in `.env`, restart the server and reload the planner. The browser allows five extra seconds for chat. Search and place lookup each allow 12 seconds. Check `planning.provider_timeout` in the terminal for `timeoutMs` and `elapsedMs`. Retries are manual because a timed-out request may still incur charges.
- To see only the outgoing chat message and returned message content, run `npm.cmd run dev -- --debug-openai-messages` in a private interactive terminal with `PLANNING_MODE=live`. Use fictional input only. Locally handled turns make no model call and print no message pair.
- To inspect a full fictional live conversation, start `npm.cmd run dev -- --debug-openai` in an interactive terminal. The API prints the prompt, chat input and successful response before validating edits. Matching IDs pair the two blocks. HTTP errors show the status only. Keep the terminal private and restart without the flag to turn inspection off. Live calls still incur normal charges.
- Live messages and limited planning context go to OpenAI and can incur charges. Use fictional examples only. Manual edits and catalog search stay local. Keep secrets out of the browser and repository.
- `npm.cmd run test:evaluations` replays 48 offline conversations against the test database. Ordinary tests require no key.
- Only with separate spending authorization, use the [live verification protocol](docs/plans/07-live-interpretation-trial.md#5-verification). Review the [synthetic cases](scripts/evaluation-cases.mjs), rates, model, daily limits and total `PLANNING_RUN_USD`. Set a fresh `PLANNING_RUN_ID` beginning with `eval-` for each approved prompt version. Each run covers two passes of two 30-case suites with **up to 240 requests per version**, plus a separately authorized smoke check. Stop on failure and retain partial reports. The [first paid trial](docs/plans/07-live-results-2026-12-28.md) failed the quality gates.
- Use a clean checkout and keep reports outside the repository. The runner claims the run ID before the first turn, even if the run later fails. For an authorized run in PowerShell, capture the four JSON lines with `npm.cmd --silent run evaluate:live | Set-Content -Encoding utf8 ..\reference.jsonl`. Use a separate file for the next authorized version. Compare saved reports offline with `node scripts/compare-evaluations.mjs ..\reference.jsonl ..\candidate.jsonl`. See [Milestone 7](docs/plans/07-prompt-refactoring.md#milestone-7--live-quality-verification) for the controls and scoring rules.
- For a separately authorized [language supplement](scripts/evaluation-supplement.mjs), append `-- --supplement` to the npm command. Use a fresh run ID and separate report. Expect six JSON lines covering two passes of 30 conversations each in English, German and mixed language, up to 360 requests per version. Compare supplement reports only with other complete supplement reports.

## Planned repository layout

| Directory         | Responsibility                                                         |
| ----------------- | ---------------------------------------------------------------------- |
| `apps/web`        | Angular planner, chat, cards, English content and diagnostics          |
| `apps/api`        | Fastify API, catalog, AI integration and scheduled CLI                 |
| `packages/shared` | Data contracts, validation, eligibility and pricing                    |
| `database`        | Versioned migrations and synthetic catalog                             |
| `tests`           | Provider fixtures, integration tests, evaluations and browser journeys |
| `docs`            | Product, architecture, decisions, MVP and feature plans                |

Follow [AGENTS.md](AGENTS.md) for subsequent phases. The [roadmap](docs/plans/README.md) tracks verified work separately from planned capabilities.
