import { defaultPlanningTimeoutMs } from '@happykid/shared';
import { planningError } from '@happykid/shared/planning';
import type { SearchRequest, SearchResult } from '@happykid/shared/search';
import { resultFields } from '@happykid/shared/search';

export const searchTimeoutMs = 12_000;

/**
 * Send a cancellable planner request.
 *
 * @param url - API route.
 * @param body - JSON request payload.
 * @param signal - Cancellation signal.
 * @param headers - Response header callback.
 * @param providerTimeoutMs - Provider deadline advertised by the API for chat.
 * @returns Successful response body.
 */
export async function post(
  url: string,
  body: unknown,
  signal: AbortSignal,
  headers?: (h: Headers) => void,
  providerTimeoutMs = defaultPlanningTimeoutMs,
): Promise<string> {
  const response = await fetch('/api/' + url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.any([
      signal,
      AbortSignal.timeout(url === 'plan' ? providerTimeoutMs + 5_000 : searchTimeoutMs),
    ]),
  });
  if (!response.ok && url === 'plan') {
    const failure = planningError.safeParse(await response.json().catch((): null => null));
    throw Error(failure.data?.code ?? 'planning_unavailable');
  }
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
