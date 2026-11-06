// Registry #26 R1-3: the app can't create objects in the public schema on any
// Postgres version, because migration 0001 says so, not because of a default.
// Postgres 15 and later already take CREATE away from PUBLIC; this test puts
// the old default back first, so it fails without the migration's line.
// https://www.postgresql.org/docs/current/ddl-schemas.html

import assert from 'node:assert/strict';
import { after, test } from 'node:test';

import { migrateConfig, runMigrations } from '../../db/migrate.ts';
import { newDatabase, runRoles, withClient } from './harness.ts';
import type { TestDatabase } from './harness.ts';

let database: TestDatabase | undefined;
after(async () => {
  await database?.drop();
});

test('with CREATE given back to PUBLIC, the migrations take it away again', async () => {
  database = await newDatabase();
  const made = database;
  await withClient(made.adminUrl, (client) => client.query('GRANT CREATE ON SCHEMA public TO PUBLIC'));
  assert.equal(runRoles(made).status, 0, 'db:roles');
  // A control: the old default really is back.
  await withClient(made.appUrl, (client) => client.query('CREATE TABLE before_migrations (id int)'));
  await runMigrations(migrateConfig({ DATABASE_URL: made.ownerUrl }), () => {});
  await withClient(made.appUrl, async (client) => {
    await assert.rejects(client.query('CREATE TABLE after_migrations (id int)'), { code: '42501' }, 'the app created a table');
  });
});
