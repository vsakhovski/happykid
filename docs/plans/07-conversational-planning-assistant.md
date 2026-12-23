# Phase 07 · AI-powered conversational venue discovery

**Status** Approved and implemented locally · 2026-12-21 · Live verification pending

**Baseline** [Phase 06](06-mobile-first-conversational-planner.md), commit `5987ee6`. Preserve the latest [automatic search and area controls](../DECISIONS.md#adr-029--apply-completed-edits-immediately).

**Dependencies** Reuse Angular forms and signals, Fastify, shared TypeScript and Zod, PostgreSQL, Vitest, Playwright and OpenTelemetry. Use Node’s built-in `fetch` for OpenAI Responses. Use migration 0004 for aggregate provider usage. No new runtime package or persistent family data.

**Live chat is a Phase 07 deliverable.** Configured development uses the live interpreter. Unconfigured development, the dedicated offline demo and ordinary tests use recordings. See the [live integration and evaluation specification](07-live-interpretation-trial.md) for mode selection, privacy, cost limits, failure handling and live acceptance. Implementation was approved separately. Live spending requires separate authorization.

## 1. Outcome for a parent

Help a family find interesting activities whether they are bringing one child or inviting a group. Let them explore, make corrections and ask about the options they see without repeating the plan. Preserve clear venue restrictions, explain trade-offs and leave the final choice with the parent. See [ADR-031](../DECISIONS.md#adr-031--family-discovery-and-visible-alternatives) and [ADR-032](../DECISIONS.md#adr-032--live-development-and-offline-replay).

Deliver [FR-CHAT-01–03](../PRODUCT.md#planning-and-conversation) through discovery and refinement. Update FR-PLAN-01–03, FR-GEO-01–03, FR-SEARCH-01–05, FR-PRICE-01–03 and the card portions of FR-REC-01–03. Cover [MVP checks](../MVP.md#release-checks) M01–05 and M09–14 where applicable. Full comparisons and copy-only enquiries remain in Phase 08.

### A conversation to demonstrate

| Parent                                                                                                                                                    | What HappyKid does                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| “Our daughter is turning eight. She wants to invite five friends. It’s an all-girls group. She loves making things, and we’d like to bring our own cake.” | “I’ve counted six children including your daughter. I’ll look for creative activities for her eighth birthday. Where and when would you like to celebrate?” Show the birthday age, total, activity wish and cake. Leave other ages open. |
| “Preferably Beuel.”                                                                                                                                       | Resolve the district. Ask only for the date. Keep the date picker available. No search yet.                                                                                                                                              |
| “18 April 2027”                                                                                                                                           | Acknowledge the day and area. Run one real search. Show the priced cards in server order and any current invitation to widen.                                                                                                            |
| “Let's try the whole Bonn area.”                                                                                                                          | Reuse the widening action. Remember the district and its preference for **Back to Beuel**.                                                                                                                                               |
| “Four adults will come. Painting is especially important.”                                                                                                | Apply both edits together. Show four adults and Important painting. Refresh once. Clay Studio costs €252 when shown for this group.                                                                                                      |
| “Maximum €250 for everyone.”                                                                                                                              | Keep the cap at €250. Show Clay Studio under **Other options** with “€2 above your maximum”. It cannot count as a match.                                                                                                                 |
| “Go back to Beuel.”                                                                                                                                       | Restore only the area and location preference. The adults, painting and cap survive.                                                                                                                                                     |

Derive attendance from the parent's words. Read venue counts, prices, widening choices and order from the search response. The example is a workflow target, never a hard-coded reply.

### Small family celebration

> “Just our son, who’s turning eight, and both of us. Something we can do together in Bonn on 18 April 2027 for his birthday.”

Search immediately with one child, birthday age eight, two adults and a shared activity wish. Return at least three distinct suitable venues, with family rates and participation conditions. For the proposed pottery session, show **€35 estimated total** from €25 for the child and €5 per adult. Keep the existing six-child pottery party separate.

### What happens when wishes conflict

“We must bring our own food” becomes an Important food wish. Search once when ready. Show known restrictions without pressing for items or hiding activities. A clear question such as “Does the second one allow cake?” should return the relevant fact or acknowledge uncertainty, with no draft edit or search.

“Maximum €250” with no known basis still needs clarification. Ask **For everyone**, **Per child** or **Per person**. Preserve existing cards for inspection, mark them as previous results and wait before showing new ones. A confirmed excess belongs in Other options. An unresolved comparison belongs in Worth checking.

## 2. Current implementation and approach

| Existing behavior                                                                                                                                                                                       | Change needed                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/planning.ts` switches on entire normalized sentences, including a fixed date and group. Normalization removes punctuation and non-ASCII letters.                                          | Separate recognition of what was said from the rules that update a plan. Retain the Phase 06 examples. Preserve decimals, ranges, negation, umlauts and leading zeros. |
| The route in `apps/api/src/app.ts` always looks up Bonn. The browser appends “and surroundings” to any chat place.                                                                                      | Pass the complete destination phrase to the existing lookup. Share scope labels with the picker for city, district and ZIP.                                            |
| `packages/shared/src/planning.ts` accepts a subset of the fields in `criteria.ts`. Only essentials and the group budget have question context.                                                          | Support the full editable draft, explicit clears and scoped follow-up questions. Keep proposed edits separate from validated search criteria.                          |
| `apps/web/src/app/app.ts` clears the pending question in both change and search. It compares JSON strings and treats any existing result as current when sending chat context.                          | Keep applicable questions through a refresh. Invalidate outdated choices. Compare canonical criteria and make a single submission decision per turn.                   |
| The form, badge undo, local evidence previews, pagination and return from a wider search already work. The phone layout shows one or two badges by screen width.                                        | Reuse the form and sheets. Measure available badge space, provide up to two rows and extend undo to compound chat edits.                                               |
| All 21 active birthday packages require at least six children and share the same weekend starts. There are no recommended-age evidence records.                                                         | Expand the default demo catalog. Admission limits and age guidance serve different purposes. Existing offer and evidence schemas can represent both.                   |
| The evaluator excludes venue violations and firm preference misses together. The search service discards excluded rows before ranking. Some conditional prices depend on a food strength of `required`. | Distinguish feasibility from parental wishes in the shared evaluator. Preserve real fees, make policy details visible and rank alternatives in the same pass.          |

### Recommended design

Use a live or recorded interpreter at one boundary. Each returns structured observations of what the parent said. Shared application rules derive totals, validate edits, resolve dates and places, select grounded English replies and decide when to search. Never record the final draft, search results or expected test answer as the interpreter response.

In offline mode, accept direct answers to the current choice, place or date question using existing validation. Replay observations for complete supported messages. Reject unmapped text honestly and offer a relevant editor or example. Never extract a convenient fragment and discard the rest. In configured development, support unfamiliar English phrasing through the real model.

| Alternative                                                       | Assessment                                                                                                                                                                                                  |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Extend the existing sentence switch                               | Small first change, but each new combination of prior facts and follow-ups needs another scripted branch. It would test memorized replies.                                                                  |
| Build a general English parser                                    | Maintaining a grammar for unfamiliar phrasing would duplicate the live interpreter. Keep deterministic validation, calculation and short answers.                                                           |
| Add CopilotKit, AG-UI, A2UI, LangGraph or Mastra                  | The app already renders every required control. Each turn has one interpretation and a bounded set of actions. Reuse Angular and Fastify under [ADR-003](../DECISIONS.md#adr-003--native-dynamic-controls). |
| Let the model select offers, calculate prices or draft every card | This would add cost and make results depend on the chat path. Use the existing catalog, rules, recorded curator and local card facts for both paths.                                                        |

### Turn flow

```mermaid
flowchart TD
    A[Parent message] --> B{Server mode}
    B -->|Live development| C[One structured model request]
    B -->|Offline| D[Direct answer or recorded observation]
    C --> E[Validate intent and supporting text]
    D --> E
    E -->|Stale| F[Discard]
    E -->|Question| G[Answer from current card or clarify]
    E -->|Edit| H[Commit once]
    I[Form or current action] --> H
    H --> J{Ready and changed?}
    J -->|No| K[Keep prior results and clarify if needed]
    J -->|Yes| L[Evaluate once and rank three groups]
    L --> M[Show cards and one useful next step]
```

## 3. Conversation rules

### Ask only what changes the next step

- Require occasion, one exact local date and one resolved area. Ask for all missing essentials together. Accept an answer to just one. Keep the other fields and revise the question. Typed replies, a button and the corresponding editor must have the same effect.
- Resolve dates against the injected Bonn clock. In the demo, today is Thursday 1 April 2027. “Tomorrow” means 2 April and “this Sunday” means 4 April. Show the resolved date before the search. Clarify a missing year when the intended date is unclear, ambiguous numeric dates, impossible days, “next weekend” and multiple alternatives. Do not choose a weekend day for the parent. When rescheduling, apply a clear replacement once. Confirm inferred dates in an editable badge. For a day and month without a year, take the next valid occurrence and confirm if it is more than 183 days away. Use Monday as the start of next week. Interpret “the next day” and “one week later” relative to the selected date, falling back to today. Live chat uses the current Bonn date.
- Live and recorded interpretation return one `children` total, including the birthday child, invited friends and attending siblings. Validate the evidence before applying the total unchanged. A birthday child with three friends and a younger sister gives five. A birthday invitation for five friends plus the birthday child gives six. “Five children in total” gives five. A hosted group activity does not imply a birthday child. “Just our child and both of us” gives one child and two adults. Preserve zero adults. Never guess a definite count from “six or seven” or infer two adults from “parents”. Keep tentative numbers in the conversation and offer the count editor without blocking.
- A correction changes only the stated values. Treat “actually, eight children” as a new total. If the count conflicts with individual ages, show the conflict and offer the existing children editor or a typed correction. Do not truncate a list, invent ages or quietly remove age information. Preserve an inclusive age range if the count changes.
- For an ambiguous replacement of a previously valid destination or date, keep the old results visibly tied to their old criteria. Ask for the replacement and hold a new search until that essential is resolved or the parent cancels the proposed change. Never apply the new wishes to an obsolete destination silently.

### Birthday age and group context

- Add optional `birthdayChildAge` in the children editor and chat. “Turning eight” means eight at the celebration. Do not ask for a birth date or infer a guest list. Label it **Turning 8**, distinct from **Ages 7–10**. Clear it if the occasion changes away from birthday.
- Reuse the existing group age range or complete list. A list includes the birthday child exactly once. If ages explicitly describe guests only, include the known birthday age once when forming the full range or list. If the meaning is ambiguous, ask who the range covers, use only unambiguous facts and keep discovery available. Never infer everyone’s ages from one child.
- Apply published admission bounds to every known participant, including the birthday child. An unknown guest age cannot justify a group-fit claim. For advisory guidance use the existing directional age function. Average birthday and group fit equally when both are known, otherwise use the one available. Count age once within weight 20. Skip it when guidance or usable ages are absent.
- Treat volunteered `groupComposition` (all girls, all boys, mixed) as optional, removable page-memory context. Do not ask for it, infer it from pronouns or use it to predict interests. It can inform a neutral question such as “What does the group enjoy doing together?” Keep it out of search, embedding inputs, curator context, evidence, telemetry and enquiries. A change to this context alone must leave ranks, prices and cursors unchanged.

### Wishes and requirements

- Use Nice to have unless the parent expresses a stronger preference. “Especially important” raises influence. Reserve Must have for supported non-food conditions. A repeated mention alone cannot downgrade an existing requirement. Distinguish “remove that requirement” from “remove the preference”. Clarify ambiguous references.
- Food is always a wish, including catering. Map strong or mandatory phrasing to Important. Remove Must have from food and priority editors. Never pause, exclude, demote into a separate group or invite widening solely for food. Preserve general food separately from drinks, cake and catering. A specific meal or snack choice replaces the general wish. “Cake is enough” clears the general or meal request and keeps cake. Do not clear independently stated drinks or catering.
- Preserve EUR cents and distinguish total, per child and per participant. “Around” sets a target and “at most” sets a maximum. A short amount can reuse an explicit basis from the current budget question or unchanged budget. Otherwise ask for the basis. Keep the amount and strength while asking “For everyone, per child, or per person?” A reply of “per child” completes the original edit.
- Support canonical interests and editable activity descriptions. Use the existing interest list and semantic search fallback. Do not translate an arbitrary phrase into a required tag. Keep adult plans separate from supervising headcounts. Reuse exact or one-sided time and duration windows and their existing importance rules.
- An unclear optional wish never blocks. Preserve existing values while offering a correction. For an unclear binding non-food condition, such as a maximum without a basis, contradictory required times or a strict distance the product cannot enforce, pause new results. Explain supported choices and allow explicit withdrawal. A clear condition with missing venue evidence goes to evaluation.
- Recognize negative and tentative statements. “No climbing” cannot add a climbing interest. Remove an existing positive wish when explicitly withdrawn. Explain unsupported exclusions honestly. “Something cheaper” can open budget choices using visible price facts. Never invent a cap or claim a filter is active.
- When several issues coexist, ask for missing essentials together and list any unresolved must-haves. Give one focused follow-up at a time. Accept a reply that resolves several. Skip questions answered by manual edits. Keep the remaining issues visible and actionable without forcing a restart.

### Area and result context

- Resolve the stated destination over a home, school or meeting place. “Bonn center” means Bonn-Zentrum. Preserve ZIP strings and use the configured default radius. Show ambiguity choices with their parent areas. For an unsupported ZIP, two candidate areas or a strict custom distance, explain coverage and offer valid alternatives. Never substitute Bonn automatically.
- “In Beuel” leaves verbal location preference unspecified, “preferably Beuel” sets preferred, and “only Beuel” sets required. A manually selected district or ZIP remains preferred under ADR-029. A factual correction to a different area clears old location intent unless restated. Keep an explicit “only” when resolving its place ambiguity. Do not reintroduce a scope dropdown.
- Use the existing server-provided invitation and count. A clear request to widen, decline or return uses the same actions as the buttons. Recheck the latest `wideningTarget` and saved origin at commit time. Never use a target supplied by an interpreter. A bare “yes” is valid only for a single active yes/no question. A stale invitation, a required area, a city search or several possible actions cannot authorize widening. A decline leaves the search and cursor intact. A return preserves all newer non-location changes.
- Offer at most one dismissible suggestion near the composer. Prefer a useful clarification, then a trade-off, then an optional refinement. For example, show **Add adult count** only when it can clarify estimates. Never repeat a dismissed suggestion for the same results or promise unsupported savings.

## 4. Catalog, search and interaction contracts

### Default synthetic catalog

Add at least 12 distinct offers across the existing Bonn venues in `database/fixtures/bonn.json`. Keep the original offers and stable IDs. Give each new offer a specific title, applicable occasions, schedule inside opening hours, duration, capacity, admission, supervision, prices, source and current evidence. Include both birthday and hosted group activity when supported. These are synthetic design examples.

| Activity                    | Children | Illustrative terms                                                 |
| --------------------------- | -------: | ------------------------------------------------------------------ |
| Family pottery session      |      1–5 | €25 per child and €5 per adult                                     |
| Parent and child baking     |      1–4 | €55 package for one child and two adults, €12 per additional child |
| Family planetarium          |      1–5 | €15 per attendee                                                   |
| Nature discovery walk       |      1–8 | €12 per child, accompanying adults free                            |
| Creative birthday workshop  |      3–8 | €95 package                                                        |
| Small robotics workshop     |      2–6 | €28 per child                                                      |
| Preschool craft activity    |      1–6 | €18 per child                                                      |
| Teenage climbing experience |      2–8 | €24 per attendee                                                   |
| Family rhythm session       |      1–5 | One accompanying adult included                                    |
| Mini garden trail           |      1–5 | Free with an accompanying adult                                    |
| Puzzle workshop             |      2–5 | Three billable places minimum                                      |
| Family printmaking          |      1–5 | Separate adult and child rates                                     |

Include real variation in Friday and weekend start times, family participation, adult fees and item-level food permissions. Add dedicated `ageGuidance` evidence for the new offers and contrasting existing offers. Keep at least three distinct venues compatible with one eight-year-old and two adults on Sunday 18 April 2027, including the first three examples. Confirm useful choices for three and five children on that date. Do not misrepresent a group-only package as a family session. Recompute affected fixture counts and expected pages. Reuse unchanged venue descriptions and vectors.

### Search decisions and presentation

Evaluate once per offering in the selected area. Preserve the existing exclusion reasons. Apply the first applicable rule below.

| Decision            | Behavior                                                                                                                                                                                                                                                         |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Infeasible          | Exclude inactive, incompatible, out-of-area or unavailable-on-the-day offers and proven violations of published admission, attendance, capacity or supervision. A minimum billable quantity only affects price.                                                  |
| Other options       | Place an otherwise viable offer here when it misses an explicit maximum, required start, duration, activity or adult arrangement. Show the conflict and any additional unresolved checks on the same card. A missing interest tag alone cannot prove a conflict. |
| Worth checking      | Retain `needsConfirmation` for unresolved feasibility or non-food requirements, including uncertain affordability under a cap. Say what the parent or venue can clarify.                                                                                         |
| Recommended for you | Rank remaining choices by the existing weighted fit. Show ordinary compromises directly. A published slot still needs booking confirmation.                                                                                                                      |

- Keep the existing weights of 30 for activity, 20 each for age and budget and 10 each for food, adult wishes and timing. Never score group composition. Display known food facts by item, for example “Cake welcome · Outside meals prohibited”. An unknown policy is neutral. Carry relevant unanswered policy questions to Phase 08. Never infer permission, catering or a ban from missing evidence.
- Keep unconditional fees in the estimate. A food wish alone never orders a service. Display applicable conditional charges separately, including a cake fee or a catering rate. Apply an extra to the total only when its trigger is established. An unknown unavoidable charge keeps the total open. Review the current `whenRequired` price tests so a change of strength neither invents nor hides a fee.
- “Around €250” keeps a €252 workshop in the ordinary ranking with “€2 above target”. Under “maximum €250”, show it only in Other options with “€2 above your maximum”. For an open total with a proven excess, say “At least €X above your maximum”. Never claim an exact excess from an unknown price.
- Extend `POST /api/search` with `alternatives`, `alternativeOfferingCount` and per-card `unmetCriteria` using criterion, evidence, requested and actual values and excess cents or minutes where known. Preserve existing arrays and their meanings. Normalize legacy required food inputs to Important at all entry points. Keep optional additions readable by existing clients.
- Sort alternatives by fewest proven conflicts, then smaller relative overruns, then existing suitability and diversity. Use the existing budget and time curves to compare the size of misses. Treat a categorical miss as a full miss. Never trade a real capacity violation for a better score. Use distinct recommended venues only for widening and the three featured choices.
- Return up to five recommendations, three uncertain options and three alternatives per page. Reuse the same query, scoring pass, hydration and cursor. Include all three ordered ID lists in the cursor fingerprint and advance the ranking version. No repeated curation or duplicate offering across groups or pages. Keep the existing restart behavior for stale cursors.
- Open Other options automatically below three distinct recommended venues. Otherwise offer the expandable section with its count. When only uncertain choices remain, lead with “Activities worth checking” and the reason. When only alternatives remain, lead with their compromises. When all three groups are empty, explain supported limiting reasons and suggest relevant actions. Never urge a parent to misstate attendance.

### Mobile behavior

Keep the existing illustrations and chronological conversation. Allow up to two rows of editable, removable badges above the composer. Fit whole badges to available width, reserve an overflow button opening all preferences, preserve order and reveal changed values. Collapse to one row when the keyboard substantially reduces space. Ensure the current clarification stays reachable.

Keep three previews visible in the ordinary 375 × 720 result state with the keyboard closed. Lead with the activity, prominent price and one short reason related to the actual wishes. Show decisive conflicts on the preview and make all facts, charges and sources available in details. Never hide a material warning to fit the layout. Preserve reading position on refresh and Show more. Use a subtle updating indicator and concise acknowledgements. Offer **Restore previous preferences** for the most recent chat edit only when it replaces or removes at least two established criteria. Restore the complete prior draft, pending questions, estimates, context and location history together. Refresh once when ready.

### One planning request

Keep `POST /api/plan` stateless. The app already owns the conversation and the latest applied search. Preserve the 2,000-character limit, strict parsing and existing response fields. Do not send prior messages, raw cards or the entire catalog.

| Boundary                      | Proposed contract                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Request                       | Preserve `message`, `criteria`, `revision`, `pendingQuestion` and `hasCurrentResults`. Use the optional `conversationVersion: 2` discriminator only to protect the old strict response parser. Include available action IDs, current revision and bounded reference context for the applied display. Keep optional group context separate from search criteria.                                                                                        |
| Interpretation inside the API | A small validated observation contains stated values or clear operations, explicit strength cues, ambiguous values and any requested action. Tie each edit to a supporting part of this message or an unambiguous active choice. Validate numbers, negation, supported fields and strength changes. Reject contradictory or unsupported edits. The interpreter cannot supply a resolved place ID, catalog claim, display copy or permission to search. |
| Reply                         | Preserve `revision`, `outcome`, `reply`, `patch`, optional `place`, `pendingQuestion` and `searchRequested`. Distinguish discovery, refinement, clarification, factual questions and area actions. A question may return a field and display reference for the browser to answer. For ZIPs expose the existing `X-Default-Postal-Radius-Km` header and show the scope before search.                                                                   |
| Patch                         | Cover all editable `EventDraft` fields, including location intent, adult plans, activity description, time and duration. Omission preserves the value. Explicit null clears a nullable value. Use a complete merged list or object for interests and food, including removals. Never run default-filling draft parsing on a sparse patch. Validate the entire merged draft on both sides.                                                              |
| Pending state                 | Keep one bounded structure with missing essentials, unresolved requirements keyed by field, a single active question with typed choices, known parts such as an amount and strength, and intent to resume. Derive which issues block from their kinds. Keep unresolved proposals outside `EventDraft`. Bound place choices by the existing lookup limit. Never retain a transcript in this structure.                                                  |
| Compatibility                 | Accept the current unversioned Phase 06 payload, including `essentials` and `groupBudget`, and return responses its strict parser can consume. Use one interpreter. If an old client cannot represent a follow-up, leave its draft unchanged and offer manual correction without search. Test old transcripts against the original schema.                                                                                                             |

Keep one editable draft, one pending clarification structure, the applied search snapshot and chronological turns. Derive readiness, missing essentials and stale status from these. Hold unconfirmed values outside validated criteria. Store no family sessions. The only new table tracks aggregate [provider usage](07-live-interpretation-trial.md#4-usage-and-cost-controls).

### One decision to search

| State after a committed action                                                       | Required behavior                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Missing or contested essential, or unresolved binding non-food condition             | Save independent edits. Show one actionable question. Keep previous cards and details visible with a previous-results label and their applied criteria. Block new searches, result retries, widening and pagination while paused. Discard late responses.                                                                       |
| Optional clarification pending                                                       | Search if ready and changed. Preserve the question and any known details across search, pagination and unrelated edits. Omit the unconfirmed proposal from the applied summary.                                                                                                                                                 |
| Last blocker resolved or explicitly withdrawn                                        | Revalidate all remaining issues. Submit the latest full criteria once if there is no usable snapshot for them. If cancellation restores the same criteria and applied revision, show that snapshot and cursor without a call. A changed revision requires a fresh first page because cursors are bound to the applied revision. |
| Same criteria, duplicate message, dismissal, editor cancellation or unsupported turn | No automatic search. No new draft revision for a no-op. A parent can explicitly retry a failed operation. A message retry reuses its turn and is valid only in the same context. Unsupported input offers an editor, while a transport error also offers Retry.                                                                 |
| Fresh result available                                                               | Keep one interactive collection. Show the applied criteria. Keep previous searches as summaries. Bind every suggestion, cursor and pending yes/no answer to its current context.                                                                                                                                                |

- Reuse the Angular draft, applied request, result, abort controller and undo. Centralize the commit decision for messages, quick choices and manual edits. Compare normalized values including strengths and area intent, independent of object key order. Preserve order where meaningful. One compound turn produces at most one revision and one initial search. A suggested action must never also trigger a second submission via `searchRequested`.
- Guard chat, search, place lookup and paging with request identity plus the relevant revision and question identity. A committed edit, accepted action, new blocking question or reset invalidates superseded work even when criteria are unchanged. Keep a pending editor's unsaved values isolated. A late reply cannot overwrite a manual save, dismiss a newer question or reopen a closed sheet.
- Resolve “the second one” against current displayed order and explicit names against loaded cards. Ask which activity if ambiguous or stale. For “Do they allow cake?” answer from the matching card's policy and evidence or say the venue should confirm. A question never adds a wish or submits a search. No extra venue or generation request. For mixed questions and edits, answer against the referenced snapshot and commit valid edits once.
- For manual resolution, show which requirement is being edited. Saving an unrelated field or closing the dialog keeps the hold. Accept only an explicit valid answer, reclassification or withdrawal. A failed interpretation cannot clear an existing hold. A parent can always finish manually or reset. Reset also clears previous results, pending choices, retry data and the return area.
- An ordinary typed turn uses at most one planning request and zero or one initial search. Resolve a destination inside planning against the existing lookup, without a second browser round trip. Buttons and form changes need no interpretation. Use current card facts and limiting reasons for suggestions. Preserve the Phase 05 query embedding and curator limits, including no repeat curation on pagination.

### Implementation files

| Files                                                                                                                 | Work                                                                                                                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `database/fixtures/bonn.json`, catalog tests                                                                          | Add family offers and evidence, validate load and repeatability, and update expected totals and search baselines.                                                                                                                        |
| `packages/shared/src/{criteria,eligibility,pricing,search,planning,health}.ts`                                        | Add birthday age, advisory food normalization, alternative reasons and counts, planning context and safe mode reporting. Reuse typed places, admission and price logic.                                                                  |
| `apps/api/src/search/{index,rank,catalog}.ts`                                                                         | Partition and rank three collections, retain reason details, hydrate visible cards and version cursors. Keep the existing recorded curator limited to recommendations.                                                                   |
| `apps/api/src/planning.ts`, new `planning/recordings.ts` and `planning/live.ts`, `app.ts`, `server.ts`                | Validate observations, merge edits, inject the demo clock, look up the actual destination, return safe outcomes. See the [integration spec](07-live-interpretation-trial.md) for configuration, launcher, usage migration and telemetry. |
| `apps/web/src/app/` planner, app, editor, cards, templates, content and search client, plus `apps/web/src/styles.css` | Render mode, questions, two badge lines, resilient refresh, factual replies, alternatives and undo. Reuse native sheets and card facts.                                                                                                  |
| `tests/unit/`, `tests/integration/`, `tests/evaluations/`, `tests/e2e/`, `tests/benchmark/`, root `package.json`      | Cover search, contract and UI regressions, mode isolation, offline and separate live evaluation.                                                                                                                                         |
| README, roadmap, product, architecture, decisions, MVP and both Phase 07 plans                                        | Record implementation, commands, actual verification evidence, limitations and deviations after approval.                                                                                                                                |

## 5. Offline conversations and regressions

Retain the original 30 distinct multi-turn cases with revised policy expectations and add cases 31–38. Use the synthetic Bonn catalog, Sunday 18 April 2027 for a normal birthday and the fixed clock above. Keep recordings separate from independently authored expected states. Never key a response on case ID, previous full transcript or expected answer.

| ID  | Scenario and follow-up                                                       | Observable outcome                                                                                                      |
| --- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 01  | Sample daughter plus five friends, then Bonn and date                        | Six with an explanation, ages 7–10, food and cake. Both missing essentials asked together. One search after the answer. |
| 02  | Five children in total, then actually eight                                  | Five includes the host. Change only the count to eight.                                                                 |
| 03  | Hosted group activity, then “five children”                                  | Five, no birthday child added. Occasion stays a group activity.                                                         |
| 04  | Unsure whether five includes the host, then confirm six                      | Count stays open during exploration. An explicit total resolves it.                                                     |
| 05  | Three individual ages, then change total to four, then supply four ages      | Flag the conflict, preserve the original valid group until reconciled and never invent a fourth age.                    |
| 06  | Live in Beuel, celebrate in Bonn center, then change to Godesberg            | Resolve Bonn-Zentrum first, then Bad Godesberg. No city fallback.                                                       |
| 07  | “Only Demo quarter”, then choose Beuel                                       | Offer the two alias matches. Preserve required location, suppress widening.                                             |
| 08  | Unknown ZIP “01234”, then “53225”                                            | Keep the zero. No fallback search. Show the configured ZIP radius before searching once.                                |
| 09  | “Only within 5 km of Beuel”, then accept district coverage                   | Explain that custom limits are unsupported and wait for consent. No 5 km claim.                                         |
| 10  | “In Beuel”, then “preferably Beuel”, then “only Beuel”                       | Unspecified, preferred and required remain distinct. Invitations follow actual counts and intent.                       |
| 11  | Birthday tomorrow, then “this Sunday”                                        | Display 2 April then 4 April using the Bonn clock, even across a browser timezone change.                               |
| 12  | “Next weekend”, then exact date                                              | Ask for one day. Search only after a date is supplied.                                                                  |
| 13  | Replace a valid date with “31 April”, then cancel                            | No new search using the old date. Restore the earlier results and page position.                                        |
| 14  | Ambiguous “04/05”, then “4 May 2027”                                         | Ask for the actual day. Show 4 May without guessing a locale.                                                           |
| 15  | Prefer 11 am for two hours, then insist on exactly 11 am                     | Exact start becomes mandatory. Duration remains a wish.                                                                 |
| 16  | Bring food and cake, then “cake is enough”                                   | General wish plus cake can search immediately. Keep only cake from those wishes.                                        |
| 17  | “We must bring food”, add four adults, then specify snacks and cake          | Search immediately when ready. Food is Important. No blocking question. Preserve four adults.                           |
| 18  | Ask to bring snacks, then inspect one known prohibition and one unknown      | Show the prohibition. Keep the unknown for enquiry. Both remain discoverable without a separate food group.             |
| 19  | “Maximum €35.50”, then “per child”, then clear                               | Pause for basis, then enforce 3,550 cents per child. Removal restores uncapped results.                                 |
| 20  | Group budget prompt, “around €250”, four adults, then maximum €250           | Use total basis. Clay Studio costs €252. Move it to Other options with €2 excess for the maximum.                       |
| 21  | Painting, then especially important, then add climbing                       | Keep Important painting exactly once and add a separate softer interest.                                                |
| 22  | “Make a keepsake”, then edit that phrase                                     | Editable activity text, no invented hard tag. Structured results remain usable with a missing vector.                   |
| 23  | No adults, then two adults who would like to stay separately                 | Preserve zero before correction. Adult arrangement only appears after explicit input.                                   |
| 24  | Prefer Beuel, accept widening, add a budget, return                          | The original area and preference return. The budget survives.                                                           |
| 25  | Decline a widening question, then “yes” after an unrelated edit              | No accidental expansion or reuse of the declined invitation.                                                            |
| 26  | Repeat an unchanged preference and submit the same answer twice              | No duplicate badge, refresh or stale action.                                                                            |
| 27  | Change the group manually while an older reply is delayed, then continue     | Discard the late reply. The next turn uses the manual total.                                                            |
| 28  | Add meals, drinks and catering, then remove only drinks                      | Preserve independent wishes, strengths and other fields.                                                                |
| 29  | Unmapped message, then a supported turn fails, retry fails, finish manually  | Honest recovery, unchanged draft on failure, one working manual search.                                                 |
| 30  | Unclear budget cap and conflicting required times, resolve one, then reset   | Both issues block. Clearing one never releases the other. Reset clears all state and a fresh plan works.                |
| 31  | Turning eight, just our child and two adults, then ask for the pottery total | One child, three or more distinct recommendations and €35 for family pottery. No search for the factual question.       |
| 32  | Add group ages 7–10, then correct birthday age from eight to nine            | Recalculate the shared age dimension without changing the group or double counting participants.                        |
| 33  | Same group and interests, vary or clear volunteered composition              | Equivalent criteria, results, estimates and order. No inferred activity or reload.                                      |
| 34  | “Six or seven”, then confirm five children, then three                       | No fabricated count. Real small-group offers for both confirmed totals.                                                 |
| 35  | “We did pottery last year”, then “remove painting”                           | No invented preference, unsupported exclusion or unrelated removal.                                                     |
| 36  | “Does the second one allow cake?”, then use an ambiguous name                | Answer with existing facts, clarify ambiguity, never edit criteria or invent a policy.                                  |
| 37  | Request a required start the offer misses, then relax the time               | Show the actual start in Other options. Restore the offer to normal ranking after the change.                           |
| 38  | Change attendance, activity and budget together, then undo                   | One search for the edit. Undo restores the previous values and refreshes once.                                          |

## 6. Implementation and verification

### Independently testable milestones

Run the named checks after each milestone. Record the revision, commands, results, limitations and any changes of approach here during implementation.

| Milestone                      | Work and exit evidence                                                                                                                                                                                    |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 7.1 · Catalog diversity        | Load at least 12 additional offers and age evidence twice. Verify consistent IDs, independent pricing, existing descriptions and group sizes 1, 3, 5 and 6.                                               |
| 7.2 · Flexible recommendations | Test age fit, advisory food, conditional fees, hard feasibility, alternatives, ranking, counts, widening and cursor restart using unit and real catalog integration tests.                                |
| 7.3 · Conversation contracts   | Test observations, sparse edits, old requests, clock, place resolution, factual questions, negative intent, recording failures and one search decision.                                                   |
| 7.4 · Live integration         | Wire the real interpreter, mode selection, usage migration, limits and failure recovery. Complete isolated tests and a configured real-model smoke test. Record any unavailable live check as unverified. |
| 7.5 · Conversational UI        | Exercise two badge rows, mixed chat and form edits, old cards during a pause, accessible controls, alternatives, scroll retention and undo with Playwright.                                               |
| 7.6 · Evaluation               | Run all 38 offline conversations twice. Separately run the 30 unseen live scenarios twice under the [live verification protocol](07-live-interpretation-trial.md#5-verification).                         |
| 7.7 · Verification             | Run all applicable suites and benchmarks. Document results, configuration, limitations and deviations. Stop before Phase 08.                                                                              |

### How to test

- **Contract and service tests.** Include unsupported or mixed messages, malformed observations, fabricated amounts, wrong strength, missing supporting text, overlong input, ambiguous “yes”, negated instructions and invalid action IDs. Test dates at local midnight and a clock change, zero and fractional prices, and a non-default ZIP radius. Check stale or mismatched location metadata. Return safe errors without echoing input.
- **Conversation runner.** Use Vitest, Fastify injection, `withCatalog` from `tests/integration/catalog-db.ts` and the real search route. Load the isolated catalog once per suite and start each conversation with fresh client state. Exercise the same pure transition functions used by Angular. Assert expected changed and preserved values, active issues, actions, search count, applied criteria and relevant result IDs or price facts after **each** turn. Assert key reply meaning independently of the recordings. A screenshot or final transcript alone cannot pass a case.
- **Browser tests.** Exercise the primary journey, initial and mid-search holds, simultaneous blockers, explicit withdrawal, switching to manual resolution, stale chat and page responses, cancellation, retry and reset. Test held requests with an earlier page open. Verify no cards from a late response. Check desktop, 375 px mobile and 320 px reflow, keyboard and screen-reader labels, status announcements, focus, Enter, Escape, outside dismissal and preserved reading position. Retain the compact three-card preview.
- **Privacy and performance.** Use the existing telemetry test pattern in `tests/integration/geography-telemetry.test.ts`. Track bounded outcomes, clarification kinds, aborted work and elapsed times through the current spans. Check redaction on success, bad input, error and cancellation. No message, ages, place, activity text, budget, token or draft in logs, traces, metrics or diagnostics. Verify continued operation with a failed exporter. Block external provider access in tests. Use monotonic time for latency, independent of the demo clock.

### Acceptance checklist

- [x] All 38 offline cases pass twice. Phase 06 input examples work with revised food and cap behavior. The form works with planning unavailable.
- [ ] Live integration passes its separate quality, isolation and latency checks.
- [x] Three essentials suffice. No food wish interrupts search or changes result group. Ambiguous binding non-food criteria pause new results while previous details remain readable. A proven venue violation is never returned, even as an alternative.
- [ ] Typed and manual outcomes agree for equivalent edits, allowing the intentional difference between a plain chat place and a picker selection. No unrequested widening, lost requirement, invented answer, duplicate submission or stale overwrite.
- [x] The offline demo and ordinary tests use zero paid requests and zero external provider traffic. At most one interpretation per typed turn, none for direct edits or buttons, and at most one initial search per committed change. Keep [M10](../MVP.md#release-checks) limits on other providers.
- [x] Run `npm.cmd run build`, `npm.cmd test`, `npm.cmd run test:integration`, `npm.cmd run test:evaluations`, `npm.cmd run test:e2e` and `npm.cmd run benchmark:search`. Verify database search p95 below 500 ms over 10,000 offers. Report failed and skipped checks.
- [x] On desktop and mobile target p95 below 100 ms for local edits and below two seconds from the last recorded answer to first visible cards. Use one warm-up and at least ten measured runs per viewport. Report hardware, sample size and timings.

### Risks, assumptions and exclusions

Treat the new fixture rates, equal split of age guidance and three-venue threshold as proposed defaults. Test both sparse and dense areas. Missing evidence can overwhelm recommendations, so check uncertain-only, alternative-only and empty responses separately. Inspect the UI with adults using fictional examples. Record any usability checks that remain open. The offline suite proves workflow behavior. Live language quality requires the independent evaluation.

Keep English, a synthetic Bonn catalog, EUR, Europe/Berlin, one exact date, one area and page-memory planning. Defer flexible dates, attendance-range calculations, negative ranking rules, live embeddings and curation, saved plans, pins, maps, full comparisons, enquiry generation, discovery jobs, booking, payments and production use.

## Implementation record

2026-12-21 · Working tree based on `5987ee6`. Approved for Phase 07 only. No new package, SDK or framework was needed.

| Milestone | Evidence                                                                                                                                                                                                                                                  |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 7.1       | Fixture loader replay covers 9 places, 22 venues, 45 offers, 28 sources and 199 evidence records. The family replay checks at least three eligible venues and a €35 pottery session.                                                                      |
| 7.2       | Unit and catalog checks cover birthday age, attendance, advisory food, pricing and alternatives. Search uses the existing ranking pass, an additional ordered result group and versioned cursors. Cards distinguish budget excess and timing differences. |
| 7.3       | Recorded and live interpretation use shared observations, server-side merging, local place resolution and sparse changes to the draft. The browser resolves factual questions from the displayed cards.                                                   |
| 7.4       | Migration 0004 and fake transport tested against PostgreSQL. [Live verification remains open](07-live-interpretation-trial.md#implementation-record--2026-12-21).                                                                                         |
| 7.5       | Desktop and mobile Playwright journeys cover chat, form controls, cancellation, stale responses, held edits, budget clarification and resuming search. Mobile screenshot reviewed at 375 px with three complete previews and two badge rows.              |
| 7.6       | Two successful runs of the 38 offline scenarios. Each run uses one Vitest test iterating independent cases with real planning and search routes. Live passes outstanding.                                                                                 |
| 7.7       | Build, local regression suites and performance checks below. No work on Phase 08.                                                                                                                                                                         |

### Local verification

Windows · Intel Core i7-8700 · 16 GB RAM · Node 24.19.0 · local PostgreSQL test catalog.

- `npm.cmd run build` passed. Angular build and browser checks needed access outside the restricted sandbox. Excluded the shared workspace package from development prebundling after stale contracts affected browser checks.
- `npm.cmd test` passed 86 tests. `npm.cmd run test:integration -- --maxWorkers=2 --testTimeout=25000` passed 26. `npm.cmd run test:evaluations` passed twice.
- `npm.cmd run test:e2e -- --timeout=25000` passed 20 checks across desktop and mobile. After one warm-up and ten measurements each, desktop p95 was 34.3 ms for edits and 66.7 ms from recorded submission to cards. Mobile measured 34.5 ms and 65.5 ms respectively.
- `npm.cmd run benchmark:search` used 10,000 offers, two warm-ups and 20 measurements per scenario. Database p95 in execution order was 195, 209, 199, 236, 211, 212 and 5 ms. All below the 500 ms target.

### Deviations and remaining checks

- The recorded interpreter covers scripted inputs. Mixed question/edit or action/edit turns ask the parent to split the request. An ambiguous non-food requirement can pause replacement results. Food stays advisory. The compact recorded-mode header reads “Recorded chat · Demo”.
- Browser state transitions remain in the Angular planner. The offline runner checks selected turn-level fields and search decisions, with targeted assertions on price and results. The browser suite separately exercises interactions. These checks do not exhaust every manual/typed pairing, accessibility scenario, trace redaction path or race in the proposed matrix. No parent usability study was performed.
- No live provider credentials or approved rates and spending limits were configured. No paid calls were made. The smoke check and both live passes remain unverified. Keep the live acceptance gate open.

## Review follow-up

After the planner responds, show missing essentials as “+ Occasion”, “+ Event date” and “+ Event location” rows in the chat review table. Keep missing controls out of the footer and hide them while interpretation is pending. Manual planning shows missing rows immediately after a saved edit. Use the same editable badge with an integrated × for estimates and saved criteria, with Confirm in a separate column for estimates. Keep group context out of the visible controls. Keep badge removal Undo above the composer for eight seconds. Exclude initial extraction, additions, estimate actions, manual edits and single corrections from chat restoration. Widening retains its own Back action. Confirm Reset when there are two or more saved criteria, results or an enquiry.

Keep tentative estimates separate from the validated draft. For a child turning 11, three classmates and a seven-year-old sibling, offer five children and ages 7–11 for review. Explain the count and keep a supported total even if an age list is incomplete. Use the Bonn calendar to propose a weekday and date for relative week expressions. Allow editing, confirming or removing estimates. Wait for a confirmed date before searching and use only confirmed criteria. Cover recorded and simulated live responses plus mobile and desktop edits and search counts.

### Follow-up refinements

Use saved preferences as context only. A rejected repetition of a saved fact without evidence of a change in the current message must not trigger another question or pause a valid refinement. Preserve genuine conflicts and pending clarifications. If a date is being reviewed, accept a location without prompting for a second date or searching before confirmation. In the five-child Bonn birthday example, “she likes to solve problems” adds the preferred interest “puzzles”. Verify that only this interest changes, one search runs and Puzzle workshop ranks first in the Friday fixture.
