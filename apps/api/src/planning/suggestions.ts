import type { Suggestions } from '@happykid/shared/planning';

import { normalize } from './recordings.js';

/** Derive reviewable estimates from a single statement without modifying search criteria.
 * @param message - The parent's current message.
 * @param today - Local calendar day in the configured market.
 * @returns Only bounded candidates with identifiable evidence.
 */
export function inferSuggestions(message: string, today: string): Suggestions {
  const words =
    'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(
      ' ',
    );
  const s = normalize(message).replace(/\b[a-z]+\b/g, (word): string =>
    words.includes(word) ? String(words.indexOf(word)) : word,
  );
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
      const weekday = 'sunday monday tuesday wednesday thursday friday saturday'
        .split(' ')
        .indexOf(relative[3]);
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
  const siblings = [
    ...s.matchAll(
      /\b(?:and|plus|with) (?:a |an |her |his |our |1 )?(?:(?:smaller|little|younger|older|big|baby) )*(?:sister|brother|sibling)\b(?: (?:aged?|of) (\d{1,2})\b)?/g,
    ),
  ];
  if (
    invited &&
    siblings.length &&
    (turning || /\bbirthday\b/.test(s)) &&
    !/\b\d+ (children|kids?)\b|\b(total|altogether|including)\b/.test(s)
  ) {
    result.childCount = Number(invited[1]) + siblings.length + 1;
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
