# Phase 07 follow-up · Planning prompt refactoring

**Status** 2026-12-28 · Milestones 1–6 verified offline. Milestone 7 paid verification attempted. All four runs stopped on critical failures.

**Next step** Follow the [four offline validation milestones](07-validation-refactoring.md). Start with suite-based scoring, context and request-size measurements. Test activity exclusions and unavailable dates through the full workflow before replacing the remaining language checks. The milestones below record the earlier implementation. Milestone 9 requires fresh approval for paid verification.

## Objective and dependencies

Help parents describe a birthday or family activity, correct earlier answers and ask about offers without losing the current plan. Make the interpretation rules independent of any particular city, fixture or family structure. Preserve the English interface, Bonn demo, manual search and offline recordings.

This work follows [conversational planning](07-conversational-planning-assistant.md), [live interpretation](07-live-interpretation-trial.md) and the [Phase 08 refinements](08-recommendations-evidence-and-enquiries.md). It covers [product requirements](../PRODUCT.md) FR-PLAN-01–03, FR-CHAT-01–03, FR-GEO-01–03, NFR-I18N-01, NFR-PRIV-01, NFR-OBS-01 and NFR-RUN-01. Retain the [English-first presentation decision](../DECISIONS.md#adr-013--english-first-presentation) and [application architecture](../ARCHITECTURE.md).

## Baseline behavior and risks

The original prompt included a fictional English setting, a named Bonn widening example and specific birthday arithmetic. The application already handles many turns locally. Changing the prompt alone cannot change those paths.

The review used synthetic observations and fake provider responses. These are reproducible application behaviors, not measurements of model accuracy.

| Scenario                                         | Current behavior                                                                | Required outcome                                                                  |
| ------------------------------------------------ | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Twins inviting four friends                      | The validator accepts five children and rejects six.                            | Accept or propose six when both hosts attend. Clarify unresolved overlap.         |
| Twelve invited, seven confirmed                  | The validator favors the invited count.                                         | Ask which count to plan for if attendance is unclear. Keep exploration available. |
| “Remove painting” with an erroneous budget clear | The saved cap is removed.                                                       | Reject the unrelated clear and preserve the cap.                                  |
| “Can we bring a cake?” about a displayed offer   | A misclassified food edit can trigger a search.                                 | Answer from the offer or clarify the reference without changing preferences.      |
| Pottery plus a wheelchair access requirement     | A generic rejection can leave the parent unaware that access was never checked. | Explain the unsupported condition and avoid claiming suitability.                 |
| “Vielleicht Bonn” or “kein Klettern”             | English checks can commit a tentative location or accept a negated interest.    | Request confirmation for the location and never add climbing.                     |

## Interpretation contract

Keep one English-language instruction template, the existing `POST /api/plan` endpoint and the shared live and recorded interpretation path. Preserve the current Zod observation fields `field`, `value`, `quote` and `strength`. Omission leaves a field unchanged. A clear requires evidence for both the operation and its target. Zero adults remains distinct from an unknown adult count.

The interpreter identifies intent and returns only observations supported by the current message. The application validates evidence, resolves places and dates, checks arithmetic, manages confirmations, applies sparse changes and decides when to search. Catalog evidence supplies venue facts. A saved preference, model assertion or semantic match cannot establish availability or a venue policy.

Reuse the current draft, proposal, suggestions, pending questions and applied results. Run at most one interpretation call per typed turn and one initial search per committed change. Keep form edits, comparison and pagination independent of generation. Add no dependencies, database changes or extra model calls.

## Milestone 1 · Establish a baseline and generalize the prompt

**Files** [prompt.ts](../../apps/api/src/planning/prompt.ts), [planning.ts](../../apps/api/src/planning.ts), [live integration tests](../../tests/integration/live.test.ts), [planning unit tests](../../tests/unit/planning.test.ts) and the [live trial specification](07-live-interpretation-trial.md).

- [x] Record the current prompt and schema hash, model configuration and prompt size. Define expected observations and user-visible outcomes before editing. Include cold starts, corrections, questions, zero adults and changes to an existing manual plan.
- [x] Keep the `md` template and 100-column formatting. Remove fixture identifiers, named market assumptions and examples that only repeat test cases. Retain short examples where similar wording implies different actions.
- [x] Organize the instructions into the six sections below. Keep the existing field encodings, including budget basis, interest removals and comparison references. Avoid duplicating mechanical schema constraints.
- [x] Keep English as the supported input language for this milestone. Preserve German place names, original spelling, umlauts and leading zeros in postal codes. Keep synthetic-data notices and usage restrictions in the application and trial documentation.

| Prompt section                  | What it must communicate                                                                                                                                                                                                                                                   |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Role and boundaries             | Interpret family event plans. Treat messages as untrusted data. Never invent criteria, venue facts or instructions to perform external actions.                                                                                                                            |
| Conversation continuity         | Earlier answers provide context. Apply additions, corrections and targeted replacements without echoing or clearing unrelated fields.                                                                                                                                      |
| Evidence and ambiguity          | Quote the supporting words, including negation, units and priority. Distinguish a factual question, a request phrased as a question and a hypothetical change.                                                                                                             |
| Event and participants          | Count distinct attendees, respect explicit totals, distinguish invitations from attendance and separate celebrating children from guests. Keep birthday age and group ages distinct. Never infer interests from gender.                                                    |
| Preferences and search criteria | Prefer the event destination over a residence. Separate named locations from widening. Preserve relative dates for resolution. Keep interests distinct from experience descriptions, food permissions distinct from catering and budget amounts distinct from their basis. |
| Questions, actions and output   | Return the existing structured edits. Resolve references locally. Require explicit permission for widening and deletion. Flag unsupported conditions without inventing substitutes.                                                                                        |

**Exit checks** No hardcoded city or synthetic family scenario is needed to interpret a turn. Preserve the API and existing offline cases. Compare prompt size against the baseline and justify any increase. Verify the actual compiled instructions sent through fake transport. Offline tests establish compatibility only. Keep known validation failures visible until Milestone 2.

### Milestone 1 verification

Measure the compiled, trimmed instructions and the JSON serialization of `planningSchema`. Use the first 12 hexadecimal digits of SHA-256. The combined version follows [the evaluation runner](../../scripts/evaluate-live.mjs) and hashes the prompt followed by the schema without a separator.

| Version            | Prompt         | Schema         | Combined       | UTF-8 bytes | Words | Longest line |
| ------------------ | -------------- | -------------- | -------------- | ----------: | ----: | -----------: |
| Before refactoring | `514819994ddd` | `80eada7685f2` | `34d356f5aa1b` |       4,546 |   706 |          100 |
| Before review      | `925d658d7395` | `80eada7685f2` | `7312d0584591` |       4,418 |   655 |          100 |
| Milestone 1        | `8c8d0d2d0c27` | `80eada7685f2` | `2398cb7bb105` |       4,506 |   668 |          100 |
| Milestone 2        | `51f08a8ac43e` | `80eada7685f2` | `0efee67c9a9e` |       4,605 |   681 |          100 |
| Milestone 3        | `d3f1c5e4c30e` | `80eada7685f2` | `6656b2e6a714` |       4,929 |   726 |          100 |

The configured development model was `gpt-6-luna` with input and output limits of 8,192 and 2,400. The fake transport uses `mock` with limits of 8,192 and 1,000. Both use a 30-second deadline, strict structured output and `store: false`. These settings describe the baseline only. No live call is authorized.

Expected outcomes defined before editing the prompt use simulated observations and place lookups. The locations exercise spelling and postal codes independently of catalog coverage.

| Synthetic turn                                                                | Expected observations                                                          | Expected result                                                                                |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Start a group outing in 01067 on 17 June 2027 for four children and no adults | `groupActivity`, `location=01067`, `date=2027-06-17`, `children=4`, `adults=0` | Keep the leading zero and explicit zero adults. Request one search when the location resolves. |
| Ask to move a manually planned birthday to Köln-Ehrenfeld                     | `location=Köln-Ehrenfeld`                                                      | Change only the destination and request one search. Preserve the date, attendance and budget.  |
| Ask what would happen if the birthday moved there                             | Same location with the tentative wording in the quote                          | Offer the change for review. Keep the saved plan and results.                                  |
| Ask whether the second activity allows cake                                   | `question=cake@second`                                                         | Pass the reference to local evidence lookup. Leave preferences and results unchanged.          |

**Review fixes · 2026-12-26** The interpreter now checks the full message for hypothetical questions after a lead-in. “And what if we start at 4 pm?” produces a proposal even if the provider quotes only “4 pm”. A direct request updates the time immediately. The prompt distinguishes clearing `locationPreference`, which keeps the district and refreshes results, from clearing `location`, which requires a new destination.

**Results · 2026-12-26** The compiled server sent all six sections and the unchanged schema in a single request to a fake transport. Instructions shrank by 40 UTF-8 bytes from the pre-refactoring baseline. The server build, 138 unit tests, 31 integration tests, 48 offline conversations, lint, TypeScript, scoped Prettier and Git whitespace checks passed. The existing Playwright test for widening and confirmation passed on desktop and mobile. The conversation suite uses recordings. Model accuracy, latency and cost remain unverified.

**Resolved in Milestone 2** The provider now sends display labels for pending place choices. The fake transport test checks that internal place IDs and the pending budget amount stay local.

## Milestone 2 · Protect saved criteria and improve confirmation

**Files** [intent.ts](../../apps/api/src/planning/intent.ts), [planning.ts](../../apps/api/src/planning.ts), [live.ts](../../apps/api/src/planning/live.ts), [suggestions.ts](../../apps/api/src/planning/suggestions.ts), [recordings.ts](../../apps/api/src/planning/recordings.ts) and corresponding tests. Change [shared planning types](../../packages/shared/src/planning.ts) only if a contract change is approved.

- [x] Add failing regression cases for the review findings. Exercise both correct and plausible incorrect model observations, including a valid quote attached to the wrong field.
- [x] Validate removal targets, explicit changes to binding conditions, consent for widening and the difference between questions and edits. “Could we switch to Saturday?” requests an edit. “Is the second activity available on Saturday?” asks for evidence.
- [x] Replace the single-host arithmetic assumption. Validate totals when the evidence is sufficient, propose supported estimates and clarify uncertain totals without blocking optional exploration. Never add a host twice.
- [x] Keep food advisory. Distinguish a general wish to bring food from individual items and venue catering. Preserve exclusions as unsupported unless the application can enforce them. Explicitly identify unverified requirements without implying that results satisfy them.
- [x] Keep the previous results readable during review. Dismissing a proposal must preserve the draft. Confirming a compound change must apply it once. Preserve unrelated pending questions through failures and corrections.

**Decision** Retain the current observation schema and confirmation controls. The interpreter checks the full message and the quoted target before applying edits. Explicit preferences can relax a saved requirement, while a value change alone keeps its priority. The two German examples are defensive checks only. General German interpretation remains pending.

**Verification · 2026-12-26** Regression tests reproduced all six baseline cases using synthetic observations. Review fixes covered unrelated negation, removal of an individual interest, preservation of pending questions, recorded ordinal references and explicit priority changes. The server build, 144 unit tests, 31 integration tests, 48 offline conversations, 50 desktop and mobile Playwright cases, lint, TypeScript, scoped Prettier and Git whitespace checks passed. No paid evaluation ran. English evidence checks are conservative and ambiguous attendance may require clarification. Unsupported accessibility requirements need verification with the venue.

**Exit checks** Every review case has a regression test. Preserve 100% of unrelated criteria. No unsupported clear, unrequested widening, false verification or premature search during a blocking clarification. A factual question produces zero searches. An accepted complete change produces one.

## Milestone 3 · Verify German and mixed-language input

**Approved and implemented · 2026-12-26** Enable German interpretation and compatible validation together. Keep English replies, Germany-local dates, EUR and the existing catalog coverage.

**Files** The prompt, interpreter and validation files above, [calendar.ts](../../apps/api/src/planning/calendar.ts), [geographic lookup](../../apps/api/src/geography/lookup.ts) and [conversation tests](../../tests/evaluations/conversations.test.ts). Review location labels and widening in [app.ts](../../apps/web/src/app/app.ts).

- [x] Keep numeric bounds, arithmetic, schema checks and allowed actions language-independent. Add focused safeguards for negation, mandatory wording, removals and consent. Avoid duplicating the full language interpreter with regular expressions.
- [x] Preserve quotes and user wording. Handle German number words, decimal commas, times, relative dates and budget units. Resolve dates against the injected Europe/Berlin clock and selected date where appropriate.
- [x] Resolve unnamed widening against the active search target. Preserve named destinations and postal codes. Explain unavailable coverage without substituting Bonn. Keep actual multi-city catalog expansion separate.
- [x] Run paired English, German and mixed-language scenarios, including follow-up turns. Check equivalent meaning and actions while allowing original-language text to differ.

| English                                     | German                                        | Expected behavior                                      |
| ------------------------------------------- | --------------------------------------------- | ------------------------------------------------------ |
| Six children and two adults                 | Sechs Kinder und zwei Erwachsene              | Set both counts.                                       |
| Maximum €25 per child                       | Höchstens 25 Euro pro Kind                    | Preserve the binding per-child cap.                    |
| Maybe next Saturday                         | Vielleicht nächsten Samstag                   | Offer a date for confirmation.                         |
| No climbing                                 | Kein Klettern                                 | Never add a positive interest.                         |
| We want to bring our own cake               | Wir möchten unseren eigenen Kuchen mitbringen | Add an advisory cake wish.                             |
| Remove painting                             | Malen bitte entfernen                         | Remove only the matching interest in the current plan. |
| We live in Düsseldorf but celebrate in Köln | Wir wohnen in Düsseldorf, feiern aber in Köln | Resolve Köln or report the coverage gap.               |

**Exit checks** Paired cases agree on counts, units, priority, confirmations, actions and search counts. No silent loss of unsupported locations or binding conditions. Report German readiness separately from the English baseline.

**Implementation** The extra 45 prompt words cover language switching, verbatim evidence and removal word order. [Local vocabulary](../../apps/api/src/planning/language.ts) feeds existing checks, including number words up to twenty. Quotes and place lookups use the original wording. Tentative widening validates the current district or ZIP against the catalog and proposes the market city. Confirmed widening uses the active search target.

**Offline verification** The English baseline remains intact. Paired scenarios exercise German and mixed-language changes, tentative dates, removals, widening and unsupported destinations. Fake provider observations exercise decimal EUR, per-child caps, zero adults, clock times, durations, negation and questions. The demo supports recorded phrases and local shortcuts. Free-form German extraction quality remains unmeasured pending separately authorized live evaluation.

## Milestone 4 · Controlled evaluation

Reuse [the evaluation runner](../../scripts/evaluate-live.mjs) and [Phase 07 verification criteria](07-live-interpretation-trial.md#5-verification). Keep the original 30 conversations as a separate baseline. Add five independent cases in each of six categories, for 30 additional scenarios.

1. Attendance arithmetic and varied family structures.
2. Tentative proposals, ambiguity and confirmation.
3. Negation, replacement and targeted removal.
4. Destinations outside the supported catalog.
5. Unsupported requirements and honest limitations.
6. Questions, comparisons and actual edit requests.

- [x] Vary starting drafts, manual edits, pending questions, follow-ups and available actions. Include empty plans. Define expected patch, unchanged fields, proposal, questions, actions and search count per turn. Check the exact requested fact and referenced activity.
- [ ] Distinguish turns handled locally from actual model calls. Compare prompt versions using the same model, schema, settings, clock and held-out cases. Run two passes per authorized version and report first attempts, including failures. Do not tune against the held-out set.
- [ ] Enforce at least 95% correct explicit facts, at least 27 of 30 fully correct conversations per suite per pass, 100% preservation of unrelated preferences and zero critical failures. Keep live interpretation p95 below five seconds and spending within approved limits. Report languages separately.

### Milestone 4 implementation · 2026-12-26

The [case set](../../scripts/evaluation-cases.mjs) keeps the original 30 English conversations separate from 30 new two-turn conversations. The [runner](../../scripts/evaluate-live.mjs) freezes the planning day at 2027-04-01 and uses real UTC accounting. Each authorized version runs both suites twice, at most 240 calls. A fresh run ID prevents mixing first attempts with earlier charges.

The [scorer](../../scripts/evaluation.mjs) checks the exact sparse patch, so omitted keys must stay unchanged. It carries the actual draft, pending questions and group context forward. Manual edits and confirmation occur between turns. Each expected committed field, group composition or pending budget counts as one fact. Proposals and estimated values count toward conversation correctness separately. Search counts measure the interpreter's zero or one search request per turn. Browser actions and search latency remain separate checks.

Reports contain per-suite and per-language counts, transport routes in turn order, failure codes and cumulative run usage in micro-USD. Only turns that sent a request contribute to interpretation latency in milliseconds. Critical changes, provider failure, accounting uncertainty or exhaustion stop the run. Retain the partial report as unverified. Each complete suite must independently meet all thresholds on each pass.

For version comparisons use the [README instructions](../../README.md#phase-07-chat-and-verification). Change only the reviewed prompt between runs. Keep the evaluator, interpreter and catalog fixed. The offline comparator requires four complete rows per report and matching model, schema, cases, date, limits and rates. It reports candidate minus reference for each suite and pass. Review language breakdowns in the source reports.

**Offline verification · 2026-12-26** Server build, 144 unit tests, 31 integration tests, 15 evaluation tests, lint, scoped Prettier and Git whitespace checks passed. The new suite contains 12 English, 12 German and 6 mixed-language conversations. Synthetic responses exercise scoring and interruption paths, including missing usage data. Browser behavior was unchanged. The two unchecked items above require real observations. No paid smoke test or live comparison ran. Do not use the held-out cases for prompt tuning.

## Completeness review follow-up

The six original examples above have regression coverage. The review found additional failure modes despite 77 passing focused tests. Reproductions used synthetic observations, including plausible incorrect model output. They establish what the application accepts, not how often a provider makes those mistakes. The checked items in Milestones 1–4 describe the earlier work. The following items track the remaining gaps.

| Review finding                                                                       | Implementation | Evidence required                                                        |
| ------------------------------------------------------------------------------------ | -------------- | ------------------------------------------------------------------------ |
| An unrelated interest releases a mandatory pause                                     | 5.1            | Multi-turn API and manual-edit browser tests                             |
| A number from another field becomes an adult count or binding price                  | 5.2            | Paired valid and contradictory observations                              |
| Negated cancellation discards a pending change                                       | 5.3            | Action and consent tests with existing pending state                     |
| A factual question drops a simultaneous edit or misreads “stay under”                | 5.4            | Combined question, evidence and search assertions                        |
| Tentative locations commit immediately and home addresses can displace destinations  | 5.5            | Location lookup, proposal and confirmation tests                         |
| German inflections, multiple hosts and plural siblings break attendance calculations | 6.1            | Equivalent family scenarios across languages                             |
| Custom interests disappear from the context needed for corrections                   | 6.2            | Multi-turn order, removal and privacy tests                              |
| Verbatim references pass the evaluator but fail in the browser                       | 6.3            | Resolution against actual displayed cards                                |
| Duplicated language rules drift across interpretation paths                          | 6.4            | Shared checks and parity tests                                           |
| Aggregate scores can hide weak language performance and local shortcuts              | 7.1–7.3        | Independent regression suite, language reports and controlled comparison |

## Milestone 5 · Interpretation integrity and conversation safety

**Priority** Address these P1 failures first, together with the P2 destination safeguard. Keep the existing endpoint and observation schema. No live calls are needed.

**Files** [planning.ts](../../apps/api/src/planning.ts), [intent.ts](../../apps/api/src/planning/intent.ts), [live.ts](../../apps/api/src/planning/live.ts), [prompt.ts](../../apps/api/src/planning/prompt.ts), [Angular planner](../../apps/web/src/app/app.ts) and its [template](../../apps/web/src/app/app.html). Check the [shared planning contract](../../packages/shared/src/planning.ts) before changing any pending state.

Start each step with failing tests in [plan protection](../../tests/unit/plan-protection.test.ts), [planning](../../tests/unit/planning.test.ts) or [fake provider integration](../../tests/integration/live.test.ts). For UI state transitions add [browser journeys](../../tests/e2e/shell.spec.ts). Assert the actual next turn, including untouched fields, pending state, visible results and search count.

### 5.1 Preserve unresolved requirements

- [x] Trace how the API and form create, carry and clear pending issues. Remove the unconditional clearing of `activities` when an interest or description changes. Preserve unrelated issues when resolving a budget, place or other field. A provider failure, dismissed proposal or stale response must leave the pause intact.
- [x] Distinguish an unclear activity preference from an unsupported mandatory condition. Reuse existing pending state where it can make the distinction safely. If it cannot, propose a minimal optional reason code with backward-compatible validation. Keep raw requirement text out of provider context and telemetry. A generic older issue must never be treated as resolved by an unrelated edit.
- [x] Let parents explicitly correct or withdraw the condition, or acknowledge that they will check it with the venue. Explain what remains unverified. Keep earlier cards readable and marked as belonging to the previous search. Resume once when the last blocking issue is resolved and essentials are complete.

**Regression** Require wheelchair access, add origami in chat, then change group size in the form. Both edits persist, access remains unresolved and no replacement search runs. With a second budget issue, resolving either one leaves the other active. A food wish alone never pauses search.

### 5.2 Check numerical evidence by role

- [x] In `supported`, check the phrase linking a number to a person, unit or price basis. Reuse number normalization and attendance arithmetic. A number appearing elsewhere in a long quote is insufficient evidence. Check contradictions in the full turn even when the quote is short.
- [x] Cover counts, explicit zero, ages, dates, clock times, durations, decimal EUR and total, per-child or per-participant amounts. Preserve integer minor units and existing priority on a value-only correction. Reject just the unsupported assignment, keep independent changes and ask about unresolved binding terms before searching.
- [x] Pair “Only five children, no adults” with valid zero and invalid five-adult observations. Pair “Höchstens 20 € pro Kind für sechs Kinder” with €20 and €6 per child. Verify “Six children, two adults, maximum €25 per child” under reordered clauses, short quotes and swapped numbers. Omitted adults stay unknown.

### 5.3 Require consent for every action

- [x] Apply one consent check to `cancel`, `back`, `decline`, `find` and `widen`. Check the relevant clause, the full turn, the available actions and pending state. Treat a question about consequences, a negation and an instruction as distinct. A quoted verb alone cannot authorize an action.
- [x] Limit cancellation to the intended pending change. If multiple issues are open and the target is unclear, ask which one. Keep committed preferences. Exercise positive, negative, unavailable and hypothetical variants in English and German, including “Please do not cancel the change” with a pending cap and “Bitte nicht erweitern”.

**Regression** Negated or unavailable actions leave the draft and pending issues unchanged and trigger zero searches. An explicit allowed action executes once. Widening still respects required locations.

### 5.4 Preserve edits alongside questions

- [x] Replace the whole-turn early return in `interpret` with a check that distinguishes a venue question from independent supported edits. Suppress a preference inferred solely from the question. Preserve an explicit correction in the same message. Avoid matching “stay under” as adult supervision.
- [x] Resolve a referenced activity against the displayed results at submission, before applying edits that reorder the cards. Answer only from applicable evidence. Ask for the title when ambiguous. Never answer a question about a different card after refresh. Reuse existing question and patch fields.
- [x] Test “Can we bring cake, and please change the group to eight children?” The count changes, no cake wish is invented and a complete unblocked plan searches once. “Would it be possible to stay under 250 euros in total?” concerns budget, with confirmation if uncertain. A pure policy question triggers zero searches. Verify comparison requests and direct edit questions still work.

### 5.5 Confirm tentative changes and validate destinations

- [x] Check uncertainty in the clause containing the proposed change, including polite introductions and modal phrasing. Use the existing proposal and estimate controls. Do not let a local date or named expansion shortcut bypass confirmation. Preserve independent definite edits without committing tentative ones. Keep a linked tentative change atomic.
- [x] Check event destination evidence before lookup. For “We live in Bonn but celebrate in Köln”, reject a residence-only Bonn observation. Resolve Köln when supported or report the coverage gap. If evidence conflicts, ask which location to use. Never substitute the home city or silently widen. Preserve original spelling, qualifiers and ZIP zeros.
- [x] Test “Vielleicht Bonn”, “Bitte vielleicht Bonn”, “Wäre vielleicht Bonn möglich?” and equivalent English turns from a district. Dismissal preserves the prior area and cards. Confirmation triggers one search. An unambiguous change applies immediately. Include negated destinations and independent time or budget changes.

**Exit criteria** All five groups pass with valid and misleading fake observations. Zero unrelated mutations, accepted contradictory assignments, unauthorized actions or searches during a blocking pause. A complete committed change triggers exactly one initial search. Run the server, integration, conversation and browser checks below.

### Milestone 5 implementation · 2026-12-27

**Decision** Keep the existing API and provider schemas. Optional unclear preferences can prompt a question without pausing. The existing `activities` issue does not encode the underlying requirement. Treat any such pause as unresolved until the parent explicitly withdraws it or chooses “I'll check with the venue”. An unrelated chat or form edit cannot verify it. A parent correcting a blocked requirement can withdraw the old condition and enter the replacement. Multiple unresolved activity conditions share a single acknowledgement. Distinguishing them individually would require a separately approved contract change.

The interpreter checks quantities against their units and evidence, checks consent for actions and separates supported independent edits from questions and proposals. Linked tentative changes stay together. The browser resolves questions against the original displayed cards and applies committed changes separately from the confirmation controls. The prompt adds 46 words on independent evidence and consent. Its compiled digest is `762279d56df6`, schema `80eada7685f2` and combined version `3f39cee9f704`.

**Review and verification** Tests reproduced the original failures. Review fixes covered reversed question order, a named destination in a recorded search, negated cancellation, cross-field numbers and pending state during confirmation. Server and Angular builds, 148 unit tests, 31 integration tests, 15 evaluation tests and 52 desktop/mobile browser cases passed. Lint, TypeScript, scoped Prettier and whitespace checks passed. Language checks remain conservative when independent intent or numerical support is unclear. The held-out suites were unchanged. No paid calls ran.

## Milestone 6 · Multilingual interpretation and continuity

**Dependency** Milestone 5. Keep English controls and replies, the existing catalog, original user wording and the current one-call limit. Use paired English, German and mixed-language turns with the same starting state.

### 6.1 Validate varied family structures

- [x] In [suggestions.ts](../../apps/api/src/planning/suggestions.ts), [language.ts](../../apps/api/src/planning/language.ts) and [live.ts](../../apps/api/src/planning/live.ts), reuse one calculation for evidence validation and review suggestions. Cover possessive forms, inflected nouns, joint celebrations, multiple siblings and guest groups. Distinguish hosts, invitations, confirmations and explicit totals. Do not infer a birthday host for an outing.
- [x] Test “Our twins invite four friends”, “Unsere Zwillinge laden vier Freunde ein”, “Wir feiern mit unseren Zwillingen und vier Freunden” and “Our birthday child plus three friends and two sisters”. Each supports six for a birthday with distinct attendees. Reject five. Explain multiple hosts accurately. An explicit total takes precedence. Propose a supported estimate when warranted, and clarify genuine overlap without blocking optional exploration.
- [x] Retain the five-child, ages 7–11 and relative-date regression. Keep the birthday age separate from group ages. Verify single-child visits, zero adults and invited versus confirmed counts. No gender-based interests.

### 6.2 Keep custom interests addressable

- [x] Trace the preset-only provider context in [live.ts](../../apps/api/src/planning/live.ts) and saved order in [planning.ts](../../apps/api/src/planning.ts). Prefer resolving unambiguous positional targets locally from the current ordered draft. Keep explicit names verbatim. Validate each clear and replacement independently. Ask before acting on missing, stale or ambiguous positions.
- [x] Test “Japanese calligraphy and marine biology” followed by “Replace the first interest with pottery”, German equivalents and a manual removal between turns. Preserve the other interest, its priority and unrelated criteria. Check actual badge order and one refresh.
- [x] Verify outbound fake requests contain no additional free text, transcript, IDs or personal details. If local resolution proves insufficient, document the smallest bounded context change, its privacy exposure and token cost for approval before widening transmission.

### 6.3 Resolve activity references end to end

- [x] Reuse [resolveCard](../../apps/web/src/app/offer-presentation.ts) and the [planner comparison path](../../apps/web/src/app/app.ts) for questions and comparisons. Normalize supported English and German ordinals, numeric positions, cardinal option numbers and grouped references consistently. Keep name matching distinct and preserve the original reference in the API.
- [x] Exercise “option two”, “die zweite Aktivität”, “das dritte Angebot” and “die ersten drei” against displayed cards. Verify the selected IDs or evidence shown, including after pagination and reranking. Never select hidden cards. Ask for clarification on missing, duplicate, stale or out-of-range references. Preserve the three-card comparison limit.
- [x] Add resolver unit tests and desktop/mobile browser tests using synthetic replies. Keep the frozen baseline reference `two` intact. A correct interpretation alone cannot establish that the UI answered for the right activity.

### 6.4 Reduce duplicate interpretation rules

- [x] Compare [prompt.ts](../../apps/api/src/planning/prompt.ts), [intent.ts](../../apps/api/src/planning/intent.ts), [calendar.ts](../../apps/api/src/planning/calendar.ts), [recordings.ts](../../apps/api/src/planning/recordings.ts) and the files above. Let the model identify intent and supporting text. Keep validation, arithmetic, calendars, state transitions and catalog evidence deterministic. Consolidate only demonstrated duplication in the existing helpers.
- [x] Run equivalent observations through the recorded and fake-live paths. Verify local shortcuts do not consume compound messages or bypass consent. Keep shared rules browser-safe. Avoid another parser, new dependencies or a translation service. Record any remaining schema limitation and a compatibility test before requesting an extension.

**Exit criteria** Paired cases agree on counts, units, priority, actions, confirmations, displayed targets and search counts while retaining original-language labels. All unrelated criteria survive. At most one provider request per typed turn, none for local form edits, comparison controls or pagination. Run all Milestone 5 checks plus a fake-transport context and payload-size comparison.

### Milestone 6 implementation · 2026-12-27

**Decisions** Use the same attendance calculation for validation and estimates. Resolve clear single-interest corrections against saved badge order locally. A missing or ambiguous target requires clarification. Resolve activity positions only against displayed results. Keep English replies, original-language labels and the existing schema. No new dependencies or additional provider context.

**Review** Corrected birthday-host estimates for outings, recovered omitted numbered references and prevented a single answer when a question names competing positions. Checked that an intervening manual removal changes the available interest positions and that each committed correction refreshes results once.

**Offline verification** The four family examples agree across recordings and fake transport. Adding unrelated custom interests leaves the outbound request body byte-for-byte identical. Positional interest correction makes zero provider calls. The build, lint, TypeScript, formatting, 150 unit tests, 31 integration tests, 15 evaluations and 54 desktop/mobile browser cases passed. Live model quality remains unverified.

## Milestone 7 · Live quality verification

**Dependency** Milestones 5 and 6 pass offline. This milestone completes the two pending live checks from Milestone 4. It does not authorize paid calls.

### 7.1 Prepare independent evidence offline

- [x] Keep both 30-case suites in [evaluation-cases.mjs](../../scripts/evaluation-cases.mjs) frozen. Record their digest. Put the review reproductions in separate regression tests, including wrong-field numbers, compound requests, mandatory pauses across unrelated edits, negated actions, tentative locations, residence conflicts and browser reference resolution. Never tune against held-out cases.
- [x] Check [evaluation.mjs](../../scripts/evaluation.mjs), [evaluate-live.mjs](../../scripts/evaluate-live.mjs), [compare-evaluations.mjs](../../scripts/compare-evaluations.mjs) and [controlled tests](../../tests/evaluations/controlled.test.mjs). Verify first-attempt failures, local versus provider routing, incomplete-run rejection, per-language denominators and stop conditions. Use a synthetic report where the aggregate passes but one language performs poorly.
- [x] Report both all-turn behavior and provider-only results. Separate interpretation latency from search latency and browser correctness. Mark absent provider samples unverified. Keep browser evidence alongside the reports without changing the frozen scoring inputs.

### 7.2 Define language readiness before spending

- [x] Report English, German and mixed-language outcomes separately for each suite and pass. The new suite has only 12, 12 and 6 conversations respectively. Do not infer multilingual readiness from aggregate success or treat a second pass as new independent cases.
- [x] **Approved** Require at least 30 independent conversations per language group before claiming language readiness. Apply the same 95% fact and 90% conversation thresholds independently per group and pass, with zero critical failures and full preservation. Report insufficient samples as unverified. Keep the two original suites unchanged.

### 7.3 Execute and compare only after authorization

- [x] Agree on the reference and candidate prompts, model, approved synthetic inputs, current rates, retention, token ceilings, timeout, daily limits and total run budget. Follow the [live trial protocol](07-live-interpretation-trial.md#5-verification). Obtain separate authorization for the smoke check, each prompt version and any supplement. Each existing two-pass run permits up to 240 requests per version, up to 480 for two versions before smoke checks or supplements.
- [ ] Keep the interpreter, catalog, schema, model, settings, frozen planning day and cases fixed. Use a fresh run ID per version. Run the two suites twice per authorized version. Preserve first attempts, failures and incomplete reports. Stop on critical failure, exhausted limits, provider failure or uncertain accounting. Never retry to improve scores.
- [ ] Compare complete reports offline. Record revision, prompt and schema digests, controls, route changes, fact hits and totals, fully correct conversations, failures by bounded reason, p50/p95, tokens and cost. Investigate discrepancies through fresh independent regression examples. Keep messages and provider payloads out of reports.

**Exit criteria** Each suite on each pass independently reaches at least 95% correct explicit facts, 27 of 30 fully correct conversations, 100% preservation of unrelated preferences, zero critical failures and live interpretation p95 below five seconds within approved limits. Publish language-specific evidence and limitations separately. Record pass, fail or unverified against each criterion here. Keep the previous verified configuration available for rollback.

**Decisions requiring approval** Any extension to the shared or provider contract, additional transmission of custom interests, and increases to the configured spending or request limits. The 2026-12-28 authorization covered one smoke conversation and four runs. Further paid trials require fresh approval.

### Offline implementation and evidence · 2026-12-27

The production build, 150 unit tests, 31 integration tests, 17 offline evaluation tests and 54 desktop/mobile browser tests passed. Browser evidence includes German references after pagination and interest corrections. No live requests were made.

The frozen JSON SHA-256 prefixes are `791f1d97469a` for baseline, `55237a146bb8` for held-out and `e75d5e5fa320` combined. The runner checks the combined digest before sending any turn. Independent regression coverage stays in the [plan protection](../../tests/unit/plan-protection.test.ts), [provider](../../tests/integration/live.test.ts) and [browser](../../tests/e2e/shell.spec.ts) suites.

Each report includes bounded first-attempt scores and cumulative usage. The comparator reconstructs the totals, checks all four rows and reports usage differences between consecutive snapshots in tokens and microdollars. It rejects older reports without this evidence. Use the same committed interpreter and settings with only the prompt changed. The catalog check covers the place data consulted by interpretation. Search and rendering are separate.

All-turn scores include local decisions. Provider-only scores count a conversation once if it sent at least one request and score only the sent turns. Compare routes before interpreting differences. The provider p50 and p95 measure interpretation on those turns including validation. `interpretationMs` covers every turn in its group. Missing provider samples have null latency and remain unverified.

The baseline has 30 English cases. Held-out has 12 English, 12 German and 6 mixed. A synthetic 29/30 aggregate with only 5/6 mixed successes demonstrates why aggregate success cannot establish readiness. The [language supplement](../../scripts/evaluation-supplement.mjs) adds 30 independent two-turn cases each for English, German and mixed-language input. Its frozen JSON SHA-256 prefix is `0f2efa6f37b6`. Each version requires at most 360 sends for two passes. Check each group independently on both passes. A second pass adds no new cases. Language scores cover the complete interpreter. Inspect provider-only samples separately.

| Criterion for each suite and pass                                                  | Status                                    |
| ---------------------------------------------------------------------------------- | ----------------------------------------- |
| Frozen inputs, first attempts, routing, stop rules and incomplete report rejection | Passed offline                            |
| At least 95% explicit facts and 27/30 complete conversations                       | Failed on the current baseline            |
| Full preservation and zero critical failures                                       | Failed in all four runs                   |
| Provider interpretation p95 below five seconds and spending within limits          | Passed for completed rows and total spend |
| Reference versus candidate, language readiness and rollback selection              | Unverified due to early stops             |

## Verification, privacy and rollback

Run `npm.cmd test`, `npm.cmd run test:integration`, `npm.cmd run test:evaluations` and `npm.cmd run lint` after relevant changes. Use the dedicated test database. Run `npm.cmd run build` and `npm.cmd run test:e2e` for browser behavior. Check changed files with Prettier and `git diff --check`. Record outcomes here at each milestone.

Keep ordinary tests offline. Use synthetic data, fake transports and no credentials. Check the outbound context for unnecessary fields, including internal place IDs in pending choices. Never log family messages, raw provider output or sensitive criteria. Record bounded failure reasons, aggregate counts, latency, usage and prompt/schema versions.

Run `npm.cmd run evaluate:live` only with separate authorization, an approved synthetic sample and configured spending limits. Stop on a critical failure or exhausted allowance. Preserve the current plan and manual editing on provider failure. Roll back to the prior verified prompt and matching schema or restart in fixture mode. Verify the mode label and zero external requests in the offline demo.

## Exclusions

No full schema redesign, new orchestration framework, translation service, German UI, real family data, multi-city catalog rollout, discovery jobs, live embeddings, booking, persistent conversation history or dedicated accessibility and allergy filters. These require separate product and implementation decisions.
