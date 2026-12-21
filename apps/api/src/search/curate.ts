import { defined } from '@happykid/shared/defined';
import { metrics } from '@opentelemetry/api';
import { z } from 'zod';

import { config, type Item } from './rank.js';

const meter = metrics.getMeter('happykid-api');
export const duration = meter.createHistogram('search.duration', { unit: 's' });
export const outcomes = meter.createHistogram('search.count');
/**
 * Limit optional provider work and measure its outcome.
 *
 * @param operation - Telemetry operation name.
 * @param fn - Asynchronous provider call.
 * @returns Provider value or undefined on failure.
 */
export async function bounded<T>(operation: string, fn: () => Promise<T>): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const start = performance.now();
  let outcome = 'fallback';
  try {
    const value = await Promise.race([
      fn(),
      new Promise<undefined>((resolve): void => {
        timer = setTimeout((): void => resolve(undefined), config.timeout);
      }),
    ]);
    if (value !== undefined) outcome = 'success';
    return value;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
    duration.record((performance.now() - start) / 1000, { operation, outcome });
  }
}

const selection = z.strictObject({
  picks: z
    .array(
      z.strictObject({
        offeringId: z.string(),
        angle: z.string(),
        reasonCodes: z.array(z.literal('description')).length(1),
        evidenceIds: z.array(z.string()).length(1),
      }),
    )
    .length(3),
});
type Candidate = Pick<Item, 'description' | 'title' | 'format'> &
  Pick<Item['result'], 'matches' | 'requirements' | 'price'> & {
    offeringId: string;
    evidenceId?: string;
    food: Item['facts']['offer']['food_policy'];
  };
function candidate(i: Item): Candidate {
  return {
    offeringId: i.result.offeringId,
    description: i.description,
    evidenceId: i.descriptionId,
    title: i.title,
    format: i.format,
    matches: i.result.matches,
    requirements: i.result.requirements,
    price: i.result.price,
    food: i.facts.offer.food_policy,
  };
}
export type Curator = (input: Candidate[]) => Promise<unknown>;

// Only approved English angles can be rendered for these recorded offers.
const angles = new Map(
  [
    ['clay', 'Create a pottery keepsake'],
    ['music', 'Perform a concert together'],
    ['orbit', 'Explore the planets'],
    ['edge', 'Paint a personal tote bag'],
  ].map(([id, label]): [string, string] => ['fixture:bonn:' + id + ':party', defined(label)]),
);
const titles = new Map([
  ['fixture:bonn:clay:party', 'Paint a pottery keepsake'],
  ['fixture:bonn:music:party', 'Little concert'],
  ['fixture:bonn:orbit:party', 'Planet explorers'],
  ['fixture:bonn:edge:party', 'Paint a tote bag'],
]);
const recorded: Curator = async (input): Promise<unknown> => ({
  picks: [...angles]
    .filter(([id]): boolean => input.some((c): boolean => c.offeringId === id))
    .slice(0, 3)
    .map(
      ([offeringId, angle]): {
        offeringId: string;
        angle: string;
        reasonCodes: string[];
        evidenceIds: (string | undefined)[];
      } => ({
        offeringId,
        angle,
        reasonCodes: ['description'],
        evidenceIds: [defined(input.find((c): boolean => c.offeringId === offeringId)).evidenceId],
      }),
    ),
});

/**
 * Validate featured choices against close candidates.
 *
 * @param rows - Ranked offers.
 * @param provider - Provider for this operation.
 * @returns Approved picks or an empty list.
 */
export async function curate(
  rows: Item[],
  provider = recorded,
): Promise<z.infer<typeof selection>['picks']> {
  const seen = new Set<string>();
  const list: Item[] = [];
  for (const row of rows) {
    if (seen.has(row.result.venueId)) continue;
    seen.add(row.result.venueId);
    list.push(row);
    if (list.length === config.limit) break;
  }
  if (list.length < 4 || defined(list[2]).group !== defined(list[3]).group) return [];
  return (
    (await bounded(
      'curation',
      async (): Promise<z.infer<typeof selection>['picks'] | undefined> => {
        const parsed = selection.safeParse(await provider(list.map(candidate)));
        if (parsed.success) {
          const picks = parsed.data.picks;
          if (
            new Set(picks.map((p): string => p.offeringId)).size === 3 &&
            picks.every((p, n): boolean | undefined => {
              const i = list.find((x): boolean => x.result.offeringId === p.offeringId);
              return (
                i &&
                i.group === defined(list[n]).group &&
                i.descriptionId === p.evidenceIds[0] &&
                titles.get(p.offeringId) === i.title &&
                angles.get(p.offeringId) === p.angle &&
                defined(i.confidence) >= defined(defined(list[n]).confidence)
              );
            })
          )
            return picks;
        }
        outcomes.record(1, { kind: 'invalid_selection' });
        return undefined;
      },
    )) ?? []
  );
}
