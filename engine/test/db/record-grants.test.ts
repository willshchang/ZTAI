// What the app may do with the record, as the app. Scenario Outline: "The app
// role can't change the record" (intent/m1-database.md). Threat model row E2,
// ADR 0005, ADR 0010.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { APP_GROUP } from '../../db/roles.ts';
import { appendEvent } from '../../src/record/record.ts';
import { migratedDatabase, testStore, withClient } from './harness.ts';
import type { TestDatabase } from './harness.ts';

const MIGRATIONS = join(import.meta.dirname, '..', '..', 'migrations');

let database: TestDatabase;
before(async () => {
  database = await migratedDatabase();
  const { store } = testStore(database.appUrl);
  try {
    await store.withTransaction((tx) => appendEvent(tx, { tenantId: 'tenant-a', eventType: 'test.recorded', requestId: null, at: '2026-11-05T12:00:00.000Z', payload: { n: 1 } }));
  } finally {
    await store.end();
  }
});
after(async () => {
  await database.drop();
});

for (const statement of [
  "UPDATE record_chain SET body = '{}'",
  'DELETE FROM record_chain',
  'TRUNCATE record_chain',
]) {
  test(`the app can't run ${statement.split(' ')[0]} on record_chain`, async () => {
    await withClient(database.appUrl, async (client) => {
      await assert.rejects(client.query(statement), { code: '42501' });
    });
  });
}

// Every grant the app's login, its group and PUBLIC hold in this database: on
// tables, columns, functions and schemas, in every schema but pg_catalog and
// information_schema (review R1-9 of #28), and on the database itself. A
// function or schema with no list of its own has Postgres's default, which
// gives PUBLIC EXECUTE on a function, hence acldefault.
// https://www.postgresql.org/docs/current/ddl-priv.html
const PRIVILEGES = `
WITH who AS (
  SELECT oid, rolname::text AS name FROM pg_roles WHERE rolname IN ($1, $2)
  UNION ALL SELECT 0, 'PUBLIC'
)
SELECT kind, object, grantee, privilege FROM (
  SELECT 'table' AS kind, c.relnamespace::regnamespace || '.' || c.relname AS object, w.name AS grantee, a.privilege_type AS privilege
    FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a JOIN who w ON w.oid = a.grantee
   WHERE c.relnamespace::regnamespace::text NOT IN ('pg_catalog', 'information_schema')
  UNION ALL
  SELECT 'column', c.relnamespace::regnamespace || '.' || c.relname || '.' || t.attname, w.name, a.privilege_type
    FROM pg_attribute t JOIN pg_class c ON c.oid = t.attrelid
    CROSS JOIN LATERAL aclexplode(t.attacl) a JOIN who w ON w.oid = a.grantee
   WHERE c.relnamespace::regnamespace::text NOT IN ('pg_catalog', 'information_schema') AND t.attnum > 0 AND NOT t.attisdropped
  UNION ALL
  SELECT 'function', p.pronamespace::regnamespace || '.' || p.proname, w.name, a.privilege_type
    FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a JOIN who w ON w.oid = a.grantee
   WHERE p.pronamespace::regnamespace::text NOT IN ('pg_catalog', 'information_schema')
  UNION ALL
  SELECT 'schema', n.nspname::text, w.name, a.privilege_type
    FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a JOIN who w ON w.oid = a.grantee
   WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
  UNION ALL
  SELECT 'database', 'this database', w.name, a.privilege_type
    FROM pg_database d CROSS JOIN LATERAL aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a JOIN who w ON w.oid = a.grantee
   WHERE d.datname = current_database()
) found
ORDER BY kind, object, grantee, privilege`;

// Database-wide: the record's grants (M1-6) and the lifecycle's (M1-7,
// engine/migrations/0003_lifecycle.sql). Compared sorted in this file, since
// the server's collation may order names with underscores another way.
interface Privilege { kind: string; object: string; grantee: string; privilege: string }
const sorted = (rows: Privilege[]): Privilege[] =>
  [...rows].sort((a, b) => JSON.stringify(Object.values(a)) < JSON.stringify(Object.values(b)) ? -1 : 1);

test('the app holds exactly this in the database, and nothing more', async () => {
  const rows = await withClient(database.adminUrl, async (client) => (await client.query(PRIVILEGES, [database.app, APP_GROUP])).rows as Privilege[]);
  const recordColumns = ['body', 'event_type', 'hash', 'prev_hash', 'request_id', 'seq', 'tenant_id'];
  const requestColumns = ['tenant_id', 'requester_kind', 'requester_id', 'type', 'action', 'params', 'on_behalf_of', 'reason'];
  assert.deepEqual(sorted(rows), sorted([
    ...recordColumns.map((column) => ({ kind: 'column', object: `public.record_chain.${column}`, grantee: APP_GROUP, privilege: 'INSERT' })),
    ...requestColumns.map((column) => ({ kind: 'column', object: `public.requests.${column}`, grantee: APP_GROUP, privilege: 'INSERT' })),
    { kind: 'column', object: 'public.requests.state', grantee: APP_GROUP, privilege: 'UPDATE' },
    { kind: 'database', object: 'this database', grantee: database.app, privilege: 'CONNECT' },
    // A CHECK on requests calls it as whoever inserts (0003, the M1-7 spike).
    { kind: 'function', object: 'public.request_params_keys_once', grantee: APP_GROUP, privilege: 'EXECUTE' },
    { kind: 'schema', object: 'public', grantee: 'PUBLIC', privilege: 'USAGE' },
    { kind: 'table', object: 'public.record_chain', grantee: APP_GROUP, privilege: 'SELECT' },
    { kind: 'table', object: 'public.request_transitions', grantee: APP_GROUP, privilege: 'SELECT' },
    { kind: 'table', object: 'public.requests', grantee: APP_GROUP, privilege: 'SELECT' },
  ]));
});

test('the app is a member of the group with INHERIT and without SET or ADMIN, and the owner is not', async () => {
  const rows = await withClient(database.adminUrl, async (client) => (await client.query(
    `SELECT u.rolname AS member, m.inherit_option, m.set_option, m.admin_option
     FROM pg_auth_members m JOIN pg_roles g ON g.oid = m.roleid JOIN pg_roles u ON u.oid = m.member
     WHERE g.rolname = $1 AND u.rolname IN ($2, $3)`,
    [APP_GROUP, database.app, database.owner],
  )).rows);
  assert.deepEqual(rows, [{ member: database.app, inherit_option: true, set_option: false, admin_option: false }]);
});

// Memberships the grant lists above don't show: a predefined role such as
// pg_read_all_data or pg_write_all_data would give the app rights on every
// table without a line in any table's list.
test('the app is a member of the group and of no other role, and the group of none', async () => {
  const rows = await withClient(database.adminUrl, async (client) => (await client.query(
    `SELECT g.rolname AS role, u.rolname AS member
     FROM pg_auth_members m JOIN pg_roles g ON g.oid = m.roleid JOIN pg_roles u ON u.oid = m.member
     WHERE u.rolname IN ($1, $2) ORDER BY 1, 2`,
    [database.app, APP_GROUP],
  )).rows);
  assert.deepEqual(rows, [{ role: APP_GROUP, member: database.app }]);
});

test('the app can\'t switch to the group, set created_at, or touch the table\'s triggers', async () => {
  await withClient(database.appUrl, async (client) => {
    await assert.rejects(client.query(`SET ROLE ${APP_GROUP}`), { code: '42501' }, 'SET ROLE');
    await assert.rejects(
      client.query("INSERT INTO record_chain (tenant_id, seq, event_type, request_id, body, prev_hash, hash, created_at) VALUES ('t', 1, 'a.b', NULL, '{}', repeat('0', 64), repeat('0', 64), now())"),
      { code: '42501' },
      'created_at',
    );
    await assert.rejects(client.query('ALTER TABLE record_chain DISABLE TRIGGER record_chain_no_change'), { code: '42501' }, 'DISABLE TRIGGER');
    await assert.rejects(client.query('DROP TRIGGER record_chain_link ON record_chain'), { code: '42501' }, 'DROP TRIGGER');
  });
});

// Every name after TO, a list included, up to WITH, GRANTED BY or the end of
// the statement. A tripwire next to the lists above: a grant built in a DO
// block gets past it.
function granteesOf(sql: string): string[] {
  const grantees: string[] = [];
  const text = sql.replace(/--.*$/gm, '');
  for (const match of text.matchAll(/\bGRANT\b[^;]*?\bTO\s+([^;]*?)\s*(?:\bWITH\b[^;]*|\bGRANTED\s+BY\b[^;]*)?;/gi)) {
    for (const name of (match[1] ?? '').split(',')) grantees.push(name.trim());
  }
  return grantees;
}

test('every grant in the migrations goes to the group, and only to it', () => {
  const grantees = new Set<string>();
  for (const name of readdirSync(MIGRATIONS).filter((file) => file.endsWith('.sql'))) {
    for (const grantee of granteesOf(readFileSync(join(MIGRATIONS, name), 'utf8'))) grantees.add(grantee);
  }
  assert.deepEqual([...grantees], [APP_GROUP]);
});

test('the scan reads every name a grant goes to', () => {
  assert.deepEqual(granteesOf('GRANT SELECT ON t TO a;'), ['a']);
  assert.deepEqual(granteesOf('GRANT SELECT ON t TO a, PUBLIC;\n-- GRANT SELECT ON t TO hidden;\ngrant insert (x) on t to b with grant option;'), ['a', 'PUBLIC', 'b']);
  assert.deepEqual(granteesOf('GRANT a TO b WITH INHERIT TRUE, SET FALSE;'), ['b']);
  assert.deepEqual(granteesOf('REVOKE SELECT ON t FROM a;'), []);
});
