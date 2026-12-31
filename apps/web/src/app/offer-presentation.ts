import type { VenueRequirement } from '@happykid/shared/eligibility';
import { positionOf } from '@happykid/shared/planning';
import { calendarDay } from '@happykid/shared/schedule';
import type { SearchCard } from '@happykid/shared/search';

import { foods, money } from './planner';

export const experiences = {
  takeHomePottery: 'Paint a ceramic piece to take home.',
  clay: 'Shape a favourite animal from clay.',
  print: 'Print a personal birthday card.',
  marble: 'Swirl colours and lift patterns onto paper.',
  mural: 'Paint one giant picture together.',
  stencil: 'Layer colours with stencils.',
  plants: 'Explore a garden trail together.',
  stars: 'Explore the night sky under a planetarium dome.',
  climb: 'Try climbing challenges together.',
  jump: 'Tackle a jumping course together.',
  robot: 'Build a robot together.',
  sensor: 'Discover how sensors work.',
  bread: 'Shape and bake miniature loaves.',
  pretzel: 'Decorate your own pretzels.',
  rhythm: 'Play with rhythms as a group.',
  pond: 'Explore life in a pond.',
  puzzle: 'Solve clues together.',
  tote: 'Design a tote bag to take home.',
  craft: 'Make a personal keepsake.',
  kite: 'Fly kites together outdoors.',
  football: 'Play a mini football tournament.',
  forest: 'Follow animal tracks in the woods.',
  puppet: 'Explore stories through puppets.',
  play: 'Explore soft play together.',
  music: 'Try instruments and perform together.',
  wood: 'Create prints with wooden blocks.',
  pottery: 'Try pottery together as a family.',
  baking: 'Bake together with a parent.',
  nature: 'Discover nature on a guided walk.',
  art: 'Create a personal artwork.',
  printing: 'Explore printmaking together.',
};
export const labels: Record<string, string> = {
  ...foods,
  ageGuidance: 'Recommended ages',
  adultPlan: 'Adult plans',
  startTime: 'Start time',
  duration: 'Duration',
  budget: 'Budget',
  adult_count: 'Adults attending',
  child_count: 'Children attending',
  admission_age: 'Admission ages',
  child_capacity: 'Group size',
  total_capacity: 'Total capacity',
  supervision: 'Supervision',
  price: 'Final cost',
  schedule: 'Schedule',
  closed: 'Opening day',
  occasion: 'Occasion',
  food_policy: 'Food permissions',
  start_time: 'Start time',
  validity: 'Offer dates',
  adult_arrangement: 'Adult plans',
  interest: 'Activity',
  excluded_activity: 'Excluded activity',
};
type Policy = {
  key: Exclude<keyof typeof foods, 'bringOwnFood'>;
  value: boolean | undefined;
  text: string;
  show: boolean;
};
/**
 * Format a cost estimate with its uncertainty.
 *
 * @param p - Estimated cost.
 * @returns Display price.
 */
export function priceText(p: SearchCard['price']): string {
  if (p.status === 'free') return 'Free';
  if (p.minimumMinor === null) return 'Ask venue for pricing';
  const amount = money(p.minimumMinor);
  if (p.status === 'exact') return amount + ' estimated total';
  if (p.status === 'range' && p.maximumMinor !== null)
    return amount + '–' + money(p.maximumMinor) + ' estimated';
  if (p.unresolvedCharges.some((k): boolean => !['adult_count', 'child_count'].includes(k))) {
    const base = p.components.find((c): boolean => c.kind === 'base');
    return base?.subtotalMinor != null && base.basis === 'perChild'
      ? money(base.subtotalMinor) + ' for ' + base.quantity + ' children'
      : p.minimumMinor
        ? amount + ' known subtotal'
        : 'Ask venue for pricing';
  }
  return p.minimumMinor ? 'From ' + amount : 'Ask venue for pricing';
}
/**
 * Describe start options and duration on the selected date.
 * @param compact - Omit duration in the mobile preview.
 *
 * @param card - Displayed offer.
 * @param date - Local calendar date.
 * @returns Schedule summary.
 */
export function slotText(card: SearchCard, date: string, compact = false): string {
  const req = card.requirements.find((r): boolean => r.reasonCode === 'schedule'),
    s = req?.sessions;
  const weekday = calendarDay(date).weekday;
  const length = req?.durationMinutes;
  const times =
    s?.mode === 'fixed'
      ? s.starts[weekday]
          ?.filter(
            (time): boolean =>
              !req?.hours ||
              req.hours.some(([start, end]): boolean => {
                const minutes = (t: string): number =>
                  Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
                return start <= time && time < end && minutes(end) - minutes(time) >= (length ?? 0);
              }),
          )
          .join(' or ')
      : s?.mode === 'flexible'
        ? 'Flexible window · ' + s.windows[weekday]?.map((x): string => x.join('–')).join(', ')
        : s?.mode === 'byArrangement'
          ? 'By arrangement'
          : 'Ask about timing';
  if (compact) return times || 'Confirm start';
  return [times || 'Confirm start', length && (length % 60 ? length + ' min' : length / 60 + ' h')]
    .filter(Boolean)
    .join(' · ');
}

/** Display facts shared by cards, comparisons and enquiry previews.
 * @example new OfferView(card, date)
 */
export class OfferView {
  constructor(
    readonly c: SearchCard,
    readonly date: string,
  ) {}
  excess(amount: number, required: boolean): string {
    return (
      (this.c.price.status === 'exact' ? '' : 'At least ') +
      money(amount) +
      (required ? ' above your maximum' : ' above target')
    );
  }
  get warning(): string {
    const miss = this.c.unmetCriteria?.[0];
    if (miss?.excessMinor) return this.excess(miss.excessMinor, true);
    if (miss) return (labels[miss.criterion] ?? miss.criterion) + ' differs from your requirement';
    const denied = this.policies.find((p): boolean => p.show && p.value === false);
    return denied ? foods[denied.key] + ' · No' : '';
  }
  get description(): string | undefined {
    const h = this.c.highlight;
    return h?.evidenceIds.every((id): boolean => this.c.evidence.some((e): boolean => e.id === id))
      ? experiences[h.code]
      : undefined;
  }
  get reason(): string {
    const matches = this.strongMatches;
    const interest = matches.find((a): boolean => a.criterion === 'interest');
    if (interest) return 'A good fit for fans of ' + interest.value + '.';
    if (this.description) return this.description;
    if (matches.some((a): boolean => a.criterion === 'budget'))
      return 'The estimated price fits your budget.';
    if (matches.some((a): boolean => a.criterion === 'ageGuidance'))
      return 'A good fit for your age group.';
    if (this.policies.some((p): boolean => p.key === 'outsideCake' && !!p.show && !!p.value))
      return 'You can bring your own cake.';
    return this.teaser === this.c.title
      ? 'Explore ' + this.c.title + ' in ' + this.c.district + '.'
      : this.teaser;
  }
  get teaser(): string {
    return this.description ?? this.advantages[0]?.text ?? this.c.title;
  }
  private get strongMatches(): SearchCard['matches'] {
    const c = this.c;
    return c.matches
      .filter(
        (m): boolean =>
          m.match === 'strong' &&
          m.evidenceIds.length > 0 &&
          m.evidenceIds.every((id): boolean => c.evidence.some((e): boolean => e.id === id)),
      )
      .sort(
        (a, b): number => Number(b.strength !== 'preferred') - Number(a.strength !== 'preferred'),
      );
  }
  get advantages(): { text: string; ids: string[] }[] {
    return this.strongMatches
      .map((m): { text: string; ids: string[] } => ({
        text:
          m.criterion === 'interest'
            ? 'Enjoy ' + m.value
            : m.criterion === 'budget'
              ? 'Within your budget'
              : m.criterion === 'ageGuidance'
                ? 'Fits the ages given'
                : m.reasonCode === 'food_policy'
                  ? (m.criterion === 'bringOwnFood' ? 'Bring meals' : labels[m.criterion]) +
                    ' · Yes'
                  : labels[m.criterion] + ' fits your request',
        ids: m.evidenceIds,
      }))
      .slice(0, 3);
  }
  get sourceLabel(): string {
    return this.c.source?.kind === 'offer'
      ? 'Original offer'
      : this.c.source?.kind === 'birthday'
        ? 'Birthday information'
        : 'Venue website';
  }
  get total(): string {
    const p = this.c.price;
    if (p.status === 'unknown' || p.minimumMinor === null) return 'Ask venue';
    if (p.status === 'free') return 'Free';
    if (p.status === 'range' || !p.minimumMinor) return priceText(p);
    if (p.status === 'exact') return money(p.minimumMinor);
    if (p.unresolvedCharges.some((k): boolean => !['adult_count', 'child_count'].includes(k)))
      return money(p.minimumMinor);
    return 'From ' + money(p.minimumMinor);
  }
  get qualifier(): '' | 'Estimate' | 'Adult fee unknown' | 'Subtotal' {
    const p = this.c.price;
    if (p.status === 'exact') return 'Estimate';
    if (p.unresolvedCharges.includes('adult_rate')) return 'Adult fee unknown';
    if (p.status === 'partial' && !this.total.startsWith('From')) return 'Subtotal';
    return '';
  }
  get startTimes(): string {
    return slotText(this.c, this.date, true);
  }
  get slot(): string {
    return slotText(this.c, this.date);
  }
  get rules(): VenueRequirement[] {
    return this.c.requirements.filter(
      (r): boolean =>
        ['child_capacity', 'admission_age', 'total_capacity'].includes(r.reasonCode) &&
        (r.min != null || r.max != null),
    );
  }
  get supervision(): string {
    const r = this.c.requirements.find((x): boolean => x.reasonCode === 'supervision'),
      n = this.c.requiredAdults;
    if (n) return n === 1 ? 'One adult must stay' : n + ' adults must stay';
    if (r?.childrenPerAdult) return 'One adult per ' + r.childrenPerAdult + ' children';
    if (r?.adultsMayLeave === false) return 'Adults must stay';
    return n === 0 ? 'No adult required' : 'Confirm supervision';
  }
  get amenities(): string | undefined {
    return this.c.amenities
      ?.map((a): string =>
        a === 'parentLounge'
          ? 'Parents’ lounge'
          : a === 'cafe'
            ? 'Café'
            : a === 'seating'
              ? 'Seating'
              : a,
      )
      .join(' · ');
  }
  get adultRules(): string {
    const rule = this.c.requirements.find((r): boolean => r.reasonCode === 'supervision');
    return [
      rule?.childrenPerAdult ? 'One supervisor per ' + rule.childrenPerAdult + ' children' : '',
      rule?.adultsMayLeave === undefined
        ? ''
        : rule.adultsMayLeave
          ? 'Other adults may leave the activity'
          : 'Adults must remain on site',
    ]
      .filter(Boolean)
      .join(' · ');
  }
  get policies(): Policy[] {
    return (Object.keys(foods) as (keyof typeof foods)[])
      .filter((k): k is Exclude<typeof k, 'bringOwnFood'> => k !== 'bringOwnFood')
      .map((k): Policy => {
        const value = this.c.food?.[k];
        return {
          key: k,
          value,
          text: foods[k] + ' · ' + (value === undefined ? 'Ask venue' : value ? 'Yes' : 'No'),
          show: this.c.matches.some(
            (m): boolean =>
              m.criterion === k ||
              (m.criterion === 'bringOwnFood' && ['outsideMeals', 'outsideSnacks'].includes(k)),
          ),
        };
      });
  }
  get allowed(): string {
    return this.policies
      .filter((p): boolean | undefined => p.show && p.value)
      .map((p): string => foods[p.key])
      .join(' · ');
  }
  get provided(): string {
    return Object.entries(this.c.food?.venueProvides ?? {})
      .map(([k, v]): string => k + ' ' + (v ? 'yes' : 'no'))
      .join(', ');
  }
  get preview(): {
    id: string;
    source_id: string;
    excerpt: string;
    observed_at: string;
    expires_at: string;
  }[] {
    return this.c.evidence.filter((e): boolean => e.source_id === this.c.source?.previewId);
  }
  get rates(): { visible: boolean; text: string; detail: string }[] {
    return this.c.price.components.map((c): { visible: boolean; text: string; detail: string } => {
      const unit = {
        perChild: ' per child',
        perAdult: ' per adult',
        perParticipant: ' per person',
        package: ' package',
        flat: '',
        minimum: ' minimum',
        range: ' lower bound',
        free: '',
      }[c.basis];
      return {
        visible:
          c.applied && ['base', 'extraAdults', 'extraChildren', 'mandatoryFee'].includes(c.kind),
        text: [
          c.charge === 'optional'
            ? 'Optional'
            : c.charge === 'conditional'
              ? c.applied
                ? 'Applies'
                : 'Conditional, excluded'
              : '',
          c.serviceId ??
            {
              base: '',
              extraChildren: 'Extra child',
              extraAdults: c.amountMinor === null ? 'Adult' : '',
              minimumSpend: 'Minimum spend',
              mandatoryFee: 'Fee',
              service: 'Service',
            }[c.kind],
          c.amountMinor === null ? 'price unknown' : money(c.amountMinor) + unit,
          c.includedChildren &&
          c.includedChildren <=
            (this.rules.find((r): boolean => r.reasonCode === 'child_capacity')?.max ?? Infinity)
            ? 'for up to ' + c.includedChildren + ' children'
            : '',
          c.includedAdults ? 'including ' + c.includedAdults + ' adults' : '',
        ]
          .filter(Boolean)
          .join(' '),
        detail:
          (c.quantity !== null && c.quantity > 1 && c.subtotalMinor != null
            ? ' × ' + c.quantity + ' = ' + money(c.subtotalMinor)
            : '') +
          (c.includedChildren &&
          c.includedChildren >
            (this.rules.find((r): boolean => r.reasonCode === 'child_capacity')?.max ?? Infinity)
            ? ' · Tariff covers ' + c.includedChildren + ' children, subject to group limits'
            : ''),
      };
    });
  }
}
/** Resolve a unique reference within the displayed activities.
 * @param cards - Current display order.
 * @param reference - Name or one-based position.
 * @returns A unique offer when found.
 */
export function resolveCard(cards: SearchCard[], reference: string): SearchCard | undefined {
  const ref = reference.trim().toLowerCase();
  if (!ref) return;
  const pos = positionOf(ref);
  if (pos !== undefined) return cards[pos - 1];
  for (const key of ['title', 'name', 'partial'] as const) {
    const matches = cards.filter((c): boolean =>
      key === 'partial'
        ? [c.title, c.name].some((s): boolean => s.toLowerCase().includes(ref))
        : c[key].toLowerCase() === ref,
    );
    if (matches.length) return matches.length === 1 ? matches[0] : undefined;
  }
  return;
}

/**
 * Resolve a complete comparison selection against the displayed page in reading order.
 * @param cards - Visible activities, including any pages already loaded.
 * @param references - Individual names or positions, or one group reference.
 * @returns Two or three distinct activities, or undefined when clarification is needed.
 */
export function comparisonCards(
  cards: SearchCard[],
  references: string[],
): SearchCard[] | undefined {
  const group =
    references.length === 1
      ? references[0]
          ?.toLowerCase()
          .trim()
          .match(
            /^(?:(?:the )?first|(?:die )?ersten) (\S+)(?: (?:activities|offers|options|aktivitäten|angebote|optionen))?$/,
          )
      : undefined;
  const count = group ? positionOf(group[1] ?? '') : references.length;
  if (count !== 2 && count !== 3) return;
  const matches = group
    ? cards.slice(0, count)
    : references.flatMap((ref): SearchCard[] => {
        const found = resolveCard(cards, ref);
        return found ? [found] : [];
      });
  if (new Set(matches.map((card): string => card.offeringId)).size === count) return matches;
  return;
}
/** Compare complete estimates for the same applied event.
 * @param offers - Selected display facts.
 * @returns A qualified difference or a reason to compare rates.
 */
export function savings(offers: OfferView[]): string {
  if (offers.length < 2) return '';
  if (
    offers.some(
      ({ c }): boolean =>
        !['free', 'exact'].includes(c.price.status) || c.price.minimumMinor === null,
    )
  )
    return 'Compare the rates below. At least one total is still open.';
  const prices = offers.map(({ c }): number => c.price.minimumMinor ?? 0);
  const delta = Math.max(...prices) - Math.min(...prices);
  if (!delta) return 'The estimated totals are the same.';
  const title = (value: number): string => offers[prices.indexOf(value)]?.c.title ?? '';
  return (
    title(Math.min(...prices)) +
    ' costs an estimated ' +
    money(delta) +
    ' less than ' +
    title(Math.max(...prices)) +
    '.'
  );
}
