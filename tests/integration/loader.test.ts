import http from 'node:http';
import https from 'node:https';

import { defined } from '@happykid/shared/defined';
import type { Attributes } from '@opentelemetry/api';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import type { TimedEvent } from '@opentelemetry/sdk-trace-base';
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base';
import type pg from 'pg';
import { expect, test, vi } from 'vitest';

import { fixtureEmbeddings } from '../../apps/api/src/catalog/embeddings.js';
import { readFixtures } from '../../apps/api/src/catalog/fixtures.js';
import { fixtureLock, loadFixtures } from '../../apps/api/src/catalog/load.js';
import { reportLoad } from '../../apps/api/src/catalog/report.js';
import { withCatalog } from './catalog-db.js';

test('fixture summaries, metrics and traces stay offline and omit rejected values and catalog content', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    const traces = new InMemorySpanExporter();
    const metrics = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter: metrics });
    const sdk = new NodeSDK({
      autoDetectResources: false,
      logRecordProcessors: [],
      metricReader: reader,
      spanProcessors: [new SimpleSpanProcessor(traces)],
    });
    sdk.start();
    const forbid = (): never => {
      throw Error('unexpected network request');
    };
    const requests = [
      vi.spyOn(globalThis, 'fetch').mockImplementation(forbid),
      vi.spyOn(http, 'request').mockImplementation(forbid),
      vi.spyOn(https, 'request').mockImplementation(forbid),
    ];
    try {
      const data = await readFixtures();
      const success = await reportLoad((): ReturnType<typeof loadFixtures> =>
        loadFixtures(db, data),
      );
      expect(success).toMatchObject({
        outcome: 'success',
        costEurCents: 0,
        externalProviderCalls: 0,
        embeddings: { generated: 20, covered: 20, pending: 0 },
      });
      const invalid = await reportLoad((): ReturnType<typeof loadFixtures> =>
        loadFixtures(db, { ...data, venues: [{ ...data.venues[0], location: ['SECRET', 51] }] }),
      );
      expect(invalid).toMatchObject({
        outcome: 'failed',
        reason: 'invalid_field',
        field: 'venues.0.location',
      });
      const databaseError = await reportLoad(async (): Promise<never> => {
        throw Error('postgresql://SECRET');
      });
      await reader.forceFlush();
      const spans = traces.getFinishedSpans();
      expect(defined(spans[0]).attributes['job.id']).toBe(success.runId);
      const exported = JSON.stringify([
        success,
        invalid,
        databaseError,
        metrics.getMetrics(),
        spans.map((s): (Attributes | TimedEvent[])[] => [s.attributes, s.events]),
      ]);
      for (const name of [
        'catalog.load.duration',
        'catalog.load.records',
        'catalog.load.embeddings',
        'catalog.load.failures',
      ]) {
        expect(exported).toContain(name);
      }
      for (const value of [
        'SECRET',
        defined(defined(data.venues[0]).description),
        defined(data.venues[0]).name,
        JSON.stringify(defined(data.venues[0]).location),
        '[0.95,0.2',
        'demo.invalid',
      ])
        expect(exported).not.toContain(value);
      traces.export = (_, cb): void => cb({ code: 1, error: Error('offline') });
      expect(
        (await reportLoad((): ReturnType<typeof loadFixtures> => loadFixtures(db))).outcome,
      ).toBe('success');
      for (const request of requests) expect(request).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
      await sdk.shutdown();
    }
  }));

test('a failed batch and invalid vector preserve publication and are retried on the next load', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    const provider = fixtureEmbeddings();
    let batch = 0;
    const summary = await reportLoad((): ReturnType<typeof loadFixtures> =>
      loadFixtures(db, undefined, {
        ...provider,
        embed: async (texts): Promise<(number[] | undefined)[]> => {
          if (++batch === 1) throw Error('provider offline');
          const result = await provider.embed(texts);
          result[0] = [1];
          return result;
        },
      }),
    );
    expect(summary.outcome).toBe('partial');
    expect(summary.embeddings).toMatchObject({ generated: 3, pending: 17, failed: 17, skipped: 2 });
    expect((await db.query('SELECT id FROM venues')).rowCount).toBe(22);
    expect((await loadFixtures(db)).embeddings).toMatchObject({
      generated: 17,
      reused: 3,
      pending: 0,
    });
    expect((await loadFixtures(db)).embeddings).toMatchObject({ generated: 0, reused: 20 });
  }));

async function snapshot(db: pg.PoolClient): Promise<unknown[]> {
  const result = [];
  for (const name of ['places', 'venues', 'offerings', 'sources', 'evidence', 'venue_embeddings']) {
    const { rows } = await db.query(
      `SELECT md5(string_agg(to_jsonb(t)::text,'' ORDER BY to_jsonb(t)::text)) AS digest FROM ${name} t`,
    );
    result.push(rows[0].digest);
  }
  return result;
}

test('replays the baseline, repairs edits, drops obsolete fixtures and preserves unrelated data', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    await db.query(
      `INSERT INTO sources (id,canonical_url,language) VALUES ('outside','https://outside.invalid/','en')`,
    );
    const summary = await loadFixtures(db);
    expect(summary).toMatchObject({
      places: 9,
      venues: 22,
      offerings: 45,
      sources: 28,
      evidence: 199,
    });
    const initial = await snapshot(db);
    await loadFixtures(db);
    expect(await snapshot(db)).toEqual(initial);
    await db.query(`UPDATE venues SET name='edited' WHERE id='fixture:bonn:paper';
    INSERT INTO sources (id,canonical_url,language) VALUES ('fixture:bonn:unused','https://unused.invalid/','de')`);
    await loadFixtures(db);
    expect(await snapshot(db)).toEqual(initial);
    expect((await db.query("SELECT canonical_url FROM sources WHERE id='outside'")).rows).toEqual([
      { canonical_url: 'https://outside.invalid/' },
    ]);
  }));

test('bad input and a mid-import collision leave the entire prior state intact', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    const data = await readFixtures();
    await loadFixtures(db, data);
    await db.query(
      "INSERT INTO sources (id,canonical_url,language) VALUES ('outside','https://outside.invalid/','en')",
    );
    const initial = await snapshot(db);
    const original = defined(data.venues[0]).id;
    defined(data.venues[0]).id = 'outside';
    await expect(loadFixtures(db, data)).rejects.toThrow('ownership');
    defined(data.venues[0]).id = original;
    defined(data.venues[0]).street_address = 'Edited address';
    defined(data.sources[0]).canonical_url = 'https://outside.invalid/';
    await expect(loadFixtures(db, data)).rejects.toMatchObject({ code: '23505' });
    expect(await snapshot(db)).toEqual(initial);
    await loadFixtures(db);
    expect(await snapshot(db)).toEqual(initial);
  }));

test('overlap fails before writes, releases the lock and refuses an incomplete schema', (): Promise<void> =>
  withCatalog(async (db, other): Promise<void> => {
    await other.query('SELECT pg_advisory_lock($1)', [fixtureLock]);
    try {
      await expect(loadFixtures(db)).rejects.toThrow('busy');
      expect((await db.query('SELECT id FROM venues')).rowCount).toBe(0);
    } finally {
      await other.query('SELECT pg_advisory_unlock($1)', [fixtureLock]);
    }
    await loadFixtures(db);
    await loadFixtures(other);
    await db.query("DELETE FROM happykid_migrations WHERE version='0003_catalog.sql'");
    await expect(loadFixtures(db)).rejects.toThrow('schema_not_ready');
  }));
