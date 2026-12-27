import { z } from 'zod';

import { eventDraft } from './criteria.js';
import { placeOption } from './geography.js';

export const issue = z.enum([
  'date',
  'location',
  'budget',
  'time',
  'occasion',
  'duration',
  'activities',
  'adults',
]);
export type PlanningIssue = z.infer<typeof issue>;
const pending = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('essentials'),
    missing: z.array(z.enum(['occasion', 'date', 'location'])),
    resumeSearch: z.boolean(),
  }),
  z.strictObject({ kind: z.literal('groupBudget') }),
  z.strictObject({
    kind: z.literal('resolve'),
    missing: z.array(issue).max(issue.options.length),
    amount: z.int().nonnegative().optional(),
    cap: z.boolean().optional(),
    intent: z.enum(['required', 'preferred']).optional(),
    places: z.array(placeOption).max(10).optional(),
  }),
]);
const revision = z.int().nonnegative();
export const planRequest = z.strictObject({
  message: z.string().trim().min(1).max(2000),
  revision,
  criteria: eventDraft,
  pendingQuestion: pending.optional(),
  hasCurrentResults: z.boolean(),
  conversationVersion: z.literal(2).optional(),
  reviewingDate: z.literal(true).optional(),
  actions: z
    .array(z.enum(['widen', 'back', 'decline']))
    .max(3)
    .optional(),
  groupComposition: z.enum(['boys', 'girls', 'mixed']).nullish(),
});
const nullable = eventDraft.shape;
const patch = z.strictObject({
  occasion: nullable.occasion.unwrap().optional(),
  date: nullable.date.unwrap().optional(),
  location: nullable.location.unwrap().optional(),
  locationPreference: nullable.locationPreference.unwrap().optional(),
  childCount: nullable.childCount.unwrap().optional(),
  birthdayChildAge: nullable.birthdayChildAge,
  childAges: nullable.childAges.unwrap().optional(),
  adultCount: nullable.adultCount.unwrap().optional(),
  adultPlan: nullable.adultPlan.unwrap().optional(),
  preferredTime: nullable.preferredTime.unwrap().optional(),
  durationMinutes: nullable.durationMinutes.unwrap().optional(),
  activityDescription: nullable.activityDescription,
  interests: nullable.interests.unwrap().optional(),
  budget: nullable.budget.unwrap().optional(),
  food: nullable.food.unwrap().optional(),
});
export const suggestions = z.strictObject({
  childCount: nullable.childCount.unwrap().optional(),
  childAges: z
    .strictObject({ min: z.int().nonnegative().max(32767), max: z.int().nonnegative().max(32767) })
    .refine((a): boolean => a.min <= a.max)
    .optional(),
  adultCount: nullable.adultCount.unwrap().optional(),
  date: z.iso.date().optional(),
});
export type Suggestions = z.infer<typeof suggestions>;
export const comparisonIntent = z.strictObject({
  focus: z.enum(['overall', 'food', 'price', 'supervision', 'ages', 'time']),
  references: z.array(z.string().trim().min(1).max(120)).max(3),
});
export const planResponse = z.strictObject({
  revision,
  patch,
  proposal: patch.optional(),
  action: z.enum(['widen', 'back', 'decline']).optional(),
  groupComposition: z.enum(['boys', 'girls', 'mixed']).nullish(),
  suggestions: suggestions.optional(),
  comparison: comparisonIntent.optional(),
  question: z
    .object({
      reference: z.string().max(120),
      field: z.enum(['cake', 'food', 'price', 'supervision', 'time']),
    })
    .optional(),
  place: placeOption.optional(),
  reply: z.string(),
  pendingQuestion: pending.optional(),
  searchRequested: z.boolean(),
  outcome: z.enum(['updated', 'clarification', 'unsupported']),
});
export type PlanRequest = z.infer<typeof planRequest>;
export type PlanResponse = z.infer<typeof planResponse>;

const positions = [
  /^(?:one|first|eins?|erste[nmrs]?)$/,
  /^(?:two|second|zwei|zweite[nmrs]?)$/,
  /^(?:three|third|drei|dritte[nmrs]?)$/,
  /^(?:four|fourth|vier|vierte[nmrs]?)$/,
  /^(?:five|fifth|fünf|fünfte[nmrs]?)$/,
  /^(?:six|sixth|sechs|sechste[nmrs]?)$/,
  /^(?:seven|seventh|sieben|sieb(?:en)?te[nmrs]?)$/,
  /^(?:eight|eighth|acht|achte[nmrs]?)$/,
  /^(?:nine|ninth|neun|neunte[nmrs]?)$/,
  /^(?:ten|tenth|zehn|zehnte[nmrs]?)$/,
];

/**
 * Resolve a complete English or German positional reference without matching inside titles.
 * @param reference - Verbatim reference to an option or an interest position.
 * @returns One-based position, or undefined for a name.
 */
export function positionOf(reference: string): number | undefined {
  const token = reference
    .toLowerCase()
    .trim()
    .replace(/^(?:the|die|der|das|den|dem|des) /, '')
    .replace(/^(?:option|activity|offer|aktivität|angebot|nummer|number|nr\.?) /, '')
    .replace(/ (?:one|option|activity|offer|aktivität|angebot|veranstaltung|choice)$/, '');
  const digits = token.match(/^#?(\d+)(?:st|nd|rd|th|\.)?$/);
  if (digits) return Number(digits[1]);
  const index = positions.findIndex((pattern): boolean => pattern.test(token));
  return index < 0 ? undefined : index + 1;
}
export const sample =
  'We’re planning a birthday for our daughter. She wants to invite five friends. They’re all aged 7–10. We’d like to bring our own food and cake.';
