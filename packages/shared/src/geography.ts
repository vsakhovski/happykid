import { z } from 'zod';

import { identifier, placeSchema } from './catalog.js';

export const placeKind = placeSchema.shape.kind;
export const searchLocation = z.strictObject({ kind: placeKind, placeId: identifier });
export const placeOption = searchLocation.extend({
  label: z.string().trim().min(1),
  parentLabel: z.string().trim().min(1).optional(),
});

export const placeQuery = z.strictObject({
  q: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[^\0]+$/),
});
export const placeResolution = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('resolved'), places: z.tuple([placeOption]) }),
  z.strictObject({ status: z.literal('suggestions'), places: z.array(placeOption).min(1).max(10) }),
  z.strictObject({ status: z.literal('ambiguous'), places: z.array(placeOption).min(2).max(10) }),
  z.strictObject({
    status: z.literal('unknown'),
    places: z.tuple([]),
    reason: z.enum(['unsupported_postal_code', 'unknown_place']),
  }),
]);

export const geographicCriteria = z.strictObject({
  location: searchLocation.nullable(),
  locationPreference: z.enum(['preferred', 'required']).nullable().default(null),
});

export const effectiveSearchArea = z.discriminatedUnion('mode', [
  z.strictObject({
    mode: z.literal('postalCode'),
    place: placeOption.extend({ kind: z.literal('postalCode') }),
    defaultRadiusKm: z.number().positive(),
  }),
  z.strictObject({
    mode: z.literal('district'),
    place: placeOption.extend({ kind: z.literal('district') }),
  }),
  z.strictObject({
    mode: z.literal('metroWide'),
    place: placeOption.extend({ kind: z.literal('city') }),
  }),
]);

export type PlaceKind = z.infer<typeof placeKind>;
export type SearchLocation = z.infer<typeof searchLocation>;
export type PlaceOption = z.infer<typeof placeOption>;
export type PlaceResolution = z.infer<typeof placeResolution>;
export type GeographicCriteria = z.infer<typeof geographicCriteria>;
export type EffectiveSearchArea = z.infer<typeof effectiveSearchArea>;
