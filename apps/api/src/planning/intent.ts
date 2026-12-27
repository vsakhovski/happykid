import type { EventDraft, Strength } from '@happykid/shared/criteria';
import { type PlanResponse, positionOf } from '@happykid/shared/planning';

import { evidence } from './language.js';
import { containsQuote, normalize, type Observation, recordedLikes } from './recordings.js';

/**
 * Resolve a standalone interest correction against the submitted draft in badge order.
 * @param message - Original parent wording.
 * @param saved - Ordered interests in the current revision.
 * @returns Updated list, null for an unsafe correction, or undefined for other turns.
 */
export function correctInterest(
  message: string,
  saved: EventDraft['interests'],
): EventDraft['interests'] | null | undefined {
  const text = message.trim().replace(/[.!]+$/, '');
  const replace = text.match(
    /^(?:please |bitte )?(?:replace|ersetze|tausche) (.+?) (?:with|by|durch|mit|gegen) (.+)$/i,
  );
  const remove = text.match(/^(?:please |bitte )?(?:remove|drop|entferne|lösche|streiche) (.+)$/i);
  const target = replace?.[1] ?? remove?.[1];
  if (!target) return;
  const ordinal =
    target.match(/^(?:(?:the|my|our|das|mein|unser) )?(\S+) (?:interest|interesse|hobby)$/i)?.[1] ??
    target.match(/^(?:interest|interesse|hobby) (?:number |nummer )?(\S+)$/i)?.[1];
  if (!ordinal && !replace) return;
  const position = ordinal ? positionOf(ordinal) : undefined;
  const named = saved.filter((item): boolean => normalize(item.value) === normalize(target));
  if (!ordinal && !named.length && !/\b(?:interest|interesse|hobby)\b/i.test(target)) return;
  if (ordinal ? !position || named.length : named.length !== 1) return null;
  const index = position ? position - 1 : saved.findIndex((item): boolean => item === named[0]);
  const previous = saved[index];
  if (!previous) return null;
  const next = saved.slice();
  if (!replace) {
    next.splice(index, 1);
    return next;
  }
  const raw = replace[2] ?? '';
  const [item, ...extra] = recordedLikes(raw);
  if (
    item?.field !== 'interest' ||
    extra.length ||
    !item.value ||
    /\b(?:und|oder|aber|nicht|kein\w*|maybe|perhaps|vielleicht|change|remove|widen|bitte|instead|also|or|please|for|tomorrow|kinder[n]?|erwachsene[n]?|morgen|budget|datum|suche|erweitern|muss|nur)\b/i.test(
      raw,
    ) ||
    saved.some((other): boolean => normalize(other.value) === normalize(item.value))
  )
    return null;
  next[index] = { ...previous, value: item.value };
  return next;
}

const foodTerms: Record<string, RegExp> = {
  bringOwnFood:
    /\b(?:own food|outside food|food bring|bring (?:some |our |the )?food|food from home)\b/,
  outsideCake: /\bcakes?\b/,
  outsideMeals: /\b(meals?|lunch|dinner|pizza)\b/,
  outsideSnacks: /\bsnacks?\b/,
  outsideDrinks: /\b(drinks?|beverages?)\b/,
  catering: /\b(cater\w*|on[- ]site food|food (?:provided|available)|provide[sd]? (?:the )?food)\b/,
};
const targets: Record<string, RegExp> = {
  ...foodTerms,
  budget: /\b(budget|spending|price|cost|cap)\b/,
  location: /\b(location|district|city|area|zip|destination)\b/,
  locationPreference: /\b(restriction|requirement|only|limit|location preference)\b/,
  date: /\b(date|day)\b/,
  occasion: /\b(occasion|event type|birthday)\b/,
  childCount: /\b(children|kids|child count|headcount)\b/,
  childAges: /\b(?:ages|age range)\b/,
  birthdayChildAge: /\b(?:birthday.*age|turning)\b/,
  adultCount: /\b(adults|parents|adult count)\b/,
  adultPlan: /\badult (plan|activity|arrangement)\b/,
  preferredTime: /\b(start|time)\b/,
  durationMinutes: /\b(duration|length)\b/,
  activityDescription: /\b(description|experience)\b/,
  groupComposition: /\b(composition|gender|group context)\b/,
  interests: /^\s*(?:all )?(?:my |the |our )?(?:interests|hobbies)\s*$/,
  food: /^\s*(?:all )?(?:my |the |our )?food(?: preferences| wishes)?\s*$/,
};

function clearTarget(value: string, text: string): boolean {
  if (value.startsWith('interest:')) return containsQuote(text, value.slice(9));
  if (!Object.hasOwn(targets, value) || !targets[value]?.test(text)) return false;
  const restriction =
    /\b(location|district|area|city|zip)\b/.test(text) && targets.locationPreference?.test(text);
  if (value === 'locationPreference') return !!restriction;
  if (value === 'location') return !restriction;
  if (value === 'budget' && restriction && !/\b(budget|price|spending)\b/.test(text)) return false;
  if (value === 'occasion' && /\bage\b/.test(text)) return false;

  return true;
}

/**
 * Check the operation and its target independently of model classification.
 * @param edit - Quoted observation.
 * @param message - Normalized full turn, including any omitted negation.
 * @returns Whether the evidence permits applying this observation.
 */
export function permitsEdit(edit: Observation, message: string): boolean {
  const original = normalize(edit.quote);
  const text = evidence(original);
  const rawMessage = message;
  message = evidence(message);
  const { field, value } = edit;
  if (field === 'clear') {
    if (/\b(?:dont|do not|never|cannot|cant)\s+(?:remove|clear|forget|drop|cancel)\b/.test(message))
      return false;
    if (/\b(?:nicht|niemals|kein\w*)\b/.test(rawMessage)) return false;
    const german = original.match(
      /^(?:bitte )?(?:entferne|lösche|streiche) (.+)$|^(.+?) (?:bitte )?(?:entfernen|löschen|streichen)$/,
    );
    if (german) {
      const target =
        (german[1] ?? german[2] ?? '').split(/\b(?:aber|behalten|behalte|stattdessen)\b|[.;]/)[0] ??
        '';
      return clearTarget(value, value.startsWith('interest:') ? target : evidence(target));
    }
    const removal = (value.startsWith('interest:') ? original : text).match(
      /\b(?:remove|clear|forget|drop|without|cancel|instead of|no longer (?:need|want)|dont (?:need|want))\b(.+)/,
    );
    const target = removal?.[1]?.split(/\b(?:but|keep|retain|leave|add|preserve)\b|[.;]/)[0];
    return !!target && clearTarget(value, target);
  }
  if (field === 'action' || field === 'find') {
    if (field === 'find' && value !== '') return false;
    if (value === 'decline' && /^(?:no|no thanks|no danke)$/.test(message)) return true;
    if (
      /\b(?:dont|do not|never|not|avoid|no(?! (?:adults?|children|kids?)\b)|what happens|what would happen|should we|why|would there|how many|was passiert|sollen wir|warum)\b/.test(
        message,
      )
    )
      return false;
    if (
      value !== 'widen' &&
      /\b(?:what if|what about|was wäre|maybe|perhaps|possibly)\b/.test(message)
    )
      return false;
    if (field === 'action' && value !== 'widen') {
      if (value === 'cancel')
        return (
          /\b(?:cancel|withdraw|forget)\b/.test(text) &&
          /^(?:please )?(?:cancel|withdraw|forget)(?: (?:it|that|this|the|my|pending|previous|last|change|request|please))*$/.test(
            message,
          )
        );
      if (value === 'back')
        return (
          /\b(?:back|return|previous)\b/.test(text) &&
          /^(?:(?:please|lets|can we|could we|go|take us|bring us) )*(?:back|return|previous (?:location|area|search))\b/.test(
            message,
          )
        );
      return (
        value === 'decline' &&
        /\b(?:keep|stay)\b/.test(text) &&
        !/\b(?:budget|time|date|children|adults|interests|food)\b/.test(message)
      );
    }
  }
  if (field === 'find')
    return (
      /\b(?:find|search|show|look|suggest|recommend)\b/.test(text) &&
      !/\b(?:dont|do not|never)\b/.test(message)
    );
  if (field === 'food') {
    const term = Object.hasOwn(foodTerms, value) ? foodTerms[value] : undefined;
    if (!term?.test(text)) return false;
    // A provider can quote just the item and leave out the parent's negation.
    return !message
      .split(/[,;.!?]|\b(?:and|but|aber)\b/)
      .some(
        (part): boolean => term.test(part) && /\b(?:no|never|avoid|dont|not|without)\b/.test(part),
      );
  }
  if (field === 'location' || (field === 'action' && value === 'widen')) {
    if (
      /\b(?:dont|do not|never|not|avoid) (?:want to |please )?(?:widen|expand|broaden|search|move|change|switch)\b|\b(?:what happens|how many|would there|should we|why)\b/.test(
        message,
      )
    )
      return false;
    if (field === 'location') {
      const before = rawMessage.split(normalize(value))[0] ?? '';
      if (
        /\b(?:live|living|reside|based|wohnen|wohne|leben|lebe) (?:in |near |bei )?$|\b(?:from|aus) $/.test(
          before,
        ) &&
        /\b(?:celebrat\w*|party|event|birthday|venue|feier\w*|geburtstag|veranstaltung)\b/.test(
          rawMessage,
        )
      )
        return false;
      return (
        !/\b(?:nicht|niemals) (?:in |nach |auf )?$/.test(
          rawMessage.split(normalize(value))[0] ?? '',
        ) &&
        !/\b(?:nicht|niemals) (?:erweitern|ausweiten|vergrößern)\b/.test(rawMessage) &&
        containsQuote(edit.quote, value) &&
        !/\b(?:not|except|avoid) (?:in )?$/.test(rawMessage.split(normalize(value))[0] ?? '')
      );
    }
  }
  if (field === 'action' && value === 'widen') {
    if (/\b(?:nicht|niemals|kein\w*)\b/.test(rawMessage)) return false;
    if (
      /^(?:bitte |vielleicht )?(?:(?:die )?suche |suchgebiet )?(?:bitte )?(?:erweitern|ausweiten|vergrößern|erweitere(?: die suche)?)$/.test(
        rawMessage,
      )
    )
      return true;
    return (
      /\b(widen|whole|surroundings|broader|expand|elsewhere)\b/.test(text) &&
      /^(?:(?:please|lets|yes|maybe|perhaps|possibly|and|what if|how about|can we|could we|can you|could you)[, ]+){0,3}(?:widen|expand|broaden|search|try|look|include|go)\b/.test(
        message,
      ) &&
      !/\b(no|not|never|dont)\b/.test(text)
    );
  }
  return true;
}

/**
 * Recover a unique ordinal or numbered option when the provider omitted the reference.
 * @param clause - Normalized venue question.
 * @returns The matching phrase, undefined if absent or null for competing positions.
 */
export function questionReference(clause: string): string | null | undefined {
  const refs: string[] = [];
  for (const match of clause.matchAll(
    /(?:\b(?:option|activity|offer|angebot|aktivität|nummer|number) )?#?[\p{L}\d]+\.?/gu,
  )) {
    const word = match[0];
    // Bare cardinal numbers could refer to a time, age or quantity.
    if (
      !word.includes(' ') &&
      (/^(?:one|three|five|nine|eins?)$/.test(word) || !/(?:st|nd|rd|th|e[nmrs]?|\d\.)$/.test(word))
    )
      continue;
    if (positionOf(word) !== undefined) refs.push(word);
  }
  return refs.length > 1 ? null : refs[0];
}

/**
 * Recognize factual questions before a proposed edit can change the plan.
 * @param message - Normalized parent message.
 * @returns The fact requested from a displayed offer, if recognizable.
 */
export function offerQuestion(
  message: string,
): NonNullable<PlanResponse['question']>['field'] | undefined {
  if (
    !/^(?:can|could|does|do|is|are|will|would|when|how much|what time|what is|whats)\b/.test(
      message,
    )
  )
    return;
  if (
    /^(?:can|could|would) (?:we|you) (?:please )?(?:switch|change|move|reschedule|search|find|add|remove|set|start|widen|look)\b/.test(
      message,
    )
  )
    return;
  if (/\bcakes?\b/.test(message)) return 'cake';
  if (/\b(food|snacks?|meals?|drinks?|catering)\b/.test(message)) return 'food';
  if (/\b(supervision|supervise|stay(?! (?:under|below|within))|supervisors?)\b/.test(message))
    return 'supervision';
  if (/\b(cost|price|how much)\b/.test(message)) return 'price';
  if (/\b(available|availability|open|start|time|run|last)\b/.test(message)) return 'time';
  return;
}

/**
 * Identify exclusions even when the quote omits negation. Limit the check to
 * the affected wish so that "no adults and painting" can still add painting.
 * @param edit - Candidate observation.
 * @param message - Normalized parent message.
 * @returns Whether the parent excluded this activity.
 */
export function excluded(edit: Observation, message: string): boolean {
  if (!['interest', 'description', 'unsupported'].includes(edit.field)) return false;
  const negative =
    /\b(?:no|not|never|avoid|hate|dont|doesnt|nicht|niemals|ohne|vermeiden|kein(?:e|en|em|er|es)?)\b/;
  const value = normalize(edit.value || edit.quote);
  return message
    .split(/[,;.!?]|\b(?:and|but|und|aber)\b/)
    .some((part): boolean => negative.test(part) && containsQuote(part, value));
}

/**
 * Preserve an existing binding condition across a value-only correction.
 * @param draft - Saved plan.
 * @param edit - Proposed change.
 * @returns The priority supported by the request and previous plan.
 */
export function editStrength(draft: EventDraft, edit: Observation): Strength {
  const text = evidence(normalize(edit.quote));
  if (
    /\b(?:prefer|preferably|flexible|no longer required|instead of required|only a preference|not a must)\b/.test(
      text,
    )
  )
    return edit.strength;
  let prior: Strength | undefined;
  switch (edit.field) {
    case 'budget':
      if (draft.budget?.basis !== 'flexible') prior = draft.budget?.strength;
      break;
    case 'start':
      prior = draft.preferredTime?.strength;
      break;
    case 'duration':
      prior = draft.durationMinutes?.strength;
      break;
    case 'adultPlan':
      prior = draft.adultPlan?.strength;
      break;
    case 'interest':
      prior = draft.interests.find(
        (wish): boolean => normalize(wish.value) === normalize(edit.value),
      )?.strength;
      break;
  }
  return prior === 'required' ? 'required' : edit.strength;
}
