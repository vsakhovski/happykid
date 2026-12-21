import type { EventCriteria } from './criteria.js';
import { defined } from './defined.js';
import type { CriterionMatch, Match, OfferingFacts, VenueRequirement } from './eligibility.js';

const weekdays = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const berlin = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin',
  hour: '2-digit',
  hourCycle: 'h23',
});
const minutes = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

// Compute the market day once per batch. UTC midnight indexes the calendar date, not the event instant.
/**
 * Resolve the Bonn weekday and clock transition.
 *
 * @param date - Local calendar date.
 * @returns Local calendar metadata.
 */
export function calendarDay(date: string): {
  date: string;
  weekday: 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
  change: number;
} {
  const midnight = new Date(date + 'T00:00:00Z');
  const weekday = defined(weekdays[midnight.getUTCDay()]);
  const offset = (hour: number): number =>
    Number(berlin.format(midnight.getTime() + hour * 3600000)) - hour;
  const change = (offset(12) - offset(0)) * 60;
  return { date, weekday, change };
}
type Day = ReturnType<typeof calendarDay>;
type Interval = [number, number];
type Fit = 'yes' | 'uncertain' | 'no';

// In Berlin the local hour 02:00–02:59 is skipped in spring and repeated in autumn.
// Measure elapsed activity time across a transition. A repeated boundary needs confirmation.
function fit(start: number, end: number, duration: number | undefined, change: number): Fit {
  if (start >= end) return 'no';
  if (change && start >= 120 && start < 180) return change > 0 ? 'no' : 'uncertain';
  if (duration === undefined || (change && end >= 120 && end < 180)) return 'uncertain';
  const elapsed = end - start - (start < 120 && end >= 180 ? change : 0);
  return duration <= elapsed ? 'yes' : 'no';
}

function evaluateStarts(
  day: Day,
  facts: OfferingFacts,
  window?: { earliest?: string; latest?: string },
): Fit {
  const { sessions, venue, offer } = facts;
  const { date, weekday, change } = day;
  const hours = venue.date_exceptions?.[date] ?? venue.weekly_hours?.[weekday];
  if (hours?.length === 0) return 'no';
  if (!sessions) return 'uncertain';

  const earliest = window?.earliest ? minutes(window.earliest) : 0;
  const latest = window?.latest ? minutes(window.latest) : 1439;
  const openings: Interval[] = hours?.map(([a, b]): [number, number] => [
    minutes(a),
    minutes(b),
  ]) ?? [[0, 1440]];
  let possible: Fit = 'no';
  for (const [open, close] of openings) {
    const choices: Interval[] = [];
    if (sessions.mode === 'fixed') {
      for (const start of sessions.starts[weekday] ?? []) {
        const at = minutes(start);
        if (at >= open && at >= earliest) choices.push([at, close]);
      }
    } else {
      const windows: Interval[] =
        sessions.mode === 'flexible'
          ? (sessions.windows[weekday]?.map(([a, b]): Interval => [minutes(a), minutes(b)]) ?? [])
          : sessions.days.includes(weekday)
            ? [[0, 1440]]
            : [];
      for (const [from, to] of windows) {
        const start = Math.max(open, from, earliest);
        const end = Math.min(close, to);
        choices.push([start, end]);
        // A flexible session may also begin after the gap or fold.
        if (change && start >= 120 && start < 180) choices.push([180, end]);
      }
    }
    for (const [start, end] of choices) {
      if (start > latest) continue;
      const result = fit(start, end, offer.duration_minutes, change);
      if (result === 'no') continue;
      if (result === 'yes' && hours && !(window && sessions.mode === 'byArrangement')) return 'yes';
      possible = 'uncertain';
    }
  }
  return possible;
}

// Widen the requested window until a confirmed feasible start is included.
/**
 * Find the smallest schedule expansion up to the limit.
 *
 * @param criteria - Requested event criteria.
 * @param facts - Verified offering facts.
 * @param limit - Maximum expansion in minutes.
 * @returns Distance in minutes capped at the limit.
 */
export function startDistance(criteria: EventCriteria, facts: OfferingFacts, limit = 120): number {
  const day = calendarDay(criteria.date),
    w = defined(criteria.preferredTime).value;
  const format = (n: number): string =>
    String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
  let low = 0,
    high = limit;
  while (low < high) {
    const mid = Math.floor((high + low) / 2);
    const result = evaluateStarts(day, facts, {
      earliest: format(Math.max(0, minutes(w.earliest ?? '00:00') - mid)),
      latest: format(Math.min(1439, minutes(w.latest ?? '23:59') + mid)),
    });
    if (result === 'yes') high = mid;
    else low = mid + 1;
  }
  return low;
}

/**
 * Check opening hours and feasible session times.
 *
 * @param criteria - Requested event criteria.
 * @param facts - Verified offering facts.
 * @param day - Local schedule metadata.
 * @returns Schedule constraints and preference matches.
 */
export function assessSchedule(
  criteria: EventCriteria,
  facts: OfferingFacts,
  day = calendarDay(criteria.date),
): { requirements: VenueRequirement[]; matches: CriterionMatch[] } {
  const { offer, venue, ids } = facts;
  const { date, preferredTime, durationMinutes } = criteria;
  const invalidDate =
    (offer.valid_from && date < offer.valid_from) ||
    (offer.valid_until && date > offer.valid_until);
  const closed = (venue.date_exceptions?.[date] ?? venue.weekly_hours?.[day.weekday])?.length === 0;
  const availability = evaluateStarts(day, facts);
  const evidenceIds = [...new Set([...ids.venue, ...ids.sessions, ...ids.offer])];
  const requirements: VenueRequirement[] = [
    {
      reasonCode: 'validity',
      validFrom: offer.valid_from,
      validUntil: offer.valid_until,
      evidenceIds: ids.offer,
      status: invalidDate ? 'contradicted' : 'satisfied',
    },
    {
      reasonCode: closed ? 'closed' : 'schedule',
      evidenceIds,
      sessions: facts.sessions,
      durationMinutes: offer.duration_minutes,
      hours: venue.date_exceptions?.[date] ?? venue.weekly_hours?.[day.weekday],
      status:
        availability === 'yes'
          ? 'satisfied'
          : availability === 'no'
            ? 'contradicted'
            : 'unresolved',
    },
  ];
  const matches: CriterionMatch[] = [];
  if (preferredTime) {
    const result = evaluateStarts(day, facts, preferredTime.value);
    matches.push({
      criterion: 'startTime',
      strength: preferredTime.strength,
      reasonCode: 'start_time',
      evidenceIds,
      match: result === 'yes' ? 'strong' : result === 'no' ? 'mismatch' : 'unknown',
    });
  }
  if (durationMinutes) {
    const { min, max } = durationMinutes.value;
    const length = offer.duration_minutes;
    const match: Match = !length
      ? 'unknown'
      : length < (min ?? 0) || (max !== undefined && length > max)
        ? 'mismatch'
        : 'strong';
    matches.push({
      criterion: 'duration',
      strength: durationMinutes.strength,
      reasonCode: 'duration',
      evidenceIds: ids.offer,
      match,
    });
  }
  return { requirements, matches };
}
