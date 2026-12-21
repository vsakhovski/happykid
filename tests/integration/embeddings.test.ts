import { defined } from '@happykid/shared/defined';
import { expect, test } from 'vitest';

import { backfill, fixtureEmbeddings } from '../../apps/api/src/catalog/embeddings.js';
import { descriptionHash, readFixtures } from '../../apps/api/src/catalog/fixtures.js';
import { restoreCatalog } from '../../apps/api/src/catalog/persist.js';
import { withCatalog } from './catalog-db.js';

test('exact cosine probes and a model backfill preserve venue-level identity', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    const provider = fixtureEmbeddings();
    const [axis] = await provider.embed(['make a keepsake']);
    const { rows } = await db.query(
      `SELECT 1-($1::vector <=> $1::vector) AS same,
    1-($1::vector <=> $2::vector) AS orthogonal, 1-($1::vector <=> $3::vector) AS opposite`,
      [axis, [0, 1, ...defined(axis).slice(2)], defined(axis).map((n): number => -n)].map(
        (v): string => JSON.stringify(v),
      ),
    );
    expect(rows[0].same).toBeCloseTo(1);
    expect(rows[0].orthogonal).toBeCloseTo(0);
    expect(rows[0].opposite).toBeCloseTo(-1);
    await restoreCatalog(db, await readFixtures());
    const batches: number[] = [];
    const first = await backfill(db, {
      ...provider,
      embed: async (texts): Promise<(number[] | undefined)[]> => {
        batches.push(texts.length);
        return provider.embed(texts);
      },
    });
    expect(batches).toEqual([16, 4]);
    expect(first).toMatchObject({ generated: 20, covered: 20, pending: 0 });
    const scores = await db.query(
      `SELECT venue_id,1-(embedding <=> $1::vector) AS score
    FROM venue_embeddings WHERE venue_id IN ('fixture:bonn:clay','fixture:bonn:mural',
    'fixture:bonn:retired','fixture:bonn:unknown') ORDER BY venue_id`,
      [JSON.stringify(axis)],
    );
    expect(scores.rows.map((r): unknown => r.venue_id)).toEqual([
      'fixture:bonn:clay',
      'fixture:bonn:mural',
    ]);
    expect(scores.rows[0].score).toBeGreaterThan(scores.rows[1].score);
    const versions = await backfill(db, { ...provider, modelId: 'fixture-v2' });
    expect(versions.generated).toBe(20);
    expect(
      (await db.query("SELECT model_id FROM venue_embeddings WHERE venue_id='fixture:bonn:clay'"))
        .rowCount,
    ).toBe(2);
    expect(
      (await db.query("SELECT id FROM offerings WHERE venue_id='fixture:bonn:clay'")).rowCount,
    ).toBe(3);
  }));

test('only text changes invalidate vectors, and removal or archival clears them', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    const data = await readFixtures();
    const model = fixtureEmbeddings();
    await restoreCatalog(db, data);
    await backfill(db, model);
    const clay = defined(data.venues.find((v): boolean => v.name === 'Demo Clay Studio'));
    const offer = defined(data.offerings.find((o): boolean => o.venue_id === clay.id));
    offer.price_rules = [{ basis: 'package', amount: 23000 }];
    const price = defined(
      data.evidence.find(
        (e): boolean => e.offering_id === offer.id && e.fact_key === 'price' && !e.superseded_by_id,
      ),
    );
    price.normalized_value = offer.price_rules;
    clay.description = '  ' + clay.description + '  ';
    await restoreCatalog(db, data);
    let calls = 0;
    const counting = {
      ...model,
      embed: async (texts: string[]): Promise<(number[] | undefined)[]> => {
        calls++;
        return model.embed(texts);
      },
    };
    expect((await backfill(db, counting)).reused).toBe(20);
    expect(calls).toBe(0);
    const replacement = defined(
      defined(data.venues.find((v): boolean => v.id === 'fixture:bonn:paper')).description,
    );
    clay.description = replacement;
    const description = defined(
      data.evidence.find((e): boolean => e.venue_id === clay.id && e.fact_key === 'description'),
    );
    description.normalized_value = replacement;
    await restoreCatalog(db, data);
    const lookup = (): Promise<import('pg').QueryResult> =>
      db.query('SELECT description_hash FROM venue_embeddings WHERE venue_id=$1', [clay.id]);
    expect((await lookup()).rowCount).toBe(0);
    expect((await backfill(db, counting)).generated).toBe(1);
    expect(calls).toBe(1);
    expect((await lookup()).rows[0].description_hash).toBe(descriptionHash(replacement));
    delete clay.description;
    delete clay.description_language;
    defined(data.venues.find((v): boolean => v.id === 'fixture:bonn:paper')).archived_at =
      '2027-04-01T10:00:00+02:00';
    await restoreCatalog(db, data);
    expect((await lookup()).rowCount).toBe(0);
    expect(await backfill(db, counting)).toMatchObject({ generated: 0, covered: 18, pending: 0 });
    expect(calls).toBe(1);
  }));

test('an edit or archival during generation discards delayed results without holding row locks', (): Promise<void> =>
  withCatalog(async (db, other): Promise<void> => {
    const data = await readFixtures();
    const provider = fixtureEmbeddings();
    await restoreCatalog(db, data);
    let edited = false;
    const delayed = await backfill(db, {
      ...provider,
      embed: async (texts): Promise<(number[] | undefined)[]> => {
        if (!edited) {
          edited = true;
          await other.query("SET lock_timeout = '500ms'");
          await other.query(
            "UPDATE venues SET description='Changed', description_hash=$1 WHERE id='fixture:bonn:clay'",
            [descriptionHash('Changed')],
          );
          await other.query("UPDATE venues SET archived_at=now() WHERE id='fixture:bonn:bread'");
        }
        return provider.embed(texts);
      },
    });
    expect(delayed).toMatchObject({ discarded: 2, generated: 18, pending: 1 });
    expect(
      (
        await db.query(
          "SELECT FROM venue_embeddings WHERE venue_id IN ('fixture:bonn:clay','fixture:bonn:bread')",
        )
      ).rowCount,
    ).toBe(0);
  }));
