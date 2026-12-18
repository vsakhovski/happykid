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
- [ ] Reuse Phase 03 location filtering and Phase 04 eligibility. Compute normal order separately for recommended and uncertain offers, keeping known violations outside both sets.
- [ ] Fetch exact cosine similarity for distinct eligible venue IDs in one parameterized query. Match both the active model version and current description hash. Keep the candidate list intact if a venue has no score.
- [ ] Within equal occasion and explicit interest fit, sort scored offers by descending similarity in their existing slots. Preserve baseline order for ties. Apply venue diversity and pagination afterwards. Reuse the query vector for same-request verification updates.
- [ ] Bound query embedding time to 750 ms with no inline retry. Fall back to the baseline on failure. Keep the ranking mode consistent for subsequent pages or restart from page one when the mode changes.

## Refresh and recovery

- [ ] Phases 09–10 reuse the initial backfill path for changed descriptions, missing rows and failed batches. Skip empty, archived and unchanged descriptions. A price-only update must not trigger embedding.
- [ ] Check the description hash again before committing each generated vector. Discard delayed results for obsolete text. Backfill a replacement model alongside the old one before switching. A dimension change requires a compatible storage migration first.
- [ ] Phase 12 measures coverage, generation time, similarity query time, fallback rate and estimated usage. Keep text, coordinates and vectors out of telemetry.

## Acceptance checks

- [ ] Run [M10, M11 and M13](../MVP.md#release-checks) with real PostgreSQL and fixture vectors. For a unit query along axis one, verify identical, orthogonal and opposite vectors score approximately 1, 0 and −1.
- [ ] Show that a pottery venue outranks an unrelated equal-fit venue for “make a keepsake”. An age-ineligible, over-budget or out-of-radius venue with a perfect score never enters the recommendations.
- [ ] Verify missing descriptions, different model versions, stale hashes, zero vectors, timeouts and quota failures preserve usable results. Confirm no query is embedded while typing.
- [ ] Replay unchanged and changed discovery batches and race an older response against a newer description. Assert the stale vector cannot be used.
- [ ] Compare structured-only and semantic searches over 10,000 offerings. Record p95 and the query plan before considering approximate indexing. Record fixture ordering separately from later live multilingual relevance evaluation.

No separate vector service, approximate index, per-offering embeddings or persisted parent query vectors are planned for this phase.
