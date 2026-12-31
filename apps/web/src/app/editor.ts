import {
  ChangeDetectorRef,
  Component,
  inject,
  input,
  type OnDestroy,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  type EventDraft,
  eventDraft,
  filterableActivity,
  type Strength,
} from '@happykid/shared/criteria';
import { defined } from '@happykid/shared/defined';
import {
  type PlaceOption,
  type PlaceResolution,
  placeResolution,
} from '@happykid/shared/geography';

import { market } from './content';
import {
  type Badge,
  badges,
  cents,
  foods,
  type Group,
  interests,
  plans,
  strengths,
  titles,
} from './planner';
import { searchTimeoutMs } from './search-client';

/**
 * Pairs editable preferences with a readable area.
 */
export interface Selection {
  /** Editable event preferences. */
  draft: EventDraft;
  /** Resolved search area. */
  area: string;
}
/**
 * Edits a copy of the active preferences.
 *
 * @example
 * `<hk-editor [initial]="selection" [cache]="cache" />`
 */
@Component({ selector: 'hk-editor', imports: [FormsModule], templateUrl: './editor.html' })
export class Editor implements OnDestroy, OnInit {
  readonly market = market;
  initial = input.required<Selection>();
  start = input<Group>();
  canWiden = input(false);
  returnArea = input<string>();
  expand = output<void>();
  back = output<void>();
  private readonly changes = inject(ChangeDetectorRef);
  showOptional = false;
  toggleOptional(section: HTMLElement): void {
    this.showOptional = !this.showOptional;
    if (this.showOptional) {
      this.changes.detectChanges();
      section.scrollIntoView({ block: 'nearest' });
    }
  }
  sections = [
    { name: 'Required', tone: 'essential', keys: ['occasion', 'date', 'location'] },
    { name: 'Preferred', tone: 'wish', keys: [] },
    {
      name: 'Optional details',
      tone: 'optional',
      keys: ['birthdayChildAge', 'childCount', 'childAges', 'adultCount'],
    },
  ];
  section(b: Badge): string {
    if (b.strength === 'required') return 'essential';
    return this.sections.find((s): boolean => (s.keys as string[]).includes(b.key))?.tone ?? 'wish';
  }
  get extra(): Group[] {
    return this.groups.filter(
      (k): boolean => !['date', 'location', 'occasion', 'priorities'].includes(k),
    );
  }
  month = '2027-04'; // First visible month on the fixture clock, never a selected answer.
  get monthLabel(): string {
    return new Intl.DateTimeFormat('en-GB', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(this.month + '-01'));
  }
  get days(): string[] {
    const first = new Date(this.month + '-01');
    const end = new Date(first);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    const offset = (first.getUTCDay() + 6) % 7;
    return Array.from({ length: offset + end.getUTCDate() }, (_, i): string =>
      i < offset ? '' : this.month + '-' + String(i - offset + 1).padStart(2, '0'),
    );
  }
  move(delta: number): void {
    const date = new Date(this.month + '-01');
    date.setUTCMonth(date.getUTCMonth() + delta);
    if (date.getUTCFullYear() > 0 && date.getUTCFullYear() < 10000)
      this.month = date.toISOString().slice(0, 7);
  }
  private resolving = false;
  private submitOnResolve = false;
  accept(): void {
    if (this.group === 'location' && !this.d.location && this.resolving) {
      this.submitOnResolve = true;
      return;
    }
    this.commit();
  }
  removed = output<Badge>();
  get summary(): Badge[] {
    return badges(this.d, this.area);
  }
  saved = output<Selection>();
  cancelled = output<void>();
  cache = input.required<Map<string, { result: PlaceResolution; radius: number }>>();
  groups = Object.keys(titles) as Group[];
  titles = titles;
  readonly exclusionOptions = filterableActivity.options;
  excluded: Record<string, boolean> = {};
  interestOptions: string[] = [];
  newInterest = '';
  addInterest(): void {
    const value = this.newInterest.trim();
    if (!value) return;
    const existing = this.interestOptions.find(
      (v): boolean => v.toLowerCase() === value.toLowerCase(),
    );
    if (!existing) this.interestOptions.push(value);
    this.priority['interest:' + (existing ?? value)] ??= 'preferred';
    this.newInterest = '';
  }
  plans = plans;
  foods = foods;
  keys = Object.keys;
  levels = Object.keys(strengths) as Strength[];
  strengths = strengths;
  group?: Group;
  d!: EventDraft;
  area = '';
  error = '';
  ages = '';
  amount = '';
  basis = '';
  description = '';
  adult = '';
  from = '';
  until = '';
  min: number | null = null;
  max: number | null = null;
  priority: Record<string, Strength> = {};
  query = '';
  status = signal('');
  choices = signal<PlaceOption[]>([]);
  radius = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private controller?: AbortController;
  ngOnInit(): void {
    this.group = this.start();
    this.load(this.initial());
  }
  returnToList(value: Selection): void {
    this.cancelLookup();
    this.resolving = this.submitOnResolve = false;
    this.choices.set([]);
    this.status.set('');
    this.error = '';
    this.group = undefined;
    this.load(value);
  }
  private load({ draft, area }: Selection): void {
    this.priority = {};
    this.d = structuredClone(draft);
    this.excluded = Object.fromEntries(
      (draft.excludedInterests ?? []).map((key): [string, boolean] => [key, true]),
    );
    this.area = area;
    // Search scope belongs in the hint, only the place name or ZIP is editable.
    this.query = area.replace(/(?: and (?:surroundings|neighbourhoods)| · [\d.]+ km)$/, '');
    this.month = draft.date?.slice(0, 7) ?? '2027-04';
    const d = this.d,
      a = d.childAges;
    this.ages = !a ? '' : Array.isArray(a) ? a.join(', ') : a.min + '-' + a.max;
    this.newInterest = '';
    this.interestOptions = [...new Set([...d.interests.map((i): string => i.value), ...interests])];
    this.description = d.activityDescription?.value ?? '';
    this.adult = d.adultPlan?.value ?? '';
    this.basis = d.budget?.basis ?? '';
    this.amount =
      d.budget && d.budget.basis !== 'flexible' ? String(d.budget.amountMinor / 100) : '';
    this.from = d.preferredTime?.value.earliest ?? '';
    this.until = d.preferredTime?.value.latest ?? '';
    this.min = d.durationMinutes?.value.min ?? null;
    this.max = d.durationMinutes?.value.max ?? null;
    for (const b of badges(d, area)) if (b.strength) this.priority[b.key] = b.strength;
  }
  get wishes(): Badge[] {
    return badges(this.d, this.area).filter(
      (b): boolean | undefined => b.strength && b.key !== 'location',
    );
  }
  ngOnDestroy(): void {
    this.cancelLookup();
  }
  private cancelLookup(): void {
    clearTimeout(this.timer);
    this.controller?.abort();
  }
  choose(p: PlaceOption): void {
    if (p.kind === 'postalCode' && !(this.radius > 0)) {
      this.status.set('ZIP coverage unavailable. Try a city or district.');
      return;
    }
    this.query = p.label;
    this.d.location = { kind: p.kind, placeId: p.placeId };
    this.d.locationPreference = p.kind === 'city' ? null : 'preferred';
    this.area =
      p.kind === 'city'
        ? p.label + ' and surroundings'
        : p.kind === 'district'
          ? p.label + ' and neighbourhoods'
          : p.label + ' · ' + this.radius + ' km';
    this.choices.set([]);
    this.status.set('');
    this.error = '';
    if (this.submitOnResolve) this.commit();
  }
  lookup(): void {
    this.resolving = !!this.query.trim();
    this.submitOnResolve = false;
    this.error = '';
    this.cancelLookup();
    this.d.location = null;
    this.area = '';
    this.d.locationPreference = null;
    this.choices.set([]);
    const q = this.query.trim();
    this.status.set(q ? 'Looking up event location…' : '');
    if (!q) return;
    const controller = (this.controller = new AbortController());
    this.timer = setTimeout(async (): Promise<void> => {
      try {
        let entry = this.cache().get(q);
        if (!entry) {
          const res = await fetch('/api/places?q=' + encodeURIComponent(q), {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(searchTimeoutMs)]),
          });
          if (!res.ok) throw Error();
          entry = {
            result: placeResolution.parse(await res.json()),
            radius: Number(res.headers.get('X-Default-Postal-Radius-Km')),
          };
          if (controller.signal.aborted) return;
          this.cache().set(q, entry);
        }
        this.radius = entry.radius;
        const r = entry.result;
        if (r.status === 'resolved') this.choose(r.places[0]);
        else {
          this.submitOnResolve = false;
          this.choices.set(r.places);
          this.status.set(
            r.status === 'unknown'
              ? 'Outside demo coverage. Try ' + market.city + ' or a district.'
              : 'Select the event location',
          );
        }
      } catch {
        if (!controller.signal.aborted) this.status.set('Lookup unavailable. Try again.');
      } finally {
        if (!controller.signal.aborted) this.resolving = false;
      }
    }, 250);
  }
  toggle(k: string): void {
    if (this.priority[k]) delete this.priority[k];
    else {
      if (k === 'bringOwnFood') {
        delete this.priority['outsideMeals'];
        delete this.priority['outsideSnacks'];
      }
      if (['outsideMeals', 'outsideSnacks'].includes(k)) delete this.priority['bringOwnFood'];
      this.priority[k] = 'preferred';
    }
  }
  commit(): void {
    try {
      const d = structuredClone(this.d);
      if (this.group === 'date' && !d.date) throw Error('Choose a date.');
      if (this.group === 'location' && !d.location)
        throw Error('Please select the city, district or ZIP for event location.');
      if (this.group === 'children') {
        const a = this.ages.trim();
        if (a && !/^\d+(\s*[-–]\s*\d+|(?:\s*,\s*\d+)*)$/.test(a))
          throw Error('Enter ages like 7–10 or 7, 8, 10.');
        const nums = a.split(/[-–,]/).map(Number);
        d.childAges = !a
          ? null
          : /[-–]/.test(a) || nums.length === 1
            ? { min: defined(nums[0]), max: defined(nums.at(-1)) }
            : nums;
      }
      if (d.occasion !== 'birthday') d.birthdayChildAge = null;
      const level = (key: string): 'preferred' | 'required' | 'important' =>
        this.priority[key] ?? 'preferred';
      if (this.group === 'budget' || this.group === 'priorities') {
        if (!this.basis && this.amount) throw Error('Choose a budget basis.');
        d.budget = !this.basis
          ? null
          : this.basis === 'flexible'
            ? { basis: 'flexible' }
            : {
                basis: this.basis as 'total' | 'perChild' | 'perParticipant',
                amountMinor: cents(this.amount),
                strength: level('budget'),
              };
      }
      if (this.group === 'activities' || this.group === 'priorities') {
        d.activityDescription = this.description.trim()
          ? {
              value: this.description.trim(),
              strength: level('activityDescription') as 'preferred' | 'important',
            }
          : null;
        if (this.group === 'activities') {
          this.addInterest();
          const excluded = this.exclusionOptions.filter((key): boolean => !!this.excluded[key]);
          if (excluded.length || d.excludedInterests) d.excludedInterests = excluded;
        }
        d.interests = this.interestOptions
          .filter(
            (i): boolean =>
              !!this.priority['interest:' + i] &&
              !d.excludedInterests?.some(
                (x): boolean =>
                  x ===
                  (d.interests.find((old): boolean => old.value === i)?.key ?? i.toLowerCase()),
              ),
          )
          .map((value): EventDraft['interests'][number] => ({
            ...d.interests.find((old): boolean => old.value === value),
            value,
            strength: level('interest:' + value),
          }));
      }
      if (this.group === 'adults' || this.group === 'priorities')
        d.adultPlan = this.adult
          ? { value: this.adult as keyof typeof plans, strength: level('adultPlan') }
          : null;
      if (this.group === 'food' || this.group === 'priorities') {
        const terms = Object.entries(this.priority).filter(([k]): boolean => k in foods);
        d.food = terms.length ? Object.fromEntries(terms) : null;
      }
      if (this.group === 'time' || this.group === 'priorities') {
        d.preferredTime =
          this.from || this.until
            ? {
                value: { earliest: this.from || undefined, latest: this.until || undefined },
                strength: level('preferredTime'),
              }
            : null;
        d.durationMinutes =
          this.min != null || this.max != null
            ? {
                value: { min: this.min ?? undefined, max: this.max ?? undefined },
                strength: level('durationMinutes'),
              }
            : null;
      }
      const parsed = eventDraft.safeParse(d);
      if (!parsed.success)
        throw Error(
          'Check ' +
            parsed.error.issues[0]?.path.join(' ') +
            '. ' +
            parsed.error.issues[0]?.message,
        );
      this.saved.emit({ draft: parsed.data, area: this.area });
    } catch (e) {
      this.error = (e as Error).message;
    }
  }
}
