import { type EventDraft, eventDraft, interests } from '@happykid/shared/criteria';
import { defined } from '@happykid/shared/defined';
import type { PlaceResolution, SearchLocation } from '@happykid/shared/geography';
import {
  comparisonIntent,
  type PlanningIssue,
  type PlanRequest,
  type PlanResponse,
} from '@happykid/shared/planning';

import { dateRefinement } from './planning/calendar.js';
import {
  correctInterest,
  editStrength,
  excluded,
  offerQuestion,
  permitsEdit,
  questionReference,
} from './planning/intent.js';
import { evidence } from './planning/language.js';
import {
  containsQuote,
  type Interpreter,
  normalize,
  type Observation,
  observations,
  recorded,
  recordedLikes,
  type RejectionReason,
} from './planning/recordings.js';
import { attendanceNote, attendanceTotal, inferSuggestions } from './planning/suggestions.js';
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
const bases = ['total', 'perChild', 'perParticipant'] as const;
type Basis = (typeof bases)[number];
const prompts: Record<Observation['field'], string> = {
  birthday: 'Is this a birthday or a group activity?',
  groupActivity: 'Is this a birthday or a group activity?',
  children: 'How many children will attend in total?',
  adults: 'How many adults will attend?',
  turning: 'How old will the birthday child be?',
  ages: 'What ages should I use for the whole group?',
  location: 'Which city, district or ZIP should I use?',
  date: 'Which exact date should I use?',
  budget: 'What budget should I use, and is it for everyone or per person?',
  basis: 'Is the amount for everyone, per child or per person?',
  start: 'What start time should I use?',
  duration: 'How long should the activity last?',
  interest: 'What activity would the children enjoy?',
  description: 'What activity would the children enjoy?',
  composition: 'What does the group enjoy doing together?',
  food: 'You can review food options in preferences.',
  adultPlan: 'Should adults stay with the children or spend time separately?',
  clear: 'Which preference should I remove?',
  action: 'How would you like to change the event location?',
  find: 'Would you like to search now?',
  compare: 'Which activities would you like to compare?',
  question: 'Which activity and detail do you mean?',
  unsupported: 'Which preference would you like to change?',
};
const blockers: Partial<Record<Observation['field'], PlanningIssue>> = {
  birthday: 'occasion',
  groupActivity: 'occasion',
  location: 'location',
  date: 'date',
  budget: 'budget',
  basis: 'budget',
  start: 'time',
  duration: 'duration',
  interest: 'activities',
  description: 'activities',
  adultPlan: 'adults',
};
/**
 * Apply supported observations to a planner draft.
 *
 * @param q - Current planner request.
 * @param lookup - Destination resolver.
 * @param provider - Provider for this operation.
 * @param today - Local reference date.
 * @param report - Log only the affected field and a bounded validation reason.
 * @returns Sparse edits and the next search decision.
 */
export async function interpret(
  q: PlanRequest,
  lookup: (query: string, widerThan?: SearchLocation) => Promise<PlaceResolution>,
  provider: Interpreter = recorded,
  today = '2027-04-01',
  report?: (field: Observation['field'], reason: RejectionReason) => void,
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
  const questions = new Set<string>();
  const rejected = new Set<PlanningIssue>();
  const suggestions = q.conversationVersion
    ? inferSuggestions(q.message, today, c.occasion === 'groupActivity')
    : {};
  const proposed = (field: Observation['field']): boolean =>
    field === 'date'
      ? !!suggestions.date
      : field === 'children'
        ? suggestions.childCount != null
        : field === 'ages'
          ? !!suggestions.childAges
          : field === 'adults' && suggestions.adultCount != null;
  // Context can be echoed by the model with an invented quote or the entire new message.
  // Keep the rejection in diagnostics, but only ask about facts the parent actually raised.
  const message = normalize(q.message);
  const correction = correctInterest(q.message, c.interests);
  if (correction === null)
    return unchanged('Please name one saved interest and make one change at a time.');
  if (correction) d.interests = correction;
  const dateEdit = q.conversationVersion ? dateRefinement(message, c.date, today) : undefined;
  if (dateEdit) delete suggestions.date;
  // The provider may quote just the value. Check the original turn for a tentative
  // question after a conversational lead-in, without matching words inside a title.
  const clauses = message.split(
    /(?:[?;!] |\. (?=[^\d])|, (?:and |und )?|\b(?:but|aber) |\b(?:and|und) (?=(?:please|bitte|change|set|make|can|could|does|is|dürfen|ist|maybe|perhaps|vielleicht|we have|wir sind)\b))/,
  );
  const uncertain = (part: string): boolean =>
    /\b(?:maybe|perhaps|possibly|what if|how about|what about|was wäre wenn|wie wäre es|wäre .+ möglich)\b/.test(
      evidence(part.replace(/["“][^"”]+["”]/g, '')),
    );
  const tentative = dateEdit?.confirm || clauses.some(uncertain);
  // A comma can join parts of one proposal ("Maybe Bonn, 24 April"). Only
  // split clear statements with independently quoted evidence.
  const independent = message.split(
    /[;!?] |\. (?=[^\d])|(?:, )?\b(?:but|aber) |,? (?:and|und) (?=(?:maybe|perhaps|vielleicht|please|bitte)\b)/,
  );
  const definite = (edit: Observation): boolean =>
    independent.length > 1 &&
    independent.some((part): boolean => !uncertain(part) && containsQuote(part, edit.quote)) &&
    !independent.some((part): boolean => uncertain(part) && containsQuote(part, edit.quote));
  // A named destination and a widen action can describe the same request.
  const namedExpansion = q.message
    .trim()
    .match(
      /^(?:(?:maybe|perhaps|possibly|please|bitte|vielleicht) )?(?:(?:widen|expand|broaden) (?:(?:the |our )?search )?to (?:the whole of |all of |the whole )?|(?:suche (?:erweitern )?auf |erweitere die suche auf |suche in ganz )(?:ganz )?)([\p{L}\d -]+?)(?: erweitern)?[.?!]*$/iu,
    )?.[1];
  const destination =
    namedExpansion &&
    !/\b(and|und|oder|or|but|aber|nicht|not|für|for|with|mit|am|on)\b/i.test(namedExpansion)
      ? namedExpansion
      : undefined;

  const unrelated = (field: Observation['field']): boolean => {
    switch (field) {
      case 'birthday':
      case 'groupActivity':
        return (
          !!c.occasion &&
          !/\b(birthday|b[ -]?day|turns|turning|occasion|group activity|party|celebration)\b/.test(
            message,
          )
        );
      case 'adults':
        return (
          c.adultCount !== null &&
          !/\d|\b(adults?|parents?|supervisors?|grown[- ]?ups?)\b/.test(evidence(message))
        );
      case 'children':
        return (
          c.childCount !== null &&
          !/\d|\b(child|children|kids?|friends?|guests?|classmates?|siblings?|girls?|boys?|total|instead|more|fewer)\b/.test(
            evidence(message),
          )
        );
      case 'date':
        return (
          (!!c.date || !!q.reviewingDate) &&
          !/\d|\b(date|when|today|tomorrow|weekend|week|month|day|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next|later|earlier|reschedule|instead)\b/.test(
            message,
          )
        );
      default:
        return false;
    }
  };
  const reject = (edit: Observation, reason: RejectionReason): void => {
    report?.(edit.field, reason);
    if (proposed(edit.field) || (reason !== 'conflicting_values' && unrelated(edit.field))) return;
    if (excluded(edit, message)) {
      questions.add('I cannot enforce that exclusion. Please check with the venue.');
      return;
    }
    questions.add(
      edit.field === 'action'
        ? 'I kept your current plan and pending changes.'
        : prompts[edit.field],
    );
    const key = blockers[edit.field];
    if (
      key &&
      (['occasion', 'date', 'location'].includes(key) ||
        edit.strength === 'required' ||
        (key === 'budget' && pending.cap))
    )
      rejected.add(key);
  };
  // Keep the quick path for presets. Let live interpretation separate compound wishes.
  const list = q.message
    .trim()
    .replace(/[.!]+$/, '')
    .match(
      /^(?:she|he|they|the kids|the children|my daughter|my son) (?:likes?|loves?) (.+)$/i,
    )?.[1];
  const listEdits = list ? recordedLikes(list) : [];
  if (provider === recorded && list && !listEdits.length)
    return unchanged(
      'Please enter interests and event details separately. Put names containing “and” in quotes.',
    );
  const onlyPresets = listEdits.every(
    (edit): boolean => edit.field === 'interest' && interests.includes(normalize(edit.value)),
  );
  const directEdits =
    listEdits.length && (provider === recorded || onlyPresets) ? listEdits : undefined;
  const problemSolving = /\b(?:solv(?:e|ing) problems|problem[- ]solving)\b/i;
  const extracted = observations.parse(
    correction
      ? []
      : dateEdit
        ? [{ field: 'date', value: dateEdit.value, quote: q.message, strength: 'preferred' }]
        : destination
          ? [{ field: 'location', value: destination, quote: q.message, strength: 'preferred' }]
          : (directEdits ?? (await provider(q, reject, today))),
  );
  const questionClause = clauses.find((part): boolean => !!offerQuestion(evidence(part)));
  const fact = questionClause && offerQuestion(evidence(questionClause));
  let edits = extracted;
  if (
    fact &&
    q.conversationVersion &&
    provider !== recorded &&
    !extracted.some((edit): boolean => edit.field === 'compare')
  ) {
    const asked = extracted.find((edit): boolean => edit.field === 'question');
    const reference = asked?.value.split('@')[1];
    const ordinal = questionReference(questionClause);
    r.question = {
      field: fact,
      reference:
        ordinal !== null &&
        reference &&
        reference.length <= 120 &&
        containsQuote(questionClause, reference)
          ? reference
          : (ordinal ?? ''),
    };
    // Only keep edits independently evidenced outside the factual question.
    edits = extracted.filter(
      (edit): boolean =>
        edit.field !== 'question' &&
        clauses.some(
          (part): boolean =>
            part !== questionClause &&
            !offerQuestion(evidence(part)) &&
            containsQuote(part, edit.quote),
        ),
    );
    if (!edits.length) return { ...r, pendingQuestion: q.pendingQuestion };
  }
  const access =
    /\b(?:(?:wheelchair|step[- ]free) (?:access|accessible|entry)|barrierefrei\w*|rollstuhl\w*)\b/.test(
      message,
    );
  if (access) {
    questions.add('I cannot verify wheelchair access. Please check with the venue.');
    if (/\b(?:must|need|required|require|essential|only)\b/.test(evidence(message)))
      rejected.add('activities');
  }
  const candidates = edits
    .map((edit): Observation => {
      if (edit.field === 'location')
        return { ...edit, value: edit.value.replace(/^(?:the whole of|all of|the whole)\s+/i, '') };
      if (edit.field === 'interest' || edit.field === 'description') {
        const value = normalize(edit.value);
        if (interests.includes(value) && containsQuote(edit.quote, value))
          return { ...edit, field: 'interest', value };
      }
      if (
        (edit.field === 'description' || edit.field === 'interest') &&
        problemSolving.test(edit.value) &&
        problemSolving.test(edit.quote) &&
        !/\b(?:not|no|never|avoid|hate|dont|doesnt)\b/.test(evidence(message))
      ) {
        return { ...edit, field: 'interest', value: 'puzzles' };
      }
      if (edit.field === 'interest') return { ...edit, value: edit.value.trim() };
      return edit;
    })
    .filter((edit): boolean => {
      if (proposed(edit.field)) return false;
      if (!containsQuote(q.message, edit.quote)) {
        reject(edit, 'quote_mismatch');
        return false;
      }
      const { field, value } = edit;
      if (
        access &&
        (field === 'unsupported' ||
          ((field === 'interest' || field === 'description') &&
            /wheelchair|step[- ]free/i.test(value)))
      )
        return false;
      if (
        field === 'unsupported' &&
        /\b(invited|confirmed|children|kids)\b/.test(evidence(normalize(edit.quote))) &&
        edit.strength !== 'required'
      ) {
        questions.add(prompts.children);
        return false;
      }
      if (excluded(edit, message)) {
        reject(edit, 'unsupported_value');
        return false;
      }
      if (
        provider === recorded &&
        field === 'children' &&
        /\b(?:friends?|classmates?)\b/.test(evidence(message))
      ) {
        const birthday =
          extracted.some((item): boolean => item.field === 'birthday') || c.occasion === 'birthday';
        const count = attendanceTotal(message, birthday);
        if (count !== undefined && count !== Number(value)) {
          questions.add(prompts.children);
          return false;
        }
      }
      if (provider === recorded && field !== 'action' && field !== 'find') return true;
      if (!permitsEdit(edit, message)) {
        if (field === 'location') {
          report?.(field, 'unverified_intent');
          questions.add('Which city, district or ZIP is the event in?');
          return false;
        }
        reject(edit, 'unverified_intent');
        return false;
      }
      if (field === 'unsupported') {
        questions.add('I cannot verify that condition. Please check with the venue.');
        if (
          edit.strength === 'required' &&
          !/\b(food|cake|catering|snacks?|drinks?|meals?)\b/.test(evidence(normalize(edit.quote)))
        )
          rejected.add('activities');
        return false;
      }
      if (
        (field === 'food' && !foods.includes(value)) ||
        (field === 'interest' &&
          (/\b(no|not|avoid|never|hate|dont|doesnt)\b/.test(normalize(edit.quote)) ||
            (!containsQuote(edit.quote, value) &&
              !(value === 'puzzles' && problemSolving.test(edit.quote))))) ||
        (field === 'description' &&
          (edit.strength === 'required' || !containsQuote(edit.quote, value))) ||
        (field === 'ages' &&
          value.includes('-') &&
          Number(value.split('-')[0]) > Number(value.split('-')[1]))
      ) {
        reject(edit, 'unsupported_value');
        return false;
      }
      return true;
    });
  // Two different values for a single field need clarification, regardless of model order.
  const slot = (edit: Observation): string => {
    if (edit.field === 'birthday' || edit.field === 'groupActivity') return 'occasion';
    return edit.field;
  };
  const namedLocation = candidates.some((edit): boolean => edit.field === 'location');
  // A proposal needs the catalog label and ID. A committed widen uses the current search response.
  let widerPlace: PlaceResolution | undefined;
  if (
    tentative &&
    q.conversationVersion &&
    !namedLocation &&
    candidates.some((edit): boolean => edit.field === 'action' && edit.value === 'widen')
  ) {
    if (!q.actions?.includes('widen') || !c.location || c.locationPreference === 'required')
      return unchanged(prompts.location);
    widerPlace = await lookup('', c.location);
    if (widerPlace.status !== 'resolved' || widerPlace.places[0].kind !== 'city')
      return unchanged(prompts.location);
    for (const edit of candidates) {
      if (edit.field === 'action' && edit.value === 'widen') {
        edit.field = 'location';
        edit.value = widerPlace.places[0].label;
        edit.strength = 'preferred';
      }
    }
  }
  const obs = candidates.filter((edit, index): boolean => {
    if (namedLocation && edit.field === 'action' && edit.value === 'widen') return false;
    if (provider === recorded || ['food', 'interest', 'clear'].includes(edit.field)) return true;
    const peers = candidates.filter((other): boolean => slot(other) === slot(edit));
    if (peers.length === 1) return true;
    if (
      peers.some(
        (other): boolean =>
          other.value !== edit.value ||
          other.field !== edit.field ||
          other.strength !== edit.strength,
      )
    ) {
      reject(edit, 'conflicting_values');
      return false;
    }
    return candidates.indexOf(defined(peers[0])) === index;
  });
  if (!obs.length && questions.size && !rejected.size && !Object.keys(suggestions).length)
    return { ...unchanged([...questions].join(' ')), outcome: 'clarification' };
  if (!correction && !obs.length && !questions.size && !Object.keys(suggestions).length)
    return unchanged(
      provider === recorded
        ? 'I couldn’t apply that. Try a recorded example or edit preferences below.'
        : 'Please rephrase or edit preferences below.',
    );
  const comparison = obs.find((o): boolean => o.field === 'compare');
  if (comparison && obs.length === 1) {
    if (!q.conversationVersion || !q.hasCurrentResults)
      return unchanged('Compare activities once the current results are ready.');
    const [focus, ...references] = comparison.value.split('@');
    const intent = comparisonIntent.safeParse({ focus, references });
    if (
      !intent.success ||
      questions.size ||
      !references.every((ref): boolean => containsQuote(comparison.quote, ref)) ||
      !/\b(compare|comparison|difference|which|cheaper|better|versus|vs)\b/.test(
        evidence(normalize(comparison.quote)),
      )
    )
      return unchanged(prompts.compare);
    return { ...r, comparison: intent.data, pendingQuestion: q.pendingQuestion };
  }
  let basis: Basis | undefined;
  let force = false;
  for (const edit of obs) {
    const { field, value: v, quote } = edit;
    const strength = editStrength(c, edit);
    if (
      field === 'action' &&
      v === 'widen' &&
      (issues.size ||
        rejected.size ||
        questions.size ||
        !q.actions?.includes('widen') ||
        c.locationPreference === 'required')
    )
      return unchanged('Please resolve the current requirements before widening the search.');
    if (field === 'compare') {
      questions.add('Please compare the activities again after updating your preferences.');
      continue;
    }
    if (field === 'action' && v === 'widen') {
      r.action = 'widen';
      continue;
    }
    // Actions and references belong to the previous result set.
    if ((field === 'action' || field === 'question') && (obs.length > 1 || questions.size)) {
      questions.add(
        field === 'action'
          ? 'Which event location would you like to use?'
          : 'Please ask about the activity again using its title.',
      );
      continue;
    }
    const n = Number(v);
    switch (field) {
      case 'birthday':
      case 'groupActivity':
        d.occasion = field;
        issues.delete('occasion');
        break;
      case 'children':
        d.childCount = n;
        if (
          (d.occasion === 'birthday' || obs.some((x): boolean => x.field === 'birthday')) &&
          !obs.some((x): boolean => x.field === 'groupActivity')
        ) {
          const note = attendanceNote(q.message, n);
          if (note) notes.push(note);
        }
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
        const calendar = dateEdit ?? dateRefinement(normalize(v), c.date, today);
        const date = localDate(calendar?.value ?? v, today);
        if (!date) {
          if (provider === recorded) issues.add('date');
          else reject(edit, 'unsupported_value');
        } else {
          issues.delete('date');
          if (date !== c.date && ((tentative && !definite(edit)) || calendar?.confirm)) {
            suggestions.date = date;
            break;
          }
          d.date = date;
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
        const loc = widerPlace ?? (await lookup(v));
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
        if (/\b(no|not|avoid|never|hate|dont|doesnt)\b/.test(normalize(quote)))
          return unchanged('I can’t enforce that exclusion. Review activities below.');
        const prev = d.interests.find((i): boolean => normalize(i.value) === normalize(v));
        if (!prev) d.interests.push({ value: v, strength });
        else if (strength !== 'preferred' || prev.strength === 'required') prev.strength = strength;
        break;
      }
      case 'description':
        if (strength === 'required' || !containsQuote(quote, v))
          return unchanged('Please choose a supported activity.');
        d.activityDescription = { value: v, strength };
        break;
      case 'adultPlan':
        if (v === 'together' || v === 'someSeparate' || v === 'allSeparate') {
          d.adultPlan = { value: v, strength };
          issues.delete('adults');
        }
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
        issues.delete('duration');
        break;
      case 'clear': {
        const name = v.replace(/^interest:/i, '');
        const specificInterest =
          !Object.hasOwn(d, v) && !foods.includes(v) && v !== 'groupComposition';
        if (name !== v || specificInterest) {
          if (!containsQuote(quote, name)) return unchanged('Which interest should I remove?');
          d.interests = d.interests.filter((i): boolean => normalize(i.value) !== normalize(name));
          break;
        }
        if (v === 'interests') {
          d.interests = [];
          break;
        }
        if (foods.includes(v) && d.food) Reflect.deleteProperty(d.food, v);
        else if (v === 'budget') {
          d.budget = null;
          delete pending.amount;
          issues.delete('budget');
          delete pending.cap;
        } else if (v === 'groupComposition') r.groupComposition = null;
        else if (Object.hasOwn(d, v) && v !== 'interests') {
          Reflect.set(d, v, null);
          if (v === 'location') d.locationPreference = null;
        }
        break;
      }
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
          if (!q.pendingQuestion || q.pendingQuestion.kind === 'essentials')
            return unchanged('There is no pending change to cancel.');
          if (issues.size + Number(pending.amount !== undefined && !issues.has('budget')) > 1)
            return unchanged('Which pending change should I cancel? Choose it below.');
          issues.clear();
          delete pending.amount;
          delete pending.cap;
          notes.push(
            q.pendingQuestion.kind === 'resolve' && q.pendingQuestion.missing.includes('activities')
              ? 'Change cancelled. Activity requirements remain unverified. Please check with the venue.'
              : 'Change cancelled.',
          );
        } else if ((v === 'back' || v === 'decline') && q.actions?.includes(v)) r.action = v;
        else return unchanged('Choose an available event location.');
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
      delete pending.cap;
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
      if (!suggestions.childAges)
        notes.push('Do the ages include the birthday child? Check Children and ages.');
      d.childAges = null;
    }
  }
  if (d.food && !Object.keys(d.food).length) d.food = null;
  if (
    provider !== recorded &&
    Array.isArray(d.childAges) &&
    d.childCount !== null &&
    d.childAges.length !== d.childCount
  ) {
    // An incomplete list of ages must not undo an independently supported headcount.
    d.childAges =
      Array.isArray(c.childAges) && c.childAges.length !== d.childCount ? null : c.childAges;
    questions.add('What ages should I use for the whole group?');
    report?.('ages', 'conflicting_values');
  }
  // Keep the current search active during a date-only proposal. For a compound
  // edit, use the estimate table so unrelated questions survive confirmation.
  const replacingDate =
    c.date &&
    suggestions.date &&
    Object.keys(suggestions).length === 1 &&
    obs.every((edit): boolean => edit.field === 'date') &&
    !questions.size &&
    !issues.size &&
    pending.amount === undefined;
  if (replacingDate) {
    return {
      ...r,
      proposal: { date: suggestions.date },
      outcome: 'clarification',
      reply: 'Does this date work for you?',
    };
  }
  if (Object.keys(suggestions).length) {
    r.suggestions = suggestions;
    if (suggestions.childCount != null && d.occasion !== 'groupActivity') {
      const note = attendanceNote(q.message, suggestions.childCount);
      if (note) notes.push(note);
    }
    if (suggestions.date) issues.delete('date');
  }
  const parsed = eventDraft.safeParse(d);
  if (!parsed.success) return unchanged('Check the child count, ages and preferences together.');
  for (const k of Object.keys(parsed.data) as (keyof EventDraft)[]) {
    if (JSON.stringify(parsed.data[k]) !== JSON.stringify(c[k]))
      Object.assign(r.patch, { [k]: parsed.data[k] });
  }
  if (q.conversationVersion && tentative && Object.keys(r.patch).length) {
    // Don't commit the usable half of an incomplete tentative request.
    if (issues.size || rejected.size || questions.size || r.action || pending.amount !== undefined)
      return unchanged(
        questions.size
          ? [...questions].join(' ')
          : issues.has('date')
            ? 'Please give one valid date and location together.'
            : 'Please resolve open questions or try one change at a time.',
      );
    // Linked changes stay atomic. Separately stated facts can be committed now.
    const proposal = { ...r.patch, ...r.suggestions };
    if (!eventDraft.safeParse({ ...c, ...proposal }).success)
      return unchanged('Check the child count, ages and preferences together.');
    const patch: PlanResponse['patch'] = {};
    const direct: Partial<Record<Observation['field'], keyof EventDraft>> = {
      children: 'childCount',
      adults: 'adultCount',
      ages: 'childAges',
      turning: 'birthdayChildAge',
      date: 'date',
      start: 'preferredTime',
      duration: 'durationMinutes',
      budget: 'budget',
      adultPlan: 'adultPlan',
      location: 'location',
      interest: 'interests',
      description: 'activityDescription',
      food: 'food',
    };
    for (const edit of obs) {
      const key = direct[edit.field];
      if (!key || !Object.hasOwn(r.patch, key) || !definite(edit)) continue;
      if (
        obs.some(
          (other): boolean =>
            other.field === 'clear' || (direct[other.field] === key && !definite(other)),
        )
      )
        continue;
      Object.assign(patch, { [key]: r.patch[key] });
      delete proposal[key];
      if (key === 'location' && r.patch.locationPreference !== undefined) {
        patch.locationPreference = r.patch.locationPreference;
        delete proposal.locationPreference;
      }
    }
    if (!eventDraft.safeParse({ ...c, ...patch }).success)
      return unchanged('Please confirm the changes together.');
    const committed = { ...c, ...patch };
    const searchRequested = !!(
      Object.keys(patch).length &&
      committed.location &&
      committed.date &&
      committed.occasion &&
      !q.reviewingDate
    );
    delete r.suggestions;
    if (!Object.keys(proposal).length)
      return { ...r, patch, searchRequested, reply: 'Preferences updated.' };
    return {
      ...r,
      proposal,
      patch,
      searchRequested,
      outcome: 'clarification',
      reply: 'Please check the proposed change before I update your search.',
    };
  }
  for (const key of rejected) issues.add(key);
  const reviewingDate = !!suggestions.date || (q.reviewingDate && !d.date);
  const missing = (['occasion', 'location', 'date'] as const).filter(
    (k): boolean => !d[k] && !rejected.has(k) && !(k === 'date' && reviewingDate),
  );
  if (missing.join() === 'location,date') {
    notes.push('Where and when would you like to celebrate?');
  } else {
    const other = missing.filter((key): boolean => key !== 'location');
    if (other.length) notes.push('Please choose ' + other.join(' and ') + '.');
    if (missing.includes('location') && !issues.has('location'))
      notes.push('Please select the city, district or ZIP for event location.');
  }
  if (!suggestions.date && issues.has('date') && d.date && !rejected.has('date'))
    notes.push('Please choose one valid date.');
  if (issues.has('time') && !rejected.has('time')) notes.push('Which start time is required?');
  notes.push(...questions);
  if (issues.size || pending.amount !== undefined) {
    if (!q.conversationVersion) return unchanged(notes.join(' '));
    pending.missing = [...issues];
    r.pendingQuestion = pending;
  } else if (
    q.pendingQuestion?.kind === 'groupBudget' &&
    !obs.some(
      (edit): boolean =>
        edit.field === 'budget' ||
        (edit.field === 'clear' && edit.value === 'budget') ||
        edit.field === 'action',
    )
  )
    r.pendingQuestion = q.pendingQuestion;
  else if (missing.length) r.pendingQuestion = { kind: 'essentials', missing, resumeSearch: true };
  if (r.suggestions || r.pendingQuestion || questions.size) r.outcome = 'clarification';
  r.searchRequested =
    !reviewingDate && !missing.length && !issues.size && (force || !!Object.keys(r.patch).length);
  r.reply =
    notes.join(' ') ||
    (r.suggestions ? 'Please check my estimates.' : '') ||
    (r.question || r.action ? '' : 'Preferences updated.');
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
