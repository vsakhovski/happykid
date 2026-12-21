# Phase 04 · Offering evaluation and price estimation

**Status** Verified on 2026-12-19 · **Requires** [Phase 02 catalog](02-database-and-catalog.md) and [Phase 03 location contracts](03-geographical-search.md) · **Next** [Phase 05 ranking](05-venue-search-and-ranking.md)

The exploration-first design was accepted on 2026-12-18. Implementation approved on 2026-12-19 against baseline `61e0e73` and the staged plan. This plan covers [FR-PLAN-01–02, FR-SEARCH-01–03, FR-PRICE-01–03 and FR-REC-01](../PRODUCT.md) and prepares [M02, M03, M05 and M14](../MVP.md#release-checks).

## 1. Objective and architecture

Give the parent useful information early. A venue that allows cake but prohibits meals remains an option when bringing both is a wish. If the parent makes outside meals mandatory, that same evidence proves incompatibility. Changing a wish should never alter the facts on the card.

### Starting point before Phase 04

Phase 02 supplies 22 synthetic venues, 33 offerings and 140 evidence records. The shared catalog already represents age and attendance limits, supervision, independent food policies, start times and six price bases. Phase 03 supplies a resolved search location and geographically scoped candidates. Neither phase evaluates family preferences.

The catalog has dedicated evidence keys for price and outside cake. Identity excerpts also contain age, schedule and supervision details. The current schema cannot distinguish every advisory age, schedule mode or conditional charge. All 21 active birthday packages currently share one timetable. Both climbing excerpts contradict their supervision ratio.

### Technical approach

Reuse browser-safe TypeScript and Zod. Let the API prepare the relevant evidence once per batch. Pass typed facts into pure functions. This keeps money, supervision and eligibility consistent between form and chat. No database or provider calls, logging side effects or text generation inside the evaluator.

```mermaid
flowchart TD
    A[Occasion, date and resolved place] --> B[Validate draft and prepare context once]
    C[Catalog and current evidence] --> D[Prepare facts by subject]
    B --> E[Evaluate one offering]
    D --> E
    E --> F[Check rules, assess wishes and estimate costs]
    F --> G{Proven hard conflict?}
    G -->|Yes| H[Excluded with reason]
    G -->|No| I{Mandatory check unresolved?}
    I -->|Yes| J[Needs confirmation with question]
    I -->|No| K[Eligible with conditions and trade-offs]
    J --> L[Phase 05 ranks local groups separately]
    K --> L
```

### Affected components

| Location                                                            | Responsibility                                                                            |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `packages/shared/src/criteria.ts`                                   | Draft schemas, exploration validation and preference strengths                            |
| `packages/shared/src/eligibility.ts`                                | Constraint checks, match assessments, conditions and open questions                       |
| `packages/shared/src/pricing.ts`                                    | Published terms, estimates and target or cap comparison                                   |
| `packages/shared/src/schedule.ts`                                   | Berlin-local session and duration checks                                                  |
| `packages/shared/src/catalog.ts` and `packages/shared/package.json` | Reuse existing contracts, add only required optional fact shapes and browser-safe exports |
| `apps/api/src/catalog/fixtures.ts` and `evidence.ts`                | Validate additional evidence, index current facts and preserve provenance                 |
| `database/fixtures/bonn.json` and test fixtures                     | Correct climbing supervision and exercise different offer policies                        |
| `tests/unit/` and `tests/integration/`                              | Decision tables, evidence, replay and catalog regression checks                           |

Use existing JSONB price rules and typed evidence values for any additional policy facts. Keep existing rows readable. Avoid a new table, migration, rule engine or dependency. Keep the approved Phase 03 endpoint and membership rules unchanged.

## 2. Eligibility rules

### Event criteria

Use the [shared draft](../ARCHITECTURE.md#planner-and-interaction-model) and validate once per search.

| Question                         | Rule                                                                                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Can the family explore?          | Require occasion, calendar date and one resolved ZIP, district or city. Ask only for missing essentials.                             |
| Can a particular fit be checked? | Use supplied ages and attendance. Otherwise show published limits and offer refinement. Never present an unchecked fit as confirmed. |
| Can a price be calculated?       | Calculate supported components independently. Keep the rate, inclusions and open charges when the final total is unknown.            |

- Keep child count, ages, adult count, food, interests, adult plans, budget, time and duration optional. Preserve zero adults, unanswered values, explicit clears and flexibility. Reject malformed supplied data with field-specific issues. Never reject a search simply because an optional value is absent.
- Count participating children including the birthday child once. “Our daughter and five friends” gives six. Show the interpretation and allow correction. Never add one to a stated total. Leave an ambiguous count blank. If both an exact count and complete age list are supplied, validate their consistency. An inclusive range supplies bounds, not individual ages.
- Use Preferred by default for a stated wish, Important for emphasis and Required only for an explicit must-have. Preserve Phase 03 location intent separately. A preferred or important mismatch may affect order only.
- Keep catalog rules independent of wishes. A venue's supervision requirement remains visible even when the parent stated no adult preference.

### Evaluation contract

```typescript
type Eligibility = 'eligible' | 'needsConfirmation' | 'excluded';

interface CriterionMatch {
  criterion: Criterion;
  strength: 'preferred' | 'important' | 'required';
  match: 'strong' | 'partial' | 'unknown' | 'mismatch';
  reasonCode: ReasonCode;
  evidenceIds: string[];
}

interface OfferingEvaluation {
  venueId: string;
  offeringId: string;
  eligibility: Eligibility;
  matches: CriterionMatch[];
  requirements: VenueRequirement[];
  price: PriceEstimate;
  uncertainties: UnresolvedFact[];
  bookingAvailability: 'unconfirmed';
}
```

Use closed criterion and reason codes with typed parameters. Each venue requirement carries its published terms, evidence IDs and check result (satisfied, contradicted, unresolved or unchecked). Each unresolved fact identifies what to ask, who can answer (parent or venue), its evidence and whether it blocks a mandatory check. Reasons must explain numbers such as requested attendance, maximum capacity or excess cost. English wording belongs in the presentation layer.

| Situation                                                                                            | Result                                                                         |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Confirmed admission violation, closure, archived record or proven failure of an explicit requirement | Excluded, even when other facts are unknown                                    |
| No hard failure but a necessary check is unresolved                                                  | Needs confirmation with the specific question                                  |
| Missing optional family input                                                                        | Leave that check open. Show published conditions and any provable constraints. |
| Advisory mismatch, uncertain wish, price unavailable without a cap or booking slot unconfirmed       | Remain eligible unless another mandatory condition fails                       |

A partial match cannot satisfy a required condition by score. Separate a proven shortfall from an unresolved fact. No score threshold removes an eligible option.

### Age, occasion and capacity

- Match supported occasion IDs independently of offering titles. Use an activity's real restrictions, never a keyword or vector to establish admission.
- Apply confirmed age limits to every supplied age or both range endpoints. Record advisory guidance separately for ranking. Ambiguous wording never proves a prohibition.
- Check child limits separately from documented participant limits. Count adults for total-attendance bounds. Do not equate observers with paying activity participants without evidence. If a necessary distinction is unclear, surface a question.
- Omitted optional ages or counts alone leave fit unchecked. With known group data, missing essential capacity evidence may need confirmation. Do not assume unlimited capacity.
- A known child count and required adult minimum can already prove a total limit impossible. Otherwise distinguish feasible from confirmed when a published total limit depends on unknown attendance.

### Supervision — confirmed

Calculate required adults using the strictest applicable rule.

```text
requiredAdults = max(
  minimumAdults,
  ceil(childCount / childrenPerAdult)
)
```

Use whichever documented rules apply. If the count is missing, display the ratio without inventing a headcount. A missing policy is distinct from a confirmed minimum of zero.

**An unknown adult count does not independently prevent a recommendation.** Display the minimum supervision requirement and request confirmation only when another mandatory condition depends on attendance.

| Requirement                               | Adult count | Result                                                                                   |
| ----------------------------------------- | ----------: | ---------------------------------------------------------------------------------------- |
| Minimum one adult                         |     Unknown | Recommended with condition                                                               |
| Minimum one adult                         |           0 | Excluded                                                                                 |
| One adult per five children, ten children |           1 | Excluded                                                                                 |
| One adult per five children, ten children |           2 | Satisfied                                                                                |
| Missing supervision policy                |     Unknown | Needs confirmation when safe participation or a required adult arrangement depends on it |

Evaluate capacity feasibility even when attendance remains unknown. Exclude an offering if the children and mandatory supervising adults already exceed its total capacity.

#### Climbing fixture correction — confirmed

Update both climbing offerings and their corresponding evidence excerpts.

- Require one supervising adult per five children.
- Require supervising adults to remain with the activity.
- Preserve the existing 8–14 participant limits.
- Preserve the advertised child-count bounds and derive effective capacity during evaluation.

| Children | Required adults | Minimum participants | Capacity outcome |
| -------: | --------------: | -------------------: | ---------------- |
|        6 |               2 |                    8 | Feasible         |
|       10 |               2 |                   12 | Feasible         |
|       11 |               3 |                   14 | Feasible         |
|       12 |               3 |                   15 | Excluded         |
|       16 |               4 |                   20 | Excluded         |

These counts apply to the group package. The birthday package retains its separate ten-child maximum.

### Date, time and duration — confirmed

Use Europe/Berlin local calendar dates and native `Intl` functionality.

Check inclusive validity dates and dated replacement hours or closures before weekly hours. Distinguish the following evidence.

| Schedule       | Evaluation                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Fixed sessions | Test only published starts. A complete timetable ruling out the requested day excludes the offer.                         |
| Flexible       | Consider compatible starts within confirmed activity windows and venue hours.                                             |
| By arrangement | If the requested day is supported, show the arrangement condition. An unverified required start needs confirmation.       |
| Unknown        | Venue opening alone cannot establish that the party is offered. Distinguish an explicit closure from incomplete coverage. |

**Time and duration are wishes unless explicitly required.** Support start windows and duration bounds. A required start of 14:00 or duration of 120 minutes must match exactly. For a required window, evaluate all constraints on the same session. Retain alternatives to a preferred start or duration and explain the actual schedule.

The whole activity must fit within one opening interval. Ending at closing time is valid. Test breaks, date overrides, daylight-saving gaps and repeated hours without relying on the server timezone. Keep booking availability unconfirmed on every card.

### Food and adult activities

Evaluate catering, outside meals and cake independently. For a wish, confirmed permission is a strong match, a prohibition is a visible mismatch and missing, expired or conflicting facts are unknown. For a requirement, exclude confirmed prohibitions and request confirmation of unknown permission.

Distinguish staying together, some adults spending time separately and all adults leaving the activity for an on-site facility. For some to separate, enough supervisors must stay. For all to separate, the offer must explicitly permit it. Require evidence of the facility and permission. A parent lounge alone proves neither permission nor supervision. Keep unverified plans as open questions and omit this preference if unanswered.

### Evidence

Prepare evidence once per catalog batch.

- Ignore superseded observations.
- Evaluate expiration against the injected search clock.
- Preserve supporting evidence IDs.
- Treat conflicting current evidence as unresolved.
- Prevent stale mandatory facts from establishing eligibility.
- Keep optional factual uncertainty separate from mandatory requirements.

Use the fixture clock of 1 April 2027 at 10:00 Europe/Berlin for freshness. Use the event date for tariff and offering validity. Reject unsupported claims even if an old cached price or policy is still present in the catalog.

Scope evidence to the right subject and fact. Use dedicated price and cake records where applicable. Existing identity excerpts can support documented schedule, age, capacity or supervision terms only when they cover that fact. Use explicit typed mappings for these fixtures. Do not parse prose at search time. Preserve independent evidence where one observation expires.

## 3. Pricing and budget comparison

Use integer EUR cents throughout.

```typescript
interface PriceEstimate {
  status: 'free' | 'exact' | 'minimum' | 'range' | 'partial' | 'unknown';

  currency: 'EUR';
  minimumMinor: number | null;
  maximumMinor: number | null;
  components: PriceComponent[];
  unresolvedCharges: string[];
  evidenceIds: string[];
}
```

### Supported calculations

| Basis           | Calculation                                                              |
| --------------- | ------------------------------------------------------------------------ |
| Free            | Explicit zero                                                            |
| Package         | Base amount plus applicable participant extras                           |
| Per child       | Child count multiplied by child rate                                     |
| Per participant | Count covered by the published tariff multiplied by the participant rate |
| Minimum         | Confirmed lower bound                                                    |
| Range           | Confirmed lower and upper amounts                                        |

Filter rules by event date. Apply included headcounts before extras and minimum spending requirements before mandatory fixed fees. Guard arithmetic against overflow. Each price component identifies its rate, units, included quantity, applicable count, subtotal, evidence and whether mandatory, conditional or optional.

Include unavoidable charges once. Add conditional charges when triggered by the chosen arrangement, such as a required catering service. A wish for catering alone does not select a paid option. List optional services separately. An unknown triggered fee leaves the total open. A free workshop can still have paid extras. Never invent a per-child tariff by dividing a package price.

Return partial or unknown pricing when multiple applicable rules conflict.

### Unknown adult attendance

For Demo Clay Studio, the expected outcomes are as follows.

| Adults  | Expected outcome                                                    |
| ------- | ------------------------------------------------------------------- |
| Unknown | €220 for ten children + €8 per adult, minimum one supervising adult |
| 1       | €228                                                                |
| 4       | €252                                                                |
| 0       | Excluded by supervision                                             |

Use the mandatory supervision count to establish a provable minimum cost without assuming actual attendance.

The climbing birthday package for ten children requires two adults and costs €14 per participant plus a €12 mandatory fee.

- Minimum feasible price is €180.
- Four adults produce a total of €208.
- Five adults exceed total capacity.
- A €175 total budget excludes the offering even when adult attendance is unknown.

For a child tariff, establish whether accompanying adults are charged. Respect explicit inclusions, documented free attendance and verified exclusions from the paid activity. Preserve the child subtotal if adult terms are unclear. Do not fabricate either a fee or free admission. Under a binding cap, unresolved applicable charges require confirmation unless the proven minimum already exceeds the cap.

### Budget comparison

Support total, per-child, per-participant and flexible budgets. Apply Preferred and Important amounts as targets. Return the comparison and any known excess in cents for the card. Only Required creates a binding ceiling.

Convert each target or binding budget into a comparable group amount using the relevant known count. Multiply a per-child amount by all participating children and a per-participant amount by children plus attending adults. Keep the parent’s budget basis distinct from the venue’s charging basis.

| Price information                                                         | Outcome                                                                 |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| No budget or flexible budget                                              | No price restriction and no ranking advantage for cheaper offers        |
| Target met or exceeded                                                    | Keep both. Report whether it fits or by how much it exceeds the target. |
| Unknown comparison with a target                                          | Preserve the offer and report uncertainty                               |
| Proven upper bound at or below a binding cap                              | Satisfied, including equality                                           |
| Known minimum exceeds a binding cap                                       | Excluded                                                                |
| Range overlaps a cap, upper cost unknown or necessary denominator missing | Needs confirmation for a binding cap                                    |

Every offering retains price information or explicit price uncertainty, including searches without a budget.

## 4. Implementation milestones and verification

### Milestone 4.1 — Shared criteria and exploration

- [x] Define shared event and preference contracts.
- [x] Reuse existing location types.
- [x] Validate the three exploration essentials separately from individual calculation inputs.
- [x] Test unanswered values, explicit zero and inconsistent inputs.

**Acceptance** — Occasion, day and area alone validate. Missing each essential in turn yields a focused issue. Adding six children aged 7–10 enables checks without requiring adult attendance or a budget.

### Milestone 4.2 — Eligibility and supervision

- [x] Return matches, conditions, uncertainty and evidence separately. Test the precedence of hard conflicts.
- [x] Evaluate occasion, advisory versus mandatory ages, and child versus total capacity.
- [x] Calculate mandatory supervision and effective capacity.
- [x] Correct both climbing fixtures and their evidence.
- [x] Test mixed ages, capacity boundaries and supervision ratios.

**Acceptance** — With ten children and unknown adults, show the climbing minimum of two adults and flag the unresolved total capacity. Eleven children can fit the climbing group package with three adults. Twelve children are excluded even when adult attendance is unknown.

### Milestone 4.3 — Schedules and evidence

- [x] Implement calendar checks. Add varied test cases for fixed sessions, flexible starts and arrangements while preserving the Bonn baseline.
- [x] Distinguish required and preferred timing.
- [x] Check independent meals, cake and catering wishes, and supervision for some or all adults separating.
- [x] Resolve expired, conflicting and superseded evidence.

**Acceptance** — Explicit closures override normal opening hours. Mandatory time mismatches exclude offerings. Preferred time mismatches preserve eligibility.

### Milestone 4.4 — Pricing

- [x] Implement all six pricing models.
- [x] Calculate included participants, minimums and mandatory, triggered and optional charges separately.
- [x] Support dated price rules and partial estimates.
- [x] Compare targets and inclusive caps. Check the same €252 estimate against a €250 target and maximum.
- [x] Test provable minimum prices with unknown attendance.

**Acceptance** — All documented [product price examples](../PRODUCT.md#price-and-decision-support) pass. No missing adult count is converted to zero.

### Milestone 4.5 — Integrated verification

- [x] Combine eligibility, evidence and pricing into one evaluation function.
- [x] Replay the Bonn catalog using the fixture clock.
- [x] Confirm deterministic results and unchanged inputs.
- [x] Verify evaluation performs no database or provider calls.
- [x] Check the implementation against ADR-021–025 and update affected docs and status.
- [x] Record test results and deviations.

**Acceptance** — Evaluate the [primary MVP scenario](../MVP.md#demo-runbook) using six children aged 7–10. Clay Studio matches both wishes, Paper House allows cake only. Keep both eligible. Making outside meals mandatory excludes Paper House. Unknown or conflicting mandatory cake policies need confirmation. Return exactly one evaluation per offering, with no change to the input.

### Mandatory fixture regression scenarios

Use 18 April 2027, ten children aged seven to nine and a birthday occasion.

| Fixture           | Expected behavior                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------ |
| Demo Clay Studio  | Recommended with mandatory adult condition and partial price                                                       |
| Demo Paper House  | €160 including four adults                                                                                         |
| Demo Seed Garden  | Free, compatible with shortened opening hours                                                                      |
| Demo Water Lab    | Excluded by dated closure                                                                                          |
| Demo Puzzle Lodge | Excluded by child capacity                                                                                         |
| Demo Team Arena   | Excluded by minimum age                                                                                            |
| Demo Story Room   | Excluded by maximum age                                                                                            |
| Demo Boulder Loft | Two supervising adults required. Needs confirmation until total attendance can be checked against the limit of 14. |
| Demo Play Den     | Unknown price permitted without binding budget                                                                     |
| Demo Spring Hall  | Needs confirmation for mandatory cake due to conflicting evidence                                                  |
| Demo Rhythm Shed  | Needs confirmation for mandatory cake due to expired evidence                                                      |
| Demo Old Art Shed | Excluded as archived                                                                                               |

Also test one-cent budget boundaries, split opening intervals, expired tariffs, unknown additional charges, conflicting requirements and repeated deterministic evaluation.

Run applicable tests after each milestone and the complete suite before verification.

```powershell
npm.cmd run build
npm.cmd test
npm.cmd run db:migrate
npm.cmd run fixtures:load
npm.cmd run test:integration
npm.cmd run test:e2e
```

### Verification record

- **4.1** — 20 unit tests passed with Node 24.19.0 and npm 11.17.0. Checked missing essentials, six children aged 7–10, count and age consistency, explicit zero, clears and flexibility. Place resolution remains with Phase 03.

- **4.2** — 23 unit and 19 integration tests passed. Corrected both climbing policies and excerpts. Checked optional ages and counts, mixed ages, advisory fit, total capacity, ratio rounding, unknown adults and precedence of confirmed violations.

- **4.3** — 29 unit and 19 integration tests plus strict test type checking passed. Covered fixed, flexible and arranged sessions, Berlin clock changes, expiry and conflict isolation, food and on-site adult arrangements. Kept the shared timetable baseline and varied schedules in isolated tests.

- **4.4** — 35 unit tests and strict test type checking passed. Verified six bases, one-cent boundaries, included adults, unknown charges, paid extras, date-limited offers, unsafe integer handling and the difference between a €250 target and cap on €252.

- **4.5** — Full build passed. 35 unit tests, 23 PostgreSQL integration tests and 4 desktop/mobile Playwright shell checks passed (62 total). Strict TypeScript checks for unit and integration files passed. `db:migrate` reported the schema current on PostgreSQL 17.12, PostGIS 3.7.0 and pgvector 1.0.0. `fixtures:load` published 9 places, 22 venues, 33 offers and 140 evidence rows, reused 20 vectors and made zero provider calls. Two isolated database replays yielded identical, input-preserving assessments. A separate JSONB round trip covered advisory ages, arrangements, triggered fees and independent price expiry.

### Results and implementation choices

For the six-child Bonn birthday on 18 April 2027, the evaluator returned 17 eligible offers, one needing confirmation and 15 exclusions from the 33-offer catalog. The 15 include group-only packages. Climbing needs the adult count for its total capacity. Clay Studio matches both food wishes. Paper House remains eligible with a meal compromise until meals become Required.

No scope deviations, new dependencies or database migrations. The following implementation choices clarify the plan.

- `prepareOfferings(catalog, asOf)` uses typed fixture coverage and an explicit timestamp. `evaluateOfferings(criteria, facts)` validates once and preserves the supplied batch order. Callers remain responsible for the verified place and geographic scope. No HTTP search, ranking or chat extraction was added.
- The existing weekly package schedule represents a complete fixed timetable for the Bonn fixtures. Dedicated observations can instead describe flexible windows or days by arrangement. Isolated tests vary the schedule types to preserve the demo baseline. A repeated Berlin start hour requires confirmation if no unambiguous alternative works. Nonexistent starts cannot match.
- A per-participant tariff covers total attendance by default in the fixture catalog. Explicit `activityOnly` tariffs leave paying adult participation open. Missing child-tariff adult terms stay unresolved. Unknown or overflowing arithmetic cannot establish affordability. Independent optional services remain itemized.
- The evaluator accepts structured totals inclusive of the birthday child. Interpreting “five friends” belongs to the conversational phase. The browser checks cover the existing health shell. The new rules are exercised directly in unit and database tests.

## 5. Decisions, risks and exclusions

See [ADR-021–025](../DECISIONS.md#adr-021--exploration-with-three-essentials). The confirmed supervision minimum, climbing correction and optional timing rules remain in force. Wishes influence ranking in Phase 05. Explicit hard limits stay binding.

### Risks and observability

Keep evaluation functions free of logging and instrumentation side effects. Provide bounded reason codes and classifications that Phase 05 can aggregate into the existing OpenTelemetry instrumentation.

Prepare evidence indexes once per batch. Evaluate each offering once. Avoid per-offering database queries, provider calls and telemetry spans.

The principal risks are incorrect affordability claims, excessive uncertain results, contradictory evidence and capacity calculations that overlook mandatory supervision.

### Explicit exclusions

- Public venue search endpoints.
- Geographic filtering changes.
- Semantic similarity, ranking and pagination.
- Widening counts and recommendations.
- Angular planning forms and cards.
- AI extraction or generated explanations.
- Discovery and live verification.
- Booking and payments.
- Additional database tables, migrations or dependencies.

**Completion boundary** — Phase 04 delivers a deterministic, independently tested eligibility and pricing component. Phase 05 integrates it with geographical candidates, semantic matching and the public search API.
