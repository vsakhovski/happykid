import type { PlaceKind } from '@happykid/shared/geography';
import { expect, test, vi } from 'vitest';

import { readFixtures } from '../../apps/api/src/catalog/fixtures.js';
import { restoreCatalog } from '../../apps/api/src/catalog/persist.js';
import {
  geographicCandidates,
  type GeographicResult,
  InvalidLocation,
} from '../../apps/api/src/geography/candidates.js';
import { createGeography } from '../../apps/api/src/geography/index.js';
import { withCatalog } from './catalog-db.js';

const area = (
  id: string,
  kind: PlaceKind = 'district',
): { kind: 'city' | 'district' | 'postalCode'; placeId: string } => ({
  kind,
  placeId: 'fixture:bonn:' + id,
});
const local = (result: GeographicResult): string[] =>
  result.candidates.filter((c): boolean => c.withinSelectedArea).map((c): string => c.venueId);

test('only flexible local searches offer the verified city and never change the selected area', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    await restoreCatalog(db, await readFixtures());
    const { lookup, candidates } = createGeography(db, { DEFAULT_POSTAL_RADIUS_KM: 5 });
    const location = area('beuel');
    const city = area('city', 'city');
    const metro = await candidates({ location: city });
    expect(metro.wideningTarget).toBeUndefined();
    const strict = await candidates({ location, locationPreference: 'required' });
    expect(strict.wideningTarget).toBeUndefined();
    expect(strict.candidates).toHaveLength(4);
    for (const locationPreference of ['preferred', null, undefined]) {
      const result = await candidates({ location, locationPreference });
      expect(result.area).toEqual(strict.area);
      expect(result.wideningTarget).toEqual(city);
      expect(local(result)).toEqual(local(strict));
      expect(result.candidates.map((c): string => c.venueId)).toEqual(local(metro));
    }
    const postal = area('53111', 'postalCode');
    const zip = await candidates({ location: postal });
    expect(local(zip)).toHaveLength(15);
    expect(zip.wideningTarget).toEqual(city);
    expect(
      (await candidates({ location: postal, locationPreference: 'required' })).wideningTarget,
    ).toBeUndefined();
    for (const q of ['Demo quarter', '01234', 'Beu']) {
      await expect(candidates({ location: await lookup(q) })).rejects.toThrow(InvalidLocation);
    }
    await db.query(`INSERT INTO places (id,kind,market,parent_id,canonical_name,reference_point)
      VALUES ('fixture:bonn:empty','district','de-bonn','fixture:bonn:city','Empty','POINT(7 50)')`);
    const empty = area('empty');
    const required = await candidates({ location: empty, locationPreference: 'required' });
    expect(required.candidates).toEqual([]);
    expect(required.wideningTarget).toBeUndefined();
    const flexible = await candidates({ location: empty });
    expect(local(flexible)).toEqual([]);
    expect(flexible.wideningTarget).toEqual(city);
  }));

test('one candidate query partitions active venues across all supported areas without embeddings', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    await restoreCatalog(db, await readFixtures());
    const spy = vi.spyOn(db, 'query');
    try {
      const expected = [
        [area('city', 'city'), 21],
        [area('beuel'), 4],
        [area('beuel-mitte'), 1],
        [area('mitte'), 11],
        [area('bad'), 2],
        [area('53111', 'postalCode'), 19],
        [area('53225', 'postalCode'), 20],
        [area('53173', 'postalCode'), 16],
      ] as const;
      for (const [location, total] of expected) {
        spy.mockClear();
        const result = await geographicCandidates(db, { location }, 10);
        expect(spy).toHaveBeenCalledTimes(1);
        expect(local(result), location.placeId).toHaveLength(total);
        expect(result.candidates).toHaveLength(21);
        expect(new Set(result.candidates.map((c): string => c.venueId)).size).toBe(21);
        expect(result.candidates.some((c): boolean => c.venueId.endsWith(':retired'))).toBe(false);
        for (const c of result.candidates)
          expect(Object.keys(c).sort()).toEqual(['venueId', 'withinSelectedArea']);
      }
    } finally {
      spy.mockRestore();
    }
    const zip = await geographicCandidates(db, { location: area('53117', 'postalCode') }, 10);
    expect(local(zip)).toEqual(
      expect.arrayContaining([
        'fixture:bonn:maze',
        'fixture:bonn:edge',
        'fixture:bonn:far',
        'fixture:bonn:kite',
      ]),
    );
  }));

test('ZIP cutoff includes the boundary, keeps near misses separate and honors only the server setting', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    await restoreCatalog(db, await readFixtures());
    await db.query(`UPDATE venues SET location=ST_Project(
      (SELECT reference_point FROM places WHERE id='fixture:bonn:53111'),10010,0)
      WHERE id='fixture:bonn:kite'`);
    const location = area('53111', 'postalCode');
    const result = await geographicCandidates(db, { location }, 10);
    expect(result.area).toMatchObject({ mode: 'postalCode', defaultRadiusKm: 10, place: location });
    expect(local(result)).toContain('fixture:bonn:maze');
    expect(local(result)).toContain('fixture:bonn:edge');
    expect(
      result.candidates.filter((c): boolean => !c.withinSelectedArea).map((c): string => c.venueId),
    ).toEqual(['fixture:bonn:far', 'fixture:bonn:kite']);
    const strict = await geographicCandidates(db, { location, locationPreference: 'required' }, 10);
    expect(strict.candidates.map((c): string => c.venueId)).toEqual(local(result));
    expect(local(await geographicCandidates(db, { location }, 10.009999))).toHaveLength(20);
    expect(local(await geographicCandidates(db, { location }, 10.01))).toHaveLength(21);
    expect(local(await geographicCandidates(db, { location }, 5))).toHaveLength(15);
    expect(local(await geographicCandidates(db, { location: area('beuel') }, 5))).toHaveLength(4);
    expect(
      local(await geographicCandidates(db, { location: area('city', 'city') }, 5)),
    ).toHaveLength(21);
  }));

test('nested districts include descendants but exclude siblings, ancestors and unrelated markets', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    await restoreCatalog(db, await readFixtures());
    await db.query(`INSERT INTO places (id,kind,market,parent_id,canonical_name,reference_point) VALUES
      ('fixture:bonn:leaf','district','de-bonn','fixture:bonn:beuel-mitte','Leaf','POINT(7 50)'),
      ('fixture:bonn:sibling','district','de-bonn','fixture:bonn:beuel','Sibling','POINT(7 50)'),
      ('fixture:bonn:neighbor','city','de-bonn',NULL,'Neighbor','POINT(7 50)'),
      ('fixture:bonn:away','city','elsewhere',NULL,'Away','POINT(7 50)'),
      ('other','city','de-bonn',NULL,'Unrelated','POINT(7 50)');
      UPDATE venues SET admin_place_id='fixture:bonn:leaf' WHERE id='fixture:bonn:paper';
      UPDATE venues SET admin_place_id='fixture:bonn:sibling' WHERE id='fixture:bonn:mural';
      UPDATE venues SET admin_place_id='fixture:bonn:neighbor' WHERE id='fixture:bonn:kite';
      UPDATE venues SET admin_place_id='fixture:bonn:away' WHERE id='fixture:bonn:bread';
      INSERT INTO venues (id,name,admin_place_id,street_address,location,timezone,last_verified_at)
      VALUES ('other','Other','fixture:bonn:beuel','Demo','POINT(7 50)','Europe/Berlin',now())`);
    for (const id of ['leaf', 'beuel-mitte']) {
      const result = await geographicCandidates(db, { location: area(id) }, 10);
      expect(local(result)).toEqual(['fixture:bonn:paper']);
    }
    const district = await geographicCandidates(db, { location: area('beuel') }, 10);
    expect(local(district)).toHaveLength(4);
    expect(local(district)).toContain('fixture:bonn:paper');
    const city = await geographicCandidates(db, { location: area('city', 'city') }, 10);
    expect(local(city)).toHaveLength(20);
    expect(local(city)).toContain('fixture:bonn:kite');
    expect(local(city)).not.toContain('fixture:bonn:bread');
    for (const location of [
      null,
      area('beuel', 'city'),
      area('away', 'city'),
      area('missing'),
      { placeId: 'other', kind: 'city' },
      area('city', 'district'),
    ]) {
      await expect(geographicCandidates(db, { location }, 10)).rejects.toThrow(InvalidLocation);
    }
    await db.query("DELETE FROM places WHERE postal_code='53117'");
    await expect(
      geographicCandidates(db, { location: area('53117', 'postalCode') }, 10),
    ).rejects.toThrow(InvalidLocation);
    expect(local(await geographicCandidates(db, { location: area('city', 'city') }, 10))).toContain(
      'fixture:bonn:kite',
    );
  }));
