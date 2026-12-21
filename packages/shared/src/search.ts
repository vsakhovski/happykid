import { z } from 'zod';
import { explorationCriteria } from './criteria.js';
import { sessionPolicy, offeringSchema, ageGuidance } from './catalog.js';
import { effectiveSearchArea, searchLocation } from './geography.js';
import type { Offering } from './catalog.js';
import type { OfferingEvaluation, ReasonCode, OfferingFacts } from './eligibility.js';
import type { EffectiveSearchArea, SearchLocation } from './geography.js';

export const searchRequest = z.strictObject({
  criteria: explorationCriteria,
  revision: z.int().nonnegative(),
  cursor: z.string().min(1).max(8192).optional(),
});
export type SearchRequest = z.infer<typeof searchRequest>;
export interface SearchCard extends OfferingEvaluation {
  unmetCriteria?: OfferingEvaluation['matches'];
  name: string;
  title: string;
  address: string;
  district: string;
  format: string;
  description?: string;
  featured: boolean;
  explanation: string;
  food: Offering['food_policy'];
  guidance: OfferingFacts['guidance'];
  amenities?: string[];
  references: OfferingFacts['ids'];
  evidence: {
    id: string;
    source_id: string;
    excerpt: string;
    observed_at: string;
    expires_at: string;
  }[];
  source?: { kind: 'offer' | 'birthday' | 'venue'; previewId: string };
}
// Validate the presentation fields without stripping additional evaluation facts.
const count = z.int().nonnegative();
const text = z.string();
const cardFields = z.object({
  name: text,
  title: text,
  offeringId: text,
  venueId: text,
  district: text,
  address: text,
  format: text,
  featured: z.boolean(),
  description: text.optional(),
  requiredAdults: count.nullable(),
  matches: z.array(z.object({ criterion: text, match: text, excessMinor: count.optional() })),
  requirements: z.array(
    z.object({
      reasonCode: text,
      sessions: sessionPolicy.optional(),
      hours: z.array(z.tuple([text, text])).optional(),
      durationMinutes: count.optional(),
    }),
  ),
  uncertainties: z.array(
    z.object({ reasonCode: text, ask: z.enum(['parent', 'venue']), blocking: z.boolean() }),
  ),
  evidence: z.array(
    z.object({
      source_id: text,
      id: text,
      excerpt: text,
      observed_at: text.refine((t) => Number.isFinite(Date.parse(t))),
    }),
  ),
  source: z.object({ kind: z.enum(['offer', 'birthday', 'venue']), previewId: text }).optional(),
  food: offeringSchema.shape.food_policy,
  guidance: ageGuidance.optional(),
  amenities: z.array(text).optional(),
  price: z.object({
    status: z.enum(['free', 'exact', 'minimum', 'range', 'partial', 'unknown']),
    minimumMinor: count.nullable(),
    maximumMinor: count.nullable(),
    currency: z.literal('EUR'),
    unresolvedCharges: z.array(text),
    components: z.array(
      z.object({
        amountMinor: count.nullable(),
        quantity: count.nullable(),
        subtotalMinor: count.nullable(),
        kind: text,
        basis: text,
      }),
    ),
  }),
});
export const resultFields = z.object({
  alternativeOfferingCount: count.optional(),
  alternatives: z.array(cardFields).optional(),
  revision: count,
  area: effectiveSearchArea,
  eligibleVenueCount: count,
  eligibleOfferingCount: count,
  needsConfirmationOfferingCount: count.optional(),
  nextCursor: text.optional(),
  wideningTarget: searchLocation.optional(),
  widening: z
    .object({ additionalVenueCount: count, prominence: text, unmet: z.array(text) })
    .optional(),
  limitingReasons: z.array(z.object({ reasonCode: text, count })),
  recommendations: z.array(cardFields),
  needsConfirmation: z.array(cardFields),
});

export interface SearchResult {
  alternativeOfferingCount?: number;
  alternatives?: SearchCard[];
  revision: number;
  area: EffectiveSearchArea;
  recommendations: SearchCard[];
  needsConfirmation: SearchCard[];
  needsConfirmationOfferingCount: number;
  eligibleVenueCount: number;
  eligibleOfferingCount: number;
  wideningTarget?: SearchLocation;
  widening?: {
    target: SearchLocation;
    additionalVenueCount: number;
    additionalOfferingCount: number;
    prominence: 'prominent' | 'inline' | 'compact';
    unmet: string[];
  };
  limitingReasons: { reasonCode: ReasonCode; count: number }[];
  nextCursor?: string;
}
