import { z } from 'zod';

export const identifier = z.string().trim().min(1);
export const language = z.enum(['de', 'en']);
const text = z.string().trim().min(1);
const postal = z.string().regex(/^[0-9]{5}$/);
const instant = z.iso.datetime({ offset: true });
const count = z.int32().nonnegative();
const ids = z
  .array(identifier)
  .refine((values): boolean => new Set(values).size === values.length, 'Duplicate identifier');
const point = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const day = z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
const time = z.iso.time({ precision: -1 });
const intervals = z.array(
  z.tuple([time, time]).refine(([start, end]): boolean => start < end, 'Invalid opening interval'),
);

// Optional typed observations stored in evidence.normalized_value.
export const ageGuidance = z
  .strictObject({ min: count, max: count })
  .refine((g): boolean => g.min <= g.max);
export const sessionPolicy = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('fixed'), starts: z.partialRecord(day, z.array(time)) }),
  z.strictObject({ mode: z.literal('flexible'), windows: z.partialRecord(day, intervals) }),
  z.strictObject({ mode: z.literal('byArrangement'), days: z.array(day).min(1) }),
]);
export type SessionPolicy = z.infer<typeof sessionPolicy>;

export const placeSchema = z
  .strictObject({
    id: identifier,
    market: identifier,
    kind: z.enum(['city', 'district', 'postalCode']),
    canonical_name: text,
    aliases: z.array(text).default([]),
    parent_id: identifier.optional(),
    postal_code: postal.optional(),
    reference_point: point,
  })
  .refine(
    (p): boolean => (p.kind === 'district') === (p.parent_id !== undefined) && p.parent_id !== p.id,
    'Districts require a parent area. Cities and postal centers are roots.',
  )
  .refine(
    (p): boolean => (p.kind === 'postalCode') === (p.postal_code !== undefined),
    'Postal center requires a code',
  );

export const venueSchema = z
  .strictObject({
    id: identifier,
    name: text,
    admin_place_id: identifier,
    street_address: text,
    postal_code: postal.optional(),
    location: point,
    timezone: z.literal('Europe/Berlin'),
    description: text.optional(),
    description_language: language.optional(),
    amenities: ids.optional(),
    weekly_hours: z.partialRecord(day, intervals).optional(),
    date_exceptions: z.record(z.iso.date(), intervals).optional(),
    last_verified_at: instant,
    archived_at: instant.optional(),
  })
  .refine(
    (v): boolean => Boolean(v.description) === Boolean(v.description_language),
    'Incomplete description',
  );

const validity = { valid_from: z.iso.date().optional(), valid_until: z.iso.date().optional() };
function orderedDates(value: { valid_from?: string; valid_until?: string }): boolean {
  return !value.valid_from || !value.valid_until || value.valid_from <= value.valid_until;
}

// Amounts are EUR cents. An absent price is different from an explicit free rule.
const services = z
  .array(
    z.strictObject({
      id: identifier,
      basis: z.enum(['flat', 'perChild', 'perParticipant']),
      amount: count.optional(),
      whenRequired: z
        .enum(['catering', 'outsideMeals', 'outsideCake', 'outsideSnacks', 'outsideDrinks'])
        .optional(),
    }),
  )
  .refine(
    (items): boolean => new Set(items.map((item): string => item.id)).size === items.length,
    'Repeated service',
  );
const charges = {
  mandatoryFee: count.optional(),
  minimum: count.optional(),
  extraAdult: count.optional(),
  includedAdults: count.optional(),
  services: services.optional(),
  ...validity,
};
export const priceRules = z
  .array(
    z
      .discriminatedUnion('basis', [
        z.strictObject({ basis: z.literal('free'), services: services.optional(), ...validity }),
        z.strictObject({
          basis: z.literal('package'),
          amount: count,
          includedChildren: count.optional(),
          extraChild: count.optional(),
          ...charges,
        }),
        z.strictObject({
          basis: z.enum(['perChild', 'minimum']),
          minimumBillableChildren: count.optional(),
          amount: count,
          ...charges,
        }),
        z.strictObject({
          basis: z.literal('perParticipant'),
          amount: count,
          participantScope: z.enum(['attendees', 'activityOnly']).optional(),
          ...charges,
        }),
        z.strictObject({ basis: z.literal('range'), amount: count, maximum: count, ...charges }),
      ])
      .refine(orderedDates, 'Invalid price dates')
      .refine((p): boolean => p.basis !== 'range' || p.maximum >= p.amount, 'Invalid price range'),
  )
  .min(1);

export const offeringSchema = z
  .strictObject({
    id: identifier,
    venue_id: identifier,
    title: text,
    format_id: identifier,
    occasion_ids: ids.refine((values): boolean => values.length > 0),
    interest_ids: ids.optional(),
    min_age: count.max(32767).optional(),
    max_age: count.max(32767).optional(),
    min_children: count.optional(),
    max_children: count.optional(),
    min_participants: count.optional(),
    max_participants: count.optional(),
    duration_minutes: count.positive().optional(),
    ...validity,
    schedule: z.partialRecord(day, z.array(time)).optional(),
    supervision: z
      .strictObject({
        minAdults: count.optional(),
        childrenPerAdult: count.positive().optional(),
        adultsMayLeave: z.boolean().optional(),
        adultsMayStay: z.boolean().optional(),
      })
      .optional(),
    food_policy: z
      .strictObject({
        catering: z.boolean().optional(),
        outsideMeals: z.boolean().optional(),
        outsideSnacks: z.boolean().optional(),
        outsideDrinks: z.boolean().optional(),
        venueProvides: z
          .partialRecord(z.enum(['cake', 'snacks', 'drinks', 'meals']), z.boolean())
          .optional(),
        outsideCake: z.boolean().optional(),
      })
      .optional(),
    price_rules: priceRules.optional(),
    archived_at: instant.optional(),
  })
  .refine(orderedDates, 'Invalid offering dates')
  .refine(
    (o): boolean =>
      [
        [o.min_age, o.max_age],
        [o.min_children, o.max_children],
        [o.min_participants, o.max_participants],
        [o.min_children, o.max_participants],
      ].every(([low, high]): boolean => low === undefined || high === undefined || low <= high),
    'Invalid age or capacity bounds',
  );

export type Place = z.infer<typeof placeSchema>;
export type Venue = z.infer<typeof venueSchema>;
export type Offering = z.infer<typeof offeringSchema>;
export type PriceRule = z.infer<typeof priceRules>[number];
