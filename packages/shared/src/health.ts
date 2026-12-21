import { z } from 'zod';

export const defaultPlanningTimeoutMs = 30_000;
export const planningTimeoutMs = z
  .int()
  .positive()
  .max(2_147_483_647 - 5_000);

export const live = z.strictObject({ status: z.literal('ok') });
export const readiness = z.strictObject({
  status: z.enum(['ready', 'unavailable']),
  planningMode: z.enum(['fixture', 'live', 'unavailable']).optional(),
  planningTimeoutMs: planningTimeoutMs.optional(),
  providerMode: z.literal('fixture'),
});
export type Readiness = z.infer<typeof readiness>;
