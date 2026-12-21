import { randomUUID } from 'node:crypto';

import pg from 'pg';
import { expect, test } from 'vitest';

import { buildApp } from '../../apps/api/src/app.js';
import { testDatabase } from '../../apps/api/src/config.js';
import { probe } from '../../apps/api/src/db/database.js';
import { migrate, readMigrations } from '../../apps/api/src/db/migrate.js';
import { withCatalog } from './catalog-db.js';

test('readiness requires both the usage migration and its table in the active schema', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    const logs: string[] = [];
    const app = buildApp({
      check: (logger): Promise<boolean> => probe(db, logger),
      sink: { write: (line): number => logs.push(line) },
    });
    try {
      await db.query('BEGIN');
      await db.query("DELETE FROM happykid_migrations WHERE version='0004_provider_usage.sql'");
      const missing = await app.inject('/health/ready');
      expect(missing.statusCode).toBe(503);
      expect(missing.json().status).toBe('unavailable');
      expect(logs.join('')).toContain('npm.cmd run db:migrate');
      expect((await app.inject('/health/live')).statusCode).toBe(200);
      await db.query('ROLLBACK');

      // The public fallback schema also has provider_usage. It must not mask a missing local table.
      await db.query('BEGIN');
      await db.query('ALTER TABLE provider_usage RENAME TO hidden_usage');
      expect((await app.inject('/health/ready')).statusCode).toBe(503);
      expect(logs.join('')).toContain('provider_usage missing from the migrated schema');
      await db.query('ROLLBACK');
      expect((await app.inject('/health/ready')).statusCode).toBe(200);
    } finally {
      await app.close();
    }
  }));

test('a fresh catalog enforces keys, bounds, subject and description checks', (): Promise<void> =>
  withCatalog(async (db): Promise<void> => {
    expect(await probe(db)).toBe(true);
    const place =
      "INSERT INTO places (id,market,kind,canonical_name,reference_point) VALUES ('p','de-bonn','city','Test','POINT(7 50)')";
    await db.query(place);
    await expect(db.query(place)).rejects.toMatchObject({ code: '23505' });
    await db.query(`INSERT INTO venues (id,name,admin_place_id,street_address,location,timezone,last_verified_at)
    VALUES ('v','Test','p','Demo 1','POINT(7 50)','Europe/Berlin',now())`);
    await expect(db.query("UPDATE venues SET description='missing hash'")).rejects.toMatchObject({
      code: '23514',
    });
    const offer = `INSERT INTO offerings (id,venue_id,title,format_id,occasion_ids,min_age,max_age)
    VALUES ('o',$1,'Test','studio','{birthday}',5,$2)`;
    await expect(db.query(offer, ['unknown', 8])).rejects.toMatchObject({ code: '23503' });
    await expect(db.query(offer, ['v', 4])).rejects.toMatchObject({ code: '23514' });
    await db.query(offer, ['v', 8]);
    await db.query(
      "INSERT INTO sources (id,canonical_url,language) VALUES ('s','https://example.invalid','de')",
    );
    const invalidSubjects: (string | null)[][] = [
      [null, null],
      ['v', 'o'],
    ];
    for (const ids of invalidSubjects) {
      await expect(
        db.query(
          `INSERT INTO evidence
      (id,source_id,venue_id,offering_id,fact_key,normalized_value,excerpt,observed_at,verification_method,expires_at)
      VALUES ('e','s',$1,$2,'test','true','Test',now(),'fixture',now()+interval '1 day')`,
          ids,
        ),
      ).rejects.toMatchObject({ code: '23514' });
    }
  }));

test('spatial and vector bootstrap, repeat, checksum and rollback', async (): Promise<void> => {
  const pool = new pg.Pool({ connectionString: testDatabase(), connectionTimeoutMillis: 3000 });
  const schema = 'test_' + randomUUID().replaceAll('-', '');
  try {
    const client = await pool.connect();
    try {
      const files = await readMigrations();
      await migrate(client, files);
      await migrate(client, files);
      expect(await probe(pool)).toBe(true);
      const result = await client.query(`SELECT postgis_lib_version() AS postgis,
        (SELECT extversion FROM pg_extension WHERE extname = 'vector') AS vector,
        1 - ('[1,0]'::vector <=> '[1,0]'::vector) AS similarity,
        ST_DWithin('SRID=4326;POINT(7 50)'::geography,'SRID=4326;POINT(7 50.001)'::geography,150) AS nearby`);
      console.log(result.rows[0]);
      expect(result.rows[0].nearby).toBe(true);
      expect(result.rows[0].similarity).toBe(1);
      expect((await client.query('SELECT version FROM happykid_migrations')).rowCount).toBe(
        files.length,
      );
      await expect(
        migrate(
          client,
          files.map((f, i): { version: string; sql: string } =>
            i === 0 ? { ...f, sql: 'SELECT 1' } : f,
          ),
        ),
      ).rejects.toThrow('mismatch');

      await client.query('CREATE SCHEMA ' + schema);
      try {
        await client.query('SET search_path TO ' + schema);
        await expect(
          migrate(client, [{ version: 'bad', sql: 'CREATE TABLE example(id int); SELECT 1/0' }]),
        ).rejects.toThrow();
        expect((await client.query("SELECT to_regclass('example') AS t")).rows[0].t).toBeNull();
        expect((await client.query('SELECT * FROM happykid_migrations')).rowCount).toBe(0);
        // History is local to this schema. Only extension types and functions come from public.
        await client.query('SET search_path TO ' + schema + ', public');
        await migrate(client, files.slice(0, 1));
        expect(await probe(client)).toBe(false);
        await migrate(client, files);
        expect(await probe(client)).toBe(true);
        expect((await client.query('SELECT * FROM venues')).rowCount).toBe(0);
        expect(
          (await client.query('SELECT count(*) FROM pg_tables WHERE schemaname = $1', [schema]))
            .rows[0].count,
        ).toBe('8');
      } finally {
        await client.query('RESET search_path');
        await client.query('DROP SCHEMA ' + schema + ' CASCADE');
      }
    } finally {
      client.release(true);
    }
  } finally {
    await pool.end();
  }
}, 30000);
