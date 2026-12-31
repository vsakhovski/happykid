import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  type ElementRef,
  type OnDestroy,
  type OnInit,
  signal,
  ViewChild,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { type Readiness, readiness } from '@happykid/shared';
import { eventDraft, explorationCriteria } from '@happykid/shared/criteria';
import { defined } from '@happykid/shared/defined';
import {
  type PlanningIssue,
  type PlanRequest,
  type PlanResponse,
  planResponseV3,
  sample,
  type Suggestions,
} from '@happykid/shared/planning';
import type { SearchCard, SearchRequest, SearchResult } from '@happykid/shared/search';

import { Card } from './cards';
import { Comparison } from './comparison';
import { market, messages } from './content';
import { Editor, type Selection } from './editor';
import { Enquiry } from './enquiry';
import { comparisonCards, labels, priceText, resolveCard, slotText } from './offer-presentation';
import { type Badge, badges, clearBadge, day, type Group, strengths } from './planner';
import { PreferenceBadge } from './preference-badge';
import { post, search } from './search-client';

type SuggestionKey = keyof Suggestions;
const suggestionKeys = ['childCount', 'childAges', 'adultCount', 'date'] as const;
interface ProposedChange {
  /** Changes to review before committing the draft. */
  label: string;
  /** Open the shared editor for this group, or the full form for a compound edit. */
  group?: Group;
  /** Validated candidate, separate from applied criteria. */
  selection: Selection;
}
type Place = NonNullable<PlanResponse['place']>;
function areaLabel(place: Place, radius: number): string {
  if (place.kind === 'postalCode' && !(radius > 0)) throw Error();
  return (
    place.label +
    (place.kind === 'postalCode'
      ? ' · ' + radius + ' km'
      : place.kind === 'district'
        ? ' and neighbourhoods'
        : ' and surroundings')
  );
}
interface UndoState {
  /** Accepted criteria and location label before the edit. */
  before: Selection;
  /** Location available through Back after a wider search. */
  origin?: Selection;
  /** Unanswered clarification to resume on restoration. */
  pending?: PlanRequest['pendingQuestion'];
  /** Estimates awaiting confirmation before the edit. */
  suggestions: Suggestions;
  /** Conversation context kept separate from search criteria. */
  composition?: PlanRequest['groupComposition'];
  /** Badge label for timed removal recovery. Omitted for compound chat edits. */
  removed?: string;
}
interface Turn {
  /** Text displayed in the conversation. */
  message: string;
  /** Whether the parent wrote this turn. */
  user?: boolean;
  /** Search inputs only. Restoring reruns search without retaining cards or cursors. */
  saved?: Pick<UndoState, 'before' | 'origin' | 'composition'>;
  /** Differences from the preceding successful search. */
  trigger?: string;
  /** Summary of applied preferences. */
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
  selector: 'hk-root',
  imports: [
    PreferenceBadge,
    NgTemplateOutlet,
    ReactiveFormsModule,
    Editor,
    Card,
    Comparison,
    Enquiry,
  ],
  templateUrl: './app.html',
})
export class App implements OnInit, OnDestroy {
  readonly market = market;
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
  selected: SearchCard[] = [];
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
    const cap = p.cap;
    delete p.amount;
    delete p.cap;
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
          strength: cap ? 'required' : 'preferred',
        },
      },
    });
  }
  cancelChange(issue?: PlanningIssue): void {
    this.clearUndo();
    this.stop();
    const p = this.pending;
    if (issue && p?.kind === 'resolve') {
      p.missing = p.missing.filter((key): boolean => key !== issue);
      if (issue === 'activities')
        this.say('Activity requirements are unverified. Please check them with the venue.');
      if (issue === 'budget') {
        delete p.amount;
        delete p.cap;
      }
      if (issue === 'location') {
        delete p.places;
        delete p.intent;
      }
      if (p.missing.length || p.amount != null) return;
    }
    this.pending = undefined;
    if (this.ready && (this.stale || !this.result())) void this.find();
  }
  readonly day = day;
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
  private undoTimer?: ReturnType<typeof setTimeout>;
  readonly undo = signal<UndoState | undefined>(undefined);
  origin?: Selection;
  pending?: PlanRequest['pendingQuestion'];
  group?: Group;
  editing = false;
  job?: AbortController;
  readonly readingPlan = 'Reading your plan…';
  busy = signal('');
  error = signal('');
  dismissed = false;
  @ViewChild('badgeList') badgeList?: ElementRef<HTMLElement>;
  private recent = new Set<string>();
  away = false;
  retryPage = false;
  retryMessage = '';
  retryAllowed = true;
  unavailable = new Set<string>();
  dateNotice = '';
  readonly dateMillis = Date.parse;
  readonly weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' });
  private acceptsDate(date: string | null): boolean {
    if (!date || !this.unavailable.has(date)) return true;
    if (!window.confirm('You marked ' + day(date) + ' unavailable. Use this date again?'))
      return false;
    this.unavailable.delete(date);
    this.dateNotice = '';
    return true;
  }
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
  showMissing = false;
  suggestions: Suggestions = {};
  editingSuggestion?: SuggestionKey;
  get estimates(): { key: SuggestionKey; label: string }[] {
    const { childCount: n, adultCount: a, childAges: ages, date } = this.suggestions;
    const rows: { key: SuggestionKey; label: string }[] = [];
    if (n != null) rows.push({ key: 'childCount', label: n + (n === 1 ? ' child' : ' children') });
    if (ages)
      rows.push({
        key: 'childAges',
        label: 'Ages ' + ages.min + (ages.min === ages.max ? '' : '–' + ages.max),
      });
    if (a != null) rows.push({ key: 'adultCount', label: a + (a === 1 ? ' adult' : ' adults') });
    if (date)
      rows.push({
        key: 'date',
        label: new Intl.DateTimeFormat('en-GB', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          timeZone: 'Europe/Berlin',
        }).format(new Date(date)),
      });
    return rows;
  }
  proposal?: ProposedChange;
  private editingProposal?: Selection;
  private postalRadius = 0;
  get placeChoices(): ProposedChange[] {
    const p = this.pending;
    if (p?.kind !== 'resolve' || !p.missing.includes('location')) return [];
    return (p.places ?? []).map((place): ProposedChange => ({
      label: place.label,
      group: 'location',
      selection: {
        area: areaLabel(place, this.postalRadius),
        draft: {
          ...this.d,
          location: { kind: place.kind, placeId: place.placeId },
          locationPreference: place.kind === 'city' ? null : (p.intent ?? null),
        },
      },
    }));
  }
  dismissChange(change: ProposedChange): void {
    if (this.proposal) {
      this.proposal = undefined;
      return;
    }
    const p = this.pending;
    if (p?.kind !== 'resolve') return;
    p.places = p.places?.filter(
      (place): boolean => place.placeId !== change.selection.draft.location?.placeId,
    );
    if (p.places?.length) return;
    delete p.intent;
    p.missing = p.missing.filter((key): boolean => key !== 'location');
    if (!p.missing.length && p.amount == null) this.cancelChange();
  }
  editChange(change: ProposedChange): void {
    this.editingProposal = change.selection;
    this.open(change.group);
  }
  confirmChange(change: ProposedChange): void {
    this.group = change.group;
    this.save(change.selection);
  }
  get editorSelection(): Selection {
    if (this.editingProposal) return this.editingProposal;
    const key = this.editingSuggestion;
    return key
      ? { ...this.selection, draft: { ...this.d, [key]: this.suggestions[key] } }
      : this.selection;
  }
  editEstimate(key: SuggestionKey): void {
    this.editingSuggestion = key;
    this.open(key === 'date' ? 'date' : key === 'adultCount' ? 'adults' : 'children');
  }
  removeEstimate(key: SuggestionKey): void {
    this.clearUndo();
    delete this.suggestions[key];
    if (key === 'date' && this.ready && this.stale && !this.paused) void this.find();
  }
  confirm(key: SuggestionKey): void {
    const parsed = eventDraft.safeParse({ ...this.d, [key]: this.suggestions[key] });
    if (!parsed.success) {
      this.editEstimate(key);
      return;
    }
    delete this.suggestions[key];
    this.group = key === 'date' ? 'date' : key === 'adultCount' ? 'adults' : 'children';
    this.save({ ...this.selection, draft: parsed.data });
  }
  get ready(): boolean {
    return (
      !this.suggestions.date &&
      !this.unavailable.has(this.d.date ?? '') &&
      !!(this.d.occasion && this.d.location && this.d.date)
    );
  }
  get stale(): boolean {
    return (
      !!this.suggestions.date ||
      this.paused ||
      (!!this.applied && this.revision !== this.applied.revision)
    );
  }
  get chips(): Badge[] {
    // Keep interest positions consistent with the draft, even after an edit.
    const list = badges(this.d, this.area);
    const recentInterest = list.some(
      (b): boolean => b.key.startsWith('interest:') && this.recent.has(b.key),
    );
    const recent = (b: Badge): number =>
      Number(b.key.startsWith('interest:') ? recentInterest : this.recent.has(b.key));
    return list.sort(
      (a, b): number =>
        recent(b) - recent(a) || Number(a.key === 'occasion') - Number(b.key === 'occasion'),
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
  close(value = this.selection): void {
    if (!this.group && this.editor?.group) {
      this.editor.returnToList(value);
      this.sheet.nativeElement.querySelector('h2')?.focus();
      return;
    }
    this.sheet.nativeElement.close();
    this.editing = false;
    this.editingSuggestion = undefined;
    this.editingProposal = undefined;
  }
  save(value: Selection): void {
    if (!this.acceptsDate(value.draft.date)) return;
    if (value.draft.date !== this.d.date) this.dateNotice = '';
    if (this.editingProposal) this.proposal = undefined;
    if (this.editingSuggestion) delete this.suggestions[this.editingSuggestion];
    if (this.editing) this.close(value);
    if (this.pending?.kind === 'resolve') {
      const p = this.pending;
      const answered = (k: (typeof p.missing)[number]): boolean => {
        // A hobby edit cannot verify an outstanding venue requirement.
        if (k === 'activities') return false;
        const field =
          k === 'time'
            ? 'preferredTime'
            : k === 'duration'
              ? 'durationMinutes'
              : k === 'adults'
                ? 'adultPlan'
                : k;
        return (
          !!value.draft[field] &&
          (this.group === (k === 'duration' ? 'time' : k) ||
            JSON.stringify(this.d[field]) !== JSON.stringify(value.draft[field]))
        );
      };
      if (answered('budget')) {
        delete p.amount;
        delete p.cap;
      }
      p.missing = p.missing.filter((k): boolean => !answered(k));
      if (!p.missing.length && p.amount == null) this.pending = undefined;
    }
    if (JSON.stringify(this.d) !== JSON.stringify(value.draft)) this.change(value);
    else if (!this.paused && this.ready && (this.stale || !this.result())) void this.find();
  }
  private snapshot(): UndoState {
    return {
      before: this.selection,
      origin: this.origin,
      pending: structuredClone(this.pending),
      suggestions: { ...this.suggestions },
      composition: this.composition,
    };
  }
  remove(b: Badge): void {
    const saved = this.snapshot();
    this.change(
      { draft: clearBadge(this.d, b), area: b.key === 'location' ? '' : this.area },
      false,
    );
    this.undo.set({ ...saved, removed: b.label });
    this.scheduleExpiry();
    if (this.ready && !this.paused) void this.find(false, false);
  }
  pauseExpiry(): void {
    clearTimeout(this.undoTimer);
  }
  scheduleExpiry(): void {
    this.pauseExpiry();
    if (this.undo()?.removed) this.undoTimer = setTimeout((): void => this.clearUndo(), 8000);
  }
  private clearUndo(): void {
    this.pauseExpiry();
    this.undo.set(undefined);
  }
  ngOnDestroy(): void {
    this.pauseExpiry();
    clearTimeout(this.scrollTask);
  }
  private replacedPreferences(before: Selection): number {
    const current = this.chips;
    return badges(before.draft, before.area).filter((old): boolean => {
      const next = current.find((b): boolean => b.key === old.key);
      return old.label !== next?.label || old.strength !== next.strength;
    }).length;
  }
  restoreSearch(saved: NonNullable<Turn['saved']>): void {
    if (this.busy() || !this.canRestore(saved.before)) return;
    this.pending = undefined;
    this.suggestions = {};
    this.change(saved.before, false);
    this.origin = saved.origin;
    this.composition = saved.composition;
    void this.find();
  }
  private canRestore(value: Selection): boolean {
    const lost = this.d.excludedInterests?.filter(
      (x): boolean => !value.draft.excludedInterests?.includes(x),
    );
    if (lost?.length && !window.confirm('Allow ' + lost.join(', ') + ' again?')) return false;
    return this.acceptsDate(value.draft.date);
  }
  restore(): void {
    const saved = this.undo();
    if (!saved || !this.canRestore(saved.before)) return;
    this.change(saved.before, false);
    this.origin = saved.origin;
    this.pending = saved.pending;
    this.suggestions = { ...saved.suggestions };
    if (this.unavailable.has(this.suggestions.date ?? '')) delete this.suggestions.date;
    this.composition = saved.composition;
    if (this.ready && !this.paused) void this.find(false, !saved.removed);
  }
  stop(): void {
    this.job?.abort();
    this.busy.set('');
    this.error.set('');
    this.retryAllowed = true;
    this.retryMessage = '';
  }
  change(value: Selection, auto = true): void {
    this.stop();
    this.clearUndo();
    this.proposal = undefined;
    if (this.pending?.kind === 'essentials') this.pending = undefined;
    if (value.area !== this.area) this.origin = undefined;
    const before = this.chips;
    for (const key of suggestionKeys)
      if (JSON.stringify(this.d[key]) !== JSON.stringify(value.draft[key]))
        delete this.suggestions[key];
    if (this.d.birthdayChildAge !== value.draft.birthdayChildAge) delete this.suggestions.childAges;
    if (this.d.occasion === 'birthday' && value.draft.occasion !== 'birthday') {
      delete this.suggestions.childAges;
      delete this.suggestions.childCount;
    }
    this.showMissing = true;
    this.draft.setValue(value.draft);
    this.area = value.area;
    this.revision++;
    this.enquiry?.refresh();
    this.recent = new Set(
      this.chips
        .filter(
          (b): boolean =>
            !before.some(
              (a): boolean => a.key === b.key && a.label === b.label && a.strength === b.strength,
            ),
        )
        .map((b): string => b.key),
    );
    if (this.recent.size) this.badgeList?.nativeElement.scrollTo(0, 0);
    if (auto && this.ready && !this.paused) void this.find();
  }
  @ViewChild(Comparison) comparison?: Comparison;
  @ViewChild(Enquiry) enquiry?: Enquiry;
  private displayed(): SearchCard[] {
    const r = this.result();
    return r ? [...r.recommendations, ...r.needsConfirmation, ...(r.alternatives ?? [])] : [];
  }
  get canCompare(): boolean {
    const r = this.result();
    return (
      !!r &&
      r.recommendations.length + r.needsConfirmation.length + (r.alternatives?.length ?? 0) >= 2
    );
  }
  toggleCard(card: SearchCard): void {
    if (this.stale || this.busy()) return;
    if (this.selected.includes(card))
      this.selected = this.selected.filter((c): boolean => c !== card);
    else if (this.selected.length < 3) this.selected = [...this.selected, card];
  }
  compare(intent?: PlanResponse['comparison']): void {
    if (!this.applied || this.stale || this.busy()) return;
    if (intent?.references.length) {
      const matches = comparisonCards(this.displayed(), intent.references);
      if (!matches) {
        this.say('Choose two or three displayed activities, or use their exact titles.');
        return;
      }
      this.selected = matches;
    }
    if (this.selected.length < 2) {
      this.say('Select two or three activities to compare, or ask me to compare the first two.');
      return;
    }
    this.comparison?.open(this.selected, this.applied.criteria.date, intent);
  }
  enquire(card: SearchCard): void {
    if (this.applied && !this.stale && !this.busy())
      this.enquiry?.open(card, this.applied.criteria);
  }
  reset(): void {
    if (
      (this.result() || this.enquiry?.id || this.chips.length > 1) &&
      !window.confirm(
        'Reset your plan? This clears the conversation, preferences, results and any enquiry draft.',
      )
    )
      return;
    this.unavailable.clear();
    this.dateNotice = '';
    this.suggestions = {};
    this.comparison?.clear();
    this.enquiry?.clear();
    this.pending = undefined;
    this.composition = undefined;
    this.selected = [];
    clearTimeout(this.scrollTask);
    this.change({ draft: eventDraft.parse({}), area: '' });
    this.cache.clear();
    this.message.reset();
    this.origin = this.applied = undefined;
    this.result.set(null);
    this.showMissing = false;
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
    if (this.paused) return;
    this.clearUndo();
    this.pending = { kind: 'groupBudget' };
    this.say('What is your budget for everyone? Try “Around €250” or “Maximum €250”.');
  }
  async send(retry = ''): Promise<void> {
    const message = retry || this.message.value.trim();
    if (!message || this.busy()) return;
    if (message.length > 2000) {
      this.retryAllowed = false;
      this.error.set('Shorten your message to 2,000 characters or edit preferences.');
      return;
    }
    if (retry && this.message.value === retry) this.message.reset();
    if (!retry) {
      this.say(message, true);
      this.message.reset();
    }
    this.stop();
    this.clearUndo();
    const job = (this.job = new AbortController());
    const wasReviewing = this.showMissing;
    this.showMissing = false;
    this.busy.set(this.readingPlan);

    const actions: NonNullable<PlanRequest['actions']> = [];
    if (!this.stale && this.result()?.wideningTarget) {
      actions.push('widen');
      if (!this.dismissed) actions.push('decline');
    }
    if (this.origin && !this.stale) actions.push('back');
    const displayed = this.displayed();
    const q: PlanRequest = {
      message,
      actions,
      groupComposition: this.composition,
      conversationVersion: 3,
      criteria: this.d,
      reviewingDate: this.suggestions.date ? true : undefined,
      revision: this.revision,
      pendingQuestion: this.pending,
      hasCurrentResults: !!this.result() && !this.stale,
    };
    try {
      let radius = 0;
      const r = planResponseV3.parse(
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
      this.showMissing = true;
      if (r.comparison) {
        this.busy.set('');
        if (this.stale || !q.hasCurrentResults)
          this.say('Please refresh your results before comparing.');
        else {
          if (displayed.length < 2) {
            this.say('Show at least two activities to compare them.');
          } else this.compare(r.comparison);
        }
      }
      const draft = eventDraft.parse({ ...this.d, ...r.patch });
      for (const date of r.unavailableDates ?? []) this.unavailable.add(date);
      if (r.unavailableDates?.length)
        this.dateNotice = r.unavailableDates.map(day).join(', ') + ' unavailable.';
      if (this.unavailable.has(this.suggestions.date ?? '')) delete this.suggestions.date;
      if (draft.date && this.unavailable.has(draft.date)) {
        (r.suggestions ??= {}).date = draft.date;
        draft.date = this.d.date;
      }
      if (r.patch.date && !this.unavailable.has(r.patch.date)) delete this.suggestions.date;
      const widening = r.action === 'widen' && this.result()?.wideningTarget;
      const area = widening
        ? market.city + ' and surroundings'
        : r.place && r.patch.location
          ? areaLabel(r.place, radius)
          : this.area;
      if (widening) {
        draft.location = widening;
        draft.locationPreference = null;
      }
      const changed = JSON.stringify(draft) !== JSON.stringify(this.d);
      this.proposal = undefined;
      this.postalRadius = radius;
      if (changed) {
        const saved = this.snapshot();
        this.change({ draft, area }, false);
        if (
          widening ||
          (r.patch.location &&
            r.place?.kind === 'city' &&
            r.place.placeId === this.result()?.wideningTarget?.placeId)
        )
          this.origin = saved.before;
        if (this.replacedPreferences(saved.before) >= 2) this.undo.set(saved);
      }
      this.busy.set('');
      this.pending = r.pendingQuestion ?? (r.proposal ? q.pendingQuestion : undefined);
      for (const field of r.resolvedEstimates ?? []) delete this.suggestions[field];
      Object.assign(this.suggestions, r.suggestions);
      if (r.groupComposition !== undefined) this.composition = r.groupComposition;
      this.say(r.reply);
      if (this.placeChoices.length || (r.suggestions && !r.reply)) this.scroll('.review-estimates');
      if (r.question) {
        const card = q.hasCurrentResults ? resolveCard(displayed, r.question.reference) : undefined;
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
      if (r.proposal) {
        const proposed = eventDraft.parse({ ...draft, ...r.proposal });
        const proposedArea = r.place && r.proposal.location ? areaLabel(r.place, radius) : area;
        const previous = this.chips;
        const next = badges(
          proposed,
          r.proposal.location ? (r.place?.label ?? proposedArea) : this.area,
        );
        const updates = next.filter(
          (b): boolean =>
            !previous.some(
              (a): boolean => a.key === b.key && a.label === b.label && a.strength === b.strength,
            ),
        );
        const removed = previous.filter(
          (a): boolean => !next.some((b): boolean => b.key === a.key),
        );
        const groups = new Set([...updates, ...removed].map((b): Group => b.group));
        this.proposal = {
          selection: { draft: proposed, area: proposedArea },
          label: [
            ...updates.map((b): string =>
              b.strength ? b.label + ' (' + strengths[b.strength] + ')' : b.label,
            ),
            ...removed.map((b): string => 'Remove ' + b.label),
          ].join(' · '),
          group: groups.size === 1 ? [...groups][0] : undefined,
        };
        this.scroll('.review-estimates');
      }
      if (r.action === 'back') return this.back();
      if (r.action === 'decline') this.dismissed = true;
      if (
        !this.paused &&
        this.ready &&
        (changed ||
          r.refreshRequested ||
          (q.pendingQuestion?.kind === 'resolve' && this.stale && !this.paused))
      )
        void this.find();
    } catch (error) {
      if (!job.signal.aborted) {
        this.busy.set('');
        this.showMissing = wasReviewing;
        if (!this.message.value) this.message.setValue(message);
        if (error instanceof Error && ['input_limit', 'usage_limit'].includes(error.message)) {
          this.retryAllowed = false;
          this.error.set(
            error.message === 'input_limit'
              ? 'Shorten your message or edit preferences.'
              : 'Chat usage limit reached. You can still edit preferences.',
          );
          return;
        }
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
      area: market.city + ' and surroundings',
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
  async find(page = false, scrollToResults = true): Promise<void> {
    if (this.paused || !this.ready || this.busy() || (page && this.stale)) return;
    const old = this.result();
    const position = this.reading;
    const req: SearchRequest = page
      ? { ...defined(this.applied), cursor: old?.nextCursor }
      : { criteria: explorationCriteria.parse(this.d), revision: this.revision, layout: 'planner' };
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
        this.selected = [];
        this.comparison?.clear();
        this.applied = req;
        this.dismissed = false;
        const label = (b: Badge): string =>
          b.label +
          (b.strength
            ? ' (' + (b.key === 'location' ? b.strength : strengths[b.strength]) + ')'
            : '');
        const active = this.chips;
        const summary = active.map(label).join(' · ');
        const previous = this.turns().find((turn): boolean => !!turn.current)?.saved?.before;
        const before = previous ? badges(previous.draft, previous.area) : [];
        const changes = active.flatMap((b): string[] => {
          const old = before.find((entry): boolean => entry.key === b.key);
          if (!old) return ['Added ' + label(b)];
          return label(old) === label(b) ? [] : [label(old) + ' → ' + label(b)];
        });
        for (const b of before) {
          if (!active.some((entry): boolean => entry.key === b.key))
            changes.push('Removed ' + label(b));
        }
        const trigger = previous
          ? changes.join(' · ') || 'Same criteria'
          : 'First search · ' + day(req.criteria.date);
        const scope =
          r.area.mode === 'metroWide' ? areaLabel(r.area.place, 0) : this.area.split(' and ')[0];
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
            trigger,
            saved: {
              before: { draft: req.criteria, area: this.area },
              origin: this.origin,
              composition: this.composition,
            },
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
        if (scrollToResults && this.reading === position) this.scroll('#current');
      }
      this.result.set(r);
      if (this.enquiry?.id)
        this.enquiry.refresh(
          this.displayed().find((c): boolean => c.offeringId === this.enquiry?.id),
          req.criteria,
        );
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
            ? 'Review your event location and preferences.'
            : 'Search unavailable. Try again.',
      );
    }
  }
  retry(): void {
    if (this.retryMessage)
      void this.send(this.message.value === this.retryMessage ? this.retryMessage : '');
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
      return [...lines, 'The catalog has no activities for this occasion at this location.'];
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
