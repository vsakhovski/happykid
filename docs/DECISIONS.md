# HappyKid decision records

These decisions explain the [architecture](ARCHITECTURE.md) and [product scope](PRODUCT.md). **Selected** records an agreed direction. **Proposed** identifies a specific implementation choice pending approval of major dependencies. **Deferred** records a deliberate scope boundary. None of these statuses means a feature is implemented.

When a decision changes, add a dated record, link the superseded decision and update the affected product, architecture and phase documents. Preserve the reason for the earlier choice.

## ADR-001 · Angular and TypeScript

**Approved in Phase 01** — Use Angular 22 with reactive forms and signals, Node.js 24 and shared TypeScript contracts. A single language lets both sides validate the same event draft. A separate backend language would require additional contract synchronization.

Keep the shared package browser-safe. Check [Angular compatibility](https://angular.dev/reference/versions) when creating the lockfile. Revisit the backend choice if later integrations need a different runtime.

## ADR-002 · API and scheduled command in one codebase

**Fastify approved in Phase 01, catalog CLI planned** — Use Fastify for HTTP and a finite CLI invocation from a platform scheduler. Both import the catalog and evidence functions. This keeps database ownership clear and leaves only the API and database running continuously.

An embedded timer would be tied to API uptime. A queue and persistent worker introduce operational overhead. Reconsider them if runs cannot finish reliably within the configured intervals.

## ADR-003 · Native dynamic controls

**Selected** — Use Angular controls for questions and the permanent editable form. The set of question types is known. A second UI state protocol would duplicate draft and recovery logic.

CopilotKit, AG-UI and A2UI remain possible if several agent clients need a common interface or the UI becomes genuinely open-ended. The application owns chat rendering and progressive updates in the meantime.

## ADR-004 · Explicit workflows

**Selected** — Validation, clarification, search and synchronization are bounded operations with clear branches. Use ordinary TypeScript functions and explicit outcomes. Avoid adding LangGraph or Mastra solely to connect those functions.

Revisit durable orchestration for user-specific processes that must suspend and resume across sessions. The standard [AG-UI TypeScript LangGraph adapter](https://github.com/ag-ui-protocol/ag-ui/blob/main/integrations/langgraph/typescript/README.md) would also introduce deployment or integration work.

## ADR-005 · PostgreSQL and PostGIS

**PostgreSQL and PostGIS approved in Phase 01** — The same database can enforce stable catalog identities, store evidence and filter by indexed geography. A second search engine would require synchronized indexes. PostGIS availability must be checked before declaring readiness.

Measure real query plans and relevance before considering a dedicated search service.

## ADR-006 · Relational keys and validated JSONB

**Approved in Phase 02 on 2026-12-18** — Normalize entity identity, links, search bounds, location and lifecycle. Keep evolving fee schedules, policies and evidence details in validated JSONB. This limits early migrations without hiding frequent search predicates in unstructured documents.

The [six catalog tables](plans/02-database-and-catalog.md#table-relationships) use stable text IDs. Reserve `fixture:bonn:` for baseline replay. Keep a single administrative parent per venue and separate postal reference points. Evidence references a source and exactly one subject. Introduce discovery and review tables with the workflows in Phases 09–10.

Move a property into a typed column or related table when constraints, reporting or query performance require it.

## ADR-007 · Postal codes and cities

**Superseded by [ADR-019](#adr-019--search-areas-and-widening)** — The original approach used a configurable postal default, administrative boundaries for cities and a separate Bonn-wide fallback. It allowed parents to override the distance, which made it possible to narrow an area around a named reference point.

Postal centers are approximate. Never imply journey time or a precise home location. Maps, device geolocation and home address lookups are outside this release.

## ADR-008 · Optional adult count and budget

**Selected** — A parent may need to see prices before choosing a budget. A blank adult count is unknown. Show known costs and unresolved extras separately. Apply a budget only when supplied.

This can leave an offer uncertain under a binding cap. The parent can refine the estimate without being forced through more questions before the initial search.

## ADR-009 · Deterministic matching and ranking

**Selected** — Calculate hard constraints, eligibility, price and order in application code. Stable ordering and reason codes make behavior reproducible. Unsupported percentages in a weighted ranking could conceal arbitrary trade-offs.

Use the model to interpret messages and facts. [ADR-023](#adr-023--weighted-suitability-ranking) revises the ordering policy while retaining deterministic calculation, grounded facts and the restriction on misleading percentages.

## ADR-010 · Evidence-backed highlights

**Selected** — Capture reusable, source-backed facts during catalog updates. Compose ordinary card explanations from facts relevant to the family. Reserve generated comparisons for a parent's specific question.

The content can be less varied than unrestricted generation. The gain is traceability, fewer calls and a clear boundary for popularity and safety-sensitive claims.

## ADR-011 · Periodic discovery and targeted refresh

**Selected** — Discover new providers on a schedule. Refresh known sources directly and recheck a bounded shortlist when decision-critical facts are stale. Searching the entire web for every conversation creates avoidable latency and repeated charges.

Use OpenAI web search, Cheerio and OpenCage as proposed integrations. Keep their live use disabled in the internal demo. Review coverage, source permissions and spending before enabling them.

## ADR-012 · Stable identity and archival

**Selected** — Archive confirmed closures and persistently missing listings, retaining evidence and identity. A website outage or disappearance from search results cannot establish that a venue closed.

Archival permits reactivation and audit. Revisit retention before operating a large live catalog.

## ADR-013 · English-first presentation

**Selected** — Ship English UI and replies, read German and English sources, and keep the market in Germany. Separate typed text, canonical facts and locale formatting. No runtime translation dependency is needed at launch.

Add a runtime translation service when a second interface language is approved. Preserve the original language of source excerpts.

## ADR-014 · Vendor-neutral observability

**Baseline libraries approved in Phase 01** — Use Fastify's Pino integration for logs and OpenTelemetry for metrics and traces. Instrument business operations alongside HTTP and database timing. Anonymous UI diagnostics measure what the parent sees.

Minimize telemetry fields and bound export operations. Avoid collecting raw messages for debugging. Choose hosting, retention, alert destinations and dashboards before public use.

Phase 01 uses explicit spans for health requests and probes. The API skips network export when the endpoint is absent. The SDK and exporters use 0.212.0 with metrics and trace SDK 2.5.1 to align peer requirements. Recheck the upstream trace SDK replacement and npm deprecation notices during the next dependency refresh.

## ADR-015 · Fixture-first external providers

**Selected** — Exercise the real workflow against repeatable provider responses. Block network fallback and require no paid credentials for the demo. Fixtures belong at integration boundaries, so tests still execute pricing, evidence validation, persistence and recovery.

Replay can demonstrate software behavior. A later live trial must measure coverage, actual model quality and provider costs separately.

## ADR-016 · Anonymous, current-page planning

**Selected** — Keep the draft and messages in browser memory. A reset or page reload clears them. This avoids stored family profiles while supporting corrections within the current visit.

Reconsider persistence only when saved plans are approved and ownership, expiry and deletion behavior are defined.

## ADR-017 · Pins and ticketed public events

**Deferred** — Parents can compare displayed results in the MVP. Pinned shortlists would require additional state and reevaluation rules. Dated public performances introduce occurrence identity, ticket pricing and rescheduling.

Keep stable offering IDs for future extension. Do not add pin interfaces, saved-plan tables or public-event occurrence migrations to the internal MVP.

## ADR-018 · Semantic similarity in PostgreSQL

**pgvector approved in Phase 02 on 2026-12-18** — Store source-backed text and its embedding in the catalog database using [pgvector](https://github.com/pgvector/pgvector). This extends ADR-005 and ADR-009. PostGIS handles geographic distance. Phase 02 stores fixture vectors and verifies exact cosine comparisons. Phase 05 will use them for ranking.

A separate vector service would add synchronization, deployment and recovery work. Exact cosine comparisons are a measurable starting point for the Bonn catalog. Revisit indexing if the search benchmark misses its target, and consider offering-level embeddings if mixed-activity venues yield irrelevant matches.

Vector generation adds one possible live call per preference search plus background work when descriptions change. Keep a structured fallback. Evaluate real German-to-English relevance before a live rollout.

## ADR-019 · Search areas and widening

**Selected on 2026-12-18** — Supersedes [ADR-007](#adr-007--postal-codes-and-cities). Resolve a single ZIP, district or city from the form or chat. Only ZIP searches use a distance, the server's 10 km default. A district uses membership and a city selects its entire supported metropolitan catalog. “Bonn center” identifies Bonn-Zentrum. No custom distance, boundary polygons or per-venue distance calculation are needed.

The original rule offered a wider count below five matching offerings so families could find options outside a default cutoff. [ADR-020](#adr-020--local-preferences-and-venue-counts) supersedes the direct district membership and widening rules while retaining the three area choices.

## ADR-020 · Local preferences and venue counts

**Geographic filtering approved in Phase 03 on 2026-12-18** — Refines [ADR-019](#adr-019--search-areas-and-widening). A named area includes its descendants. Reuse the place hierarchy and validate ancestry. Require postal coverage of the active demo addresses and offer supported alternatives for an unknown ZIP.

Phase 03 resolves names and aliases locally from nine supported places. The candidate query verifies the selected ID, kind and market and returns a city target only when widening is allowed. This keeps ambiguity, unsupported ZIPs and empty local results distinct. PostGIS applies the configured ZIP cutoff with a 10-nanometre tolerance for geodesic rounding. Eligibility counts, prompts and return navigation remain future work.

A parent who says “only Beuel” has set a requirement. A parent who says “preferably Beuel” is open to other areas. Unqualified input stays unspecified. Keep local results separate and widen only on acceptance. Store one reversible area change in page memory.

Five packages at one studio offer a single choice of venue. Use distinct eligible venues for invitation thresholds and show activity counts separately. Start with prominent invitations below three venues and inline suggestions at three or four. At five or more keep the manual option, with a compact count for explicitly preferred areas. Suppress widening entirely for required and metro-wide searches. Validate these thresholds and the postal default with parents.

Use one market pass with a membership flag for flexible local searches. Compare with on-demand retrieval at the Phase 05 benchmark. Required local queries can filter early. Neither approach needs an external provider call for wider counts.

## ADR-021 · Exploration with three essentials

**Selected on 2026-12-18** — Occasion, date and a resolved area are enough for discovery by a parent. Earlier plans also required a child count and ages to make every comparison possible. Let families see options before the guest list is final. Show untested limits and ask for details only where useful. Keep one editable draft, explicit search intent and the scope and widening rules of ADR-020.

## ADR-022 · Venue rules and family wishes

**Selected on 2026-12-18** — Record a venue's own conditions separately from Preferred, Important and Required wishes. Only proven incompatibilities remove offers. Put unresolved mandatory checks under Needs confirmation. Keep ordinary compromises visible. Apply published admission limits strictly, treat advisory ages as guidance and never infer permission to leave children from the existence of a café.

**Phase 04 implementation, 2026-12-19** — The shared evaluator marks checks that lack optional family input as unchecked. A proven conflict still takes precedence. Typed fixture observations preserve the independent validity of price, schedule and policy facts. A required arrangement can be unresolved even if a related amenity is present.

## ADR-023 · Weighted suitability ranking

**Selected on 2026-12-18** — Supersedes the fixed priority ordering associated with [ADR-009](#adr-009--deterministic-matching-and-ranking). An activity similarity advantage could otherwise outweigh a parent's most important food or budget wish in every comparison. Use [versioned weights](ARCHITECTURE.md#ranking-and-explanations), omit unanswered dimensions, and combine semantic and explicit activity fit once. Separate eligibility from ranking. Keep weights and scores internal, give evidence-backed reasons and test sensitivity before tuning.

## ADR-024 · Price estimates and conditional charges

**Selected on 2026-12-18** — Extends [ADR-008](#adr-008--optional-adult-count-and-budget). A target influences order. Only a binding maximum can exclude. Itemize published rates, inclusions, triggered fees and optional services. Preserve known subtotals and provable lower bounds without assuming free adult admission or inventing a final attendance figure. This supports cost comparison while the parent is still exploring.

**Phase 04 implementation, 2026-12-19** — Keep service fees in the existing JSONB price rules. Include a conditional service only when its explicit requirement applies. Use the supervising minimum to bound cost, never as the family's actual count. For activity-only tariffs, flag unknown paying adults. Reject an unsafe calculation as unknown so it cannot produce a false price.

## ADR-025 · Sourced cards and copy-only enquiries

**Selected on 2026-12-18** — Extend ADR-010 and ADR-016 through the contact step. Explain the experience, match, trade-offs and price from supported facts. Prefer an authoritative original offer link and use a local preview in the demo. On request, create an editable English enquiry in the browser with a deterministic template. Parents control what they copy and send. This avoids stored family data, additional provider calls and email or booking integrations.

## ADR-026 · Competitive recommendations

**Phase 05, 2026-12-19** — Refines ADR-009, ADR-010, ADR-020 and ADR-023. Separate eligibility from ranking and curation. When offers compete for three featured slots, replay one recorded curator response from a shortlist of up to twelve distinct venues. Validate membership, evidence and approved English angles. Keep stronger groups fixed and preserve deterministic ordering on failure and subsequent pages. This makes broad searches useful without requiring live inference. A future live trial may allow one optional call.

Use 30 for activity, 20 each for age and budget, and 10 each for food, adult wishes and timing. Grade age mismatches directionally across age bands. Gradually reduce soft budget and timing credit to avoid abrupt penalties for small misses. Compare known facts and track confidence separately. Offer widening for an unmet Important structured wish even in a dense area.

## ADR-027 · Participation, charges and food permissions

**Phase 05, 2026-12-19** — Refines ADR-022 and ADR-024. Minimum billing affects charges, while minimum attendance governs admission. Supervision requirements remain visible and affect feasibility. Only explicit adult wishes contribute to adult experience ranking. Missing policy alone leaves an open question. Preserve a general wish to bring food until specific items are stated. Keep outside permissions independent from venue-provided options and clarify mandatory items before enforcement.

## ADR-028 · Conversational search and manual edits

**Approved in Phase 06, 2026-12-20** — Refines [ADR-003](#adr-003--native-dynamic-controls) and [ADR-021](#adr-021--exploration-with-three-essentials). A clear conversational planning request establishes intent. Answering its last clarification or clearly refining current results can run one search without a redundant confirmation. Independent manual changes wait for **Find activities** or **Update results** so a parent can edit several fields together.

Keep the chronological conversation, one editable Angular draft and a separate snapshot of the applied criteria. This lets a parent see which prices and checks belong to the previous search while editing. Keep only the latest result collection interactive. Source previews and details reuse its evidence. Distinguish minimum prices with known rates from subtotals with unresolved charges.

Bring the [recorded birthday journey](plans/06-mobile-first-conversational-planner.md) into Phase 06 to exercise the mobile interface with real search. Keep general interpretation in Phase 07. Retain one exact date for the existing schedule engine and evaluate flexible dates separately.

## ADR-029 · Apply completed edits immediately

**Phase 06 revision, 2026-12-20** — Supersedes the manual submission rule in [ADR-028](#adr-028--conversational-search-and-manual-edits). Saving a complete draft triggers one search. Keep temporary values isolated until commit. Outside dismissal and Escape cancel. Use preferred local scope for picker entries and expose area actions in the editor. On phones, move full facts and source access into the detail sheet so the three featured choices can be scanned together.

## ADR-030 · Clarify must-haves before searching

**Approved for Phase 07, 2026-12-21** — Refines [ADR-029](#adr-029--apply-completed-edits-immediately) and [ADR-027](#adr-027--participation-charges-and-food-permissions). A parent who insists on bringing food could mean a cake, snacks or a full meal. Searching before identifying the mandatory items could present unsuitable venues as matches. Keep clear edits and pause new results until the parent clarifies or withdraws each unclear requirement. Resume once when ready. An ordinary wish still allows immediate discovery. When the rule is clear but evidence is missing, use **Needs confirmation** under [ADR-022](#adr-022--venue-rules-and-family-wishes).

The initial proposal retained an optional live trial and a blocking food question. [ADR-031](#adr-031--family-discovery-and-visible-alternatives) and [ADR-032](#adr-032--live-development-and-offline-replay) supersede those parts. Continue to pause for ambiguous binding non-food requirements.

## ADR-031 · Family discovery and visible alternatives

**Approved for Phase 07, 2026-12-21** — Revises [ADR-022](#adr-022--venue-rules-and-family-wishes), [ADR-024](#adr-024--price-estimates-and-conditional-charges), [ADR-027](#adr-027--participation-charges-and-food-permissions), [ADR-029](#adr-029--apply-completed-edits-immediately) and [ADR-030](#adr-030--clarify-must-haves-before-searching). A birthday may be one child with a parent. Add family offers and explicit age guidance. Separate birthday age from group ages. Volunteered group composition can inform a neutral follow-up. It cannot determine interests, ranking or eligibility.

A venue outside the selected area or incompatible with the occasion, date, admission, capacity or supervision is unusable for the current plan. A €252 activity for a €250 maximum may still be worth seeing. Keep known parental conflicts in **Other options**, with precise reasons. Reserve **Worth checking** for unresolved decision-critical checks without a known conflict. Only recommendations contribute to matching venue and widening counts.

Food and cake affect fit gently. Never require item clarification, hide venues or put them in a separate group on food grounds. Show known policies and charges. Leave relevant open questions for the enquiry. Preserve previous cards during other clarifications and use up to two badge rows. See the [revised Phase 07 plan](plans/07-conversational-planning-assistant.md).

## ADR-032 · Live development and offline replay

**Approved for Phase 07, 2026-12-21** — Refines [ADR-015](#adr-015--fixture-first-external-providers) and [ADR-030](#adr-030--clarify-must-haves-before-searching). Recorded conversations prove workflow behavior but cannot demonstrate understanding of unfamiliar language. Require real interpretation for configured development and validate it separately with unseen synthetic conversations. Keep the offline demo, CI and ordinary tests deterministic and credential-free. Preserve the manual path when interpretation fails.

Reuse one observation contract and local validation. Only the interpreter goes live. Keep catalog integrations, curator and embeddings on fixtures. Persist aggregate usage to enforce limits through restarts. The [live integration specification](plans/07-live-interpretation-trial.md) defines safeguards and acceptance. Implementation and paid runs remain unapproved.

## ADR-033 · Language interpretation and application authority

**Direction selected on 2026-12-31. Milestone 8.2 implemented offline.** Refines [ADR-032](#adr-032--live-development-and-offline-replay). The LLM interprets free-form planning messages. HappyKid checks structured operations, evidence provenance, domain constraints, user authority and current state. Local validators must not reconstruct meaning from messages or quotes. Explicit interface actions, arithmetic, calendars, catalog evidence, eligibility and search remain under application control.

The [verification results](plans/07-live-results-2026-12-28.md) and independent review exposed conflicting interpretations and fragile vocabulary checks. Keep the existing stack. Ask for final changed values with evidence. Reserve special representations for calculations or references that require local data. A matching quote establishes provenance only. Angular uses one readiness check and dispatches searches for chat and form changes.

Explicit activity exclusions refine [ADR-031](#adr-031--family-discovery-and-visible-alternatives). A parent ruling out painting expects matching activities to disappear even from Other options. Filter by current offering evidence before counting venues. Preserve other packages and advisory food. An unavailable day instead calls for a date choice or confirmation. Keep that day separate from the selected date and check it before search. The model identifies the meaning and scope of negation. A local keyword check cannot reliably distinguish these cases.

Apply a clear supported exclusion immediately unless it conflicts with a binding wish. Keep display labels separate from catalog keys so “Malen” and “painting” can refer to the same activity. Enforce exclusions only with current offering evidence. Confirm ambiguous scope, lifting restrictions and widening. Keep temporary Undo for removing a single optional wish.

The [four-milestone plan](plans/07-validation-refactoring.md) uses conversation version 3 because strict older readers reject additional fields. Preserve their response shapes with one interpreter. Verify the same Git revision offline and in any authorized trial, then merge after acceptance. This avoids parallel interpreters and runtime release switches. No paid calls are authorized.
