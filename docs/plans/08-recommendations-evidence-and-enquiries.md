# Phase 08 — Recommendations, evidence and enquiries

**Approved 22 December 2026** following architectural review of bddec12. Depends on Phases 06 and 07. Covers FR-REC-01–04, FR-ENQ-01–02 and FR-CHAT-03. No new dependencies, migrations, endpoints or paid evaluations.

## Decision and implementation milestones

1. **Evidence.** Add validated source.kind observations and offering highlight codes. Use current verified identities and resolve source purpose during existing visible-page hydration. Prefer the selected offer, applicable birthday page and homepage in order. Never infer purpose from a URL. Conflicts, expiry or missing evidence suppress claims. Reload readable synthetic fixtures twice in isolation.
2. **Presentation.** Reuse evaluated facts, price components and evidence references in Angular. Replace title-specific marketing with an experience and up to three relevant strengths. Keep mandatory restrictions, compromises, unconfirmed availability and original excerpt dates visible. No popularity claims without survey evidence.
3. **Comparison.** Compare two or three explicitly selected activities in a table. Support long press, desktop checkboxes, details and explicit chat references. Include loaded alternatives and uncertain choices. Preserve selection during paging, clear on replacement. Exact differences only for comparable complete estimates. Never rank again.
4. **Conversation.** Support names, ordinals and focused comparisons via validated read-only intent. No edits, lost clarifications, extra searches or additional inference. Clarify ambiguity. Apply mixed edits before asking for a fresh comparison.
5. **Enquiry.** Draft directly from details or comparison. One editable English subject and body in page memory. Use only confirmed facts and relevant venue questions. Exclude private budget, names, arbitrary text and gender. Restore on close, confirm replacement of edits, detect relevant changes, retain inaccessible drafts, reset on reload. Explicit clipboard actions and manual fallback. Never deliver, persist, log or transmit text.
6. **Verification.** Run build, unit, integration, evaluations, browser checks, benchmark, lint, formatting and diff checks. Record results here. Stop before discovery.

## Acceptance

- M05 covers evidence scope, source fallback, conflict, expiry, safe text, age, supervision and food. Preserve search ordering and counts.
- M12 covers desktop and mobile, keyboard, 320 and 375 px previews, scrolling, single-venue comparisons, hidden options, ambiguities, stale replies and at least ten new recorded scenarios alongside the original 38.
- M15 covers five children with a birthday age only, six children and four adults (€252 vs €160), uncertain attendance, incomplete, range and free prices, edit preservation, clipboard denial, privacy and offline operation.
- Keep p95 below 100 ms for edits, 500 ms for database search over 10,000 offers, two seconds for visible results and 200 ms each for local comparison and drafting. Measure 20 warm samples. No per-card queries or network calls for local actions.

## Implementation record · 22 December 2026

**Implemented** in the working tree based on `bddec12`. The reviewed changes are integrated as follows.

| Review             | Implementation and evidence                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F01, F04, F05, F14 | One Angular OfferView supplies price, schedule, policies, rates and evidence for cards, comparisons and enquiry previews. Comparison and selection share one sheet. Desktop uses columns and mobile stacks activities within each difference. No new state library or recommendation endpoint.                                                                                                                                                     |
| F02, F03           | The synthetic inventory now has 29 pages and 278 evidence records for 45 activities. A separate Paper House birthday page exercises the birthday fallback. Validate the experience code and use source-purpose observations linked to current matching identities. Prefer newer observations within a purpose, then stable source and evidence IDs. Original source excerpts are local text with observation dates. No inferred popularity claims. |
| F06, F07           | Comparisons use existing EUR estimates. Unknown and incomplete prices cannot produce a savings claim. The five-child case uses the 10:30 Family pottery session. The 11:00 keepsake workshop has a six-child minimum. Drafts cannot infer an individual sibling relationship from a group age range.                                                                                                                                               |
| F08, F13           | The editor retains one generated original and compares it with the edited form and current terms. Only explicit copy writes to the clipboard. Manual fallback, replacement confirmation, unavailable offers, reset, reload and a private sentinel absent from browser API requests are covered by Playwright.                                                                                                                                      |
| F09, F10           | A versioned comparison response is read-only. The client resolves names or positions against the visible list at submission, including expanded alternatives. A non-unique match goes to the chooser. Ten added recorded cases and mocked live calls check the intent contract. No activity list or draft is sent for interpretation.                                                                                                              |
| F11, F12           | Extended Zod validation for experience codes, references, evaluation status, pricing components and dates. The search contract remains additive. Presentation-only evidence is excluded from bulk evaluation. The existing page query fetches those facts for displayed activities. The benchmark includes offering highlight and purpose observations.                                                                                            |

### Verification

Ran from the workspace root on Windows, Node 24.19.0, Intel Core i7-8700, 16 GB RAM. Database-backed tests used the isolated test database. Chromium ran at 1280 × 800 and 375 × 720 with additional 320 × 640 checks.

| Command under `npm.cmd`                                      | Result                                                                                                                            |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `run build:server`, `run build`                              | Passed TypeScript and production Angular builds                                                                                   |
| `test`                                                       | 86 passed                                                                                                                         |
| `run test:integration -- --maxWorkers=2 --testTimeout=25000` | 30 passed, including repeated fixture restoration and source fallback                                                             |
| `run test:evaluations`                                       | All 48 offline conversations passed twice                                                                                         |
| `run test:e2e -- --timeout=25000`                            | 30 passed across desktop and mobile, including malicious excerpt rendering, delayed comparison after reset and chat-disabled copy |
| `run lint -- --max-warnings 0`                               | Passed, as did the separate no-emit TypeScript check                                                                              |

The `npm.cmd run benchmark:search` suite passed for 10,000 synthetic packages, two warm-ups and 20 measured searches per scenario. The highest database p95 was 189 ms, below the 500 ms target. Citywide structured and semantic runs took 178 and 175 ms respectively in PostgreSQL, 381 and 352 ms including application processing. The remaining cases compared flexible district retrieval with split queries and required local scope.

Browser timings used one warm-up and 20 measured samples per viewport. The slower p95 across both viewports was 34.7 ms for an edit, 50.8 ms to first results, 34.5 ms to compare and 34.4 ms to draft. The local timing test cycles through three offerings. These are local fixture observations.

### Limitations and rollout

Use `npm.cmd run fixtures:load` on a dedicated fixture database before trying the new source labels. This command replaces the reserved fixture records. The implementation uses one distinctive highlight per activity and up to three preference strengths. The recorded demo only understands mapped phrases. Configured live quality remains unverified. Clipboard success and denial use browser substitutes. No messages were sent or real sites contacted. No Phase 09 work, changes to ranking, additional dependencies, migration or paid provider test.

## Review follow-up

Keep general outside food distinct from meal permission. A comparison should identify missing attendance or suggest asking about the final cost when a budget is known. Keep the live mode disclosure visible on mobile with a saved enquiry. Offer comparison only with two or more displayed activities, including from details and chat.

## Planner and comparison update · 23 December 2026

This update supersedes the earlier featured selection, comparison chooser and independent result page sizes in the web planner.

- **One event per visit.** Apply chat edits to the current draft. Preserve unrelated preferences and search once after a complete, unambiguous change. Keep the existing confirmation flow for estimates. Reset or reload starts over. Give the live interpreter structured preferences including supported interest keys. Keep earlier messages, arbitrary activity descriptions, venue data and enquiry drafts out of that context.
- **Results.** Request the planner layout, with three cards initially and up to ten additional cards per page across the three eligibility groups. Keep distinct venue ranking and eligibility labels. Hydrate only the requested page. Show an evidence-backed benefit or matching wish, and open details from the card while preserving separate controls and keyboard access. All collected badges wrap above the composer and scroll when space is limited. Reading your plan uses a simple circular spinner that respects reduced motion.
- **Comparison.** Start empty. Select using a desktop checkbox, a 500 ms mobile hold or the action in details. Cancel a hold on movement or interruption. Enable Compare at two selections and prevent a fourth. Explicit chat references can select and compare directly. Preserve the selection on Show more and clear it on a replacement search. Use a single local table with one illustrated column per activity, visible self-contained facts and screen-reader labels. Emphasize matches, conditions and open questions. Close with the backdrop, Close or Escape.
- **Verification.** Production build, type check, lint, 88 unit tests, 30 integration tests, the offline evaluation suite and 42 desktop/mobile browser tests passed. The paging fixture returned 3, 10 and 8 unique activities. The maximum measured database p95 was 340 ms in the existing 10,000-offer benchmark. Browser checks included a simulated touch hold and cancellation in Chromium, 320 and 375 px layouts, a preference replacement and preservation of the rest of the submitted plan. Live interpretation used a fake transport. Physical device and paid provider checks remain unverified.

### Inline comparison and enquiry follow-up

Show price components and the available synthetic source excerpts inline, with one final row of aligned Draft enquiry actions. Show catering policy once and include specific venue-provided items when known. Name unconfirmed children's interests separately from adult arrangements. Ask about food, cake and adult activities in drafts even without explicit wishes. Respect known restrictions, explicit adult plans and zero attending adults.

### Chat refinements and confirmations

Treat tentative widening as a location proposal. Review a tentative location and date together, preserving the original search on dismissal and running one search on confirmation. In recorded chat, distinguish participant counts after a location from calendar phrases. Verify that “Bonn, 5 children” retains the existing event date.

Treat a named widening request as one location edit, even when the interpreter also returns a widen action. Use the existing widening target when available for an explicit citywide request. Keep the remaining criteria and run one search. Present validated tentative edits in the review table. The user can confirm, edit or dismiss the proposed change. Offer each candidate for ambiguous place names. Keep clarification for incomplete values without a usable candidate, such as a spending cap with no budget basis. Verify Beuel to Bonn, mixed edits, dismissal, confirmation and ambiguous locations on both viewports.

### Earlier searches, reading status and date refinements

- Keep the applied criteria and area label with each result summary in page memory. **Restore this search** clears pending edits and runs one fresh first-page search. Keep the conversation and restore the earlier location context.
- Overlay the chat reading status on the badge region. Keep controls underneath inactive while reading, with a static alternative for reduced motion.
- Handle single date edits against the current plan in both demo and configured chat. Apply clear dates immediately, offer a proposed date for confirmation when inferred, and offer the date picker when no single valid date can be proposed. Preserve all unrelated criteria.
- Verify restoration during a pending clarification, visible badges underneath the reading status, reduced motion, explicit date edits, inferred dates, dismissal, invalid dates and request counts on desktop and mobile.

### Local dates, search history and comparison

- Apply clear nearby dates immediately, even when the year is omitted. Use the current Bonn date in live mode and the fixed calendar for demos. Resolve next week from Monday and relative shifts from the selected day or today. Confirm tentative, conflicting or distant yearless dates. The 183-day confirmation threshold does not limit searches.
- Identify each earlier search by its changes from the preceding successful search, including changed priorities and removed preferences. Preserve the full expandable summary and restoration control.
- Limit scrolling to the comparison table. Show the original venue description where available and the latest observation time for the displayed evidence in Bonn time. Remove source previews from comparison and retain them in details. Reserve the top row for future personalised explanations without calling a model.

### Interest badges and loading indicator

Offline chat keeps quoted titles and common compound names together. A list can include explicit child and adult counts, bringing cake or a euro budget. Use the usual budget basis question when needed. If a mixed turn is unclear, ask for separate messages and preserve the current search.

Accept free-form interests as independent wishes. Presets are editor shortcuts and safe context for follow-up calls. Keep custom values local on later turns. Use the existing semantic query for soft ranking without claiming a verified match. Preserve custom wishes on priority edits and allow individual removal. Show each accepted search criterion as an editable badge, including animals, with all changes from the latest turn first. Keep group composition as conversational context. Recognise standalone lists of supported interests without a model call. Retain the reading status over the badges with a small spinner and a reduced-motion fallback.
