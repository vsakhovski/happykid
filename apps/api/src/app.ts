import { randomUUID } from 'node:crypto';

import { live, readiness } from '@happykid/shared';
import { defined } from '@happykid/shared/defined';
import { placeQuery, type PlaceResolution, type SearchLocation } from '@happykid/shared/geography';
import { planRequest, planResponse, planResponseV3 } from '@happykid/shared/planning';
import { searchRequest } from '@happykid/shared/search';
import { context, metrics, type Span, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import Fastify, { type FastifyRequest } from 'fastify';

import { InvalidLocation } from './geography/candidates.js';
import { databaseUnavailable } from './geography/lookup.js';
import { interpret } from './planning.js';
import { PlanningFailure } from './planning/live.js';
import { type createSearch, Restart } from './search/index.js';

class ApiLogController extends Fastify.LogController {
  override serverListening(
    logger: import('fastify').FastifyBaseLogger,
    _server: import('fastify').FastifyInstance,
    address: string,
  ): void {
    logger.info({ event: 'api.listening', address }, 'api listening');
  }
}

type Options = {
  today?: () => string;
  planning?: ReturnType<typeof import('./planning/live.js').planningProvider>;
  radius?: number;
  search?: ReturnType<typeof createSearch>;
  check: (logger: FastifyRequest['log']) => Promise<boolean>;
  lookup?: (query: string, parent?: Span, widerThan?: SearchLocation) => Promise<PlaceResolution>;
  level?: string;
  sink?: { write: (message: string) => void };
};

async function boundedCheck(check: () => Promise<boolean>): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(check),
      new Promise<false>((resolve): void => {
        timer = setTimeout((): void => resolve(false), 2000);
      }),
    ]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Register planner routes with injected services and telemetry.
 *
 * @param options - Injected services and logging options.
 * @returns Configured Fastify application.
 */
export function buildApp({
  today,
  planning,
  radius,
  search,
  check,
  lookup,
  level = 'info',
  sink,
}: Options): import('fastify').FastifyInstance {
  const app = Fastify({
    logger: { level, stream: sink },
    logController: new ApiLogController({ disableRequestLogging: true }),
    requestIdHeader: false,
    genReqId: (): `${string}-${string}-${string}-${string}-${string}` => randomUUID(),
  });
  const spans = new WeakMap<FastifyRequest, Span>();
  const tracer = trace.getTracer('happykid-api');
  const duration = metrics
    .getMeter('happykid-api')
    .createHistogram('http.server.request.duration', { unit: 's' });
  app.addHook('onRequest', async (request, reply): Promise<void> => {
    reply.header('X-Request-Id', request.id).header('Cache-Control', 'no-store');
    const route = request.routeOptions.url ?? 'unmatched';
    spans.set(
      request,
      tracer.startSpan(request.method + ' ' + route, {
        kind: SpanKind.SERVER,
        attributes: { 'http.route': route, 'http.request.method': request.method },
      }),
    );
  });
  app.addHook('onResponse', async (request, reply): Promise<void> => {
    const span = spans.get(request);
    const ids = span?.spanContext();
    const route = request.routeOptions.url ?? 'unmatched';
    const status = reply.statusCode;
    const method = request.method;
    const elapsed = reply.elapsedTime;
    span?.setAttribute('http.response.status_code', status);
    if (status >= 500) span?.setStatus({ code: SpanStatusCode.ERROR });
    span?.end();
    duration.record(elapsed / 1000, {
      'http.route': route,
      'http.request.method': method,
      'http.response.status_code': status,
    });
    const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
    request.log[level](
      {
        event: 'http.completed',
        route,
        method,
        status,
        elapsed,
        ...(ids?.traceFlags ? { traceId: ids.traceId, spanId: ids.spanId } : {}),
      },
      'request completed',
    );
  });
  app.post('/api/plan', async (request, reply): Promise<unknown> => {
    const parsed = planRequest.safeParse(request.body);
    if (!parsed.success) {
      if (
        typeof request.body === 'object' &&
        request.body &&
        'conversationVersion' in request.body &&
        request.body.conversationVersion === 3 &&
        parsed.error.issues.some((i): boolean => i.path[0] === 'message' && i.code === 'too_big')
      )
        return reply.code(413).send({ code: 'input_limit' });
      request.log.warn(
        { event: 'planning.invalid_plan' },
        'invalid planning request | check the client request schema',
      );
      return reply.code(400).send({ code: 'invalid_plan' });
    }
    try {
      if (
        planning?.mode === 'live' &&
        !['http://127.0.0.1:4200', 'http://localhost:4200'].includes(request.headers.origin ?? '')
      ) {
        request.log.warn(
          { event: 'planning.invalid_origin' },
          'live chat requires localhost or 127.0.0.1 on port 4200',
        );
        return reply.code(403).send({ code: 'invalid_origin' });
      }
      if (radius) reply.header('X-Default-Postal-Radius-Km', radius);
      const result = await interpret(
        parsed.data,
        (query, widerThan): Promise<import('@happykid/shared/geography').PlaceResolution> =>
          lookup
            ? lookup(query, spans.get(request), widerThan)
            : Promise.resolve({ status: 'unknown', places: [], reason: 'unknown_place' }),
        planning?.interpret,
        today?.(),
        (field, reason): void =>
          request.log.warn(
            { event: 'planning.validation_failed', field, reason },
            'planning edit requires clarification',
          ),
      );
      if (parsed.data.conversationVersion === 3) {
        const { searchRequested: _searchRequested, ...response } = result;
        return planResponseV3.parse(response);
      }
      return planResponse.parse(result);
    } catch (error) {
      if (error instanceof PlanningFailure) {
        request.log.error(
          {
            event: 'planning.' + error.reason,
            providerStatus: error.providerStatus,
            ...error.timing,
            sqlState: error.reason === 'migration_missing' ? '42P01' : undefined,
          },
          error.message,
        );
      } else {
        request.log.error(
          { event: 'planning.failed' },
          'planning failed | check place resolution and the response schema',
        );
      }
      if (parsed.data.conversationVersion === 3 && error instanceof PlanningFailure) {
        if (error.reason === 'input_limit') return reply.code(413).send({ code: error.reason });
        if (error.reason === 'usage_limit') return reply.code(429).send({ code: error.reason });
      }
      return reply.code(503).send({ code: 'planning_unavailable' });
    }
  });
  app.post('/api/search', async (request, reply): Promise<never> => {
    const parsed = searchRequest.safeParse(request.body);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i): { field: string; code: string } => ({
        field: i.path.join('.'),
        code: i.code,
      }));
      return reply
        .code(issues.every((i): boolean => i.field.startsWith('criteria.')) ? 422 : 400)
        .send({ code: 'invalid_search', issues });
    }
    try {
      if (search) {
        const result = await search(parsed.data, spans.get(request));
        return reply
          .type('application/x-ndjson')
          .send(
            JSON.stringify({ kind: 'results', ...result }) +
              '\n' +
              JSON.stringify({ kind: 'done', revision: result.revision }) +
              '\n',
          );
      }
    } catch (error) {
      if (error instanceof InvalidLocation)
        return reply.code(422).send({ code: 'invalid_location', field: 'criteria.location' });
      if (error instanceof Restart) return reply.code(409).send({ code: 'restart_search' });
      if (!databaseUnavailable(error)) throw error;
    }
    return reply.code(503).send({ code: 'search_unavailable' });
  });
  app.get('/health/live', async (): Promise<{ status: 'ok' }> => live.parse({ status: 'ok' }));
  app.get(
    '/api/places',
    async (request, reply): Promise<import('@happykid/shared/geography').PlaceResolution> => {
      const parsed = placeQuery.safeParse(request.query);
      if (!parsed.success) return reply.code(400).send({ code: 'invalid_query', field: 'q' });
      try {
        if (lookup) {
          const result = await lookup(parsed.data.q, spans.get(request));
          if (radius) reply.header('X-Default-Postal-Radius-Km', radius);
          return result;
        }
      } catch (error) {
        if (!databaseUnavailable(error)) throw error;
      }
      return reply.code(503).send({ code: 'places_unavailable' });
    },
  );
  app.get('/health/ready', async (req, reply): Promise<import('@happykid/shared').Readiness> => {
    const parent = defined(spans.get(req));
    const span = tracer.startSpan(
      'database.readiness',
      {},
      trace.setSpan(context.active(), parent),
    );
    const ok = await boundedCheck((): Promise<boolean> => check(req.log));
    if (!ok) {
      span.setStatus({ code: SpanStatusCode.ERROR });
      reply.code(503);
    }
    span.end();
    return readiness.parse({
      status: ok ? 'ready' : 'unavailable',
      providerMode: 'fixture',
      planningMode: planning?.mode,
      planningTimeoutMs: planning?.mode === 'live' ? planning.timeoutMs : undefined,
    });
  });
  app.setErrorHandler((error, req, reply): import('fastify').FastifyReply => {
    if (
      req.url === '/api/search' &&
      error instanceof Error &&
      'statusCode' in error &&
      Number(error.statusCode) < 500
    )
      return reply.code(400).send({ code: 'invalid_search' });
    return reply.code(500).send({ status: 'error' });
  });
  return app;
}
