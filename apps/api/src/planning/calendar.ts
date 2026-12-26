import { evidence } from './language.js';

const months =
  'january february march april may june july august september october november december'.split(
    ' ',
  );
export const weekdays = 'sunday monday tuesday wednesday thursday friday saturday'.split(' ');

/**
 * Recognize a single date change without letting a date fragment swallow a compound edit.
 * @param message - Normalized chat message.
 * @param current - Confirmed event date, if any.
 * @param today - Market calendar date used for weekday suggestions.
 * @returns A target for the regular calendar validator, or undefined for the interpreter.
 */
export function dateRefinement(
  message: string,
  current: string | null,
  today: string,
): { value: string; confirm: boolean } | undefined {
  const target = evidence(message)
    .replace(/^(?:maybe|perhaps|possibly|what if|how about|what about) /, '')
    .replace(/^please /, '')
    .replace(/^(?:verschiebe|ändere) (?:den termin|das datum|die feier) (?:auf )?/, '')
    .replace(/^(?:am |for )(?!tomorrow$)/, '')
    .replace(/^übermorgen$/, 'in 2 days')
    .replace(/^day danach$/, 'next day')
    .replace(/^day davor$/, 'previous day')
    .replace(/^(?:(?:in )?der )?next week am /, 'next week on ')
    .replace(/^(\d{1,2})\. +/, '$1 ')
    .replace(
      /^(?:(?:can|could|would) (?:you|we) )?(?:please )?(?:change|move|switch|reschedule|set|shift) (?:(?:the |our )?(?:(?:event|party|birthday) )?(?:date|event|party|birthday|it) )?(?:to |for |on )?/,
      '',
    )
    .replace(/^(?:please )?(?:search|look|find activities)(?: again)? (?:on |for )?/, '')
    .replace(/^(?:make it |lets try |on )/, '')
    .replace(/\bsuturday\b/, 'saturday')
    .replace(/ (?:instead|please)$/, '');
  if (target === message && ['today', 'tomorrow', 'this sunday'].includes(target)) return undefined;
  if (
    target === 'next weekend' ||
    /^\d{1,2}\/\d{1,2}(?:\/\d{2,4})?$/.test(target) ||
    /^(?:change|move|reschedule) (?:the )?(?:event )?date$/.test(message)
  )
    return { value: target, confirm: false };
  if (/^\d{4}-\d{2}-\d{2}$/.test(target) || ['today', 'tomorrow', 'this sunday'].includes(target))
    return { value: target, confirm: false };
  const offset = (base: string, days: number): { value: string; confirm: boolean } => {
    const date = new Date(base + 'T12:00Z');
    date.setUTCDate(date.getUTCDate() + days);
    return { value: date.toISOString().slice(0, 10), confirm: false };
  };
  if (/^(?:the )?(?:next|following) day$/.test(target)) return offset(current ?? today, 1);
  if (/^(?:the )?(?:previous day|day before)$/.test(target)) return offset(current ?? today, -1);
  const nextWeek = target.match(/^next week (?:on )?([a-z]+)$|^([a-z]+) next week$/);
  if (nextWeek) {
    const index = weekdays.indexOf(nextWeek[1] ?? nextWeek[2] ?? '');
    if (index < 0) return undefined;
    const weekday = new Date(today + 'T12:00Z').getUTCDay() || 7;
    return offset(today, 7 - weekday + (index || 7));
  }
  const weekday = target.match(/^(?:this |next )?([a-z]+)$/);
  const dayIndex = weekdays.indexOf(weekday?.[1] ?? '');
  if (dayIndex !== -1) {
    const date = new Date(today + 'T12:00Z');
    const days = (dayIndex - date.getUTCDay() + 7) % 7;
    date.setUTCDate(date.getUTCDate() + (days || (target.startsWith('next ') ? 7 : 0)));
    return { value: date.toISOString().slice(0, 10), confirm: true };
  }
  const fromToday = target.match(/^in (a|one|two|\d{1,2}) (days?|weeks?)$/);
  const shift = fromToday ?? target.match(/^(a|one|two|\d{1,2}) (days?|weeks?) (later|earlier)$/);
  if (shift) {
    const count =
      shift[1] === 'two' ? 2 : shift[1] === 'one' || shift[1] === 'a' ? 1 : Number(shift[1]);
    const days = count * (shift[2]?.startsWith('week') ? 7 : 1);
    return offset(fromToday ? today : (current ?? today), shift[3] === 'earlier' ? -days : days);
  }
  const firstWord = target.split(/[, ]/, 1)[0] ?? '';
  const weekdayIndex = weekdays.indexOf(firstWord);
  const calendarDate =
    weekdayIndex < 0 ? target : target.slice(firstWord.length).replace(/^,? +/, '');
  const named = calendarDate
    .replace(/(\d)(?:st|nd|rd|th)\b/, '$1')
    .replace(' of ', ' ')
    .replace(',', '')
    .replace(/^([a-z]+) (\d{1,2})( |$)/, '$2 $1$3')
    .match(/^(\d{1,2}) ([a-z]+)(?: (\d{4}))?$/);
  const numeric = calendarDate.match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?$/);
  const parts = named ?? numeric;
  if (!parts) return undefined;
  const month = named
    ? months.findIndex((m): boolean => m === parts[2] || m.slice(0, 3) === parts[2]) + 1
    : Number(parts[2]);
  if (!month) return undefined;
  const year = parts[3] ?? today.slice(0, 4);
  const day = String(Number(parts[1])).padStart(2, '0');
  const suffix = '-' + String(month).padStart(2, '0') + '-' + day;
  let value = year + suffix;
  if (!parts[3] && value < today) value = String(Number(year) + 1) + suffix;
  // A distant yearless date may be a slip. Offer it without imposing a booking limit.
  const distant = !parts[3] && Date.parse(value) - Date.parse(today) > 183 * 86400000;
  const inconsistent =
    weekdayIndex >= 0 && new Date(value + 'T12:00Z').getUTCDay() !== weekdayIndex;
  return { value, confirm: distant || inconsistent };
}
