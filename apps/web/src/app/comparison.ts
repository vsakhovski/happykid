import {
  ChangeDetectorRef,
  Component,
  type ElementRef,
  inject,
  output,
  ViewChild,
} from '@angular/core';
import type { PlanResponse } from '@happykid/shared/planning';
import type { SearchCard } from '@happykid/shared/search';

import { labels, OfferView, priceText, resolveCard, savings } from './offer-presentation';
import { day, foods, range } from './planner';
type Intent = NonNullable<PlanResponse['comparison']>;
type Row = { key: string; label: string; values: string[] };
/** A local comparison of loaded activities.
 * @example <hk-comparison />
 */
@Component({ selector: 'hk-comparison', templateUrl: './comparison.html' })
export class Comparison {
  private readonly changes = inject(ChangeDetectorRef);
  @ViewChild('sheet') sheet?: ElementRef<HTMLDialogElement>;
  readonly enquire = output<SearchCard>();
  day = day;
  price = priceText;
  date = '';
  cards: SearchCard[] = [];
  ids: string[] = [];
  offers: OfferView[] = [];
  differences: Row[] = [];
  common: Row[] = [];
  selecting = false;
  hint = '';
  summary = '';
  lead = '';
  focus: Intent['focus'] = 'overall';
  clear(): void {
    this.ids = [];
    this.cards = [];
    this.offers = [];
    this.common = [];
    this.differences = [];
    this.summary = '';
    this.lead = '';
    this.date = '';
    this.sheet?.nativeElement.close();
  }
  open(cards: SearchCard[], date: string, chosen?: SearchCard, intent?: Intent): void {
    this.cards = cards;
    this.date = date;
    this.focus = intent?.focus ?? 'overall';
    this.hint = '';
    this.ids = this.ids.filter((id): boolean => cards.some((c): boolean => c.offeringId === id));
    if (chosen) {
      if (!this.ids.includes(chosen.offeringId))
        this.ids = this.ids.length < 3 ? [...this.ids, chosen.offeringId] : [chosen.offeringId];
    } else if (intent?.references.length) {
      const refs = intent.references;
      const first =
        refs.length === 1 ? refs[0]?.toLowerCase().match(/^first (two|three|2|3)$/) : null;
      const count = first ? (['two', '2'].includes(first[1] ?? '') ? 2 : 3) : refs.length;
      const selected = first
        ? cards.slice(0, count)
        : refs.map((ref): SearchCard | undefined => resolveCard(cards, ref));
      this.ids = [...new Set(selected.flatMap((c): string[] => (c ? [c.offeringId] : [])))];
      if (this.ids.length !== count)
        this.hint = 'Which activities do you mean? Choose two or three.';
    } else if (!intent && !this.ids.length)
      this.ids = cards
        .filter((c): boolean => c.featured && c.eligibility === 'eligible')
        .slice(0, 3)
        .map((c): string => c.offeringId);
    this.selecting = !!chosen || this.ids.length < 2 || !!this.hint;
    if (!this.selecting) this.show();
    this.changes.detectChanges();
    this.sheet?.nativeElement.showModal();
    this.sheet?.nativeElement.scrollTo(0, 0);
  }
  toggle(id: string): void {
    if (this.ids.includes(id)) this.ids = this.ids.filter((x): boolean => x !== id);
    else if (this.ids.length < 3) this.ids.push(id);
    else this.hint = 'Remove one activity to choose another.';
  }
  show(): void {
    this.selecting = false;
    const views = (this.offers = this.ids.flatMap((id): OfferView[] =>
      this.cards
        .filter((c): boolean => c.offeringId === id)
        .map((c): OfferView => new OfferView(c, this.date)),
    ));
    this.summary = savings(views);
    const requested = views[0]?.policies.find(
      (policy): boolean =>
        policy.show &&
        views.some((v): boolean => v.c.food?.[policy.key] === true) &&
        views.some((v): boolean => v.c.food?.[policy.key] === false),
    );
    this.lead = requested
      ? foods[requested.key] +
        ' · ' +
        views
          .map(
            (v): string =>
              v.c.title +
              (v.c.food?.[requested.key] === true
                ? ' allows it'
                : v.c.food?.[requested.key] === false
                  ? ' does not allow it'
                  : ' needs confirmation'),
          )
          .join(', ') +
        '.'
      : '';

    const rows: Row[] = [];
    function add(key: string, label: string, get: (v: OfferView) => string): void {
      const values = views.map(get);
      if (values.some(Boolean)) rows.push({ key, label, values });
    }
    add('conditions', 'Things to consider', (v): string =>
      [
        v.c.eligibility === 'alternative'
          ? 'Other option'
          : v.c.eligibility === 'needsConfirmation'
            ? 'Worth checking'
            : '',

        ...v.c.matches
          .filter(
            (m): boolean =>
              m.reasonCode !== 'food_policy' && (m.match === 'partial' || m.match === 'mismatch'),
          )
          .map(
            (m): string =>
              (labels[m.criterion] ?? m.value ?? m.criterion) +
              (m.excessMinor
                ? ' · ' + v.excess(m.excessMinor, m.strength === 'required')
                : m.match === 'partial'
                  ? ' · Partial fit'
                  : ' · Different from your wish'),
          ),
      ]
        .filter(Boolean)
        .join(' · '),
    );
    add('experience', 'What children do', (v): string => v.teaser);
    add('price', 'Estimated cost', (v): string => priceText(v.c.price));
    add('supervision', 'Adults', (v): string =>
      [v.supervision, v.adultRules, v.amenities].filter(Boolean).join(' · '),
    );
    add(
      'ages',
      'Ages and group size',
      (v): string =>
        [
          ...v.rules.map((r): string => labels[r.reasonCode] + ' ' + range(r.min, r.max)),
          v.c.guidance ? 'Recommended ages ' + range(v.c.guidance.min, v.c.guidance.max) : '',
        ]
          .filter(Boolean)
          .join(' · ') || 'Ask venue',
    );
    add('time', 'Time · confirm availability', (v): string => v.slot);
    for (const p of views[0]?.policies ?? [])
      add('food', foods[p.key], (v): string =>
        v.c.food?.[p.key] === undefined ? 'Ask venue' : v.c.food[p.key] ? 'Yes' : 'No',
      );
    add('food', 'Venue provides', (v): string => v.provided || 'Ask venue');
    add('checks', 'Open questions', (v): string =>
      v.c.uncertainties
        .map(
          (u): string =>
            (u.ask === 'parent' ? 'Specify ' : 'Ask venue about ') +
            (labels[
              ['child_count', 'adult_count', 'price'].includes(u.reasonCode)
                ? u.reasonCode
                : (u.criterion ?? u.reasonCode)
            ] ?? u.reasonCode),
        )
        .join(' · '),
    );
    const priority = (r: Row): number =>
      r.key === 'conditions'
        ? 0
        : r.key === this.focus
          ? 1
          : views.some(({ c }): boolean =>
                c.matches.some(
                  (m): boolean =>
                    m.strength === 'important' &&
                    ((m.reasonCode === 'food_policy' &&
                      r.key === 'food' &&
                      (labels[m.criterion] === r.label ||
                        (m.criterion === 'bringOwnFood' && r.label === foods.outsideMeals))) ||
                      (
                        {
                          budget: 'price',
                          ageGuidance: 'ages',
                          startTime: 'time',
                          duration: 'time',
                          adultPlan: 'supervision',
                          interest: 'experience',
                        } as Record<string, string>
                      )[m.criterion] === r.key),
                ),
              )
            ? 2
            : 3;
    this.common = [];
    this.differences = [];
    for (const row of rows.sort((a, b): number => priority(a) - priority(b))) {
      if (
        new Set(row.values).size === 1 &&
        !['price', 'experience', 'conditions', 'checks', this.focus].includes(row.key)
      )
        this.common.push(row);
      else this.differences.push(row);
    }
    this.sheet?.nativeElement.scrollTo(0, 0);
  }
}
