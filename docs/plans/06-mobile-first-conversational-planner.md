# Phase 06 · Mobile-first conversational venue planner

**Status** Implemented · Automated checks passed · Approved 2026-12-20

**Prerequisites** Verified [Phase 03](03-geographical-search.md), [Phase 04](04-eligibility-and-pricing.md) and [Phase 05](05-venue-search-and-ranking.md) on the Phase 01–02 foundation

**Approved dependency** `@angular/forms` in the web workspace, matching the locked Angular version (22.3.4 at planning time). No database migration or new service.

## 1. Objective and scope

Give a parent a few interesting birthday or group activity ideas, explain the cost and conditions, and make it easy to change their mind. The parent can complete the entire search manually or follow a recorded birthday conversation. Both paths use the same editable plan, real Bonn fixture search and venue cards.

Deliver [FR-PLAN-01–03, FR-GEO-01–03, FR-SEARCH-01–05, FR-PRICE-01–03 and the card portions of FR-REC-01–04](../PRODUCT.md). Cover the sample and manual fallback portions of FR-CHAT-01–03. Apply the English, performance, observability, privacy and offline requirements. See the [architecture](../ARCHITECTURE.md#planner-and-interaction-model), [decision record](../DECISIONS.md#adr-028--conversational-search-and-manual-edits) and [MVP runbook](../MVP.md#demo-runbook).

### What the parent experiences

1. **Start anywhere.** Show HappyKid, a visible **Internal demo** label, a short welcome, **Birthday**, **Group activity**, **Edit preferences** and **Try an example**. Explain that venues are synthetic and chat uses recorded examples. The example fills the composer for review. Only sending it changes the draft.
2. **Describe the celebration.** “We’re planning a birthday for our daughter. She wants to invite five friends. They’re all aged 7–10. We’d like to bring our own food and cake.” Show Birthday, 6 children, Ages 7–10, Bring food and Bring cake as editable preferences. Explain “I’ve counted six children including your daughter. Where and when would you like to celebrate?” Offer **+ Event location** and **+ Event date** together.
3. **Discover.** “Bonn, 18 April 2027” completes the request. Show the interpreted scope and date, then search once. Embed the results in the assistant’s next turn. Lead with the number of distinct venues and up to three different experiences. Tell the parent what makes them interesting and what to confirm.
4. **Refine.** “She loves painting” updates the interest and refreshes the current search. Saving an editor automatically refreshes a complete search. A brief summary of the applied changes replaces a stream of messages about individual edits.
5. **Inspect an offer.** Read the price calculation, conditions and original source preview. Closing returns to the same card and scroll position. Enquiry drafting follows in Phase 08.

Only occasion, one exact calendar date and a resolved ZIP, district or city are essential. The current schedule engine evaluates a single Berlin date. Offer an easy **Change date** action and explain the limitation for undecided families. Never choose a date on their behalf. Counts, ages, adult plans, interests, food, budget and timing remain optional.

## 2. Screen and interaction design

### Conversation and navigation

Use one chronological conversation with the current results in the main scrolling area. Keep the composer at the bottom in both layouts. The following mobile sketches illustrate two states of the same screen. Counts and card values come from the fixture response.

```text
HappyKid                 Internal demo     HappyKid                  Internal demo

  We're planning a birthday ...           17 venues in the Bonn area
                                          Here are three ideas to start with.
I've counted six children including
your daughter. Where and when would       [ Pottery illustration             ]
you like to celebrate?                    Demo Clay Studio
                                          Paint a pottery keepsake
[ + Event location ] [ + Event date ]           Bonn-Zentrum · Sun 18 Apr · 11:00
                                          2 hours · Confirm the slot
                                          Each child paints a ceramic piece
                                          to take home.
                                          Bring meals and cake
                                          One adult must stay
                                          From €228 for your group
                                          €220 for up to 10 kids + €8 per adult
                                          [ View details ] [ Original offer ]

[ Birthday × ] [ 6 children × ] [ +3 ]    [ Bonn × ] [ 18 Apr × ] [ +5 ]
[ + ] Tell me more…          [ Send ]    [ + ] Refine your search…  [ Send ]
```

- **Mobile first.** Use one column and one compact row of badges above the input. Fit as many as the viewport allows, favoring recently changed criteria, then essentials. Keep overflow reachable with **+N more**. The **+** button has a visible or accessible **Edit preferences** label and always opens the full list, including missing fields. A persistent visible text entry point is available on the welcome screen.
- **Space for reading.** Use dynamic viewport height, safe-area padding and a bounded growing composer. Collapse secondary controls while the keyboard is open. Keep focused fields, errors and actions visible. Run the search once when an edit completes the draft or changes a complete draft. Avoid a permanent second action bar. Place contextual suggestions inside the result turn.
- **Desktop.** Center the same conversation with a wider results area. Show up to three featured cards side by side when they fit, in reading order. Use a dialog for the same editors that open as bottom sheets on mobile. No separate desktop form or horizontal card carousel.
- **History.** Preserve parent and assistant messages. After a successful replacement search, collapse the previous collection into a summary with its original criteria, venue and activity counts, and open checks. Inspecting it never changes the draft. Only the current collection supports pagination and widening. Release old card payloads and cursors. Offer **Back to current results** when reading older turns.
- **Focus.** Move to the new response or start of results after a deliberate submission, unless the parent has moved away to read. Announce brief status changes, keep the full card list out of live regions, and restore focus and scroll after dialogs or previews. Support Escape, keyboard navigation, visible focus, reduced motion and text alongside every status icon.

Retain the smiling sun, hills, cream background, deep green, warm yellow and system typography of the existing shell. Use quiet white cards and original local SVG illustrations for creative, music, science, outdoors, sports, cooking and indoor play, plus a generic fallback. Reserve image space, treat decorative art as such and avoid implying that an illustration depicts the real venue. Keep the health status and retry action accessible from the header and show failures inline.

### Badges, editors and priorities

Each supplied criterion has one accessible entry in the summary. Select its body to edit and use a separate, named remove button to clear it. After a saved badge is removed, announce a temporary **Undo** above the composer. Expire it after eight seconds, pausing while hovered or focused. Clear it on the next change, submission or reset. Undo restores the previous value and its strength without overwriting later edits. Removing an essential leaves the last results readable and offers the missing editor.

Use one field editor per related group. **Done** validates and commits together. **Cancel** discards temporary values. Allow editing strength in place and provide **Review priorities** in the full sheet for bulk changes with Save and Cancel. Show non-default importance with words or a labeled icon. Keep ranking weights private.

| Editor             | Rules and examples                                                                                                                                                                                                                                                          |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Occasion and date  | Birthday or hosted group activity. Show an unambiguous English date. Retain the calendar day through date entry, display and submission.                                                                                                                                    |
| Area               | Show the interpreted scope before searching. Manual ZIP and district selections are preferred. Show widening or return actions for the current area. Keep this choice independent of wish strengths.                                                                        |
| Children           | “Children attending, including the birthday child” for birthdays. Explain the five friends plus one calculation while it applies. Accept a range or one age per child. A changed count that conflicts with a list needs a correction or explicit clear. Do not invent ages. |
| Adults             | Blank means unknown. Zero is explicit. Record staying together, some adults spending time separately, or all adults separate on site only when requested.                                                                                                                   |
| Activities         | Select multiple known interest IDs with individual strengths. Offer a separate editable activity description for semantic matching. Free text supports Nice to have and Important.                                                                                          |
| Food               | Keep “Bring food” general and “Bring cake” independent. Allow snacks, drinks, meals, cake and catering separately. Replace the general wish when the parent specifies snacks or meals. Clarify which item must be allowed before enforcing a general food requirement.      |
| Budget             | Support flexible, total, per child and per participant. Convert EUR to integer cents without rounding extra digits. Clarify ambiguous units. Distinguish an empty budget, flexibility and zero.                                                                             |
| Start and duration | Allow exact values and bounded or one-sided windows. Use equal endpoints for an exact value. Enforce an exact match only when required.                                                                                                                                     |

Map **Nice to have**, **Important** and **Must have** to `preferred`, `important` and `required`. A new wish defaults to Nice to have. Explain that Important changes order, while a Must have removes confirmed conflicts and puts unresolved cases under **Needs confirmation**. Use **Around €250**, **Try hard to stay within €250** and **Maximum €250** for the three budget strengths. Counts, ages, occasion and date are facts, with no importance control.

### When to search

| Parent action                                                                         | Effect                                                                                                                         |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Send a clear planning request or ask to search                                        | Apply the validated changes. Search once if ready. Otherwise remember the request and ask for the missing essentials together. |
| Answer the final clarification in chat or its contextual picker                       | Show the resolved values and resume that request once. A calendar day commits immediately.                                     |
| Send a clear refinement of current results                                            | Update the badges and search once using the updated draft. Discard obsolete responses.                                         |
| Fill the standalone form, edit, remove, undo or change priorities                     | Commit once and refresh automatically if the three essentials are present.                                                     |
| Type, cancel an editor, send an unsupported message or repeat an unchanged preference | Do not search. Preserve the last usable plan. Allow an explicit retry.                                                         |
| Accept widening, return to the original area, or load more                            | Perform only the indicated search operation. No interpretation request.                                                        |

A contextual picker belongs to the active question only. Older questions cannot resume searches. Clear pending intent on completion, cancellation, reset or supersession. A complete saved form starts a search automatically.

## 3. Recommendations and recovery

### Cards a parent can compare

Preserve the server’s featured flags and order. Render up to five recommendations on the first page, with up to three featured, then a clearly separate **Needs confirmation** section with up to three more offers. Make the uncertain section easy to reach from the summary, especially when it contains most of the choices. Count venues and offerings separately. Published slots always need booking confirmation, including those in the recommended group.

Keep a consistent reading order across all cards.

1. **Experience.** Compact illustration, venue, activity title and a short English description of what the children do. Use a distinguishing fact and a relevant match when supported. Avoid repeating a title in the explanation.
2. **Where and when.** District, accessible address, selected day, supported start or arrangement, duration and a slot confirmation reminder. Use the evaluated day’s hours and session mode. Never turn opening hours into an available appointment.
3. **Fit and conditions.** Surface requested permissions, important compromises, supervision, mandatory limits and blocking questions before expansion. Distinguish published admission ages from advisory guidance and group size from minimum billing. With missing inputs show the limits and leave personal fit open. A café alone cannot establish permission to leave.
4. **Cost.** Always show a price basis or what is unknown. Use the server estimate, applied components, unresolved charges and budget comparison. Make a missing mandatory rate visible next to the subtotal.
5. **Actions.** Use **View details** for the accurate source action on phones. Larger cards also expose it directly. Details include the full address, schedule, age and capacity rules, adult arrangements, every outside food permission, venue-provided options, fees, inclusions, optional extras, calculation, evidence excerpts and source dates.

For the sample birthday, Clay Studio allows meals and cake and requires an adult to stay. Paper House allows cake, prohibits outside meals and has no confirmed snack policy. Show all three facts when the parent asks to bring food and cake. An uncertain snack policy does not prove a prohibition.

| Evidence and calculation                            | Example card text                                                                        |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Known package and adult rate, attendance unresolved | **From €228** · €220 for up to 10 children + €8 per adult · One adult must stay          |
| Adult charge unknown for tote bag painting          | **€96 for 6 children** · €16 per child · Adult price unknown                             |
| Paper House includes four adults                    | **€160 package** · Groups of 6–10 children · 4 adults included · €4 per additional adult |
| Four adults at Clay Studio, €250 target             | **€252 estimated total** · €2 above your target                                          |
| Other supported prices                              | **Free**, **€180–€230 estimated**, or **Ask venue for pricing**, as supported            |

The evaluator can return `partial` for both a known rate with unknown attendance and an unknown rate. Inspect `unresolvedCharges` and the relevant components before choosing the label. Use “From” only for a defensible minimum with known applicable rates. Never turn a component subtotal into a group total. A target allows an overrun. A maximum excludes a proven overrun and separates unresolved affordability.

The Paper House tariff covers up to 12 children, but this activity admits at most 10. Show the admission limit on the card. Explain both figures in the calculation details. A package allowance cannot override admission rules.

Use reviewed English copy keyed to the exact supported fixture description or highlight and its current evidence. Retain the German original in the preview. If the evidence changes or disappears, fall back to the supported English activity title and structured facts. No runtime translation, generated claims, popularity labels or match scores. Keep the underlying descriptions and embeddings intact.

### Useful next steps

Show up to three actions in the latest turn, ordered by usefulness. Prioritize a blocking question the parent can answer, a relevant change to restrictive criteria, then an optional refinement. Examples include **Add adult count**, **Review budget**, **Cake is enough**, **Choose interests** and **Change date**. Use only returned facts and the current draft. Open the relevant editor with a clear proposed change. Never apply weaker conditions without consent or predict unverified gains.

| Current outcome                                         | What to show                                                                                                                                                                                    |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recommendations plus open checks                        | Lead with suitable venues. Separate uncertain activities, name the unresolved condition and identify whether the parent or venue can answer.                                                    |
| No recommendations, some uncertain offers               | Lead with **Needs confirmation** and its total activity count. Show these cards immediately. For required snacks, explain that permission remains unverified.                                   |
| No options in any group                                 | Show the applied date and attendance. Explain catalog gaps, schedule conflicts and venue limits from `emptySearch`. Treat attendance as fixed. Offer date editing only for a schedule conflict. |
| Missing or ambiguous place                              | Ask the parent to select or correct the area. An unsupported ZIP is a coverage gap. Offer a named area or the supported Bonn area.                                                              |
| Unsupported chat, offline interpreter or search failure | Explain which action failed. Preserve the message, draft and last successful cards. Offer manual editing or retry. A failed request never counts as an empty search.                            |

Exclusion reasons can overlap and include other occasions. Do not sum the counts, derive a specific minimum from a reason code, or claim a single cause without evidence. Consolidate common questions once per result group while keeping each card’s material uncertainty visible.

### Widening and navigation

Honor [Phase 05 widening](../PRODUCT.md#widening-a-local-search). Use only the server’s additional distinct venue count, optional activity count, unmet wishes and prominence. Show a prominent invitation at 0–2 local venues, inline at 3–4 and compact for a supplied suggestion at 5+. Never imply that all wider venues meet a particular wish. Offer manual widening when a flexible local result has a target but no invitation. Suppress it for required and metro searches.

For empty local searches, explain what widening adds for the same date and group. Distinguish matching venues from offers that need confirmation or miss a requirement. When the wider catalog adds nothing, say so and omit the widening action.

**Keep Beuel** dismisses the invitation for that result. **Search the Bonn area** saves the original location and preference, changes the area badge and requests page one. **Back to Beuel** restores just those two fields, preserving newer budget and other edits. Clear the return state on an unrelated location change or reset. Disable widening and paging on out-of-date results until updated. Preserve the previous result and a way to retry or return if widening fails.

## 4. Architecture and interface changes

### Reuse and current gaps

- `apps/web/src/app` currently contains the readiness shell and English content. Retain same-origin fetch, accessible retry, the market settings and the sun-and-hills identity. Scope the broad status-page rules in `apps/web/src/styles.css` to avoid styling every new section or button as a health panel.
- `packages/shared/src` already defines `eventDraft`, `explorationCriteria`, geographic types, price components and the Phase 05 search types. Add runtime checks for consumed search fields and planning messages alongside these contracts. Reuse shared validation and the schedule logic.
- `apps/api/src/app.ts` and `server.ts` already expose and wire place lookup and search. Search evaluates the whole candidate set before paging, includes evidence for visible cards and returns both lists with one cursor. Add the separate recorded interpretation route and two small response additions below.
- The demo clock is 1 April 2027, 10:00 Europe/Berlin. The fixture catalog is narrow. Its birthday packages start at six children and its schedules use fixed weekend starts. It also lacks some rates, age guidance and food permissions. Exercise broader cases in isolated tests. Keep the baseline catalog and ranking unchanged.

### One draft and three responsibilities

```mermaid
flowchart TD
    A[Message] --> B[Recorded interpretation]
    B --> C[Validate patch and revision]
    C --> D[Angular event draft]
    E[Badges, editors and priorities] --> D
    D --> F[Summary and missing questions]
    D --> G{Search requested and ready?}
    G -->|Yes| H[Phase 05 search client]
    H --> I[Applied criteria and current cards]
    I --> J[Chronological conversation]
    I --> K[Details and local source preview]
    I --> L[Refinements and widening]
    L --> D
    A --> J
    F --> J
```

| Responsibility          | Proposed components under `apps/web/src/app`                                                                                                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Planner state           | Page-scoped `planner/planner-state` owns the reactive form, draft revision, applied snapshot, pending question and reversible area change. `preference-badges`, `preference-editor`, `priority-editor` and `location-picker` bind to it.         |
| Conversation            | `conversation/conversation` renders turns, earlier summaries and current results. `composer` owns unsent text. Keep temporary editors, focus and disclosure state with the component using them.                                                 |
| Search and presentation | `search/search-client` handles cancellation, validation and paging. `results` and `widening-suggestion` use the applied snapshot. `offerings/offering-card`, `price-summary`, `offering-details` and `source-preview` render the returned facts. |

Use standalone components, native inputs and dialogs, reactive forms and signals. A second store or dynamic UI protocol would duplicate known fields and their validation. Keep one page-memory session. Reset cancels outstanding requests, closes editors and clears the draft, transcript, lookup cache, pending actions, results and undo state. Reload also starts fresh. No family data in browser storage, navigation state, shareable URLs or new database tables.

### Public interfaces

| Interface             | Phase 06 change                                                                                                                                                                                                            |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/plan`      | New JSON request and reply for the recorded birthday flow. The browser applies a validated patch and controls search submission.                                                                                           |
| `GET /api/places?q=…` | Keep the strict JSON response. Add `X-Default-Postal-Radius-Km` on successful responses from the configured server value. This supplies the ZIP scope label before a manual search without a settings request.             |
| `POST /api/search`    | Same request, cursor and NDJSON `results` then `done` events. Add `needsConfirmationOfferingCount` from the full local uncertain list before pagination. No extra query. Keep existing eligible venue and offering counts. |

Implement the planning schema in `packages/shared/src/planning.ts` and export it from the shared package. Keep the recorded replies and interpretation function together under `apps/api/src/planning`. Use existing Fastify validation, correlation and safe error conventions.

```typescript
type PendingQuestion =
  | { kind: 'essentials'; missing: ('occasion' | 'date' | 'location')[]; resumeSearch: boolean }
  | { kind: 'groupBudget' };

interface PlanRequest {
  message: string;
  criteria: EventDraft;
  revision: number;
  pendingQuestion?: PendingQuestion;
  hasCurrentResults: boolean;
}

interface PlanResponse {
  revision: number;
  outcome: 'updated' | 'clarification' | 'unsupported';
  patch: EventDraftPatch;
  reply: string;
  pendingQuestion?: PendingQuestion;
  searchRequested: boolean;
}
```

- Validate a nonempty bounded message, nonnegative revision, current draft and allowlisted patch. Omission preserves a value. Explicit clears are intentional. For changes to food or interests, construct the complete updated field from the supplied draft, preserving unrelated items. Never apply draft defaults to a sparse patch. Validate the merged draft. Update atomically or leave it unchanged with an actionable explanation.
- Echo the input revision. Apply a reply only to the same active request and draft. A committed change advances the revision once. Manual changes win over delayed replies. Use the updated revision for the resulting search. A pending question carries intent while essentials are missing. Revalidate readiness and revision before acting on `searchRequested`.
- Use a small table of normalized recorded utterances and the current context. Support the [sample](../MVP.md#demo-runbook), the variant “aged between 7 and 10”, both “Bonn, 18 April 2027” and “Bonn, April 18, 2027”, and “Find activities”. Normalize punctuation, apostrophes, whitespace and case. Reuse the server place resolver for the sample destination and show “Bonn and surroundings” before searching. No extra browser lookup for a known recorded answer.
- Support “She loves painting”, “Painting is especially important”, “We must bring our own meals”, “Cake is enough”, “There will be four adults”, “Actually, eight children”, “Around €250”, “Maximum €250” and “Remove the budget”. The **Group budget** suggestion opens a question about the total for everyone. Use that context or an existing explicit budget basis for short budget replies. Offer the budget editor if the basis is unclear. “Cake is enough” clears the broader food or meal wish and retains cake. Keep unrelated items intact.
- Unsupported input returns an honest explanation and no changes. Offer manual controls. Phase 07 owns general extraction, broader correction and clarification logic and the full conversation evaluations.

### Requests and failure handling

- **Places.** Debounce manual input by 250 ms, cache successful resolutions for the page and cancel superseded lookups. Preserve leading zeros. Resolve a full exact alias such as “Bonn center” to Bonn-Zentrum. Require selection for suggestions and ambiguity. Invalidate the old selection on text changes. Show nested district coverage, metro scope or the configured ZIP default. Never guess a missing configuration value. Clear stale local intent when an area changes.
- **Results.** Submit only validated exploration criteria. Retain the last applied criteria and revision with their results. Show a visible “Results for your previous search” after changes. Never reprice or rerank old cards against new badges. Cancel superseded work and guard by request identity as well as revision, including reset, retries and late completions.
- **Paging.** Use one **Show more** action with the unchanged applied criteria, revision and cursor. Append both groups to their respective lists without duplicate offering IDs or replacing earlier featured picks. Support pages containing only uncertain offers. On HTTP 409 invite a page-one refresh. Avoid duplicating a turn on pagination or retry.
- **Failure.** Handle invalid fields and unresolved locations at the editor. Handle malformed or incomplete streams, timeouts, 503s and offline mode with retry and the previous usable results. Never combine revisions or silently accept missing completion. If an older server omits the uncertain count, show the group without a total.
- **Sources.** Use the returned kind for **Original offer**, **Birthday information** or **Venue website**. In the demo show only current plain-text evidence with `source_id === source.previewId` for the local preview. Where no verified preview exists, explain the gap. Do not navigate to synthetic hosts or inject HTML.
- **Call budget.** At most one interpretation and one initial search per submitted conversational turn. A manual search uses no interpretation. Uncommitted edits, details, previews and history inspection make no requests except for actual place resolution. Widening and paging each issue one search. Preserve Phase 05 embedding and curation limits.

## 5. Implementation milestones

Each milestone ends with its own checks. Follow [AGENTS.md](../../AGENTS.md), update this record during implementation and record deviations before moving on.

| Milestone                            | Work and independently verifiable exit                                                                                                                                                                                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 6.1 · Mobile shell and draft         | Add the proposed forms dependency and lockfile entry. Adapt the shell, scoped styles, header, readiness, conversation, summary and reset. Unit-test revision and clear behavior. Build the web app and adapt the shell Playwright assertions to retain outage, retry and accessibility coverage.       |
| 6.2 · Complete manual planning       | Implement all editors, priorities, undo, place resolution and radius header. Verify manual completion with only three essentials. Test money, zero, cross-field validation, aliases, ZIP configuration, ambiguous inputs and request cancellation.                                                     |
| 6.3 · Recorded birthday conversation | Add the planning contract, recorded route and intent handling. Verify fixture replay, unsupported input, pending clarifications, stale responses and manual override. Confirm exactly one search submission for the final recorded answer using a controlled client.                                   |
| 6.4 · Real results and pricing       | Add the uncertain count, browser validation, real search client, ordered cards, local illustrations and reviewed English copy. Verify the count across pages and the price matrix against fixtures. Load the fixture catalog for Playwright and complete the chat and manual journeys against the API. |
| 6.5 · Details and original sources   | Present full terms, cost calculation, evidence and local preview. Test missing and mismatched sources, safely rendered excerpts, focus return and zero additional requests.                                                                                                                            |
| 6.6 · Refinement and recovery        | Implement contextual suggestions, history summaries, paging, widening and empty, uncertain, stale and error states. Exercise delayed work, interrupted streams, retry, HTTP 409, reversible scope and a long conversation.                                                                             |
| 6.7 · Verification and documentation | Run all applicable suites and performance checks. Review the mobile and desktop layouts, record the tested revision, results, limitations and decisions, and update the roadmap, README and implementation status. Leave Phase 07 work separate.                                                       |

For end-to-end tests, extend the existing `scripts/dev.mjs --test` path to run the catalog loader after successful migrations and before starting the API. Require the existing `testDatabase()` safeguard, use only its isolated test connection and the reserved fixture namespace, and stop on loader failure. Keep the ordinary development startup unchanged. Block external traffic in Playwright. Use Vitest for pure state, presentation and contract tests and the existing integration database for Fastify and search checks.

## 6. Acceptance and verification

### Fixture regressions

Replay with the original synthetic Bonn catalog and demo clock. Use Sunday 18 April 2027 unless stated. The family row uses the **general** food wish and a separate cake wish. Apply each variation independently to that row. These counts were checked against the local evaluator during planning. They are test expectations, never UI constants or evidence of a finished browser journey.

| Search                                                    | Eligible venues | Activities needing confirmation |
| --------------------------------------------------------- | --------------: | ------------------------------: |
| Manual birthday, Bonn and date only                       |              20 |                               0 |
| Family of six children aged 7–10, food and cake preferred |              17 |                               1 |
| Five children                                             |               0 |                               0 |
| Monday 19 April                                           |               0 |                               0 |
| Outside meals mandatory, cake preferred                   |               5 |                               1 |
| Outside snacks mandatory, cake preferred                  |               0 |                              18 |
| €250 total maximum, adults unknown                        |               2 |                              15 |
| €250 total maximum, four adults                           |               5 |                              11 |

### Parent journeys and failure cases

- [x] Start empty. Replay the two-turn example. Verify the five initial preferences, transparent count, two missing essentials, resolved area, exactly one search after the answer and real embedded results. The manual path works with the plan route unavailable.
- [x] Verify Clay Studio’s activity, Sunday 11:00 start, two-hour duration, slot warning, one supervising adult and €228 floor. Load more to find Paper House, its food compromise and its 10-child admission limit despite the 12-child tariff. Make meals mandatory, restore them to Nice to have, add painting and mark it Important. Explain the changed match with returned facts.
- [x] Add four adults. Verify €252, then €2 above a €250 target. Set a €250 maximum and verify exclusion. Clear it and verify restoration. Test an unknown adult rate, explicit zero, package inclusions, range, minimum, free, unknown and partial prices, conditional fees and per-person budgets.
- [x] Exercise the fixture table, including an uncertain-only result across multiple pages. Simulate several offerings per venue to distinguish venue counts from offer counts. Test a mixed-age group, contradictory admission and advisory ages, time windows, flexible sessions, exact required times and unknown evidence in isolated cases.
- [x] Try “Bonn center”, “Demo quarter”, ZIP 53117, a leading-zero input and an unsupported ZIP. Check non-default ZIP configuration, 0–2, 3–4 and 5+ widening cases, decline, accept, edit budget and return. Required local and metro searches never prompt to widen.
- [x] Verify one tap to edit a visible badge, at most two to reach a hidden one, independent delete and undo, cancellation, stale indicators, out-of-order results, previous criteria summaries, reset during a request, unrecognized chat and keyboard-only completion.
- [ ] Test 320, 375 and 430 px widths and a 1280 px desktop. No page overflow or clipped actions. At 375 × 812 with standard text and keyboard closed, target at most 162 px for the resting bottom controls. Use at least 44 × 44 CSS px touch targets. Verify reflow with larger text, keyboard-open layouts, visible focus, screen-reader announcements and reduced motion. Record any untested device behavior.
- [x] Inspect each activity illustration and the card hierarchy. Verify English explanations, original German excerpts, readable costs and critical conditions without expansion, source fallback labels, no fabricated claims and no external navigation. Restore focus and scroll after details.
- [x] Meet [MVP M10–M12](../MVP.md#release-checks) targets applicable to this phase. Measure local edits at p95 under 100 ms and initial visible results at p95 under two seconds. Preserve database p95 below 500 ms over 10,000 generated offerings. Record hardware, sample size, warm-up, input set and elapsed times.

### Observability and completion

Reuse request IDs, existing route spans, search timings and bounded outcome categories. Measure edit-to-render and submit-to-first-visible-card in the browser test harness using a monotonic clock. Verify zero provider traffic, no raw messages, criteria, locations, evidence text or query strings in diagnostics, and usability during telemetry failure. Defer the general diagnostics endpoint and integrated monitoring checks to Phase 12.

Run focused tests after each milestone. At completion run `npm.cmd run build`, `npm.cmd test`, `npm.cmd run test:integration`, `npm.cmd run test:e2e` and `npm.cmd run benchmark:search`. Record pass, failure or skip with reasons. Keep unverified checks open. Browser checks establish task completion and accessibility behavior. Actual parent satisfaction requires separate usability research.

## 7. Boundaries and implementation record

- **Separate follow-ups.** Flexible weekends, date ranges or a missing date require new schedule semantics. Catalog diversification needs separate approval and revised baselines for smaller groups, age bands, weekday and flexible starts, adult charges and food permissions.
- **Phase 07 and later.** Leave general free-text conversation and the 30-case suite to Phase 07. Leave generated personal highlights, comparisons and copy-only enquiries to Phase 08. Discovery, maintenance, live verification and production providers retain their roadmap phases.
- **Excluded.** No ranking or eligibility changes, maps, custom radius, pinned results, accounts, saved family data, additional markets or languages, outbound contact, booking or payments. No UI kit, state library, agent framework, live model or separate detail endpoint.

### Implementation record · 2026-12-20

Implemented milestones 6.1–6.7 in the working tree based on `e52d006`. Only `@angular/forms` 22.3.4 was installed as a direct dependency. No migration, fixture edits, new providers, ranking changes or Phase 07 implementation.

- **6.1–6.2** — Replaced the health page with the mobile planner, retained readiness and retry, added a validated draft, badges, remove and undo, full preference editors, priority review and a configured postal scope header. Browser tests seed the guarded test database.
- **6.3** — The typed recorded route supports the sample, follow-ups and unsupported input. The client handles automatic submission, manual override and reset. The recorded Bonn answer includes the resolved place for its display label.
- **6.4–6.5** — Added the full uncertain count, result validation, illustrations, price and condition displays, details and source previews. A regression test revealed that the database driver returned Date objects. The card assembler now normalizes evidence timestamps to ISO strings to match the public contract.
- **6.6–6.7** — Added stale-result handling, history, widening, recovery, timing and journey tests. Checked the full fixture table against PostgreSQL. Screenshots guided the compact results header and badge labels. The status remains Implemented pending the manual checks below.

### Verification evidence

Windows, Intel Core i7-8700, 16 GiB RAM, Node 24.19.0, local PostgreSQL and Chromium. Browser requests outside the test origin were blocked.

| Command                        | Result                                                                                                                                                                                                                                                |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm.cmd run build`            | Server and Angular production build passed                                                                                                                                                                                                            |
| `npm.cmd test`                 | 86 passed                                                                                                                                                                                                                                             |
| `npm.cmd run test:integration` | 25 passed, including the fixture matrix and a 7.5 km header check                                                                                                                                                                                     |
| `npm.cmd run test:e2e`         | 18 passed across desktop and mobile, including a delayed search, keyboard submission, larger text, reduced motion and artwork inspection                                                                                                              |
| `npm.cmd run benchmark:search` | Passed on 10,000 offerings. Two warm-ups and 20 measurements per case. Database p95 was 253 ms city-wide, 216 ms with semantics, 198 ms for Beuel, 262 ms for Bad Godesberg and 7 ms for mandatory Beuel. Alternative split queries peaked at 341 ms. |

Browser timing for a birthday in Bonn on 18 April 2027 used one warm-up and ten measurements per viewport. With performance.now() and animation frames, the final desktop and mobile p95 measurements were respectively 34.1 and 34.1 ms for an occasion edit and 50.7 and 51.2 ms from the last recorded answer to rendered cards. These measure local fixture performance. Playwright also checked footer height at 375 × 812, tested reflow down to 320 px and captured all eight artwork variants.

### Deviations and remaining checks

- The root Angular component owns the draft lifecycle and transcript. A shared editor and card each group related controls, with a separate search client and pure draft helpers. This reduces component and service overhead. Temporary editor values use Angular form bindings, while the applied edits and composer use reactive controls.
- Tests ran in batches across related milestones. The client validates the current two-event NDJSON response after reading it in full. Live incremental updates are outside Phase 06.
- Physical phone keyboards, assistive technology announcements and satisfaction with the experience have not been tested with people. Desktop Chromium viewport emulation and automated keyboard checks cover only part of that work. Unknown chat inputs intentionally fall back to manual planning.

### Follow-up · Faster refinement and compact mobile results

- [x] Return nested editors to Edit preferences after saving or cancelling, preserving the expanded list. Keep direct edits single-step. Open a calendar immediately, accept valid entries with Enter, cancel outside clicks and isolate unsaved changes. The calendar initially shows the selected month or the demo month, April 2027, without assuming a day.
- [x] Group essentials and must-haves under Required, other wishes under Preferred, and attendance facts under Optional details. Use color plus headings. Use **Show optional preferences** and **Hide optional preferences** to toggle the list. Scroll the expanded options into view. Prefill the location input with the selected city, district or ZIP and keep the search scope in the hint.
- [x] Refresh after the last essential and each committed change, removal or undo with a complete draft. Cancel superseded work. Manual location changes prefer the chosen district or ZIP. Place the widening invitation below the displayed venues with **Widen to Bonn and surroundings** and the local choice together inside it. Widening still needs consent.
- [x] Show compact mobile previews with illustration, price, title, benefit, and a details action. Lead desktop and mobile cards with the selected date and published start options. Show a centered status indicator while reading a chat message. The sheet includes source access, pricing, schedule, conditions and evidence. Keep the feed position on **Show more**.

**Follow-up verification** — The production build and all 86 unit, 25 integration and 18 Chromium tests passed. Checked all three featured sample previews in view at 320 × 640 and 375 × 720, unchanged feed scroll position across pagination, calendar selection, backdrop cancellation, Enter during area resolution, grouped preferences and reversible widening from the area editor. The database benchmark above is from the initial implementation. This change left the search engine and queries unchanged.
