# Phase 07 follow-up · Planning prompt refactoring

**Status** Approved · 2026-12-26 · Milestones 1–4 implemented and verified offline

**Implementation scope** Milestones 1–4. Paid evaluation requires explicit authorization and spending limits.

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

## Verification, privacy and rollback

Run `npm.cmd test`, `npm.cmd run test:integration`, `npm.cmd run test:evaluations` and `npm.cmd run lint` after relevant changes. Use the dedicated test database. Run `npm.cmd run build` and `npm.cmd run test:e2e` for browser behavior. Check changed files with Prettier and `git diff --check`. Record outcomes here at each milestone.

Keep ordinary tests offline. Use synthetic data, fake transports and no credentials. Check the outbound context for unnecessary fields, including internal place IDs in pending choices. Never log family messages, raw provider output or sensitive criteria. Record bounded failure reasons, aggregate counts, latency, usage and prompt/schema versions.

Run `npm.cmd run evaluate:live` only with separate authorization, an approved synthetic sample and configured spending limits. Stop on a critical failure or exhausted allowance. Preserve the current plan and manual editing on provider failure. Roll back to the prior verified prompt and matching schema or restart in fixture mode. Verify the mode label and zero external requests in the offline demo.

## Exclusions

No full schema redesign, new orchestration framework, translation service, German UI, real family data, multi-city catalog rollout, discovery jobs, live embeddings, booking, persistent conversation history or dedicated accessibility and allergy filters. These require separate product and implementation decisions.
