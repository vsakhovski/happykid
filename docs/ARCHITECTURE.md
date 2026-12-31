# HappyKid technical architecture

**Status** Phase 01 implements the local health shell, health API, migration runner and baseline telemetry. Phase 02 adds six catalog tables, transactional fixture loading and offline embedding backfill. Phase 03 adds place lookup and internal geographic filtering. Phase 04 adds deterministic offering evaluation and price estimates. Phase 05 exposes ranked catalog search with recorded curation. Phase 06 adds the Angular planner, recorded interpretation and local evidence previews. Phase 08 adds page-level source classification, activity highlights, local comparison and editable enquiries. Phase 07 adds family offers, advisory food preferences, separate alternatives, recorded and configured live interpretation, and aggregate usage limits. Live verification is pending. See the [MVP](MVP.md), [decisions](DECISIONS.md) and [phase plans](plans/README.md).

## System boundary

HappyKid converts a parent's description into an editable event draft, queries a verified catalog and explains suitable offerings. A scheduled command maintains that catalog independently of searches. The same pricing, eligibility and evidence rules apply to chat and direct form searches.

```mermaid
flowchart TB
    Parent[Parent] --> Web[Angular planner and chat]
    Web -->|Same-origin HTTP| API[Fastify API]
    API --> Plan[Interpret and validate]
    Plan -->|Proposed draft changes| Web
    API -->|Submitted criteria| Search[Candidate search]
    Search --> Rules[Eligibility, price and ranking]
    Rules --> Cards[Structured reasons and evidence]
    Cards --> Web
    Web --> Draft[Local editable enquiry]
    Draft --> Copy[Parent copies text]
    Clock[Platform scheduler] --> CLI[Catalog CLI]
    CLI --> Discovery[Discover, verify and reconcile]
    Search --> Catalog[(PostgreSQL with PostGIS and pgvector)]
    Search -->|Interest embedding| Providers
    Discovery --> Catalog
    API -->|Bounded shortlist refresh| Discovery
    Plan --> Providers[External provider interfaces]
    Discovery --> Providers
    Providers --> Fixtures[Local fixture responses]
    Plan -.->|Configured development| Live[OpenAI structured interpretation]
    Providers -.-> Later[Future live catalog integrations]
    API --> Telemetry[Structured logs, metrics and traces]
    CLI --> Telemetry
```

### Runtime and code ownership

| Boundary                             | Responsibilities                                                                                                                                   |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`                           | Angular 22 standalone components, reactive form, signals for result state and request lifecycle, typed English messages and native Intl formatting |
| `apps/api`                           | Node.js 24 and TypeScript, Fastify routes, SQL queries through `pg`, application functions, provider calls and the catalog CLI                     |
| `packages/shared`                    | Browser-safe TypeScript and Zod contracts, domain identifiers, field validation, eligibility and price calculation                                 |
| PostgreSQL with PostGIS and pgvector | Catalog, spatial filtering, venue description similarity, evidence and job history                                                                 |
| Platform scheduler                   | Invoke the CLI every 15 minutes. The command evaluates due times, performs bounded work and exits.                                                 |

One API process serves the built Angular files and HTTP endpoints. During development the Angular server proxies relative requests. A single database is sufficient. The job uses the same server packages with a different entry point. No separate agent runtime, worker daemon or queue is required.

## Planner and interaction model

Use the Angular form as the one editable draft. A signal holds the result revision and response state. Contextual chat controls bind to the same fields. A message proposes changes to the draft, and only explicit user edits, clears or supported extractions update it.

The [Phase 06 planner](plans/06-mobile-first-conversational-planner.md) introduces a recorded birthday conversation and a fully independent manual path. The [Phase 07 design](plans/07-conversational-planning-assistant.md) extends both paths. Keep one editable draft, pending clarification, applied search and chronological turns in page memory. Show all collected badges in a wrapping, scrollable strip above the input. Apply sparse chat edits to the same draft and refresh when the updated criteria are ready. Preserve the previous cards during clarification and refresh. Each successful search keeps a summary and its applied criteria in page memory. Restore starts a fresh search without reusing earlier results, pagination cursors or pending questions. Reset and reload clear this history.

The types below describe the Phase 07 contract. Keep volunteered `groupComposition` in removable conversational context only. Omit it from search, ranking, embedding and curator inputs, enquiries and telemetry. A context-only change does not invalidate the current search.

```typescript
type SearchLocation = {
  kind: 'postalCode' | 'district' | 'city';
  placeId: string;
};

type Strength = 'preferred' | 'important' | 'required';
type Wish<T> = { value: T; strength: Strength };
type FoodPreference = Partial<
  Record<
    | 'bringOwnFood'
    | 'catering'
    | 'outsideMeals'
    | 'outsideCake'
    | 'outsideDrinks'
    | 'outsideSnacks',
    Exclude<Strength, 'required'>
  >
>;
type AdultPreference = Wish<'together' | 'someSeparate' | 'allSeparate'>;

type Budget =
  | { basis: 'total' | 'perChild' | 'perParticipant'; amountMinor: number; strength: Strength }
  | { basis: 'flexible' };

interface EventCriteria {
  occasion: string | null;
  date: string | null;
  childCount: number | null;
  birthdayChildAge?: number | null;
  childAges: number[] | { min: number; max: number } | null;
  location: SearchLocation | null;
  locationPreference: 'preferred' | 'required' | null;
  adultCount: number | null;
  budget: Budget | null;
  interests: (Wish<string> & { key?: string })[];
  excludedInterests?: string[];
  activityDescription?: { value: string; strength: 'preferred' | 'important' } | null;
  food: FoodPreference | null;
  adultPlan: AdultPreference | null;
  preferredTime: Wish<{ earliest?: string; latest?: string }> | null;
  durationMinutes: Wish<{ min?: number; max?: number }> | null;
}
```

The illustrative types describe the in-memory draft. Equal window endpoints express an exact time or duration. At least one endpoint is required for a supplied window. Keep location intent separate from the three wish strengths. Shared runtime schemas define allowed taxonomy IDs, preference strength and validation. Separate occasion, interests and offering format. A null value means unanswered or cleared. Zero is a valid explicit adult count. A missing patch key leaves that field unchanged.

1. For a form edit, validate locally and advance the draft revision. Do not query on each keystroke. Debounce and cache completed place queries.
2. For chat, pass the current draft, pending question, current revision and relevant message. A live or recorded observation identifies discovery, refinement, clarification, a factual question or an area action. Resolve current card references locally and answer from evidence without a second provider call. Validate field types and literal quote provenance. Only the interpreter assigns meaning to the text. Resolve the full location phrase against supported places, including aliases such as “Bonn center”. A city qualifying a district or ZIP does not replace the more specific place. Prefer the party destination over a home or school address. Extract location preference only from explicit language. Leave plain place names unspecified. A new area clears the old preference unless restated. Ask about ambiguous locations or unsupported strict distance requirements. Never accept model-provided prices, SQL or URLs as catalog facts.
3. Require only an occasion, market-local calendar date and resolved place for exploration. Ask for missing essentials together. Resolve relative dates using the Bonn clock in live chat and the fixed demo calendar in recorded mode. Interpret shifts from the selected date when available. Make derived totals visible, including the birthday child once. Omit ambiguous optional facts until corrected. Keep unresolved binding non-food conditions outside the draft. Pause new results across chat and form edits until each is clarified or withdrawn. Food stays advisory under [ADR-031](DECISIONS.md#adr-031--family-discovery-and-visible-alternatives). Trigger one automatic search when the changed plan is ready. Unsaved editor changes stay local. Manual ZIP and district selections use preferred scope.
4. Validate again on submission. Separate readiness to explore from the inputs each calculation needs. Do not invent counts or ages. Clarify unclear units before enforcing a cap. Keep old results visibly outdated after edits. Cancel obsolete work and discard delayed events for old revisions.
5. The same search function handles chat and direct form submissions. Show results before optional source refresh. Offer refinements based on returned alternatives. Structured edits, price recalculation, scoring, card explanations and drafting work without generative AI.

### Planning validation

The [validation refactoring](plans/07-validation-refactoring.md#architecture) uses one structured response containing final changed values, evidence and unresolved requests. The stateless API validates the proposed effects and resolves dates, quantities and places. Version 3 of `POST /api/plan` distinguishes explicit refresh intent from automatic search. Project compatible responses for unversioned and v2 clients using the same interpreter. If an older client cannot represent a restriction, preserve the plan and explain the limitation.

The live provider receives the count of saved interests instead of a partial list of names. The server resolves positions against the complete submitted draft. The local demo replays exact normalized turns through the same checks. Deploy the v3 API before updating the web app. Only v3 returns unavailable days, estimate dismissals and explicit refresh intent. Older clients receive an unsupported response if they cannot represent the proposed restriction.

Angular owns the draft, pending items, unavailable days and revision. One readiness check governs every path to a new search, including restoration. Check restored dates against current availability. Only the selected date reaches search. Preserve the last applied results separately.

Keep interest labels separate from optional catalog keys. Only supported keys can enforce exclusions. Evaluate them against evidence for each offering before ranking and counting. Preserve free-form positive interests for semantic matching. See [ADR-033](DECISIONS.md#adr-033--language-interpretation-and-application-authority).

### Public interfaces

| Interface               | Input                                                                            | Output and failure behavior                                                                                                                                                                                                   |
| ----------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/plan`        | Message, draft, revision, focused question and bounded action or display context | JSON reply, proposed patch, outcome, revision, optional clarification and search intent. The browser validates and commits changes. The richer contract preserves the unversioned Phase 06 request and response path.         |
| `POST /api/search`      | Criteria, revision and optional cursor                                           | Recommendations and `needsConfirmation` with reasons, estimates, evidence, area and widening. Phase 07 adds `alternatives`, `alternativeOfferingCount` and typed `unmetCriteria` on cards. Phase 11 adds verified updates.    |
| `GET /api/places?q=…`   | One ZIP, name, alias or prefix, 1–200 trimmed characters                         | Up to ten options and a status of `resolved`, `suggestions`, `ambiguous` or `unknown`. Phase 06 adds the configured `X-Default-Postal-Radius-Km` response header. Invalid queries return 400 and database outages return 503. |
| `POST /api/diagnostics` | Bounded batch of approved UI event codes and numeric timings                     | Acknowledge asynchronously. Reject unexpected fields. No raw client exceptions.                                                                                                                                               |
| `GET /health/live`      | None                                                                             | Process liveness                                                                                                                                                                                                              |
| `GET /health/ready`     | None                                                                             | Required local configuration, migrations, catalog tables, database, PostGIS and pgvector status. Empty tables are valid. Phase 07 exposes planning mode independently of catalog readiness.                                   |

Use the card payload for details and local source previews without a second request. Use ordinary JSON for simple replies. For progressive results use a single fetch response with newline-delimited JSON events carrying `revision` and `kind`. Emit `results`, optional `refresh` and terminal `done` or `error`. A refresh replaces the displayed page atomically after reranking. A disconnected refresh preserves the last usable facts with pending items marked uncertain.

Return machine-readable error codes and field names, without echoing invalid personal data. Use 400 for malformed payloads, 422 for missing exploration essentials or inconsistent submitted criteria and 503 for required dependency failures. A clarification is a successful planning response.

## Search and pricing

### Location and candidate retrieval

Phase 03 exposes only place lookup under `/api`. The API uses `createGeography` with the database pool and validated `DEFAULT_POSTAL_RADIUS_KM`. One read loads the small Bonn place list for local matching. A separate internal query resolves a selected ID and kind, returns the effective area and flags candidates. Flexible local searches also return the verified Bonn city ID as `wideningTarget`. See the [geography contracts](plans/03-geographical-search.md#3-contracts-api-and-database-queries).

The `geography.lookup` and `geography.candidates` spans share the `geography.duration` histogram in seconds. The `geography.candidates` histogram measures retrieved venues before eligibility. Use bounded operation, outcome and area categories. Keep raw searches, location IDs, coordinates and SQL values out of logs, metrics and spans.

- Store postal codes as text. Normalize case, Unicode and whitespace for names. Resolve explicit aliases within the supported market. Resolve IDs server-side and scope all queries to the configured catalog.
- Store venue and place coordinates as `geography(Point,4326)`, constructed in longitude, latitude order. Index venue locations with GiST. Index place identifiers, normalized postal codes, venue membership and active offering lookups.
- Select one area. Use the inclusive 10 km configurable ZIP default around the stored postal center with [ST_DWithin](https://postgis.net/docs/ST_DWithin.html) in metres. A missing center requires a supported alternative. Never infer coordinates from venue addresses. A city selects its entire supported market. Label that coverage before searching.
- Use the existing district kind for nested named areas. Validate same-market ancestry to a city and reject cycles, missing or postal parents. Match the selected area plus descendants via a scoped recursive query on `places.parent_id`. Each venue keeps its most specific verified assignment. Keep postal centers separate.
- Return one internal `{ venueId, withinSelectedArea }` per active candidate. Required local searches apply the area predicate in SQL. Metro-wide searches include the entire active market. For preferred or unspecified local searches retrieve the active market once and flag membership. Omit custom distance criteria, per-venue distances and proximity scores.
- Batch-load candidate facts. Evaluate structured eligibility and pricing once per offering. Partition by membership before semantic ranking and pagination. Keep outside candidates out of local results and per-result verification. Benchmark this single pass against retrieving outside candidates only when needed.

### Widening a local search

Count distinct venue IDs with at least one recommended offer before pagination. Count distinct eligible offering IDs separately. Omit uncertain offers, Other options, duplicates and inactive records. Do not calculate wider-area counts for required or metro-wide searches. For unspecified local intent suggest widening below five venues or for an Important structured non-food wish without confirmed local support. For preferred intent allow a compact suggestion even at five or more.

Include `widening: { target: { kind: 'city', placeId }, additionalVenueCount, additionalOfferingCount }` only for a positive additional venue count. Use the canonical city ID in the same market. The count requires no ranking, embedding, web verification or model call. If unavailable, preserve local results and the manual action for flexible searches. Refresh or remove the suggestion on eligibility changes. Ignore stale revisions.

On acceptance remember only the original location and preference in page memory. Set the city and clear the local preference. Returning restores those two fields on the latest draft. In both directions advance the revision, clear the cursor and run the ordinary search from page one. Discard the return state on use, a manual location change or reset. See [Phase 05](plans/05-venue-search-and-ranking.md#counted-search-widening).

### Eligibility and money

The API prepares current evidence by subject and fact once per batch. [Phase 04](plans/04-eligibility-and-pricing.md) evaluates each venue and offering pair once using shared TypeScript functions and an injected clock. The result carries eligibility, preference matches, venue requirements, uncertainties and a price estimate. Keep typed reasons, parameters and evidence IDs. Reserve ranking for Phase 05.

**Phase 04 entry points.** Pass the validated catalog batch and an explicit timestamp to `prepareOfferings` in `apps/api/src/catalog/evidence.ts`. Pass the resulting facts and a draft to `evaluateOfferings(draft, facts)` from `@happykid/shared/eligibility`. The caller owns location resolution and candidate scope. The evaluator parses the three essentials, prepares one Berlin calendar day and returns one evaluation per input offering in input order, including reasons for exclusions. It performs no I/O. Use `eventDraft` from `@happykid/shared/criteria` for incomplete form state. Phase 05 matches free-text activity wishes after evaluation.

The Bonn fixture maps each current `<subject>:identity` excerpt to the documented venue or package fields. Dedicated observations supply prices and outside cake. Typed evidence also supports `ageGuidance`, `schedule`, `supervision`, `food.catering` and `food.outsideMeals`. Missing or conflicting current values for a dedicated observation stay unresolved. The existing JSONB storage supports conditional and optional price services. No migration is required.

- Check the requested day in Europe/Berlin, applying date exceptions before weekly hours. Distinguish fixed sessions, flexible starts and arrangements requiring contact. A possible slot never proves booking availability.
- Separate mandatory admission and capacity limits from recommended ages. Check every known age, including the birthday child, without extrapolating to unknown guests. Surface supervision and participation rules. Do not assume the supervising minimum is the actual adult count.
- Exclude proven violations of area, date, occasion or venue feasibility. Under the Phase 07 policy a proven conflict with a binding parental condition goes into **Other options**, with any additional uncertainties visible. Otherwise map unresolved decision-critical checks to **Worth checking** (`needsConfirmation`). Ordinary mismatches stay in the ranking. Booking uncertainty alone never demotes an activity.
- Treat catering, outside meals, snacks, drinks and cake independently. Map legacy required food inputs to Important. Show known policies without pausing, excluding or separating offers. A food wish alone never selects a paid service. Show its conditional charge separately. Identify the questions to carry into an enquiry. A café or lounge alone cannot establish that supervising adults may leave.

Calculate in integer EUR cents. Select rules valid on the event date. Apply included headcounts, paid extras, spend floors and mandatory fees. Include conditional charges only when triggered. Itemize optional extras separately. Return price status, rate basis, components, lower and upper bounds where supported, unresolved charges and evidence. Show published terms even when attendance is unknown.

| Price information                | Action                                                                                                                                                           |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No budget or explicitly flexible | Omit budget from ranking and filtering.                                                                                                                          |
| Preferred or important target    | Score affordability and show any known excess. Retain alternatives.                                                                                              |
| Binding cap                      | Pass when the upper bound fits inclusively. Show the excess in Other options if the proven minimum exceeds the cap. Mark remaining uncertainty for confirmation. |
| Explicitly free                  | Show conditions and separate optional paid services.                                                                                                             |
| Missing price                    | Show “Price available on request.” Require confirmation for a binding cap.                                                                                       |

Compare total, per-child or per-participant amounts against the same group cost. A missing necessary count leaves the comparison open. See the [product price examples](PRODUCT.md#price-and-decision-support).

### Semantic search over venue descriptions

Store a short, source-backed description in `venues.description`, with language, evidence and content hash. Describe activities, atmosphere and facilities. Keep changing prices, dates and policies in structured fields. Start with one vector per venue. Each offering still has its own eligibility rules.

**Write path.** On import, discovery, verification or correction, normalize the approved description and update its hash. Invalidate outdated vectors in the same transaction. The catalog job batches missing or changed descriptions and saves each embedding only if its source hash is still current. Reuse unchanged vectors. Retry failed rows on the next run. Backfill existing descriptions using this same job. A model change requires a new version and backfill before switching. Never compare different model versions or fixture and live vectors.

**Read path.** Let the parent review and edit an optional activity description, for example “something quiet where everyone can make a keepsake”. Extract only this preference from chat. On explicit search, embed the activity phrase and stated interests together using the same model as the catalog. Omit location, ages, date, budget and names. Skip empty input. Never store parent query text or vectors in the database or telemetry.

1. Apply geographic and structured rules first. Retain unresolved candidates for their separate group. Never limit the catalog to the nearest vectors before eligibility checks.
2. Compute cosine similarity once per candidate venue using `1 - (embedding <=> $1::vector)` with a bound query vector. Start with exact [pgvector search](https://github.com/pgvector/pgvector#querying). Benchmark before introducing an approximate index.
3. Use similarity within the single activity dimension of [weighted ranking](#ranking-and-explanations). Combine the evidence of a match without double counting. Keep venues with missing vectors in the candidate set and use their structured facts.
4. Similarity cannot verify a policy, prove an activity is offered or supply a factual explanation. Back every displayed claim with evidence. On timeout, quota exhaustion or invalid output, return ordinary structured ranking.

The proposed live model is [OpenAI text-embedding-3-small](https://developers.openai.com/api/docs/guides/embeddings) with 1,536 dimensions. Use deterministic nonzero vectors of the same size in the offline MVP. Validate vector length and finite values. Keep the fixture and live model identifiers distinct.

### Ranking and explanations

[ADR-023](DECISIONS.md#adr-023--weighted-suitability-ranking) replaces fixed priority ordering. Rank recommendations, uncertain choices and alternatives separately. Sort alternatives by fewest firm conflicts, then smallest misses using existing budget and time curves, then normal fit and diversity. Score each remaining wish with the same versioned weights for chat and form searches. Never score a required condition twice or include an unanswered wish. Geographic intent controls retrieval and widening separately.

| Dimension      | Activity and interests | Advisory age fit | Food and cake | Budget target | Adult experience | Timing and duration |
| -------------- | ---------------------: | ---------------: | ------------: | ------------: | ---------------: | ------------------: |
| Initial weight |                     30 |               20 |            10 |            20 |               10 |                  10 |

Split each dimension's base weight equally among its active wishes before applying importance. Preferred uses ×1 and Important ×2. Use 1, 0.60 and 0 for strong, partial and mismatched facts. Grade advisory ages, time and soft budgets continuously. Split the age dimension equally between birthday and group fit when both are available. With just one signal use the full dimension. Normalize over known comparisons and track evidence coverage separately. These initial values are hypotheses to test. [Phase 05](plans/05-venue-search-and-ranking.md#weighted-suitability) specifies semantic combination, fallback and tie handling. Keep scores internal. Prefer distinct venues. The planner requests layout `planner` for three initial cards and up to ten per subsequent page across recommendations, Worth checking and Other options in that order. Bind cursors to the layout. Clients omitting it retain the original independent page sizes of five, three and three.

Render the experience first, using English templates with typed facts, personal relevance and a sourced distinguishing feature. Identify compromises, requirements, estimates and open questions. Make calculation details, original excerpts and freshness expandable. Suppress unsupported popularity claims. See [decision support](PRODUCT.md#price-and-decision-support).

The search service evaluates local and wider candidates in batches and fetches source excerpts only for visible cards. Within a 0.05 score band, consider confidence and activity diversity. Up to three featured slots can use one recorded selection from twelve eligible venues. Validate IDs, angles and evidence before rendering. Keep the remaining order deterministic. Signed cursors bind revision, criteria, the ordering of all three collections, ranking version, featured offers and fixture vector reference. HTTP 409 signals a restart.

### Source actions and copy-only enquiries

Angular compares two or three displayed offerings using the same presentation functions as cards. A comparison intent in the versioned planning response carries only a focus and visible references. Resolve them against the submitted display order without sending offers or drafts to the interpreter. Keep up to three selected cards across pagination and clear on a new result collection. Render the comparison locally with one column per activity.

Resolve source actions once from current `source.kind` observations, identity evidence and `sources.canonical_url`. Prefer the specific offering, then the official birthday page, then the venue homepage. Label the destination accurately. For equal candidates prefer current evidence, then newest observation, then stable source ID. If no verified URL exists, say so. Fixture responses use source IDs for local previews and never navigate to synthetic hosts.

After selection, offer an explicit **Draft enquiry** action. Phase 08 builds an English `VenueEnquiryDraft` in Angular from the selected offering, current applied criteria and its evaluation. Keep venue and offering IDs, subject, body and source action in page memory. Include only known group details, relevant wishes and questions to confirm the time, price and conditions, including any relevant unknown food policies. Omit children's names and private budget. No model call, draft endpoint, persistence or delivery integration is needed.

Let the parent edit and copy the subject and body. If clipboard access fails, leave selectable text. Keep the source link independent of drafting. Flag outdated drafts after a change of criteria, selection or offer facts. Regenerate only on request, preserving manual edits until replacement is confirmed. Clear on reset or reload. Exclude text from logs and diagnostics.

## Persistence and lifecycle

The [Phase 02 schema and diagram](plans/02-database-and-catalog.md#table-relationships) cover the first six tables. Discovery candidates and runs remain deferred to Phases 09–10.

`npm run fixtures:load` validates the complete Bonn dataset, takes a session advisory lock and restores only `fixture:bonn:` records. A single transaction reconciles records and invalidates obsolete embeddings. An independent backfill reads up to 16 active descriptions per batch. It normalizes Unicode to NFC, trims and collapses whitespace, and compares SHA-256 hashes. The local `fixture-v1` provider pads recorded leading coordinates to 1,536 dimensions with zeros. Each write locks the affected venue rows and rechecks their hashes and active state. Incomplete batches leave published data intact for the next run.

The CLI reports a correlated JSON summary, bounded counters and coverage, and optional OpenTelemetry export as `happykid-catalog`. Provider traffic and spend are zero in fixture mode.

| MVP table                   | Key responsibilities and constraints                                                                                                                                                    |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `places`                    | Stable place ID, kind, market, postal code, canonical name, aliases, parent place and reference point                                                                                   |
| `venues`                    | Verified description, language, content hash, stable venue ID, addresses, place membership, geography, timezone, amenities, hours, date exceptions, lifecycle and verification metadata |
| `venue_embeddings`          | Venue FK and versioned model ID as composite key, description hash, `embedding vector(1536)` and generated timestamp. Join only active venues with the current hash and model.          |
| `offerings`                 | Stable offering ID, venue FK, identity, format, occasions, interests, age and capacity bounds, supervision, prices, food rules and active dates                                         |
| `provider_usage` (Phase 07) | Aggregate counters for UTC day and evaluation run, requests, reserved and estimated spend, input and output token totals. No family data or message payloads.                           |
| `sources`                   | Canonical URL and source identity, affected records, source language, check timestamps, failure state, HTTP validators and content fingerprint                                          |
| `evidence`                  | Source FK, subject ID, fact type and normalized value, supporting excerpt, observation time, verification method, expiry and supersession                                               |
| `discovery_candidates`      | Unpublished proposals, unresolved identities or locations, conflicting evidence and review reason                                                                                       |
| `discovery_runs`            | Task, execution status and timestamps, counts, provider usage, estimated cost and safe failure code                                                                                     |

Use relational columns for keys, searchable bounds and lifecycle. Use validated JSONB for variable policies, price rules, schedules and highlights. Keep interests and occasions as canonical identifiers. Never store parent conversations or search drafts in catalog tables.

Use immutable, ordered migrations with transactional execution and a recorded checksum. Validate new constraints on the fixture set before rollout. Archive instead of deleting historical evidence. Reprocessing an unchanged source must leave entity counts stable.

**Beyond the MVP.** Add `occurrences` for public performances with stable occurrence identity, local start/end, ticket prices and cancellation or rescheduling status.

## Discovery and verification

1. The scheduler calls `catalog -- discover --due`. Acquire a PostgreSQL advisory lock on a dedicated connection. Log skipped overlap and exit. Release the lock in all cases. Do not hold database transactions during network operations.
2. Check new listing searches every 24 hours, known sources every 24 hours and maintenance hourly. Use German and English search terms. Derive due times from persisted job history. Prefer direct refresh of known URLs over a new web search.
3. Canonicalize and deduplicate candidate URLs. Treat search results as leads. Require first-party venue, organizer or other authoritative evidence before publication.
4. Use conditional HTTP retrieval and a normalized relevant-content hash. Skip extraction for unchanged content. Parse structured offers and venue metadata first, then visible HTML with Cheerio. Use one structured model extraction for unresolved facts on a page. Capture admission restrictions separately from age guidance, schedule modes, fee applicability and authoritative offer links. Verify supporting excerpts and subject identity. Store conflicts for review.
5. Prefer known authoritative coordinates, then official source coordinates. Geocode only the public venue address when necessary. Cache by normalized address and verify the municipality. Hold ambiguous locations.
6. Match stable source IDs, normalized identity, address and website. Keep ambiguous matches for review. Atomically update confirmed changes and evidence, preserving stable venue and offering IDs. Publish verified entities with optional facts marked unknown where necessary.
7. Archive confirmed closures and ended offers immediately. For disappearance require at least three qualifying direct checks on separate days spanning 14 days. Search omission, rate limits, timeouts and provider outages do not count as removal evidence. Reactivate verified returns.
8. Persist completion status, including partial failures. A dry run reports the projected changes without mutating the catalog.

Default ceilings per run are 40 discovery queries, 200 source pages, four concurrent fetches and a 10-second timeout per request. Set shorter request deadlines when the remaining operation budget requires it.

An interactive search checks only missing or stale facts that could change the shortlist, prioritizing hard requirements and the family’s most important wishes. Reuse the same verification functions. Coalesce concurrent checks by URL, cap the work at three pages and 15 seconds per search, and never broaden discovery in response to a parent. Treat time-sensitive facts as stale after 24 hours and stable policies after seven days unless a source specifies an earlier expiry.

## External integrations and safeguards

- Under [ADR-032](DECISIONS.md#adr-032--live-development-and-offline-replay) select the planning interpreter at startup independently of the catalog providers. Configured development uses live chat. Unconfigured development and the dedicated demo use recordings. Force offline mode in ordinary tests and CI. Reject unmapped fixture messages explicitly. Never silently contact real providers or switch to replay on live failure.
- Follow the [Phase 07 live specification](plans/07-live-interpretation-trial.md) for OpenAI Responses, validated observations, disclosure, server-only keys, an eight-second deadline and durable cost reservations before requests. Retain the form and previous results on refusal, timeout, malformed output or exhausted limits. Web search, geocoding, embeddings and curation stay on fixtures in this phase.
- Parameterize SQL. Validate source ownership and public HTTPS destinations. Reject private network addresses, recheck destinations after redirects and bound page size and time. Never execute remote scripts or delegate privileged actions to page content. Separate untrusted extraction from planning.
- Allow at most one interpretation request per typed turn and zero live calls for form searches, card details, controls and paging. Allow one recorded curator invocation on a competitive initial page. Allow at most one fixture query embedding per search with interests or an activity description. Batch catalog embeddings separately. Count verification separately.

## Language, privacy and operations

English typed message resources and `Intl` handle labels, match counts, currency, dates and the default ZIP area label. Use `en-GB` for formatting and `Europe/Berlin` for market time. Preserve date-only values as local calendar dates. Handle daylight-saving gaps and repeated hours explicitly. Preserve original German source text, venue names and addresses. A later locale can reuse the same catalog.

Emit Pino JSON logs to stdout and OpenTelemetry metrics and traces via optional OTLP/HTTP. Start instrumentation before the application. Correlate logs with request, trace or job IDs. Use only bounded metric dimensions such as route template, operation, provider and outcome. Keep secrets, exact locations, family data, URL queries, SQL parameters and model content out of telemetry.

Measure request and search latency, database waits, empty results and exclusions, provider usage and failures, job success age, active inventory, price coverage and evidence age. Capture anonymous browser timings and fixed error categories only. Validate diagnostic batch size and rate. No session replay or stable user identifiers. Track vector coverage, pending backfills, embedding latency, tokens, cost and structured fallback counts. Never export vectors.

Use in-memory exporters for tests. Bound exporter queues and flush the CLI before exit. A telemetry failure must not block planning. Derive overdue status from persisted success times even when the CLI never starts. Flag tasks past twice their interval. Later operations can alert on repeated failures, unexpected archival or spending thresholds. Production dashboards and routing follow the internal demo.

See [MVP release checks](MVP.md#release-checks) for measurable targets and [the roadmap](plans/README.md) for phase responsibilities.
