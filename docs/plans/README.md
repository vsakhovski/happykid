# Implementation roadmap

Detailed plans are available for [01 · Project foundation](01-project-foundation.md), [02 · Database and catalog](02-database-and-catalog.md), [03 · Geographical search](03-geographical-search.md) and [05 · Venue search and ranking](05-venue-search-and-ranking.md). Phases 01–03 are verified. Phase 04 awaits separate approval.

Use [product requirements](../PRODUCT.md) for user-visible behavior, [technical architecture](../ARCHITECTURE.md) for shared contracts, [decisions](../DECISIONS.md) for rationale and [MVP checks](../MVP.md#release-checks) for release evidence.

## Order and dependencies

The number sets the usual delivery order. Dependencies identify which work must be ready first. Phase 12 starts with baseline instrumentation in Phase 01 and verifies the integrated system after Phase 11.

| Phase | Feature | Requires | Exit evidence | Status |
|---|---|---|---|---|
| 01 | [Project foundation](01-project-foundation.md) | — | Reproducible workspace, PostGIS bootstrap, browser health view and correlated telemetry | Verified |
| 02 | [Database and catalog](02-database-and-catalog.md) | 01 | pgvector migration, 22 venues, 33 offerings and 20 reusable description vectors | Verified |
| 03 | [Geographical search](03-geographical-search.md) | 02 | ZIP coverage, nested area membership, preference contracts and market candidates | Verified |
| 04 | Eligibility and pricing | 02 | Table-driven tests covering supervision, unknown adult charges and inclusive caps | Planned |
| 05 | [Venue search and ranking](05-venue-search-and-ranking.md) | 03, 04 | Structured and semantic ranking, distinct eligible venue counts, fallback, pagination and benchmarks | Planned |
| 06 | Planning interface | 05 | Responsive form, priced results and reversible area widening without AI | Planned |
| 07 | AI assistant | 06 | Thirty repeatable conversations, location preference extraction, widening consent, corrections and manual fallback | Planned |
| 08 | Recommendations and evidence | 06 | Evidence-backed highlights, original sources, uncertainty and comparison inputs | Planned |
| 09 | Venue discovery | 03 | Fixture web search, page parsing, geocoding, changed-description embeddings and idempotent publication | Planned |
| 10 | Catalog maintenance | 09 | Due-task scheduling, locking, dry runs, controlled archival and recovery | Planned |
| 11 | Live verification | 08, 10 | Targeted source checks exercised with fixtures, deadlines and revision-safe updates | Planned |
| 12 | Observability | 01, 11 | Integrated traces, safe metrics, overdue detection, redaction and exporter failure tests | Planned |
| 13 | MVP validation | 07, 12 | All thirteen demonstration checks recorded, including browser, privacy and performance evidence | Planned |

```mermaid
flowchart LR
    A[01 Foundation] --> B[02 Catalog]
    B --> C[03 Geography]
    B --> D[04 Pricing]
    C --> E[05 Search]
    D --> E
    E --> F[06 Interface]
    F --> G[07 Assistant]
    F --> H[08 Evidence]
    C --> I[09 Discovery]
    I --> J[10 Maintenance]
    J --> K[11 Verification]
    H --> K
    A --> L[12 Observability]
    K --> L
    L --> M[13 Validation]
    G --> M
```

## Requirement coverage

| Requirement IDs | Responsible phases | MVP checks |
|---|---|---|
| FR-PLAN-01, FR-PLAN-02, FR-PLAN-03 | 04, 06, 07 | M01, M02 |
| FR-CHAT-01, FR-CHAT-02, FR-CHAT-03 | 06, 07, 08 | M01, M02, M05 |
| FR-GEO-01, FR-GEO-02, FR-GEO-03 | 02, 03, 05, 06, 07 | M04 |
| FR-SEARCH-01, FR-SEARCH-02, FR-SEARCH-03, FR-SEARCH-04 | 03, 04, 05, 06, 07, 08 | M02, M03, M04, M05 |
| FR-SEARCH-05 | 02, 05, 06, 07, 09, 10, 12 | M10, M11, M13 |
| FR-PRICE-01, FR-PRICE-02, FR-PRICE-03 | 04, 06 | M02, M03 |
| FR-REC-01, FR-REC-02, FR-REC-03 | 04, 08 | M03, M05 |
| FR-DISC-01, FR-DISC-02 | 09, 11 | M06, M08 |
| FR-CAT-01, FR-CAT-02 | 09, 10 | M06, M07 |
| NFR-I18N-01, NFR-PERF-01 | 01, 03, 05, 06, 13 | M04, M11, M12 |
| NFR-OBS-01, NFR-PRIV-01, NFR-RUN-01 | 01, 07, 09, 12, 13 | M09, M10 |

## Planned root commands by phase

| Phase | First available commands |
|---|---|
| 01 | `npm run dev`, `npm run build`, `npm test`, `npm run db:migrate`, `npm run test:integration`, `npm run test:e2e` |
| 02 | `npm run fixtures:load` |
| 05 | `npm run benchmark:search` |
| 07 | `npm run test:evaluations` |
| 09 | `npm run catalog -- discover --dry-run` and `npm run catalog -- review` |
| 10 | `npm run catalog -- discover --due` |

## Maintaining the plans

- Add each detailed plan here as `NN-feature-name.md` and link its roadmap row when it exists. Keep the system design in the architecture document.
- Record objective, requirement IDs, dependencies, current code, affected components, contracts, implementation checklist, failure behavior, observability, tests, acceptance criteria and exclusions.
- Track each phase through **Planned**, **Approved**, **In progress**, **Implemented** and **Verified**. Use **Blocked** with a reason when progress requires an external decision or prerequisite.
- Follow [AGENTS.md](../../AGENTS.md). Update the approved plan during work. Run the relevant tests at each milestone, record evidence and update any changed decision. Keep unverified work visibly open.
