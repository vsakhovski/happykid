import { NgTemplateOutlet } from '@angular/common';
import { Component, input } from '@angular/core';
import type { VenueRequirement } from '@happykid/shared/eligibility';
import { calendarDay } from '@happykid/shared/schedule';
import type { SearchCard } from '@happykid/shared/search';

import { day, foods, money, range } from './planner';

const translations: Record<string, string> = {
  'In einer ruhigen Werkstatt bemalen Kinder Keramik und nehmen ein eigenes Erinnerungsstück mit nach Hause.':
    'In a quiet studio, each child paints a ceramic piece to take home.',
  'Unter einer Sternenkuppel erkunden Kinder die Planeten und beobachten den Nachthimmel.':
    'Explore the planets and watch the night sky under a starry dome.',
  'In der Backstube kneten und formen Kinder kleine Brote und lernen verschiedene Körner kennen.':
    'Knead and shape little loaves while discovering different grains.',
  'Mit Farben gestalten Kinder persönliche Stoffbeutel für zu Hause.':
    'Paint a personal tote bag to take home.',
  'Auf einem Waldpfad suchen Kinder Tierspuren und entdecken besondere Baumarten.':
    'Look for animal tracks and discover unusual trees along a woodland trail.',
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
};
const shapes: Record<string, string> = {
  tote: 'M130 32H192L187 80H135Z M149 32C146 3 174 3 172 32',
  creative:
    'M122 38Q110 46 123 67Q127 78 145 77H171Q194 74 190 44Q189 37 181 38Z M189 43Q217 34 202 57Q198 63 188 63 M164 37L183 7L192 10L177 38',
  science:
    'M132 45a27 27 0 1 0 54 0a27 27 0 1 0 -54 0 M132 46Q84 82 164 56T186 35 M197 11l4 9 10 3-10 4-4 9-4-9-9-4 9-3Z',
  outdoors: 'M142 80V47M115 57L142 9L170 57Z M182 81V59M163 62L182 24L204 62Z',
  music: 'M142 63a13 10 0 1 1-1-5V25L190 12V56a13 10 0 1 1-1-5V24L142 36Z',
  sports:
    'M128 46a32 32 0 1 0 64 0a32 32 0 1 0-64 0 M145 42L159 32L174 43L169 59H151Z M159 32V15M174 43L191 36M145 42L129 36M151 59L140 70M169 59L180 70',
  cooking:
    'M129 47Q111 42 122 30Q119 20 141 21Q160 0 177 21Q199 19 196 39L189 47Z M130 48H190L181 77H139Z M146 52L150 70M162 52V70M176 52L172 70',
  'indoor-play':
    'M118 77V39H159V77Z M159 77V39H199V77Z M137 39L158 7L180 39Z M128 59a10 10 0 1 0 20 0a10 10 0 1 0-20 0',
};
type Policy = { key: keyof typeof foods; value: boolean | undefined; text: string; show: boolean };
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
 *
 * @param card - Displayed offer.
 * @param date - Local calendar date.
 * @returns Schedule summary.
 */
export function slotText(card: SearchCard, date: string): string {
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
  return [times || 'Confirm start', length && (length % 60 ? length + ' min' : length / 60 + ' h')]
    .filter(Boolean)
    .join(' · ');
}
/**
 * Presents an offer and its supporting facts.
 *
 * @example
 * `<hk-card [card]="offer" [date]="date" />`
 */
@Component({ selector: 'hk-card', imports: [NgTemplateOutlet], templateUrl: './cards.html' })
export class Card {
  card = input.required<SearchCard>();
  date = input.required<string>();
  labels = labels;
  money = money;
  price = priceText;
  day = day;
  range = range;
  get c(): SearchCard {
    return this.card();
  }
  get art(): string {
    return this.c.title === 'Paint a tote bag' ? 'tote' : this.c.format;
  }
  get shape(): string | undefined {
    return shapes[this.art] ?? shapes['science'];
  }
  get description(): string | undefined {
    if (this.c.offeringId.endsWith(':visit')) return;
    const s = this.c.description;
    return s && this.c.evidence.some((e): boolean => e.excerpt === s)
      ? (translations[s] ?? s)
      : undefined;
  }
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
  get teaser(): string {
    if (this.c.offeringId.endsWith(':visit'))
      return this.allowed || 'Enjoy a smaller session in ' + this.c.district + '.';
    if (this.c.title === 'Paint a pottery keepsake')
      return 'Paint a ceramic keepsake to take home.';
    if (this.art === 'tote') return 'Design a tote bag to take home.';
    if (this.c.title === 'Little concert') return 'Try instruments and play a concert together.';
    if (this.description) return this.description;
    const interest = this.c.matches.find(
      (m): boolean => m.criterion === 'interest' && m.match === 'strong',
    );
    return interest
      ? 'A chance to explore ' + interest.value + ' together.'
      : 'A group activity in ' + this.c.district + '.';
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
  get slot(): string {
    return slotText(this.c, this.date());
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
