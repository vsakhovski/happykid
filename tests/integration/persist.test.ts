import { expect, test } from 'vitest';

import { fixtureTime, parseFixtures, readFixtures } from '../../apps/api/src/catalog/fixtures.js';
import { restoreCatalog } from '../../apps/api/src/catalog/persist.js';
import { withCatalog } from './catalog-db.js';

test('parameterized catalog rows round-trip points, arrays, JSON, dates and unknowns', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    const data = parseFixtures({
      places: [
        {
          id: 'fixture:bonn:p',
          market: 'de-bonn',
          kind: 'city',
          canonical_name: 'Bonn',
          reference_point: [7, 50],
        },
      ],
      venues: [
        {
          id: 'fixture:bonn:v',
          name: "Demo's Café",
          admin_place_id: 'fixture:bonn:p',
          street_address: 'Demo 1',
          location: [7.1, 50.7],
          postal_code: '01234',
          timezone: 'Europe/Berlin',
          last_verified_at: fixtureTime,
        },
      ],
      offerings: [
        {
          id: 'fixture:bonn:o',
          venue_id: 'fixture:bonn:v',
          title: 'Clay',
          format_id: 'workshop',
          occasion_ids: ['birthday'],
          valid_from: '2027-04-01',
          food_policy: { outsideCake: false },
        },
      ],
      sources: [{ id: 'fixture:bonn:s', canonical_url: 'https://demo.invalid/', language: 'en' }],
      evidence: [
        {
          id: 'fixture:bonn:e',
          source_id: 'fixture:bonn:s',
          offering_id: 'fixture:bonn:o',
          fact_key: 'food.outsideCake',
          normalized_value: false,
          excerpt: 'No cake.',
          observed_at: fixtureTime,
          expires_at: '2027-04-08T10:00:00+02:00',
          verification_method: 'fixture',
        },
      ],
    });
    await restoreCatalog(db, data);
    const { rows } =
      await db.query(`SELECT name,postal_code,ST_X(location::geometry) AS lon,ST_Y(location::geometry) AS lat,
    description_hash,valid_from::text,occasion_ids,food_policy,price_rules,normalized_value FROM venues v
    JOIN offerings o ON o.venue_id = v.id JOIN evidence e ON e.offering_id = o.id`);
    expect(rows).toEqual([
      {
        name: "Demo's Café",
        postal_code: '01234',
        lon: 7.1,
        lat: 50.7,
        description_hash: null,
        valid_from: '2027-04-01',
        occasion_ids: ['birthday'],
        food_policy: { outsideCake: false },
        price_rules: null,
        normalized_value: false,
      },
    ]);
  }));

test('fixture points preserve the 10 km boundary and venue history in PostGIS', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    await restoreCatalog(db, await readFixtures());
    const { rows } = await db.query(`SELECT ST_Distance(location,reference_point) AS metres,
    ST_DWithin(location,reference_point,10000) AS within, admin_place_id
    FROM venues v CROSS JOIN places p WHERE p.id='fixture:bonn:53111'
    AND v.id IN ('fixture:bonn:maze','fixture:bonn:edge','fixture:bonn:far','fixture:bonn:kite')
    ORDER BY metres`);
    expect(rows.map((r): unknown[] => [r.metres, r.within])).toEqual([
      [9999, true],
      [10000, true],
      [10001, false],
      [12500, false],
    ]);
    expect(rows.every((r): boolean => r.admin_place_id === 'fixture:bonn:city')).toBe(true);
    const history =
      await db.query(`SELECT old.normalized_value AS before, current.normalized_value AS after
    FROM evidence old JOIN evidence current ON old.superseded_by_id=current.id`);
    expect(history.rows).toMatchObject([
      { before: [{ amount: 21000 }], after: [{ amount: 22000 }] },
    ]);
  }));
