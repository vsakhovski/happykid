import { createHash, createHmac, randomBytes } from 'node:crypto';

import { defined } from '@happykid/shared/defined';
import type { ReasonCode } from '@happykid/shared/eligibility';
import { startDistance } from '@happykid/shared/schedule';
import type { SearchCard } from '@happykid/shared/search';
import type { SearchRequest, SearchResult } from '@happykid/shared/search';
import type { Span } from '@opentelemetry/api';

import { fixtureEmbeddings, validVector } from '../catalog/embeddings.js';
import { normalizeDescription } from '../catalog/fixtures.js';
import { createGeography } from '../geography/index.js';
import type { Database } from '../geography/lookup.js';
import { load } from './catalog.js';
import { bounded, curate, type Curator, duration, outcomes } from './curate.js';
import { config, type Item, order, score, timeFit } from './rank.js';

/**
 * Signals that pagination must restart with fresh results.
 *
 * @example
 * `throw new Restart();`
 */
export class Restart extends Error {}
type Cursor = { page: number; vector: string; featured: string[]; fingerprint: string };
const id = (i: Item): string => i.result.offeringId;
const venue = (i: Item): string => i.result.venueId;
// Explain only offers for this occasion. Count date conflicts first so a package
// that is closed that day never suggests that attendance was the problem.
function explainEmpty(
  items: Item[],
  local: Set<string>,
  canCompare: boolean,
): NonNullable<SearchResult['emptySearch']> {
  const summary: NonNullable<SearchResult['emptySearch']> = {
    occasionOffers: 0,
    dateConflicts: 0,
    ageConflicts: 0,
  };
  if (canCompare) summary.wider = { uncertain: 0, alternatives: 0 };
  for (const item of items) {
    const { eligibility, requirements } = item.result;
    if (!local.has(venue(item))) {
      if (summary.wider) {
        if (eligibility === 'needsConfirmation') summary.wider.uncertain++;
        if (eligibility === 'alternative') summary.wider.alternatives++;
      }
      continue;
    }
    const conflicts = requirements.filter((r): boolean => r.status === 'contradicted');
    if (conflicts.some((r): boolean => r.reasonCode === 'occasion')) continue;
    summary.occasionOffers++;
    if (conflicts.some((r): boolean => ['validity', 'closed', 'schedule'].includes(r.reasonCode))) {
      summary.dateConflicts++;
      continue;
    }
    for (const rule of conflicts) {
      const { min, max, requested, reasonCode } = rule;
      if (reasonCode === 'admission_age') summary.ageConflicts++;
      if (reasonCode === 'supervision' && min !== undefined)
        summary.minimumAdults = Math.min(summary.minimumAdults ?? min, min);
      if (reasonCode !== 'child_capacity' && reasonCode !== 'total_capacity') continue;
      const children = reasonCode === 'child_capacity';
      if (min !== undefined && requested !== undefined && requested < min) {
        const key = children ? 'minimumChildren' : 'minimumParticipants';
        summary[key] = Math.min(summary[key] ?? min, min);
      } else if (max !== undefined) {
        const key = children ? 'maximumChildren' : 'maximumParticipants';
        summary[key] = Math.max(summary[key] ?? max, max);
      }
    }
  }
  return summary;
}
const digest = (v: unknown): string =>
  createHash('sha256').update(JSON.stringify(v)).digest('base64url');

/**
 * Bind geographic filtering, ranking and pagination to the catalog.
 *
 * @param db - Database query service.
 * @param radius - Postal radius in kilometres.
 * @param provider - Provider for this operation.
 * @param curator - Optional featured selection provider.
 * @returns Search operation.
 */
export function createSearch(
  db: Database,
  radius: number,
  provider = fixtureEmbeddings(),
  curator?: Curator,
): (request: SearchRequest, parent?: Span) => Promise<SearchResult> {
  const geography = createGeography(db, { DEFAULT_POSTAL_RADIUS_KM: radius });
  const key = randomBytes(32);
  // Only immutable recorded vectors indexed by content. Never retain search text.
  const vectors = new Map<string, number[]>();
  return async function search(
    { criteria: c, revision, cursor, layout }: SearchRequest,
    parent?: Span,
  ): Promise<SearchResult> {
    const start = performance.now();
    const sign = (payload: string): string =>
      createHmac('sha256', key)
        .update(JSON.stringify([config.version, c, revision, payload]))
        .digest('base64url');
    let prior: Cursor | undefined;
    if (cursor) {
      const [payload, mac, ...rest] = cursor.split('.');
      if (!payload || rest.length || mac !== sign(payload)) throw new Restart();
      prior = JSON.parse(Buffer.from(payload, 'base64url').toString());
    }
    const geo = await geography.candidates(
      { location: c.location, locationPreference: c.locationPreference },
      parent,
    );
    const local = new Set(
      geo.candidates.filter((x): boolean => x.withinSelectedArea).map((x): string => x.venueId),
    );
    const { items, card, hydrate } = await load(
      db,
      geo.candidates.map((x): string => x.venueId),
      c,
    );
    const eligible: Item[] = [],
      alternatives: Item[] = [],
      uncertain: Item[] = [],
      outside: Item[] = [];
    const reasons = new Map<ReasonCode, number>();
    for (const i of items) {
      const r = i.result;
      if (!local.has(venue(i))) {
        if (r.eligibility === 'eligible') outside.push(i);
      } else if (r.eligibility === 'eligible') eligible.push(i);
      else if (r.eligibility === 'alternative') alternatives.push(i);
      else if (r.eligibility === 'needsConfirmation') uncertain.push(i);
      else {
        const codes = new Set(
          [
            ...r.requirements.filter((x): boolean => x.status === 'contradicted'),
            ...r.matches.filter(
              (x): boolean => x.strength === 'required' && x.match === 'mismatch',
            ),
          ].map((x): ReasonCode => x.reasonCode),
        );
        for (const code of codes) reasons.set(code, (reasons.get(code) ?? 0) + 1);
      }
    }
    duration.record((performance.now() - start) / 1000, { operation: 'retrieve_evaluate' });
    const all = [...eligible, ...uncertain, ...alternatives];
    const rankStart = performance.now();
    const query = [
      ...new Set(
        [
          c.activityDescription?.value ?? '',
          ...c.interests
            .filter((i): boolean => i.strength !== 'required')
            .map((i): string => i.value)
            .sort(),
        ]
          .filter(Boolean)
          .map((s): string => normalizeDescription(s).toLowerCase()),
      ),
    ].join(' ');
    let vector = '';
    const ids = [...new Set(all.filter((i): string | undefined => i.description).map(venue))];
    const similarities =
      ids.length && query && (!prior || prior.vector)
        ? await bounded(
            'semantic',
            async (): Promise<{ v: number[]; values: Map<string, number> } | undefined> => {
              const v = prior ? vectors.get(prior.vector) : (await provider.embed([query]))[0];
              if (!validVector(v)) return;
              const { rows } = await db.query<{ id: string; fit: number }>(
                `SELECT v.id,1-(e.embedding <=> $1::vector) fit
        FROM venue_embeddings e JOIN venues v ON v.id=e.venue_id
        WHERE v.id=ANY($2) AND e.model_id=$3 AND v.archived_at IS NULL
          AND e.description_hash=v.description_hash`,
                [JSON.stringify(v), ids, provider.modelId],
              );
              return {
                v,
                values: new Map(
                  rows.map((x): [string, number] => [x.id, Math.max(0, Math.min(1, x.fit))]),
                ),
              };
            },
          )
        : undefined;
    if (similarities) {
      vector = digest(similarities.v);
      vectors.set(vector, similarities.v);
    }
    if (prior && prior.vector !== vector) throw new Restart();
    for (const i of all) score(i, c, similarities?.values.get(venue(i)));
    const ranked = order(eligible),
      pending = order(uncertain);
    const penalties = new Map(
      alternatives.map(
        (i): readonly [Item, { readonly count: number; readonly severity: number }] => {
          const misses = i.result.matches.filter(
            (m): boolean => m.strength === 'required' && m.match === 'mismatch',
          );
          const severity = misses.reduce((sum, m): number => {
            if (m.criterion === 'budget')
              return (
                sum +
                Math.min(
                  1,
                  (m.excessMinor ?? 0) / Math.max(1, (m.amountMinor ?? 0) * config.overrun),
                )
              );
            if (m.criterion === 'startTime') {
              const delta = startDistance(c, i.facts, 1440);
              m.requestedWindow = defined(c.preferredTime).value;
              if (delta < 1440) m.differenceMinutes = delta;
              return sum + 1 - timeFit(delta);
            }
            if (m.criterion === 'duration') {
              const { min, max } = defined(c.durationMinutes).value,
                n = defined(i.facts.offer.duration_minutes);
              m.requestedWindow = defined(c.durationMinutes).value;
              m.actualMinutes = n;
              m.differenceMinutes = Math.max((min ?? n) - n, n - (max ?? n));
              return sum + 1 - timeFit(m.differenceMinutes);
            }
            return sum + 1;
          }, 0);
          return [i, { count: misses.length, severity }] as const;
        },
      ),
    );
    const other = order(alternatives).sort((a, b): number => {
      const x = defined(penalties.get(a)),
        y = defined(penalties.get(b));
      return x.count - y.count || x.severity - y.severity;
    });
    duration.record((performance.now() - rankStart) / 1000, { operation: 'rank' });
    const fingerprint = digest([layout, ranked.map(id), pending.map(id), other.map(id)]);
    if (prior && prior.fingerprint !== fingerprint) throw new Restart();
    const picks = prior ? [] : await curate(ranked, curator);
    const featured =
      prior?.featured ??
      (picks.length
        ? picks.map((p): string => p.offeringId)
        : ranked
            .filter(
              (i, n): boolean =>
                n < 3 && ranked.findIndex((x): boolean => venue(x) === venue(i)) === n,
            )
            .map(id));
    const ordered = [
      ...featured.map((k): Item => defined(ranked.find((i): boolean => id(i) === k))),
      ...ranked.filter((i): boolean => !featured.includes(id(i))),
    ];
    const page = prior?.page ?? 0;
    const count = new Set(eligible.map(venue)).size;
    const target = geo.wideningTarget;
    const emptySearch = all.length === 0 ? explainEmpty(items, local, !!target) : undefined;
    const wider = emptySearch?.wider;
    // The planner shares one page budget across all three eligibility groups.
    const planner = layout === 'planner';
    const offset = page === 0 ? 0 : 3 + (page - 1) * 10;
    const end = offset + (page === 0 ? 3 : 10);
    const slice = (items: Item[], preceding: number, legacySize: number): Item[] => {
      if (!planner) return items.slice(page * legacySize, (page + 1) * legacySize);
      return items.slice(Math.max(0, offset - preceding), Math.max(0, end - preceding));
    };
    const recommendations = slice(ordered, 0, 5);
    const checking = slice(pending, ordered.length, 3);
    const alternativesPage = slice(other, ordered.length + pending.length, 3);
    await hydrate([...recommendations, ...checking, ...alternativesPage]);
    const result: SearchResult = {
      revision,
      area: geo.area,
      needsConfirmationOfferingCount: uncertain.length,
      eligibleVenueCount: count,
      eligibleOfferingCount: eligible.length,
      emptySearch,
      wideningTarget:
        wider && !outside.length && !wider.uncertain && !wider.alternatives ? undefined : target,
      limitingReasons: [...reasons].map(
        ([reasonCode, count]): { reasonCode: ReasonCode; count: number } => ({ reasonCode, count }),
      ),
      recommendations: recommendations.map((i): SearchCard =>
        card(
          i,
          featured.includes(id(i)),
          picks.find((p): boolean => p.offeringId === id(i))?.angle,
        ),
      ),
      alternativeOfferingCount: other.length,
      alternatives: alternativesPage.map((i): SearchCard => card(i, false)),
      needsConfirmation: checking.map((i): SearchCard => card(i, false)),
    };
    if (target && outside.length) {
      const important = new Set<string>(),
        met = new Set<string>();
      for (const i of [...eligible, ...outside])
        for (const m of i.result.matches)
          if (m.strength === 'important' && m.reasonCode !== 'food_policy') {
            const name = m.criterion === 'interest' ? defined(m.value) : m.criterion;
            important.add(name);
            if (local.has(venue(i)) && m.match === 'strong') met.add(name);
          }
      const unmet = [...important].filter((x): boolean => !met.has(x));
      if (count < 5 || c.locationPreference === 'preferred' || unmet.length)
        result.widening = {
          target,
          unmet,
          additionalVenueCount: new Set(outside.map(venue)).size,
          additionalOfferingCount: outside.length,
          prominence: count < 3 ? 'prominent' : count < 5 ? 'inline' : 'compact',
        };
    }
    if (
      planner
        ? end < all.length
        : (page + 1) * 5 < ordered.length || (page + 1) * 3 < Math.max(pending.length, other.length)
    ) {
      const payload = Buffer.from(
        JSON.stringify({ page: page + 1, featured, vector, fingerprint }),
      ).toString('base64url');
      result.nextCursor = payload + '.' + sign(payload);
    }
    for (const [kind, n] of Object.entries({
      eligible: eligible.length,
      uncertain: uncertain.length,
      alternatives: other.length,
      excluded: items.length - all.length - outside.length,
      widening: result.widening?.additionalVenueCount ?? 0,
    }))
      outcomes.record(n, { kind, version: config.version });
    duration.record((performance.now() - start) / 1000, { operation: 'search' });
    return result;
  };
}
