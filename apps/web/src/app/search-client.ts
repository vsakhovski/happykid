import type { SearchRequest, SearchResult } from '@happykid/shared/search';
import { resultFields } from '@happykid/shared/search';

/**
 * Send a cancellable planner request.
 *
 * @param url - API route.
 * @param body - JSON request payload.
 * @param signal - Cancellation signal.
 * @param headers - Response header callback.
 * @returns Successful response body.
 */
export async function post(
  url: string,
  body: unknown,
  signal: AbortSignal,
  headers?: (h: Headers) => void,
): Promise<string> {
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
/**
 * Verify search framing and revision before display.
 *
 * @param request - Criteria and pagination state.
 * @param signal - Cancellation signal.
 * @returns Current result page.
 */
export async function search(request: SearchRequest, signal: AbortSignal): Promise<SearchResult> {
  const [result, end, ...extra] = (await post('search', request, signal))
    .trim()
    .split('\n')
    .map((line): import('@happykid/shared/search').SearchFrame => JSON.parse(line));
  if (
    result?.kind !== 'results' ||
    end?.kind !== 'done' ||
    extra.length ||
    [result, end].some((e): boolean => e.revision !== request.revision)
  )
    throw Error();
  resultFields.parse(result);
  return result;
}
