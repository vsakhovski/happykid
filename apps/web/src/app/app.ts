import { Component, type ElementRef, type OnInit, signal, ViewChild } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { type Readiness, readiness } from '@happykid/shared';
import { eventDraft, explorationCriteria } from '@happykid/shared/criteria';
import { defined } from '@happykid/shared/defined';
import {
  type PlanningIssue,
  type PlanRequest,
  planResponse,
  sample,
} from '@happykid/shared/planning';
import type { SearchRequest, SearchResult } from '@happykid/shared/search';

import { Card, labels, priceText, slotText } from './cards';
import { messages } from './content';
import { Editor, type Selection } from './editor';
import { type Badge, badges, clearBadge, day, type Group, strengths } from './planner';
import { post, search } from './search-client';

interface Turn {
  /** Text displayed in the conversation. */
  message: string;
  /** Whether the parent wrote this turn. */
  user?: boolean;
  /** Snapshot of applied preferences. */
  summary?: string;
  /** Whether this turn hosts the active results. */
  current?: boolean;
}
/**
 * Coordinates conversation, preferences and current results.
 *
 * @example
 * `<hk-root />`
 */
@Component({
  host: { '(window:resize)': 'resize()' },
  selector: 'hk-root',
  imports: [ReactiveFormsModule, Editor, Card],
  templateUrl: './app.html',
})
export class App implements OnInit {
  @ViewChild(Editor) editor?: Editor;
  editorKey(e: KeyboardEvent): void {
    if (e.key === 'Enter' && !e.isComposing && e.target instanceof HTMLInputElement) {
      e.preventDefault();
      this.editor?.accept();
    }
  }
  @ViewChild('sheet') sheet!: ElementRef<HTMLDialogElement>;
  @ViewChild('feed') feed!: ElementRef<HTMLElement>;
  mode = 'fixture';
  private providerTimeoutMs?: number;
  composition?: PlanRequest['groupComposition'];
  showOther = false;
  get paused(): boolean {
    return this.pending?.kind === 'resolve' && this.pending.missing.length > 0;
  }
  get problems(): PlanningIssue[] {
    return this.pending?.kind === 'resolve' ? this.pending.missing : [];
  }
  answerBasis(unit: string): void {
    const p = this.pending;
    if (p?.kind !== 'resolve' || p.amount == null) return;
    const amountMinor = p.amount;
    delete p.amount;
    p.missing = p.missing.filter((k): boolean => k !== 'budget');
    if (!p.missing.length) this.pending = undefined;
    this.change({
      area: this.area,
      draft: {
        ...this.d,
        budget: {
          amountMinor,
          basis:
            unit === 'Per child' ? 'perChild' : unit === 'Per person' ? 'perParticipant' : 'total',
          strength: p.cap ? 'required' : 'preferred',
        },
      },
    });
  }
  cancelChange(): void {
    this.stop();
    this.pending = undefined;
    if (this.ready && (this.stale || !this.result())) void this.find();
  }
  readonly text = messages;
  readonly sample = sample;
  state = signal<Readiness['status'] | 'loading'>('loading');
  draft = new FormControl(eventDraft.parse({}), { nonNullable: true });
  message = new FormControl('', { nonNullable: true });
  area = '';
  revision = 0;
  cache = new Map();
  turns = signal<Turn[]>([]);
  result = signal<SearchResult | null>(null);
  applied?: SearchRequest;
  previous?: Selection;
  undo?: Selection;
  origin?: Selection;
  pending?: PlanRequest['pendingQuestion'];
  group?: Group;
  editing = false;
  job?: AbortController;
  busy = signal('');
  error = signal('');
  dismissed = false;
  recent = '';
  away = false;
  retryPage = false;
  retryMessage = '';
  ifEnter(e: KeyboardEvent): void {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void this.send();
    }
  }
  ngOnInit(): void {
    void this.check();
  }
  async check(): Promise<void> {
    this.state.set('loading');
    try {
      const res = await fetch('/health/ready', {
        signal: AbortSignal.timeout(5000),
        cache: 'no-store',
      });
      const value = readiness.parse(await res.json());
      this.mode = value.planningMode ?? 'fixture';
      this.providerTimeoutMs = value.planningTimeoutMs;
      this.state.set(res.ok ? value.status : 'unavailable');
    } catch {
      this.state.set('unavailable');
    }
  }
  get d(): import('@happykid/shared/criteria').EventDraft {
    return this.draft.value;
  }
  get selection(): Selection {
    return { draft: this.d, area: this.area };
  }
  get ready(): boolean {
    return !!(this.d.occasion && this.d.location && this.d.date);
  }
  get stale(): boolean {
    return this.paused || (!!this.applied && this.revision !== this.applied.revision);
  }
  get chips(): Badge[] {
    return badges(this.d, this.area).sort(
      (a, b): number =>
        Number(b.key === this.recent) - Number(a.key === this.recent) ||
        Number(a.key === 'occasion') - Number(b.key === 'occasion'),
    );
  }
  short(b: Badge): string | undefined {
    if (b.key === 'childCount') return b.label.replace('children', 'kids');
    if (b.key === 'bringOwnFood') return 'Bring food';
    if (b.key === 'location') return b.label.split(' and ')[0];
    if (b.key === 'date') return b.label.slice(0, -5);
    return b.label;
  }
  viewport = signal([innerWidth, innerHeight]);
  resize(): void {
    this.viewport.set([innerWidth, innerHeight]);
  }
  get visible(): Badge[] {
    this.viewport();
    return this.chips.slice(
      0,
      innerHeight <= 680 ? 2 : innerWidth < 370 ? 3 : innerWidth < 700 ? 5 : 8,
    );
  }
  open(group?: Group): void {
    this.group = group;
    this.editing = true;
    this.sheet.nativeElement.showModal();
  }
  outside(e: MouseEvent): void {
    const el = this.sheet.nativeElement;
    if (e.target !== el) return;
    const box = el.getBoundingClientRect();
    if (
      e.clientX < box.left ||
      e.clientX >= box.right ||
      e.clientY < box.top ||
      e.clientY >= box.bottom
    )
      this.close();
  }
  close(): void {
    this.sheet.nativeElement.close();
    this.editing = false;
  }
  save(value: Selection): void {
    this.close();
    if (this.pending?.kind === 'resolve') {
      const p = this.pending;
      const answered = (k: (typeof p.missing)[number]): boolean => {
        const field =
          k === 'time'
            ? 'preferredTime'
            : k === 'duration'
              ? 'durationMinutes'
              : k === 'adults'
                ? 'adultPlan'
                : k === 'activities'
                  ? 'interests'
                  : k;
        if (k === 'activities')
          return (
            (value.draft.interests.length > 0 || !!value.draft.activityDescription) &&
            (this.group === 'activities' ||
              JSON.stringify(this.d.interests) !== JSON.stringify(value.draft.interests) ||
              this.d.activityDescription?.value !== value.draft.activityDescription?.value)
          );
        return (
          !!value.draft[field] &&
          (this.group === (k === 'duration' ? 'time' : k) ||
            JSON.stringify(this.d[field]) !== JSON.stringify(value.draft[field]))
        );
      };
      if (answered('budget')) delete p.amount;
      p.missing = p.missing.filter((k): boolean => !answered(k));
      if (!p.missing.length && p.amount == null) this.pending = undefined;
    }
    if (JSON.stringify(this.d) !== JSON.stringify(value.draft)) this.change(value);
    else if (!this.paused && this.ready && (this.stale || !this.result())) void this.find();
  }
  remove(b: Badge): void {
    const before = this.selection;
    this.previous = this.origin;
    this.change({ draft: clearBadge(this.d, b), area: b.key === 'location' ? '' : this.area });
    this.undo = before;
  }
  restore(): void {
    if (this.undo) {
      this.change(this.undo);
      this.origin = this.previous;
    }
  }
  stop(): void {
    this.job?.abort();
    this.busy.set('');
    this.error.set('');
    this.retryMessage = '';
  }
  change(value: Selection, auto = true): void {
    this.stop();
    this.undo = undefined;
    if (this.pending?.kind === 'essentials') this.pending = undefined;
    if (value.area !== this.area) this.origin = undefined;
    const before = this.chips;
    this.draft.setValue(value.draft);
    this.area = value.area;
    this.revision++;
    this.recent =
      this.chips.find(
        (b): boolean =>
          !before.some(
            (a): boolean => a.key === b.key && a.label === b.label && a.strength === b.strength,
          ),
      )?.key ?? '';
    if (auto && this.ready && !this.paused) void this.find();
  }
  reset(): void {
    this.pending = undefined;
    this.composition = undefined;
    this.showOther = false;
    clearTimeout(this.scrollTask);
    this.change({ draft: eventDraft.parse({}), area: '' });
    this.cache.clear();
    this.message.reset();
    this.previous = this.origin = this.applied = undefined;
    this.result.set(null);
    this.turns.set([]);
    this.away = false;
  }
  private scrollTask?: ReturnType<typeof setTimeout>;
  reading = 0;
  scroll(selector: string): void {
    const el = this.feed.nativeElement;
    clearTimeout(this.scrollTask);
    const reading = this.reading;
    this.scrollTask = setTimeout((): void => {
      if (reading === this.reading) el.querySelector(selector)?.scrollIntoView({ block: 'start' });
    }, 40);
  }
  say(message: string, user = false): void {
    if (message) this.turns.update((t): Turn[] => [...t, { message, user }]);
    this.scroll('.turn:last-child');
  }
  budget(): void {
    this.pending = { kind: 'groupBudget' };
    this.say('What is your budget for everyone? Try “Around €250” or “Maximum €250”.');
  }
  async send(retry = ''): Promise<void> {
    const message = retry || this.message.value.trim();
    if (!message || this.busy()) return;
    if (!retry) {
      this.say(message, true);
      this.message.reset();
    }
    this.stop();
    this.undo = undefined;
    const job = (this.job = new AbortController());
    this.busy.set('Reading your plans…');

    const actions: NonNullable<PlanRequest['actions']> = [];
    if (!this.stale && this.result()?.wideningTarget) {
      actions.push('widen');
      if (!this.dismissed) actions.push('decline');
    }
    if (this.origin && !this.stale) actions.push('back');
    const q: PlanRequest = {
      message,
      actions,
      groupComposition: this.composition,
      conversationVersion: 2,
      criteria: this.d,
      revision: this.revision,
      pendingQuestion: this.pending,
      hasCurrentResults: !!this.result() && !this.stale,
    };
    try {
      let radius = 0;
      const r = planResponse.parse(
        JSON.parse(
          await post(
            'plan',
            q,
            job.signal,
            (h): number => (radius = Number(h.get('X-Default-Postal-Radius-Km'))),
            this.providerTimeoutMs,
          ),
        ),
      );
      if (job.signal.aborted || q.revision !== this.revision) return;
      if (r.revision !== q.revision) throw Error();
      const draft = eventDraft.parse({ ...this.d, ...r.patch });
      const changed = JSON.stringify(draft) !== JSON.stringify(this.d);
      const before = this.selection;
      const place = r.place;
      if (place?.kind === 'postalCode' && !(radius > 0)) throw Error();
      if (changed) {
        this.previous = this.origin;
        this.change(
          {
            draft,
            area: place
              ? place.label +
                (place.kind === 'postalCode'
                  ? ' · ' + radius + ' km'
                  : place.kind === 'district'
                    ? ' and neighbourhoods'
                    : ' and surroundings')
              : this.area,
          },
          false,
        );
        this.undo = before;
      }
      this.busy.set('');
      this.pending = r.pendingQuestion;
      if (r.groupComposition !== undefined) this.composition = r.groupComposition;
      this.say(r.reply);
      if (r.question) {
        const result = this.result(),
          ref = r.question.reference.toLowerCase();
        const cards =
          result && !this.stale
            ? [
                ...result.recommendations,
                ...result.needsConfirmation,
                ...(this.showOther ? (result.alternatives ?? []) : []),
              ]
            : [];
        const found = /^\d+$/.test(ref)
          ? cards.slice(Number(ref) - 1, Number(ref))
          : cards.filter((c): boolean => (c.name + ' ' + c.title).toLowerCase().includes(ref));
        const card = found.length === 1 ? found[0] : undefined;
        if (!card) this.say('Which activity do you mean? Please use its title.');
        else {
          const answer =
            r.question.field === 'price'
              ? priceText(card.price)
              : r.question.field === 'cake'
                ? card.food?.outsideCake === undefined
                  ? 'Ask the venue about cake.'
                  : card.food.outsideCake
                    ? 'Outside cake is welcome.'
                    : 'Outside cake is prohibited.'
                : r.question.field === 'supervision'
                  ? card.requiredAdults == null
                    ? 'Confirm supervision with the venue.'
                    : card.requiredAdults + ' supervising adults required.'
                  : r.question.field === 'food'
                    ? ['outsideMeals', 'outsideSnacks', 'outsideCake', 'outsideDrinks']
                        .map(
                          (k): string =>
                            labels[k] +
                            ' · ' +
                            (card.food?.[k as 'outsideMeals'] == null
                              ? 'Ask venue'
                              : card.food[k as 'outsideMeals']
                                ? 'Yes'
                                : 'No'),
                        )
                        .join(', ')
                    : slotText(card, defined(this.applied).criteria.date);
          this.say(card.title + ' · ' + answer);
        }
      }
      if (r.action === 'widen') return this.widen();
      if (r.action === 'back') return this.back();
      if (r.action === 'decline') this.dismissed = true;
      if (
        !this.paused &&
        this.ready &&
        (changed || r.searchRequested || (this.stale && r.outcome === 'updated'))
      )
        void this.find();
    } catch {
      if (!job.signal.aborted) {
        this.busy.set('');
        this.retryMessage = message;
        this.error.set('Chat unavailable. Edit preferences or retry.');
      }
    }
  }
  widen(): void {
    const target = this.result()?.wideningTarget;
    if (!target || this.stale || this.busy()) return;
    const old = this.selection;
    this.change({
      draft: { ...this.d, location: target, locationPreference: null },
      area: 'Bonn and surroundings',
    });
    this.origin = old;
  }
  back(): void {
    const old = this.origin;
    if (!old || this.busy() || this.paused) return;
    this.change({
      area: old.area,
      draft: {
        ...this.d,
        location: old.draft.location,
        locationPreference: old.draft.locationPreference,
      },
    });
    this.origin = undefined;
  }
  async find(page = false): Promise<void> {
    if (this.paused || !this.ready || this.busy() || (page && this.stale)) return;
    const old = this.result();
    const position = this.reading;
    const req: SearchRequest = page
      ? { ...defined(this.applied), cursor: old?.nextCursor }
      : { criteria: explorationCriteria.parse(this.d), revision: this.revision };
    clearTimeout(this.scrollTask);
    this.stop();
    this.retryPage = page;
    const job = (this.job = new AbortController());
    this.busy.set('Finding activities…');
    try {
      const r = await search(req, job.signal);
      if (job.signal.aborted || this.revision !== req.revision) return;
      if (page && old) {
        // Preserve the reader's viewport across DOM growth and footer changes.
        const feed = this.feed.nativeElement;
        const top = feed.scrollTop;
        const reading = this.reading;
        requestAnimationFrame((): void => {
          if (!job.signal.aborted && this.reading === reading) feed.scrollTop = top;
        });
        for (const key of ['recommendations', 'needsConfirmation', 'alternatives'] as const) {
          const seen = new Set((old[key] ?? []).map((c): string => c.offeringId));
          r[key] = [
            ...(old[key] ?? []),
            ...(r[key] ?? []).filter((c): boolean => !seen.has(c.offeringId)),
          ];
        }
      } else {
        this.showOther = r.eligibleVenueCount < 3;
        this.applied = req;
        this.dismissed = false;
        const summary = this.chips
          .map(
            (b): string =>
              b.label +
              (b.strength
                ? ' (' + (b.key === 'location' ? b.strength : strengths[b.strength]) + ')'
                : ''),
          )
          .join(' · ');
        const scope = r.area.mode === 'metroWide' ? 'the Bonn area' : this.area.split(' and ')[0];
        const message = r.emptySearch
          ? 'No matching activities in ' + scope
          : !r.eligibleVenueCount && r.needsConfirmation.length
            ? r.needsConfirmationOfferingCount + ' activities worth checking'
            : !r.eligibleVenueCount && r.alternatives?.length
              ? 'Other options in ' + scope
              : r.eligibleVenueCount +
                ' ' +
                (r.eligibleVenueCount === 1 ? 'venue' : 'venues') +
                ' in ' +
                scope;
        this.turns.update((list): Turn[] => [
          ...list.map((t): Turn => (t.current ? { ...t, current: false } : t)),
          {
            current: true,
            message,
            summary:
              summary +
              ' · ' +
              r.eligibleOfferingCount +
              ' activities · ' +
              (r.needsConfirmationOfferingCount ?? 'Unknown') +
              ' needing confirmation',
          },
        ]);
        if (this.reading === position) this.scroll('#current');
      }
      this.result.set(r);
      this.busy.set('');
    } catch (e) {
      if (job.signal.aborted) return;
      const status = (e as Error).message;
      if (status === '409') this.retryPage = false;
      this.busy.set('');
      this.error.set(
        status === '409'
          ? 'Results changed. Restart from page one.'
          : status === '422'
            ? 'Review your area and preferences.'
            : 'Search unavailable. Try again.',
      );
    }
  }
  retry(): void {
    if (this.retryMessage) void this.send(this.retryMessage);
    else void this.find(this.retryPage);
  }
  get emptyExplanation(): string[] {
    const info = this.result()?.emptySearch;
    const c = this.applied?.criteria;
    if (!info || !c) return [];
    const group: string[] = [];
    if (c.childCount !== null)
      group.push(c.childCount + ' ' + (c.childCount === 1 ? 'child' : 'children'));
    if (c.adultCount !== null)
      group.push(c.adultCount + ' ' + (c.adultCount === 1 ? 'adult' : 'adults'));
    const occasion = c.occasion === 'birthday' ? 'a birthday' : 'a group activity';
    const lines = [
      'I searched for ' +
        occasion +
        ' on ' +
        day(c.date) +
        (group.length ? ' for ' + group.join(' and ') : '') +
        '.',
    ];
    if (!info.occasionOffers)
      return [...lines, 'The catalog has no activities for this occasion in the selected area.'];
    if (info.dateConflicts === info.occasionOffers)
      return [
        ...lines,
        'None of the local offers for this occasion cover that date or have a suitable opening window.',
      ];
    if (info.dateConflicts)
      lines.push(
        info.dateConflicts +
          (info.dateConflicts === 1 ? ' offer falls' : ' offers fall') +
          ' outside the date or opening hours.',
      );
    const limits: string[] = [];
    if (info.minimumChildren != null)
      limits.push(
        'a minimum of ' +
          info.minimumChildren +
          (info.minimumChildren === 1 ? ' child' : ' children'),
      );
    if (info.maximumChildren != null)
      limits.push(
        'a maximum of ' +
          info.maximumChildren +
          (info.maximumChildren === 1 ? ' child' : ' children'),
      );
    if (info.minimumParticipants != null)
      limits.push('a minimum of ' + info.minimumParticipants + ' people including adults');
    if (info.maximumParticipants != null)
      limits.push('a maximum of ' + info.maximumParticipants + ' people including adults');
    if (info.minimumAdults != null)
      limits.push(
        'at least ' +
          info.minimumAdults +
          ' supervising ' +
          (info.minimumAdults === 1 ? 'adult' : 'adults'),
      );
    if (info.ageConflicts) limits.push('admission ages that exclude at least one child');
    if (limits.length)
      lines.push(
        'No local package fits your group on that date. Venue limits include ' +
          limits.join(' or ') +
          '.',
      );
    return lines;
  }
  get needsAdults(): boolean | null {
    const r = this.result();
    return (
      this.d.adultCount === null &&
      r &&
      [...r.recommendations, ...r.needsConfirmation].some((c): boolean =>
        c.price.unresolvedCharges.includes('adult_count'),
      )
    );
  }
}
