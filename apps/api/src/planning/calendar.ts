import { z } from 'zod';

import type { Observation } from './recordings.js';
/**
 * Calculate a day from calendar facts using date-only arithmetic.
 * @param value - Proposed calendar components or offset.
 * @param today - Local service day.
 * @param selected - Current event day.
 * @returns A possible upcoming date consistent with any supplied weekday.
 */
export function resolveDay(
  value: Observation['value'],
  today: string,
  selected: string | null,
): string | undefined {
  if (typeof value === 'string')
    return z.iso.date().safeParse(value).success && value >= today ? value : undefined;
  if (typeof value !== 'object' || !('weekday' in value)) return;
  let date: string;
  if ('anchor' in value) {
    const base = value.anchor === 'today' ? today : selected;
    if (!base) return;
    const day = new Date(base + 'T00:00Z');
    day.setUTCDate(day.getUTCDate() + value.days);
    if (!Number.isFinite(day.getTime())) return;
    date = day.toISOString().split('T')[0] ?? '';
  } else {
    let year = value.year ?? Number(today.slice(0, 4));
    const suffix =
      '-' + String(value.month).padStart(2, '0') + '-' + String(value.day).padStart(2, '0');
    if (value.year === null && year + suffix < today) year++;
    date = year + suffix;
  }
  if (value.weekday !== null && new Date(date + 'T00:00Z').getUTCDay() !== value.weekday) return;
  return resolveDay(date, today, selected);
}
