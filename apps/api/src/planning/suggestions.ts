import type { Suggestions } from '@happykid/shared/planning';

import { weekdays } from './calendar.js';
import { evidence } from './language.js';
import { normalize } from './recordings.js';

function numbered(message: string): string {
  const words =
    'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(
      ' ',
    );
  return evidence(normalize(message)).replace(/\b[a-z]+\b/g, (word): string =>
    words.includes(word) ? String(words.indexOf(word)) : word,
  );
}

/**
 * Check the entire attendance statement so a shorter quote cannot omit a host or sibling.
 * @param message - Current parent message.
 * @param birthday - Whether a birthday is being planned.
 * @returns A supported total, null for unresolved attendance or undefined without a breakdown.
 */
export function attendanceTotal(message: string, birthday: boolean): number | null | undefined {
  const s = numbered(message);
  const total = s.match(
    /\b(\d+) (?:children|kids?) (?:in total|altogether|attending|will attend)\b|\b(?:total of|plan for|use) (\d+) (?:children|kids?)\b/,
  );
  if (total) return Number(total[1] ?? total[2]);
  if (/\binvit\w*\b/.test(s) && /\b(?:confirmed|rsvp\w*|accepted)\b/.test(s)) return null;
  const counts = [...s.matchAll(/\b(\d+) (?:children|kids?)\b/g)];
  if (counts.length > 1 || /\b\d+ (?:or|to) \d+ (?:children|kids?)\b/.test(s)) return null;
  if (
    counts.length &&
    /\b(?:plus|and) (?:\d+ (?:friends|siblings|classmates)|(?:a |their |her |his )?(?:brother|sister))\b/.test(
      s,
    )
  )
    return null;
  if (counts.length) return Number(counts[0]?.[1]);
  const guests = [...s.matchAll(/\b(\d+) (?:invited )?(?:friends?|classmates?)\b/g)];
  if (!guests.length) return undefined;
  if (
    guests.length > 1 ||
    /\b(including|between|or|except|each|overlap|about|maybe|roughly)\b/.test(s)
  )
    return null;
  if (/\b(?:siblings|brothers|sisters)\b/.test(s)) return null;
  const hosts = birthday ? hostCount(s) : 0;
  if (hosts === undefined) return null;
  return Number(guests[0]?.[1]) + hosts + siblingsIn(s).length;
}

function hostCount(s: string): number | undefined {
  if (/\b(?:our|my|the) twins\b|\b(?:birthday|party) for twins\b|\btwins (?:are )?invit/.test(s))
    return 2;
  if (/\b(?:our|my|the) triplets\b/.test(s)) return 3;
  if (
    /\b(?:twins|triplets|joint|birthday children|sons|daughters|(?:son|daughter) and (?:our |my )?(?:son|daughter))\b/.test(
      s,
    )
  )
    return undefined;
  return 1;
}

function siblingsIn(s: string): RegExpMatchArray[] {
  return [
    ...s.matchAll(
      /\b(?:and|plus|with) (?:a |an |her |his |our |1 )?(?:(?:smaller|little|younger|older|big|baby) )*(?:sister|brother|sibling)\b(?: (?:aged?|of) (\d{1,2})\b)?/g,
    ),
  ];
}

/** Derive reviewable estimates from a single statement without modifying search criteria.
 * @param message - The parent's current message.
 * @param today - Local calendar day in the configured market.
 * @returns Only bounded candidates with identifiable evidence.
 */
export function inferSuggestions(message: string, today: string): Suggestions {
  const s = numbered(message);
  const result: Suggestions = {};
  const relative = s.match(
    /\bin (\d{1,2}) (days?|weeks?)(?: (?:on )?(monday|tuesday|wednesday|thursday|friday|saturday|sunday))?\b/,
  );
  const competingDate =
    /\b(?:or|not|instead|except|before|after|tomorrow|today|\d{4}-\d\d-\d\d|january|february|march|april|may|june|july|august|september|october|november|december)\b/.test(
      s,
    );
  if (relative && !competingDate) {
    const target = new Date(today + 'T12:00Z');
    const days = Number(relative[1]) * (relative[2]?.startsWith('week') ? 7 : 1);
    target.setUTCDate(target.getUTCDate() + days);
    if (relative[3]) {
      const weekday = weekdays.indexOf(relative[3]);
      target.setUTCDate(target.getUTCDate() + ((weekday - target.getUTCDay() + 7) % 7));
    }
    result.date = target.toISOString().slice(0, 10);
  }
  if (/\b(or|not|instead|except|between|without)\b/.test(s)) return result;
  for (const m of s.matchAll(
    /\b(?:about|around|roughly|approximately|probably|maybe) (\d{1,4}) (children|kids?|adults?|parents?)\b/g,
  )) {
    const n = Number(m[1]);
    if (/adult|parent/.test(m[2] ?? '')) result.adultCount = n;
    else if (n > 0) result.childCount = n;
  }
  const turning = s.match(/\bturn(?:s|ing) (\d{1,2})\b/);
  const invited = s.match(/\b(\d{1,3}) (?:invited )?(?:friends?|classmates?)\b/);
  const siblings = siblingsIn(s);
  if (
    invited &&
    siblings.length &&
    (turning || /\bbirthday\b/.test(s)) &&
    !/\b\d+ (children|kids?)\b|\b(total|altogether|including)\b/.test(s)
  ) {
    const count = attendanceTotal(message, true);
    if (count) result.childCount = count;
  }
  if (
    turning &&
    invited &&
    siblings.length &&
    siblings.every((m): boolean => !!m[1]) &&
    /\b(?:classmates?|(?:same|her|his|their) class)\b/.test(s) &&
    !/\b(?:ages?|aged) \d+[- ](?:to )?\d+/.test(s)
  ) {
    const ages = [Number(turning[1]), ...siblings.map((m): number => Number(m[1]))];
    result.childAges = { min: Math.min(...ages), max: Math.max(...ages) };
  }
  return result;
}
