# Phase 05 · Venue search, ranking and creative recommendations

**Status** Implemented and verified · Approved 2026-12-19
**Prerequisites** Verified Phases 02, 03 and 04
**Dependencies** Existing TypeScript, Fastify, PostgreSQL, PostGIS, pgvector and Zod. No new infrastructure.

## 1. Objective and architecture

Help parents discover interesting birthday experiences, understand trade-offs and make informed decisions even with very few preferences. An occasion, date and Bonn should be enough to receive three distinctive recommendations alongside other suitable alternatives.

Deliver the backend portions of [FR-SEARCH-01–05, FR-PRICE-01–03 and FR-REC-01–04](../PRODUCT.md). This revision proposes changes to the [architecture](../ARCHITECTURE.md), [decisions](../DECISIONS.md) and [MVP checks](../MVP.md#release-checks) listed in milestone 5.6.

| Component   | Responsibility                                                                                 |
| ----------- | ---------------------------------------------------------------------------------------------- |
| Eligibility | Determine whether participation is possible based on verified facts and mandatory requirements |
| Suitability | Calculate how closely each offering satisfies stated wishes                                    |
| Curation    | Select an appealing combination of experiences and explain their distinguishing qualities      |

```mermaid
flowchart TD
    A[Search criteria] --> B[Validation]
    B --> C[Phase 03 geographic candidates]
    C --> D[Batch catalog and evidence retrieval]
    D --> E[Phase 04 evaluation and pricing]
    E --> F[Local eligible offerings]
    E --> G[Needs confirmation]
    E --> H[Outside eligible offerings]
    E --> I[Exclusion reasons]
    F --> J[Weighted suitability and optional semantic matching]
    G --> J
    J --> L[Rank groups independently]
    L --> M{Competitive eligible alternatives?}
    M -->|Yes| N[Creative curator]
    M -->|No| O[Deterministic selection]
    N --> P[Validate selection and evidence]
    P -->|Invalid| O
    P -->|Valid| Q[Up to three featured recommendations]
    O --> Q
    Q --> R[Append remaining ranked offerings]
    H --> S[Widening suggestions]
    L --> T[Search response with separate uncertain group]
    R --> T
    S --> T
    I --> T
```

### Preparation in Phase 02

Reuse the [catalog](02-database-and-catalog.md) with 22 synthetic venues, 33 offerings and 140 evidence records. The existing 1,536-dimensional fixture vectors, backfill, model and description hash validation support semantic search.

Reuse [Phase 03](03-geographical-search.md) for ZIP, nested districts, metropolitan scope and widening candidates. [Phase 04](04-eligibility-and-pricing.md) supplies admission, capacity, supervision, schedule, preference assessments, uncertainties and EUR pricing. Keep the existing Fastify API, PostgreSQL pool, request correlation and OpenTelemetry.

### Verified baseline

Preserve these explicit-criteria integration regressions for Bonn on 18 April 2027.

| Criteria                                                 | Eligible | Needs confirmation |
| -------------------------------------------------------- | -------: | -----------------: |
| Birthday, date and location only                         |       20 |                  0 |
| Six children aged 7–10, preferred outside meals and cake |       17 |                  1 |
| Make outside meals required                              |        5 |                  1 |
| Restore preferred meals, add four adults and €250 target |       18 |                  0 |

The standard fixtures lack advisory age guidance and have limited variation in group sizes and schedules. Add isolated scenarios for recommendation quality.

## 2. Search contracts and evaluation improvements

### Milestone 5.1 — Public search API

Introduce `POST /api/search` with shared browser-safe contracts.

```typescript
interface SearchRequest {
  criteria: EventCriteria;
  revision: number;
  cursor?: string;
}

interface SearchResult {
  revision: number;
  area: EffectiveSearchArea;
  recommendations: SearchCard[];
  needsConfirmation: SearchCard[];
  eligibleVenueCount: number;
  eligibleOfferingCount: number;
  wideningTarget?: SearchLocation;
  widening?: WideningSuggestion;
  limitingReasons: SearchLimitation[];
  nextCursor?: string;
}
```

- [x] Extend the draft and criteria with an optional editable activity description supporting Preferred and Important. Require only occasion, date and resolved location. Preserve unanswered information, explicit zero adults and flexible budgets.
- [x] Validate criteria and revision using shared schemas. Pass only location and location preference to Phase 03.
- [x] Retrieve active candidate venues, offerings and evidence in batched parameterized queries. Preserve Berlin-local calendar dates and evidence validity.
- [x] Use `prepareOfferings` with the injected fixture clock and `evaluateOfferings` once per batch. Partition local eligible, uncertain, excluded and outside results. Avoid per-offering queries, repeated price calculations and early vector-based truncation.
- [x] Emit revision-tagged `results` and terminal `done` events. Return field-specific HTTP 400 for malformed requests, 422 for invalid criteria or unresolved locations and 503 for required database failures.

**Exit criterion** — A direct search with the three essentials returns geographically appropriate, priced results without requiring an AI provider.

### Milestone 5.2 — Realistic venue policies

Make targeted improvements to Phase 04 while preserving existing behavior elsewhere.

#### Group size and minimum billing

| Venue policy                         | Evaluation                       |
| ------------------------------------ | -------------------------------- |
| Minimum eight participating children | Exclude a confirmed group of six |
| Minimum charge for eight children    | Calculate the minimum charge     |
| Package includes eight children      | Apply the package price          |
| Recommended group size of 8–12       | Advisory information             |
| Ambiguous mandatory minimum          | Needs confirmation               |

- [x] Reuse package inclusions and minimum-spend rules. Add an optional minimum billable child count to per-child price rules where needed. Keep actual attendance separate from billed attendance.

#### Adult supervision

- [x] Display supervision conditions prominently. Give supervision **no independent ranking weight**. Its effects are limited to mandatory feasibility, applicable prices and explicitly requested adult arrangements.
- [x] Keep an offer discoverable with its published minimum when adult attendance is unknown. Exclude insufficient confirmed attendance.
- [x] Replace blanket demotion for missing supervision policies and update the corresponding Phase 04 tests. Show the uncertainty and require confirmation when participation, a binding condition or a required arrangement depends on it.
- [x] Preserve complex published conditions as sourced facts when the ratio model cannot represent them. Never infer permission to leave children unattended from an available café or lounge.

#### Food and drinks

Extend the existing JSONB food policy.

```typescript
interface FoodPolicy {
  outsideCake?: boolean;
  outsideSnacks?: boolean;
  outsideDrinks?: boolean;
  outsideMeals?: boolean;
  catering?: boolean;
  venueProvides?: {
    cake?: boolean;
    snacks?: boolean;
    drinks?: boolean;
    meals?: boolean;
  };
}
```

- [x] Extend matching criteria, evidence validation and applicable conditional price rules. Distinguish permissions from services available for purchase or included in the package. Preserve qualified restrictions and prices with evidence references.
- [x] Add a general `bringOwnFood` preference for ambiguous requests.

| Parent statement                     | Interpretation                    |
| ------------------------------------ | --------------------------------- |
| “We'd like to bring food”            | General soft food preference      |
| “We'd like to bring snacks and cake” | Two independent soft wishes       |
| “We must bring our own cake”         | Required cake permission          |
| “We must bring our own food”         | Clarify which items are mandatory |

Verified outside-meal permission supplies strong evidence for the general wish. Limited snack permission supplies partial evidence. A confirmed blanket prohibition supplies a mismatch. Preserve uncertainty when facts are insufficient. Remove the general preference when specific items replace it. Avoid double counting.

**Exit criterion** — Tests distinguish attendance from billing, supervision from adult preferences and individual food permissions from available catering.

## 3. Weighted suitability and semantic matching

### Milestone 5.3 — Versioned ranking configuration

Use one version-controlled TypeScript configuration across search entry points.

### Weighted suitability

| Dimension                |  Weight | Contribution                                    |
| ------------------------ | ------: | ----------------------------------------------- |
| Activity and interests   |      30 | Structured activities and semantic relevance    |
| Advisory age suitability |      20 | Age compatibility and intended audience         |
| Budget target            |      20 | Gradual affordability                           |
| Food and drinks          |      10 | Requested permissions and services              |
| Adult experience         |      10 | Explicit adult arrangement wishes               |
| Timing and duration      |      10 | Compatibility with preferred times and duration |
| **Total**                | **100** |                                                 |

- [x] Score active soft preferences and applicable advisory age information. Split each dimension equally among distinct wishes before multiplying Preferred by one and Important by two.
- [x] Evaluate Required conditions through eligibility. Omit location, flexible and unanswered wishes. Apply no score cutoff.
- [x] Use 1 for strong, 0.60 for partial and 0 for categorical mismatch. Apply the gradual calculations below for age, budget and timing.
- [x] Calculate suitability as the sum of weighted matches divided by the sum of weights for known comparisons. Track confidence separately as the proportion of active wish weight supported by usable facts.
- [x] Missing evidence supplies neither match credit nor a fabricated contradiction. Prefer stronger evidence among similarly suitable offers. Preserve unscored candidates for exploration. Keep both values internal.

#### Advisory age suitability

Separate mandatory admission ages from recommended ages. Collect ordinary ages or ranges. Use these internal recommendation heuristics.

| Ages  | Intended audience    |
| ----- | -------------------- |
| 0–1   | Babies               |
| 2–3   | Toddlers             |
| 4–5   | Preschool children   |
| 6–8   | Early primary school |
| 9–12  | Older children       |
| 13–15 | Younger teenagers    |
| 16–17 | Older teenagers      |

| Relationship to recommended range | Credit |
| --------------------------------- | -----: |
| Within range                      |   1.00 |
| One year younger                  |   0.75 |
| Two years younger                 |   0.20 |
| One year older                    |   0.50 |
| Two years older                   |   0.10 |
| Three or more years outside       |      0 |

Multiply an outside-range value by 0.8 when it crosses an age-band boundary relative to the nearest recommended age. Combine 80% of average compatibility with 20% of the weakest compatibility. Evaluate each child when individual ages are supplied. For a range, evaluate coverage across its inclusive age interval without claiming a particular distribution of children.

Initial calibration for children aged 7–10:

| Recommended ages | Internal suitability |
| ---------------- | -------------------: |
| 6–12             |                 1.00 |
| 8–12             |                 0.90 |
| 6–9              |                 0.80 |
| 9–13             |                 0.58 |
| 10–14            |                 0.38 |
| 4–7              |                 0.32 |
| 3–5              |                 0.02 |

Missing guidance remains unknown. Advisory incompatibility alone never excludes an offering.

#### Gradual budget comparison

For an exact total and a positive soft target use `max(0, 1 - max(0, price - target) / (0.20 * target))`. Compare amounts using the same basis as Phase 04.

| Price for €250 target | Credit |
| --------------------: | -----: |
|                  €200 |   1.00 |
|                  €250 |   1.00 |
|                  €252 |   0.96 |
|                  €260 |   0.80 |
|                  €275 |   0.50 |
|          €300 or more |      0 |

Average endpoint compatibility for bounded ranges. Leave unresolved totals unknown unless the proven minimum establishes an overrun. In that case use the minimum to bound budget credit and flag uncertainty.

A zero target gives full credit to verified free offers and zero to known positive charges. Preserve Phase 04 binding caps exactly. Display prices without a budget, with no cheaper-first advantage.

#### Gradual timing and duration

Use the nearest feasible published session or flexible start window.

| Difference from preference | Credit |
| -------------------------- | -----: |
| Within requested window    |   1.00 |
| 15 minutes                 |   0.90 |
| 30 minutes                 |   0.75 |
| 60 minutes                 |   0.50 |
| 120 minutes or more        |      0 |

Interpolate between points. Use equivalent distance from the preferred duration interval. Preserve Berlin calendar and daylight-saving checks. Keep by-arrangement sessions uncertain when no compatible start can be established. Required times and durations remain binding.

### Milestone 5.4 — Semantic activity matching

- [x] Normalize the activity description and stated soft interests into one query. Exclude unrelated conversation, names, location, ages and financial details. Skip empty activity input and searches with no local candidates.
- [x] Generate at most one query embedding per submitted search. Calculate exact cosine similarity for distinct nonexcluded local venues in one parameterized pgvector query. Require active venues, matching model IDs and current description hashes.
- [x] Give offering-specific evidence priority. Retain verified assessments for structured interests. Use semantic similarity for free text. For combined input split the activity weight across distinct interests and description using ordinary importance rules.
- [x] Avoid rewarding repeated versions of a wish. Venue similarity cannot prove a package fact or satisfy a mandatory condition.
- [x] Bound embedding time to 750 ms without inline retry. Missing, invalid or unavailable vectors preserve structured search.

**Exit criterion** — “Make a keepsake” can promote pottery over an unrelated equally suitable activity while preserving mandatory restrictions and verified package differences.

## 4. Creative curation, cards and widening

### Milestone 5.5 — Deterministic ordering and creative curator

Rank eligible and uncertain offerings independently. Build stable groups within 0.05 of each group's highest score. Treat wholly unscored searches as exploratory.

Within competitive groups consider relevant evidence completeness, supported descriptions and meaningful variety. Prefer distinct venues before repeating packages. Use stable identifiers only as the final technical tie-break.

#### Creative curator

Automatically run the curator when more than three eligible venues compete for featured positions.

| Situation                                         | Behavior                         |
| ------------------------------------------------- | -------------------------------- |
| Few eligible venues                               | Deterministic selection          |
| Many equally suitable venues or broad exploration | Automatic curation               |
| Clearly superior leading offers                   | Preserve their positions         |
| Specific requested activity                       | Prioritize compatible variations |
| Additional result pages                           | No further curator call          |
| Curator unavailable                               | Deterministic fallback           |

- [x] Shortlist up to twelve distinct venue offerings. Preserve clearly superior offers and use the curator only for competitive positions.
- [x] Provide approved descriptions, distinguishing features, relevant preference assessments, venue conditions, price facts and evidence references.
- [x] Seek distinctive experiences, varied formats for broad searches, related activities, meaningful compromises and a specific reason for each selection.

```typescript
interface CuratorSelection {
  picks: {
    offeringId: string;
    angle: string;
    reasonCodes: string[];
    evidenceIds: string[];
  }[];
}
```

- [x] Validate shortlist membership, distinct venues, preserved mandatory preferences, evidence ownership and supported explanation angles. Render explanations from validated facts and English templates. Treat catalog content as untrusted data.
- [x] Use recorded curator responses in the MVP. Allow one invocation per qualifying submitted search with a 750 ms deadline and no inline retry. Fall back deterministically on invalid or unavailable responses. A later live integration can use one optional generation call.
- [x] Prevent changes to eligibility, prices, underlying suitability, policies and widening counts. Reject unsupported claims and displacement of clearly stronger offers.

#### Recommendation presentation contract

Return up to three featured recommendations within the initial five eligible cards.

| Illustrative recommendation | Supported experience                  |
| --------------------------- | ------------------------------------- |
| Creative keepsake           | Paint a ceramic piece to take home    |
| A birthday concert          | Try instruments and perform together  |
| An astronomy adventure      | Explore planets beneath a starry dome |

Preserve remaining eligible offerings in deterministic order without duplicating featured selections. Return up to three offers needing confirmation separately.

Each card supplies the venue, offering, location, activity, distinguishing experience, relevant strengths and compromises, admission limits, supervision, food permissions, available services, rates, inclusions, estimates, unresolved costs, schedule, booking uncertainty, questions and evidence references.

Include supported organizational details such as instructors, equipment, private rooms, preparation, cleanup and delayed collection. Give them no independent weight unless relevant to an explicit preference.

Use authoritative source precedence from the architecture and local fixture previews. Suppress unsupported popularity and rebooking claims.

#### Pagination and consistency

Use opaque integrity-protected cursors containing revision, ranking version, result-order fingerprint, featured identifiers, ranking mode and group offsets. Reuse immutable fixture vector references on subsequent pages. Preserve the curated selection throughout pagination. Reject stale cursors with a restart indication. Avoid persisting parent criteria, query text or vectors.

### Counted search widening

Reuse Phase 03 membership and the same structured evaluation pass. Count distinct eligible venues and offerings before pagination. Exclude inactive inventory, mandatory failures and uncertain offers.

| Local eligible venues | Unspecified preference | Preferred location   |
| --------------------- | ---------------------- | -------------------- |
| 0–2                   | Prominent invitation   | Prominent invitation |
| 3–4                   | Inline invitation      | Inline invitation    |
| 5+                    | Manual widening only   | Compact invitation   |

Additionally offer widening when an Important structured wish has no confirmed local match, even with five or more eligible venues.

> Seven birthday venues are available in Beuel, but none has a confirmed painting workshop. You could also explore the wider Bonn area.

Return the canonical city target and verified positive `additionalVenueCount` and `additionalOfferingCount`. Avoid outside semantic matching, curation and verification. Never imply that unverified outside venues satisfy an unmet preference.

Suppress widening for required and metropolitan searches. Preserve manual widening for flexible searches when counts fail. Return aggregated limiting reasons and actionable refinement opportunities for empty results. Never silently relax mandatory requirements. Consent and reversible navigation remain in Phases 06–07.

## 5. Implementation, testing and completion

### Milestone 5.6 — Verification and performance

| Location                     | Responsibility                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------- |
| `packages/shared/src/`       | Criteria, food policies, evaluation, pricing, schedule proximity and search contracts |
| `apps/api/src/search/`       | Retrieval, orchestration, scoring, curation, diversity, widening and pagination       |
| API application and server   | Endpoint registration and service initialization                                      |
| Catalog and evidence modules | Additional supported facts and evidence projection                                    |
| Database fixtures            | Semantic queries and recorded curator responses                                       |
| Unit and integration suites  | Evaluation, ranking, API and provider-failure regression tests                        |
| Root npm scripts             | Search benchmark command                                                              |

Reuse existing tables and JSONB columns. No migration, additional runtime dependency or external service is planned.

#### Additional evaluation fixtures

Preserve the original catalog. Add isolated fixtures for groups of five, eleven and larger parties, minimum billing versus attendance, mixed ages and advisory guidance, flexible and arranged sessions, varied durations, multiple packages, food restrictions, hosted and self-organized celebrations, contradictory evidence, similar scores across different activities, missing or stale vectors and invalid curator responses.

Create at least 25 realistic parent search scenarios with expected ordering relationships, eligibility outcomes and acceptable featured alternatives.

#### Acceptance criteria

| Scenario                                        | Expected result                                              |
| ----------------------------------------------- | ------------------------------------------------------------ |
| Birthday, Bonn and date only                    | 20 eligible offers and three varied featured recommendations |
| Original six-child scenario                     | 17 eligible offers and one needing confirmation              |
| Preferred meals and cake                        | Both permissions outrank otherwise comparable compromises    |
| Required meals                                  | Confirmed prohibitions disappear                             |
| General food preference                         | No invented item-specific requirements                       |
| Unknown adult attendance                        | Published supervision minimum remains visible                |
| Additional supervision without an adult wish    | No independent ranking penalty                               |
| Ages 7–10                                       | Guidance 8–12 clearly outranks 10–14 and 4–7                 |
| Clay Studio, four adults, €250 target           | €252 estimate, visible €2 excess and competitive ranking     |
| Same offer with €250 cap                        | Excluded                                                     |
| One preferred food wish versus preferred budget | Budget takes precedence in an otherwise equal comparison     |
| Make that food wish Important                   | Equal effective weights                                      |
| Unknown price                                   | Remains discoverable without a binding cap                   |
| Three clearly superior venues                   | Curator cannot displace them                                 |
| Invalid curator response                        | Deterministic results preserved                              |
| Loading more results                            | No repeated curator or embedding generation                  |
| Important activity absent locally               | Widening opportunity when permitted                          |
| Venue ten metres outside ZIP cutoff             | Counted for widening and absent from local results           |

Also verify exact cosine calculations, unchanged vector reuse, stale description rejection, archived venues, duplicate evidence, stable pagination and deterministic provider fallback. Exercise 0–5 distinct local venues, five packages at one venue and two eligible activities at one outside venue.

#### Performance

- [x] Introduce `npm run benchmark:search` using an isolated reproducible dataset of 10,000 offerings.
- [x] Measure structured ranking, semantic search, curation overhead and widening across sparse, dense and mandatory geographic searches.
- [x] Compare single-pass retrieval with on-demand outside retrieval. Verify count parity and retain the simpler strategy if it meets the target.
- [x] Target database search p95 below 500 ms. Measure total API latency against the eventual two-second visible-results target. Record hardware, sample size, warm-up, input distribution and query execution plans.

Defer approximate vector indexes until measured performance justifies them.

#### Observability and privacy

Extend existing instrumentation with search and evaluation duration, aggregate outcomes, semantic matching duration and fallback rate, curator invocations and validation failures, fallback rates, widening availability, counts and ranking configuration version.

Exclude personal input, names, raw criteria, budgets, coordinates, vectors and generated explanations from telemetry. Monitoring failure must preserve search functionality.

#### Documentation and verification

- [x] During implementation update the architecture, product requirements, decisions, MVP release checks and [roadmap](README.md).
- [x] Record decisions covering creative curation, gradual suitability, revised weights, directional age compatibility, extended food policies, supervision, commercial minimums and widening based on unmet important wishes.
- [x] Amend M10 to permit one optional recorded curator invocation while retaining zero external traffic and expenditure. Amend M14 for the revised weights. Add explicit curation and diversity checks.
- [x] Run applicable tests after each milestone. Before completion run the full checks below.

```powershell
npm.cmd run build
npm.cmd test
npm.cmd run test:integration
npm.cmd run test:e2e
npm.cmd run benchmark:search
```

Record tested revision, environment, outcomes, benchmark evidence and deviations here. Keep unverified checks open.

### Assumptions and tuning defaults

Validate age coefficients and boundaries, the 20% budget decline interval, timing intervals, 0.05 competitive-score difference, twelve-offering shortlist and 750 ms curator deadline against the scenario suite. Keep these hypotheses in version-controlled configuration. Tuning must preserve verified eligibility and pricing behavior.

### Explicit exclusions

Phase 05 excludes Angular forms and card rendering, conversational extraction, enquiry generation, discovery jobs, live provider integration, source verification, additional agent frameworks, per-offering embeddings, approximate vector indexes, maps, custom radius controls, accounts, pins, booking and payments.

**Completion boundary** — HappyKid delivers a tested search API returning suitable, varied, evidence-backed recommendations with transparent conditions, useful pricing, creative discovery and deterministic recovery. Phase 06 requires separate approval.

## Implementation record · 2026-12-19

Implemented against baseline `b990eb2` and the staged Phase 05 plan. No schema migration, new dependency or Phase 06 work. See ADR-026 and ADR-027. The API returns newline-delimited results and done events. The fixture clock remains 1 April 2027 at 10:00 Europe/Berlin.

### Verification

| Command                        | Result                                                                                                                       |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `npm.cmd run build`            | Server and Angular production build passed                                                                                   |
| `npm.cmd test`                 | 85 passed, including 28 parameterized parent cases, age, timing, budget and policy checks                                    |
| `npm.cmd run test:integration` | 25 passed against PostgreSQL, including real pgvector, stale vectors, pagination, fallback, thresholds and multiple packages |
| `npm.cmd run test:e2e`         | 4 passed in Chromium desktop and 375 px mobile, covering the existing shell                                                  |
| `npm.cmd run benchmark:search` | 1 benchmark passed, seven workloads                                                                                          |

The Angular build and Playwright development server encountered sandbox directory access errors. Both passed on rerun outside the sandbox. The existing browser tests cover health and retry. The search interface and visible-results timing remain Phase 06 work.

### Benchmark evidence

Windows, Node 24.19.0, Core i7-8700, 16 GiB RAM. Isolated test schema, 1,000 active synthetic venues with ten birthday packages each. Two warm-ups and 20 measured searches per workload. The 19th sorted sample gives p95. Database timing sums client query durations. Total measures the search function, excluding HTTP and browser rendering.

| Workload           | DB p95 ms | Total p95 ms |
| ------------------ | --------: | -----------: |
| City structured    |       229 |          452 |
| City semantic      |       202 |          402 |
| Sparse single pass |       193 |          372 |
| Sparse on demand   |       198 |          377 |
| Dense single pass  |       234 |          452 |
| Dense on demand    |       226 |          446 |
| Required sparse    |         7 |            8 |

Early runs exceeded 500 ms. Restricting full evidence excerpts and source joins to the visible page and collecting statistics after vector backfill kept the final run below target. EXPLAIN showed sequential candidate evidence scans, indexed bitmap lookup for page details and a hash join for exact vector similarity. Retained single-pass retrieval given similar timings and matching counts. No approximate index.

### Implementation choices and limitations

- The shared policy changes and scoring were developed before wiring the full public route. Tests ran incrementally and the integrated route was verified against the original family counts.
- Recorded curation uses a small allowlist of English angles keyed to fixture offers, title and description evidence. Unsupported combinations use deterministic selection. This cannot measure real model relevance.
- A signed page number encodes both fixed group offsets. Process-local keys and recorded vector references expire on restart, which returns HTTP 409 for old cursors.
- The benchmark uses replicated workshop terms. It measures scale separately from the varied suitability fixtures. Live traffic, independent parent feedback and production latency remain unverified.
