# Phase 03 · Geographical search

**Status** Verified on 2026-12-18 · **Requires** [Phase 02 · Database and catalog](02-database-and-catalog.md) (verified)

[Search behavior](#2-search-behavior-and-architecture) · [Contracts and API](#3-contracts-api-and-database-queries) · [Milestones](#4-implementation-milestones) · [Acceptance criteria](#5-testing-strategy-and-acceptance-criteria)

## 1. Objective and current implementation

Resolve one location from chat or the editable form. Distinguish a preferred area from a firm requirement. Help parents compare genuinely different venues and return to their original area after widening. See [ADR-020](../DECISIONS.md#adr-020--local-preferences-and-venue-counts).

**Requirements covered** — [FR-GEO-01–03 and FR-SEARCH-04](../PRODUCT.md#location-and-matching), [FR-PLAN-01](../PRODUCT.md#planning-and-conversation), NFR-I18N-01, NFR-PERF-01 and NFR-PRIV-01. Prepare the geographical portion of [MVP acceptance check M04](../MVP.md#release-checks).

### Phase 02 baseline

| Component           | Current state                                                 | Phase 03 action                                                     |
| ------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------- |
| `places`            | Seven locations, one level of districts, three postal centers | Support nested areas, aliases and complete fixture ZIP coverage     |
| `venues`            | Administrative membership and indexed geography               | Implement geographical filtering                                    |
| PostGIS             | Installed and verified                                        | Apply the configured ZIP cutoff with an inclusive spatial predicate |
| Shared contracts    | Zod catalog schemas                                           | Extend with location search contracts                               |
| Fastify API         | Health endpoints and telemetry                                | Add place lookup endpoint                                           |
| Configuration       | Validated environment variables                               | Add the server-side ZIP default                                     |
| Test infrastructure | Isolated PostgreSQL schemas and fixtures                      | Extend geographical integration tests                               |

Phase 03 reused `places.parent_id`, postal reference points and venue assignments. The existing migration allows a district parent. The importer now validates the full chain up to a city. **No new dependencies, tables or migrations were needed.**

## 2. Search behavior and architecture

### Agreed geographical rules

| Parent's input                                         | Effective search area                                | Editable label            |
| ------------------------------------------------------ | ---------------------------------------------------- | ------------------------- |
| `53225` or `53225 Bonn`                                | Configured 10 km default around the postal center    | Around 53225 · 10 km      |
| `Beuel`, `Bonn-Beuel`                                  | Beuel and all its neighborhoods                      | Beuel district            |
| `Bad Godesberg`, `Godesberg`                           | Bad Godesberg and its neighborhoods                  | Bad Godesberg district    |
| `Bonn center`, `Bonn centre`, `Zentrum`, `Mitte`       | Bonn-Zentrum                                         | Bonn-Zentrum              |
| `Bonn`, `Bundesstadt Bonn` or an accepted wider search | All supported venues in the same metropolitan market | Bonn and surrounding area |

The market is the catalog's coverage area and may include neighboring municipalities. A ZIP center is an approximate origin. In the baseline fixtures, 53225 reaches 20 active venues while Beuel contains four. Show the area label before search so parents can correct the interpretation. Treat 10 km as an initial configurable default to validate with parents.

- Resolve the complete location phrase. A qualifying city does not override a district or ZIP. A statement about home or school does not override an explicit destination. “We live in 53225 but want the party in Bad Godesberg” selects Bad Godesberg.
- Ask for a ZIP, named area or city if missing. “Anywhere around Bonn” already selects the whole market. Clarify ambiguous names. For “Beuel or Bad Godesberg”, acknowledge both and ask which to try first, or offer the whole Bonn area. Simultaneous multi-area selection is deferred.
- Explain unsupported strict distance limits before asking for a supported choice. Use no custom radius, per-venue distance calculation or proximity ranking. Where available, later cards show district and address so parents can judge access.

### Location preference

| Input              | `locationPreference` | Search behavior                                                                                                                                               |
| ------------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| “Preferably Beuel” | `preferred`          | Show local matches first. Proactively surface suitable alternatives even with five or more local venues.                                                      |
| “Only Beuel”       | `required`           | Enforce the selected area. Skip outside retrieval and suggestions even at zero matches. The parent can explicitly edit the location or relax the restriction. |
| “In Beuel”         | `null`               | Start locally. Suggest widening when fewer than five suitable local venues qualify.                                                                           |

Extract a preference only when expressed. The optional form control can correct or clear it. Never require a separate preference answer. Changing the location clears its prior preference unless the parent restates it. A metro-wide selection has no wider target.

### Widening a search

> We found 2 suitable venues in Beuel. Another 8 venues in the Bonn area offer 13 matching activities.
>
> **Search the Bonn area** · **Keep Beuel**

These counts are illustrative. Count **distinct venues with at least one recommended offering** before pagination. Five packages at one studio count as one venue. Count distinct matching activities separately. Keep uncertain offers, duplicates, inactive inventory and mandatory failures out of both counts. A suitable venue 10 metres outside the ZIP cutoff can contribute to the wider count without entering local cards.

| Local venues | Invitation when eligible alternatives exist                                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------------- |
| 0–2          | Prominent invitation with the number of additional venues                                                     |
| 3–4          | Smaller inline invitation                                                                                     |
| 5+           | Manual widening for unspecified intent. For an explicit preference show a compact count alongside the action. |

The table applies only to local searches open to widening. Keep the manual action available if the count is unavailable. Omit the numeric invitation for zero additional venues or failed counts. Never interpret a failed count as zero. Reserve the count for the current search revision. An invitation makes no claim of booking availability.

Widen only after acceptance. Save the original area and preference in page memory, switch to Bonn and surrounding area, preserve all other criteria and restart at page one. **Back to Beuel** restores the prior location and preference with the latest non-location edits. Discard the saved area after returning, selecting another area manually or resetting. Declining preserves local results and dismisses the invitation for that revision.

### Processing flow

```mermaid
flowchart TD
    A[Resolve one editable location and preference] --> B{Resolved?}
    B -->|No| C[Clarify or offer a supported area]
    C --> A
    B -->|Yes| D{Area and intent}
    D -->|Required local area| E[Retrieve local candidates only]
    D -->|City| F[Retrieve the supported market]
    D -->|Preferred or unspecified local area| G[Mark market candidates as local or outside]
    E --> H[Apply eligibility and pricing once]
    F --> H
    G --> H
    H --> I[Show selected-area results]
    I --> J{Eligible for a wider suggestion?}
    J -->|No| K[Keep current area]
    J -->|Yes| L[Show distinct additional venue count]
    L -->|Decline| K
    L -->|Accept| M[Remember original area and search the Bonn area]
    M -->|Back to original area| A
```

Phase 03 supplies the location contracts and membership flags. Phases 04–05 own eligibility, ranking and counts. Phases 06–07 own the form, conversational interpretation, consent and return action.

### Architectural choices

| Approach                             | Decision     | Rationale                                                                 |
| ------------------------------------ | ------------ | ------------------------------------------------------------------------- |
| Local place lookup                   | **Selected** | Already available, deterministic and offline                              |
| External geocoding API               | Deferred     | Unnecessary for supported parent locations                                |
| PostGIS postal cutoff                | **Selected** | Use the existing spatial index for ZIP searches only                      |
| Per-venue distance calculation       | Excluded     | Membership in the requested area is sufficient                            |
| District membership and market scope | **Selected** | Named areas include descendants. City names select the whole market       |
| Geographic boundary polygons         | Deferred     | Additional datasets and maintenance without an MVP requirement            |
| Application-level caching            | Deferred     | The small, local place catalog is sufficient                              |
| Fuzzy matching library               | Deferred     | Explicit aliases and normalized prefix matching cover the current catalog |

## 3. Contracts, API and database queries

### Shared TypeScript contracts

Add browser-safe Zod schemas and inferred types through `@happykid/shared/geography`. Reuse the [shared location design](../ARCHITECTURE.md#planner-and-interaction-model).

```typescript
type PlaceKind = 'city' | 'district' | 'postalCode';

interface PlaceOption {
  placeId: string;
  kind: PlaceKind;
  label: string;
  parentLabel?: string;
}

type SearchLocation = Pick<PlaceOption, 'kind' | 'placeId'>;

interface GeographicCriteria {
  location: SearchLocation | null;
  locationPreference: 'preferred' | 'required' | null;
}

type EffectiveSearchArea =
  | { mode: 'postalCode'; place: PlaceOption; defaultRadiusKm: number }
  | { mode: 'district'; place: PlaceOption }
  | { mode: 'metroWide'; place: PlaceOption };
```

The client supplies a validated place ID and kind plus the optional preference. A missing preference means unspecified. An unresolved location cannot be searched. The server resolves the market and provides the effective area. The ZIP default is read-only response metadata. Selecting Bonn and accepting a wider search use the same city ID. Reject client-supplied radii, coordinates and market overrides.

### Place lookup API

Introduce one public endpoint.

```http
GET /api/places?q=Beu
```

Example response

```json
{
  "status": "suggestions",
  "places": [
    {
      "placeId": "fixture:bonn:beuel",
      "kind": "district",
      "label": "Beuel",
      "parentLabel": "Bonn"
    },
    {
      "placeId": "fixture:bonn:beuel-mitte",
      "kind": "district",
      "label": "Beuel-Mitte",
      "parentLabel": "Beuel"
    }
  ]
}
```

| Resolution status | Meaning                                                                                                                                                     |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resolved`        | Exactly one complete canonical name, postal code or alias matches                                                                                           |
| `suggestions`     | Prefix matches exist, requiring selection or further input                                                                                                  |
| `ambiguous`       | Multiple distinct places match the complete input                                                                                                           |
| `unknown`         | No supported location matches. For a well-formed unsupported ZIP, explain that the postal center is unavailable and offer a named area or Bonn-wide search. |

Return at most ten distinct suggestions. Determine ambiguity before limiting the response. Prefer complete matches over prefixes. Sort remaining suggestions by normalized label and stable ID. An unknown response has an empty `places` array and a `reason` of `unsupported_postal_code` or `unknown_place`. Accept one `q` value of 1–200 trimmed characters.

| HTTP status | Behavior                                              |
| ----------- | ----------------------------------------------------- |
| `200`       | Valid lookup, including unknown and ambiguous results |
| `400`       | Missing, empty or malformed query                     |
| `503`       | Database connection failure or timeout                |
| `500`       | Unexpected internal error with a sanitized response   |

The complete venue search endpoint remains scheduled for [Phase 05](05-venue-search-and-ranking.md).

### Location normalization

- Trim leading and trailing whitespace.
- Collapse consecutive whitespace.
- Normalize Unicode and German case consistently.
- Preserve postal codes as strings, including leading zeros.
- Match canonical names, ZIP strings and explicit aliases. Add `Bonn center` and `Bonn centre` to Bonn-Zentrum in the fixture data alongside `Zentrum` and `Mitte`. Preserve the existing place ID.
- Match complete qualified phrases before shorter tokens. For example, `Bonn center` resolves to the district even though `Bonn` is a valid city.
- Treat query characters literally.
- Deduplicate matches by place ID.
- Never automatically resolve a partial name, even when only one suggestion exists.

For the initial Bonn catalog, retrieve supported place metadata in one parameterized query and perform normalization and matching in TypeScript. This keeps canonical names and aliases under the same normalization rules without additional database extensions.

### Place hierarchy and ZIP coverage

- Keep the existing kinds. Use `district` for named subareas at any depth. Give each venue one most specific verified administrative place. City and postal rows remain roots. A district can have a city or another district as its parent.
- Validate parent existence, same-market ancestry and eventual termination at a city. Reject self-links, cycles, postal parents and cross-market links. Resolve descendants with a market-scoped recursive query using distinct IDs to avoid duplicates and guard against cycles.
- Add a synthetic Beuel-Mitte child of Beuel and assign Demo Paper House to it. Keep the existing Beuel area total unchanged. Distinguish a child name from an alias of its parent.
- Add a synthetic 53117 reference point covering its four existing fixture addresses. Require a matching enabled postal center for every nonempty ZIP on an active Bonn demo venue in the baseline coverage test. The baseline grows from seven to nine places. Unknown or unsupported ZIPs must offer a correction or a broader choice without guessing coordinates or substituting a nearby ZIP.
- Keep the demo coverage check separate from the general importer. A missing postal center does not disqualify an otherwise verified venue from district or city searches.

### Geographic candidate retrieval

Return each candidate once. Keep missing price, availability and embedding information available for later evaluation.

```typescript
interface GeographicCandidate {
  venueId: string;
  withinSelectedArea: boolean;
}

interface GeographicResult {
  area: EffectiveSearchArea;
  candidates: GeographicCandidate[];
  wideningTarget?: SearchLocation;
}
```

The optional target is the verified Bonn city selection for preferred or unspecified local searches. The caller must choose it explicitly to change the effective area.

#### Area predicates

First restrict every query to active venues in the configured catalog and market. Resolve the requested place in that same market.

| Area       | Definition of `withinSelectedArea`                                                                                          |
| ---------- | --------------------------------------------------------------------------------------------------------------------------- |
| ZIP        | `ST_DWithin(v.location, origin.reference_point, $1)` with the server default converted to metres, inclusive of the boundary |
| Named area | Venue administrative ID belongs to the selected place or its descendant set                                                 |
| Metro-wide | True for every supported venue in the market, including covered neighboring municipalities                                  |

For required local searches apply the predicate in SQL and return only matches. For preferred or unspecified local searches retrieve the active market candidates in one batch and mark membership. For a city search return the full supported market. Outside candidates are internal and never enter local cards or local pagination.

[Phase 05](05-venue-search-and-ranking.md#counted-search-widening) applies the structured rules once, groups by membership and ranks only the selected area. Benchmark this approach against fetching outside candidates on demand. A membership flag in the projection can require scanning the market. Inspect the GiST plan for the selective ZIP filter separately.

#### Common restrictions

- Exclude archived venues.
- Restrict results to the configured Bonn catalog.
- Validate place IDs and kinds against the database.
- Use parameterized SQL.
- Avoid per-venue database calls.
- Preserve every matching candidate for subsequent eligibility evaluation.

Do not apply preliminary result limits, semantic ranking, offering eligibility or price filters during this phase.

### Configuration

Add the following environment setting.

```dotenv
DEFAULT_POSTAL_RADIUS_KM=10
```

Validate it as a positive, finite number during application startup. Use 10 km when the setting is absent.

Keep the supported market fixed to `de-bonn` for the MVP. Reuse the fixture catalog namespace for isolation. No distance input field or map is introduced.

## 4. Implementation milestones

### Milestone 3.1 — Shared location contracts

- [x] Define place options, resolution results, geographic criteria, optional location preference and effective area schemas.
- [x] Preserve existing shared package exports.
- [x] Add validated default-distance configuration.
- [x] Implement normalization and exact/prefix matching.
- [x] Reject client-supplied distance fields, invalid place IDs and kinds inconsistent with the selected place.

**Acceptance** — Unit tests demonstrate deterministic normalization, alias matching, ambiguity detection, preserved leading zeros and correct distance defaults.

### Milestone 3.2 — Place resolution and API

- [x] Add the English center aliases, Beuel-Mitte and postal center 53117. Update the expected baseline to nine places and verify repeated loads.
- [x] Extend the importer to validate the entire parent chain. Replace the test rejecting any district parent with valid nesting and invalid-chain tests.
- [x] Implement the database lookup against existing `places` records.
- [x] Register `GET /api/places`.
- [x] Return distinct, bounded place suggestions.
- [x] Resolve exact matches without automatically selecting partial matches.
- [x] Handle unavailable databases and malformed input.
- [x] Integrate with the existing Fastify logging and tracing lifecycle.

**Acceptance** — API integration tests cover all four resolution states and HTTP error responses.

### Milestone 3.3 — Geographic filtering

- [x] Implement server-side place ID resolution.
- [x] Match named districts and their descendants by membership and city names by market.
- [x] Apply the configured ZIP cutoff using PostGIS only for postal searches.
- [x] Return unique venue IDs with membership flags and the effective area.
- [x] Exclude archived and out-of-market venues.
- [x] Verify database query plans against the existing indexes.

**Acceptance** — All postal boundary and area membership tests pass against real PostgreSQL/PostGIS. The result contains no per-venue distances.

### Milestone 3.4 — Prepare explicit widening

- [x] Resolve the canonical Bonn city selection as the widening target for both ZIP and district searches.
- [x] Partition preferred and unspecified searches by membership in a single market candidate query.
- [x] Restrict required searches to local candidates only and omit any widening target.
- [x] Keep ambiguous and unknown locations unresolved until the parent makes a choice.
- [x] Verify that a metro-wide selection has no further widening target.

**Acceptance** — For preferred and unspecified intent, the two groups partition the active market without overlap. Required searches return only the selected group. No local result set widens automatically. Later phases own the eligible count, prompt and return action.

### Milestone 3.5 — Observability and documentation

- [x] Record place lookup duration, resolution outcomes and geographic query duration.
- [x] Record candidate counts and search-area categories.
- [x] Reuse existing OpenTelemetry and structured logging.
- [x] Exclude raw location queries, postal codes, coordinates and SQL parameters from telemetry.
- [x] Update README, architecture, ADR-020, roadmap and the Phase 03 verification record.
- [x] Record all test results and deviations.

**Acceptance** — Successful and failed searches produce sanitized diagnostics. Exporter failure does not interrupt geographical processing.

### Affected components

| Location                           | Changes                                                                           |
| ---------------------------------- | --------------------------------------------------------------------------------- |
| `packages/shared/src/geography.ts` | Shared schemas and location types                                                 |
| `packages/shared/package.json`     | Geography subpath export                                                          |
| `apps/api/src/geography/`          | Normalization, lookup, area resolution and geographic SQL                         |
| `apps/api/src/app.ts`              | Place lookup route registration                                                   |
| `apps/api/src/server.ts`           | Database and configuration wiring                                                 |
| `apps/api/src/catalog/fixtures.ts` | Validate nested administrative areas                                              |
| `database/fixtures/bonn.json`      | English center aliases, Beuel-Mitte, Demo Paper House assignment and 53117 center |
| `apps/api/src/config.ts`           | Default postal distance                                                           |
| `.env.example`                     | Document new configuration                                                        |
| `tests/unit/`                      | Normalization and area-selection tests                                            |
| `tests/integration/`               | PostGIS and API integration tests                                                 |
| `README.md` and `docs/`            | Configuration, decisions and verification evidence                                |

## 5. Testing strategy and acceptance criteria

### Place resolution

| Input                                               | Expected result                                                                                  |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `Bonn`                                              | Resolved city selecting the whole Bonn market                                                    |
| `BONN`                                              | Same city                                                                                        |
| `Bundesstadt Bonn`                                  | Resolved city through alias                                                                      |
| `Bonn-Beuel`                                        | Resolved district                                                                                |
| `Bad Godesberg` and `Godesberg`                     | Same district                                                                                    |
| `Bonn center`, `Bonn centre`, `Zentrum` and `Mitte` | Bonn-Zentrum district, distinct from all Bonn                                                    |
| `Beuel-Mitte`                                       | Resolve the specific child, distinct from Beuel and Bonn-Zentrum                                 |
| `53111 Bonn`                                        | Postal center for 53111                                                                          |
| `53117`                                             | Resolve the new synthetic center and include all four matching addresses at the baseline default |
| `Demo quarter`                                      | Two ambiguous districts                                                                          |
| `53111`                                             | Resolved postal center                                                                           |
| `531`                                               | Postal suggestions                                                                               |
| `01234`                                             | Preserve leading zero and return unknown                                                         |
| `Beu`                                               | Suggest Beuel and Beuel-Mitte without automatic selection                                        |
| Unsupported city                                    | Unknown with no automatic fallback                                                               |
| Empty input                                         | HTTP 400                                                                                         |

### Geographic integration tests

The Phase 02 baseline gives these totals. The new Beuel-Mitte case is a Phase 03 expectation. The remaining column applies only when wider alternatives are permitted.

| Search                      | Active venues in area | Remaining active venues in market |
| --------------------------- | --------------------: | --------------------------------: |
| Bonn metropolitan catalog   |                    21 |                                 0 |
| Beuel including Beuel-Mitte |                     4 |                                17 |
| Beuel-Mitte                 |                     1 |                                20 |
| Bonn-Zentrum                |                    11 |                                10 |
| Bad Godesberg               |                     2 |                                19 |
| 53111 with default 10 km    |                    19 |                                 2 |
| 53225 with default 10 km    |                    20 |                                 1 |
| 53173 with default 10 km    |                    16 |                                 5 |
| Expanded Bonn-wide search   |                    21 |                                 0 |

These totals precede eligibility and pricing. Test that a neighborhood venue appears once in its own area, its parent and the metro search. A sibling and a venue assigned only to the parent must stay outside the child selection. Add isolated examples of a neighboring municipality in the market and an out-of-market venue.

### Boundary tests

Reuse the Phase 02 fixture locations relative to postal code `53111`.

| Venue                | Distance | Expected at 10 km |
| -------------------- | -------: | ----------------- |
| Demo Puzzle Lodge    |  9,999 m | Included          |
| Demo Grenzatelier    | 10,000 m | Included          |
| Demo Memory Workshop | 10,001 m | Excluded          |
| Demo Kite Field      | 12,500 m | Excluded          |

All four are included in a Bonn-wide geographic search. Also test an isolated venue 10 metres beyond the cutoff. Verify that it is absent locally and available in the remaining market candidate set.

### Additional checks

- Unknown, removed, mismatched and out-of-market place IDs cannot bypass geographic restrictions.
- Test multi-level ancestry, missing parents, cycles, postal parents and cross-market links. Verify a missing ZIP center produces an unsupported-area response and preserves named-area access.
- Compare “preferably Beuel”, “only Beuel” and “in Beuel” using structured inputs. All select the same four local venues. Only the first and third include 17 outside candidates internally.
- In Phases 05–07 verify five packages at one venue count once, no outside suggestion for required areas, and Back restores the original area and preference without undoing a later budget edit.
- Changing the configured default affects only postal searches. The same change leaves district and metropolitan results intact.
- An archived venue never appears.
- Missing embeddings do not affect geographic results.
- Geographic filtering returns unique venue IDs.
- Failed database queries produce sanitized errors.
- No external provider requests occur.
- Query count remains independent of the number of matching venues.
- Inspect `EXPLAIN (ANALYZE, BUFFERS)` for representative geographical queries. A sequential scan over the small fixture catalog is acceptable.
- Preserve all existing Phase 01 and Phase 02 tests.

### Verification commands

```powershell
npm.cmd run build
npm.cmd test
npm.cmd run db:migrate
npm.cmd run fixtures:load
npm.cmd run test:integration
npm.cmd run test:e2e
```

Run the applicable tests after each milestone and the complete suite before marking Phase 03 verified.

### Verification record

Approved 2026-12-18. Baseline `9509361` with the staged Phase 03 plan. Node 24.19.0, npm 11.17.0. No new dependencies or database migrations.

- **3.1** — `npm test` passed 16 tests including full-phrase matching, literal prefix handling, Unicode, duplicate IDs, ambiguity, postal defaults and contract validation. Server-side ID and kind matching is checked with real catalog rows in 3.3.

- **3.2** — `npm test` passed 17 tests and `npm run test:integration` passed 14. `npm run db:migrate` found the schema current. Two `npm run fixtures:load` runs produced nine places and reused 20 vectors on PostgreSQL 17.12, PostGIS 3.7.0 and pgvector 1.0.0. Verified all four lookup states and sanitized errors.

- **3.3** — 17 integration tests passed against PostgreSQL/PostGIS. The inclusive ZIP check allows 10 nanometres for geodesic round-off after `ST_Project` at 10,010 m. The same venue 1 mm outside stays excluded. Read-only `EXPLAIN (ANALYZE, BUFFERS)` showed `venues_location` for required 53111 (19 venues), a recursive union for Beuel (4 local), and market scans for flexible and metro-wide queries (21 active).

- **3.4** — 18 integration tests passed. Required Beuel returned four local venues only. Preferred and unspecified Beuel kept the same four local and 17 outside, with an explicit Bonn target. Verified ZIP overrides, empty areas, unresolved input and metro-wide termination.

- **3.5** — Full workspace build, 17 unit tests, 19 integration tests, 4 Playwright checks (desktop and mobile) and strict TypeScript checks for unit and integration files passed. Migrations were current. Fixture replay produced 9 places, 22 venues, 33 offerings and 20 reused vectors with zero external calls. Verified trace correlation, bounded metrics, sanitized failure paths and continued service with an offline exporter. A live Fastify smoke test confirmed `Beu`, `Bonn center`, `53117`, `Demo quarter` and `01234` against the loaded development catalog.

### Implementation notes and deviations

The scope and dependencies stayed as approved. The internal result includes `wideningTarget` to carry the city selection required by milestone 3.4. The example for `Beu` now shows both matching districts. Unknown lookups include a reason so the caller can distinguish unsupported postal coverage. The only numerical adjustment is the boundary tolerance documented in milestone 3.3. No public venue search, counts, prompts or Phase 04 logic were added.

## 6. Risks and explicit exclusions

| Risk                                                     | Mitigation                                                             |
| -------------------------------------------------------- | ---------------------------------------------------------------------- |
| Postal center misrepresents the parent's location        | Label the ZIP default and offer an explicit Bonn-wide search           |
| Ambiguous aliases resolve incorrectly                    | Require explicit selection                                             |
| A match falls just outside the default area              | Offer eligible venue counts and manual widening when allowed           |
| A small local search scans the whole market              | Compare single-pass and on-demand queries on the Phase 05 benchmark    |
| Geographical filtering hides eligible venues prematurely | No candidate truncation before eligibility                             |
| Unknown location silently expands the search             | Require an explicit Bonn-wide choice                                   |
| Location information leaks into telemetry                | Use bounded outcome codes and omit raw query data                      |
| Place lookup becomes expensive as coverage grows         | Measure performance before adding normalized search indexes or caching |

**Explicitly excluded from Phase 03**

- Simultaneous multi-area searches and persistent location history.
- Custom distance criteria, per-venue distance calculation, boundary polygons and proximity ranking.
- Maps, radius sliders, home addresses and device geolocation.
- External geocoding and nationwide postal datasets.
- Angular planning forms and autocomplete controls.
- Conversational location extraction.
- Offering eligibility, age restrictions and price calculations.
- Semantic ranking, recommendation cards and pagination.
- The complete venue search API.
- Discovery and scheduled catalog maintenance.
- Additional database extensions and npm dependencies.

**Completion boundary** — Phase 03 delivers a working place lookup API and a tested geographical filtering component ready for integration with later search phases. Phase 04 begins only after separate approval.
