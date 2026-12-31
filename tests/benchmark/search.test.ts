import os from 'node:os';

import { defined } from '@happykid/shared/defined';
import { searchRequest } from '@happykid/shared/search';
import type pg from 'pg';
import { expect, test } from 'vitest';

import { backfill, fixtureEmbeddings } from '../../apps/api/src/catalog/embeddings.js';
import { readFixtures } from '../../apps/api/src/catalog/fixtures.js';
import { restoreCatalog } from '../../apps/api/src/catalog/persist.js';
import { geographicCandidates } from '../../apps/api/src/geography/candidates.js';
import { load } from '../../apps/api/src/search/catalog.js';
import { createSearch } from '../../apps/api/src/search/index.js';
import { withCatalog } from '../integration/catalog-db.js';

test(
  '10k isolated birthday packages',
  (): Promise<void> =>
    withCatalog(async (db): Promise<void> => {
      await restoreCatalog(db, await readFixtures());
      await db.query(`
 INSERT INTO venues SELECT (jsonb_populate_record(v,jsonb_build_object(
   'id','fixture:bonn:v'||n,'admin_place_id',CASE WHEN n<=2 THEN 'fixture:bonn:beuel'
    ELSE 'fixture:bonn:bad' END))).*
 FROM venues v CROSS JOIN generate_series(1,1000)n WHERE v.id='fixture:bonn:clay';
 INSERT INTO offerings SELECT (jsonb_populate_record(o,jsonb_build_object(
   'id',v.id||':'||n,'venue_id',v.id))).*
 FROM offerings o CROSS JOIN venues v CROSS JOIN generate_series(1,10)n
 WHERE o.id='fixture:bonn:clay:party' AND v.id ~ ':v[0-9]+$';
 INSERT INTO evidence SELECT (jsonb_populate_record(e,jsonb_build_object(
   'id',v.id||':'||e.fact_key,'venue_id',v.id))).*
 FROM evidence e CROSS JOIN venues v WHERE e.venue_id='fixture:bonn:clay' AND v.id ~ ':v[0-9]+$';
 INSERT INTO evidence SELECT (jsonb_populate_record(e,jsonb_build_object(
   'id',o.id||':'||e.fact_key,'offering_id',o.id))).*
 FROM evidence e CROSS JOIN offerings o WHERE e.offering_id='fixture:bonn:clay:party'
 AND e.fact_key IN ('identity','price','source.kind','highlight') AND e.superseded_by_id IS NULL AND o.id ~ ':v[0-9]+:';
 UPDATE venues SET archived_at=now() WHERE id !~ ':v[0-9]+$';
 ANALYZE venues; ANALYZE offerings; ANALYZE evidence;`);
      await backfill(db, fixtureEmbeddings());
      await db.query('ANALYZE venue_embeddings');
      console.log(os.cpus()[0]?.model, os.totalmem(), process.version);
      let sql = 0,
        plans = true;
      const explained = new Set<string>();
      const wrapped = {
        query: async (q: string, args: unknown[]): Promise<import('pg').QueryResult> => {
          if (
            plans &&
            !explained.has(q) &&
            (q.includes('<=>') || q.includes('FROM evidence')) &&
            explained.add(q)
          )
            console.log(
              (await db.query('EXPLAIN ' + q, args)).rows
                .map((x): unknown => x['QUERY PLAN'].split('  (')[0].slice(0, 90))
                .slice(0, 8),
            );
          const t = performance.now();
          const r = await db.query(q, args);
          sql += performance.now() - t;
          return r;
        },
      } as unknown as pg.PoolClient;
      const search = createSearch(wrapped, 10);
      const excluded = await search(
        searchRequest.parse({
          revision: 1,
          criteria: {
            occasion: 'birthday',
            date: '2027-04-18',
            location: { kind: 'city', placeId: 'fixture:bonn:city' },
            excludedInterests: ['painting'],
          },
        }),
      );
      expect(excluded.eligibleOfferingCount).toBe(0);
      expect(excluded.alternatives ?? []).toHaveLength(0);
      for (const [area, required, semantic] of [
        ['city', false, false],
        ['city', false, true],
        ['beuel', false, false],
        ['bad', false, false],
        ['beuel', true, false],
      ] as const) {
        const location = {
          kind: area === 'city' ? 'city' : 'district',
          placeId: 'fixture:bonn:' + area,
        };
        const req = searchRequest.parse({
          revision: 1,
          criteria: {
            occasion: 'birthday',
            date: '2027-04-18',
            location,
            locationPreference: required ? 'required' : null,
            activityDescription: semantic ? { value: 'make a keepsake' } : null,
          },
        });
        for (const split of area === 'city' || required ? [false] : [false, true]) {
          const times: number[] = [],
            queries: number[] = [];
          for (let iteration = -2; iteration < 20; iteration++) {
            sql = 0;
            const t = performance.now();
            const res = await search(
              split
                ? { ...req, criteria: { ...req.criteria, locationPreference: 'required' } }
                : req,
            );
            expect(res.eligibleOfferingCount).toBe(
              area === 'city' ? 10000 : area === 'beuel' ? 20 : 9980,
            );
            if (!required && area === 'beuel') {
              if (split) {
                const geo = await geographicCandidates(wrapped, { location }, 10);
                const other = await load(
                  wrapped,
                  geo.candidates
                    .filter((x): boolean => !x.withinSelectedArea)
                    .map((x): string => x.venueId),
                  req.criteria,
                );
                expect(
                  other.items.filter((i): boolean => i.result.eligibility === 'eligible'),
                ).toHaveLength(9980);
              } else expect(res.widening?.additionalOfferingCount).toBe(9980);
            }
            if (iteration >= 0) {
              times.push(performance.now() - t);
              queries.push(sql);
            }
            if (semantic || area !== 'city') plans = false;
          }
          console.log({
            area,
            required,
            semantic,
            split,
            dbP95: Math.round(defined(queries.sort((a, b): number => a - b)[18])),
            totalP95: Math.round(defined(times.sort((a, b): number => a - b)[18])),
          });
        }
      }
    }),
  240000,
);
