# HappyKid product requirements

**Purpose** — Help parents discover what is possible, compare the cost and conditions of a few interesting venues, then prepare an enquiry they can send themselves.

This document defines the intended behavior. The [Bonn MVP](MVP.md) specifies how to demonstrate it with synthetic data. The [architecture](ARCHITECTURE.md) and [phase index](plans/README.md) describe delivery.

## Audience and journey

The initial user is an English-speaking parent organizing a birthday or hosted group activity in the Bonn area. They may be comparing prices for the first time, have children of different ages, or want adults to spend time together at the venue.

1. Describe the celebration in chat or start with the form. Supply the occasion, date and one area to explore.
2. Check the editable badges above the conversation input. HappyKid asks for missing essentials together. Answering the last question completes a clear planning request in chat. Saving the last essential also starts a manual search.
3. Compare what children would do, what makes each venue special, prices, supervision, trade-offs and what to confirm.
4. Refine wishes in chat or the form. Adjust their importance or make a particular condition mandatory. A clear conversational refinement refreshes the current selection. Each committed edit refreshes a complete search.
5. Open an offer, check its original source and optionally prepare an editable message to copy and send independently.

**Example** — “Our daughter wants to invite five friends for her birthday. They're all aged 7–10. We'd like to bring our own food and cake.” Show **6 children including your daughter**, the age range and two separate wishes. Ask together for the area and date. A studio permitting both should outrank an otherwise comparable venue allowing only cake. Keep the latter visible with the meal restriction and its price.

## Planning and conversation

| ID | Requirement |
|---|---|
| FR-PLAN-01 | Require only occasion, calendar date and one resolved ZIP, named area or city to explore. Display the interpreted area. Keep the existing location preference and widening controls independent of wish importance. |
| FR-PLAN-02 | Child count, ages or age range, adult count, interests, food, adult plans, timing, duration and budget are optional. Preserve explicit zero, clears and flexibility. Use supplied facts for checks and estimates. Display published limits when personal fit is unknown. |
| FR-PLAN-03 | Present one editable draft. Keep a compact row of badges above the composer. Allow editing, removal and undo. Offer Nice to have, Important and Must have for supported wishes in each editor and in **Review priorities**. An edit marks older results out of date until applied. |
| FR-CHAT-01 | Extract stated facts and show how counts were derived. Count the birthday child once. “Five friends plus our daughter” gives six. “Five children in total” gives five. If ambiguous, leave the count open and offer correction without blocking exploration. Ask about ambiguous essentials together. A correction changes only the specified values. |
| FR-CHAT-02 | Keep manual edits authoritative over delayed replies. Allow parents to use the entire form when AI is unavailable. Offer an explicit reset that clears the in-memory session. |
| FR-CHAT-03 | Keep messages chronological with current results embedded and earlier searches summarized. A clear planning request, its final answer or an explicit refinement can trigger one search per turn. Manual edits trigger a search on commit. Explain or compare using verified facts. Suggest relevant edits from actual results, such as “Cake is enough”. Never silently change a requirement. |

The occasion describes the parent's intent. An interest describes what the children enjoy. The format describes what a venue sells. A birthday can be a private pottery workshop even if the package title never mentions birthdays, provided the evidence supports birthday groups.

## Location and matching

| ID | Requirement |
|---|---|
| FR-GEO-01 | Resolve German ZIPs and named areas, including aliases. Preserve leading zeros. Resolve “Bonn center” to Bonn-Zentrum. Prefer an explicit party destination over background information. Clarify ambiguity. For unsupported ZIPs explain the coverage gap and offer a named area or the Bonn area. |
| FR-GEO-02 | Use a configurable default of 10 km around the ZIP center. A named area includes its neighborhoods. A city searches the whole supported metropolitan catalog. Show the area and ZIP default before searching. Show district and address when available on cards. |
| FR-GEO-03 | Use the same three area choices in chat and the form. If a parent requires a custom distance, explain the available choices without claiming to enforce it. No map, radius field, proximity ranking, per-venue distances, device permission or home address. |
| FR-SEARCH-01 | Respect the selected area and check the occasion and date. Exclude inactive offers, confirmed closures, proven violations of admission, capacity or supervision rules and known conflicts with explicit must-haves. Preserve offers with advisory age mismatches, preferences they cannot meet or missing optional answers. |
| FR-SEARCH-02 | Use **Needs confirmation** for unresolved mandatory checks, with a specific question for the venue or parent. Show other uncertainties on the card. Do not promise age or capacity fit without the relevant inputs. Published sessions always need booking confirmation. |
| FR-SEARCH-03 | Rank by weighted fit across activity and interests, age guidance, meals and cake, target budget, adult experience and timing. Skip unanswered wishes. Surface strengths and compromises in words. Keep scores internal. Prefer different venues before repeating packages. |
| FR-SEARCH-04 | Feature up to three distinct experiences among the first five recommendations and three uncertain options. Support loading more. Measure local choice by distinct suitable venues, regardless of how many packages each offers. Invite widening when allowed by the location preference. Explain limiting criteria and possible edits when nothing qualifies. |
| FR-SEARCH-05 | Match an editable activity description to the meaning of verified venue descriptions, even without identical words. For example, “make a keepsake” can favor a pottery studio. Preserve mandatory filters, distinguish uncertain offers and keep search usable if semantic matching is offline. |

### Widening a local search

Start with the selected area. Manual district and ZIP entries use preferred scope. Offer widening or return inside the area editor. Keep the existing API distinction for explicit area requirements and plain conversational input.

| Parent's intent | Behavior |
|---|---|
| “Only Beuel” | Keep the area mandatory, including at zero results. Do not look for alternatives outside it or suggest widening. The parent can explicitly change this restriction. |
| “Preferably Beuel” | Show local results first and proactively mention suitable alternatives, including a compact count for five or more local venues. |
| “In Beuel” | Leave preference unspecified. Suggest widening with fewer than five suitable local venues. With five or more, offer widening if an Important structured wish lacks a confirmed local match. Otherwise keep the manual action only. |

Use a prominent invitation for 0–2 local venues and an inline invitation for 3–4. Show numbers only for a positive, current count of additional distinct venues with at least one recommended offering. Exclude uncertain and disqualified offerings before counting. Optionally add the distinct activity count. Five packages at one venue represent one choice of venue.

> We found 2 suitable venues in Beuel. Another 8 venues in the Bonn area offer 13 matching activities.

Use actual counts in place of these illustrative numbers. **Search the Bonn area** is available for any flexible local search, even if the count fails. **Keep Beuel** preserves the current results. Widen only on acceptance. **Back to Beuel** restores the original area and preference without losing subsequent edits to other criteria. Never prompt for wider results in a metro-wide search.

For explicit alternatives such as “Beuel or Bad Godesberg”, ask which to try first or offer the whole Bonn area. Multiple simultaneous areas are deferred.

## Price and decision support

| ID | Requirement |
|---|---|
| FR-PRICE-01 | Show prices even without a budget. Support free, exact, minimum, range, partial and unknown amounts. Display package inclusions, published child and adult rates, mandatory fees, applicable conditional charges, optional extras separately and an estimated group total where supported. |
| FR-PRICE-02 | Accept total, per-child or per-participant amounts. “Around €250” is a target, “maximum €250” a binding cap. Clarify unclear units before comparing. No budget or explicit flexibility means no price cutoff or ranking advantage for cheaper offers. |
| FR-PRICE-03 | Preserve unknown attendance and unresolved adult charges. Distinguish a known minimum with published rates from a subtotal with missing mandatory rates, such as “€96 for 6 children · Adult price unknown”. Only a binding cap can exclude on price, when the proven minimum exceeds it. Use Needs confirmation if affordability under that cap remains unresolved. |
| FR-REC-01 | Show outside snacks, drinks, meals and cake separately from venue-provided options and catering. Display supervision conditions. Explain whether adults can stay together or spend time separately on site only to the extent supported by attendance, permissions and verified facilities. |
| FR-REC-02 | On mobile show compact previews with price and move full terms and source access into the details sheet. Lead each card with the venue, offering and a short, appealing account of what children do and why it fits. Show location, schedule, requirements, estimates, compromises and open questions. Link factual claims to evidence. Make calculation details, source dates, original names and excerpts available on expansion. |
| FR-REC-03 | Suppress unsupported popularity and rebooking claims. Require an attributable survey, sample size and reporting period for percentages. Require evidence covering the claimed geography and occasion for comparisons. |

A minimum billable headcount affects price only. Show supervision requirements without an independent ranking penalty. Use directional age compatibility for guidance and gradual credit for soft price and time targets. Automatic curation may select up to three competitive experiences using verified facts. Keep stronger matches and all remaining options accessible.

### Wishes and requirements

| Parent says | Interpretation |
|---|---|
| “We'd like to bring food and cake” | Preserve a general food wish and a separate cake wish. Clarify mandatory items only. |
| “Cake is especially important” | Increase the influence of cake without removing alternatives. |
| “We must bring our own cake” | Exclude confirmed prohibitions. Unclear permission needs confirmation. |
| “Preferably around 14:00” | Retain other compatible starts. An explicitly required 14:00 start must match exactly. |

Distinguish requirements imposed by the venue from wishes expressed by the family. For example, show “One adult must stay” even if the adult count is blank. If the parent specifies zero adults, the offer is incompatible. Do not treat a recommended age range as an admission rule.

### Example price comparisons

The synthetic workshop charges €220 for up to ten children plus €8 per adult. One adult must stay.

| Parent input | Expected presentation |
|---|---|
| No adult count or budget | “€220 for 10 children + €8 per adult” |
| Four adults, no budget | €252 estimated total, with the calculation available |
| €250 target, four adults | Keep the workshop and show €2 above target. |
| €250 total cap, adults unknown | Needs confirmation. Ask how many adults will attend if the parent wants an exact comparison. |
| €250 total cap, four adults | Excluded, since €252 exceeds the cap |
| Explicit zero adults | Check supervision first. A venue requiring an accompanying adult is ineligible. |

### Original offers and enquiries

| ID | Requirement |
|---|---|
| FR-REC-04 | Give each card an **Original offer** action when a verified offer URL exists. Otherwise label the verified birthday page or venue homepage accurately. Show a local source preview in fixture mode. Never invent a link. |
| FR-ENQ-01 | After selection ask whether to draft an enquiry. On request prepare an editable English subject and message using the chosen offer, known event facts, relevant wishes and open questions about availability, price and conditions. Omit unknown details, children's names and the private budget. |
| FR-ENQ-02 | Let the parent review, edit and copy the draft, with manual selection if clipboard access fails. Keep it in page memory only. Do not send, book, save or pin. Preserve direct access to the original offer without requiring a draft. |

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

**Internal MVP** — Bonn birthdays and hosted group activities. Include the automated discovery and verification workflows with external traffic replaced by fixtures. Parents can compare visible offers, inspect the original source preview and copy an enquiry without saving a plan.

**Subsequent validation** — Real provider access, coverage sampling, parent usability research and production operations. Public performances and other date-specific ticketed events require occurrence, group-ticket and rescheduling support before release.

**Deferred ideas** — Pinned shortlists, more languages, more markets, family accounts, feedback collection and an administration UI. These have no MVP implementation dependencies.

**Outside the current product** — Booking guarantees, payments, reservations, contacting venues for parents, off-site adult itineraries, driving directions and unrestricted crawling.
