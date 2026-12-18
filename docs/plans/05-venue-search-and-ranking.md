# Phase 05 · Venue search and ranking

**Status** Planned · **Requires** 03 and 04, including the Phase 02 vector schema

Deliver [FR-SEARCH-01 through FR-SEARCH-05](../PRODUCT.md#location-and-matching) using [the semantic search design](../ARCHITECTURE.md#semantic-search-over-venue-descriptions). A parent who describes a desired experience should find relevant offers even if the venue uses different words.

## Preparation in Phase 02

- [ ] After approval, enable pgvector in development and test databases with a new numbered migration. Fail the migration with installation guidance when the server lacks the extension. Leave the Phase 01 migration intact.
- [ ] Add venue description, source language and content hash. Associate description evidence with the venue. Create `venue_embeddings` with a venue foreign key, versioned model ID, description hash, `vector(1536)` value and generation timestamp. Enforce one row per venue and model version.
- [ ] Seed both matching and unrelated descriptions, including a German pottery description. Provide deterministic query and venue vectors from fixtures. Include a venue without a description.

## Search implementation

- [ ] Extend the shared draft with optional `activityDescription`. Phase 06 exposes it in the form. Phase 07 preserves free-text preferences during extraction even when no canonical tag matches. Clear the previous query when the parent removes the preference.
- [ ] In the API, use the same validated embedding provider for descriptions and interest queries. Use one query vector per submitted preference search. Send only the activity preference and interests. Skip empty text. Never embed raw chat history.
- [ ] Reuse [Phase 03 membership flags](03-geographical-search.md#area-predicates). Apply Phase 04 eligibility and pricing once per offering. Separate selected-area results from outside candidates before ranking. Keep known violations out of both groups. Only local cards enter a local search. Never rank by distance.
- [ ] Fetch exact cosine similarity for distinct eligible venue IDs in one parameterized query. Match both the active model version and current description hash. Keep the candidate list intact if a venue has no score.
- [ ] Within equal occasion and explicit interest fit, sort scored offers by descending similarity in their existing slots. Preserve baseline order for ties. Apply venue diversity and pagination afterwards. Reuse the query vector for same-request verification updates.
- [ ] Bound query embedding time to 750 ms with no inline retry. Fall back to the baseline on failure. Keep the ranking mode consistent for subsequent pages or restart from page one when the mode changes.

## Counted search widening

- [ ] Before pagination count distinct venues with at least one recommended offering inside the area. Deduplicate eligible offering IDs separately. Exclude inactive inventory, failed mandatory requirements and **Needs confirmation**. Neither extra packages nor repeated evidence increase the venue count.
- [ ] Never retrieve outside candidates for required searches. Skip wider suggestions for required and metro-wide searches. For unspecified local intent, suggest widening below five venues. For preferred local intent, include a compact suggestion even at five or more.
- [ ] Reuse the outside group from the same structured evaluation. Return the canonical city target, `additionalVenueCount` and `additionalOfferingCount` in the [widening suggestion](../ARCHITECTURE.md#widening-a-local-search) when the additional venue count is positive. Do not rank, embed or verify outside candidates for this purpose. Suppress stale or unavailable counts without dropping valid results.
- [ ] Phases 06–07 apply the [invitation rules](03-geographical-search.md#widening-a-search) and make accepted widening reversible in page memory. Declining preserves the current list. On acceptance or return, keep the latest other criteria, advance the revision and start on page one.

## Refresh and recovery

- [ ] Phases 09–10 reuse the initial backfill path for changed descriptions, missing rows and failed batches. Skip empty, archived and unchanged descriptions. A price-only update must not trigger embedding.
- [ ] Check the description hash again before committing each generated vector. Discard delayed results for obsolete text. Backfill a replacement model alongside the old one before switching. A dimension change requires a compatible storage migration first.
- [ ] Phase 12 measures coverage, generation time, similarity query time, fallback rate and estimated usage. Keep text, coordinates and vectors out of telemetry.

## Acceptance checks

- [ ] Run [M10, M11 and M13](../MVP.md#release-checks) with real PostgreSQL and fixture vectors. For a unit query along axis one, verify identical, orthogonal and opposite vectors score approximately 1, 0 and −1.
- [ ] Show that a pottery venue outranks an unrelated equal-fit venue for “make a keepsake”. A perfect score cannot override age, budget or the selected area.
- [ ] Test 0, 1, 2, 3, 4 and 5 distinct local venues across all three preferences and metro-wide searches. Five qualifying packages at one venue count once. Check duplicate join rows, mixed eligible and uncertain offers, stale counts, pagination and absence of additional matches.
- [ ] Test a venue 10 metres beyond the ZIP cutoff with two qualifying activities. Expect one additional venue and two additional offerings. It first appears on widening. Price both activities above a binding cap and expect no contribution.
- [ ] Benchmark the single pass against retrieving outside candidates on demand over the same 10,000 offerings. Include sparse and dense local matches and required local searches. Verify identical counts and zero extra provider calls. Keep the simpler single pass if it meets M11. Record any change of strategy and its measured benefit.

## Additional regression checks

- [ ] Replay unchanged and changed discovery batches and race an older response against a newer description. Assert the stale vector cannot be used.
- [ ] Compare structured-only and semantic searches over 10,000 offerings. Record p95 and the query plan before considering approximate indexing. Record fixture ordering separately from later live multilingual relevance evaluation.

No separate vector service, approximate index, per-offering embeddings or persisted parent query vectors are planned for this phase.
