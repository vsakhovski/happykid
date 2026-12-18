# HappyKid technical architecture

**Status** Phase 01 implements the local health shell, health API, migration runner and baseline telemetry. Phase 02 adds six catalog tables, transactional fixture loading and offline embedding backfill. Interactive search and later workflows remain planned. See the [MVP](MVP.md), [decisions](DECISIONS.md) and [phase plans](plans/README.md).

## System boundary

HappyKid converts a parent's description into an editable event draft, queries a verified catalog and explains suitable offerings. A scheduled command maintains that catalog independently of searches. The same pricing, eligibility and evidence rules apply to chat and direct form searches.

```mermaid
flowchart TB
    Parent[Parent] --> Web[Angular planner and chat]
    Web -->|Same-origin HTTP| API[Fastify API]
    API --> Plan[Interpret and validate]
    Plan --> Search[Candidate search]
    Search --> Rules[Eligibility, price and ranking]
    Rules --> Cards[Structured reasons and evidence]
    Cards --> Web
    Clock[Platform scheduler] --> CLI[Catalog CLI]
    CLI --> Discovery[Discover, verify and reconcile]
    Search --> Catalog[(PostgreSQL with PostGIS and pgvector)]
    Search -->|Interest embedding| Providers
    Discovery --> Catalog
    API -->|Bounded shortlist refresh| Discovery
    Plan --> Providers[External provider interfaces]
    Discovery --> Providers
    Providers --> Fixtures[Local fixture responses]
    Providers -.-> Live[Later live model, search, sites and geocoding]
    API --> Telemetry[Structured logs, metrics and traces]
    CLI --> Telemetry
```

### Runtime and code ownership

| Boundary | Responsibilities |
|---|---|
| `apps/web` | Angular 22 standalone components, reactive form, signals for result state and request lifecycle, typed English messages and native Intl formatting |
| `apps/api` | Node.js 24 and TypeScript, Fastify routes, SQL queries through `pg`, application functions, provider calls and the catalog CLI |
| `packages/shared` | Browser-safe TypeScript and Zod contracts, domain identifiers, field validation, eligibility and price calculation |
| PostgreSQL with PostGIS and pgvector | Catalog, spatial filtering, venue description similarity, evidence and job history |
| Platform scheduler | Invoke the CLI every 15 minutes. The command evaluates due times, performs bounded work and exits. |

One API process serves the built Angular files and HTTP endpoints. During development the Angular server proxies relative requests. A single database is sufficient. The job uses the same server packages with a different entry point. No separate agent runtime, worker daemon or queue is required.

## Planner and interaction model

Use the Angular form as the one editable draft. A signal holds the result revision and response state. Contextual chat controls bind to the same fields. A message proposes changes to the draft, and only explicit user edits, clears or supported extractions update it.

```typescript
type SearchLocation =
  | { kind: 'postalCode' | 'city' | 'district', placeId: string }
  | { kind: 'metroWide' }

type Budget =
  | { basis: 'total' | 'perChild' | 'perParticipant', amountMinor: number }
  | { basis: 'flexible' }

interface EventCriteria {
  occasion: string | null
  date: string | null
  childCount: number | null
  childAges: number[] | { min: number, max: number } | null
  location: SearchLocation | null
  explicitDistanceKm: number | null
  adultCount: number | null
  budget: Budget | null
  interests: string[]
  activityDescription: string | null
  food: FoodPreference | null
  adultPlan: AdultPreference | null
  preferredTime: string | null
  durationMinutes: number | null
}
```

The illustrative types show the stored values. Shared runtime schemas define allowed taxonomy IDs, preference strength and validation. Separate occasion, interests and offering format. A null value means unanswered or cleared. Zero is a valid explicit adult count. A missing patch key leaves that field unchanged.

1. For a form edit, validate locally and advance the draft revision. Do not query on each keystroke. Debounce and cache completed place queries.
2. For chat, pass the current draft, pending question, current revision and relevant message. A structured model result proposes a patch, ambiguity or comparison. Validate field types and explicit textual support. Never accept model-provided prices, SQL or URLs as catalog facts.
3. Derive required questions from validation. Use fixed localized prompts and the existing input controls. Resolve relative dates using the Bonn clock and clarify ambiguous dates or currency bases.
4. When a parent explicitly searches, validate again on the server. Incomplete searches return focused questions. Keep old results visibly outdated after edits. Cancel obsolete work and discard delayed events for old revisions.
5. The same search function handles chat and direct form submissions. Show results before optional source refresh. Keep manual planning available if the model fails.

### Public interfaces

| Interface | Input | Output and failure behavior |
|---|---|---|
| `POST /api/plan` | Message, criteria, revision, pending question and optional displayed offer IDs | Validated patch, question or grounded comparison. Explicit search intent can return search events in the same response. Provider failure leaves manual editing available. |
| `POST /api/search` | Criteria, revision, optional cursor and explicit area expansion | Initial matches and uncertain offers, effective area, next cursor and optional verified updates |
| `GET /api/places?q=…` | A postal or name prefix | Limited supported place IDs and labels with location kinds. Zero and ambiguous results stay distinct. |
| `GET /api/offerings/:id` | Offering ID | Offer, venue, price rules, policies, evidence and source dates. Return an unavailable response for inactive records. |
| `POST /api/diagnostics` | Bounded batch of approved UI event codes and numeric timings | Acknowledge asynchronously. Reject unexpected fields. No raw client exceptions. |
| `GET /health/live` | None | Process liveness |
| `GET /health/ready` | None | Required configuration, migrations, catalog tables, database, PostGIS and pgvector status. Empty tables are valid. |

Use ordinary JSON for simple replies. For progressive results use a single fetch response with newline-delimited JSON events carrying `revision` and `kind`. Emit `results`, optional `refresh` and terminal `done` or `error`. A refresh replaces the displayed page atomically after reranking. A disconnected refresh preserves the last usable facts with pending items marked uncertain.

Return machine-readable error codes and field names, without echoing invalid personal data. Use 400 for malformed payloads, 422 for invalid complete-search criteria and 503 for required dependency failures. A clarification is a successful planning response.

## Search and pricing

### Location and candidate retrieval

- Store postal codes as text. Normalize case, Unicode and whitespace for names. Resolve explicit aliases within the supported market. Resolve IDs server-side and scope all queries to the configured catalog.
- Store venue and place coordinates as `geography(Point,4326)`, constructed in longitude, latitude order. Index venue locations with GiST. Index place identifiers, normalized postal codes, venue membership and active offering lookups.
- Use administrative membership for city and district searches. A postal code defaults to 10 km around its center. An explicit chat distance replaces that default and uses the selected place's reference point. Confirm any adjustment of an explicit limit.
- Use separate SQL paths for administrative and radius searches. Convert kilometers to meters for [ST_DWithin](https://postgis.net/docs/ST_DWithin.html). Compute distance for candidates before presentation rounding. Apply location and known hard exclusions early, retaining unknown values for evaluation.
- Batch-load candidate facts and evidence. Avoid per-result queries. Rank eligible results before pagination so an arbitrary nearest-neighbor cutoff cannot hide a stronger match.

### Eligibility and money

Evaluate each offering on the requested local day. Apply date exceptions before weekly schedules. Check range endpoints or all individual ages, counts, mandatory supervision, explicit food needs and other hard constraints. Separate catering, outside meals and cake. Absence of optional information cannot itself disqualify an offering.

For each applicable constraint return satisfied, contradicted or unresolved plus a reason code. Any contradiction excludes the offering. Remaining mandatory unknowns go into **Needs confirmation**. Slot availability is a distinct disclosure on every card. A schedule-compatible offer can still need booking confirmation.

Use integer EUR cents. Compute the package or participant subtotal, included headcounts, paid extras, mandatory charges and applicable minimums from explicit rules. Select price rules valid for the date. If their order or applicability is unclear, surface a partial or unknown amount. Never default an unanswered adult count to zero.

| Price information | Action |
|---|---|
| Exact known total | Compare to cap inclusive of mandatory charges. |
| Minimum already exceeds cap | Exclude. |
| Known minimum within cap but upper cost unresolved | Needs confirmation for a binding cap. Display the known costs. |
| Explicitly free | Display free with applicable conditions. |
| Missing price and no cap | Keep otherwise suitable results with “Price available on request.” |

Compare per-child and per-participant limits against a consistent group total using the explicit count for that basis. If a necessary denominator is unknown, mark the comparison unresolved. Return integer amounts, basis, status, applicable extras and evidence references. The [product price examples](PRODUCT.md#price-and-decision-support) are regression cases.

### Semantic search over venue descriptions

Store a short, source-backed description in `venues.description`, with language, evidence and content hash. Describe activities, atmosphere and facilities. Keep changing prices, dates and policies in structured fields. Start with one vector per venue. Each offering still has its own eligibility rules.

**Write path.** On import, discovery, verification or correction, normalize the approved description and update its hash. Invalidate outdated vectors in the same transaction. The catalog job batches missing or changed descriptions and saves each embedding only if its source hash is still current. Reuse unchanged vectors. Retry failed rows on the next run. Backfill existing descriptions using this same job. A model change requires a new version and backfill before switching. Never compare different model versions or fixture and live vectors.

**Read path.** Let the parent review and edit an optional activity description, for example “something quiet where everyone can make a keepsake”. Extract only this preference from chat. On explicit search, embed the activity phrase and stated interests together using the same model as the catalog. Omit location, ages, date, budget and names. Skip empty input. Never store parent query text or vectors in the database or telemetry.

1. Apply geographic and structured rules first. Retain unresolved candidates for their separate group. Never limit the catalog to the nearest vectors before eligibility checks.
2. Compute cosine similarity once per candidate venue using `1 - (embedding <=> $1::vector)` with a bound query vector. Start with exact [pgvector search](https://github.com/pgvector/pgvector#querying). Benchmark before introducing an approximate index.
3. Within each result group, preserve explicit occasion and exact interest matches first. Within each tie group reorder scored venues by similarity and preserve unscored positions. Break equal scores with the ordinary ranking. A missing vector leaves the offer eligible.
4. Similarity cannot verify a policy, prove an activity is offered or supply a factual explanation. Back every displayed claim with evidence. On timeout, quota exhaustion or invalid output, return ordinary structured ranking.

The proposed live model is [OpenAI text-embedding-3-small](https://developers.openai.com/api/docs/guides/embeddings) with 1,536 dimensions. Use deterministic nonzero vectors of the same size in the offline MVP. Validate vector length and finite values. Keep the fixture and live model identifiers distinct.

### Ranking and explanations

Rank each result group lexicographically by supported occasion fit, exact interest matches, semantic similarity when available, relevant food and adult preferences, location relevance, comparable budget headroom, supported distinguishing features and stable ID. Omit unanswered preference dimensions. Prefer distinct venues on the first page. Return five recommended and three uncertain offers initially.

The API supplies reason codes, typed parameters and evidence IDs. An English template can link a painting interest to the fact that each child takes home a piece of pottery. Offer details show the evidence, its age and the original source. Suppress unsupported comparisons and statistics. See [FR-REC-01 through FR-REC-03](PRODUCT.md#price-and-decision-support).

## Persistence and lifecycle

The [Phase 02 schema and diagram](plans/02-database-and-catalog.md#table-relationships) cover the first six tables. Discovery candidates and runs remain deferred to Phases 09–10.

`npm run fixtures:load` validates the complete Bonn dataset, takes a session advisory lock and restores only `fixture:bonn:` records. A single transaction reconciles records and invalidates obsolete embeddings. An independent backfill reads up to 16 active descriptions per batch. It normalizes Unicode to NFC, trims and collapses whitespace, and compares SHA-256 hashes. The local `fixture-v1` provider pads recorded leading coordinates to 1,536 dimensions with zeros. Each write locks the affected venue rows and rechecks their hashes and active state. Incomplete batches leave published data intact for the next run.

The CLI reports a correlated JSON summary, bounded counters and coverage, and optional OpenTelemetry export as `happykid-catalog`. Provider traffic and spend are zero in fixture mode.

| MVP table | Key responsibilities and constraints |
|---|---|
| `places` | Stable place ID, kind, market, postal code, canonical name, aliases, parent place and reference point |
| `venues` | Verified description, language, content hash, stable venue ID, addresses, place membership, geography, timezone, amenities, hours, date exceptions, lifecycle and verification metadata |
| `venue_embeddings` | Venue FK and versioned model ID as composite key, description hash, `embedding vector(1536)` and generated timestamp. Join only active venues with the current hash and model. |
| `offerings` | Stable offering ID, venue FK, identity, format, occasions, interests, age and capacity bounds, supervision, prices, food rules and active dates |
| `sources` | Canonical URL and source identity, affected records, source language, check timestamps, failure state, HTTP validators and content fingerprint |
| `evidence` | Source FK, subject ID, fact type and normalized value, supporting excerpt, observation time, verification method, expiry and supersession |
| `discovery_candidates` | Unpublished proposals, unresolved identities or locations, conflicting evidence and review reason |
| `discovery_runs` | Task, execution status and timestamps, counts, provider usage, estimated cost and safe failure code |

Use relational columns for keys, searchable bounds and lifecycle. Use validated JSONB for variable policies, price rules, schedules and highlights. Keep interests and occasions as canonical identifiers. Never store parent conversations or search drafts in catalog tables.

Use immutable, ordered migrations with transactional execution and a recorded checksum. Validate new constraints on the fixture set before rollout. Archive instead of deleting historical evidence. Reprocessing an unchanged source must leave entity counts stable.

**Beyond the MVP.** Add `occurrences` for public performances with stable occurrence identity, local start/end, ticket prices and cancellation or rescheduling status. Add persisted `provider_usage` for live budget enforcement across process restarts. These are future extensions, not Phase 01 migrations.

## Discovery and verification

1. The scheduler calls `catalog -- discover --due`. Acquire a PostgreSQL advisory lock on a dedicated connection. Log skipped overlap and exit. Release the lock in all cases. Do not hold database transactions during network operations.
2. Check new listing searches every 24 hours, known sources every 24 hours and maintenance hourly. Use German and English search terms. Derive due times from persisted job history. Prefer direct refresh of known URLs over a new web search.
3. Canonicalize and deduplicate candidate URLs. Treat search results as leads. Require first-party venue, organizer or other authoritative evidence before publication.
4. Use conditional HTTP retrieval and a normalized relevant-content hash. Skip extraction for unchanged content. Parse structured offers and venue metadata first, then visible HTML with Cheerio. Use one structured model extraction for unresolved facts on a page. Verify supporting excerpts and subject identity. Store conflicts for review.
5. Prefer known authoritative coordinates, then official source coordinates. Geocode only the public venue address when necessary. Cache by normalized address and verify the municipality. Hold ambiguous locations.
6. Match stable source IDs, normalized identity, address and website. Keep ambiguous matches for review. Atomically update confirmed changes and evidence, preserving stable venue and offering IDs. Publish verified entities with optional facts marked unknown where necessary.
7. Archive confirmed closures and ended offers immediately. For disappearance require at least three qualifying direct checks on separate days spanning 14 days. Search omission, rate limits, timeouts and provider outages do not count as removal evidence. Reactivate verified returns.
8. Persist completion status, including partial failures. A dry run reports the projected changes without mutating the catalog.

Default ceilings per run are 40 discovery queries, 200 source pages, four concurrent fetches and a 10-second timeout per request. Set shorter request deadlines when the remaining operation budget requires it.

An interactive search checks only missing or stale facts that could change the shortlist. Reuse the same verification functions. Coalesce concurrent checks by URL, cap the work at three pages and 15 seconds per search, and never broaden discovery in response to a parent. Treat time-sensitive facts as stale after 24 hours and stable policies after seven days unless a source specifies an earlier expiry.

## External integrations and safeguards

- Use fixture and live implementations only at model, embedding, web search, page fetch and geocoding boundaries. Select the mode at startup. Fixture mode uses local data and an injected clock. Reject unmapped inputs explicitly. Never silently contact real providers.
- The intended live path uses OpenAI Responses with [structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs), web search and OpenCage for missing venue coordinates. Use one configurable starting model. Check incomplete responses, refusals and schema failures. Keep provider credentials server-side. Disable model response storage and review provider retention before live use.
- Parameterize SQL. Validate source ownership and public HTTPS destinations. Reject private network addresses, recheck destinations after redirects and bound page size and time. Never execute remote scripts or delegate privileged actions to page content. Separate untrusted extraction from planning.
- Default to one interpretation request per free-text turn and zero generation calls for form searches. Allow at most one query embedding request per search with interests or an activity description. Batch catalog embeddings separately. Count verification separately. Enforce daily provider caps before live trials. If enrichment is paused, retain the form, search and supported highlights.

## Language, privacy and operations

English typed message resources and `Intl` handle labels, plurals, currency, dates and distances. Use `en-GB` for formatting and `Europe/Berlin` for market time. Preserve date-only values as local calendar dates. Handle daylight-saving gaps and repeated hours explicitly. Preserve original German source text, venue names and addresses. A later locale can reuse the same catalog.

Emit Pino JSON logs to stdout and OpenTelemetry metrics and traces via optional OTLP/HTTP. Start instrumentation before the application. Correlate logs with request, trace or job IDs. Use only bounded metric dimensions such as route template, operation, provider and outcome. Keep secrets, exact locations, family data, URL queries, SQL parameters and model content out of telemetry.

Measure request and search latency, database waits, empty results and exclusions, provider usage and failures, job success age, active inventory, price coverage and evidence age. Capture anonymous browser timings and fixed error categories only. Validate diagnostic batch size and rate. No session replay or stable user identifiers. Track vector coverage, pending backfills, embedding latency, tokens, cost and structured fallback counts. Never export vectors.

Use in-memory exporters for tests. Bound exporter queues and flush the CLI before exit. A telemetry failure must not block planning. Derive overdue status from persisted success times even when the CLI never starts. Flag tasks past twice their interval. Later operations can alert on repeated failures, unexpected archival or spending thresholds. Production dashboards and routing follow the internal demo.

See [MVP release checks](MVP.md#release-checks) for measurable targets and [the roadmap](plans/README.md) for phase responsibilities.
