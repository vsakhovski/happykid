import { randomUUID } from 'node:crypto';
import { metrics, trace, context, SpanKind, SpanStatusCode, type Span } from '@opentelemetry/api';
import Fastify, { type FastifyRequest } from 'fastify';
import { live, readiness } from '@happykid/shared';
import { placeQuery, type PlaceResolution } from '@happykid/shared/geography';
import { databaseUnavailable } from './geography/lookup.js';

type Options = {
  check: () => Promise<boolean>;
  lookup?: (query:string, parent?:Span) => Promise<PlaceResolution>;
  level?: string;
  sink?: {write: (message: string) => void};
};

async function boundedCheck(check: Options['check']) {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(check),
      new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), 2000); }),
    ]);
  } catch {
    return false;
  } finally { clearTimeout(timer); }
}

export function buildApp({check, lookup, level = 'info', sink}: Options) {
  const app = Fastify({
    logger: {level, stream: sink},
    logController: new Fastify.LogController({disableRequestLogging:true}),
    requestIdHeader: false,
    genReqId: () => randomUUID(),
  });
  const spans = new WeakMap<FastifyRequest, Span>();
  const tracer = trace.getTracer('happykid-api');
  const duration = metrics.getMeter('happykid-api').createHistogram('http.server.request.duration', {unit:'s'});
  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Request-Id', request.id).header('Cache-Control', 'no-store');
    const route = request.routeOptions.url ?? 'unmatched';
    spans.set(request, tracer.startSpan(request.method + ' ' + route, {
      kind: SpanKind.SERVER, attributes: {'http.route': route, 'http.request.method': request.method},
    }));
  });
  app.addHook('onResponse', async (request, reply) => {
    const span = spans.get(request);
    const ids = span?.spanContext();
    const route = request.routeOptions.url ?? 'unmatched';
    const status = reply.statusCode;
    const method = request.method;
    const elapsed = reply.elapsedTime;
    span?.setAttribute('http.response.status_code', status);
    if (status >= 500) span?.setStatus({code: SpanStatusCode.ERROR});
    span?.end();
    duration.record(elapsed / 1000, {'http.route': route,'http.request.method': method,'http.response.status_code':status});
    request.log.info({route, method, status, elapsed,
      ...(ids?.traceFlags ? {traceId:ids.traceId, spanId:ids.spanId} : {})}, 'http.completed');
  });
  app.get('/health/live', async () => live.parse({status:'ok'}));
  app.get('/api/places', async (request,reply) => {
    const parsed = placeQuery.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({code:'invalid_query',field:'q'});
    try {
      if (lookup) return await lookup(parsed.data.q,spans.get(request));
    } catch (error) {
      if (!databaseUnavailable(error)) throw error;
    }
    return reply.code(503).send({code:'places_unavailable'});
  });
  app.get('/health/ready', async (req,reply) => {
    const parent = spans.get(req)!;
    const span = tracer.startSpan('database.readiness', {}, trace.setSpan(context.active(),parent));
    const ok = await boundedCheck(check);
    if (!ok) {
      span.setStatus({code: SpanStatusCode.ERROR});
      reply.code(503);
    }
    span.end();
    return readiness.parse({status: ok ? 'ready' : 'unavailable', providerMode:'fixture'});
  });
  app.setErrorHandler((_error, _req, reply) => reply.code(500).send({status:'error'}));
  return app;
}
