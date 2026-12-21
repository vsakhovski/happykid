import type { PlaceOption, PlaceResolution } from '@happykid/shared/geography';

export type LookupPlace = PlaceOption & { aliases: string[]; postalCode: string | null };

export function normalizePlace(text: string) {
  return text.normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('de-DE');
}

const collator = new Intl.Collator('de-DE');
function compare(a: PlaceOption, b: PlaceOption) {
  return (
    collator.compare(normalizePlace(a.label), normalizePlace(b.label)) ||
    (a.placeId < b.placeId ? -1 : a.placeId > b.placeId ? 1 : 0)
  );
}

// Match the complete phrase, never a shorter token such as "Bonn" in "Bonn center".
export function resolvePlace(query: string, places: LookupPlace[]): PlaceResolution {
  const key = normalizePlace(query);
  const exact = new Map<string, PlaceOption>();
  const prefixes = new Map<string, PlaceOption>();
  for (const { aliases, postalCode, ...place } of places) {
    const names = [place.label, ...aliases];
    if (postalCode) names.push(postalCode);
    const normalized = names.map(normalizePlace);
    if (normalized.includes(key)) exact.set(place.placeId, place);
    else if (normalized.some((name) => name.startsWith(key))) prefixes.set(place.placeId, place);
  }
  const matches = [...exact.values()];
  if (matches.length === 1) return { status: 'resolved', places: [matches[0]!] };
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
