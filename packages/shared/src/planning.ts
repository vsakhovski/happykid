import {z} from 'zod';
import {eventDraft} from './criteria.js';
import {placeOption} from './geography.js';

const pending=z.discriminatedUnion('kind',[
 z.strictObject({kind:z.literal('essentials'),missing:z.array(z.enum(['occasion','date','location'])),resumeSearch:z.boolean()}),
 z.strictObject({kind:z.literal('groupBudget')})
]);
const revision=z.int().nonnegative();
export const planRequest=z.strictObject({message:z.string().trim().min(1).max(2000),revision,criteria:eventDraft,
 pendingQuestion:pending.optional(),hasCurrentResults:z.boolean()});
const patch=z.strictObject({occasion:eventDraft.shape.occasion.unwrap().optional(),date:z.iso.date().optional(),
 location:eventDraft.shape.location.unwrap().optional(),locationPreference:z.literal('preferred').nullable().optional(),
 childCount:z.int().positive().optional(),childAges:eventDraft.shape.childAges.unwrap().optional(),
 adultCount:z.int().nonnegative().optional(),interests:eventDraft.shape.interests.unwrap().optional(),
 budget:eventDraft.shape.budget.unwrap().optional(),food:eventDraft.shape.food.unwrap().optional()});
export const planResponse=z.strictObject({revision,patch,place:placeOption.optional(),reply:z.string(),
 pendingQuestion:pending.optional(),searchRequested:z.boolean(),outcome:z.enum(['updated','clarification','unsupported'])});
export type PlanRequest=z.infer<typeof planRequest>;
export type PlanResponse=z.infer<typeof planResponse>;
export const sample='We’re planning a birthday for our daughter. She wants to invite five friends. They’re all aged 7–10. We’d like to bring our own food and cake.';
