// npm run db:roles: the two roles it makes, and what it prints. The script runs
// as a child process, the way npm runs it. Scenario: "Creating the app role
// prints no secret" (intent/m1-database.md). Threat model row B16.

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { APP_GROUP } from '../../db/roles.ts';
import { ADMIN_PASSWORD, adminUrl, newDatabase, runRoles, runScript, withClient } from './harness.ts';
import type { TestDatabase } from './harness.ts';

const ROLES_SCRIPT = join(import.meta.dirname, '..', '..', 'db', 'roles.ts');

// Fails with a fixed message: on failure the output itself is not printed,
// since a failure here could mean it holds a password.
function assertNoSecret(output: string, database: TestDatabase): void {
  for (const [label, secret] of [
    ['the superuser password', ADMIN_PASSWORD],
    ['the superuser password as in a URL', encodeURIComponent(ADMIN_PASSWORD)],
    ['the owner password', database.ownerPassword],
    ['the app password', database.appPassword],
    ['the owner password as in a URL', encodeURIComponent(database.ownerPassword)],
    ['the app password as in a URL', encodeURIComponent(database.appPassword)],
  ] as const) {
    assert.equal(output.includes(secret), false, `the output holds ${label}`);
  }
  assert.equal(/postgres(?:ql)?:\/\//.test(output), false, 'the output holds a connection string');
}

let database: TestDatabase;
before(async () => {
  database = await newDatabase();
});
after(async () => {
  await database.drop();
});

test('db:roles prints the role names and nothing else, on a first run and on a second', () => {
  for (const run of ['first', 'second']) {
    const result = runRoles(database);
    assert.equal(result.status, 0, `${run} run: status`);
    assertNoSecret(`${result.stdout}${result.stderr}`, database);
    assert.equal(result.stdout, `Roles ready: ${database.owner}, ${database.app} (member of ${APP_GROUP}).\n`, `${run} run: stdout`);
    assert.equal(result.stderr, '', `${run} run: stderr`);
  }
});

// The group the migrations grant the app's rights to (ADR 0010). It is shared
// by every database on the server, so these tests change it only in ways the
// next run of db:roles puts back, and that no member could use: attributes
// are never inherited, and the app can't switch to the group.
test('the group can\'t log in and holds no power, and the app is in it with INHERIT and without SET', async () => {
  assert.equal(runRoles(database).status, 0);
  const { group, member } = await withClient(database.adminUrl, async (client) => ({
    group: (await client.query(
      'SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls, rolreplication FROM pg_roles WHERE rolname = $1',
      [APP_GROUP],
    )).rows,
    member: (await client.query(
      `SELECT m.inherit_option, m.set_option, m.admin_option
       FROM pg_auth_members m JOIN pg_roles g ON g.oid = m.roleid JOIN pg_roles u ON u.oid = m.member
       WHERE g.rolname = $1 AND u.rolname = $2`,
      [APP_GROUP, database.app],
    )).rows,
  }));
  assert.deepEqual(group, [{ rolcanlogin: false, rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolbypassrls: false, rolreplication: false }]);
  assert.deepEqual(member, [{ inherit_option: true, set_option: false, admin_option: false }]);
});

test('a run puts back a power the group was given by hand, and a SET option the app was given', async () => {
  assert.equal(runRoles(database).status, 0);
  await withClient(database.adminUrl, async (client) => {
    await client.query(`ALTER ROLE ${APP_GROUP} CREATEDB`);
    await client.query(`GRANT ${APP_GROUP} TO ${database.app} WITH SET TRUE`);
  });
  assert.equal(runRoles(database).status, 0);
  // Every attribute, not only the one given by hand: the run puts back the
  // whole list, and in a server where the group already exists this is the
  // only run that writes it.
  const rows = await withClient(database.adminUrl, async (client) => ({
    group: (await client.query(
      'SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls, rolreplication FROM pg_roles WHERE rolname = $1',
      [APP_GROUP],
    )).rows,
    set: (await client.query(
      `SELECT m.set_option FROM pg_auth_members m JOIN pg_roles g ON g.oid = m.roleid JOIN pg_roles u ON u.oid = m.member
       WHERE g.rolname = $1 AND u.rolname = $2`,
      [APP_GROUP, database.app],
    )).rows,
  }));
  assert.deepEqual(rows, {
    group: [{ rolcanlogin: false, rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolbypassrls: false, rolreplication: false }],
    set: [{ set_option: false }],
  });
});

test('neither role is a superuser or holds any other power, and both can log in', async () => {
  assert.equal(runRoles(database).status, 0);
  const rows = await withClient(database.adminUrl, async (client) =>
    (await client.query(
      `SELECT rolname, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls, rolreplication, rolcanlogin
       FROM pg_roles WHERE rolname = ANY($1) ORDER BY rolname`,
      [[database.owner, database.app]],
    )).rows,
  );
  assert.deepEqual(rows, [
    { rolname: database.app, rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolbypassrls: false, rolreplication: false, rolcanlogin: true },
    { rolname: database.owner, rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolbypassrls: false, rolreplication: false, rolcanlogin: true },
  ].sort((a, b) => (a.rolname < b.rolname ? -1 : 1)));
});

test('a second run puts back a power a role was given by hand', async () => {
  assert.equal(runRoles(database).status, 0);
  await withClient(database.adminUrl, (client) => client.query(`ALTER ROLE ${database.owner} SUPERUSER`));
  assert.equal(runRoles(database).status, 0);
  const rows = await withClient(database.adminUrl, async (client) =>
    (await client.query('SELECT rolsuper FROM pg_roles WHERE rolname = $1', [database.owner])).rows,
  );
  assert.deepEqual(rows, [{ rolsuper: false }]);
});

test('the owner owns the database and can create a table', async () => {
  assert.equal(runRoles(database).status, 0);
  const rows = await withClient(database.ownerUrl, async (client) => {
    await client.query('CREATE TABLE IF NOT EXISTS owner_made (id int)');
    return (await client.query(
      'SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = current_database()',
    )).rows;
  });
  assert.deepEqual(rows, [{ owner: database.owner }]);
});

test('the app can connect, and can\'t create a table or a temp table', async () => {
  assert.equal(runRoles(database).status, 0);
  await withClient(database.appUrl, async (client) => {
    await assert.rejects(client.query('CREATE TABLE app_made (id int)'), { code: '42501' }, 'the app created a table');
    await assert.rejects(client.query('CREATE TEMP TABLE app_temp (id int)'), { code: '42501' }, 'the app created a temp table');
  });
});

test('a role that was granted nothing can\'t connect', async () => {
  assert.equal(runRoles(database).status, 0);
  const other = `${database.app}_other`;
  await withClient(database.adminUrl, (client) => client.query(`CREATE ROLE ${other} LOGIN PASSWORD 'other_role_throwaway'`));
  try {
    const url = new URL(database.appUrl);
    url.username = other;
    url.password = 'other_role_throwaway';
    await assert.rejects(withClient(url.href, (client) => client.query('SELECT 1')), { code: '42501' });
  } finally {
    await withClient(database.adminUrl, (client) => client.query(`DROP ROLE ${other}`));
  }
});

test('a password with a quote in it is set as written, and is not printed', async () => {
  const quoted = await newDatabase(`it's"a\\password`);
  try {
    const result = runRoles(quoted);
    assert.equal(result.status, 0, 'status');
    assertNoSecret(`${result.stdout}${result.stderr}`, quoted);
    const rows = await withClient(quoted.appUrl, async (client) => (await client.query('SELECT current_user AS who')).rows);
    assert.deepEqual(rows, [{ who: quoted.app }]);
  } finally {
    await quoted.drop();
  }
});

test('a failure names no secret: the wrong superuser password', () => {
  const url = new URL(database.adminUrl);
  url.password = 'wrong_password_throwaway';
  const result = runScript(ROLES_SCRIPT, { ...database.env, ADMIN_DATABASE_URL: url.href });
  assert.equal(result.status, 1, 'status');
  assertNoSecret(`${result.stdout}${result.stderr}`, database);
  assert.equal(`${result.stdout}${result.stderr}`.includes('wrong_password_throwaway'), false, 'the output holds the password it was given');
  // Compared, not matched and shown: a failure here must not print the output.
  assert.equal(result.stderr === 'db:roles failed: 28P01: password authentication failed for user "postgres"\n', true, 'stderr should be the one failure line');
  assert.equal(result.stdout, '');
});

test('a failure names no secret: a database that does not exist', () => {
  const missing = 'ztai_test_no_such_database';
  const owner = new URL(database.ownerUrl);
  owner.pathname = `/${missing}`;
  const app = new URL(database.appUrl);
  app.pathname = `/${missing}`;
  const result = runScript(ROLES_SCRIPT, {
    ADMIN_DATABASE_URL: adminUrl(missing),
    DATABASE_URL: owner.href,
    APP_DATABASE_URL: app.href,
  });
  assert.equal(result.status, 1, 'status');
  assertNoSecret(`${result.stdout}${result.stderr}`, database);
  assert.equal(result.stderr === `db:roles failed: 3D000: database "${missing}" does not exist\n`, true, 'stderr should be the one failure line');
});
