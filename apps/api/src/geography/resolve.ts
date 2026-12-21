import { defined } from '@happykid/shared/defined';
import type { PlaceOption, PlaceResolution } from '@happykid/shared/geography';

export type LookupPlace = PlaceOption & { aliases: string[]; postalCode: string | null };

/**
 * Canonicalize a place name for alias matching.
 *
 * @param text - Original place text.
 * @returns Comparable search text.
 */
export function normalizePlace(text: string): string {
  return text.normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('de-DE');
}

const collator = new Intl.Collator('de-DE');
function compare(a: PlaceOption, b: PlaceOption): number {
  return (
    collator.compare(normalizePlace(a.label), normalizePlace(b.label)) ||
    (a.placeId < b.placeId ? -1 : a.placeId > b.placeId ? 1 : 0)
  );
}

// Match the complete phrase, never a shorter token such as "Bonn" in "Bonn center".
/**
 * Distinguish exact, ambiguous and unknown destinations.
 *
 * @param query - Destination entered by the parent.
 * @param places - Known destinations and aliases.
 * @returns Resolution with candidate places.
 */
export function resolvePlace(query: string, places: LookupPlace[]): PlaceResolution {
  const key = normalizePlace(query);
  const exact = new Map<string, PlaceOption>();
  const prefixes = new Map<string, PlaceOption>();
  for (const { aliases, postalCode, ...place } of places) {
    const names = [place.label, ...aliases];
    if (postalCode) names.push(postalCode);
    const normalized = names.map(normalizePlace);
    if (normalized.includes(key)) exact.set(place.placeId, place);
    else if (normalized.some((name): boolean => name.startsWith(key)))
      prefixes.set(place.placeId, place);
  }
  const matches = [...exact.values()];
  if (matches.length === 1) return { status: 'resolved', places: [defined(matches[0])] };
  if (matches.length > 1)
    return { status: 'ambiguous', places: matches.sort(compare).slice(0, 10) };
  if (prefixes.size)
    return { status: 'suggestions', places: [...prefixes.values()].sort(compare).slice(0, 10) };
  return {
    status: 'unknown',
    places: [],
    reason: /^[0-9]{5}(?: bonn)?$/.test(key) ? 'unsupported_postal_code' : 'unknown_place',
  };
}
