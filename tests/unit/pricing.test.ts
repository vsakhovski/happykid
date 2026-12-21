import { type PriceRule, priceRules } from '@happykid/shared/catalog';
import { explorationCriteria } from '@happykid/shared/criteria';
import type { CriterionMatch, Eligibility } from '@happykid/shared/eligibility';
import { classify } from '@happykid/shared/eligibility';
import type { PriceEstimate } from '@happykid/shared/pricing';
import { compareBudget, estimatePrice } from '@happykid/shared/pricing';
import { expect, test } from 'vitest';

const clay: PriceRule = { basis: 'package', amount: 22000, includedChildren: 10, extraAdult: 800 };
const base = {
  occasion: 'birthday',
  date: '2027-04-18',
  location: { kind: 'city', placeId: 'c' },
  childCount: 10,
};
function quote(
  rule: PriceRule,
  changes: object = {},
  minimum: number | null = 1,
): { price: PriceEstimate; match: CriterionMatch | undefined; status: Eligibility } {
  const criteria = explorationCriteria.parse({ ...base, ...changes });
  const price = estimatePrice(criteria, priceRules.parse([rule]), minimum, ['source']);
  const match = compareBudget(criteria, price);
  return { price, match, status: classify([], match ? [match] : []) };
}
const cap = (
  amountMinor: number,
  basis = 'total',
): { basis: string; amountMinor: number; strength: string } => ({
  basis,
  amountMinor,
  strength: 'required',
});

test('a child package keeps the published rate and a separate proven minimum', (): void => {
  const { price, match } = quote(clay, { childCount: 6 });
  expect(match).toBeUndefined();
  expect(price).toMatchObject({
    currency: 'EUR',
    status: 'partial',
    minimumMinor: 22800,
    maximumMinor: null,
    unresolvedCharges: ['adult_count'],
    components: [
      {
        basis: 'package',
        amountMinor: 22000,
        subtotalMinor: 22000,
        includedChildren: 10,
        evidenceIds: ['source'],
      },
      {
        basis: 'perAdult',
        amountMinor: 800,
        quantity: null,
        minimumQuantity: 1,
        subtotalMinor: null,
      },
    ],
  });
  expect(quote(clay, { budget: cap(25000) }).status).toBe('needsConfirmation');
  expect(quote(clay, { budget: cap(22799) }).status).toBe('alternative');
  expect(quote(clay, { adultCount: 1 }).price.minimumMinor).toBe(22800);
  const known = quote(clay, { adultCount: 4, budget: { basis: 'total', amountMinor: 25000 } });
  expect(known.price).toMatchObject({ status: 'exact', minimumMinor: 25200, maximumMinor: 25200 });
  expect(known.match).toMatchObject({ match: 'mismatch', excessMinor: 200 });
  expect(known.status).toBe('eligible');
  expect(quote(clay, { adultCount: 4, budget: cap(25000) }).status).toBe('alternative');
  expect(quote(clay, { adultCount: 4, budget: cap(25200) }).status).toBe('eligible');
  expect(quote(clay, { adultCount: 4, budget: cap(25199) }).status).toBe('alternative');
});

test('included quantities, extra children and adults, missing rates and optional attendance', (): void => {
  const included: PriceRule = {
    basis: 'package',
    amount: 16000,
    includedChildren: 12,
    includedAdults: 4,
    extraAdult: 400,
  };
  expect(quote(included, { adultCount: 4 }).price.maximumMinor).toBe(16000);
  expect(quote(included, { adultCount: 5 }).price.maximumMinor).toBe(16400);
  expect(quote(included, { adultCount: 4, childCount: 13 }).price).toMatchObject({
    status: 'partial',
    minimumMinor: 16000,
    maximumMinor: null,
    unresolvedCharges: ['extra_child_rate'],
  });
  expect(
    quote({ ...included, extraChild: 500 }, { adultCount: 5, childCount: 14 }).price.maximumMinor,
  ).toBe(17400);
  const child: PriceRule = { basis: 'perChild', amount: 1500 };
  expect(quote(child, { adultCount: 4, budget: cap(16000) })).toMatchObject({
    status: 'needsConfirmation',
    price: { minimumMinor: 15000, maximumMinor: null, unresolvedCharges: ['adult_rate'] },
  });
  expect(quote({ ...child, extraAdult: 0 }).price).toMatchObject({
    status: 'exact',
    maximumMinor: 15000,
  });
  expect(quote(child, { adultCount: 0 }, 0).price.maximumMinor).toBe(15000);
  expect(quote(child, { childCount: null }).price).toMatchObject({
    status: 'partial',
    minimumMinor: null,
    maximumMinor: null,
    components: [{ quantity: null, amountMinor: 1500 }, { amountMinor: null }],
  });
});

test('a per-participant price includes mandatory fees once, with distinct budget denominators', (): void => {
  const rate: PriceRule = { basis: 'perParticipant', amount: 1400, mandatoryFee: 1200 };
  expect(quote(rate, { budget: cap(17500) }, 2)).toMatchObject({
    status: 'alternative',
    price: { minimumMinor: 18000, maximumMinor: null },
  });
  expect(quote(rate, { adultCount: 4 }, 2).price.maximumMinor).toBe(20800);
  expect(quote(rate, { adultCount: 4, budget: cap(2080, 'perChild') }, 2).status).toBe('eligible');
  expect(quote(rate, { adultCount: 4, budget: cap(1485, 'perParticipant') }, 2).status).toBe(
    'alternative',
  );
  expect(quote(rate, { budget: cap(2000, 'perParticipant') }, 2).status).toBe('needsConfirmation');
  expect(quote(rate, { childCount: null, budget: cap(2000, 'perChild') }).match?.reasonCode).toBe(
    'child_count',
  );
  expect(
    quote({ ...rate, participantScope: 'activityOnly' }, { adultCount: 4 }).price,
  ).toMatchObject({
    minimumMinor: 15200,
    maximumMinor: null,
    unresolvedCharges: ['paying_adults'],
  });
  const floor: PriceRule = {
    basis: 'perChild',
    amount: 1200,
    minimum: 11000,
    mandatoryFee: 500,
    extraAdult: 0,
  };
  expect(quote(floor, { childCount: 6 }).price.maximumMinor).toBe(11500);
  expect(quote(floor).price.maximumMinor).toBe(12500);
});

test('minimum, range and free prices remain distinct, including zero and inclusive limits', (): void => {
  const range: PriceRule = { basis: 'range', amount: 12000, maximum: 19000 };
  expect(quote(range).price.status).toBe('range');
  expect(quote(range, { budget: cap(11999) }).status).toBe('alternative');
  expect(quote(range, { budget: cap(12000) }).status).toBe('needsConfirmation');
  expect(quote(range, { budget: cap(19000) }).status).toBe('eligible');
  expect(quote({ basis: 'minimum', amount: 11000 }, { budget: cap(15000) })).toMatchObject({
    status: 'needsConfirmation',
    price: { status: 'minimum', minimumMinor: 11000, maximumMinor: null },
  });
  expect(quote({ basis: 'free' }, { budget: cap(0) })).toMatchObject({
    status: 'eligible',
    price: { status: 'free', maximumMinor: 0 },
  });
  expect(quote(range, { budget: { basis: 'flexible' } }).match).toBeUndefined();
});

test('charge only triggered services and keep unavailable rates open', (): void => {
  const rule: PriceRule = {
    basis: 'free',
    services: [
      { id: 'room', basis: 'flat', amount: 5000 },
      { id: 'meal', basis: 'perChild', amount: 1200, whenRequired: 'catering' },
      { id: 'cakeFee', basis: 'flat', whenRequired: 'outsideCake' },
    ],
  };
  const preferred = quote(rule, { food: { catering: 'preferred' } });
  expect(preferred.price).toMatchObject({ status: 'free', maximumMinor: 0 });
  expect(preferred.price.components[1]).toMatchObject({
    applied: false,
    charge: 'optional',
    amountMinor: 5000,
  });
  const required = quote(rule, { food: { catering: 'required' }, budget: cap(11999) });
  expect(required.status).toBe('eligible');
  expect(required.price).toMatchObject({ status: 'free', maximumMinor: 0 });
  expect(required.price.components).toContainEqual(
    expect.objectContaining({ serviceId: 'meal', applied: false, amountMinor: 1200 }),
  );
});

test('uses event dates, rejects ambiguous terms and never compares rounded unsafe money', (): void => {
  const criteria = explorationCriteria.parse({ ...base, budget: cap(1) });
  const dated = { ...clay, valid_from: base.date, valid_until: base.date };
  expect(estimatePrice(criteria, [dated], 1, []).minimumMinor).toBe(22800);
  for (const rules of [
    undefined,
    [{ ...dated, valid_from: '2027-04-19', valid_until: undefined }],
    [{ ...dated, valid_until: '2027-04-17', valid_from: undefined }],
    [clay, dated],
  ]) {
    const estimate = estimatePrice(criteria, rules, 1, []);
    expect(estimate.status).toBe('unknown');
    expect(compareBudget(criteria, estimate)?.match).toBe('unknown');
  }
  expect(
    quote({ basis: 'perChild', amount: 2_000_000_000 }, { childCount: 2_000_000_000 }).price,
  ).toMatchObject({ status: 'unknown', unresolvedCharges: ['overflow'] });
  expect(
    quote(clay, { adultCount: 1, budget: cap(Number.MAX_SAFE_INTEGER, 'perChild') }).status,
  ).toBe('needsConfirmation');
});
