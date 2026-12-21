import { defined } from '@happykid/shared/defined';
import {
  effectiveSearchArea,
  geographicCriteria,
  placeQuery,
  placeResolution,
} from '@happykid/shared/geography';
import { expect, test } from 'vitest';

import { config } from '../../apps/api/src/config.js';
import { type LookupPlace, resolvePlace } from '../../apps/api/src/geography/resolve.js';

const places: LookupPlace[] = [
  { kind: 'city', placeId: 'c', label: 'Bonn', postalCode: null, aliases: ['Bundesstadt Bonn'] },
  {
    kind: 'district',
    placeId: 'b',
    label: 'Bonn-Zentrum',
    postalCode: null,
    aliases: ['Bonn center', 'Mitte', 'Inner city'],
  },
  {
    kind: 'district',
    placeId: 'a',
    label: 'Äußere Straße',
    postalCode: null,
    aliases: ['Inner city'],
  },
  { kind: 'postalCode', placeId: 'p', label: '01234 Bonn', postalCode: '01234', aliases: [] },
];

test('whole names, canonical Unicode, aliases, whitespace and leading zeroes resolve exactly', (): void => {
  for (const [q, id] of [
    ['  BONN ', 'c'],
    ['Bundesstadt Bonn', 'c'],
    ['bonn   CENTER', 'b'],
    ['A\u0308ußere Straße', 'a'],
    ['01234', 'p'],
  ] as const) {
    const result = placeResolution.parse(resolvePlace(q, places));
    expect(result.status).toBe('resolved');
    expect(result.places[0]?.placeId).toBe(id);
  }
  expect(resolvePlace('012', places).status).toBe('suggestions');
  expect(resolvePlace('1234', places).status).toBe('unknown');
  expect(resolvePlace('99999', places)).toMatchObject({
    status: 'unknown',
    reason: 'unsupported_postal_code',
  });
  for (const key of ['%', '_', '.*', 'Bonn elsewhere'])
    expect(resolvePlace(key, places).status).toBe('unknown');
});

test('deduplicates matches by ID, sorts labels and ties and checks ambiguity before limiting', (): void => {
  expect(resolvePlace('bon', [...places, ...places]).places.map((p): string => p.placeId)).toEqual([
    'c',
    'b',
  ]);
  expect(resolvePlace('inner city', places).status).toBe('ambiguous');
  const many = Array.from(
    { length: 14 },
    (
      _,
      index,
    ): {
      placeId: string;
      kind: 'city' | 'district' | 'postalCode';
      label: string;
      parentLabel?: string | undefined;
      aliases: string[];
      postalCode: string | null;
    } => ({
      ...defined(places[1]),
      placeId: String(index).padStart(2, '0'),
    }),
  ).reverse();
  const result = resolvePlace('Mitte', many);
  expect(result.status).toBe('ambiguous');
  expect(result.places).toHaveLength(10);
  expect(result.places[0]?.placeId).toBe('00');
  expect(resolvePlace('mitt', many).places).toEqual(result.places);
});

test('criteria keep unspecified intent, reject overrides and validate effective area kinds', (): void => {
  const location = { kind: 'city', placeId: 'c' };
  expect(geographicCriteria.parse({ location })).toEqual({ location, locationPreference: null });
  for (const input of [
    { location, radius: 5 },
    { location: { ...location, coordinates: [1, 2] } },
    { location: { ...location, placeId: '' } },
    { location, market: 'other' },
    { location, locationPreference: 'near' },
  ]) {
    expect(geographicCriteria.safeParse(input).success).toBe(false);
  }
  expect(
    effectiveSearchArea.safeParse({ mode: 'district', place: { ...location, label: 'Bonn' } })
      .success,
  ).toBe(false);
  for (const q of ['', ' ', 'a'.repeat(201), ['a', 'b'], 'a\0b'])
    expect(placeQuery.safeParse({ q }).success).toBe(false);
});

test('postal default is configurable, positive and finite in metres', (): void => {
  const env = { DATABASE_URL: 'postgres://localhost/demo' };
  expect(config(env).DEFAULT_POSTAL_RADIUS_KM).toBe(10);
  expect(config({ ...env, DEFAULT_POSTAL_RADIUS_KM: '2.5' }).DEFAULT_POSTAL_RADIUS_KM).toBe(2.5);
  for (const value of ['', '0', '-1', 'abc', 'Infinity', '1e308']) {
    expect((): unknown => config({ ...env, DEFAULT_POSTAL_RADIUS_KM: value })).toThrow(
      'DEFAULT_POSTAL_RADIUS_KM',
    );
  }
});
