# Phase 07 · Validation refactoring

**Status · 2026-12-31.** Milestone 8.1 implemented offline after [prompt refactoring](07-prompt-refactoring.md). Review the [measurements and decisions](#implementation-record--81) before 8.2. Later milestones and paid verification remain pending approval.

**Goal.** A parent can describe, correct or question a plan in unfamiliar language. The LLM interprets the entire turn once. HappyKid checks what the proposed changes would do and applies only authorized changes. No application component tries to interpret the sentence again.

## Evidence and scope

The [December trial](07-live-results-2026-12-28.md) measured the whole workflow. The current English baseline reached 54/61 facts and 22/30 conversations. Seven failures involved adult-count updates. All four runs stopped on critical differences. The reports cannot establish whether the model, validator or expected answer caused each difference.

Earlier offline probes reproduced rejected corrections, stale estimates overriding confirmed totals, a negated date being accepted from a shortened quote and a duration limit becoming an exact duration. A preferred district can legitimately add a scope preference that the scorer treats as unexpected. Preserve these distinctions when investigating failures.

Follow [FR-PLAN and FR-CHAT](../PRODUCT.md#planning-and-conversation), [location and matching](../PRODUCT.md#location-and-matching), [ADR-033](../DECISIONS.md#adr-033--language-interpretation-and-application-authority) and the [trial controls](07-live-interpretation-trial.md). Keep English presentation, the editable form, advisory food, visible alternatives, original-language labels and existing evidence and pricing rules. Explicit activity exclusions refine the previous alternative policy. An unavailable date triggers date review. Both requirements apply to initial and follow-up turns.

## Architecture

Keep Angular reactive forms and signals, TypeScript, Fastify, native fetch, Zod, PostgreSQL with PostGIS and pgvector, Pino, OpenTelemetry, Vitest and Playwright. No new dependency, service, migration, state framework, model judge or orchestration layer. Treat the LLM as a form editor with no authority to run searches or change state directly.

1. **Interpret once.** The model reads the whole turn and returns only intended changes, tentative values, unresolved questions and requests. It owns corrections, relationships, negation, priorities and references. Live chat makes at most one structured call per free-text turn. The offline demo supplies the same shape from recordings.
2. **Validate and resolve.** Keep [planning.ts](../../apps/api/src/planning.ts) stateless. Check the private provider response, resolve calculations and places, and compare proposed effects with the submitted draft. Return the existing application patch, suggestions, proposals and questions. A quote establishes provenance only.
3. **Apply once.** Angular owns the current session, including unavailable dates, pending items and revision. It resolves visible offers, updates the form and makes the sole decision to start a search. Keep the last applied search distinct. Reuse shared Zod contracts and pure domain rules for chat and manual edits.

Keep the existing search path. Only explicit activity exclusions change eligibility. Confirmation, form editing, Undo, reset, comparison controls, pagination and enquiry editing make zero model calls. No new state store, generic command processor, translation dictionary, taxonomy service, persistent family history, booking, live embeddings, new market or translated UI.

### Trust boundary

- Only request bounds, provider input, literal evidence checks, UI display and exact fixture lookup may read the parent message. Verify nonempty verbatim excerpts against the current turn with documented Unicode and whitespace handling. Check original labels against their excerpts. Discard evidence before applying changes.
- Remove linguistic validation, including negation detectors, translation dictionaries, sentence splitting, lexical guards, free-text shortcuts and browser ordinal parsing. Local code may check typed values, exact catalog keys, place aliases, visible titles, arithmetic, calendars and before/after effects. These decisions receive no sentence or supporting quote.
- A matching quote proves provenance only. A model could return a positive date with the excerpt “tomorrow” from a negative sentence. Measure this as an interpretation failure. Deterministic checks can prevent a **reported** exclusion being overridden, enforce protected transitions and reject incompatible operations. They cannot detect every omitted or inverted meaning. Keep decisions visible, correctable and independently tested.

## 8.1 · Evaluation and contract feasibility

**Files** [evaluation.mjs](../../scripts/evaluation.mjs), [evaluate-live.mjs](../../scripts/evaluate-live.mjs), [compare-evaluations.mjs](../../scripts/compare-evaluations.mjs), [controlled evaluator tests](../../tests/evaluations/controlled.test.mjs), [live transport](../../apps/api/src/planning/live.ts) and [provider tests](../../tests/integration/live.test.ts).

### Fix scoring and define the first end-to-end cases

Before 8.1 a perfect synthetic run passed at 30 conversations and failed at 31. The [aggregator](../../scripts/evaluation.mjs#L385) assumed 30 conversations and 27 successes, the [report reader](../../scripts/evaluation.mjs#L554) assumed 60 attempts, and [older expectations](../../scripts/evaluation-cases.mjs#L97) describe the previous exclusion and widening behavior.

- [x] Derive expected conversations, turns, facts and report order from the selected suite. Require every expected first attempt exactly once. Calculate rates from actual denominators. Reject incomplete, duplicate, reordered or incompatible reports. Track independent scenario IDs separately from paraphrases and repeat passes. Apply the 30-case minimum per language to live readiness, independent of scorer correctness.
- [x] Keep historical cases (`e75d5e5fa320` and `0f2efa6f37b6`), reports and evaluator reproducible at their Git revision. Version the new suite, starting states, expectations and scorer. Verify approved digests before live sends. Cover enforced and unsupported exclusions, unavailable dates, confirmation for widening and cap changes. Never silently rescore past reports or tune against held-out cases.
- [x] Specify the first two [browser scenarios](../../tests/e2e/shell.spec.ts) before rewriting the interpreter. With a complete search, “Anything but painting would be fine” yields **No painting**, one refresh and no matching painting offer. With tomorrow selected, “We definitely cannot come tomorrow” offers date selection, keeps previous results readable and runs zero searches until a valid replacement triggers one. Use synthetic fixtures with known IDs and an injected clock. These are development regressions, excluded from unseen verification.

### Separate model errors from application errors

- [x] **Evaluator.** Use the existing rejection callback and an in-memory observation hook to score extraction before validation and the API response after validation on the **same call**. Record bounded field, stage and outcome codes only. Distinguish missing or inverted observations, structural errors, evidence failures, wrong values, policy conflicts and unexpected edits. Mark unattributable failures unknown. No message, label, criteria value, credential or raw response in reports or logs.
- [x] **Vitest.** Inject typed observations to check calculations, allowed effects, pending state and readiness independently of extraction. Include omission, clear, zero, unknown, strength, scope, stale edits and silent relaxations.
- [x] **Playwright.** Verify real browser state, offer IDs, badges, search counts and focus. Do not simulate the Angular workflow in the evaluator. Replace [the previous visibility inference](../../scripts/evaluation.mjs#L466) in new cases with explicit starting state. Complete criteria do not prove results are displayed. Mark visibility-dependent claims unverified without a snapshot. Accept equivalent references only when they resolve to the same visible offer. Score explicit search intent separately from the observed number of searches.

### Minimize context without losing references

The [current projection](../../apps/api/src/planning/live.ts#L434) can serialize identical requests with and without visible results, a date under review or a binding cap. It drops custom interests. For badges “Japanese calligraphy, painting”, the model sees painting in first position. A longer prompt cannot recover omitted context.

- [x] Capture paired fake requests for those states, preferred versus required scope, place kind and reordered custom/preset interests. Resolve offsets, relative amounts, saved positions and protected changes locally. Preserve the full submitted order. Never use a filtered subset as an ordered index. Ask when a reference is not unique.
- [x] Start with the existing allowlist. Test replacing the filtered interest list with a count when only position matters. For demonstrated gaps only, propose bounded fields such as results visible, date under review, pending field, location kind, binding flags or birthday age. Document purpose, privacy impact and bytes for each addition. Require approval **before transmission**. Otherwise use local resolution or clarify. No transcript, stored custom labels, blocked dates, contacts, venue data, internal IDs or previous responses in added context.

### Choose the smallest viable contract

The [transport guard](../../apps/api/src/planning/live.ts#L464) compares serialized UTF-8 bytes plus 512 with the configured input ceiling. This conservative spending guard is distinct from token usage. A fake-transport probe at 8,192 measured a 6,287-byte request for a 12-character turn, including 5,302 bytes of instructions and 620 bytes of schema. Only 1,393 bytes remained. With 1,000 ASCII characters, 405 bytes remained. Both 1,500 and 2,000 characters were rejected despite the [public 2,000-character limit](../../packages/shared/src/planning.ts).

- [x] Measure the current request and **one** compact candidate with fake transport. Try another shape only if the first fails a documented target. Measure serialized prompt, schema, complete request, output size, remaining capacity, send count and maximum reserved cost. Include short, compound, 1,000-, 1,500- and 2,000-character English, German and mixed turns, non-ASCII text, escaping and a populated draft with a pending question, exclusions and any proposed context.
- [x] Prefer a **sparse draft-shaped patch** with typed values, evidence per changed field or list item, suggestions, clarification targets and explicit requests. “Eight children instead of six” yields `childCount = 8` with its excerpt. No correction command, family-role model, confidence score or sequence of operations. Keep related fields together, including budget amount and basis. Reserve special representations for information resolved locally, such as relative calendar days, deltas and visible positions. Use targeted additions and removals for lists when the model cannot see all saved items.
- [x] Reuse field schemas from [criteria.ts](../../packages/shared/src/criteria.ts). Define the private response once with Zod, infer types, derive provider JSON Schema and test stricter local limits. Measure the actual serialized format before choosing the wire representation. Preserve omission, explicit clear, unknown and zero. Never interpret a provider placeholder as a request to clear a field.
- [x] Shorten duplicated instructions first. Separate representative inputs that must fit from deliberate overflow tests. A legal 2,000-character input can exceed the guard through escaping alone. Record each limit and preserve previously supported representative turns. Verify zero reservations, sends and retries for rejected inputs. Never truncate the message or evidence, raise a limit silently or claim every 2,000-character turn fits.

**Exit** Perfect synthetic suites of 30, 31 and 100 conversations pass with variable turn counts. A fully scored 29-case language group stays unverified for release. Test threshold boundaries, one missing turn, one unauthorized change, duplicate scenarios and historical replay. Record the scorer version, case digests, reproductions, size and cost matrix, private contract, v3 compatibility examples and context allowlist before 8.2.

### Implementation record · 8.1

**Implemented offline.** The server still uses the original prompt, provider schema and conversation v2. The only provider change is an optional observation callback for the evaluator after structural decoding and before semantic checks. No extra request, model context, logging or new dependency. [Contract probes](../../tests/evaluations/contract.test.mjs) and [controlled evaluations](../../tests/evaluations/controlled.test.mjs) use synthetic data.

**Scoring and reproduction.** Scorer 2 uses the selected suite's conversation and turn counts, ordered case and turn numbers, 90% conversation and 95% fact floors, and a separate minimum of 30 independent scenarios per language. The revised original suite digest is `de2e5bbaaa8c`. The supplement digest is `7509881b841d`, including three authored Beuel preference corrections. Inputs, previous reports and the frozen digests remain intact. Use Git revision `27188a2` for the previous evaluator. The new reader rejects incompatible reports. No historical run was rescored.

The evaluator checks comparable counts and group composition, plus explicit extraction expectations when supplied. Unattributable extraction is unknown. A matching adult count with a fabricated quote reproduces correct extraction followed by rejection on the same fake send. Missing, inverted, conflicting, stale and unsolicited changes are tested independently of recorded replies. The browser owns search counts. Historical reference scenarios have no visible card snapshot, so exact API reference checks do not establish target equivalence. A separate resolver test checks ordinal and title against the same offering ID.

**Request measurements.** Run `npm.cmd run test:evaluations` with `MEASURE_PLANNING=1` for the numeric matrix. Each row gives draft, language, character count, current bytes and remaining allowance, then prototype bytes and remaining allowance. The test captures the real provider envelope via fake transport and substitutes the proposed instructions, schema and context only in memory. All numbers below use the mock model, 8,192 allowance and 512-byte guard. Negative remaining capacity means rejection.

| Measurement                                           | Current | Prototype |
| ----------------------------------------------------- | ------: | --------: |
| Instruction bytes                                     |   5,219 |       360 |
| Schema bytes                                          |     620 |     2,567 |
| Compound request bytes, populated draft               |   6,398 |     3,544 |
| Handwritten output example bytes for that turn        |     257 |       282 |
| Remaining at 2,000 English characters, populated      |    −668 |     2,186 |
| Remaining at 2,000 German characters, populated       |    −982 |     1,872 |
| Remaining at 2,000 mixed characters, populated        |    −834 |     2,020 |
| Remaining at 2,000 escape-heavy characters, populated |  −6,665 |    −3,811 |

The current guard allowed 14 of 32 cases, each with exactly one fake send. The remaining 18 made zero reservations or sends. The prototype fits all 24 ordinary inputs plus four escape-heavy ones. The four remaining overflows need the 8.2 recovery path. Maximum reservation is 22,384 micro-USD with synthetic rates of 2 and 5 USD per million and a 1,200-token output ceiling. Actual cost was zero. These results use the test build and envelope, so byte counts differ from the earlier compiled probe.

**Recommendation for 8.2.** Use a sparse array of typed final values with literal evidence. The test schema covers counts, occasion, dates and offsets, positive and excluded interests, budget, places and basic requests. A null catalog key means unresolved identity. A missing item preserves the value. Only a clear explicitly targets removal. This is a feasibility prototype with abbreviated instructions. Remeasure the full field set, estimates, actions and final prompt before adoption. Offline tests cannot verify provider schema acceptance, language accuracy or latency.

**Context decision.** Paired requests confirmed that the current projection loses visibility, date review, geographic scope, binding budget, birthday age and custom interest positions. Resolve badge positions against local order. Test an interest count in place of preset names. Consider only bounded visibility and date-review flags for unresolved references first. Keep binding checks, location kind and birthday age local unless additional exposure proves necessary. No extra transmission approved. No labels, unavailable days, internal IDs or history were added to live context.

**First browser specifications for 8.2.** Run both with recorded and injected transport on desktop and mobile. Count new initial search requests after setup, independently of API intent.

1. For a Bonn group activity on Saturday 17 April 2027, six children aged eight, confirm the baseline includes `fixture:bonn:clay:party` and `fixture:bonn:clay:group` across pages. After “Anything but painting would be fine”, expect an editable **No painting** badge and one search. Remove the painting package from all buckets and retain the separate sculpting package. Repeating the request makes zero searches.
2. With the injected Bonn clock on 1 April 2027 and 2 April selected, “We definitely cannot come tomorrow” offers **Choose another date**. Selecting nothing or closing the picker keeps earlier results marked previous and makes zero searches. Selecting 3 April triggers one search. Undo and restore cannot silently reselect 2 April.

**Compatibility examples for 8.2.** An unversioned or v2 client receiving a new exclusion gets an unsupported reply with an empty patch, no new fields and no refresh. A v3 client can receive a supported exclusion in the patch or a separate unavailable day. Unsupported exclusion scope, releasing a required cap and named widening need clarification or confirmation. These cases describe proposed future behavior.

**Review and verification.** Corrected answer-dependent visibility, repeated-field matching, attempt ordering and import sorting. A final review caught two additional failure paths. A stale revision now stops before applying the response. A catalog or accounting failure detected during reporting stops the runner before another suite can send requests. Server build, 150 unit tests, 31 integration tests, 35 evaluation tests, six targeted desktop and mobile Playwright cases, lint, scoped Prettier and whitespace checks passed. Browser checks exercised existing refinements, pending requirements and widening. The two new workflows above remain specifications for 8.2. No live verification ran.

## 8.2 · Interpret the turn and validate the proposed values

**Files** [prompt.ts](../../apps/api/src/planning/prompt.ts), [live.ts](../../apps/api/src/planning/live.ts), [recordings.ts](../../apps/api/src/planning/recordings.ts), [planning.ts](../../apps/api/src/planning.ts), [intent.ts](../../apps/api/src/planning/intent.ts), [language.ts](../../apps/api/src/planning/language.ts), [suggestions.ts](../../apps/api/src/planning/suggestions.ts), [calendar.ts](../../apps/api/src/planning/calendar.ts), [criteria.ts](../../packages/shared/src/criteria.ts), [schedule.ts](../../packages/shared/src/schedule.ts) and [place lookup](../../apps/api/src/geography/lookup.ts).

### Start with the two parent examples

- [ ] On the development branch, implement the two 8.1 cases through the real planner, form and search path first. Use recorded replies and injected fake transport. Bring forward only the v3 fields, catalog evidence, eligibility checks and Angular behavior needed for these paths from 8.3. Reuse those changes when expanding coverage. Do not select an interpreter by matching the message.
- [ ] Replace the remaining linguistic checks once both paths work. The model supplies final values, original interest labels and supporting excerpts. Omitted fields stay unchanged. Only the application can authorize actions, make venue claims, dispatch search or generate the English UI reply.

### Keep the existing endpoints

- [ ] Extend the strict [planning contract](../../packages/shared/src/planning.ts#L34) and [Fastify route](../../apps/api/src/app.ts#L120) on `POST /api/plan`. The current reader accepts an omitted version or 2 and rejects new response fields. The updated browser sends `conversationVersion: 3`. Use one interpreter and project its response for the requested version. Reject unknown versions before provider I/O.
- [ ] In v3 return only changed fields, pending items, proposals and requested actions as needed. Add exclusion identities and unavailable days as described in 8.3. Return `refreshRequested` only for explicit refresh intent. Echo the submitted revision for the browser to check. Automatic readiness is an Angular decision. Reserve the existing `searchRequested` behavior for legacy callers.
- [ ] Preserve unversioned and v2 request and response shapes, including nested fields and existing clears. If a legacy client cannot represent a restriction or required confirmation, return a compatible unsupported reply, preserve pending state and issue no unsafe edit or search. Never silently omit the restriction. Use the existing `POST /api/search` with optional exclusion criteria. Verify old request, response and error fixtures with their original strict readers. Deploy API support before the new client.

### Resolve only what requires application data

- [ ] Keep live transport responsible for bounded I/O, decoding, refusal handling, timeouts and accounting. Apply the same structural, evidence and domain checks to recorded and live observations. Reject unknown operations, malformed envelopes and invalid targets. Isolate independent valid edits when safe. Reject linked changes together on failure.
- [ ] Remove `supported`, `matchesQuantity`, `numericText`, `permitsEdit`, `correctInterest`, `recordedLikes`, `offerQuestion`, handwritten synonym and priority checks, local suggestion inference, provider-identity exemptions and all pre-provider free-text shortcuts. Remove the evidence translation dictionary. Keep calendar and arithmetic helpers operating on typed values.
- [ ] Use only the approved context from 8.1. For “increase by 20%” use the local saved amount and basis or ask if the base or rounding is unclear. For “second interest” return a position. Resolve it against the full saved badge order at the submitted revision. Preserve unresolved references without guessing.
- [ ] Replay explicit synthetic observations by normalized exact message and scenario state. Preserve demo flows, offer suggested supported turns and keep the full form available. Unrecorded paraphrases give an honest unsupported response with no edit or network fallback. Never derive recordings from held-out expectations.

### Calculation boundaries

| Model supplies                                             | Application performs                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Final count, explicit delta or optional counted components | Verify arithmetic, bounds and known base. Two saved adults changed to four gives four. Adding four gives six. For twins, four friends and one sibling, verify 2 + 4 + 1 = 7. Let the model identify relationships and possible overlap. Never add a host by default. |
| Corrected value, unresolved options or estimate            | Apply the final value. Invalidate its earlier suggestion. Clarify contradictory values. Preserve explicit zero, distinguish group ages from birthday age and never infer interests from composition.                                                                 |
| Calendar components, weekday or relative offset and anchor | Use the injected Bonn day or selected date. Check leap years, rollover, past dates and contradictory weekdays. Confirm uncertainty.                                                                                                                                  |
| Time and duration bounds, amount and basis                 | Reuse existing windows and integer minor units. Preserve strict bounds at supported precision or clarify. Never silently change basis. Resolve basis-only replies against the pending amount.                                                                        |
| Event destination, scope, offer positions or names         | Resolve ZIPs and places using catalog data. Distinguish scope preference from a geographic expansion. Send normalized positions or literal names to the browser.                                                                                                     |

### Preserve the scope of negation

The model returns the intended net changes, with evidence including the negative clause and its target. Record both parent examples below in the offline demo, including initial and refinement turns. Add field-specific distinctions only where the effect differs. Examples describe meaning, never a vocabulary to scan.

| Parent's intent                                                  | Structured effect                                                                                                                         |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| “Anything but painting would be fine.”                           | Exclude painting, even with no positive interests. Never add it as a wish or semantic query.                                              |
| “Remove painting from our wishes.” / “Painting isn't essential.” | Clear a positive wish / relax its strength subject to protection. Neither creates an exclusion.                                           |
| “We'd rather do something else.” / “Don't remove painting.”      | Clarify an unclear target if needed / leave painting alone. A soft dislike alone never bans an activity or boosts it.                     |
| “No painting, but puzzles would be great.”                       | Exclude painting and add puzzles in the same edit. No intermediate search.                                                                |
| “We definitely cannot come tomorrow.”                            | Return an unavailable day anchored to local today plus one, never a selected date, a positive suggestion or a command to cancel the plan. |
| “Not tomorrow, Friday instead.”                                  | Resolve the rejected and proposed days independently. Use a clear distinct replacement. Clarify a collision or uncertain replacement.     |
| “Don't change the date.” / “No adults.” / “No more than €250.”   | Respectively preserve the date, record zero adults, or retain an upper bound with a known basis. No date exclusion or generic clear.      |

The model resolves corrections. If proposed values still conflict for the same target, keep the last committed state, prevent a conflicting search and ask one question. Do not select by array order. An unrelated answer can still update the draft. Unsupported binding negatives stay visible for review. Food remains advisory.

### Recover without losing the plan

The [route](../../apps/api/src/app.ts#L159) currently maps provider exceptions to a generic 503, [post](../../apps/web/src/app/search-client.ts#L33) drops non-success bodies and [send](../../apps/web/src/app/app.ts#L751) offers the same retry for every failure. For v3, map failures to bounded codes in Fastify and validate the safe code in the browser. Keep provider diagnostics server-side.

| Condition and safe result                             | Browser response                                                                                           |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Message or serialized input too large (`input_limit`) | Keep the editable message. Offer shortening or the form. No provider reservation, send or unchanged retry. |
| Temporary outage or timeout (`planning_unavailable`)  | Preserve the message and offer explicit retry or manual editing. Never retry automatically.                |
| Usage limit exhausted (`usage_limit`)                 | Explain that chat is unavailable and keep editing via the form. Suppress immediate retry.                  |
| Unclear interpretation (`clarification` outcome)      | Return a normal clarification for the specific field. Retain the last valid value.                         |

Preserve the draft, pending items and prior results on failures. Reject malformed or unknown error bodies safely. Expose no prompt, credentials, raw provider payload or internal error text in the browser or telemetry.

**Exit** Both initial end-to-end cases pass with recordings and fake transport. Legacy readers accept their responses. Pure calculations receive no sentences. Valid live-mode turns formerly handled locally make one fake send, demo and CI make zero external requests and malformed output causes no retry. Test all four recovery paths through the route and UI.

## 8.3 · Apply changes, exclusions and confirmations once

**Files** [shared planning contract](../../packages/shared/src/planning.ts), [planning.ts](../../apps/api/src/planning.ts), [API route](../../apps/api/src/app.ts), [Angular planner](../../apps/web/src/app/app.ts), [offer presentation](../../apps/web/src/app/offer-presentation.ts), [plan protection tests](../../tests/unit/plan-protection.test.ts) and [browser tests](../../tests/e2e/shell.spec.ts).

### One session and one search decision

- [ ] Keep the existing reactive form, pending items, unavailable ISO days and revision together in Angular page memory. Keep the last applied search, its readable results and history separate. Derive missing, paused, ready and stale states. Reset and reload clear the session. No additional persistence or reducer.
- [ ] Validate the sparse changes and resulting draft together. Commit linked changes atomically and preserve independent facts. Use one pure readiness check in [shared planning](../../packages/shared/src/planning.ts) for occasion, resolved place, valid available day, pending date review and unresolved binding non-food issues. Optional estimates and advisory food never block exploration.
- [ ] Route chat, [form saves](../../apps/web/src/app/app.ts#L371), confirmation, dismissal, Undo, [restoration](../../apps/web/src/app/app.ts#L445) and widening through one Angular decision before [find](../../apps/web/src/app/app.ts#L784). Replace overlapping [chat conditions](../../apps/web/src/app/app.ts#L748). A ready change triggers one initial search. An explicit refresh or accepted restoration can refresh unchanged criteria. Releasing the last blocker runs a deferred search once if a changed plan still needs results. An unchanged badge, question alone, dismissal that releases no deferred change or stale response starts zero searches. Pagination uses only the applied snapshot.
- [ ] Make unresolved conditions individually addressable. The [pending contract](../../packages/shared/src/planning.ts#L17) and [cancelChange](../../apps/web/src/app/app.ts#L146) currently operate by category. Two activity requirements such as wheelchair access and a quiet room must survive independently. Reuse a unique field when sufficient, otherwise retain a short display label and page-local key per issue. Resolve only the targeted item. Ask which one if ambiguous. Do not send keys or saved labels to the model.
- [ ] Bind proposals to their target and revision. Invalidate affected proposals on edit, reset, supersession, reranking or navigation. Keep unrelated pending items and readable prior results. Require only occasion, date and resolved place for exploration, subject to unresolved binding conditions. Discard late replies. Preserve the manual path when provider interpretation fails.
- [ ] Remove browser ordinal and grouped-reference parsing. Resolve positions and names only against the submitted visible list. Reject hidden, ambiguous, duplicate or stale references. Compare two or three distinct activities. Answer from catalog evidence before refreshing a compound edit. Never let a comparison response silently swallow an independent change.

### Match interests across languages

- [ ] Preserve the literal display label separately from an optional canonical `catalogKey` for positive and negative interests. Reuse the current interest `value` as the label. An unrecognized positive interest stays editable and can participate in semantic ranking. Do not restrict the model to the preset list.
- [ ] The model may suggest a key, for example “Malen” → `painting`. Validate it against the reviewed activity keys supported by this catalog. Reuse the demo vocabulary for supported keys without another query. [The generic identifier](../../packages/shared/src/catalog.ts#L3) accepts any nonempty string, and the [editor presets](../../packages/shared/src/criteria.ts#L6) alone do not establish coverage. Keep the validated identity through edits and history. Recheck a changed label. Avoid a translation service, keyword lists, title parsing and fuzzy or vector-based exclusions.
- [ ] Add a bounded `excludedInterests` list to the draft and v3 patch. For exclusions require a supported key before applying. Preserve the label for review and deduplicate by key. Project excluded items to keys for search. Reuse the same key validation for draft and search. Match positive wishes by supported key when available, preserving their labels for display and semantic ranking. Default to empty on a new draft. Omission preserves saved entries and an explicit empty list requests clearing. Reject contradictory positive and negative keys after merging.
- [ ] If the target is unsupported, ambiguous or broader than the parent requested, explain the gap and ask one question. Offer a supported choice, editing or explicit dismissal before resuming a binding request. “No face painting” must not silently ban every painting activity. A valid key alone cannot prove semantic equivalence. Evaluate these mistakes as interpretation failures.
- [ ] Reuse the [interest editor](../../apps/web/src/app/editor.ts) and [badges](../../apps/web/src/app/planner.ts). Apply a clear new exclusion immediately, show **No painting** and atomically remove a conflicting optional wish with that key, including “Malen”. Require confirmation to replace a required wish or lift an existing exclusion via chat. Never silently revive an old wish. Repeated exclusions are idempotent. Include them in earlier-search differences and snapshots. On restore, show any restriction that would be lost and obtain explicit consent.

### Verify activity evidence before filtering

All 44 active [demo offerings](../../database/fixtures/bonn.json) currently have one tag. Twelve have `painting`, including “Family printmaking”. Presets `animals` and `printing` have no active tagged offers. [Evidence preparation](../../apps/api/src/catalog/evidence.ts#L100) carries bundled tags when identity matches. An identity match alone does not establish that every tag describes participation.

- [ ] Audit all active tags against the synthetic activity facts. Correct confirmed errors together with their evidence. Record uncertainty when a tag lacks support. Add a multi-activity example, two different packages at one venue and missing, expired and conflicting evidence to [catalog tests](../../tests/unit/catalog.test.ts). Keep the existing `interest_ids` storage and evidence batch. No inference from titles or new database objects.
- [ ] Evaluate one offering at a time in [shared eligibility](../../packages/shared/src/eligibility.ts#L135). Use a distinct parental reason before classifying alternatives. Keep venue restrictions and food policy separate.

| Current offering evidence                                    | Result with an explicit exclusion                                                                                                                       |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Confirms the excluded activity, including in a mixed package | Exclude the offering from every group. A normal required mismatch would incorrectly leave it in **Other options**.                                      |
| Supports a different activity with no known conflict         | Retain normal eligibility. Keep separate packages at the same venue. Never claim a guarantee of absence.                                                |
| Missing, stale, conflicting or inadequate activity facts     | Show uncertainty. Use **Worth checking** when otherwise eligible and omit from confirmed counts. Preserve proven disqualifications and other conflicts. |

- [ ] Apply the rule before the [search buckets and counts](../../apps/api/src/search/index.ts#L119). Check recommendations, alternatives, uncertain results, top three, subsequent pages, comparison selections, widening counts and zero-result explanations. Never relax exclusions to fill a page. Reuse the existing batch, with no additional SQL round trip, generation or embedding for an exclusion alone. Bump the [ranking version](../../apps/api/src/search/rank.ts#L17), reject stale cursors and benchmark the changed eligibility path. Positive ranking weights stay unchanged.

### Unavailable days and date review

- [ ] Return a bounded optional `unavailableDates` list of newly rejected ISO days in v3, separate from the positive patch and suggestions. Merge it with the current session even when the draft patch is empty. Resolve each typed offset once with the injected Bonn clock. Keep each resulting day in page memory for this plan, independent of the selected date and last results. Deduplicate days, preserve across unrelated edits and midnight, clear on explicit reinstatement or reset. No database or negative date query is needed. Search still takes one valid exact date.
- [ ] For “We definitely cannot come tomorrow.” show the actual day as unavailable and an accessible **Choose another date** action in the chat review area. Open the existing picker on activation. If no day was chosen or the selected day conflicts, leave the draft date unset, invalidate a conflicting suggestion and mark old results as previous. Closing the picker never reinstates that day. Zero new searches until a valid date is committed.
- [ ] If a different valid date is already selected, keep it and offer **Keep Saturday** (using the actual day) or **Change date** without refreshing an unchanged search. If there is a distinct tentative date, allow confirmation or editing. A clear distinct replacement in the same turn applies immediately. Do not guess the next free day.
- [ ] Use the same readiness check for every path. History and Undo never overwrite current availability. If restoring 10 January after ruling it out and choosing 17 January, retain 17 January until the parent chooses another day or explicitly reinstates 10 January. Offer both actions. A conflicting selection requires confirmation. Reinstatement alone does not select a date. Ignore late replies and apply a confirmed choice once.

### Proposed interaction policy

| Change                                                                                             | Behavior                                                                                                                                                           |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Ordinary date, attendance, destination, wish or new unambiguous exclusion                          | Apply immediately and show badges unless this would relax an existing restriction.                                                                                 |
| Factual question alone                                                                             | Answer from current evidence. Preserve the draft and make zero searches.                                                                                           |
| Select an unavailable day or lift a saved exclusion in chat                                        | Show the affected restriction and require explicit reinstatement or removal.                                                                                       |
| Remove or replace one optional preference                                                          | Apply with the existing temporary Undo control. Restore the exact previous value and priority. Do not offer Undo for newly detected values.                        |
| Estimate or tentative change                                                                       | Offer the editable candidate with Confirm and dismissal. Keep the saved value until acceptance.                                                                    |
| Ambiguous target, alternatives or incomplete budget                                                | Ask one focused question. Pause new results only for missing or ambiguous essentials and unresolved binding non-food conditions. Food remains advisory.            |
| Weaken or remove a binding restriction, clear multiple saved criteria, withdraw a blocker or reset | Require an explicit UI action showing the exact effect. Preserve the existing reset dialog and Restore previous preferences behavior for eligible committed edits. |
| Chat-requested widening, including a named expansion to the parent area                            | Check the current target, scope and availability. Offer one trusted confirmation. Existing direct widening buttons remain one click.                               |
| Invalid evidence, stale revision, unavailable action or malformed response                         | Reject unsafe changes. Keep the current plan and questions. Report a bounded reason.                                                                               |

Check protected effects by comparing the affected fields before and after the edit. Include raising a required €250 cap to €300, changing its basis, removing or replacing a required activity, changing a required exact start, lifting an exclusion and replacing a district with its parent. Use the existing typed constraints and place hierarchy. Ask if effects cannot be compared safely. Never depend on a model's claim that consent was granted. A direct, clearly labelled UI action authorizes its displayed effect once.

**Behavior change requiring review.** The [existing widening test](../../tests/e2e/shell.spec.ts#L1219) expects a clear named expansion to apply immediately. With linguistic consent checks removed, the model alone cannot authorize expansion. Confirm the new interaction before changing that test. Verify both an action request and an ordinary location edit that would have the same widening effect. Never offer widening from a mandatory scope.

**Exit** Desktop and mobile tests verify actual offering IDs, focus and keyboard recovery, optional Undo, protected changes, stale replies and confirmations, and zero or one search per decision. Test a valid but misleading excerpt that requests a protected change. Exercise both parent examples in the offline demo and via injected live observations, including German and mixed equivalents. Verify manual recovery and preservation of unrelated criteria. [Integration tests](../../tests/integration/search.test.ts) and the [benchmark](../../tests/benchmark/search.test.ts) verify zero confirmed excluded offers across all buckets and pages, correct distinct venue counts, stable paging, cursor restart, no extra per-offer queries and the [MVP performance targets](../MVP.md#release-checks).

## 8.4 · Verify the implementation revision offline

- [ ] Run the regression matrix with independent expected states. For each family include initial planning and refinement, equivalent paraphrases, omitted or contradictory observations, and plausible but wrong model outputs. Separate guardrail tests from quality measurements. Fake transport proves application behavior only.
- [ ] Audit every remaining reader of message and quote text against the trust boundary. Test that decision and calculation functions receive no raw language. Remove unused modules, exports and transitional adapters. Update [offline evaluation tests](../../tests/evaluations/conversations.test.ts) and tests that previously expected free-text shortcuts to bypass live interpretation.
- [ ] Measure final prompt, input, schema and output sizes, changed routing and maximum cost against 8.1. Test missing configuration, exhausted limits, refusal, malformed responses, timeout, lost accounting and privacy redaction. Verify demo isolation even with live credentials configured.
- [ ] Use Git as the rollout boundary. Keep the previous revision available. On a development branch verify the prompt, schemas, API, browser, catalog and recordings together. Record the clean commit used for evaluation. No candidate selector, parallel interpreter, shadow request, permanent feature flag or extra release service.
- [ ] Document changes to live routing, offline replay, request limits, UI confirmations and contract compatibility in [architecture](../ARCHITECTURE.md), [decisions](../DECISIONS.md), [trial protocol](07-live-interpretation-trial.md) and [roadmap](README.md). Verify fixture mode and rollback to the previous compatible revision, including cursor restart. Never silently retry a live turn through another interpreter.

**Exit** All applicable checks pass. Preserve 100% of unrelated committed criteria. Verify zero unauthorized transmissions, local language interpretation after extraction, searches on unavailable days without reinstatement and silent limit increases. Record prompt, schema, interpreter, scoring and suite digests, test results, differences and residual risks. Offline acceptance establishes neither provider schema acceptance nor live quality, latency or release approval.

## Regression matrix

| Scenario                                                                            | Expected behavior                                                                                                                                                                       |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Correct four adults after two, including a phrase naming both counts                | Replace with four. An explicit addition of four gives six. An unknown base requires clarification.                                                                                      |
| Approximate six, then a confirmed total of nine in the same turn                    | Nine supersedes the estimate. Unresolved alternatives produce no arbitrary total.                                                                                                       |
| A pair of grandparents, a guardian or an unfamiliar family term                     | The same typed count has the same result in every language. No role dictionary in application code.                                                                                     |
| A €30 total replaces €40 per child                                                  | Show €30 total. If the operation omits a necessary basis, obtain it before applying a binding change.                                                                                   |
| No earlier than 15:00, at most 90 minutes                                           | A 16:00 start and a 60-minute duration satisfy the corresponding bounds.                                                                                                                |
| Preferred district, plain district, mandatory district, home address                | Preserve three distinct scopes. Background information does not set the destination. Widening requires an offered and confirmed action.                                                 |
| A catering search versus a question about cake fees                                 | Apply the advisory wish or answer the requested fact for a unique visible offer. Never manufacture a fee.                                                                               |
| Custom interest and “anything but painting” after a positive painting wish          | Preserve the custom interest, show **No painting**, refresh once if ready. No tagged painting in any result group, comparison or widening count.                                        |
| Painting and puzzles at one venue, mixed package, missing tags, all offers excluded | Retain separate puzzles, exclude the mixed package, disclose uncertainty and explain empty results without loosening the filter.                                                        |
| Saved “Malen”, then “anything but painting”                                         | Reconcile the supported key, keep the display label, remove the conflicting optional wish and refresh once. A binding conflict requires confirmation.                                   |
| Unsupported activity, ambiguous subtype or a single activity with many tags         | Clarify unsupported hard exclusions. Do not ban a broader category. Confirmed excluded components disqualify a mixed offering.                                                          |
| “No painting” / “painting is fine again” / “don't remove painting”                  | Exclude / confirm lifting the exclusion without adding a wish / preserve the saved wish. Repeating an unchanged instruction makes zero searches.                                        |
| Tomorrow is unavailable, across month and year boundaries                           | With a Bonn clock of 31 December 2026 reject 1 January 2027. Test no date, selected, suggested, unrelated and explicitly replaced dates. Search only for a valid committed replacement. |
| Picker dismissal, stale confirmation, restoration and an unrelated follow-up        | Never silently select the unavailable day. A valid replacement triggers one search when otherwise ready.                                                                                |
| Two unresolved activity constraints sharing a category                              | Resolving or dismissing one preserves the other. No premature search.                                                                                                                   |
| Model claims permission using a valid but misleading excerpt                        | No protected action without trusted confirmation. Count ordinary unguarded semantic mistakes as evaluation failures.                                                                    |
| Binding unsupported condition plus an independent count                             | Save the count, keep the pause and resume once after the specific issue is resolved.                                                                                                    |
| Removing one optional wish versus clearing several or weakening a cap               | Undo is available for the single optional edit. Protected changes await explicit confirmation.                                                                                          |
| A relative budget change or a reference to a custom interest                        | Use the known local base or unique saved position. If the base or target is missing, clarify without transmitting additional private context.                                           |
| An unsupported offline paraphrase, provider failure or stale reply                  | No fallback call or unsafe mutation. Preserve the form and existing pending issues.                                                                                                     |

## Verification and approvals

After each applicable milestone run checks from the repository root with synthetic data, fake transports and a dedicated test database. Record results and deviations here.

- API, contract and interpretation — `npm.cmd run build:server`, `npm.cmd test`, `npm.cmd run test:integration`, `npm.cmd run test:evaluations`.
- Search eligibility and ranking — `npm.cmd run benchmark:search` plus relevant unit, integration and cursor tests.
- UI and end-to-end behavior — `npm.cmd run build` and `npm.cmd run test:e2e`.
- Every code change — `npm.cmd run lint`, scoped Prettier, staged, unstaged and untracked review, and `git diff --check`.

**Review points**

1. At the end of 8.1 review the measured provider schema, context allowlist, increased routing, exact offline replay and v3 compatibility. Confirm the proposed evidence policy, session availability, Undo and named widening interaction before implementing affected paths. New provider disclosures, spending or quota increases need separate approval.
2. Before Milestone 9 freeze corrected expectations, scorer and suite digests, review the verified Git revision and agree trial limits. Preserve historical reports.

## Milestone 9 · Separate paid verification

A changed interpreter or schema requires a new baseline. Never treat incompatible reports as a prompt-only comparison. Follow the [trial protocol](07-live-interpretation-trial.md#5-verification) with fresh authorization for the smoke check, each version and supplement, current rates, settings, retention and ceilings. The December 28 approval is exhausted. Preserve first attempts and partial reports. Stop on critical failure, exhausted limits, provider failure or uncertain accounting. Never retry for a better score.

Use at least 30 independent unseen synthetic conversations in each group (English, German and mixed) on each pass. Include positive and negative minimal pairs, negated actions, multiple clauses, corrections, unavailable dates, mixed-language switches and ambiguous references. Treat silently dropping or reversing a binding exclusion, inventing one or choosing a declared unavailable day as critical. Report these separately from structural failures. Paraphrases of one scenario and repeat passes do not add independent cases. Treat 30 as a minimum acceptance sample. One failed conversation changes the rate by 3.3 percentage points at that size. Report denominators, limitations and separate all-turn and provider-only results. Mark insufficient, incomplete or absent samples unverified.

On each of two passes require at least 95% fact accuracy, 90% fully correct conversations, full preservation and zero critical failures for each suite and each qualifying language group. Require provider interpretation p95 below five seconds and spending within approved limits. Publish observed outcomes separately from browser behavior and catalog latency. Run only on the same clean Git revision verified in 8.4. Keep the previous revision on incomplete or failed verification. After acceptance, merge the verified changes. If rollback is needed, revert that change and restore the matching fixtures. Fixture mode remains available.
