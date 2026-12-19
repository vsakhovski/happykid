# Phase 05 · Venue search and ranking

**Status** Planned · **Requires** 03 and 04, including the Phase 02 vector schema

Deliver [FR-SEARCH-01 through FR-SEARCH-05](../PRODUCT.md#location-and-matching) using [the semantic search design](../ARCHITECTURE.md#semantic-search-over-venue-descriptions). A parent who describes a desired experience should find relevant offers even if the venue uses different words.

## Search implementation

Reuse the [verified Phase 02 catalog and vector storage](02-database-and-catalog.md), [Phase 03 area predicates](03-geographical-search.md#area-predicates) and [Phase 04 evaluation](04-eligibility-and-pricing.md#evaluation-contract). Keep this phase independent of UI and chat. No new migration or provider.

### Milestone 5.1 — Retrieve and evaluate

- [ ] Accept the shared exploration criteria, revision and optional cursor through `POST /api/search`. Support the optional editable activity description. Require only an occasion, date and resolved place. Return field-specific issues for invalid submissions.
- [ ] Fetch candidate facts and evidence in batches. Evaluate each offering once before pagination. Keep excluded reasons for aggregate explanations. Separate local eligible results, local results needing confirmation and the outside group for widening. Do not rank by distance.
- [ ] Return the effective area, assessments, typed explanation parameters, price components, venue conditions, unresolved questions and source references for the visible offers. Match [the public interfaces](../ARCHITECTURE.md#public-interfaces). Keep scores internal. Never let a preferred mismatch remove an option.

**Acceptance** — Changing outside meals from Preferred to Required moves prohibited offers out of the results and unresolved permission into Needs confirmation. Neither a low score nor a missing price alone causes exclusion.

### Milestone 5.2 — Rank and explain

- [ ] Keep one version-controlled TypeScript configuration for dimension weights, match values and importance. Store a version for test reports and cursor consistency. Use ordinary functions and no additional service.
- [ ] Compute structured suitability and reasons for both local groups. Verify ordering without a model first.
- [ ] Combine explicit and semantic activity fit once, then apply deterministic ties, venue diversity and pagination.

### Weighted suitability

Use the [architecture defaults](../ARCHITECTURE.md#ranking-and-explanations) as initial tuning values. Exclude required conditions, unanswered or explicitly flexible inputs and location from the weighted calculation. Include a stated wish even when the corresponding venue fact is unknown.

| Dimension | Weight | Assessment |
|---|---:|---|
| Activity and interests | 30 | Structured interest fit and optional semantic signal, combined once |
| Advisory age fit | 15 | With supplied ages, assess published guidance separately from admission limits. Full overlap is strong, some overlap partial, none a mismatch. Missing guidance is unknown. |
| Food | 20 | Compare each requested policy separately. Permission for cake never establishes permission for meals. |
| Budget target | 15 | Confirmed within target is strong. A known excess is a mismatch with the difference displayed. A bounded range straddling the target is partial. Unresolved cost is unknown. |
| Adult experience | 10 | Compare the requested arrangement against verified permissions, supervision and facilities. |
| Timing and duration | 10 | Compare preferred windows against feasible sessions. Keep incompatible preferred starts visible with alternatives. |

1. Split a dimension's weight equally among its distinct active wishes. Multiply each share by 1 for Preferred or 2 for Important. Do not increase the category's base weight simply because the family mentions both food and cake.
2. Use match values of 1 for strong, 0.60 for partial, 0.35 for unknown and 0 for mismatch. Divide the sum of weighted matches by the sum of effective weights. Keep an unscored baseline when there are no active comparisons. Apply no score cutoff.
3. Rank each local group independently by descending suitability. Break ties and order the unscored baseline by venue ID then offering ID. Surface each venue's strongest package before repeats. Apply diversity before pagination, preserve alternate packages and initially show up to five recommendations and three options needing confirmation.
4. Keep `RankedOffering` internal with evaluation, nullable suitability score and ranking reasons. Return facts for strengths and compromises. Use plain-language labels such as **Good fit** or **Worth considering** with specific reasons. Avoid implying personal fit when ages or attendance are unchecked. Never show a percentage or claim that similarity proves a venue policy.

**Acceptance** — For a meals-and-cake search, two confirmed permissions score 1. Cake allowed and meals prohibited score 0.5. If meals are Important, the latter scores 1/3. With only a preferred food wish and a preferred budget target, an offer meeting food alone beats one meeting budget alone (20 vs 15). Making budget Important reverses the order (20 vs 30). Required meals exclude a confirmed prohibition regardless of score.

### Milestone 5.3 — Semantic matching and fallback

- [ ] Phase 06 exposes the optional activity description. Phase 07 preserves free-text wishes even without canonical tags. Clearing a preference removes its contribution from the query. Send only the activity phrase and stated interests to the existing validated fixture embedding provider. Skip empty input.
- [ ] Use at most one query embedding for the submitted search. Fetch exact cosine similarity for distinct local candidate venues in one parameterized query. Match model version and description hash. Skip excluded and outside offers. Never truncate by vector distance before evaluation.
- [ ] Form one structured activity value by applying the same split and importance rules to the stated interests. Treat the free-text description as part of this same dimension. For a usable vector, take the stronger of structured fit and cosine similarity clamped to [0, 1]. Use that value once with the dimension's effective weight. Omit a missing semantic signal. If the only activity input is free text and no signal exists, keep unknown fit. Explicit requirements need catalog evidence regardless of similarity.
- [ ] Bound query embedding time to 750 ms with no inline retry. Fall back to structured ranking on failure. Reuse the query vector for same-request refresh. Keep ranking mode, criteria revision and weight version consistent across pages or restart at page one.

**Acceptance** — “Make a keepsake” can promote pottery over an otherwise equally suitable venue. An exact interest plus a similar description cannot earn a second activity weight. Missing vectors preserve eligibility and failure restores the deterministic baseline.

## Counted search widening

### Milestone 5.4 — Count alternatives and verify the search

- [ ] Before pagination count distinct venues with at least one eligible offering inside the area. Count before scoring so a trade-off stays discoverable. Describe counts as compatible options, never as guaranteed matches to every wish. Deduplicate eligible offering IDs separately. Exclude inactive inventory, failed mandatory requirements and **Needs confirmation**. Neither extra packages nor repeated evidence increase the venue count.
- [ ] Never retrieve outside candidates for required searches. Skip wider suggestions for required and metro-wide searches. For unspecified local intent, suggest widening below five venues. For preferred local intent, include a compact suggestion even at five or more.
- [ ] Reuse the outside group from the same structured evaluation. Return the canonical city target, `additionalVenueCount` and `additionalOfferingCount` in the [widening suggestion](../ARCHITECTURE.md#widening-a-local-search) when the additional venue count is positive. Do not rank, embed or verify outside candidates for this purpose. Suppress stale or unavailable counts without dropping valid results.
- [ ] Phases 06–07 apply the [invitation rules](03-geographical-search.md#widening-a-search) and make accepted widening reversible in page memory. Declining preserves the current list. On acceptance or return, keep the latest other criteria, advance the revision and start on page one.

## Refresh and recovery

- [ ] Phases 09–10 reuse the initial backfill path for changed descriptions, missing rows and failed batches. Skip empty, archived and unchanged descriptions. A price-only update must not trigger embedding.
- [ ] Check the description hash again before committing each generated vector. Discard delayed results for obsolete text. Backfill a replacement model alongside the old one before switching. A dimension change requires a compatible storage migration first.
- [ ] Phase 12 measures coverage, generation time, similarity query time, fallback rate, aggregate outcome counts, uncertainty and estimated usage. Keep family details, enquiry content, text, coordinates and vectors out of telemetry.

## Acceptance checks

- [ ] Run the Phase 04 family example and the weight calculations above. Verify normalization, duplicate wishes, missing answers, unknown facts, importance changes, no active wishes, deterministic ties and unchanged results for equivalent form and chat input.
- [ ] Verify the [M14 preference checks](../MVP.md#release-checks) with actual fixtures and synthetic isolated comparisons. Verify no exposed suitability percentages or unsupported explanations.
- [ ] Run [M10, M11 and M13](../MVP.md#release-checks) with real PostgreSQL and fixture vectors. For a unit query along axis one, verify identical, orthogonal and opposite vectors score approximately 1, 0 and −1.
- [ ] Show that a pottery venue outranks an unrelated equal-fit venue for “make a keepsake”. A perfect score cannot override a mandatory admission limit, binding cap or selected area. A missed budget target alone never excludes.
- [ ] Test 0, 1, 2, 3, 4 and 5 distinct local venues across all three preferences and metro-wide searches. Five qualifying packages at one venue count once. Check duplicate join rows, mixed eligible and uncertain offers, stale counts, pagination and absence of additional matches.
- [ ] Test a venue 10 metres beyond the ZIP cutoff with two qualifying activities. Expect one additional venue and two additional offerings. It first appears on widening. Price both activities above a binding cap and expect no contribution.
- [ ] Benchmark the single pass against retrieving outside candidates on demand over the same 10,000 offerings. Include sparse and dense local matches and required local searches. Verify identical counts and zero extra provider calls. Keep the simpler single pass if it meets M11. Record any change of strategy and its measured benefit.

## Additional regression checks

- [ ] Replay unchanged and changed discovery batches and race an older response against a newer description. Assert the stale vector cannot be used.
- [ ] Compare structured-only and semantic searches over 10,000 offerings. Record p95 and the query plan before considering approximate indexing. Record fixture ordering separately from later live multilingual relevance evaluation.

At each milestone run the applicable unit and integration suites. Record test counts, fixture expectations, query plans, benchmark environment and deviations here before marking the phase verified. Run the full workspace checks before completion.

No separate vector service, approximate index, per-offering embeddings or persisted parent query vectors are planned for this phase.
