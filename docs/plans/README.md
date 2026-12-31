# Implementation roadmap

Phases 01–05 are verified. The [Phase 06 mobile-first planner](06-mobile-first-conversational-planner.md) is implemented. [Phase 07 conversational venue discovery](07-conversational-planning-assistant.md) is implemented locally with live verification pending. Its [live integration and evaluation specification](07-live-interpretation-trial.md) covers configured development and separate live verification. [Phase 08](08-recommendations-evidence-and-enquiries.md) adds evidence-backed activity highlights, comparison and private copy-only enquiries. The offline demo and ordinary tests remain repeatable without credentials.

Use [product requirements](../PRODUCT.md) for user-visible behavior, [technical architecture](../ARCHITECTURE.md) for shared contracts, [decisions](../DECISIONS.md) for rationale and [MVP checks](../MVP.md#release-checks) for release evidence.

## Order and dependencies

The number sets the usual delivery order. Dependencies identify which work must be ready first. Phase 12 starts with baseline instrumentation in Phase 01 and verifies the integrated system after Phase 11.

| Phase | Feature                                                                                 | Requires | Exit evidence                                                                                                                                                                        | Status                            |
| ----- | --------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| 01    | [Project foundation](01-project-foundation.md)                                          | —        | Reproducible workspace, PostGIS bootstrap, browser health view and correlated telemetry                                                                                              | Verified                          |
| 02    | [Database and catalog](02-database-and-catalog.md)                                      | 01       | pgvector migration, 22 venues, 33 offerings and 20 reusable description vectors                                                                                                      | Verified                          |
| 03    | [Geographical search](03-geographical-search.md)                                        | 02       | ZIP coverage, nested area membership, preference contracts and market candidates                                                                                                     | Verified                          |
| 04    | [Offering evaluation and price estimation](04-eligibility-and-pricing.md)               | 02, 03   | Three essentials, wish assessments, conditions, supervision, partial estimates and binding caps                                                                                      | Verified                          |
| 05    | [Venue search and ranking](05-venue-search-and-ranking.md)                              | 03, 04   | Weighted ranking, semantic fallback, venue diversity, widening counts, pagination and benchmarks                                                                                     | Verified                          |
| 06    | [Mobile-first conversational planner](06-mobile-first-conversational-planner.md)        | 05       | Recorded birthday conversation and complete manual search, editable badges, priced cards, evidence previews and reversible widening                                                  | Implemented                       |
| 07    | [AI-powered conversational venue discovery][assistant] · [Prompt refactoring][prompt]   | 06       | Family activities, birthday age, transparent alternatives, two badge rows, 38 offline conversations and [live interpretation checks](07-live-interpretation-trial.md#5-verification) | Implemented · Live checks pending |
| 08    | [Recommendations, evidence and enquiries](08-recommendations-evidence-and-enquiries.md) | 06, 07   | Personal highlights, verified original offer actions, comparison and editable copy-only enquiries                                                                                    | Implemented                       |
| 09    | Venue discovery                                                                         | 03, 04   | Fixture search, page parsing, schedule modes, admission rules, fees, offer URLs, geocoding, changed-description embeddings and idempotent publication                                | Planned                           |
| 10    | Catalog maintenance                                                                     | 09       | Due-task scheduling, locking, dry runs, controlled archival and recovery                                                                                                             | Planned                           |
| 11    | Live verification                                                                       | 08, 10   | Prioritize mandatory facts and important wishes in targeted fixture checks, with deadlines and revision-safe updates                                                                 | Planned                           |
| 12    | Observability                                                                           | 01, 11   | Integrated traces, safe ranking, uncertainty and interaction metrics, overdue detection, redaction and exporter failure tests                                                        | Planned                           |
| 13    | MVP validation                                                                          | 07, 12   | All fifteen checks recorded, including browser, privacy, enquiry and performance evidence                                                                                            | Planned                           |

[assistant]: 07-conversational-planning-assistant.md
[prompt]: 07-prompt-refactoring.md

The [prompt refactoring plan][prompt] is implemented and verified offline through the [Milestone 7 evaluation tooling](07-prompt-refactoring.md#milestone-7--live-quality-verification). The [paid verification runs](07-live-results-2026-12-28.md) stopped on critical failures. Language readiness remains unverified. Each paid version requires separate authorization and spending limits.

The [validation refactoring plan](07-validation-refactoring.md) has four offline milestones. Milestone 8.1 implemented suite-based scoring and measured a contract prototype offline. Milestone 8.2 replaced linguistic validation with typed observations and added v3 recovery and two end-to-end negation cases. Complete session handling, confirmations and evidence-based filtering in 8.3. Verify the implementation revision offline in 8.4. Milestone 9 requires separate paid authorization to evaluate that revision before merging.

```mermaid
flowchart LR
    A[01 Foundation] --> B[02 Catalog]
    B --> C[03 Geography]
    B --> D[04 Evaluation and pricing]
    C --> D
    C --> E[05 Search]
    D --> E
    E --> F[06 Interface]
    F --> G[07 Assistant]
    F --> H[08 Evidence and enquiries]
    G --> H
    C --> I[09 Discovery]
    D --> I
    I --> J[10 Maintenance]
    J --> K[11 Verification]
    H --> K
    A --> L[12 Observability]
    K --> L
    L --> M[13 Validation]
    G --> M
```

## Parent journey across phases

- **06** — Start with the recorded birthday conversation or the manual form. Keep one row of editable badges above the composer. Search automatically when the three essentials are present and after each committed change. Embed current cards in the conversation with clear price terms, compromises, conditions and original source previews.
- **07** — Explore options for one child or a group. Use live chat in configured development and recordings in the offline demo. Ask for missing essentials together. Keep food advisory. Retain previous cards while clarifying other binding conditions. Label unknowns and alternatives, including budget overruns, and show up to two rows of preferences.
- **08** — Add evidence-backed personal highlights and comparisons. Offer the [local enquiry composer](../ARCHITECTURE.md#source-actions-and-copy-only-enquiries) on selection. Preserve the parent's edits, allow manual copying, and leave sending entirely to the parent. This also works without chat.
- **09–13** — Capture authoritative facts, prioritize checks relevant to the family, and monitor aggregate outcomes without storing family input. Replay the [primary journey](../MVP.md#demo-runbook) through copying an enquiry.

## Requirement coverage

| Requirement IDs                                        | Responsible phases         | MVP checks              |
| ------------------------------------------------------ | -------------------------- | ----------------------- |
| FR-PLAN-01, FR-PLAN-02, FR-PLAN-03                     | 04, 06, 07                 | M01, M02                |
| FR-CHAT-01, FR-CHAT-02, FR-CHAT-03                     | 06, 07, 08                 | M01, M02, M05           |
| FR-GEO-01, FR-GEO-02, FR-GEO-03                        | 02, 03, 05, 06, 07         | M04                     |
| FR-SEARCH-01, FR-SEARCH-02, FR-SEARCH-03, FR-SEARCH-04 | 03, 04, 05, 06, 07, 08     | M02, M03, M04, M05, M14 |
| FR-SEARCH-05                                           | 02, 05, 06, 07, 09, 10, 12 | M10, M11, M13           |
| FR-PRICE-01, FR-PRICE-02, FR-PRICE-03                  | 04, 05, 06, 07             | M02, M03, M14           |
| FR-REC-01, FR-REC-02, FR-REC-03                        | 04, 05, 06, 07, 08         | M03, M05                |
| FR-REC-04, FR-ENQ-01, FR-ENQ-02                        | 05, 06, 08, 09, 12, 13     | M05, M12, M15           |
| FR-DISC-01, FR-DISC-02                                 | 09, 11                     | M06, M08                |
| FR-CAT-01, FR-CAT-02                                   | 09, 10                     | M06, M07                |
| NFR-I18N-01, NFR-PERF-01                               | 01, 03, 05, 06, 07, 13     | M04, M11, M12           |
| NFR-OBS-01, NFR-PRIV-01, NFR-RUN-01                    | 01, 07, 08, 09, 10, 12     | M09, M10, M15           |

## Planned root commands by phase

| Phase | First available commands                                                                                                                                                |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01    | `npm run dev`, `npm run build`, `npm test`, `npm run db:migrate`, `npm run test:integration`, `npm run test:e2e`                                                        |
| 02    | `npm run fixtures:load`                                                                                                                                                 |
| 05    | `npm run benchmark:search`                                                                                                                                              |
| 07    | `npm run demo` and `npm run test:evaluations` for offline use, `npm run dev` with configured live chat and `npm run evaluate:live` for separately authorized evaluation |
| 09    | `npm run catalog -- discover --dry-run` and `npm run catalog -- review`                                                                                                 |
| 10    | `npm run catalog -- discover --due`                                                                                                                                     |

## Maintaining the plans

- Add each detailed plan here as `NN-feature-name.md` and link its roadmap row when it exists. Keep the system design in the architecture document.
- Record objective, requirement IDs, dependencies, current code, affected components, contracts, implementation checklist, failure behavior, observability, tests, acceptance criteria and exclusions.
- Track each phase through **Planned**, **Approved**, **In progress**, **Implemented** and **Verified**. Use **Blocked** with a reason when progress requires an external decision or prerequisite.
- Follow [AGENTS.md](../../AGENTS.md). Update the approved plan during work. Run the relevant tests at each milestone, record evidence and update any changed decision. Keep unverified work visibly open.
