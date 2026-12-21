# Phase 02 · Database and catalog

**Status** Verified on 2026-12-18 · **Requires** [Phase 01 · Project foundation](01-project-foundation.md) (verified)

[Relationship diagram](#table-relationships) · [Table schemas](#table-schemas) · [Indexes](#indexes-and-deletion-rules) · [Milestones](#3-implementation-milestones) · [Tests](#5-testing-strategy-and-release-criteria)

## 1. Objective and current state

Deliver a reproducible, geographically indexed, evidence-backed venue catalog with the storage and embedding workflow needed for semantic search. Phases 03–05 will use the catalog for geographical search, eligibility, pricing and ranking.

This phase contributes to [MVP milestone 1](../MVP.md#delivery-milestones). See the [roadmap](README.md), [technical architecture](../ARCHITECTURE.md), [decision records](../DECISIONS.md) and [Phase 05 preparation checklist](05-venue-search-and-ranking.md#preparation-in-phase-02).

**Requirements supported** — [FR-GEO-01–03 and FR-SEARCH-05](../PRODUCT.md#location-and-matching), [FR-CAT-01](../PRODUCT.md#maintaining-trust-in-the-catalog), [NFR-I18N-01, NFR-PRIV-01 and NFR-RUN-01](../PRODUCT.md#operational-requirements).

### Existing implementation

| Component               | Current state at planning time               | Phase 02 action                                 |
| ----------------------- | -------------------------------------------- | ----------------------------------------------- |
| PostgreSQL 17.12        | Development and test databases configured    | Reuse both databases                            |
| PostGIS 3.7.0           | Enabled in both databases                    | Add spatial columns and indexes                 |
| pgvector 1.0.0          | Enabled in both databases                    | Add a reproducible migration and vector storage |
| Migration runner        | Transactions, checksums and advisory locking | Extend the migration sequence                   |
| API and shared packages | TypeScript, `pg`, Zod                        | Add catalog contracts and persistence           |
| Observability           | Structured logging and OpenTelemetry         | Extend to fixture loading                       |
| Testing                 | Vitest and Playwright                        | Extend existing suites                          |
| Catalog and fixtures    | Absent                                       | Implement                                       |

Only `0001_postgis.sql` is recorded in both migration histories.

**Approved on 2026-12-18** — Adopt pgvector and the relational schema with validated JSONB described in ADR-006 and ADR-018. No additional npm dependencies are required.

## 2. Architecture and data model

Reuse PostgreSQL for relational data, geographic filtering and vector similarity. Continue using parameterized SQL through `pg`. Follow the shared [persistence model](../ARCHITECTURE.md#persistence-and-lifecycle) and [semantic search design](../ARCHITECTURE.md#semantic-search-over-venue-descriptions).

```mermaid
flowchart LR
    A[Synthetic Bonn catalog] --> B[Zod validation]
    B --> C[Transactional catalog import]
    C --> D[(PostgreSQL with PostGIS and pgvector)]
    D --> E[Missing or changed descriptions]
    E --> F[Fixture embedding provider]
    F --> G[Vector validation and hash check]
    G --> D
```

### Database migrations

Add two immutable migrations and leave `0001_postgis.sql` unchanged.

| Migration           | Responsibility                                         |
| ------------------- | ------------------------------------------------------ |
| `0002_pgvector.sql` | Enable `vector` if necessary and verify availability   |
| `0003_catalog.sql`  | Create the six catalog tables, constraints and indexes |

### Table relationships

A **venue** is a physical location. An **offering** is a package a parent can choose there. For example, Demo Clay Studio can sell two workshops with different age limits and prices. Both share the studio's address, opening hours and description embedding.

The diagram shows keys and relationship cardinalities. The [column definitions](#table-schemas) below specify the remaining fields. The existing migration history is independent of the catalog. Phases 09–10 will introduce `discovery_candidates` and `discovery_runs`.

```mermaid
erDiagram
    places |o..o{ places : "contains districts"
    places ||..o{ venues : "has member venues"
    venues ||..o{ offerings : "hosts"
    venues ||--o{ venue_embeddings : "has model versions"
    sources ||..o{ evidence : "supports"
    venues |o..o{ evidence : "venue facts"
    offerings |o..o{ evidence : "offering facts"
    evidence |o..o{ evidence : "replaces older facts"

    places {
        text id PK
        text parent_id FK
        text kind
    }
    venues {
        text id PK
        text admin_place_id FK
        text name
    }
    offerings {
        text id PK
        text venue_id FK
        text title
    }
    sources {
        text id PK
        text canonical_url UK
    }
    evidence {
        text id PK
        text source_id FK
        text venue_id FK
        text offering_id FK
        text superseded_by_id FK
        text fact_key
    }
    venue_embeddings {
        text venue_id PK, FK
        text model_id PK
    }
```

Read each end of a line separately. A circle allows zero, a bar means one and a fork means many. The solid line means the venue ID forms part of the embedding’s primary key. Dashed lines connect records with independent primary keys.

- **Location.** Each venue belongs to one district or directly to a city. A district belongs to a city. Postal centers provide distance origins independently of those boundaries.
- **Provenance.** Each evidence row has one source and **exactly one** subject, either a venue or an offering. A source may support both through separate rows. Multiple sources can support or contradict the same fact.
- **History.** An older observation can point to its replacement. The earlier excerpt remains available for audit. Archiving a venue preserves its offerings and evidence.
- **Similarity.** A venue may have no embedding or one per model version. Offerings share their venue's vectors. An embedding is optional for structured search.

### Table schemas

[Places](#places) · [Venues](#venues) · [Offerings](#offerings) · [Sources](#sources) · [Evidence](#evidence) · [Venue embeddings](#venue_embeddings)

Each row lists one column or a pair with the same type and nullability. **Required** means SQL `NOT NULL`. PK, FK and UK denote primary, foreign and unique keys. All IDs are stable, nonempty text. Reserve the `fixture:bonn:` prefix for synthetic records in tables with an `id` column. Embeddings inherit ownership from their venue. Keep names, addresses and excerpts in the source language.

PostgreSQL enforces keys, nullability, scalar bounds and checks within a row. The importer validates cross-row business rules and typed JSONB with Zod before publication. A missing fact stays unknown. Zero, free, prohibited and permitted are explicit values.

#### `places`

| Column            | PostgreSQL type         | Required | Key or meaning                                   |
| ----------------- | ----------------------- | -------- | ------------------------------------------------ |
| `id`              | `text`                  | Yes      | PK, stable location lookup ID                    |
| `market`          | `text`                  | Yes      | Catalog scope, initially `de-bonn`               |
| `kind`            | `text`                  | Yes      | `city`, `district` or `postalCode`               |
| `canonical_name`  | `text`                  | Yes      | Display name of the reference location           |
| `aliases`         | `text[]`                | Yes      | Alternate names, default empty array             |
| `parent_id`       | `text`                  | No       | FK → `places.id`, required only for a district   |
| `postal_code`     | `text`                  | No       | Five digits for a postal center, otherwise null  |
| `reference_point` | `geography(Point,4326)` | Yes      | Origin for an approximate straight-line distance |

Reject self-parenting. Verify that every district's parent is a city in the same market. Allow ambiguous names and aliases. Use one reference point per market and postal code. Keep postal codes as text to preserve leading zeros.

#### `venues`

| Column                 | PostgreSQL type         | Required | Key or meaning                                                      |
| ---------------------- | ----------------------- | -------- | ------------------------------------------------------------------- |
| `id`                   | `text`                  | Yes      | PK, stable across name and address corrections                      |
| `name`                 | `text`                  | Yes      | Official venue name                                                 |
| `admin_place_id`       | `text`                  | Yes      | FK → `places.id`, most specific verified district or city           |
| `street_address`       | `text`                  | Yes      | Public venue address including house number                         |
| `postal_code`          | `text`                  | No       | Address field, independent of which postal centers the demo covers  |
| `location`             | `geography(Point,4326)` | Yes      | Venue point for distance filtering                                  |
| `timezone`             | `text`                  | Yes      | IANA zone, `Europe/Berlin` for Bonn                                 |
| `description`          | `text`                  | No       | Source-backed summary of activities, atmosphere and facilities      |
| `description_language` | `text`                  | No       | `de` or `en` for the MVP                                            |
| `description_hash`     | `text`                  | No       | SHA-256 of normalized description text, 64 lowercase hex characters |
| `amenities`            | `jsonb`                 | No       | Verified facilities and on-site adult options                       |
| `weekly_hours`         | `jsonb`                 | No       | Local opening intervals by weekday                                  |
| `date_exceptions`      | `jsonb`                 | No       | Local dates with closures or replacement hours                      |
| `last_verified_at`     | `timestamptz`           | Yes      | Last successful identity and location verification                  |
| `archived_at`          | `timestamptz`           | No       | Null while active                                                   |

Require description, language and hash together or all three null. A description requires matching venue evidence. Validate point coordinates before constructing either geography column in longitude/latitude order. A city lookup includes venues assigned directly to the city and those assigned to its districts. A postal lookup uses the distance from the reference point, even when the venue has a different postal code.

#### `offerings`

| Column                                 | PostgreSQL type | Required | Key or meaning                                                                 |
| -------------------------------------- | --------------- | -------- | ------------------------------------------------------------------------------ |
| `id`                                   | `text`          | Yes      | PK, stable package identity                                                    |
| `venue_id`                             | `text`          | Yes      | FK → `venues.id`                                                               |
| `title`                                | `text`          | Yes      | Package name as published                                                      |
| `format_id`                            | `text`          | Yes      | Canonical format, for example a private workshop                               |
| `occasion_ids`                         | `text[]`        | Yes      | Supported event types, for example birthdays                                   |
| `interest_ids`                         | `text[]`        | No       | Verified interests, for example painting                                       |
| `min_age`, `max_age`                   | `smallint`      | No       | Inclusive ages in years                                                        |
| `min_children`, `max_children`         | `integer`       | No       | Child headcount bounds                                                         |
| `min_participants`, `max_participants` | `integer`       | No       | Total headcount bounds including adults                                        |
| `duration_minutes`                     | `integer`       | No       | Positive workshop duration when fixed                                          |
| `valid_from`, `valid_until`            | `date`          | No       | Inclusive local dates for this package                                         |
| `schedule`                             | `jsonb`         | No       | Package-specific days and start times subject to venue closures                |
| `supervision`                          | `jsonb`         | No       | Adult minimum, ratios and whether adults may leave the activity                |
| `food_policy`                          | `jsonb`         | No       | Independent catering, outside meal and birthday cake rules                     |
| `price_rules`                          | `jsonb`         | No       | Dated price terms, basis, included counts, extras, minimums and mandatory fees |
| `archived_at`                          | `timestamptz`   | No       | Null while active. The parent venue must also be active                        |

Check nonnegative counts and ages, positive duration and ordered bounds when both endpoints are known. An unknown upper limit cannot establish capacity. Keep price amounts in integer EUR cents and validate each amount as nonnegative. Store the rules for the package, leaving a family's budget and participant inputs out of the catalog.

For Demo Clay Studio, `duration_minutes = 120`, `min_age = 6` and `max_age = 12`. The package covers ten children for 22,000 cents plus 800 cents per adult. Changing this price updates the offering and its evidence. The venue description and vector stay unchanged.

#### `sources`

| Column                  | PostgreSQL type | Required | Key or meaning                                            |
| ----------------------- | --------------- | -------- | --------------------------------------------------------- |
| `id`                    | `text`          | Yes      | PK, also identifies the local fixture preview             |
| `canonical_url`         | `text`          | Yes      | UK, one normalized page URL per source                    |
| `language`              | `text`          | Yes      | Original page language, `de` or `en`                      |
| `last_checked_at`       | `timestamptz`   | No       | Most recent attempted check                               |
| `last_success_at`       | `timestamptz`   | No       | Most recent successful check                              |
| `last_failure_code`     | `text`          | No       | Bounded failure category, cleared on success              |
| `etag`, `last_modified` | `text`          | No       | HTTP validators from the last successful response         |
| `content_hash`          | `text`          | No       | SHA-256 fingerprint of the last successfully read content |

Retain the last successful fingerprint and validators across failures. Resolve synthetic URLs to local previews using the source ID. Fixture loading never fetches a URL. Follow the evidence links to find every affected venue and offering.

#### `evidence`

| Column                | PostgreSQL type | Required | Key or meaning                                             |
| --------------------- | --------------- | -------- | ---------------------------------------------------------- |
| `id`                  | `text`          | Yes      | PK, stable reference for a single observation              |
| `source_id`           | `text`          | Yes      | FK → `sources.id`                                          |
| `venue_id`            | `text`          | No       | FK → `venues.id` for a venue fact                          |
| `offering_id`         | `text`          | No       | FK → `offerings.id` for a package fact                     |
| `fact_key`            | `text`          | Yes      | Canonical fact such as `description` or `food.outsideCake` |
| `normalized_value`    | `jsonb`         | Yes      | Typed value of the observed fact                           |
| `excerpt`             | `text`          | Yes      | Supporting quotation in the original language              |
| `observed_at`         | `timestamptz`   | Yes      | Observation time                                           |
| `verification_method` | `text`          | Yes      | How the fact was confirmed, initially `fixture`            |
| `expires_at`          | `timestamptz`   | Yes      | Time at which this fact requires rechecking                |
| `superseded_by_id`    | `text`          | No       | FK → `evidence.id` of a newer observation                  |

Enforce `CHECK (num_nonnulls(venue_id, offering_id) = 1)` and reject self-replacement. Validate that a replacement is newer and concerns the same source, subject and fact key. Keep conflicting observations from different sources separate. For a cake policy, link to the offering only. Its venue follows through `offerings.venue_id`.

#### `venue_embeddings`

| Column             | PostgreSQL type | Required | Key or meaning                                          |
| ------------------ | --------------- | -------- | ------------------------------------------------------- |
| `venue_id`         | `text`          | Yes      | PK part 1, FK → `venues.id`                             |
| `model_id`         | `text`          | Yes      | PK part 2, versioned identifier such as `fixture-v1`    |
| `description_hash` | `text`          | Yes      | Hash of the exact normalized input used for this vector |
| `embedding`        | `vector(1536)`  | Yes      | Finite, nonzero vector                                  |
| `generated_at`     | `timestamptz`   | Yes      | Generation time                                         |

Use `PRIMARY KEY (venue_id, model_id)`. Generate vectors outside the write transaction. Lock the venue row and compare the current hash and active state before saving a result. Invalidate outdated vectors in the same transaction that changes or clears the description. Never persist parent query text or query vectors.

### Indexes and deletion rules

| Access path                  | Planned index                                                                                                           |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Postal center lookup         | Unique B-tree on `places (market, postal_code)` for postal centers                                                      |
| City and district membership | B-trees on `places (parent_id)` and `venues (admin_place_id)`                                                           |
| Distance filter              | GiST on `venues (location)`                                                                                             |
| Active packages by venue     | B-tree on `offerings (venue_id)` where `archived_at IS NULL`                                                            |
| Facts by subject             | B-trees on `evidence (venue_id, fact_key)` and `evidence (offering_id, fact_key)`, each limited to its non-null subject |
| Source refresh               | B-tree on `evidence (source_id)`. The unique URL constraint indexes `sources.canonical_url`                             |

Primary keys already index identity lookups. Defer approximate vector indexes until the Phase 05 benchmark demonstrates a need. Preserve catalog and evidence history by restricting deletion of referenced rows. Only derived embeddings may cascade on physical venue deletion. Normal catalog retirement sets `archived_at`.

## 3. Implementation milestones

Run the relevant checks after each milestone. Record results and deviations in the [verification record](#verification-record) as work progresses.

### Milestone 2.1 — Database migrations and readiness

- [x] Add both migrations and verify clean installation and Phase 01 upgrades.
- [x] Extend migration diagnostics with actionable pgvector installation and permission guidance.
- [x] Update readiness to check required catalog migrations, PostGIS and pgvector within the existing two-second limit.
- [x] Preserve the existing HTTP health response contracts.
- [x] Correct the checksum integration test to modify one migration while supplying the complete migration sequence.

**Acceptance** — Migrations succeed twice without duplicating objects, modified migration checksums are rejected, and an empty migrated catalog passes readiness.

### Milestone 2.2 — Catalog contracts and validation

- [x] Introduce shared Zod schemas and inferred TypeScript types for reusable catalog facts and identifiers.
- [x] Preserve existing shared health exports.
- [x] Implement server-side fixture validation, reference resolution and parameterized persistence.
- [x] Validate relationships, coordinate ranges, monetary rules, date ranges, descriptions and evidence references before publication.
- [x] Keep provider-specific and database-specific types inside the API package.

**Acceptance** — Valid catalog records round-trip through PostgreSQL. Invalid records produce actionable validation errors without partially updating catalog data.

### Milestone 2.3 — Synthetic Bonn catalog

- [x] Create a version-controlled, human-readable JSON fixture dataset under `database/fixtures/`.
- [x] Cover the inventory and scenarios below with synthetic data and local evidence.
- [x] Use the [demo clock](../MVP.md#demo-runbook) of 1 April 2027 at 10:00 Europe/Berlin and demonstration date of 18 April 2027.

| Inventory  | Minimum coverage                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------ |
| Venues     | 20 synthetic venues                                                                                    |
| Offerings  | 30 distinct offerings                                                                                  |
| Categories | Five, including creative workshops, sports, outdoor activities, indoor play and educational activities |
| Geography  | Bonn, districts, aliases and postal reference points                                                   |
| Evidence   | Attributable local source material for factual claims                                                  |
| Languages  | English and German descriptions and excerpts                                                           |

Include the following deliberate test scenarios.

- Demo Clay Studio, a two-hour painting workshop for ages 6–12, €220 for ten children plus €8 per adult, take-home pottery and permitted birthday cake.
- A suitable lower-priced alternative.
- Free, unknown, minimum, package and participant-based prices.
- Mandatory supervision and optional adult participation.
- Independent catering, outside meal and birthday cake policies.
- Age and capacity boundaries, date exceptions, closures and archived records.
- Geographic points inside, at and outside the 10 km postal boundary, including administrative membership beyond that distance.
- Missing descriptions, stale evidence and contradictory policy evidence.

**Acceptance** — The dataset satisfies the inventory and scenario requirements without external requests or real venue claims.

### Milestone 2.4 — Repeatable fixture loader

Introduce the root command `npm run fixtures:load`.

- [x] Build the server packages and validate configuration.
- [x] Require fixture provider mode and an up-to-date database.
- [x] Validate the entire dataset before writing.
- [x] Acquire a dedicated PostgreSQL advisory lock to prevent overlapping loads. Release it on every exit path.
- [x] Restore the fixture-owned baseline transactionally using stable, reserved fixture identifiers.
- [x] Invalidate outdated embeddings and commit catalog changes.
- [x] Run the embedding backfill and report the result.

Repeated imports must restore the same synthetic baseline while preserving unrelated records. Avoid table truncation and database-wide resets. Reject ownership conflicts safely.

**Acceptance** — Two consecutive successful loads produce identical catalog records and stable IDs. Invalid imports roll back completely. Non-fixture records remain unchanged.

### Milestone 2.5 — Venue embeddings and backfill

- [x] Normalize approved descriptions and compute SHA-256 content hashes.
- [x] Generate deterministic, nonzero 1,536-dimensional fixture vectors using a distinct `fixture-v1` model identifier.
- [x] Validate dimensions and finite numeric values before persistence.
- [x] Backfill missing or changed descriptions in bounded batches.
- [x] Reuse existing vectors when descriptions and model versions are unchanged.
- [x] Invalidate obsolete vectors in the same transaction as description changes.
- [x] Recheck the current description hash and active status before saving generated vectors.
- [x] Skip archived venues and empty descriptions.
- [x] Preserve successfully imported catalog data if embedding generation fails. Report incomplete backfills and retry missing rows on the next run.
- [x] Provide deterministic query fixtures for “make a keepsake”, a German pottery description and unrelated activities.

Use parameterized vector values through the existing PostgreSQL driver. No embedding SDK or separate vector database is necessary.

**Acceptance** — Unchanged descriptions trigger zero regeneration, price-only changes preserve vectors, changed descriptions invalidate old vectors, and delayed results cannot overwrite newer descriptions.

### Milestone 2.6 — Observability and documentation

- [x] Extend existing telemetry to cover import duration, record counts, validation failures, embedding coverage, generated and skipped vectors, and safe failure categories.
- [x] Emit a structured completion summary with a run identifier and zero external provider expenditure.
- [x] Exclude descriptions, vectors, credentials, exact coordinates and SQL parameters from telemetry.
- [x] Update setup instructions, the roadmap, architecture, decision records and Phase 02 implementation checklist.
- [x] Record test results, deviations and remaining limitations.

**Acceptance** — A developer can migrate and load the catalog using documented commands without external credentials. Telemetry failure does not interrupt catalog loading.

## 4. Affected components and interfaces

| Location                | Changes                                                               |
| ----------------------- | --------------------------------------------------------------------- |
| `database/migrations/`  | pgvector and catalog migrations                                       |
| `database/fixtures/`    | Synthetic Bonn catalog, evidence and deterministic embedding fixtures |
| `packages/shared/src/`  | Catalog schemas, domain identifiers and types                         |
| `apps/api/src/db/`      | Migration diagnostics and readiness                                   |
| `apps/api/src/catalog/` | Validation, import, persistence, embedding backfill and fixture CLI   |
| `tests/unit/`           | Validation, hashing and embedding tests                               |
| `tests/integration/`    | Migration, persistence, spatial and vector tests                      |
| `package.json`          | `fixtures:load` command                                               |
| `README.md` and `docs/` | Setup, architecture, decisions, roadmap and implementation evidence   |

### Public interface changes

The only new user-facing interface is `npm run fixtures:load`. Existing health endpoints retain their response shapes. No catalog HTTP endpoints or Angular features are introduced during this phase.

## 5. Testing strategy and release criteria

Run relevant tests after each milestone, followed by the complete verification suite. Use the existing separate `TEST_DATABASE_URL` safeguards for database tests.

| Test area             | Required result                                                                                                              |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Migration             | Fresh installation, upgrade, repeat execution, checksum rejection and rollback pass                                          |
| Schema                | Invalid references, bounds and duplicate identities are rejected                                                             |
| Place hierarchy       | A district links to a city in the same market. Reject a district cycle or a venue assigned to a postal center                |
| Shared venue          | Two offerings can share a venue and model vector while retaining different prices and age limits                             |
| Evidence integrity    | Reject rows with zero or two subjects. Preserve the old row on replacement and reject replacements targeting another subject |
| Description integrity | Reject incomplete description, language and hash combinations or a description without venue evidence                        |
| Fixture loading       | At least 20 venues, 30 offerings and five categories with stable repeat loads                                                |
| Data isolation        | Non-fixture records survive reloads and failed imports                                                                       |
| Geography             | Coordinates round-trip correctly and PostGIS boundary calculations are verified                                              |
| Evidence              | Facts retain valid provenance and superseded evidence remains available                                                      |
| Embeddings            | Correct dimensions, model isolation, invalidation, retry and stale-write protection                                          |
| Vector mathematics    | Identical, orthogonal and opposite vectors score approximately 1, 0 and −1                                                   |
| Import concurrency    | Overlapping fixture loads cannot corrupt the catalog                                                                         |
| Privacy               | No sensitive fixture content appears in telemetry                                                                            |
| Regression            | Existing API health, browser readiness and retry tests remain green                                                          |
| Offline operation     | Zero external provider requests and zero provider expenditure                                                                |

```powershell
npm.cmd run build
npm.cmd test
npm.cmd run db:migrate
npm.cmd run db:migrate
npm.cmd run fixtures:load
npm.cmd run fixtures:load
npm.cmd run test:integration
npm.cmd run test:e2e
```

Phase 02 reaches **Verified** only when mandatory checks pass and evidence is recorded.

### Verification record

Baseline on 2026-12-18 at `e0d7354` with the staged Phase 02 plan. Node.js 24.19.0, npm 11.17.0, PostgreSQL 17.12, PostGIS 3.7.0 and pgvector 1.0.0. Both `happykid_dev` and `happykid_test` started with only the Phase 01 migration and no catalog tables.

- **2.1** — Passed `npm run db:migrate` twice, `npm run test:integration` (2 tests) and `npm test` (6 tests). Verified clean schema creation, Phase 01 upgrade, empty catalog readiness, checksum rejection, rollback, spatial and cosine probes and SQL constraint failures.

- **2.2** — Passed `npm test` (9 tests) and `npm run test:integration` (3 tests). Validated date and capacity bounds, prices, optional answers and coordinates. A PostgreSQL round trip kept leading zeros, German characters, literal false, arrays, dates and unknown prices intact.

- **2.3** — Passed `npm test` (11 tests) and `npm run test:integration` (4 tests). The offline baseline includes 7 places, 22 venues, 33 offerings across 7 categories, 28 local sources and 140 evidence rows. PostGIS verified 9,999, 10,000, 10,001 and 12,500 metres from the seeded postal center.

- **2.4** — Passed `npm run test:integration` (7 tests) and `npm run fixtures:load` twice in development. Verified stable row digests, restoration of edited and obsolete fixtures, isolation, overlap rejection, lock release, migration gating and rollback on a conflicting source URL.

- **2.5** — Passed `npm test` (12 tests), `npm run test:integration` (11 tests) and two development loads. The first generated 20 vectors and the repeat reused all 20. Both skipped one archived and one undescribed venue. Verified cosine values, version isolation, invalidation, retry, and concurrent edit and archival during generation.

- **2.6** — Passed `npm run build`, `npm test` (12), `npm run db:migrate` twice, `npm run fixtures:load` twice, `npm run test:integration` (12) and `npm run test:e2e` (4 Chromium tests on desktop and mobile). Strict TypeScript checks on unit and integration test sources also passed. Verified offline loading with HTTP requests blocked, sanitized logs, traces and metrics, recovery from an exporter failure and nonzero status for incomplete loads.

### Implementation notes and deviations

All six milestones are complete. No new npm dependencies or changes to the agreed scope were needed. The Angular build and browser tests used the approved unsandboxed command after Angular encountered a parent-directory access restriction. Clean catalog installation was tested in isolated schemas with both database extensions already available.

The fixture file stores leading vector components and the provider fills the remaining dimensions with zeros. Exact cosine tests confirm mechanics only. Live multilingual relevance and interactive search remain unverified and outside Phase 02.

## 6. Risks and explicit exclusions

| Risk                                                   | Mitigation                                                                    |
| ------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Fixture reload accidentally modifies unrelated records | Reserved fixture identities, ownership checks and transactional writes        |
| JSONB becomes difficult to query                       | Keep frequent search predicates in relational columns                         |
| Stale vectors produce incorrect similarity             | Transactional invalidation and hash verification before persistence           |
| Synthetic embeddings create misleading confidence      | Verify mechanics and ordering only. Evaluate real semantic quality separately |
| Premature optimization complicates the schema          | Use exact vector comparisons and measure performance in Phase 05              |
| Missing pgvector on another installation               | Reproducible migration and precise setup diagnostics                          |

**Explicitly excluded from Phase 02**

- Geographic search and location resolution algorithms.
- Eligibility evaluation, price calculation and recommendation ranking.
- Search endpoints, Angular forms, chat and recommendation cards.
- Live embedding providers, AI calls and web discovery.
- Discovery tables, scheduling, automated archival and verification workflows.
- Public event occurrences, booking, accounts, maps and pinned venues.
- ORM adoption, additional database services and new npm dependencies.

**Completion boundary** — Phase 02 delivers a validated, repeatable, spatially indexed catalog with working embedding storage and backfill. Phase 03 begins geographical search after separate approval.
