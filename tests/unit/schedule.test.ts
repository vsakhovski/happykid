import type { VenueRequirement, CriterionMatch, Eligibility } from '@happykid/shared/eligibility';
import { expect, test } from 'vitest';
import { explorationCriteria } from '@happykid/shared/criteria';
import { classify, type OfferingFacts } from '@happykid/shared/eligibility';
import { assessSchedule } from '@happykid/shared/schedule';

const date = '2027-04-18';
const facts: OfferingFacts = {
  venue: {
    id: 'v',
    weekly_hours: {
      sun: [
        ['10:00', '12:00'],
        ['13:00', '16:00'],
      ],
    },
  },
  offer: { id: 'o', venue_id: 'v', duration_minutes: 120, valid_from: date, valid_until: date },
  sessions: { mode: 'fixed', starts: { sun: ['10:00', '11:00', '14:00'] } },
  ids: {
    offer: ['o'],
    venue: ['v'],
    sessions: ['s'],
    price: [],
    supervision: [],
    guidance: [],
    outsideCake: [],
    outsideMeals: [],
    catering: [],
  },
};
const start = (
  earliest: string,
  latest = earliest,
  strength = 'required',
): { preferredTime: { value: { earliest: string; latest: string }; strength: string } } => ({
  preferredTime: { value: { earliest, latest }, strength },
});
function result(
  terms: Partial<OfferingFacts>,
  wishes: object = {},
): { requirements: VenueRequirement[]; matches: CriterionMatch[]; status: Eligibility } {
  const criteria = explorationCriteria.parse({
    occasion: 'birthday',
    date,
    location: { kind: 'city', placeId: 'c' },
    ...wishes,
  });
  const checks = assessSchedule(criteria, { ...facts, ...terms });
  return { status: classify(checks.requirements, checks.matches), ...checks };
}

test('date overrides, exact closes, split hours and fixed timetable', (): void => {
  for (const time of ['10:00', '14:00']) expect(result({}, start(time)).status).toBe('eligible');
  expect(result({}, start('11:00')).status).toBe('alternative');
  expect(result({}, start('11:00', '14:00')).status).toBe('eligible');
  const preferred = result({}, start('11:00', '11:00', 'preferred'));
  expect(preferred.status).toBe('eligible');
  expect(preferred.matches[0]?.match).toBe('mismatch');
  expect(result({ venue: { ...facts.venue, date_exceptions: { [date]: [] } } }).status).toBe(
    'excluded',
  );
  expect(
    result(
      { venue: { ...facts.venue, date_exceptions: { [date]: [['11:00', '13:00']] } } },
      start('11:00'),
    ).status,
  ).toBe('eligible');
  expect(result({ venue: { id: 'v' } }).status).toBe('needsConfirmation');
  expect(result({ sessions: undefined }).status).toBe('needsConfirmation');
  expect(result({ sessions: { mode: 'fixed', starts: { sat: ['11:00'] } } }).status).toBe(
    'excluded',
  );
  for (const day of ['2027-04-11', '2027-04-25'])
    expect(result({}, { date: day }).status).toBe('excluded');
});

test('flexible starts must fit both confirmed windows, arrangements cannot guarantee a requested start', (): void => {
  const flexible: Partial<OfferingFacts> = {
    sessions: { mode: 'flexible', windows: { sun: [['11:00', '15:30']] } },
  };
  expect(result(flexible, start('11:00')).status).toBe('alternative');
  expect(result(flexible, start('13:30')).status).toBe('eligible');
  expect(result(flexible, start('13:31')).status).toBe('alternative');
  const arranged: Partial<OfferingFacts> = { sessions: { mode: 'byArrangement', days: ['sun'] } };
  expect(result(arranged).status).toBe('eligible');
  expect(result(arranged, start('14:00')).status).toBe('needsConfirmation');
  expect(result(arranged, start('14:00', '14:00', 'preferred')).status).toBe('eligible');
  for (const [strength, expected] of [
    ['required', 'alternative'],
    ['preferred', 'eligible'],
  ]) {
    expect(result(flexible, { durationMinutes: { value: { min: 121 }, strength } }).status).toBe(
      expected,
    );
  }
  expect(
    result(flexible, { durationMinutes: { value: { min: 120, max: 120 }, strength: 'required' } })
      .status,
  ).toBe('eligible');
});

test('Europe/Berlin skips nonexistent starts, flags repeated starts and counts elapsed time', (): void => {
  const night: OfferingFacts = {
    ...facts,
    offer: { id: 'o', venue_id: 'v', duration_minutes: 120 },
    venue: { id: 'v', weekly_hours: { sun: [['01:00', '03:30']] } },
    sessions: { mode: 'fixed', starts: { sun: ['01:00', '02:00'] } },
  };
  expect(result(night, { date: '2027-03-28' }).status).toBe('excluded');
  expect(result(night, { date: '2027-10-31' }).status).toBe('eligible');
  expect(result(night, { date: '2027-10-31', ...start('02:00') }).status).toBe('needsConfirmation');
  const early = { ...night, offer: { ...night.offer, duration_minutes: 30 } };
  expect(result(early, { date: '2027-03-28', ...start('02:00') }).status).toBe('alternative');
  expect(result(early, { date: '2027-03-28', ...start('01:00') }).status).toBe('eligible');
});
