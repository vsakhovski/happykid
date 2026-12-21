import { defined } from './defined.js';
import type { PriceRule } from './catalog.js';
import type { EventCriteria } from './criteria.js';
import type { CriterionMatch } from './eligibility.js';

type OpenCharge =
  | 'price'
  | 'overlapping_rules'
  | 'child_count'
  | 'adult_count'
  | 'paying_adults'
  | 'extra_child_rate'
  | 'adult_rate'
  | 'service_rate'
  | 'overflow';

/**
 * Explains one charge in a price estimate.
 */
export interface PriceComponent {
  /** Category of price component. */
  kind: 'base' | 'extraChildren' | 'extraAdults' | 'minimumSpend' | 'mandatoryFee' | 'service';
  /** Published charge rule. */
  charge: 'mandatory' | 'conditional' | 'optional';
  /** Whether the estimate includes this component. */
  applied: boolean;
  /** Unit used to calculate the charge. */
  basis: PriceRule['basis'] | 'flat' | 'perAdult';
  /** Amount in currency minor units. */
  amountMinor: number | null;
  /** Upper cost bound in cents when known. */
  maximumMinor?: number;
  /** Children covered by the base charge. */
  includedChildren?: number;
  /** Adults covered by the base charge. */
  includedAdults?: number;
  /** Optional service identifier. */
  serviceId?: string;
  /** Number of billable units. */
  quantity: number | null;
  /** Minimum billable units with current information. */
  minimumQuantity?: number;
  /** Component subtotal in cents. */
  subtotalMinor: number | null;
  /** Supporting catalog evidence identifiers. */
  evidenceIds: string[];
}

/**
 * Describes known costs and unresolved charges in minor units.
 */
export interface PriceEstimate {
  /** Outcome of the assessment. */
  status: 'free' | 'exact' | 'minimum' | 'range' | 'partial' | 'unknown';
  /** Lower cost bound in cents when known. */
  minimumMinor: number | null;
  /** Upper cost bound in cents when known. */
  maximumMinor: number | null;
  /** Currency code for every component. */
  currency: 'EUR';
  /** Individual charges considered. */
  components: PriceComponent[];
  /** Missing inputs that affect the total. */
  unresolvedCharges: OpenCharge[];
  /** Supporting catalog evidence identifiers. */
  evidenceIds: string[];
}

function unknown(reason: OpenCharge, evidenceIds: string[]): PriceEstimate {
  return {
    status: 'unknown',
    currency: 'EUR',
    minimumMinor: null,
    maximumMinor: null,
    components: [],
    unresolvedCharges: [reason],
    evidenceIds,
  };
}

function cents(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new RangeError('Price outside safe integer range');
  return value;
}

/**
 * Apply supported charges using known attendance.
 *
 * @param criteria - Requested event criteria.
 * @param rules - Published charge rules.
 * @param adultMinimum - Minimum adults to include.
 * @param evidenceIds - Evidence supporting the input.
 * @param minimumParticipants - Minimum billable attendance.
 * @returns Price bounds and component breakdown.
 */
export function estimatePrice(
  criteria: EventCriteria,
  rules: PriceRule[] | undefined,
  adultMinimum: number | null,
  evidenceIds: string[],
  minimumParticipants = 0,
): PriceEstimate {
  const active = rules?.filter(
    (rule): boolean =>
      (!rule.valid_from || rule.valid_from <= criteria.date) &&
      (!rule.valid_until || rule.valid_until >= criteria.date),
  );
  if (!active?.length) return unknown('price', evidenceIds);
  if (active.length > 1) return unknown('overlapping_rules', evidenceIds);
  try {
    return calculate(criteria, defined(active[0]), adultMinimum, evidenceIds, minimumParticipants);
  } catch (error) {
    if (error instanceof RangeError) return unknown('overflow', evidenceIds);
    throw error;
  }
}

function calculate(
  criteria: EventCriteria,
  rule: PriceRule,
  adultMinimum: number | null,
  evidenceIds: string[],
  minimumParticipants: number,
): PriceEstimate {
  const { childCount: children, adultCount: adults } = criteria;
  const total = children === null || adults === null ? null : children + adults;
  // Lower bounds are never reported as actual attendance or exact component subtotals.
  const adultFloor = adults ?? adultMinimum ?? 0;
  const participantFloor = Math.max(minimumParticipants, (children ?? 0) + adultFloor);
  const components: PriceComponent[] = [];
  const open = new Set<OpenCharge>();
  let lower = 0;
  let upper: number | null = 0;

  function add(
    component: Omit<PriceComponent, 'evidenceIds' | 'subtotalMinor' | 'applied' | 'charge'>,
    charge: PriceComponent['charge'] = 'mandatory',
    applied = true,
  ): void {
    const { amountMinor, quantity, minimumQuantity, basis } = component;
    const subtotalMinor =
      basis === 'minimum' || basis === 'range'
        ? null
        : quantity === 0 || amountMinor === 0
          ? 0
          : amountMinor === null || quantity === null
            ? null
            : cents(amountMinor * quantity);
    components.push({ ...component, charge, applied, subtotalMinor, evidenceIds });
    if (!applied) return;
    if (amountMinor !== null)
      lower = cents(lower + amountMinor * (quantity ?? minimumQuantity ?? 0));
    const max = component.maximumMinor ?? subtotalMinor;
    upper = upper === null || max === null ? null : cents(upper + max);
  }

  const base = {
    kind: 'base',
    basis: rule.basis,
    amountMinor: rule.basis === 'free' ? 0 : rule.amount,
  } as const;
  if (rule.basis === 'perParticipant') {
    // When observers are not charged we cannot infer how many adults are participating.
    const activityOnly = rule.participantScope === 'activityOnly' && adults !== 0;
    if (children === null) open.add('child_count');
    if (activityOnly) open.add('paying_adults');
    else if (adults === null) open.add('adult_count');
    if (rule.includedAdults !== undefined || rule.extraAdult !== undefined) {
      // The same adult would have two possible rates.
      return unknown('overlapping_rules', evidenceIds);
    }
    add({
      ...base,
      quantity: activityOnly ? null : total,
      minimumQuantity: activityOnly ? (children ?? 0) : participantFloor,
    });
  } else if (rule.basis === 'perChild') {
    if (children === null) open.add('child_count');
    add({
      ...base,
      quantity: children === null ? null : Math.max(children, rule.minimumBillableChildren ?? 0),
      minimumQuantity: rule.minimumBillableChildren,
      includedAdults: rule.includedAdults,
    });
  } else if (rule.basis === 'package') {
    add({
      ...base,
      quantity: 1,
      includedChildren: rule.includedChildren,
      includedAdults: rule.includedAdults,
    });
    if (rule.includedChildren !== undefined) {
      const extra = children === null ? null : Math.max(0, children - rule.includedChildren);
      if (extra === null && rule.extraChild !== 0) open.add('child_count');
      if (extra !== 0 && rule.extraChild === undefined) open.add('extra_child_rate');
      if (extra !== 0 || rule.extraChild !== undefined) {
        add({
          kind: 'extraChildren',
          basis: 'perChild',
          quantity: extra,
          amountMinor: rule.extraChild ?? null,
        });
      }
    } else if (rule.extraChild !== undefined) {
      open.add('extra_child_rate');
      add({
        kind: 'extraChildren',
        basis: 'perChild',
        quantity: null,
        amountMinor: rule.extraChild,
      });
    }
  } else {
    add({ ...base, quantity: 1, maximumMinor: rule.basis === 'range' ? rule.maximum : undefined });
  }

  if (
    rule.basis !== 'free' &&
    rule.basis !== 'perParticipant' &&
    (rule.basis === 'perChild' ||
      rule.includedAdults !== undefined ||
      rule.extraAdult !== undefined)
  ) {
    const included = rule.includedAdults ?? 0;
    const extra = adults === null ? null : Math.max(0, adults - included);
    if (extra === null && rule.extraAdult !== 0) open.add('adult_count');
    if (extra !== 0 && rule.extraAdult === undefined) open.add('adult_rate');
    if (extra !== 0 || rule.extraAdult !== undefined) {
      add({
        kind: 'extraAdults',
        basis: 'perAdult',
        amountMinor: rule.extraAdult ?? null,
        quantity: extra,
        minimumQuantity: Math.max(0, adultFloor - included),
      });
    }
  }

  for (const service of rule.services ?? []) {
    const trigger = service.whenRequired;
    const applied = !!trigger && criteria.food?.[trigger] === 'required';
    const quantity = service.basis === 'flat' ? 1 : service.basis === 'perChild' ? children : total;
    if (applied) {
      if (service.amount === undefined) open.add('service_rate');
      if (quantity === null && children === null) open.add('child_count');
      if (service.basis === 'perParticipant' && adults === null) open.add('adult_count');
    }
    add(
      {
        kind: 'service',
        serviceId: service.id,
        basis: service.basis,
        amountMinor: service.amount ?? null,
        quantity,
        minimumQuantity: service.basis === 'perParticipant' ? participantFloor : undefined,
      },
      trigger ? 'conditional' : 'optional',
      applied,
    );
  }
  if (rule.basis !== 'free') {
    if (rule.minimum !== undefined) {
      const floor = rule.minimum;
      components.push({
        kind: 'minimumSpend',
        basis: 'minimum',
        amountMinor: floor,
        quantity: 1,
        charge: 'mandatory',
        subtotalMinor: upper === lower ? Math.max(0, floor - lower) : null,
        applied: true,
        evidenceIds,
      });
      lower = Math.max(floor, lower);
      if (upper !== null) upper = Math.max(floor, upper);
    }
    if (rule.mandatoryFee !== undefined) {
      add({ kind: 'mandatoryFee', basis: 'flat', amountMinor: rule.mandatoryFee, quantity: 1 });
    }
  }
  const status = open.size
    ? 'partial'
    : rule.basis === 'minimum'
      ? 'minimum'
      : upper !== lower
        ? 'range'
        : lower === 0
          ? 'free'
          : 'exact';
  return {
    status,
    currency: 'EUR',
    minimumMinor: lower === 0 && open.size ? null : lower,
    maximumMinor: upper,
    components,
    unresolvedCharges: [...open],
    evidenceIds,
  };
}

/**
 * Convert the requested budget to a comparable group limit.
 *
 * @param criteria - Requested event criteria.
 * @param price - Estimated charges.
 * @returns Budget comparison when requested.
 */
export function compareBudget(
  criteria: EventCriteria,
  price: PriceEstimate,
): CriterionMatch | undefined {
  const { budget, childCount, adultCount } = criteria;
  if (!budget || budget.basis === 'flexible') return;
  const result: CriterionMatch = {
    criterion: 'budget',
    strength: budget.strength,
    match: 'unknown',
    reasonCode: 'budget',
    evidenceIds: price.evidenceIds,
  };
  if (budget.basis !== 'total' && childCount === null)
    return { ...result, reasonCode: 'child_count' };
  if (budget.basis === 'perParticipant' && adultCount === null)
    return { ...result, reasonCode: 'adult_count' };
  const count =
    budget.basis === 'total'
      ? 1
      : budget.basis === 'perChild'
        ? defined(childCount)
        : defined(childCount) + defined(adultCount);
  const limit = count * budget.amountMinor;
  if (!Number.isSafeInteger(limit)) return result;
  result.amountMinor = limit;
  if (price.minimumMinor !== null && price.minimumMinor > limit) {
    return { ...result, match: 'mismatch', excessMinor: price.minimumMinor - limit };
  }
  if (price.maximumMinor !== null) {
    return { ...result, match: price.maximumMinor <= limit ? 'strong' : 'partial' };
  }
  return result;
}
