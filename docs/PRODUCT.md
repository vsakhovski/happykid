# HappyKid product requirements

**Purpose** — Help a parent go from a description of a children's celebration to a few venues worth contacting. The parent should understand what fits, what it may cost and what still needs confirmation.

This document defines the intended behavior. The [Bonn MVP](MVP.md) specifies how to demonstrate it with synthetic data. The [architecture](ARCHITECTURE.md) and [phase index](plans/README.md) describe delivery.

## Audience and journey

The initial user is an English-speaking parent organizing a birthday or hosted group activity in the Bonn area. They may be comparing prices for the first time, have children of different ages, or want adults to spend time together at the venue.

1. Describe the occasion in chat or use the form immediately.
2. Check the extracted details. Answer focused questions for missing essentials. Edit or clear any field.
3. Choose **Find activities** or explicitly request a search in chat.
4. Compare a short list of offerings. See costs, reasons for a good fit, unresolved conditions and sources.
5. Change the requirements and apply the changes. Open the venue details to decide what to confirm directly.

**Example** — A parent enters “A birthday in Bonn for ten children aged seven to nine. My daughter loves painting.” The assistant asks for the date. If the parent then adds “We need to bring our own cake,” the form shows that requirement. The assistant does not delay the search for an adult count or budget.

## Planning and conversation

| ID | Requirement |
|---|---|
| FR-PLAN-01 | Require an occasion, calendar date, child count and child ages or inclusive age range. Ask for one ZIP, named area or city. Show the area in the editable form. Let the parent correct or clear an optional location preference without requiring another answer. |
| FR-PLAN-02 | Keep adult count, budget, interests, food, adult preferences, preferred start time and duration optional. Distinguish missing answers from zero, a cleared field and explicit flexibility. |
| FR-PLAN-03 | Present one editable draft. Reveal extracted optional fields in the preferences section. An edit marks older results out of date until the parent applies changes. |
| FR-CHAT-01 | Extract only explicit facts. Ask about ambiguous critical details and conflicting counts. Group related questions. A clear correction replaces only the specified values. |
| FR-CHAT-02 | Keep manual edits authoritative over delayed replies. Allow parents to use the entire form when AI is unavailable. Offer an explicit reset that clears the in-memory session. |
| FR-CHAT-03 | Explain or compare displayed options using their verified facts. Do not silently relax requirements or perform a new search merely because the form is complete. |

The occasion describes the parent's intent. An interest describes what the children enjoy. The format describes what a venue sells. A birthday can be a private pottery workshop even if the package title never mentions birthdays, provided the evidence supports birthday groups.

## Location and matching

| ID | Requirement |
|---|---|
| FR-GEO-01 | Resolve German ZIPs and named areas, including aliases. Preserve leading zeros. Resolve “Bonn center” to Bonn-Zentrum. Prefer an explicit party destination over background information. Clarify ambiguity. For unsupported ZIPs explain the coverage gap and offer a named area or the Bonn area. |
| FR-GEO-02 | Use a configurable default of 10 km around the ZIP center. A named area includes its neighborhoods. A city searches the whole supported metropolitan catalog. Show the area and ZIP default before searching. Show district and address when available on cards. |
| FR-GEO-03 | Use the same three area choices in chat and the form. If a parent requires a custom distance, explain the available choices without claiming to enforce it. No map, radius field, proximity ranking, per-venue distances, device permission or home address. |
| FR-SEARCH-01 | Enforce supported occasion, requested day, all children's ages, group size, known supervision rules, geographic restrictions, maximum budget and any explicit must-haves. Account for dated closures and requested time or duration when supplied. |
| FR-SEARCH-02 | Recommend offers supported on all applicable mandatory criteria. Put unresolved mandatory facts under **Needs confirmation** with the specific question to ask. Hide known violations. Distinguish opening schedules from available booking slots. |
| FR-SEARCH-03 | Order eligible offers by occasion fit, interests, food and adult preferences, applicable budget and sourced distinguishing features. Skip unanswered preferences. Avoid several equivalent packages dominating the first page. |
| FR-SEARCH-04 | Initially show up to five recommendations and three uncertain options. Support loading more. Measure local choice by distinct suitable venues, regardless of how many packages each offers. Invite widening when allowed by the location preference. Explain limiting criteria and possible edits when nothing qualifies. |
| FR-SEARCH-05 | Match an editable activity description to the meaning of verified venue descriptions, even without identical words. For example, “make a keepsake” can favor a pottery studio. Preserve mandatory filters, distinguish uncertain offers and keep search usable if semantic matching is offline. |

### Widening a local search

Start with the selected area. Use one optional preference shared by chat and form.

| Parent's intent | Behavior |
|---|---|
| “Only Beuel” | Keep the area mandatory, including at zero results. Do not look for alternatives outside it or suggest widening. The parent can explicitly change this restriction. |
| “Preferably Beuel” | Show local results first and proactively mention suitable alternatives, including a compact count for five or more local venues. |
| “In Beuel” | Leave preference unspecified. Suggest widening with fewer than five suitable local venues. With five or more, keep the manual action only. |

Use a prominent invitation for 0–2 local venues and an inline invitation for 3–4. Show numbers only for a positive, current count of additional distinct venues with at least one recommended offering. Exclude uncertain and disqualified offerings before counting. Optionally add the distinct activity count. Five packages at one venue represent one choice of venue.

> We found 2 suitable venues in Beuel. Another 8 venues in the Bonn area offer 13 matching activities.

Use actual counts in place of these illustrative numbers. **Search the Bonn area** is available for any flexible local search, even if the count fails. **Keep Beuel** preserves the current results. Widen only on acceptance. **Back to Beuel** restores the original area and preference without losing subsequent edits to other criteria. Never prompt for wider results in a metro-wide search.

For explicit alternatives such as “Beuel or Bad Godesberg”, ask which to try first or offer the whole Bonn area. Multiple simultaneous areas are deferred.

## Price and decision support

| ID | Requirement |
|---|---|
| FR-PRICE-01 | Display price information on every card, including searches without a budget. Support free, exact, minimum, range, partial and unknown prices. Explain the basis, included participants, mandatory charges and applicable fees. |
| FR-PRICE-02 | Accept total, per-child or per-participant budgets. Clarify unclear units before enforcing them. No budget means no price cutoff and no assumption that cheaper is better. |
| FR-PRICE-03 | Keep unknown adult attendance unknown. Show known child charges and additional adult fees separately. If a strict cap cannot be checked, flag it for confirmation. Exclude an offer when its known minimum exceeds the cap. |
| FR-REC-01 | Distinguish catering, outside meals and outside birthday cake. Display supervision conditions. Recommend separate on-site adult activities only with evidence that the arrangement is permitted. |
| FR-REC-02 | Explain why a specific feature matters to this family. Identify the source for each venue fact. Preserve official names and original excerpts. Give a clear way to check details with the venue. |
| FR-REC-03 | Suppress unsupported popularity and rebooking claims. Require an attributable survey, sample size and reporting period for percentages. Require evidence covering the claimed geography and occasion for comparisons. |

For a fixture workshop priced at €220 for ten children plus €8 per adult:

| Parent input | Expected presentation |
|---|---|
| No adult count or budget | “€220 for 10 children + €8 per adult” |
| Four adults, no budget | “€252 total”, with the calculation available |
| €250 total cap, adults unknown | Needs confirmation. Ask how many adults will attend if the parent wants an exact comparison. |
| €250 total cap, four adults | Excluded, since €252 exceeds the cap |
| Explicit zero adults | Check supervision first. A venue requiring an accompanying adult is ineligible. |

## Maintaining trust in the catalog

| ID | Requirement |
|---|---|
| FR-DISC-01 | Search periodically for new venues and group activities. Read German and English sources. Refresh saved offerings and verify stale or missing decision-critical facts on a shortlist. |
| FR-DISC-02 | Publish only with authoritative evidence of identity, location, relevance and applicable schedule. Keep ambiguous candidates for review. Avoid duplicate listings across sources and repeated jobs. |
| FR-CAT-01 | Preserve stable identifiers and evidence history when facts change. Remove confirmed closures or ended offers from active results. Require repeated direct evidence before archiving other disappearing listings. |
| FR-CAT-02 | Preserve the catalog on empty discovery results and temporary provider failures. Display uncertainty when a stale fact cannot be resolved. Support reactivation after verification. |

## Operational requirements

| ID | Requirement |
|---|---|
| NFR-I18N-01 | English UI and replies, English formatting, EUR, kilometers and Europe/Berlin local dates. Preserve German venue names and addresses. Keep facts language-independent. |
| NFR-OBS-01 | Diagnose latency, AI usage, source failures and catalog freshness through structured logs, metrics, traces and limited anonymous UI diagnostics. Monitoring failure must not block planning. |
| NFR-PRIV-01 | No login or saved family profiles. Keep parent input in current-page memory. Avoid requesting identifying details about children. Exclude sensitive input from telemetry. |
| NFR-RUN-01 | Run the internal demo with repeatable external responses, no provider credentials and zero provider expenditure. Keep fixture and live mode clearly distinguishable. |
| NFR-PERF-01 | Meet the [MVP performance targets](MVP.md#release-checks) with accessible, responsive controls. Show useful catalog results before optional verification completes. |

## Scope boundaries

**Internal MVP** — Bonn birthdays and hosted group activities. Include the automated discovery and verification workflows with external traffic replaced by fixtures. The UI can compare visible offers without saving them.

**Subsequent validation** — Real provider access, coverage sampling, parent usability research and production operations. Public performances and other date-specific ticketed events require occurrence, group-ticket and rescheduling support before release.

**Deferred ideas** — Pinned shortlists, more languages, more markets, family accounts, feedback collection and an administration UI. These have no MVP implementation dependencies.

**Outside the current product** — Booking guarantees, payments, reservations, contacting venues for parents, off-site adult itineraries, driving directions and unrestricted crawling.
