import { z } from 'zod';

import type { Offering } from './catalog.js';
import { ageGuidance, offeringSchema, sessionPolicy } from './catalog.js';
import { explorationCriteria } from './criteria.js';
import type { OfferingEvaluation, OfferingFacts, ReasonCode } from './eligibility.js';
import type { EffectiveSearchArea, SearchLocation } from './geography.js';
import { effectiveSearchArea, searchLocation } from './geography.js';

export const experienceCode = z.enum([
  'takeHomePottery',
  'clay',
  'print',
  'marble',
  'mural',
  'stencil',
  'plants',
  'stars',
  'climb',
  'jump',
  'robot',
  'sensor',
  'bread',
  'pretzel',
  'rhythm',
  'pond',
  'puzzle',
  'tote',
  'craft',
  'kite',
  'football',
  'forest',
  'puppet',
  'play',
  'music',
  'wood',
  'pottery',
  'baking',
  'nature',
  'art',
  'printing',
]);
const highlight = z.object({ code: experienceCode, evidenceIds: z.array(z.string()).min(1) });
export const searchRequest = z.strictObject({
  criteria: explorationCriteria,
  revision: z.int().nonnegative(),
  cursor: z.string().min(1).max(8192).optional(),
  layout: z.literal('planner').optional(),
});
export type SearchRequest = z.infer<typeof searchRequest>;
/**
 * Combines an evaluated offer with display facts and evidence.
 */
export interface SearchCard extends OfferingEvaluation {
  /** Confirmed conflicts with requested requirements. */
  unmetCriteria?: OfferingEvaluation['matches'];
  /** Venue display name. */
  name: string;
  /** Public offer title. */
  title: string;
  /** Published street address. */
  address: string;
  /** District containing the venue. */
  district: string;
  /** Activity category used for diversity. */
  format: string;
  /** Verified activity experience. */
  highlight?: z.infer<typeof highlight>;
  /** Supported venue description. */
  description?: string;
  /** Whether the offer is a featured choice. */
  featured: boolean;
  /** Evidence-backed reason to consider the offer. */
  explanation: string;
  /** Known food and drink policies. */
  food: Offering['food_policy'];
  /** Recommended ages for this activity. */
  guidance: OfferingFacts['guidance'];
  /** Available venue facilities. */
  amenities?: string[];
  /** Evidence identifiers by fact. */
  references: OfferingFacts['ids'];
  /** Source excerpts supporting displayed facts. */
  evidence: {
    id: string;
    source_id: string;
    excerpt: string;
    observed_at: string;
    expires_at: string;
  }[];
  /** Link metadata for the original catalog source. */
  source?: { kind: 'offer' | 'birthday' | 'venue'; previewId: string };
}
// Validate the presentation fields without stripping additional evaluation facts.
const count = z.int().nonnegative();
const text = z.string();
const ids = z.array(text);
const cardFields = z.object({
  highlight: highlight.optional(),
  references: z.record(text, ids),
  explanation: text,
  eligibility: z.enum(['eligible', 'alternative', 'needsConfirmation']),
  bookingAvailability: z.literal('unconfirmed'),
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
  matches: z.array(
    z.object({
      criterion: text,
      strength: text,
      evidenceIds: ids,
      match: z.enum(['strong', 'partial', 'unknown', 'mismatch']),
      excessMinor: count.optional(),
    }),
  ),
  requirements: z.array(
    z.object({
      reasonCode: text,
      status: z.enum(['satisfied', 'contradicted', 'unchecked', 'unresolved']),
      evidenceIds: ids,
      min: count.optional(),
      max: count.optional(),
      childrenPerAdult: count.optional(),
      adultsMayLeave: z.boolean().optional(),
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
      expires_at: text.refine((t): boolean => Number.isFinite(Date.parse(t))),
      observed_at: text.refine((t): boolean => Number.isFinite(Date.parse(t))),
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
        applied: z.boolean(),
        charge: text,
        evidenceIds: ids,
        amountMinor: count.nullable(),
        quantity: count.nullable(),
        subtotalMinor: count.nullable(),
        kind: text,
        basis: text,
      }),
    ),
  }),
});
const emptySearch = z.object({
  occasionOffers: count,
  dateConflicts: count,
  ageConflicts: count,
  minimumChildren: count.optional(),
  maximumChildren: count.optional(),
  minimumParticipants: count.optional(),
  maximumParticipants: count.optional(),
  minimumAdults: count.optional(),
  wider: z.object({ uncertain: count, alternatives: count }).optional(),
});
export const resultFields = z.object({
  emptySearch: emptySearch.optional(),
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

export type SearchFrame = (SearchResult & { kind: 'results' }) | { kind: 'done'; revision: number };

/**
 * Represents one ranked page and its search context.
 */
export interface SearchResult {
  /** Local venue restrictions and wider options when all three result groups are empty. */
  emptySearch?: z.infer<typeof emptySearch>;
  /** Total alternative offers across pages. */
  alternativeOfferingCount?: number;
  /** Feasible offers with explicit compromises. */
  alternatives?: SearchCard[];
  /** Client revision associated with this page. */
  revision: number;
  /** Resolved search area. */
  area: EffectiveSearchArea;
  /** Ranked offers meeting the required preferences. */
  recommendations: SearchCard[];
  /** Offers awaiting clarification of key facts. */
  needsConfirmation: SearchCard[];
  /** Total offers requiring confirmation. */
  needsConfirmationOfferingCount: number;
  /** Distinct eligible venues before pagination. */
  eligibleVenueCount: number;
  /** Eligible offers before pagination. */
  eligibleOfferingCount: number;
  /** Broader boundary available with consent. */
  wideningTarget?: SearchLocation;
  /** Additional matches available in the broader area. */
  widening?: {
    target: SearchLocation;
    additionalVenueCount: number;
    additionalOfferingCount: number;
    prominence: 'prominent' | 'inline' | 'compact';
    unmet: string[];
  };
  /** Counts grouped by limiting condition. */
  limitingReasons: { reasonCode: ReasonCode; count: number }[];
  /** Opaque continuation token for the same search. */
  nextCursor?: string;
}
