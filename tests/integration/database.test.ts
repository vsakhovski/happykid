import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import pg from 'pg';
import { testDatabase } from '../../apps/api/src/config.js';
import { migrate, readMigrations } from '../../apps/api/src/db/migrate.js';
import { probe } from '../../apps/api/src/db/database.js';

test('spatial bootstrap, repeat, checksum and rollback', async () => {
  const pool = new pg.Pool({connectionString:testDatabase(), connectionTimeoutMillis:3000});
  const schema = 'test_' + randomUUID().replaceAll('-','');
  try {
    const client = await pool.connect();
    try {
      const files = await readMigrations();
      await migrate(client, files);
      await migrate(client, files);
      expect(await probe(pool)).toBe(true);
      const result = await client.query(`SELECT postgis_lib_version() AS postgis,
        (SELECT default_version FROM pg_available_extensions WHERE name = 'vector') AS vector,
        ST_DWithin('SRID=4326;POINT(7 50)'::geography,'SRID=4326;POINT(7 50.001)'::geography,150) AS nearby`);
      console.log(result.rows[0]);
      expect(result.rows[0].nearby).toBe(true);
      expect((await client.query('SELECT version FROM happykid_migrations')).rowCount).toBe(files.length);
      await expect(migrate(client,[{...files[0]!,sql:'SELECT 1'}])).rejects.toThrow('mismatch');

      await client.query('CREATE SCHEMA ' + schema);
      try {
        await client.query('SET search_path TO ' + schema);
        await expect(migrate(client,[{version:'bad',sql:'CREATE TABLE example(id int); SELECT 1/0'}])).rejects.toThrow();
        expect((await client.query("SELECT to_regclass('example') AS t")).rows[0].t).toBeNull();
        expect((await client.query('SELECT * FROM happykid_migrations')).rowCount).toBe(0);
      } finally {
        await client.query('RESET search_path');
        await client.query('DROP SCHEMA ' + schema + ' CASCADE');
      }
    } finally {client.release(true);}
  } finally {await pool.end();}
}, 30000);
