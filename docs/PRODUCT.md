# HappyKid product requirements

**Phase 07 evidence** The [local implementation record](plans/07-conversational-planning-assistant.md#implementation-record) covers the synthetic Bonn experience. Configured live interpretation still needs provider verification. Later MVP phases remain open.

**Purpose** — Help parents discover what is possible, compare the cost and conditions of a few interesting venues, then prepare an enquiry they can send themselves.

This document defines the intended behavior. The [Bonn MVP](MVP.md) specifies how to demonstrate it with synthetic data. The [architecture](ARCHITECTURE.md) and [phase index](plans/README.md) describe delivery.

## Audience and journey

The initial user is an English-speaking parent organizing a birthday or hosted activity in the Bonn area. A celebration can be one child with a parent, a small group of friends or a larger party. Parents may be exploring prices, comparing activities for different ages or deciding how adults will participate.

1. Describe the celebration in chat or start with the form. Supply the occasion, date and one area to explore.
2. Check the editable badges above the conversation input. HappyKid asks for missing essentials together. Answering the last question completes a clear planning request in chat. Saving the last essential also starts a manual search.
3. Compare what children would do, what makes each venue special, prices, supervision, trade-offs and what to confirm.
4. Refine wishes in chat or the form. Refresh a complete search on commit. If a binding non-food condition is unclear, keep previous cards available for inspection and wait for clarification or withdrawal before showing new results.
5. Open an offer, check its original source and optionally prepare an editable message to copy and send independently.

**Example** — “Our daughter wants to invite five friends for her birthday. They're all aged 7–10. We'd like to bring our own food and cake.” Show **6 children including your daughter**, the age range and two separate wishes. Ask together for the area and date. A studio permitting both should outrank an otherwise comparable venue allowing only cake. Keep the latter visible with the meal restriction and its price.

## Planning and conversation

| ID         | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| FR-PLAN-01 | Require only occasion, calendar date and one resolved ZIP, named area or city to explore. Display the interpreted area. Keep the existing location preference and widening controls independent of wish importance.                                                                                                                                                                                                                                                                                                                                                                                    |
| FR-PLAN-02 | Birthday age, group ages or range, child and adult counts, interests, food, adult plans, timing, duration and budget are optional. Preserve explicit zero, clears and flexibility. Use supplied facts for checks and estimates. Display published limits when personal fit is unknown.                                                                                                                                                                                                                                                                                                                 |
| FR-PLAN-03 | Present one editable draft with all collected badges above the composer. Let the badges wrap and scroll on small screens. Keep earlier values when a parent refines the same plan. Refresh a complete search when a value changes. Offer temporary Undo for removing a saved badge. Offer Restore previous preferences when one chat turn replaces or removes at least two existing criteria. New values and estimates never count toward this threshold. Offer Nice to have, Important and, where supported, Must have in editors and **Review priorities**. Mark old results visibly during changes. |
| FR-CHAT-01 | Extract stated facts and show how counts were derived. Count the birthday child once. “Five friends plus our daughter” gives six. “Five children in total” gives five. Show supported estimates as editable badges with individual confirmation. Optional estimates can be skipped. Use unambiguous local dates immediately, including nearby dates without a year. Confirm uncertain interpretations before changing the date. Show missing essentials as editable placeholders. A correction changes only the specified values.                                                                      |
| FR-CHAT-02 | Keep manual edits authoritative over delayed replies. Allow parents to use the entire form when AI is unavailable. Confirm Reset before clearing multiple saved preferences, search results or an enquiry.                                                                                                                                                                                                                                                                                                                                                                                             |
| FR-CHAT-03 | Keep messages chronological with current results embedded and earlier searches summarized with the changes that triggered them. Let parents restore any earlier search from its summary and refresh results for the same criteria. Run at most one initial search per clear turn or committed edit. Preserve previous details while clarifying ambiguous essentials or binding non-food conditions. Resume once when ready. Answer simple questions about displayed activities from evidence without editing preferences. Offer one relevant next step at a time. Never silently change a requirement. |

“Turning eight” describes the birthday child at the celebration. Do not assign this age to the whole group. If a guest range appears inconsistent, clarify who it covers. Apply admission checks to each known age. Combine birthday and group guidance equally when both are available. Volunteered group composition can inform a neutral follow-up, never an assumption about interests, a filter or a ranking signal.

The occasion describes the parent's intent. An interest describes what the children enjoy. The format describes what a venue sells. A birthday can be a private pottery workshop even if the package title never mentions birthdays, provided the evidence supports birthday groups.

**Planned negation handling** in the [validation refactoring](plans/07-validation-refactoring.md#preserve-the-scope-of-negation) applies to initial requests and later corrections. “We definitely cannot come tomorrow” makes tomorrow unavailable for the current plan. Offer **Choose another date** if the selected date conflicts or is missing. Otherwise offer to keep or change the current date. Preserve prior results while waiting. Never guess a replacement. Restoring an earlier search cannot reinstate an unavailable day without confirmation.

**Planned chat recovery.** Keep the message editable if it is too long and offer to shorten it or use the form. Offer manual retry for a temporary outage. If the usage allowance is exhausted, keep the form available. Ask a focused question for an unclear preference. Preserve the draft, pending questions and previous results throughout.

## Location and matching

| ID           | Requirement                                                                                                                                                                                                                                                                                                                      |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-GEO-01    | Resolve German ZIPs and named areas, including aliases. Preserve leading zeros. Resolve “Bonn center” to Bonn-Zentrum. Prefer an explicit party destination over background information. Clarify ambiguity. For unsupported ZIPs explain the coverage gap and offer a named area or the Bonn area.                               |
| FR-GEO-02    | Use a configurable default of 10 km around the ZIP center. A named area includes its neighborhoods. A city searches the whole supported metropolitan catalog. Show the area and ZIP default before searching. Show district and address when available on cards.                                                                 |
| FR-GEO-03    | Use the same three area choices in chat and the form. If a parent requires a custom distance, explain the available choices without claiming to enforce it. No map, radius field, proximity ranking, per-venue distances, device permission or home address.                                                                     |
| FR-SEARCH-01 | Respect area, occasion and date. Exclude inactive offers, confirmed closures and proven violations of admission, capacity, attendance or supervision. Show otherwise feasible offers that miss a firm parental condition in **Other options**, with precise reasons. Retain ordinary preference mismatches in the main ranking.  |
| FR-SEARCH-02 | Use **Worth checking** for unresolved decision-critical issues without a known firm conflict. Name what the parent or venue can clarify. Food uncertainty stays on the card. Do not promise age or capacity fit without the relevant inputs. Published sessions always need booking confirmation.                                |
| FR-SEARCH-03 | Rank by weighted fit across activity and interests, age guidance, meals and cake, target budget, adult experience and timing. Skip unanswered wishes. Surface strengths and compromises in words. Keep scores internal. Prefer different venues before repeating packages.                                                       |
| FR-SEARCH-04 | Show up to three ranked activities with a short, supported reason for each. Open details from the whole card. Append up to ten per **Show more**, preserving scroll position. Keep Worth checking and Other options clearly labelled. If all groups are empty, explain supported reasons. Never suggest misreporting attendance. |
| FR-SEARCH-05 | Match an editable activity description to the meaning of verified venue descriptions, even without identical words. For example, “make a keepsake” can favor a pottery studio. Preserve mandatory filters, distinguish uncertain offers and keep search usable if semantic matching is offline.                                  |

**Activity exclusions in conversation v3.** “Anything but painting would be fine” immediately adds an editable **No painting** badge and refreshes a ready search once. Exclude confirmed matches from every result group and widening count. Retain other activities at the same venue. Show insufficient evidence under **Worth checking** when otherwise eligible. Preserve the parent's wording across languages. Clarify an ambiguous exclusion before hiding a broader category.

Removing a wish, expressing a mild dislike and asking to leave a preference alone do not create exclusions. Confirm changes that would relax an existing restriction. Never silently relax an exclusion, even with zero results. Food preferences remain advisory.

### Widening a local search

Start with the selected area. Manual district and ZIP entries use preferred scope. Offer widening or return inside the area editor. Keep the existing API distinction for explicit area requirements and plain conversational input.

| Parent's intent    | Behavior                                                                                                                                                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| “Only Beuel”       | Keep the area mandatory, including at zero results. Do not look for alternatives outside it or suggest widening. The parent can explicitly change this restriction.                                                                         |
| “Preferably Beuel” | Show local results first and proactively mention suitable alternatives, including a compact count for five or more local venues.                                                                                                            |
| “In Beuel”         | Leave preference unspecified. Suggest widening with fewer than five suitable local venues. With five or more, offer widening if an Important structured non-food wish lacks a confirmed local match. Otherwise keep the manual action only. |

Use a prominent invitation for 0–2 local venues and an inline invitation for three or four. Show numbers only for a positive, current count of additional distinct venues with at least one recommended offering. Exclude uncertain choices, parental compromises in Other options and disqualified offerings from both counts. Five packages at one venue represent one choice of venue. An unmet food wish alone never triggers widening.

> We found 2 suitable venues in Beuel. Another 8 venues in the Bonn area offer 13 matching activities.

Use actual counts in place of these illustrative numbers. Place **Widen to Bonn and surroundings** inside the invitation below the displayed venues. The manual action is available for any flexible local search, even if the count fails. **Keep Beuel** preserves the current results. Widen only on acceptance. **Back to Beuel** restores the original area and preference without losing subsequent edits to other criteria. Never prompt for wider results in a metro-wide search.

For explicit alternatives such as “Beuel or Bad Godesberg”, ask which to try first or offer the whole Bonn area. Multiple simultaneous areas are deferred.

## Price and decision support

| ID          | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-PRICE-01 | Show prices even without a budget. Support free, exact, minimum, range, partial and unknown amounts. Display package inclusions, published child and adult rates, mandatory fees, applicable conditional charges, optional extras separately and an estimated group total where supported.                                                                                                                                          |
| FR-PRICE-02 | Accept total, per-child or per-participant amounts. “Around €250” is a target, “maximum €250” a binding cap. Clarify unclear units before comparing. No budget or explicit flexibility means no price cutoff or ranking advantage for cheaper offers.                                                                                                                                                                               |
| FR-PRICE-03 | Preserve unknown attendance and unresolved adult charges. Distinguish a known minimum with published rates from a subtotal with missing mandatory rates. If a proven minimum exceeds a binding cap, show the excess in Other options. Use Worth checking for unresolved affordability unless another proven parental conflict already places it in Other options.                                                                   |
| FR-REC-01   | Show outside snacks, drinks, meals and cake separately from venue-provided options and catering. Use only Nice to have or Important for these wishes. No food wish blocks, hides or separates offers. Show known fees. Carry relevant unknowns to the enquiry. Show supervision and adult participation based on attendance, permissions and verified facilities.                                                                   |
| FR-REC-02   | On mobile show compact previews with price and move full terms and source access into the details sheet. Lead each card with the venue, offering and a short, appealing account of what children do and why it fits. Show location, schedule, requirements, estimates, compromises and open questions. Link factual claims to evidence. Make calculation details, source dates, original names and excerpts available on expansion. |
| FR-REC-03   | Suppress unsupported popularity and rebooking claims. Require an attributable survey, sample size and reporting period for percentages. Require evidence covering the claimed geography and occasion for comparisons.                                                                                                                                                                                                               |

A minimum billable headcount affects price only. Show supervision requirements without an independent ranking penalty. Use directional age compatibility for guidance and gradual credit for soft price and time targets. Automatic curation may select up to three competitive experiences using verified facts. Keep stronger matches and all remaining options accessible.

### Wishes and requirements

| Parent says                        | Interpretation                                                                                                         |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| “We'd like to bring food and cake” | Keep general food and cake as separate wishes. Show known permissions by item.                                         |
| “We must bring our own food”       | Record an Important wish. Search as soon as the essentials are ready. No item clarification required.                  |
| “Cake is especially important”     | Increase the influence of cake without removing alternatives.                                                          |
| “We must bring our own cake”       | Favor permission gently. Show “Outside cake prohibited” when known. Leave uncertainty for the enquiry.                 |
| “Preferably around 14:00”          | Retain other compatible starts. If 14:00 is explicitly required, label other known starts on that day as alternatives. |

Distinguish requirements imposed by the venue from wishes expressed by the family. For example, show “One adult must stay” even if the adult count is blank. If the parent specifies zero adults, the offer is incompatible. Do not treat a recommended age range as an admission rule.

### Example price comparisons

The synthetic workshop charges €220 for up to ten children plus €8 per adult. One adult must stay.

| Parent input                   | Expected presentation                                                           |
| ------------------------------ | ------------------------------------------------------------------------------- |
| No adult count or budget       | “From €228 · €220 for up to 10 children + €8 per adult”                         |
| Four adults, no budget         | €252 estimated total, with the calculation available                            |
| €250 target, four adults       | Keep the workshop and show €2 above target.                                     |
| €250 total cap, adults unknown | Worth checking. Offer to add the adult count for an exact comparison.           |
| €250 total cap, four adults    | Other options · €252 estimated total · €2 above your maximum                    |
| Explicit zero adults           | Check supervision first. A venue requiring an accompanying adult is ineligible. |

### Comparison

Compare two or three displayed activities from the results, activity details or chat. Select by checkbox on desktop, long press on mobile or the action in details. Enable Compare for two or three selections. Present one column per activity with an illustration, venue, title and self-contained facts. Highlight strengths and missing information. Surface relevant differences first, preserve the current search and compare complete estimates for the same attendance. Keep optional alternatives explicitly labelled.

### Original offers and enquiries

| ID        | Requirement                                                                                                                                                                                                                                                                                                   |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-REC-04 | Give each card an **Original offer** action when a verified offer URL exists. Otherwise label the verified birthday page or venue homepage accurately. Show a local source preview in fixture mode. Never invent a link.                                                                                      |
| FR-ENQ-01 | Offer **Draft enquiry** directly in details and comparison. On request prepare an editable English subject and message using the chosen offer, known event facts, relevant wishes and open questions about availability, price and conditions. Omit unknown details, children's names and the private budget. |
| FR-ENQ-02 | Let the parent review, edit and copy the draft, with manual selection if clipboard access fails. Keep it in page memory only. Do not send, book, save or pin. Preserve direct access to the original offer without requiring a draft.                                                                         |

## Maintaining trust in the catalog

| ID         | Requirement                                                                                                                                                                                                       |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-DISC-01 | Search periodically for new venues and group activities. Read German and English sources. Refresh saved offerings and verify stale or missing decision-critical facts on a shortlist.                             |
| FR-DISC-02 | Publish only with authoritative evidence of identity, location, relevance and applicable schedule. Keep ambiguous candidates for review. Avoid duplicate listings across sources and repeated jobs.               |
| FR-CAT-01  | Preserve stable identifiers and evidence history when facts change. Remove confirmed closures or ended offers from active results. Require repeated direct evidence before archiving other disappearing listings. |
| FR-CAT-02  | Preserve the catalog on empty discovery results and temporary provider failures. Display uncertainty when a stale fact cannot be resolved. Support reactivation after verification.                               |

## Operational requirements

| ID          | Requirement                                                                                                                                                                                                                                                     |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-I18N-01 | English UI and replies, English formatting, EUR, kilometers and Europe/Berlin local dates. Preserve German venue names and addresses. Keep facts language-independent.                                                                                          |
| NFR-OBS-01  | Diagnose latency, AI usage, source failures and catalog freshness through structured logs, metrics, traces and limited anonymous UI diagnostics. Monitoring failure must not block planning.                                                                    |
| NFR-PRIV-01 | No login or saved family profiles. Keep parent input in current-page memory. Avoid requesting identifying details about children. Exclude sensitive input from telemetry.                                                                                       |
| NFR-RUN-01  | Configured development uses real chat. Provide a separate offline demo and ordinary tests with repeatable external responses, zero provider expenditure and no required credentials. Label modes clearly and keep manual search usable after provider failures. |
| NFR-PERF-01 | Meet the [MVP performance targets](MVP.md#release-checks) with accessible, responsive controls. Show useful catalog results before optional verification completes.                                                                                             |

## Scope boundaries

**Internal MVP** — Bonn birthdays and hosted group activities. Include the automated discovery and verification workflows with external traffic replaced by fixtures. Parents can compare visible offers, inspect the original source preview and copy an enquiry without saving a plan.

**Phase 07 development** — Verify [real conversational interpretation](plans/07-live-interpretation-trial.md) separately using fictional input, bounded spending and a synthetic local catalog. The offline demo remains available independently.

**Subsequent validation** — Live catalog providers, coverage sampling, parent usability research and production operations. Public performances and other date-specific ticketed events require occurrence, group-ticket and rescheduling support before release.

**Deferred ideas** — Pinned shortlists, more languages, more markets, family accounts, feedback collection and an administration UI. These have no MVP implementation dependencies.

**Outside the current product** — Booking guarantees, payments, reservations, contacting venues for parents, off-site adult itineraries, driving directions and unrestricted crawling.
