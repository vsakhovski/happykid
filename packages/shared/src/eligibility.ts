import type { Offering, SessionPolicy, Venue } from './catalog.js';
import { explorationCriteria, type EventCriteria, type Strength } from './criteria.js';
import { calendarDay, assessSchedule } from './schedule.js';
import { compareBudget, estimatePrice, type PriceEstimate } from './pricing.js';

export type Eligibility = 'eligible' | 'alternative' | 'needsConfirmation' | 'excluded';
export type Match = 'strong' | 'partial' | 'unknown' | 'mismatch';
export type Criterion =
  | 'ageGuidance'
  | 'interest'
  | 'catering'
  | 'outsideMeals'
  | 'outsideCake'
  | 'outsideSnacks'
  | 'outsideDrinks'
  | 'bringOwnFood'
  | 'adultPlan'
  | 'startTime'
  | 'duration'
  | 'budget';
export type ReasonCode =
  | 'inactive'
  | 'occasion'
  | 'admission_age'
  | 'child_capacity'
  | 'total_capacity'
  | 'supervision'
  | 'age_guidance'
  | 'interest'
  | 'food_policy'
  | 'adult_arrangement'
  | 'validity'
  | 'closed'
  | 'schedule'
  | 'start_time'
  | 'duration'
  | 'price'
  | 'budget'
  | 'adult_count'
  | 'child_count';

export interface CriterionMatch {
  criterion: Criterion;
  strength: Strength;
  match: Match;
  reasonCode: ReasonCode;
  evidenceIds: string[];
  value?: string;
  amountMinor?: number;
  excessMinor?: number;
  differenceMinutes?: number;
  requestedWindow?: { earliest?: string; latest?: string } | { min?: number; max?: number };
  actualMinutes?: number;
}

export interface VenueRequirement {
  reasonCode: ReasonCode;
  status: 'satisfied' | 'contradicted' | 'unresolved' | 'unchecked';
  evidenceIds: string[];
  min?: number;
  max?: number;
  requested?: number;
  youngest?: number;
  oldest?: number;
  childrenPerAdult?: number;
  adultsMayLeave?: boolean;
  minimumAttendance?: number;
  occasions?: string[];
  validFrom?: string;
  validUntil?: string;
  sessions?: SessionPolicy;
  durationMinutes?: number;
  hours?: [string, string][];
}

export interface UnresolvedFact {
  reasonCode: ReasonCode;
  criterion?: Criterion;
  value?: string;
  ask: 'parent' | 'venue';
  blocking: boolean;
  evidenceIds: string[];
}

export function classify(requirements: VenueRequirement[], matches: CriterionMatch[]): Eligibility {
  const required = matches.filter(
    (m) => m.strength === 'required' && m.reasonCode !== 'food_policy',
  );
  if (requirements.some((r) => r.status === 'contradicted')) return 'excluded';
  if (required.some((m) => m.match === 'mismatch')) return 'alternative';
  if (
    requirements.some((r) => r.status === 'unresolved') ||
    required.some((m) => m.match !== 'strong')
  ) {
    return 'needsConfirmation';
  }
  return 'eligible';
}

export interface OfferingEvaluation {
  venueId: string;
  offeringId: string;
  eligibility: Eligibility;
  matches: CriterionMatch[];
  requirements: VenueRequirement[];
  requiredAdults: number | null;
  price: PriceEstimate;
  uncertainties: UnresolvedFact[];
  bookingAvailability: 'unconfirmed';
}

// Only trusted terms enter these checks. Missing optional family data leaves the check open.
function bounds(requested: number | null, min?: number, max?: number): VenueRequirement['status'] {
  if (requested === null) return 'unchecked';
  if ((min !== undefined && requested < min) || (max !== undefined && requested > max)) {
    return 'contradicted';
  }
  return max === undefined ? 'unresolved' : 'satisfied';
}

export interface AgeGuidance {
  min: number;
  max: number;
}

export type FoodKey = keyof NonNullable<Offering['food_policy']>;

// Projections contain only current, supported terms. Independent observations retain their own IDs.
export interface OfferingFacts {
  offer: Partial<Offering> & Pick<Offering, 'id' | 'venue_id'>;
  venue: Pick<Venue, 'id' | 'archived_at' | 'weekly_hours' | 'date_exceptions' | 'amenities'>;
  guidance?: AgeGuidance;
  sessions?: SessionPolicy;
  ids: Record<
    | 'venue'
    | 'offer'
    | 'guidance'
    | 'supervision'
    | 'sessions'
    | 'price'
    | 'outsideCake'
    | 'outsideMeals'
    | 'catering',
    string[]
  > &
    Partial<Record<FoodKey, string[]>>;
}

export function assessAttendance(
  criteria: EventCriteria,
  offer: Partial<Offering>,
  evidenceIds: string[],
  guidance?: AgeGuidance,
  guidanceIds: string[] = [],
  supervisionIds = evidenceIds,
) {
  const { childAges, childCount, adultCount } = criteria;
  const requirements: VenueRequirement[] = [];
  const matches: CriterionMatch[] = [];
  const occasions = offer.occasion_ids;
  requirements.push({
    reasonCode: 'occasion',
    evidenceIds,
    occasions,
    status: !occasions
      ? 'unresolved'
      : occasions.includes(criteria.occasion)
        ? 'satisfied'
        : 'contradicted',
  });

  // Keep the supplied age list distinct from a continuous range when judging advisory overlap.
  let youngest: number | undefined;
  let oldest: number | undefined;
  if (Array.isArray(childAges)) {
    for (const age of childAges) {
      youngest = Math.min(youngest ?? age, age);
      oldest = Math.max(oldest ?? age, age);
    }
  } else if (childAges) {
    youngest = childAges.min;
    oldest = childAges.max;
  }
  if (criteria.occasion === 'birthday' && criteria.birthdayChildAge != null) {
    const age = criteria.birthdayChildAge;
    youngest = Math.min(youngest ?? age, age);
    oldest = Math.max(oldest ?? age, age);
  }
  const { min_age: min, max_age: max } = offer;
  let ageStatus: VenueRequirement['status'] = 'unchecked';
  if (youngest !== undefined && oldest !== undefined) {
    const violation = (min !== undefined && youngest < min) || (max !== undefined && oldest > max);
    ageStatus = violation
      ? 'contradicted'
      : min === undefined && max === undefined && !guidance
        ? 'unresolved'
        : 'satisfied';
    let match: Match = 'unknown';
    if (guidance) {
      const overlaps = Array.isArray(childAges)
        ? childAges.some((age) => age >= guidance.min && age <= guidance.max)
        : youngest <= guidance.max && oldest >= guidance.min;
      match =
        youngest >= guidance.min && oldest <= guidance.max
          ? 'strong'
          : overlaps
            ? 'partial'
            : 'mismatch';
    }
    matches.push({
      criterion: 'ageGuidance',
      strength: 'preferred',
      match,
      reasonCode: 'age_guidance',
      evidenceIds: guidanceIds,
    });
  }
  requirements.push({
    reasonCode: 'admission_age',
    status: ageStatus,
    evidenceIds,
    min,
    max,
    youngest,
    oldest,
  });
  requirements.push({
    reasonCode: 'child_capacity',
    evidenceIds,
    min: offer.min_children,
    max: offer.max_children,
    requested: childCount ?? undefined,
    status: bounds(childCount, offer.min_children, offer.max_children),
  });

  const { minAdults, childrenPerAdult, adultsMayLeave } = offer.supervision ?? {};
  const childFloor = childCount ?? offer.min_children ?? 0;
  // The advertised package minimum can imply a lower bound even before a count is supplied.
  const knownFloor = childrenPerAdult
    ? Math.max(minAdults ?? 0, Math.ceil(childFloor / childrenPerAdult))
    : minAdults;
  const requiredAdults = childrenPerAdult && childCount === null ? null : (knownFloor ?? null);
  let supervision: VenueRequirement['status'] = 'unchecked';
  if (adultCount !== null && knownFloor !== undefined && adultCount < knownFloor)
    supervision = 'contradicted';
  else if (
    knownFloor === undefined &&
    !childrenPerAdult &&
    (adultCount === 0 || criteria.adultPlan?.strength === 'required' || !!offer.supervision)
  )
    supervision = 'unresolved';
  else if (adultCount !== null && requiredAdults !== null) supervision = 'satisfied';
  requirements.push({
    reasonCode: 'supervision',
    status: supervision,
    evidenceIds: supervisionIds,
    requested: adultCount ?? undefined,
    min: knownFloor,
    childrenPerAdult,
    adultsMayLeave,
  });

  const { min_participants: low, max_participants: high } = offer;
  if (low !== undefined || high !== undefined) {
    const total = childCount !== null && adultCount !== null ? childCount + adultCount : null;
    // A lower bound can prove impossibility without assuming an actual attendance count.
    const minimumAttendance = childFloor + Math.max(knownFloor ?? 0, adultCount ?? 0);
    let status: VenueRequirement['status'];
    if (high !== undefined && minimumAttendance > high) status = 'contradicted';
    else if (childCount === null) status = 'unchecked';
    else if (total !== null) status = total < (low ?? 0) ? 'contradicted' : 'satisfied';
    else status = high !== undefined || minimumAttendance < (low ?? 0) ? 'unresolved' : 'satisfied';
    requirements.push({
      reasonCode: 'total_capacity',
      status,
      evidenceIds: [...new Set([...evidenceIds, ...supervisionIds])],
      min: low,
      max: high,
      requested: total ?? undefined,
      minimumAttendance,
    });
  }
  const adultFloor = Math.max(
    knownFloor ?? 0,
    childCount === null ? 0 : (offer.min_participants ?? 0) - childCount,
  );
  return { requirements, matches, requiredAdults, adultFloor };
}

function arrangement(
  criteria: EventCriteria,
  facts: OfferingFacts,
  requiredAdults: number | null,
): Match {
  const { adultCount, adultPlan } = criteria;
  const { supervision } = facts.offer;
  if (adultCount === 0) return 'mismatch';
  if (adultPlan?.value === 'together') {
    if (supervision?.adultsMayStay === false) return 'mismatch';
    const allSupervising = requiredAdults !== null && adultCount === requiredAdults;
    return supervision?.adultsMayStay || allSupervising ? 'strong' : 'unknown';
  }
  const all = adultPlan?.value === 'allSeparate';
  if (
    supervision?.adultsMayLeave === false ||
    (all && requiredAdults !== null && requiredAdults > 0)
  )
    return 'mismatch';
  if (!all && adultCount !== null && requiredAdults !== null && adultCount <= requiredAdults)
    return 'mismatch';
  if (!supervision?.adultsMayLeave || (!all && (adultCount === null || requiredAdults === null)))
    return 'unknown';
  return facts.venue.amenities?.some((a) => a === 'cafe' || a === 'parentLounge')
    ? 'strong'
    : 'unknown';
}

export function assessPreferences(
  criteria: EventCriteria,
  facts: OfferingFacts,
  requiredAdults: number | null,
) {
  const { offer, ids } = facts;
  const matches: CriterionMatch[] = [];
  for (const criterion of [
    'catering',
    'outsideMeals',
    'outsideCake',
    'outsideSnacks',
    'outsideDrinks',
  ] as const) {
    const strength = criteria.food?.[criterion];
    if (!strength) continue;
    const allowed = offer.food_policy?.[criterion];
    matches.push({
      criterion,
      strength,
      reasonCode: 'food_policy',
      evidenceIds: ids[criterion] ?? [],
      match: allowed === undefined ? 'unknown' : allowed ? 'strong' : 'mismatch',
    });
  }
  if (criteria.food?.bringOwnFood && !criteria.food.outsideMeals && !criteria.food.outsideSnacks) {
    const { outsideMeals, outsideSnacks } = offer.food_policy ?? {};
    matches.push({
      criterion: 'bringOwnFood',
      strength: criteria.food.bringOwnFood,
      reasonCode: 'food_policy',
      evidenceIds: [...ids.outsideMeals, ...(ids.outsideSnacks ?? [])],
      match: outsideMeals
        ? 'strong'
        : outsideSnacks
          ? 'partial'
          : outsideMeals === false && outsideSnacks === false
            ? 'mismatch'
            : 'unknown',
    });
  }
  if (criteria.adultPlan) {
    matches.push({
      criterion: 'adultPlan',
      strength: criteria.adultPlan.strength,
      reasonCode: 'adult_arrangement',
      value: criteria.adultPlan.value,
      match: arrangement(criteria, facts, requiredAdults),
      evidenceIds: [...new Set([...ids.venue, ...ids.supervision])],
    });
  }
  for (const interest of criteria.interests) {
    // An unlisted tag alone cannot prove that the venue prohibits a requested activity.
    matches.push({
      criterion: 'interest',
      strength: interest.strength,
      value: interest.value,
      reasonCode: 'interest',
      evidenceIds: ids.offer,
      match: offer.interest_ids?.includes(interest.value) ? 'strong' : 'unknown',
    });
  }
  return matches;
}

function questions(
  criteria: EventCriteria,
  requirements: VenueRequirement[],
  matches: CriterionMatch[],
  price: PriceEstimate,
) {
  const result: UnresolvedFact[] = [];
  for (const rule of requirements) {
    if (rule.status !== 'unresolved') continue;
    const needsAdults = rule.reasonCode === 'total_capacity' && criteria.adultCount === null;
    result.push({
      reasonCode: needsAdults ? 'adult_count' : rule.reasonCode,
      ask: needsAdults ? 'parent' : 'venue',
      blocking: true,
      evidenceIds: rule.evidenceIds,
    });
  }
  for (const match of matches) {
    if (match.match !== 'unknown' && !(match.strength === 'required' && match.match === 'partial'))
      continue;
    let code = match.reasonCode;
    if (
      code === 'adult_arrangement' &&
      match.value === 'someSeparate' &&
      criteria.adultCount === null
    )
      code = 'adult_count';
    if (code === 'budget') {
      if (price.unresolvedCharges.includes('child_count')) code = 'child_count';
      else if (price.unresolvedCharges.includes('adult_count')) code = 'adult_count';
      else code = 'price';
    }
    const parent = code === 'adult_count' || code === 'child_count';
    result.push({
      criterion: match.criterion,
      value: match.value,
      reasonCode: code,
      ask: parent ? 'parent' : 'venue',
      blocking: match.strength === 'required',
      evidenceIds: match.evidenceIds,
    });
  }
  if (
    requirements.some(
      (r) =>
        r.reasonCode === 'supervision' &&
        r.status === 'unchecked' &&
        r.min === undefined &&
        !r.childrenPerAdult,
    )
  ) {
    result.push({ reasonCode: 'supervision', ask: 'venue', blocking: false, evidenceIds: [] });
  }
  if (price.maximumMinor === null && !matches.some((m) => m.criterion === 'budget')) {
    const reasonCode = price.unresolvedCharges.includes('child_count')
      ? 'child_count'
      : price.unresolvedCharges.includes('adult_count')
        ? 'adult_count'
        : 'price';
    result.push({
      reasonCode,
      ask: reasonCode === 'price' ? 'venue' : 'parent',
      blocking: false,
      evidenceIds: price.evidenceIds,
    });
  }
  return result;
}

export function evaluateOffering(
  criteria: EventCriteria,
  facts: OfferingFacts,
  day = calendarDay(criteria.date),
): OfferingEvaluation {
  const { offer, venue, ids } = facts;
  const { requirements, matches, requiredAdults, adultFloor } = assessAttendance(
    criteria,
    offer,
    ids.offer,
    facts.guidance,
    ids.guidance,
    ids.supervision,
  );
  if (venue.archived_at || offer.archived_at) {
    requirements.push({ reasonCode: 'inactive', status: 'contradicted', evidenceIds: [] });
  }
  const schedule = assessSchedule(criteria, facts, day);
  requirements.push(...schedule.requirements);
  matches.push(...schedule.matches, ...assessPreferences(criteria, facts, requiredAdults));
  const price = estimatePrice(
    criteria,
    offer.price_rules,
    adultFloor,
    ids.price,
    offer.min_participants,
  );
  if (
    criteria.adultCount === null &&
    price.components.some((c) => c.applied && (c.minimumQuantity ?? 0) > 0)
  ) {
    price.evidenceIds = [...new Set([...price.evidenceIds, ...ids.supervision, ...ids.offer])];
  }
  const comparison = compareBudget(criteria, price);
  if (comparison) matches.push(comparison);
  return {
    venueId: venue.id,
    offeringId: offer.id,
    eligibility: classify(requirements, matches),
    matches,
    requirements,
    requiredAdults,
    price,
    bookingAvailability: 'unconfirmed',
    uncertainties: questions(criteria, requirements, matches, price),
  };
}

// The caller supplies the already scoped facts. Do not query, filter, sort or page this batch.
export function evaluateOfferings(
  input: unknown,
  facts: readonly OfferingFacts[],
): OfferingEvaluation[] {
  const criteria = explorationCriteria.parse(input);
  const day = calendarDay(criteria.date);
  return facts.map((item) => evaluateOffering(criteria, item, day));
}
