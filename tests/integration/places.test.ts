import { placeResolution } from '@happykid/shared/geography';
import { expect, test, vi } from 'vitest';

import { buildApp } from '../../apps/api/src/app.js';
import { readFixtures } from '../../apps/api/src/catalog/fixtures.js';
import { restoreCatalog } from '../../apps/api/src/catalog/persist.js';
import { lookupPlaces } from '../../apps/api/src/geography/lookup.js';
import { withCatalog } from './catalog-db.js';

test('GET /api/places resolves the supported catalog and keeps ambiguity distinct from completion', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    await restoreCatalog(db, await readFixtures());
    await db.query(`INSERT INTO places (id,kind,market,canonical_name,reference_point)
      VALUES ('fixture:bonn:external','city','other','Bonn','POINT(7 50)'),
             ('unrelated','city','de-bonn','Bonn','POINT(7 50)')`);
    const app = buildApp({
      radius: 7.5,
      level: 'silent',
      check: async (): Promise<true> => true,
      lookup: (q): Promise<import('@happykid/shared/geography').PlaceResolution> =>
        lookupPlaces(db, q),
    });
    try {
      async function get(q: string): Promise<import('@happykid/shared/geography').PlaceResolution> {
        const response = await app.inject('/api/places?q=' + encodeURIComponent(q));
        expect(response.statusCode).toBe(200);
        expect(response.headers['cache-control']).toBe('no-store');
        expect(response.headers['x-default-postal-radius-km']).toBe('7.5');
        return placeResolution.parse(response.json());
      }
      const exact = {
        Bonn: [' BONN ', 'Bundesstadt Bonn'],
        'Bad Godesberg': ['Godesberg', 'Bad Godesberg'],
        'Bonn-Zentrum': ['Bonn center', 'Bonn centre', 'Zentrum', 'Mitte'],
        Beuel: ['Bonn-Beuel', 'Beuel'],
        '53111 Bonn': ['53111', '53111 Bonn'],
        '53117 Bonn': ['53117'],
      };
      for (const [label, queries] of Object.entries(exact)) {
        for (const query of queries)
          expect(await get(query)).toMatchObject({ status: 'resolved', places: [{ label }] });
      }
      expect(await get('Beuel-Mitte')).toMatchObject({
        status: 'resolved',
        places: [{ parentLabel: 'Beuel' }],
      });
      expect(await get('Beu')).toEqual({
        status: 'suggestions',
        places: [
          { placeId: 'fixture:bonn:beuel', kind: 'district', label: 'Beuel', parentLabel: 'Bonn' },
          {
            placeId: 'fixture:bonn:beuel-mitte',
            kind: 'district',
            label: 'Beuel-Mitte',
            parentLabel: 'Beuel',
          },
        ],
      });
      expect(await get('Demo quarter')).toMatchObject({
        status: 'ambiguous',
        places: [{ label: 'Beuel' }, { label: 'Bonn-Zentrum' }],
      });
      expect((await get('531')).places).toHaveLength(3);
      expect(await get('01234')).toEqual({
        status: 'unknown',
        places: [],
        reason: 'unsupported_postal_code',
      });
      expect(await get('01234 Bonn')).toEqual({
        status: 'unknown',
        places: [],
        reason: 'unsupported_postal_code',
      });
      expect(await get('Elsewhere')).toEqual({
        status: 'unknown',
        places: [],
        reason: 'unknown_place',
      });
      await db.query("DELETE FROM places WHERE postal_code='53117'");
      expect((await get('53117')).status).toBe('unknown');
      expect((await get('Bonn')).status).toBe('resolved');
    } finally {
      await app.close();
    }
  }));

test('malformed lookups skip the database and dependency errors do not leak data', async (): Promise<void> => {
  const lookup = vi.fn(async (): Promise<never> => {
    throw Object.assign(Error('SECRET'), { code: 'ECONNREFUSED' });
  });
  const app = buildApp({ level: 'silent', check: async (): Promise<true> => true, lookup });
  try {
    for (const suffix of ['', '?q=', '?q=%20', '?q=a&q=b', '?q=a&radius=1', '?q=%00']) {
      const response = await app.inject('/api/places' + suffix);
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ code: 'invalid_query', field: 'q' });
    }
    expect(lookup).not.toHaveBeenCalled();
    for (const code of ['ECONNREFUSED', '57014', 'ETIMEDOUT', 'unexpected']) {
      lookup.mockRejectedValueOnce(Object.assign(Error('SECRET'), { code }));
      const response = await app.inject('/api/places?q=SECRET');
      expect(response.statusCode).toBe(code === 'unexpected' ? 500 : 503);
      expect(response.body).not.toContain('SECRET');
    }
  } finally {
    await app.close();
  }
});
