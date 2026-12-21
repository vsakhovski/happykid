import { z } from 'zod';

export const live = z.strictObject({ status: z.literal('ok') });
export const readiness = z.strictObject({
  status: z.enum(['ready', 'unavailable']),
  planningMode: z.enum(['fixture', 'live', 'unavailable']).optional(),
  providerMode: z.literal('fixture'),
});
export type Readiness = z.infer<typeof readiness>;
