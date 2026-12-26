import type { EventCriteria } from '@happykid/shared/criteria';
import { defined } from '@happykid/shared/defined';
import type {
  AgeGuidance,
  CriterionMatch,
  OfferingEvaluation,
  OfferingFacts,
} from '@happykid/shared/eligibility';
import { startDistance } from '@happykid/shared/schedule';

/**
 * Validate server settings at startup.
 *
 * @returns Parsed runtime settings.
 */
export const config = {
  version: '7.3',
  gap: 0.05,
  limit: 12,
  timeout: 750,
  overrun: 0.2,
  bands: [2, 4, 6, 9, 13, 16],
  younger: [0.75, 0.2],
  older: [0.5, 0.1],
  timing: [
    [0, 1],
    [15, 0.9],
    [30, 0.75],
    [60, 0.5],
    [120, 0],
  ] as const,
  weights: { interest: 30, ageGuidance: 20, budget: 20, food: 10, adultPlan: 10, time: 10 },
};
type Dimension = keyof typeof config.weights;

/**
 * Compare group ages with the recommended range.
 *
 * @param ages - Requested child ages.
 * @param guide - Suggested age interval.
 * @returns Age fit when guidance is available.
 */
export function ageFit(ages: EventCriteria['childAges'], guide?: AgeGuidance): number | undefined {
  if (!ages || !guide) return;
  const band = (n: number): number => config.bands.filter((x): boolean => x <= n).length;
  const { min: lower, max: upper } = guide;
  function fit(n: number): number {
    const edge = Math.max(lower, Math.min(n, upper));
    if (n === edge) return 1;
    return (
      ((n < edge ? config.younger : config.older)[Math.abs(n - edge) - 1] ?? 0) *
      (band(edge) === band(n) ? 1 : 0.8)
    );
  }
  let sum = 0,
    min = 1;
  function add(n: number): void {
    const v = fit(n);
    sum += v;
    min = Math.min(min, v);
  }
  if (Array.isArray(ages)) ages.forEach(add);
  else {
    // All ages more than two years beyond guidance contribute zero.
    const lo = Math.max(ages.min, guide.min - 2),
      hi = Math.min(ages.max, guide.max + 2);
    if (lo > ages.min || hi < ages.max) min = 0;
    sum = Math.max(0, Math.min(hi, guide.max) - Math.max(lo, guide.min) + 1);
    for (let n = lo; n <= Math.min(hi, guide.min - 1); n++) add(n);
    for (let n = Math.max(lo, guide.max + 1); n <= hi; n++) add(n);
  }
  return (0.8 * sum) / (Array.isArray(ages) ? ages.length : ages.max - ages.min + 1) + 0.2 * min;
}
/**
 * Interpolate schedule fit from the distance in minutes.
 *
 * @param distance - Distance in minutes.
 * @returns Timing score.
 */
export function timeFit(distance: number): number {
  for (let i = 1; i < config.timing.length; i++) {
    const [x, y] = defined(config.timing[i - 1]),
      [a, b] = defined(config.timing[i]);
    if (distance <= a) return y + ((b - y) * (distance - x)) / (a - x);
  }
  return 0;
}
/**
 * Compare the estimated cost with the spending target.
 *
 * @param target - Group budget in cents.
 * @param price - Estimated charges.
 * @returns Budget score when comparable.
 */
export function budgetFit(
  target: number | undefined,
  price: OfferingEvaluation['price'],
): number | undefined {
  const { minimumMinor: min, maximumMinor: max } = price;
  if (target === undefined || min === null || (max === null && min <= target)) return;
  const credit = (n: number): number =>
    n <= target ? 1 : target === 0 ? 0 : Math.max(0, 1 - (n - target) / (config.overrun * target));
  return (credit(min) + credit(max ?? min)) / 2;
}
/**
 * Carries offer facts and evaluation through ranking.
 */
export interface Item {
  /** Evaluation used to rank the offer. */
  result: OfferingEvaluation;
  /** Verified inputs for the evaluation. */
  facts: OfferingFacts;
  /** Activity category used for diversity. */
  format: string;
  /** Public offer title. */
  title: string;
  /** Supported venue description. */
  description?: string;
  /** Evidence record supporting the description. */
  descriptionId?: string;
  /** Weighted preference fit. */
  score?: number;
  /** Evidence confidence for ordering similar offers. */
  confidence?: number;
  /** Group used for ordering or editing. */
  group?: number;
}
/**
 * Update an item with weighted fit and confidence.
 *
 * @param item - Offer to score.
 * @param c - Applied criteria.
 * @param similarity - Optional semantic similarity.
 */
export function score(item: Item, c: EventCriteria, similarity?: number): void {
  const { result: r, facts: f } = item;
  const wishes: { d: Dimension; value?: number; factor: number }[] = [];
  function assess(m: CriterionMatch): [Dimension, number | undefined] {
    const v =
      m.match === 'unknown'
        ? undefined
        : m.match === 'strong'
          ? 1
          : m.match === 'partial'
            ? 0.6
            : 0;
    switch (m.criterion) {
      case 'interest':
        // Semantic fit can order untagged wishes, but cannot prove a venue offers them.
        return [m.criterion, v ?? similarity];
      case 'adultPlan':
        return [m.criterion, v];
      case 'ageGuidance': {
        const group = ageFit(c.childAges, f.guidance);
        const child =
          c.occasion === 'birthday' && c.birthdayChildAge != null
            ? ageFit([c.birthdayChildAge], f.guidance)
            : undefined;
        return [
          'ageGuidance',
          group != null && child != null ? (group + child) / 2 : (group ?? child),
        ];
      }
      case 'budget':
        return ['budget', budgetFit(m.amountMinor, r.price)];
      case 'startTime':
        return ['time', m.match === 'mismatch' ? timeFit(startDistance(c, f)) : v];
      case 'duration': {
        const n = f.offer.duration_minutes,
          w = defined(c.durationMinutes).value;
        return ['time', n ? timeFit(Math.max(0, (w.min ?? n) - n, n - (w.max ?? n))) : undefined];
      }
      default:
        return ['food', v];
    }
  }
  for (const m of r.matches)
    if (m.strength !== 'required') {
      const [d, value] = assess(m);
      wishes.push({ d, value, factor: m.strength === 'important' ? 2 : 1 });
    }
  const phrase = c.activityDescription;
  if (
    phrase &&
    !c.interests.some((i): boolean => i.value.toLowerCase() === phrase.value.toLowerCase())
  )
    wishes.push({
      d: 'interest',
      value: similarity,
      factor: phrase.strength === 'important' ? 2 : 1,
    });
  let points = 0,
    total = 0,
    known = 0;
  const counts = new Map<Dimension, number>();
  for (const { d } of wishes) counts.set(d, (counts.get(d) ?? 0) + 1);
  for (const { d, value, factor } of wishes) {
    const w = (config.weights[d] * factor) / defined(counts.get(d));
    total += w;
    if (value !== undefined) {
      points += w * value;
      known += w;
    }
  }
  item.score = known ? points / known : undefined;
  item.confidence = total ? known / total : 0;
}

/**
 * Order scored offers with stable tie breaking.
 *
 * @param items - Scored candidates.
 * @returns Ranked items.
 */
export function order(items: Item[]): Item[] {
  const value = (i: Item): number => i.score ?? -1;
  const compare = (a: Item, b: Item): number => value(b) - value(a);
  items.sort(compare);
  let top = -2,
    group = 0;
  for (const i of items) {
    if (top === -2 || top - value(i) > config.gap) {
      top = value(i);
      group++;
    }
    i.group = group;
  }
  items.sort(
    (a, b): number =>
      defined(a.group) - defined(b.group) ||
      defined(b.confidence) - defined(a.confidence) ||
      compare(a, b) ||
      Number(!!b.description) - Number(!!a.description) ||
      a.result.venueId.localeCompare(b.result.venueId) ||
      a.result.offeringId.localeCompare(b.result.offeringId),
  );
  const venues = new Set<string>(),
    formats = new Set<string>();
  const first: Item[] = [],
    repeat: Item[] = [],
    same: Item[] = [];
  let last = '';
  for (const i of items) {
    if (venues.has(i.result.venueId)) {
      repeat.push(i);
      continue;
    }
    venues.add(i.result.venueId);
    const tier = i.group + ':' + i.confidence;
    if (tier !== last) {
      first.push(...same);
      same.length = 0;
      last = tier;
    }
    (formats.has(i.format) ? same : first).push(i);
    formats.add(i.format);
  }
  return [...first, ...same, ...repeat];
}
