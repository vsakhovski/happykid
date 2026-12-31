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

import { ActivityArt } from './activity-art';
import { labels, OfferView, priceText, savings } from './offer-presentation';
import { day, foods, range } from './planner';
type Intent = NonNullable<PlanResponse['comparison']>;
type Row = { key: string; label: string; values: string[] };
/** A local comparison of loaded activities.
 * @example <hk-comparison />
 */
@Component({ selector: 'hk-comparison', imports: [ActivityArt], templateUrl: './comparison.html' })
export class Comparison {
  private readonly changes = inject(ChangeDetectorRef);
  @ViewChild('sheet') sheet?: ElementRef<HTMLDialogElement>;
  readonly enquire = output<SearchCard>();
  private readonly checkedFormat = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  day = day;
  date = '';
  offers: OfferView[] = [];
  rows: Row[] = [];
  summary = '';
  focus: Intent['focus'] = 'overall';
  clear(): void {
    this.offers = [];
    this.rows = [];
    this.sheet?.nativeElement.close();
  }
  open(cards: SearchCard[], date: string, intent?: Intent): void {
    if (cards.length < 2 || cards.length > 3) return;
    this.date = date;
    this.focus = intent?.focus ?? 'overall';
    const views = (this.offers = cards.map((c): OfferView => new OfferView(c, date)));
    this.summary = savings(views);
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
    add('strengths', 'Matches your wishes', (v): string =>
      v.advantages.map((a): string => a.text).join(' · '),
    );
    add('experience', 'What children do', (v): string => v.teaser);
    add(
      'description',
      'About the venue',
      (v): string => v.c.description ?? 'Venue description unavailable',
    );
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
          .join(' · ') || 'Ask about ages and group size',
    );
    add('time', 'Time · confirm availability', (v): string => v.slot);
    for (const p of views[0]?.policies ?? [])
      add(
        'food',
        foods[p.key],
        (v): string =>
          foods[p.key] +
          ' · ' +
          (v.c.food?.[p.key] === undefined ? 'Ask venue' : v.c.food[p.key] ? 'Yes' : 'No'),
      );
    add('food', 'Venue provides', (v): string =>
      v.provided ? 'Venue provides ' + v.provided : '',
    );
    add('checks', 'Open questions', (v): string =>
      v.c.uncertainties
        .filter((u): boolean => u.reasonCode !== 'food_policy')
        .map((u): string =>
          u.reasonCode === 'excluded_activity'
            ? 'Check that the activity does not include ' + u.value
            : u.criterion === 'interest'
              ? 'Ask whether the children can try ' + (u.value ?? 'the requested activity')
              : (u.ask === 'parent' ? 'Specify ' : 'Ask venue about ') +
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
    add('checked', 'Latest recorded evidence', (v): string => {
      const last = v.c.evidence.reduce(
        (latest, e): number => Math.max(latest, Date.parse(e.observed_at)),
        -Infinity,
      );
      return Number.isFinite(last)
        ? 'Last checked ' + this.checkedFormat.format(last) + ' (Bonn time)'
        : 'Last checked · Unknown';
    });
    this.rows = rows.sort((a, b): number => priority(a) - priority(b));
    this.changes.detectChanges();
    this.sheet?.nativeElement.showModal();
    this.sheet?.nativeElement.querySelector('.table-scroll')?.scrollTo(0, 0);
  }
  uncertain(key: string, value: string): boolean {
    return (
      !!value &&
      (['conditions', 'checks'].includes(key) ||
        /ask |confirm|unknown|subtotal|^from /i.test(value))
    );
  }
}
