import { z } from 'zod';

import { identifier } from './catalog.js';
import { geographicCriteria, searchLocation } from './geography.js';

export const interests =
  'painting sculpting animals nature astronomy climbing jumping robotics baking drumming puzzles kites football stories play concerts printing'.split(
    ' ',
  );

export const strength = z.enum(['preferred', 'important', 'required']);
export type Strength = z.infer<typeof strength>;

const wish = <T extends z.ZodType>(
  value: T,
): z.ZodObject<{ value: T; strength: z.ZodDefault<typeof strength> }, z.core.$strict> =>
  z.strictObject({ value, strength: strength.default('preferred') });
const occasion = z.enum(['birthday', 'groupActivity']);
const age = z.int32().min(0).max(32767);
const count = z.int32().positive();
const time = z.iso.time({ precision: -1 });
const childAges = z.union([
  z.array(age).min(1),
  z
    .strictObject({ min: age, max: age })
    .refine((r): boolean => r.min <= r.max, 'Reversed age range'),
]);

export const budget = z.discriminatedUnion('basis', [
  z.strictObject({ basis: z.literal('flexible') }),
  z.strictObject({
    basis: z.enum(['total', 'perChild', 'perParticipant']),
    amountMinor: z.int().nonnegative(),
    strength: strength.default('preferred'),
  }),
]);
export type Budget = z.infer<typeof budget>;

const startWindow = z
  .strictObject({ earliest: time.optional(), latest: time.optional() })
  .refine(
    (w): boolean =>
      w.earliest === undefined
        ? w.latest !== undefined
        : w.latest === undefined || w.earliest <= w.latest,
    'Missing or reversed start window',
  );
const durationWindow = z
  .strictObject({ min: count.optional(), max: count.optional() })
  .refine(
    (w): boolean =>
      w.min === undefined ? w.max !== undefined : w.max === undefined || w.min <= w.max,
    'Missing or reversed duration bounds',
  );

// Only reviewed offering keys can drive a hard exclusion. Free-form wishes stay open.
export const filterableActivity = z.enum([
  'painting',
  'printing',
  'climbing',
  'sculpting',
  'puzzles',
  'robotics',
  'baking',
  'jumping',
  'drumming',
  'astronomy',
  'kites',
  'football',
  'nature',
  'stories',
  'play',
  'concerts',
]);
const fields = z.strictObject({
  ...geographicCriteria.shape,
  occasion,
  date: z.iso.date(),
  location: searchLocation,
  birthdayChildAge: age.nullish(),
  childCount: count.nullable().default(null),
  childAges: childAges.nullable().default(null),
  adultCount: z.int32().nonnegative().nullable().default(null),
  budget: budget.nullable().default(null),
  activityDescription: z
    .strictObject({
      value: z.string().trim().min(1).max(500),
      strength: z.enum(['preferred', 'important']).default('preferred'),
    })
    .nullish(),
  excludedInterests: z
    .array(filterableActivity)
    .max(filterableActivity.options.length)
    .refine((keys): boolean => new Set(keys).size === keys.length)
    .optional(),
  interests: z
    .array(wish(identifier).extend({ key: filterableActivity.optional() }))
    .default([])
    .refine(
      (items): boolean => new Set(items.map((i): string => i.value)).size === items.length,
      'Repeated interest',
    ),
  food: z
    .strictObject({
      bringOwnFood: z.enum(['preferred', 'important']).optional(),
      outsideSnacks: strength.optional(),
      outsideDrinks: strength.optional(),
      catering: strength.optional(),
      outsideMeals: strength.optional(),
      outsideCake: strength.optional(),
    })
    .transform((food): typeof food => {
      for (const key of Object.keys(food) as (keyof typeof food)[])
        if (food[key] === 'required') food[key] = 'important';
      return food;
    })
    .nullable()
    .default(null),
  adultPlan: wish(z.enum(['together', 'someSeparate', 'allSeparate']))
    .nullable()
    .default(null),
  preferredTime: wish(startWindow).nullable().default(null),
  durationMinutes: wish(durationWindow).nullable().default(null),
});

function consistentAges({
  childCount,
  childAges,
}: Pick<z.infer<typeof fields>, 'childCount' | 'childAges'>): boolean {
  return childCount === null || !Array.isArray(childAges) || childCount === childAges.length;
}
function consistentInterests(
  c: Pick<z.infer<typeof fields>, 'interests' | 'excludedInterests'>,
): boolean {
  const ids = c.interests.map((i): string => i.key ?? i.value.toLowerCase());
  return (
    new Set(ids).size === ids.length && !c.excludedInterests?.some((x): boolean => ids.includes(x))
  );
}
const ageIssue = {
  path: ['childAges'],
  message: 'Provide one age per child or an inclusive age range',
};

// Parse a whole draft after applying a patch. An absent patch key must not clear an existing answer.
export const eventDraft = fields
  .extend({
    occasion: occasion.nullable().default(null),
    date: z.iso.date().nullable().default(null),
    location: searchLocation.nullable().default(null),
  })
  .refine(consistentAges, ageIssue)
  .refine(consistentInterests, 'Conflicting interests');

// Phase 03 checks that this ID and kind resolve in the catalog.
export const explorationCriteria = fields
  .refine(consistentAges, ageIssue)
  .refine(consistentInterests, 'Conflicting interests');
export type EventDraft = z.infer<typeof eventDraft>;
export type EventCriteria = z.infer<typeof explorationCriteria>;
