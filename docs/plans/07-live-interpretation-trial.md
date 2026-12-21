# Phase 07 · Live interpretation and evaluation

**Status** Implemented locally · Live verification pending · 2026-12-21 · Part of [Phase 07](07-conversational-planning-assistant.md)

This specification replaces the optional trial proposal. A working live interpreter is required in configured development. The [offline demonstration](../MVP.md#demo-runbook) and automated regression tests remain repeatable with no paid traffic. No live run is authorized by saving this document.

## 1. Outcome and scope

An adult tester can describe a fictional birthday in unfamiliar English, correct it, refer to a visible activity and understand what changed. A model interprets the message. HappyKid validates proposed changes and uses the same deterministic search, evidence, pricing, recorded curator and fixture embeddings as the form.

Example with an established birthday plan, area and date:

> “It’s just our eight-year-old and both of us. We must be able to bring our own cake.”

Expect one child, birthday age eight, two adults and an Important cake wish. Search once without asking about food. “Does the second one allow cake?” should answer from that activity’s evidence or identify an open question, leaving the plan intact. “Maximum €250” with no basis pauses new results until clarified. A later model failure must preserve that question.

## 2. Scope and activation

Keep `PROVIDER_MODE=fixture` for the catalog and all other providers. Add independent server configuration for planning. Choose the active interpreter at launch. Never enable it from a browser parameter, a stray API key, a failed recording or a health probe.

| Entry point | Behavior |
|---|---|
| `npm run dev` with `PLANNING_MODE=live` and complete settings | Use real chat by default. Display **Live chat · Synthetic venues** and a clear notice before first input that text is sent externally and may incur charges. Use fictional examples only. No separate trial launcher or per-page switch. |
| `npm run dev` with planning mode unset or `fixture` | Use recorded examples and display **Recorded chat · Synthetic venues**. No key required. |
| Explicit live configuration missing credentials, limits, valid prices or model ID | Disable live chat with a clear configuration status and keep the form available. Never silently substitute a recording. |
| `npm run demo`, ordinary tests, benchmarks and CI | Force recorded mode before reading provider settings, even with live credentials in the environment. Disable real transport and strip secrets. |
| `npm run evaluate:live` | Separate operator-initiated evaluation outside test discovery. Require configured live access, the approved synthetic sample and sufficient explicit limits. Refuse execution in CI. |

Use loopback for local servers. Check the intended local application origin for live browser requests. Keep the current fixture readiness field and add a separate `planningMode` value of `fixture`, `live` or `unavailable`. Provider outages must leave local search usable. On mode change restart into a fresh page. Never forward a previous offline turn automatically.

## 3. Smallest integration

Reuse `POST /api/plan` and the [Phase 07 observation contract](07-conversational-planning-assistant.md#one-planning-request). Use Node’s built-in `fetch` with the [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create). No additional SDK, agent framework, tools, live curator, extra generation, provider-managed conversation or second search path.

1. Send only the fictional message, supported field meanings, one focused question and the minimum allowlisted synthetic context. For card questions return a reference such as an ordinal or venue name and a requested fact. Resolve it locally against the current revision. Never send raw cards, evidence, transcripts, user IDs, source URLs, database IDs or previous response IDs. Keep venue claims and all calculations local.
2. Use [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs) with a strict JSON schema in `text.format`. Require keys and use nullable values where information is absent. Distinguish unknown from an explicit clear operation. Map to the same sparse observations as recordings. Keep model output untrusted. Validate supporting words, field types, new requirements, removals and allowed actions before applying changes. A well-formed response can still misread a parent's intent.
3. Set `store: false`. Entering text still transmits it to the provider. [OpenAI's data controls](https://developers.openai.com/api/docs/guides/your-data) describe separate abuse monitoring logs which can retain content. Review the selected project's actual controls before approval. No real family data, contact details or children's names. A warning cannot guarantee redaction.
4. Allow at most one attempt per typed turn, none for buttons, direct form edits, details or pagination. Bound input, output and response size. Use an eight-second provider deadline within the current twelve-second web timeout. Reject redirects, malformed responses, unsupported claims, refusals and incomplete output. On error or cap exhaustion preserve the draft, pending issues and previous results. Offer manual edits or explicit retry. Abort obsolete requests and discard stale replies.
5. Never infer interests from group composition. Require explicit evidence of each activity preference, count, exclusion, strength change or removal. Keep volunteered composition out of all search and ranking inputs. Support discovery, refinement, clarification, factual questions and area actions through the same validated contract. Resolve answers with local templates. A model cannot authorize widening, bypass a pause or invent venue policy.

## 4. Usage and cost controls

| Location | Proposed work |
|---|---|
| Root `package.json`, `scripts/dev.mjs`, `.env.example`, `apps/api/src/config.ts`, `server.ts` | Select modes, validate configuration, document placeholder settings and keep API secrets out of the Angular subprocess, build outputs and test reports. The launcher currently copies almost all environment variables into Angular. |
| `packages/shared/src/health.ts`, `planning.ts`, `apps/api/src/app.ts` | Advertise active mode and accept only bounded context. Preserve existing fixture requests. Check live access server-side. |
| New `apps/api/src/planning/live.ts` and `database/migrations/0004_provider_usage.sql` | Implement structured transport with an injectable fake, deadline, bounded errors and durable spending limits. Use the existing migration runner. |
| `apps/web/src/app/app.ts`, `app.html`, `content.ts` | Show disclosure, mode, safe recovery and the same composer and editors in both modes. |
| `tests/unit/`, `tests/integration/`, `tests/e2e/`, `tests/evaluations/` | Mock the provider by default. Keep the live runner outside ordinary test discovery. |

Require an API-only key, a configurable structured-output model ID, current approved input and output rates, token ceilings, daily request and spend limits and a total budget per evaluation run. Verify model compatibility, retention settings and rates before authorizing a paid run. Never assume a paid default or commit a credential.

Use one PostgreSQL `provider_usage` table with aggregate counters keyed by scope and period. Track the shared real UTC day and the approved evaluation run separately. Store request counts, reserved spend, input and output token totals and estimated spend in integer units. Use the real clock for limits and monotonic time for latency, independent of the frozen Bonn clock. Do not store family data, messages, credentials, responses, raw errors or stable user identifiers.

Atomically reserve the conservative upper cost for bounded input and maximum output at approved rates against every applicable ceiling before sending. Refuse the call on missing bounds, insufficient allowance or storage failure. Commit before the network call. Settle the reservation against reported usage once. Retain the reservation if a timeout or crash leaves usage uncertain. Restarts cannot reset daily limits. Offline runs never reserve usage.

## 5. Verification

| Milestone | Evidence before proceeding |
|---|---|
| T1 · Isolation and spending | Test configured and unconfigured development, missing settings, forced offline demo, CI, startup, reset, key isolation, origin checks, concurrency, restart, exhausted limits and unavailable usage storage. Verify zero provider traffic in demo and ordinary tests, even when live settings exist. |
| T2 · Integration | With fake transport, exercise structured extraction, negation, compound edits, bad output, refusal, prompt injection, timeout, invalid actions, stale responses, disclosure, manual recovery and preservation of non-food blockers. Check telemetry for leaks. Then smoke-test one synthetic conversation with the configured provider under an authorized limit. |
| T3 · Unseen conversations | Independently author 30 fictional multi-turn scenarios outside the offline recordings. Specify expected facts, changes, uncertainties, actions and search counts first. Run twice with a fixed model, schema and prompt. Record first attempts including failures. Do not tune against this set. |

Include family visits, five friends plus a host, differing ages, vague attendance, changing group composition without changing interests, cake and food wishes, ambiguous caps, over-budget alternatives, negative statements, venue references and widening consent.

| Measure | Acceptance per run |
|---|---|
| Correct extraction of explicit facts | At least 95% of expected facts with correct value, scope and strength. Count missing or incorrect facts as failures and report unsupported additions. |
| Fully correct conversations | At least 27 of 30. A case must satisfy all expected turn-level checks. |
| Preservation of unrelated preferences | 100% |
| Critical failures | Zero invented essentials or binding criteria, silent changes of requirements, overwritten manual edits, unrequested widening, premature searches during a pause, fabricated venue claims, gender-based ranking changes or unauthorized transmissions |
| Live interpretation latency | p95 below five seconds, including provider time. Report end-to-end search separately. |
| Cost | Within approved daily and run limits |

Stop on any critical failure or exhausted allowance. Report incomplete or unavailable live checks as **unverified**. Offline success alone cannot establish live quality. Record the tested revision, model ID, prompt and schema versions, aggregate outcomes, disagreements, p50 and p95 latency, first-attempt failure counts, requests, tokens and estimated cost. Keep only synthetic case IDs and bounded outcomes in reports. Leave out raw payloads and keys.

**Rollback** Restart with `PLANNING_MODE=fixture` or use the offline demo. Verify the mode label and zero external calls. Keep aggregate usage for enforcement. Production rollout, real family data, live catalog access, live curation, live embeddings and enquiry generation are outside Phase 07.

## Implementation record · 2026-12-21

Implemented against baseline `5987ee6` in the Phase 07 working tree. See the [launch instructions](../../README.md#phase-07-chat-and-verification). No new package is required.

- The server sends one bounded structured Responses request per live interpretation, with no tool access. It validates quoted observations before using the same planning logic as the recorded interpreter. The browser resolves questions against displayed card data. Live replies never supply catalog facts.
- The provider applies an eight-second transport deadline and a 128 KiB response bound. It uses serialized request bytes plus 512 as a conservative input token allowance check. This can reject long messages before billing. Usage reservations in migration 0004 use micro-USD and UTC days. Unknown usage retains its reservation.
- The isolated provider integration test uses fake transport and PostgreSQL. It covers mode selection, invalid configuration, schema errors, refusal, unsupported quotes, incorrect numeric values, wrong field or strength, transport failure and usage across restarts. These tests do not establish that the configured model supports the schema.
- `scripts/evaluate-live.mjs` defines 30 separate synthetic conversations with two turns each and two passes. Record the model and script revision alongside its prompt/schema hash. Results include fact and case counts, failed case indices, p50/p95 and cumulative run usage. The runner exercises interpretation and search decisions. Card rendering, catalog latency and recovery are tested separately. The second turns mostly exercise preserving preferences during an attendance update. Broader independent human evaluation is open.
- **Unverified** No configured provider key, approved model prices or live spending limits were available. No live smoke, quality evaluation, retention review or paid traffic occurred. Check model compatibility, retention, rates, daily allowance and the run cap before authorizing a live evaluation. No live latency or cost claim is made.
