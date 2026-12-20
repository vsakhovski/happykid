# Bonn MVP · Internal proof of concept

**Decision to make** — Can a parent explore birthday options with only an occasion, date and area, compare trade-offs, refine the results and copy a useful venue enquiry while a repeatable job keeps offers current?

The MVP exercises application code end to end using deterministic external responses. It is an internal demonstration. No venue, family, source statement or price in the sample data should be presented as real.

See [product requirements](PRODUCT.md), [technical architecture](ARCHITECTURE.md) and [implementation phases](plans/README.md).

## Scope

| Area | Demonstration |
|---|---|
| Audience and market | Internal reviewers, English UI, Bonn, EUR, Europe/Berlin |
| Inventory | At least 20 synthetic venues and 30 distinct offerings across at least five activity categories |
| Occasions | Birthdays and hosted group activities |
| Planning | Chat and manual form, three essentials, visible interpretation, editable wishes and explicit requirements |
| Search | ZIP default, nested districts, metropolitan scope, reversible widening, weighted suitability, visible compromises and estimated prices |
| Selection | Sourced venue cards, local original-offer previews and editable English enquiries for the parent to copy |
| Catalog | Full scheduled discovery, source verification, updates, deduplication, archival and recovery |
| Integrations | Same planning and maintenance paths, deterministic AI, search, website and geocoding responses |
| Operations | Local build, PostgreSQL/PostGIS, logs, metrics, traces and privacy checks |

A successful replay proves the workflow and contracts. It cannot establish how well a real model understands unscripted messages, whether a website permits retrieval, the accuracy of real Bonn coverage, actual provider costs or parent satisfaction.

## Demo runbook

Use the [local setup](../README.md#local-setup) to load the Phase 02 catalog. The end-to-end journey below requires later phases. Start with a dedicated fixture database and provider mode set to `fixture`. Freeze the demo clock at 1 April 2027, 10:00 Europe/Berlin. Use a separate real monotonic clock for measuring elapsed time. The fixture loader must produce the same initial state on repeat runs without touching non-fixture data.

1. **Describe the celebration.** “We’re planning a birthday for our daughter. She wants to invite five friends. They’re all aged 7–10. We’d like to bring our own food and cake.” Show six children including the birthday child, ages 7–10 and two preferred wishes as editable badges. Ask only for the area and date. Answer “Bonn, 18 April 2027”. Verify that the requested search runs once and the results appear in the conversation without an extra click.
2. **Compare options.** Show why the activities are interesting. Demo Clay Studio offers a two-hour pottery workshop, a take-home project and both food permissions. Show its Sunday 11:00 start as unconfirmed, one adult required to stay, €220 for up to ten children and €8 per adult. The minimum is €228. Choose **Show more** as needed to find Demo Paper House. It permits cake but prohibits meals. Its €160 package includes four adults. Keep the alternative discoverable and make the compromise prominent.
3. **Refine the wishes.** Make outside meals Required. Paper House disappears from suitable results. Restore Preferred. Add painting as an interest and make it Important. Explain the resulting matches and any change of order from the underlying facts. No percentages or manual weight settings.
4. **Compare a target and cap.** Enter four adults and apply. Clay Studio costs an estimated €252. Choose **Group budget** to discuss the total for everyone. “Around €250” keeps it visible with €2 above target. “Maximum €250” excludes it and leaves a lower-priced option. Clear the cap and restore the offer.
5. **Select and enquire.** Open Clay Studio's local offer preview. Select the workshop, accept the invitation to draft an enquiry, edit it and copy it. Check the date, group, requested food arrangements, availability and final cost questions. No message is sent. Declining the draft leaves source access intact.
6. **Try the form alone.** With the model unavailable, enter only birthday, Bonn and the date. Verify automatic search on the last answer and after each saved edit. Cancelling leaves results unchanged. Verify “Bonn center” resolves to Bonn-Zentrum and ZIP 53117 works. Use a sparse local search, decline then accept widening, edit the budget and return. Confirm the new budget survives.
7. **Show discovery.** Preview the next fixture batch with `npm run catalog -- discover --dry-run`. Then run `npm run catalog -- discover --due`. Verify one new offering, a changed price, a review candidate and a closure. Replay an eligible batch and confirm stable counts and IDs.
8. **Show recovery.** Run the timeout and empty-search scenarios. Existing offers stay available and unresolved facts are labeled. Inspect a correlated trace and sanitized run summary. Confirm zero external provider traffic.

### Fixture expectations

The Phase 03 baseline has 21 active birthday packages. For the six-child example, 18 pass the preliminary age, child-count and Sunday schedule checks. Three explicitly allow both meals and cake. These are fixture observations before full policy evaluation. Derive counts from the current catalog at runtime. Keep the ten-child, ages 7–9 painting scenario as a separate pricing regression.

### Example card and enquiry

**Demo Clay Studio · Paint a pottery keepsake**

Bonn-Zentrum · Sunday 18 April 2027 · 11:00 · 2 hours

> Each child paints a ceramic piece to take home. The workshop accepts groups of 6–10 children aged 6–12, so your group of six fits. You can bring both food and birthday cake.
>
> **One adult must stay.** The package costs €220 for up to ten children, plus €8 per adult. The minimum is €228. Confirm the slot and final price with the studio.

Show **View details**, **Original offer** (local preview) and **Ask about this venue**. After the four-adult edit in step 4, show €252 and offer to prepare an enquiry. The following illustrates the intended draft.

> **Subject — Birthday pottery workshop on 18 April 2027**
>
> Hello,
>
> We're planning a birthday for six children aged 7–10, accompanied by four adults. Is your pottery workshop available at 11:00 on Sunday 18 April? Could you confirm that we can bring our own food and cake, and whether there is a space to eat together?
>
> We understand one adult needs to stay. Could you confirm the total for our group, including any additional fees?
>
> Thank you!

Fixture-only controls may advance the synthetic clock and select a recorded response. Unknown fixture inputs return an explicit unsupported-scenario message and preserve manual editing.

## Delivery milestones

| Milestone | Phases | Demonstrable exit |
|---|---|---|
| 1 · Searchable catalog | 01–05 | A clean installation loads synthetic data and a direct search returns priced, geographically eligible offerings. |
| 2 · Usable finder | 06 | The parent completes [manual search and the recorded birthday example](plans/06-mobile-first-conversational-planner.md) on desktop and mobile without a live model. |
| 3 · Conversational planning | 07–08 | The scripted conversation, corrections, evidence previews and copy-only enquiry work end to end. |
| 4 · Catalog automation | 09–11 | Discovery and targeted verification change the searchable catalog safely and reproducibly. |
| 5 · Integrated demonstration | 12–13, with instrumentation from 01 | A second developer can run the demo and obtain the release evidence below. |

## Release checks

| ID | Scenario and measurable result |
|---|---|
| M01 | Replay at least 30 conversations. Ask for the missing essentials together, derive six from daughter plus five friends, preserve explicit totals, leave ambiguous counts open and honor manual corrections despite delayed replies. |
| M02 | Explore with just occasion, date and area without a model. Missing counts, ages and budget never block results. Every card shows a price basis or uncertainty, with no fabricated attendance, group fit or availability. |
| M03 | Exercise all [price examples](PRODUCT.md#price-and-decision-support), triggered and optional fees, advisory and mandatory ages, mixed ages, capacity, closures and supervision. Zero proven hard violations appear in recommendations. |
| M04 | Verify ZIP coverage, an unknown ZIP, 10 km boundaries, district aliases, nested membership and metro scope. Compare “only Beuel”, “preferably Beuel” and “in Beuel”. Check 0–2, 3–4 and 5+ suitable venue invitations, including one venue with five packages and one 10 metres outside. Exclude uncertain and disqualified offers. Verify consent, reversible widening, and no prompt on required or metro searches. |
| M05 | Every highlight links to supporting evidence. Show the experience, price terms and estimate, supervision, trade-offs and slot disclosure. Suppress unsupported popularity claims. A required cake policy with unresolved evidence appears only under **Needs confirmation**. |
| M06 | Repeat discovery batches without duplicate offerings. Changed facts update in place. Unchanged pages cause zero AI extraction calls. |
| M07 | Test confirmed closure, three qualifying misses over 14 days, temporary provider outage and verified reactivation. No accidental mass archival. |
| M08 | Return initial results before optional verification. Bound interactive checks to three pages and 15 seconds per search. Late responses cannot overwrite a newer draft. |
| M09 | Show a stale job warning, one correlated request trace, estimated usage and a redaction test. No raw personal input is exported and failed monitoring does not interrupt search. |
| M10 | Prove zero external calls and zero spend in fixture mode. Form search works without generation. Allow one recorded curator invocation for competitive initial searches and none for pagination. Use at most one fixture query embedding per preference search and none for empty preferences. An ordinary chat turn invokes interpretation at most once. |
| M11 | On a documented reference machine, target local edits under 100 ms, database search p95 below 500 ms over 10,000 generated offerings and initial visible results p95 under two seconds. Report sample size, warm-up, input set, hardware and timings. |
| M12 | Repeat the primary journey through editing and copying an enquiry with Playwright on desktop and a 375 px viewport. Check keyboard operation, visible focus, labels, accessible status feedback and English price/date rendering. |
| M13 | With deterministic vectors, “make a keepsake” promotes a pottery venue over an unrelated equally eligible venue. A closer vector outside the selected area or above a required budget cap stays excluded from the current results. Verify unchanged descriptions skip embedding, changed descriptions invalidate old vectors, archived venues disappear and provider failure restores structured ranking. Run M11 with semantic search enabled. Fixture similarity tests verify ordering only. Validate real multilingual relevance later. |
| M14 | Verify preferred matches outrank otherwise comparable compromises. Check that one Important food wish ties a Preferred budget target in weight and reverses a narrower trade-off in [Phase 05](plans/05-venue-search-and-ranking.md#weighted-suitability). A hard food rule removes prohibited options. Clearing it restores them. Test three distinct featured choices, rejection of unsupported curator claims, blank preferences, stable ties, diversity, missing vectors and fallback. |
| M15 | On explicit request generate an English enquiry from the selected offering. Verify the source fallback order, working local preview, edit, copy and manual copy fallback. Omit unknown details, children's names and private budget. Verify no draft persistence, telemetry leakage, external contact or generation call. Reset clears the text. |

The completion record must identify the tested revision, environment, commands, pass/fail results, benchmark report and any unresolved limitations. A skipped mandatory check stays open.

## Deferred until after the demonstration

Real network trials and evaluation of live extraction accuracy, a public launch, scheduled ticketed events, additional languages and cities, saved plans or pins, accounts, maps, booking and payments. See [product boundaries](PRODUCT.md#scope-boundaries) for the full list.
