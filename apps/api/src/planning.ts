import { type EventDraft, eventDraft } from '@happykid/shared/criteria';
import { defined } from '@happykid/shared/defined';
import type { PlaceResolution } from '@happykid/shared/geography';
import { type PlanRequest, type PlanResponse } from '@happykid/shared/planning';

import { type Interpreter, normalize, observations, recorded } from './planning/recordings.js';

function localDate(value: string, today: string): string | undefined {
  const key = normalize(value);
  const start = new Date(today + 'T12:00Z');
  if (['today', 'tomorrow', 'this sunday'].includes(key)) {
    start.setUTCDate(
      start.getUTCDate() +
        (key === 'tomorrow' ? 1 : key === 'this sunday' ? (7 - start.getUTCDay()) % 7 : 0),
    );
    return start.toISOString().slice(0, 10);
  }
  const parts = key.match(/^(\d{1,2}) ([a-z]+) (\d{4})$/);
  const month =
    'january february march april may june july august september october november december'
      .split(' ')
      .indexOf(parts?.[2] ?? '') + 1;
  const iso = parts
    ? parts[3] + '-' + String(month).padStart(2, '0') + '-' + defined(parts[1]).padStart(2, '0')
    : key;
  return /^\d{4}-\d\d-\d\d$/.test(iso) &&
    iso >= today &&
    Number.isFinite(Date.parse(iso)) &&
    new Date(iso).toISOString().startsWith(iso)
    ? iso
    : undefined;
}
const foods = [
  'bringOwnFood',
  'outsideMeals',
  'outsideSnacks',
  'outsideCake',
  'outsideDrinks',
  'catering',
];
const interests =
  'painting sculpting nature astronomy climbing jumping robotics baking drumming puzzles kites football stories play concerts printing'.split(
    ' ',
  );
const bases = ['total', 'perChild', 'perParticipant'] as const;
type Basis = (typeof bases)[number];
/**
 * Apply supported observations to a planner draft.
 *
 * @param q - Current planner request.
 * @param lookup - Destination resolver.
 * @param provider - Provider for this operation.
 * @param today - Local reference date.
 * @returns Sparse edits and the next search decision.
 */
export async function interpret(
  q: PlanRequest,
  lookup: (query: string) => Promise<PlaceResolution>,
  provider: Interpreter = recorded,
  today = '2027-04-01',
): Promise<PlanResponse> {
  const c = q.criteria,
    d = structuredClone(c),
    notes: string[] = [];
  const r: PlanResponse = {
    revision: q.revision,
    patch: {},
    reply: '',
    searchRequested: false,
    outcome: 'updated',
  };
  const unchanged = (reply: string): PlanResponse => ({
    revision: q.revision,
    patch: {},
    reply,
    searchRequested: false,
    outcome: 'unsupported',
    pendingQuestion: q.pendingQuestion,
  });
  const old = q.pendingQuestion?.kind === 'resolve' ? q.pendingQuestion : undefined;
  const pending: NonNullable<typeof old> = old
    ? structuredClone(old)
    : { kind: 'resolve', missing: [] };
  const issues = new Set(pending.missing);
  const obs = observations.parse(await provider(q));
  if (!obs.length)
    return unchanged(
      provider === recorded
        ? 'I couldn’t apply that. Try a recorded example or edit preferences below.'
        : 'Please rephrase or edit preferences below.',
    );
  if (obs.some((x): boolean => x.field === 'action') && obs.length > 1)
    return unchanged('Please change the area separately.');
  if (obs.some((x): boolean => x.field === 'question') && obs.length > 1)
    return unchanged('Please ask about an activity before changing the search.');
  let basis: Basis | undefined;
  let force = false;
  for (const { field, value: v, strength, quote } of obs) {
    if (!q.message.includes(quote)) return unchanged('Please check your preferences.');
    const n = Number(v);
    switch (field) {
      case 'birthday':
      case 'groupActivity':
        d.occasion = field;
        issues.delete('occasion');
        break;
      case 'friends':
        if (d.occasion !== 'birthday' && !obs.some((x): boolean => x.field === 'birthday')) break;
        d.childCount = n + 1;
        notes.push(
          'I’ve counted ' +
            (n + 1) +
            ' children including ' +
            (/daughter/i.test(q.message) ? 'your daughter' : 'the birthday child') +
            '.',
        );
        break;
      case 'children':
        d.childCount = n;
        break;
      case 'adults':
        d.adultCount = n;
        notes.push(n + ' adults attending.');
        break;
      case 'turning':
        d.birthdayChildAge = n;
        break;
      case 'composition':
        notes.push('What does the group enjoy doing together?');
        if (v === 'girls' || v === 'boys' || v === 'mixed') r.groupComposition = v;
        break;
      case 'ages': {
        const ages = v.split(/[-,]/).map(Number);
        d.childAges = v.includes(',') ? ages : { min: defined(ages[0]), max: defined(ages.at(-1)) };
        break;
      }
      case 'date': {
        const date = localDate(v, today);
        if (!date) issues.add('date');
        else {
          d.date = date;
          issues.delete('date');
          notes.push(
            new Intl.DateTimeFormat('en-GB', {
              dateStyle: 'full',
              timeZone: 'Europe/Berlin',
            }).format(new Date(date)) + '.',
          );
        }
        break;
      }
      case 'location': {
        const loc = await lookup(v);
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
          notes.push(
            loc.places.length
              ? 'Choose ' + loc.places.map((p): string => p.label).join(' or ') + '.'
              : 'Use a supported Bonn district, city or ZIP with its default distance.',
          );
          break;
        }
        const p = (r.place = loc.places[0]);
        d.location = { kind: p.kind, placeId: p.placeId };
        d.locationPreference =
          p.kind === 'city'
            ? null
            : (intent ?? (c.location?.placeId === p.placeId ? c.locationPreference : null));
        issues.delete('location');
        delete pending.intent;
        delete pending.places;
        notes.push(p.label + '.');
        break;
      }
      case 'food': {
        if (!foods.includes(v)) return unchanged('Choose a food preference.');
        const f = (d.food ??= {});
        if (['outsideMeals', 'outsideSnacks'].includes(v)) delete f.bringOwnFood;
        if (v !== 'bringOwnFood' || (!f.outsideMeals && !f.outsideSnacks))
          Object.assign(f, {
            [v]: strength === 'preferred' ? (Reflect.get(f, v) ?? strength) : 'important',
          });
        break;
      }
      case 'interest': {
        if (!interests.includes(v) || /\b(no|not|avoid|never|hate)\b/i.test(quote))
          return unchanged('I can’t enforce that exclusion. Review activities below.');
        const prev = d.interests.find((i): boolean => i.value === v);
        if (!prev) d.interests.push({ value: v, strength });
        else if (strength !== 'preferred') prev.strength = strength;
        break;
      }
      case 'description':
        if (strength === 'required' || !normalize(quote).includes(normalize(v)))
          return unchanged('Please choose a supported activity.');
        d.activityDescription = { value: v, strength };
        break;
      case 'adultPlan':
        if (v === 'together' || v === 'someSeparate' || v === 'allSeparate')
          d.adultPlan = { value: v, strength };
        break;
      case 'budget': {
        const [amount, unit] = v.split('@');
        if (!/^\d+([.,]\d{1,2})?$/.test(defined(amount)))
          return unchanged('Please check the amount.');
        pending.amount = Math.round(Number(defined(amount).replace(',', '.')) * 100);
        pending.cap = strength === 'required';
        basis =
          bases.find((x): boolean => x === unit) ??
          (q.pendingQuestion?.kind === 'groupBudget'
            ? 'total'
            : c.budget?.basis === 'flexible'
              ? undefined
              : c.budget?.basis);
        break;
      }
      case 'basis':
        basis = bases.find((x): boolean => x === v);
        break;
      case 'start': {
        if (!/^([01]\d|2[0-3])[0-5]\d$/.test(v)) {
          if (strength === 'required') issues.add('time');
          break;
        }
        const time = v.slice(0, 2) + ':' + v.slice(2);
        d.preferredTime = { value: { earliest: time, latest: time }, strength };
        issues.delete('time');
        break;
      }
      case 'duration':
        d.durationMinutes = { value: { min: n, max: n }, strength };
        break;
      case 'clear':
        if (v === 'interests') {
          d.interests = [];
          break;
        }
        if (foods.includes(v) && d.food) Reflect.deleteProperty(d.food, v);
        else if (interests.includes(v))
          d.interests = d.interests.filter((i): boolean => i.value !== v);
        else if (v === 'budget') {
          d.budget = null;
          delete pending.amount;
          issues.delete('budget');
        } else if (v === 'groupComposition') r.groupComposition = null;
        else if (Object.hasOwn(d, v) && v !== 'interests') {
          Reflect.set(d, v, null);
          if (v === 'location') d.locationPreference = null;
        }
        break;
      case 'question': {
        const [field, reference = ''] = v.split('@');
        if (['cake', 'food', 'price', 'supervision', 'time'].includes(defined(field)))
          r.question = {
            field: field as NonNullable<PlanResponse['question']>['field'],
            reference,
          };
        break;
      }
      case 'action':
        if (v === 'cancel') {
          issues.clear();
          delete pending.amount;
          notes.push('Change cancelled.');
        } else if ((v === 'widen' || v === 'back' || v === 'decline') && q.actions?.includes(v))
          r.action = v;
        else return unchanged('Choose an available area action.');
        break;
      case 'find':
        force = true;
        break;
      default:
        return unchanged('That change isn’t supported. Edit preferences below.');
    }
  }
  if (pending.amount !== undefined) {
    if (basis) {
      d.budget = {
        amountMinor: pending.amount,
        basis,
        strength: pending.cap ? 'required' : 'preferred',
      };
      delete pending.amount;
      issues.delete('budget');
    } else {
      if (pending.cap) issues.add('budget');
      notes.push('For everyone, per child, or per person?');
    }
  }
  if (d.occasion === 'groupActivity' && d.birthdayChildAge != null) d.birthdayChildAge = null;
  if (
    d.birthdayChildAge != null &&
    d.childAges &&
    obs.some((x): boolean => x.field === 'ages') &&
    /friends (?:are|aged)|guests (?:are|aged)/i.test(q.message)
  ) {
    const age = d.birthdayChildAge;
    if (Array.isArray(d.childAges)) d.childAges.unshift(age);
    else d.childAges = { min: Math.min(d.childAges.min, age), max: Math.max(d.childAges.max, age) };
  }
  if (d.birthdayChildAge != null && d.childAges) {
    const ages = d.childAges,
      age = d.birthdayChildAge;
    if (Array.isArray(ages) ? !ages.includes(age) : age < ages.min || age > ages.max) {
      notes.push('Do the ages include the birthday child? Check Children and ages.');
      d.childAges = null;
    }
  }
  if (d.food && !Object.keys(d.food).length) d.food = null;
  const parsed = eventDraft.safeParse(d);
  if (!parsed.success) return unchanged('Check the child count, ages and preferences together.');
  for (const k of Object.keys(parsed.data) as (keyof EventDraft)[]) {
    if (JSON.stringify(parsed.data[k]) !== JSON.stringify(c[k]))
      Object.assign(r.patch, { [k]: parsed.data[k] });
  }
  const missing = (['occasion', 'location', 'date'] as const).filter((k): boolean => !d[k]);
  if (missing.length)
    notes.push(
      missing.join() === 'location,date'
        ? 'Where and when would you like to celebrate?'
        : 'Please choose ' +
            missing
              .map((k): 'date' | 'occasion' | 'area' => (k === 'location' ? 'area' : k))
              .join(' and ') +
            '.',
    );
  if (issues.has('date') && d.date) notes.push('Please choose one valid date.');
  if (issues.has('time')) notes.push('Which start time is required?');
  if (issues.size || pending.amount !== undefined) {
    if (!q.conversationVersion) return unchanged(notes.join(' '));
    pending.missing = [...issues];
    r.pendingQuestion = pending;
  } else if (missing.length)
    r.pendingQuestion = { kind: 'essentials', missing, resumeSearch: true };
  if (r.pendingQuestion) r.outcome = 'clarification';
  r.searchRequested = !missing.length && !issues.size && (force || !!Object.keys(r.patch).length);
  r.reply = notes.join(' ') || (r.question || r.action ? '' : 'Preferences updated.');
  if (
    !q.conversationVersion &&
    (r.question ||
      r.action ||
      r.groupComposition !== undefined ||
      Object.keys(r.patch).some((k): boolean =>
        [
          'birthdayChildAge',
          'preferredTime',
          'durationMinutes',
          'adultPlan',
          'activityDescription',
        ].includes(k),
      ))
  )
    return unchanged('Use preferences to make that change.');
  return r;
}
