import { type EventDraft, eventDraft, interests, type Strength } from '@happykid/shared/criteria';
export const foods = {
  bringOwnFood: 'Bring food',
  outsideCake: 'Bring cake',
  outsideMeals: 'Bring meals',
  outsideSnacks: 'Bring snacks',
  outsideDrinks: 'Bring drinks',
  catering: 'Catering',
};
export const plans = {
  together: 'Stay together',
  someSeparate: 'Some adults separate',
  allSeparate: 'All adults separate',
};
export { interests };
export const titles = {
  occasion: 'Occasion',
  location: 'Event location',
  date: 'Date',
  children: 'Children and ages',
  adults: 'Adults',
  activities: 'Activities',
  food: 'Food and drinks',
  budget: 'Budget',
  time: 'Time and duration',
  priorities: 'Review priorities',
};
export type Group = keyof typeof titles;
export const strengths = {
  preferred: 'Nice to have',
  important: 'Important',
  required: 'Must have',
};
const euro = (digits: number): Intl.NumberFormat =>
  new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: digits,
  });
const whole = euro(0),
  fraction = euro(2);
const calendar = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeZone: 'Europe/Berlin',
});
/**
 * Format euro cents for display.
 *
 * @param n - Amount in cents.
 * @returns Localized price.
 */
export const money = (n: number): string => (n % 100 ? fraction : whole).format(n / 100);
/**
 * Format a calendar date for the planner.
 *
 * @param date - Local calendar date.
 * @returns Readable date.
 */
export const day = (date: string): string => calendar.format(new Date(date));
/**
 * Parse a decimal euro amount.
 *
 * @param value - Input value to process.
 * @returns Amount in cents when valid.
 */
export function cents(value: string): number {
  if (!/^\d+([.,]\d{1,2})?$/.test(value)) throw Error('Use euros with up to two decimal places.');
  const [euros, fraction = ''] = value.split(/[.,]/);
  return Number(euros) * 100 + Number(fraction.padEnd(2, '0'));
}
/**
 * Format inclusive bounds for display.
 *
 * @param a - Lower bound.
 * @param b - Upper bound.
 * @returns Readable range.
 */
export function range(a?: number | string, b?: number | string): string {
  return a === b ? String(a) : a == null ? 'Up to ' + b : b == null ? 'From ' + a : a + '–' + b;
}
/**
 * Describes an editable preference chip.
 */
export interface Badge {
  /** Stable preference identifier. */
  key: string;
  /** Human-readable preference value. */
  label: string;
  /** Group used for ordering or editing. */
  group: Group;
  /** Priority assigned by the parent. */
  strength?: Strength;
}
/**
 * Project active criteria into editable labels.
 *
 * @param d - Current event draft.
 * @param area - Display name of the selected area.
 * @returns Visible preferences before layout limits.
 */
export function badges(d: EventDraft, area: string): Badge[] {
  const list: Badge[] = [];
  function add(key: string, label: string, group: Group, strength?: Strength): void {
    list.push({ key, label, group, strength });
  }
  if (d.occasion)
    add('occasion', d.occasion === 'birthday' ? 'Birthday' : 'Group activity', 'occasion');
  if (d.location) add('location', area, 'location', d.locationPreference ?? undefined);
  if (d.date) add('date', day(d.date), 'date');
  if (d.birthdayChildAge != null)
    add('birthdayChildAge', 'Turning ' + d.birthdayChildAge, 'children');
  if (d.childCount)
    add('childCount', d.childCount + (d.childCount === 1 ? ' child' : ' children'), 'children');
  if (d.childAges)
    add(
      'childAges',
      'Ages ' +
        (Array.isArray(d.childAges)
          ? d.childAges.join(', ')
          : range(d.childAges.min, d.childAges.max)),
      'children',
    );
  if (d.adultCount !== null)
    add('adultCount', d.adultCount + (d.adultCount === 1 ? ' adult' : ' adults'), 'adults');
  if (d.adultPlan) add('adultPlan', plans[d.adultPlan.value], 'adults', d.adultPlan.strength);
  for (const key of d.excludedInterests ?? []) add('exclude:' + key, 'No ' + key, 'activities');
  for (const i of d.interests) add('interest:' + i.value, i.value, 'activities', i.strength);
  if (d.activityDescription)
    add(
      'activityDescription',
      d.activityDescription.value,
      'activities',
      d.activityDescription.strength,
    );
  for (const [key, strength] of Object.entries(d.food ?? {}))
    if (strength) add(key, foods[key as keyof typeof foods], 'food', strength);
  const b = d.budget;
  if (b)
    add(
      'budget',
      b.basis === 'flexible'
        ? 'Flexible budget'
        : (b.strength === 'required' ? 'Max ' : 'Around ') +
            money(b.amountMinor) +
            { total: ' total', perChild: ' per child', perParticipant: ' per person' }[b.basis],
      'budget',
      b.basis === 'flexible' ? undefined : b.strength,
    );
  const t = d.preferredTime,
    l = d.durationMinutes;
  if (t) add('preferredTime', range(t.value.earliest, t.value.latest), 'time', t.strength);
  if (l) add('durationMinutes', range(l.value.min, l.value.max) + ' min', 'time', l.strength);
  return list;
}
/**
 * Remove a preference and dependent values.
 *
 * @param current - Draft before removal.
 * @param b - Preference to remove.
 * @returns Updated draft.
 */
export function clearBadge(current: EventDraft, b: Badge): EventDraft {
  const d = structuredClone(current);
  if (b.key in foods && d.food) delete d.food[b.key as keyof typeof foods];
  else if (b.key.startsWith('exclude:'))
    d.excludedInterests = d.excludedInterests?.filter((key): boolean => 'exclude:' + key !== b.key);
  else if (b.key.startsWith('interest:'))
    d.interests = d.interests.filter((i): boolean => 'interest:' + i.value !== b.key);
  else {
    Reflect.set(d, b.key, null);
    if (b.key === 'location') d.locationPreference = null;
  }
  return eventDraft.parse(d);
}
