import { type EventDraft, eventDraft, filterableActivity } from '@happykid/shared/criteria';
import type { PlaceResolution, SearchLocation } from '@happykid/shared/geography';
import {
  comparisonIntent,
  issue,
  type PlanningIssue,
  type PlanRequest,
  type PlanResponse,
  planResponse,
  type Suggestions,
} from '@happykid/shared/planning';

import { resolveDay } from './planning/calendar.js';
import {
  containsQuote,
  type Interpreter,
  type Observation,
  observations,
  recorded,
  type RejectionReason,
} from './planning/recordings.js';

type Result = PlanResponse & {
  resolvedEstimates?: (keyof Suggestions)[];
  refreshRequested?: true;
  unavailableDates?: string[];
};
type Field = Observation['field'];
type Key = keyof EventDraft;
const keys: Partial<Record<Field, Key>> = {
  birthday: 'occasion',
  groupActivity: 'occasion',
  children: 'childCount',
  childrenDelta: 'childCount',
  ages: 'childAges',
  turning: 'birthdayChildAge',
  adults: 'adultCount',
  adultsDelta: 'adultCount',
  location: 'location',
  date: 'date',
  food: 'food',
  interest: 'interests',
  removeInterest: 'interests',
  replaceInterest: 'interests',
  exclude: 'excludedInterests',
  allow: 'excludedInterests',
  description: 'activityDescription',
  adultPlan: 'adultPlan',
  budget: 'budget',
  basis: 'budget',
  budgetPercent: 'budget',
  start: 'preferredTime',
  duration: 'durationMinutes',
};
const blockers: Partial<Record<Key, PlanningIssue>> = {
  date: 'date',
  location: 'location',
  occasion: 'occasion',
  budget: 'budget',
  preferredTime: 'time',
  durationMinutes: 'duration',
  adultPlan: 'adults',
  excludedInterests: 'activities',
};
const foods = [
  'bringOwnFood',
  'outsideCake',
  'outsideMeals',
  'outsideSnacks',
  'outsideDrinks',
  'catering',
];
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const lower = (s: string): string => s.normalize('NFC').trim().toLowerCase();
function target(o: Observation): string {
  if (o.field === 'clear' && typeof o.value === 'string')
    return foods.includes(o.value) ? 'food' + JSON.stringify(o.value) : o.value;
  if (o.field === 'clarify') return 'clarify:' + String(o.value);
  if (o.field === 'food' || o.field === 'unavailableDate') return o.field + JSON.stringify(o.value);
  if (['interest', 'allow', 'exclude', 'removeInterest'].includes(o.field)) {
    const v = o.value;
    return 'interest:' + lower(typeof v === 'object' && 'key' in v ? v.key : String(v));
  }
  if (o.field === 'basis') return 'basis';
  return keys[o.field] ?? o.field;
}
function clock(n: number | undefined): string | undefined {
  if (n === undefined) return;
  const s = String(n).padStart(4, '0');
  return s.slice(0, 2) + ':' + s.slice(2);
}
function count(v: Observation['value']): number | undefined {
  if (typeof v === 'number') return v;
  if (
    typeof v === 'object' &&
    'total' in v &&
    v.parts.length &&
    v.parts.reduce((n, x): number => n + x, 0) === v.total
  )
    return v.total;
}
function bounds(v: Observation['value']): { min?: number; max?: number } {
  if (typeof v === 'number') return { min: v, max: v };
  if (typeof v === 'object' && 'min' in v)
    return { min: v.min ?? undefined, max: v.max ?? undefined };
  return {};
}
function protectedEdit(c: EventDraft, d: EventDraft, k: Key): boolean {
  if (k === 'location' || k === 'locationPreference') return c.locationPreference === 'required';
  if (k === 'interests')
    return c.interests.some(
      (i): boolean => i.strength === 'required' && !d.interests.some((j): boolean => same(i, j)),
    );
  if (k === 'excludedInterests')
    return !!c.excludedInterests?.some((x): boolean => !d.excludedInterests?.includes(x));
  const prior = c[k];
  return (
    !!prior && typeof prior === 'object' && 'strength' in prior && prior.strength === 'required'
  );
}

/**
 * Resolve typed proposals against one submitted revision. No user text selects an interpreter.
 * @param q - Planning turn.
 * @param lookup - Authoritative place resolver.
 * @param provider - Injected model or synthetic recordings.
 * @param today - Local calendar day.
 * @param report - Bounded rejection diagnostics.
 * @returns Sparse updates, pending items and explicitly authorized actions.
 */
export async function interpret(
  q: PlanRequest,
  lookup: (query: string, widerThan?: SearchLocation) => Promise<PlaceResolution>,
  provider: Interpreter = recorded,
  today = '2027-04-01',
  report?: (field: Field, reason: RejectionReason) => void,
): Promise<Result> {
  const c = q.criteria,
    d = structuredClone(c),
    v3 = q.conversationVersion === 3;
  const r: Result = {
    revision: q.revision,
    patch: {},
    searchRequested: false,
    outcome: 'updated',
    reply: '',
  };
  const unchanged = (reply = 'I can’t apply that change. Please use preferences.'): Result => ({
    revision: q.revision,
    patch: {},
    searchRequested: false,
    outcome: 'unsupported',
    pendingQuestion: q.pendingQuestion,
    reply,
  });
  const all = observations.parse(
    await provider(q, (o, reason): void => report?.(o.field, reason), today),
  );
  if (!all.length)
    return unchanged(
      provider === recorded
        ? 'Try a recorded example such as “No painting” or edit preferences.'
        : 'Please rephrase or use preferences.',
    );
  const pending =
    q.pendingQuestion?.kind === 'resolve'
      ? structuredClone(q.pendingQuestion)
      : {
          kind: 'resolve' as const,
          missing: [],
          amount: undefined,
          cap: undefined,
          intent: undefined,
          places: undefined,
        };
  const issues = new Set<PlanningIssue>(pending.missing),
    rejected = new Set<PlanningIssue>(),
    notes = new Set<string>(),
    review = new Set<Key>();
  const blocked = new Set<string>();
  const reject = (o: Observation, reason: RejectionReason = 'unsupported_value'): void => {
    report?.(o.field, reason);
    const key = keys[o.field];
    const problem = key ? blockers[key] : o.field === 'unavailableDate' ? 'date' : undefined;
    if (problem) rejected.add(problem);
    notes.add(
      problem ? 'Please review ' + problem + '.' : 'Please check that change in preferences.',
    );
  };
  for (const o of all) {
    const slot = target(o);
    if (!containsQuote(q.message, o.quote)) {
      blocked.add(slot);
      reject(o, 'quote_mismatch');
    } else if (
      all.some(
        (other): boolean =>
          target(other) === slot &&
          (o.field !== other.field ||
            !same(o.value, other.value) ||
            o.strength !== other.strength ||
            o.tentative !== other.tentative),
      )
    ) {
      blocked.add(slot);
      reject(o, 'conflicting_values');
    }
  }
  if (blocked.has('budget') || blocked.has('basis')) {
    blocked.add('budget');
    blocked.add('basis');
  }
  // A rejected named destination cannot fall back to a general expansion.
  if (
    blocked.has('location') ||
    all.some((o): boolean => o.field === 'clear' && o.value === 'location')
  )
    blocked.add('action');
  if (
    all.some((o): boolean => o.field === 'clear' && o.value === 'budget') &&
    all.some((o): boolean => o.field === 'basis')
  ) {
    blocked.add('budget');
    blocked.add('basis');
    rejected.add('budget');
    notes.add('Please review budget.');
  }
  const edits = all.filter(
    (o, i): boolean =>
      !blocked.has(target(o)) && all.findIndex((a): boolean => target(a) === target(o)) === i,
  );
  if (!v3 && all.some((o): boolean => ['unavailableDate', 'exclude', 'allow'].includes(o.field)))
    return unchanged('Please use the updated planner to review this exclusion.');
  const unavailable = new Set<string>();
  for (const o of edits) {
    if (o.field !== 'unavailableDate') continue;
    const date = resolveDay(o.value, today, c.date);
    if (!date || o.tentative) reject(o);
    else unavailable.add(date);
  }
  if (unavailable.size) {
    r.unavailableDates = [...unavailable];
    if (c.date && unavailable.has(c.date)) d.date = null;
  }
  const resolved = new Set<keyof Suggestions>();
  const set = (o: Observation, k: Key, value: unknown): void => {
    const parsed = eventDraft.shape[k].safeParse(value);
    if (!parsed.success) {
      reject(o);
      return;
    }
    Object.assign(d, { [k]: parsed.data });
    if (o.tentative) review.add(k);
    else if (k === 'date' || k === 'childCount' || k === 'adultCount' || k === 'childAges')
      resolved.add(k);
    const problem = blockers[k];
    if (problem) issues.delete(problem);
  };
  const basis = edits.find((o): boolean => o.field === 'basis')?.value;
  const priorBudget = c.budget?.basis === 'flexible' ? null : c.budget;
  const budgetEdit = edits.find(
    (o): boolean => o.field === 'budget' || o.field === 'budgetPercent',
  );
  const original = c.interests;
  for (const o of edits) {
    const { field, value: v, strength, tentative, quote } = o;
    const text = typeof v === 'string' ? v.trim() : '';
    const literal = (label: string): boolean => containsQuote(quote, label);
    if (['birthday', 'groupActivity', 'find'].includes(field) && v !== '') {
      reject(o);
      continue;
    }
    switch (field) {
      case 'birthday':
      case 'groupActivity':
        set(o, 'occasion', field);
        break;
      case 'children':
      case 'adults':
      case 'childrenDelta':
      case 'adultsDelta': {
        const key = field === 'children' || field === 'childrenDelta' ? 'childCount' : 'adultCount';
        const n = count(v),
          base = field.endsWith('Delta') ? c[key] : 0;
        if (n === undefined || base === null) {
          reject(o);
          break;
        }
        const total = n + base;
        if (
          !tentative &&
          typeof v === 'object' &&
          'parts' in v &&
          eventDraft.shape[key].safeParse(total).success
        )
          notes.add('I’ve counted ' + total + (key === 'childCount' ? ' children.' : ' adults.'));
        if (tentative && q.conversationVersion && eventDraft.shape[key].safeParse(total).success) {
          (r.suggestions ??= {})[key] = total;
          if (
            key === 'childCount' &&
            (c.occasion === 'birthday' || edits.some((x): boolean => x.field === 'birthday'))
          )
            notes.add('I’ve counted ' + total + ' children including the birthday child.');
        } else set(o, key, total);
        break;
      }
      case 'ages': {
        const ages = Array.isArray(v) ? v : bounds(v);
        if (
          tentative &&
          !Array.isArray(ages) &&
          ages.min != null &&
          ages.max != null &&
          eventDraft.shape.childAges.safeParse(ages).success
        )
          (r.suggestions ??= {}).childAges = { min: ages.min, max: ages.max };
        else set(o, 'childAges', ages);
        break;
      }
      case 'turning':
        set(o, 'birthdayChildAge', v);
        break;
      case 'composition': {
        const parsed = planResponse.shape.groupComposition.safeParse(v);
        if (parsed.success && !tentative) r.groupComposition = parsed.data;
        else reject(o);
        break;
      }
      case 'unavailableDate':
        break;
      case 'date': {
        const date = resolveDay(v, today, c.date);
        if (!date || unavailable.has(date) || rejected.has('date')) reject(o);
        else if (tentative && !c.date) (r.suggestions ??= {}).date = date;
        else set(o, 'date', date);
        break;
      }
      case 'action':
      case 'location': {
        if (field === 'action') {
          if (!v3 && text === 'cancel' && !tentative && issues.size === 1 && edits.length === 1) {
            issues.clear();
            delete pending.amount;
            delete pending.cap;
            delete pending.intent;
            delete pending.places;
            break;
          }
          if (edits.some((x): boolean => x.field === 'location')) break;
          const action = planResponse.shape.action.unwrap().safeParse(v);
          if (!action.success || !q.actions?.includes(action.data) || !q.hasCurrentResults) {
            reject(o);
            break;
          }
          if (!tentative && !(text === 'widen' && (v3 || c.locationPreference === 'required'))) {
            r.action = action.data;
            break;
          }
          if (text !== 'widen' || !c.location) {
            reject(o);
            break;
          }
          review.add('location');
        } else if (!literal(text)) {
          reject(o);
          break;
        }
        const loc =
          field === 'action' && c.location ? await lookup('', c.location) : await lookup(text);
        const intent =
          strength === 'required'
            ? 'required'
            : strength === 'important'
              ? 'preferred'
              : pending.intent;
        if (loc.status !== 'resolved') {
          issues.add('location');
          pending.intent = intent;
          pending.places = loc.places;
          notes.add(
            loc.places.length
              ? 'Choose ' + loc.places.map((p): string => p.label).join(' or ') + '.'
              : 'That destination is outside current coverage. Please choose another city, district or ZIP.',
          );
          break;
        }
        const p = (r.place = loc.places[0]);
        d.location = { kind: p.kind, placeId: p.placeId };
        d.locationPreference =
          p.kind === 'city'
            ? null
            : (intent ?? (c.location?.placeId === p.placeId ? c.locationPreference : null));
        if (
          tentative ||
          (v3 && edits.some((x): boolean => x.field === 'action' && x.value === 'widen'))
        )
          review.add('location');
        issues.delete('location');
        delete pending.intent;
        delete pending.places;
        notes.add(p.label + '.');
        break;
      }
      case 'food': {
        if (!foods.includes(text)) {
          reject(o);
          break;
        }
        const f = (d.food ??= {});
        if (text === 'outsideMeals' || text === 'outsideSnacks') delete f.bringOwnFood;
        if (text !== 'bringOwnFood' || (!f.outsideMeals && !f.outsideSnacks))
          Object.assign(f, {
            [text]: strength === 'preferred' ? (Reflect.get(f, text) ?? strength) : 'important',
          });
        if (tentative) review.add('food');
        break;
      }
      case 'interest':
      case 'removeInterest':
      case 'replaceInterest':
      case 'allow':
      case 'exclude': {
        const obj = typeof v === 'object' && 'label' in v ? v : undefined;
        const label = obj?.label ?? text;
        const id = lower(obj && 'key' in obj ? obj.key : label);
        const key = filterableActivity.safeParse(id);
        if (field === 'exclude' || field === 'allow') {
          if (typeof v !== 'string') {
            reject(o);
            break;
          }
          if (!key.success) {
            reject(o);
            break;
          }
          if (field === 'exclude') {
            d.interests = d.interests.filter((i): boolean => lower(i.key ?? i.value) !== id);
            d.excludedInterests = [...new Set([...(d.excludedInterests ?? []), key.data])];
          } else if (d.excludedInterests?.includes(key.data))
            d.excludedInterests = d.excludedInterests.filter((x): boolean => x !== id);
          else {
            reject(o);
            break;
          }
          if (tentative) review.add('excludedInterests');
          break;
        }
        if (field === 'interest' && obj && 'position' in obj) {
          reject(o);
          break;
        }
        if (field !== 'interest') {
          const index =
            obj && 'position' in obj ? obj.position : typeof v === 'number' ? v : undefined;
          const prev =
            index !== undefined
              ? original[index - 1]
              : literal(text)
                ? original.find(
                    (i): boolean => lower(i.value) === id || lower(i.key ?? i.value) === id,
                  )
                : undefined;
          if (!prev || (field === 'replaceInterest' && (!index || !literal(label)))) {
            reject(o);
            break;
          }
          const pos = d.interests.findIndex((i): boolean => i.value === prev.value);
          if (pos < 0) {
            reject(o);
            break;
          }
          if (field === 'removeInterest') d.interests.splice(pos, 1);
          else d.interests[pos] = { value: label, strength };
        } else {
          if (
            !literal(label) ||
            (obj && !key.success) ||
            d.excludedInterests?.some((x): boolean => x === id)
          ) {
            reject(o);
            if (d.excludedInterests?.some((x): boolean => x === id)) rejected.add('activities');
            break;
          }
          const prev = d.interests.find((i): boolean => lower(i.key ?? i.value) === id);
          if (prev) prev.strength = strength;
          else
            d.interests.push(
              obj && key.success && v3
                ? { value: label, key: key.data, strength }
                : { value: label, strength },
            );
        }
        if (tentative) review.add('interests');
        break;
      }
      case 'description':
        if (literal(text)) set(o, 'activityDescription', { value: text, strength });
        else reject(o);
        break;
      case 'adultPlan':
        set(o, 'adultPlan', { value: v, strength });
        break;
      case 'budget':
      case 'basis':
      case 'budgetPercent': {
        if (field === 'basis' && budgetEdit) break;
        if (field === 'budgetPercent' && basis !== undefined && basis !== priorBudget?.basis) {
          reject(o);
          break;
        }
        let amount = field === 'basis' ? pending.amount : typeof v === 'number' ? v : undefined;
        if (field === 'budgetPercent') {
          if (
            !priorBudget ||
            amount === undefined ||
            !Number.isSafeInteger(priorBudget.amountMinor * (100 + amount))
          ) {
            reject(o);
            break;
          }
          amount = (priorBudget.amountMinor * (100 + amount)) / 100;
        }
        if (amount === undefined || !Number.isSafeInteger(amount) || amount < 0) {
          reject(o);
          break;
        }
        const unit =
          basis ??
          priorBudget?.basis ??
          (q.pendingQuestion?.kind === 'groupBudget' ? 'total' : undefined);
        if (!unit) {
          pending.amount = amount;
          pending.cap = strength === 'required';
          issues.add('budget');
          notes.add('Is that total, per child or per participant?');
          break;
        }
        const next = {
          amountMinor: amount,
          basis: unit,
          strength:
            field === 'basis' && pending.cap
              ? 'required'
              : field === 'budgetPercent'
                ? priorBudget?.strength
                : strength,
        };
        if (!eventDraft.shape.budget.safeParse(next).success) {
          reject(o);
          break;
        }
        set(o, 'budget', next);
        delete pending.amount;
        delete pending.cap;
        if (edits.some((x): boolean => x.field === 'basis' && x.tentative)) review.add('budget');
        break;
      }
      case 'start':
      case 'duration': {
        const { min, max } = bounds(v);
        if (field === 'start')
          set(o, 'preferredTime', {
            value: { earliest: clock(min), latest: clock(max) },
            strength,
          });
        else set(o, 'durationMinutes', { value: { min, max }, strength });
        break;
      }
      case 'clear': {
        if (foods.includes(text) && d.food) {
          Reflect.deleteProperty(d.food, text);
          if (!Object.keys(d.food).length) d.food = null;
          if (tentative) review.add('food');
        } else if (text === 'groupComposition' && !tentative) r.groupComposition = null;
        else if (text === 'location' || text === 'locationPreference') {
          set(o, text, null);
          d.locationPreference = null;
          delete pending.intent;
          delete pending.places;
        } else if (
          text === 'date' ||
          text === 'occasion' ||
          text === 'childCount' ||
          text === 'adultCount' ||
          text === 'birthdayChildAge' ||
          text === 'childAges' ||
          text === 'budget' ||
          text === 'durationMinutes' ||
          text === 'preferredTime' ||
          text === 'adultPlan' ||
          text === 'activityDescription' ||
          text === 'food'
        ) {
          set(o, text, null);
          if (text === 'budget') {
            delete pending.amount;
            delete pending.cap;
          }
        } else if (text === 'interests') set(o, 'interests', []);
        else if (
          literal(text) &&
          original.some((i): boolean => lower(i.key ?? i.value) === lower(text))
        )
          set(
            o,
            'interests',
            d.interests.filter((i): boolean => lower(i.key ?? i.value) !== lower(text)),
          );
        else reject(o);
        break;
      }
      case 'question':
      case 'compare': {
        if (
          typeof v !== 'object' ||
          !('topic' in v) ||
          v.references.some((x): boolean => !/^\d+$/.test(x) && !literal(x))
        ) {
          reject(o);
          break;
        }
        if (field === 'question') {
          const parsed = planResponse.shape.question
            .unwrap()
            .safeParse({ field: v.topic, reference: v.references[0] ?? '' });
          if (parsed.success && v.references.length <= 1) r.question = parsed.data;
          else reject(o);
        } else {
          const parsed = comparisonIntent.safeParse({ focus: v.topic, references: v.references });
          if (parsed.success) r.comparison = parsed.data;
          else reject(o);
        }
        break;
      }
      case 'clarify': {
        const parsed = issue.safeParse(v);
        if (parsed.success) {
          rejected.add(parsed.data);
          notes.add('Please review ' + parsed.data + '.');
        } else reject(o);
        break;
      }
      case 'find':
        if (!tentative) {
          if (v3) r.refreshRequested = true;
          else r.searchRequested = true;
        }
        break;
      case 'unsupported':
        notes.add('Please use preferences for that request.');
        break;
    }
  }
  if (
    (!edits.length && !rejected.size) ||
    (edits.every((o): boolean => o.field === 'unsupported') && edits.length)
  )
    return unchanged();
  const inconsistentAges =
    Array.isArray(d.childAges) && d.childCount !== null && d.childAges.length !== d.childCount;
  if (inconsistentAges) {
    resolved.delete('childAges');
    resolved.delete('childCount');
    if (!same(d.childAges, c.childAges)) d.childAges = c.childAges;
    if (Array.isArray(d.childAges) && d.childAges.length !== d.childCount)
      d.childCount = c.childCount;
    notes.add('Please check the number of children and ages.');
  }
  if (inconsistentAges && same(c, d) && !unavailable.size) return unchanged([...notes].join(' '));
  const parsed = eventDraft.safeParse(d);
  if (!parsed.success) return unchanged();
  const changed = (Object.keys(parsed.data) as Key[]).filter((k): boolean => !same(c[k], d[k]));
  for (const k of changed) if (protectedEdit(c, d, k)) review.add(k);
  if (v3 && edits.filter((o): boolean => o.field === 'clear').length > 1) {
    for (const k of changed)
      if (d[k] === null || (k === 'interests' && !d.interests.length)) review.add(k);
  }
  for (const pair of [
    ['location', 'locationPreference'],
    ['interests', 'excludedInterests'],
    ['childCount', 'childAges'],
  ] as const) {
    if (pair.some((k): boolean => review.has(k))) for (const k of pair) review.add(k);
  }
  if (v3 && resolved.size) {
    // Reaffirming an unchanged count or date must dismiss a stale estimate without refreshing.
    const sameValues = [...resolved].filter((k): boolean => !changed.includes(k) && !review.has(k));
    if (sameValues.length) r.resolvedEstimates = sameValues;
  }
  for (const k of changed)
    Object.assign(review.has(k) ? (r.proposal ??= {}) : r.patch, { [k]: d[k] });
  if (
    !q.conversationVersion &&
    (r.proposal ||
      r.suggestions ||
      r.question ||
      r.action ||
      r.groupComposition !== undefined ||
      changed.some((k): boolean =>
        [
          'birthdayChildAge',
          'preferredTime',
          'durationMinutes',
          'adultPlan',
          'activityDescription',
        ].includes(k),
      ))
  )
    return unchanged();
  for (const problem of rejected) issues.add(problem);
  const committed = { ...c, ...r.patch };
  const reviewingDate =
    r.suggestions?.date || r.proposal?.date || (q.reviewingDate && !committed.date);
  const missing = (['occasion', 'location', 'date'] as const).filter(
    (k): boolean => !d[k] && !issues.has(k) && !(k === 'date' && reviewingDate),
  );
  if (missing.join() === 'location,date') notes.add('Where and when would you like to celebrate?');
  else {
    const other = missing.filter((k): boolean => k !== 'location');
    if (other.length) notes.add('Please choose ' + other.join(' and ') + '.');
    if (missing.includes('location'))
      notes.add('Please select the city, district or ZIP for event location.');
  }
  if (issues.size || pending.amount !== undefined) {
    if (!q.conversationVersion) return unchanged();
    pending.missing = [...rejected, ...[...issues].filter((x): boolean => !rejected.has(x))];
    r.pendingQuestion = pending;
  } else if (q.pendingQuestion?.kind === 'groupBudget' && !budgetEdit && !('budget' in r.patch))
    r.pendingQuestion = q.pendingQuestion;
  else if (missing.length) r.pendingQuestion = { kind: 'essentials', missing, resumeSearch: true };
  if (r.suggestions || r.proposal || r.pendingQuestion || rejected.size)
    r.outcome = 'clarification';
  r.searchRequested =
    !v3 &&
    !reviewingDate &&
    !missing.length &&
    !issues.size &&
    (r.searchRequested || !!Object.keys(r.patch).length);
  r.reply =
    [...notes].join(' ') ||
    (r.suggestions || r.proposal
      ? 'Please check these changes.'
      : r.question || r.comparison || r.action
        ? ''
        : 'Preferences updated.');
  return r;
}
