import type { SearchRequest, SearchResult } from '@happykid/shared/search';
import { resultFields } from '@happykid/shared/search';

export async function post(
  url: string,
  body: unknown,
  signal: AbortSignal,
  headers?: (h: Headers) => void,
) {
  const response = await fetch('/api/' + url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
  });
  if (!response.ok) throw Error(String(response.status));
  headers?.(response.headers);
  return response.text();
}
export async function search(request: SearchRequest, signal: AbortSignal): Promise<SearchResult> {
  const [result, end, ...extra] = (await post('search', request, signal))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  if (
    result?.kind !== 'results' ||
    end?.kind !== 'done' ||
    extra.length ||
    [result, end].some((e) => e.revision !== request.revision)
  )
    throw Error();
  resultFields.parse(result);
  return result;
}
