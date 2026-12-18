# Bonn MVP · Internal proof of concept

**Decision to make** — Can a parent move from an incomplete event description to a short list of suitable, priced, evidence-backed offers, while a repeatable job keeps those offers current?

The MVP exercises application code end to end using deterministic external responses. It is an internal demonstration. No venue, family, source statement or price in the sample data should be presented as real.

See [product requirements](PRODUCT.md), [technical architecture](ARCHITECTURE.md) and [implementation phases](plans/README.md).

## Scope

| Area | Demonstration |
|---|---|
| Audience and market | Internal reviewers, English UI, Bonn, EUR, Europe/Berlin |
| Inventory | At least 20 synthetic venues and 30 distinct offerings across at least five activity categories |
| Occasions | Birthdays and hosted group activities |
| Planning | Chat and direct form, explicit search, editable corrections and contextual clarification |
| Search | ZIP default, nested named areas, whole metropolitan catalog, optional location preference, reversible widening by suitable venue count, pricing and evidence-backed ranking |
| Catalog | Full scheduled discovery, source verification, updates, deduplication, archival and recovery |
| Integrations | Same planning and maintenance paths, deterministic AI, search, website and geocoding responses |
| Operations | Local build, PostgreSQL/PostGIS, logs, metrics, traces and privacy checks |

A successful replay proves the workflow and contracts. It cannot establish how well a real model understands unscripted messages, whether a website permits retrieval, the accuracy of real Bonn coverage, actual provider costs or parent satisfaction.

## Demo runbook

Use the [local setup](../README.md#local-setup) to load the Phase 02 catalog. The end-to-end journey below requires later phases. Start with a dedicated fixture database and provider mode set to `fixture`. Freeze the demo clock at 1 April 2027, 10:00 Europe/Berlin. Use a separate real monotonic clock for measuring elapsed time. The fixture loader must produce the same initial state on repeat runs without touching non-fixture data.

1. **Start from chat.** Enter “A birthday in Bonn for ten children aged seven to nine. My daughter loves painting.” The assistant fills the form and asks for the date. Supply 18 April 2027. No adult count or budget question blocks the search.
2. **Check the first selection.** Press **Find activities**. The synthetic **Demo Clay Studio** offers a two-hour workshop for ages 6–12. Show €220 for ten children plus €8 per adult. Include the take-home project and cake policy with links to local evidence. Mark the slot unconfirmed.
3. **Correct the plan.** Enter four adults. The draft changes immediately. After applying it, the price is €252. Enter a total cap of €250 and apply again. The studio disappears. A suitable lower-priced alternative remains.
4. **Try the form alone.** Simulate an unavailable model response. Verify “Bonn center” selects Bonn-Zentrum. Try ZIP 53117. Switch to a local search with fewer than five suitable venues and a qualifying option just outside. Check distinct venue and activity counts, decline once, then widen. Edit the budget and return to the original area. Confirm that the budget edit survives.
5. **Show discovery.** Preview the next fixture batch with `npm run catalog -- discover --dry-run`. Then run `npm run catalog -- discover --due`. Verify one new offering, a changed price, a review candidate and a closure. Replay an eligible batch and confirm stable counts and IDs.
6. **Show recovery.** Run the timeout and empty-search scenarios. Existing offers stay available and unresolved facts are labeled. Inspect a correlated trace and sanitized run summary. Confirm zero external provider traffic.

Fixture-only controls may advance the synthetic clock and select a recorded response. Unknown fixture inputs return an explicit unsupported-scenario message and preserve manual editing.

## Delivery milestones

| Milestone | Phases | Demonstrable exit |
|---|---|---|
| 1 · Searchable catalog | 01–05 | A clean installation loads synthetic data and a direct search returns priced, geographically eligible offerings. |
| 2 · Usable finder | 06 | The parent completes the planning task without AI on desktop and mobile. |
| 3 · Conversational planning | 07–08 | The scripted conversation and corrections work with traceable explanations. |
| 4 · Catalog automation | 09–11 | Discovery and targeted verification change the searchable catalog safely and reproducibly. |
| 5 · Integrated demonstration | 12–13, with instrumentation from 01 | A second developer can run the demo and obtain the release evidence below. |

## Release checks

| ID | Scenario and measurable result |
|---|---|
| M01 | Replay at least 30 conversational scenarios. Required values are requested, no missing critical fact is invented, and explicit edits survive delayed responses. |
| M02 | A complete form search works without a model, adult count or budget. Every visible offer states a price basis or explicit uncertainty. |
| M03 | Exercise all five [price examples](PRODUCT.md#price-and-decision-support), age boundaries, mixed ages, capacity, closures and supervision. Zero known hard violations appear in recommendations. |
| M04 | Verify ZIP coverage, an unknown ZIP, 10 km boundaries, district aliases, nested membership and metro scope. Compare “only Beuel”, “preferably Beuel” and “in Beuel”. Check 0–2, 3–4 and 5+ suitable venue invitations, including one venue with five packages and one 10 metres outside. Exclude uncertain and disqualified offers. Verify consent, reversible widening, and no prompt on required or metro searches. |
| M05 | Every factual highlight links to supporting evidence. Unsupported popularity claims are absent. An unknown cake policy for a cake-required search appears only under **Needs confirmation**. |
| M06 | Repeat discovery batches without duplicate offerings. Changed facts update in place. Unchanged pages cause zero AI extraction calls. |
| M07 | Test confirmed closure, three qualifying misses over 14 days, temporary provider outage and verified reactivation. No accidental mass archival. |
| M08 | Return initial results before optional verification. Bound interactive checks to three pages and 15 seconds per search. Late responses cannot overwrite a newer draft. |
| M09 | Show a stale job warning, one correlated request trace, estimated usage and a redaction test. No raw personal input is exported and failed monitoring does not interrupt search. |
| M10 | Prove zero external calls and zero spend in fixture mode. Form search needs no generation call. Use at most one fixture query embedding per preference search and none for empty preferences. An ordinary chat turn invokes interpretation at most once. |
| M11 | On a documented reference machine, target local edits under 100 ms, database search p95 below 500 ms over 10,000 generated offerings and initial visible results p95 under two seconds. Report sample size, warm-up, input set, hardware and timings. |
| M12 | Repeat the primary journey with Playwright on desktop and a 375 px viewport. Check keyboard operation, visible focus, labels, accessible status feedback and English price/date rendering. |
| M13 | With deterministic vectors, “make a keepsake” promotes a pottery venue over an unrelated equally eligible venue. A closer vector outside the selected area or above budget stays excluded from the current results. Verify unchanged descriptions skip embedding, changed descriptions invalidate old vectors, archived venues disappear and provider failure restores structured ranking. Run M11 with semantic search enabled. Fixture similarity tests verify ordering only. Validate real multilingual relevance later. |

The completion record must identify the tested revision, environment, commands, pass/fail results, benchmark report and any unresolved limitations. A skipped mandatory check stays open.

## Deferred until after the demonstration

Real network trials and evaluation of live extraction accuracy, a public launch, scheduled ticketed events, additional languages and cities, saved plans or pins, accounts, maps, booking and payments. See [product boundaries](PRODUCT.md#scope-boundaries) for the full list.
