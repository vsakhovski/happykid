import { defined } from '@happykid/shared/defined';
import type { SearchCard } from '@happykid/shared/search';
import { resultFields, searchRequest } from '@happykid/shared/search';
import { expect, test, vi } from 'vitest';

import { buildApp } from '../../apps/api/src/app.js';
import { backfill, fixtureEmbeddings } from '../../apps/api/src/catalog/embeddings.js';
import { readFixtures } from '../../apps/api/src/catalog/fixtures.js';
import { restoreCatalog } from '../../apps/api/src/catalog/persist.js';
import { load } from '../../apps/api/src/search/catalog.js';
import { createSearch, Restart } from '../../apps/api/src/search/index.js';
import { buildEnquiry } from '../../apps/web/src/app/enquiry-builder.js';
import {
  comparisonCards,
  OfferView,
  resolveCard,
  savings,
} from '../../apps/web/src/app/offer-presentation.js';
import { withCatalog } from './catalog-db.js';

const base = {
  occasion: 'birthday',
  date: '2027-04-18',
  location: { kind: 'city', placeId: 'fixture:bonn:city' },
};
const family = {
  childCount: 6,
  childAges: { min: 7, max: 10 },
  food: { outsideMeals: 'preferred', outsideCake: 'preferred' },
};
const request = (more = {}): import('@happykid/shared/search').SearchRequest =>
  searchRequest.parse({ revision: 1, criteria: { ...base, ...more } });
test(
  'search route and family journey',
  (): Promise<void> =>
    withCatalog(async (db): Promise<void> => {
      await restoreCatalog(db, await readFixtures());
      await backfill(db, fixtureEmbeddings());
      const provider = fixtureEmbeddings(),
        embed = vi.spyOn(provider, 'embed');
      const search = createSearch(db, 10, provider);
      const app = buildApp({ search, check: async (): Promise<true> => true, level: 'silent' });
      const post = (payload: object): Promise<import('fastify').LightMyRequestResponse> =>
        app.inject({ method: 'POST', url: '/api/search', payload });
      expect((await post({})).statusCode).toBe(400);
      expect((await post({ revision: 1, criteria: {} })).statusCode).toBe(422);
      const reply = await post(request());
      expect(reply.statusCode).toBe(200);
      const [first, end] = reply.body
        .trim()
        .split('\n')
        .map((s): import('@happykid/shared/search').SearchFrame => JSON.parse(s));
      if (first?.kind !== 'results' || !end) throw Error('Missing search response');
      expect(end.kind).toBe('done');
      expect(first.eligibleOfferingCount).toBe(31);
      expect(first.recommendations[0]?.explanation).toContain('Create a pottery');
      expect(reply.body).not.toMatch(/score|demo.invalid|confidence/);
      const initial = await search(request(family));
      resultFields.parse(initial);
      expect(initial.eligibleOfferingCount).toBe(20);
      const planner = searchRequest.parse({ ...request(family), layout: 'planner' });
      const seen = new Set<string>();
      let batch = await search(planner);
      expect(new Set(batch.recommendations.map((c): string => c.venueId)).size).toBe(3);
      await expect(search({ ...request(family), cursor: batch.nextCursor })).rejects.toBeInstanceOf(
        Restart,
      );
      for (const size of [3, 10, 8]) {
        const cards = [
          ...batch.recommendations,
          ...batch.needsConfirmation,
          ...(batch.alternatives ?? []),
        ];
        expect(cards).toHaveLength(size);
        for (const card of cards) seen.add(card.offeringId);
        if (batch.nextCursor) batch = await search({ ...planner, cursor: batch.nextCursor });
      }
      expect(seen.size).toBe(21);
      expect(batch.nextCursor).toBeUndefined();
      const wishes = { bringOwnFood: 'preferred', outsideCake: 'preferred' };
      const tests: [object, number, number][] = [
        [{}, 17, 1],
        [{ childCount: 5 }, 7, 0],
        [{ date: '2027-04-19' }, 0, 0],
        [{ food: { outsideMeals: 'required', outsideCake: 'preferred' } }, 17, 1],
        [{ food: { outsideSnacks: 'required', outsideCake: 'preferred' } }, 17, 1],
        [{ budget: { basis: 'total', strength: 'required', amountMinor: 25000 } }, 5, 15],
        [
          { adultCount: 4, budget: { basis: 'total', strength: 'required', amountMinor: 25000 } },
          7,
          11,
        ],
      ];
      for (const [changes, eligibleVenueCount, needsConfirmationOfferingCount] of tests) {
        const response = await search(request({ ...family, food: wishes, ...changes }));
        resultFields.parse(response);
        expect(response).toMatchObject({ eligibleVenueCount, needsConfirmationOfferingCount });
      }
      expect(initial.needsConfirmationOfferingCount).toBe(1);
      expect(initial.needsConfirmation).toHaveLength(1);
      expect(
        (await search(request({ ...family, food: { outsideMeals: 'required' } })))
          .eligibleOfferingCount,
      ).toBe(20);
      const budget = { basis: 'total', amountMinor: 25000 };
      const target = await search(request({ ...family, adultCount: 4, budget }));
      expect(target.recommendations[0]?.price.minimumMinor).toBe(25200);
      expect(
        (
          await search(
            request({ ...family, adultCount: 4, budget: { ...budget, strength: 'required' } }),
          )
        ).eligibleOfferingCount,
      ).toBe(8);
      expect(embed).not.toHaveBeenCalled();
      const q = request({ activityDescription: { value: 'make a keepsake' } });
      let page = await search(q);
      const ids: string[] = [];
      for (;;) {
        ids.push(...page.recommendations.map((x): string => x.offeringId));
        if (!page.nextCursor) break;
        await expect(search({ ...q, revision: 2, cursor: page.nextCursor })).rejects.toThrow(
          Restart,
        );
        page = await search({ ...q, cursor: page.nextCursor });
      }
      expect(new Set(ids).size).toBe(31);
      expect(ids).toHaveLength(31);
      expect(ids.indexOf('fixture:bonn:clay:party')).toBeLessThan(
        ids.indexOf('fixture:bonn:climb:party'),
      );
      expect(embed).toHaveBeenCalledTimes(1);
      const unit = (axis: number, sign = 1): string =>
        JSON.stringify(Array.from({ length: 1536 }, (_, n): number => (n === axis ? sign : 0)));
      const cos = await db.query(
        'SELECT 1-($1::vector <=> $2::vector) eq,1-($1::vector <=> $3::vector) orth,1-($1::vector <=> $4::vector) opposite',
        [unit(0), unit(0), unit(1), unit(0, -1)],
      );
      expect(cos.rows[0]).toEqual({ eq: 1, orth: 0, opposite: -1 });
      const corrupt = await createSearch(db, 10, {
        modelId: 'fixture-v1',
        embed: async (): Promise<number[][]> => [[0]],
      })(q);
      expect(corrupt.recommendations.map((x): string => x.offeringId)).toEqual(
        first.recommendations.map((x: { offeringId: string }): string => x.offeringId),
      );
      const stale = await search(q);
      await db.query(
        "UPDATE venue_embeddings SET description_hash=repeat('0',64) WHERE venue_id='fixture:bonn:clay'",
      );
      await expect(search({ ...q, cursor: stale.nextCursor })).rejects.toThrow(Restart);
      expect(
        (await search(q)).recommendations.some((x): boolean => x.venueId.endsWith(':clay')),
      ).toBe(false);
      const broken = vi.fn(async (): Promise<{ picks: never[] }> => ({ picks: [] }));
      const fallback = createSearch(
        db,
        10,
        {
          modelId: 'fixture-v1',
          embed: async (): Promise<never> => {
            throw Error();
          },
        },
        broken,
      );
      const firstFallback = await fallback(q);
      expect(firstFallback.recommendations).toEqual((await fallback(request())).recommendations);
      expect(broken).toHaveBeenCalledTimes(2);
      await fallback({ ...q, cursor: firstFallback.nextCursor });
      expect(broken).toHaveBeenCalledTimes(2);
      const district = { location: { kind: 'district', placeId: 'fixture:bonn:beuel' } };
      const large = await search(request({ ...district, childCount: 99 }));
      expect(large.emptySearch?.maximumChildren).toBeGreaterThan(0);
      expect(large.emptySearch?.wider).toEqual({ uncertain: 0, alternatives: 0 });
      expect(large.wideningTarget).toBeUndefined();
      const closed = await search(request({ ...district, date: '2027-04-19' }));
      expect(closed.emptySearch?.dateConflicts).toBeGreaterThan(0);
      expect(closed.emptySearch?.dateConflicts).toBe(closed.emptySearch?.occasionOffers);
      expect((await search(request(district))).widening?.additionalVenueCount).toBeGreaterThan(0);
      expect(
        (await search(request({ ...district, locationPreference: 'required' }))).wideningTarget,
      ).toBeUndefined();
      await db.query(`UPDATE venues SET location=ST_Project((SELECT reference_point FROM places
   WHERE id='fixture:bonn:53111'),10010,0) WHERE id='fixture:bonn:kite'`);
      const zip = await search(
        request({
          location: { kind: 'postalCode', placeId: 'fixture:bonn:53111' },
          locationPreference: 'preferred',
        }),
      );
      expect(zip.widening?.additionalVenueCount).toBe(20 - zip.eligibleVenueCount);
      expect(zip.recommendations.some((x): boolean => x.venueId.endsWith(':kite'))).toBe(false);
      await app.close();
    }),
  20000,
);

test('count distinct venues, handle important wishes and preserve strong picks', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    await restoreCatalog(db, await readFixtures());
    const search = createSearch(db, 10);
    await db.query("UPDATE venues SET admin_place_id='fixture:bonn:bad'");
    const location = { kind: 'district', placeId: 'fixture:bonn:beuel' };
    const prefix = 'fixture:bonn:';
    const offers = ['clay', 'edge', 'music', 'kite', 'paper'];
    for (let n = 0; n <= 5; n++) {
      if (n)
        await db.query('UPDATE venues SET admin_place_id=$1 WHERE id=$2', [
          location.placeId,
          prefix + offers[n - 1],
        ]);
      const r = await search(request({ location }));
      expect(r.eligibleVenueCount).toBe(n);
      expect(r.widening?.prominence).toBe(n < 3 ? 'prominent' : n < 5 ? 'inline' : undefined);
      const p = await search(request({ location, locationPreference: 'preferred' }));
      expect(p.widening?.additionalVenueCount).toBe(20 - n);
      expect(
        (await search(request({ location, locationPreference: 'required' }))).widening,
      ).toBeUndefined();
    }
    const important = await search(
      request({ location, interests: [{ value: 'astronomy', strength: 'important' }] }),
    );
    expect(important.widening?.unmet).toEqual(['astronomy']);
    const pair = await search(request({ ...family, location }));
    expect(new Set(pair.recommendations.slice(0, 3).map((r): string => r.venueId))).toEqual(
      new Set(offers.slice(0, 3).map((x): string => prefix + x)),
    );
    // Five packages at Clay and two outside packages at Paper House.
    await db.query(`INSERT INTO offerings SELECT (jsonb_populate_record(o,jsonb_build_object('id',id||n))).*
   FROM offerings o CROSS JOIN generate_series(1,4)n
   WHERE id='fixture:bonn:clay:party' OR (id='fixture:bonn:paper:party' AND n=1);
   INSERT INTO evidence SELECT (jsonb_populate_record(e,jsonb_build_object('id',offering_id||n||':'||fact_key,'offering_id',offering_id||n))).*
   FROM evidence e CROSS JOIN generate_series(1,4)n WHERE fact_key='identity'
   AND (offering_id='fixture:bonn:clay:party' OR (offering_id='fixture:bonn:paper:party' AND n=1));
   UPDATE venues SET admin_place_id='fixture:bonn:bad' WHERE id<>'fixture:bonn:clay'`);
    const many = await search(request({ location }));
    expect(many).toMatchObject({
      eligibleVenueCount: 1,
      eligibleOfferingCount: 6,
      widening: { additionalVenueCount: 19, additionalOfferingCount: 30 },
    });
  }));

test('verified sources, price comparisons and private enquiry details', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    await restoreCatalog(db, await readFixtures());
    const criteria = request({
      ...family,
      adultCount: 4,
      activityDescription: { value: 'Private name' },
      budget: { basis: 'total', amountMinor: 23456, strength: 'required' },
    }).criteria;
    async function offers(event = criteria): Promise<SearchCard[]> {
      const batch = await load(
        db,
        ['fixture:bonn:clay', 'fixture:bonn:paper', 'fixture:bonn:drum'],
        event,
      );
      await batch.hydrate(batch.items);
      return batch.items.map((item): SearchCard => batch.card(item, false));
    }
    const cards = await offers();
    const card = (list: SearchCard[], suffix: string): SearchCard =>
      defined(list.find((c): boolean => c.offeringId.endsWith(suffix)));
    const clay = card(cards, 'clay:party'),
      paper = card(cards, 'paper:party');
    expect(clay.source?.kind).toBe('offer');
    expect(paper.source?.kind).toBe('birthday');
    expect(card(cards, 'drum:party').source?.kind).toBe('venue');
    expect(clay.highlight?.code).toBe('takeHomePottery');
    expect(
      clay.highlight?.evidenceIds.every((id): boolean =>
        clay.evidence.some((e): boolean => e.id === id),
      ),
    ).toBe(true);
    expect(resolveCard(cards, 'clay studio')).toBeUndefined();
    expect(resolveCard(cards, 'Print a birthday card')).toBe(paper);
    expect(resolveCard(cards, 'third')).toBe(cards[2]);
    for (const ref of [
      'option two',
      'two',
      'die zweite Aktivität',
      'der zweiten Aktivität',
      '2. Angebot',
    ])
      expect(resolveCard(cards, ref)).toBe(cards[1]);
    expect(resolveCard(cards, 'das dritte Angebot')).toBe(cards[2]);
    expect(resolveCard(cards.slice(0, 2), 'third')).toBeUndefined();
    expect(comparisonCards(cards, ['die ersten drei'])).toEqual(cards.slice(0, 3));
    expect(comparisonCards(cards, ['first', 'das zweite Angebot'])).toEqual(cards.slice(0, 2));
    expect(comparisonCards(cards, ['option two', 'zweite'])).toBeUndefined();
    expect(comparisonCards(cards.slice(0, 2), ['first three'])).toBeUndefined();
    expect(comparisonCards(cards, ['first four'])).toBeUndefined();
    const view = (c: SearchCard): OfferView => new OfferView(c, base.date);
    expect(savings([view(clay), view(paper)])).toContain('€92');
    for (const status of ['partial', 'range', 'unknown', 'minimum'] as const) {
      expect(savings([view({ ...clay, price: { ...clay.price, status } }), view(paper)])).toContain(
        'still open',
      );
    }
    expect(
      savings([
        view({
          ...clay,
          price: { ...clay.price, status: 'free', minimumMinor: 0, maximumMinor: 0 },
        }),
        view(paper),
      ]),
    ).toContain('€160');
    const { body } = buildEnquiry(clay, criteria);
    expect(body).toMatch(/6 children aged 7–10.*4 adults/);
    expect(body).toContain('11:00');
    expect(body).not.toMatch(/Private|234|budget/);
    expect(buildEnquiry(paper, criteria).body).toContain('alternatives');
    const general = buildEnquiry(paper, { ...criteria, food: { bringOwnFood: 'preferred' } }).body;
    expect(general).toContain('bring snacks');
    expect(general).not.toContain('bringing our own meals');
    expect(
      buildEnquiry(clay, { ...criteria, food: { outsideDrinks: 'preferred' } }).body,
    ).toContain('May we bring our own drinks');
    const small = request({ birthdayChildAge: 11, childCount: 5 }).criteria;
    const visits = await offers(small);
    expect(card(visits, 'clay:party').eligibility).toBe('excluded');
    const visit = card(visits, 'clay:visit');
    expect(visit.eligibility).toBe('eligible');
    const inquiry = buildEnquiry(visit, small).body;
    expect(inquiry).toMatch(/5 children.*11/);
    expect(inquiry).toContain('10:30');
    expect(inquiry).toMatch(/food (and drinks|options)/i);
    expect(inquiry).toContain('cake');
    expect(inquiry).toContain('activities for adults');
    expect(buildEnquiry(visit, { ...small, adultCount: 0 }).body).not.toContain(
      'activities for adults',
    );
    const restricted = buildEnquiry(
      { ...visit, food: { outsideCake: false, catering: false } },
      small,
    ).body;
    expect(restricted).toContain('outside cake cannot be brought in');
    expect(restricted).toContain('nearby food options');
    expect(inquiry).not.toMatch(/youngest|0 adults|aged /);
    expect(buildEnquiry(paper, { ...criteria, adultCount: 0 }).body).toContain('No adults');
    await db.query(
      `INSERT INTO evidence SELECT (jsonb_populate_record(e,jsonb_build_object('id',e.id||':conflict','normalized_value','robot'))).* FROM evidence e WHERE id='fixture:bonn:clay:party:highlight'`,
    );
    expect(card(await offers(), 'clay:party').highlight).toBeUndefined();
    await db.query(
      "UPDATE evidence SET observed_at='2027-03-01',expires_at='2027-03-02' WHERE fact_key='source.kind' AND offering_id IS NOT NULL",
    );
    expect(card(await offers(), 'clay:party').source?.kind).toBe('venue');
    await db.query("DELETE FROM evidence WHERE fact_key='source.kind'");
    expect(card(await offers(), 'clay:party').source).toBeUndefined();
  }));
