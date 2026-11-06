// npm run db:migrate. Scenario: "Migrations run in order"
// (intent/m1-database.md). Each case gets an empty database and its own
// fixture files in a temp folder. The real engine/migrations folder is run once,
// as a child process, the way npm runs it.

import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { clientConfig } from '../../db/env.ts';
import { migrateConfig, runMigrations } from '../../db/migrate.ts';
import { MIGRATE_SCRIPT, newDatabase, runRoles, runScript, withClient } from './harness.ts';
import type { TestDatabase } from './harness.ts';

const TEMP = mkdtempSync(join(tmpdir(), 'ztai-migrate-'));
const MIGRATIONS = join(import.meta.dirname, '..', '..', 'migrations');
after(() => rmSync(TEMP, { recursive: true, force: true }));

function folderWith(files: Readonly<Record<string, string>>): string {
  const made = mkdtempSync(join(TEMP, 'm-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(made, name), text);
  return made;
}

const databases: TestDatabase[] = [];
after(async () => {
  for (const database of databases) await database.drop();
});

async function emptyDatabase(): Promise<TestDatabase> {
  const database = await newDatabase();
  databases.push(database);
  assert.equal(runRoles(database).status, 0, 'db:roles');
  return database;
}

function migrate(database: TestDatabase, dir: string, lines: string[] = []): Promise<readonly string[]> {
  return runMigrations(migrateConfig({ DATABASE_URL: database.ownerUrl }), (line) => lines.push(line), dir);
}

async function applied(database: TestDatabase): Promise<string[]> {
  return withClient(database.ownerUrl, async (client) =>
    (await client.query('SELECT name FROM pgmigrations ORDER BY id')).rows.map((row) => row.name as string),
  );
}

async function tableExists(database: TestDatabase, table: string): Promise<boolean> {
  return withClient(database.ownerUrl, async (client) =>
    (await client.query('SELECT to_regclass($1) AS found', [`public.${table}`])).rows[0].found !== null,
  );
}

const IN_ORDER = {
  // 0010 sorts after 0002 by number, and before it as plain text.
  '0010_third.sql': 'INSERT INTO log (n) VALUES (3);',
  '0001_first.sql': 'CREATE TABLE log (seq serial, n int); INSERT INTO log (n) VALUES (1);',
  '0002_second.sql': 'INSERT INTO log (n) VALUES (2);',
};

test('every migration runs, in number order', async () => {
  const database = await emptyDatabase();
  const ran = await migrate(database, folderWith(IN_ORDER));
  assert.deepEqual(ran, ['0001_first', '0002_second', '0010_third']);
  assert.deepEqual(await applied(database), ['0001_first', '0002_second', '0010_third']);
  const order = await withClient(database.ownerUrl, async (client) =>
    (await client.query('SELECT n FROM log ORDER BY seq')).rows.map((row) => row.n as number),
  );
  assert.deepEqual(order, [1, 2, 3]);
});

test('a second run changes nothing: each migration runs once', async () => {
  const database = await emptyDatabase();
  const dir = folderWith(IN_ORDER);
  await migrate(database, dir);
  assert.deepEqual(await migrate(database, dir), []);
  const count = await withClient(database.ownerUrl, async (client) =>
    (await client.query('SELECT count(*)::int AS rows FROM log')).rows[0].rows as number,
  );
  assert.equal(count, 3);
});

test('each migration has its own transaction: when the second fails, the first stays and the rest left nothing', async () => {
  const database = await emptyDatabase();
  const dir = folderWith({
    '0001_first.sql': 'CREATE TABLE first_table (id int);',
    '0002_second.sql': 'CREATE TABLE second_table (id int); SELECT 1/0;',
    '0003_third.sql': 'CREATE TABLE third_table (id int);',
  });
  await assert.rejects(migrate(database, dir), { code: '22012' });
  assert.deepEqual(await applied(database), ['0001_first']);
  assert.equal(await tableExists(database, 'first_table'), true, 'the first migration should stay');
  assert.equal(await tableExists(database, 'second_table'), false, 'the failed migration should leave nothing');
  assert.equal(await tableExists(database, 'third_table'), false, 'the third migration should not run');
});

test('a new file numbered below one already applied is refused', async () => {
  const database = await emptyDatabase();
  const dir = folderWith({ '0002_second.sql': 'SELECT 1;' });
  await migrate(database, dir);
  writeFileSync(join(dir, '0001_first.sql'), 'CREATE TABLE late_table (id int);');
  await assert.rejects(migrate(database, dir), /Not run migration 0001_first is preceding already run migration 0002_second/);
  assert.equal(await tableExists(database, 'late_table'), false);
});

test('a file with no Down section can\'t be run backwards', async () => {
  const { runner } = await import('node-pg-migrate');
  const database = await emptyDatabase();
  const dir = folderWith({ '0001_first.sql': 'CREATE TABLE kept_table (id int);' });
  await migrate(database, dir);
  await assert.rejects(
    runner({ databaseUrl: clientConfig(migrateConfig({ DATABASE_URL: database.ownerUrl })), dir, direction: 'down', count: 1, migrationsTable: 'pgmigrations', logger: { debug() {}, info() {}, warn() {}, error() {} } }),
    /disabled down migration/,
  );
  assert.equal(await tableExists(database, 'kept_table'), true);
});

test('the app role can\'t run migrations', async () => {
  const database = await emptyDatabase();
  const dir = folderWith({ '0001_first.sql': 'CREATE TABLE app_made (id int);' });
  await assert.rejects(migrate({ ...database, ownerUrl: database.appUrl }, dir), /permission denied/);
  assert.equal(await tableExists(database, 'app_made'), false);
});

test('what the tool logs passes through the filter: a password in a failed statement is not printed', async () => {
  const database = await emptyDatabase();
  const lines: string[] = [];
  const dir = folderWith({ '0001_first.sql': `SELECT '${database.ownerPassword}'; SELECT 1/0;` });
  await assert.rejects(migrate(database, dir, lines), { code: '22012' });
  // A control: the failed statement really was logged.
  assert.ok(lines.some((line) => line.includes('SELECT 1/0')), 'the tool should log the statement that failed');
  assert.equal(lines.some((line) => line.includes(database.ownerPassword)), false, 'a logged line holds the password');
});

let realFolder: TestDatabase;
before(async () => {
  realFolder = await emptyDatabase();
});

test('the script on the real folder: it runs as the owner, runs each migration once and prints no secret', async () => {
  const files = readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql')).map((name) => name.slice(0, -'.sql'.length)).sort();
  assert.ok(files.length > 0, 'the real folder should hold migrations');
  for (const run of ['first', 'second']) {
    const result = runScript(MIGRATE_SCRIPT, { DATABASE_URL: realFolder.ownerUrl });
    assert.equal(result.status, 0, `${run} run: status`);
    const output = `${result.stdout}${result.stderr}`;
    assert.equal(output.includes(realFolder.ownerPassword), false, `${run} run: the output holds the owner password`);
    assert.equal(/postgres(?:ql)?:\/\//.test(output), false, `${run} run: the output holds a connection string`);
    if (run === 'first') {
      for (const name of files) assert.ok(result.stdout.includes(`MIGRATION ${name} (UP)`), `the first run should run ${name}`);
    } else {
      assert.equal(result.stdout, 'No migrations to run!\n', 'the second run should have nothing to do');
    }
  }
  assert.deepEqual(await applied(realFolder), files);
});

test('the script with the wrong password fails, names the problem and prints no secret', () => {
  const url = new URL(realFolder.ownerUrl);
  url.password = 'wrong_password_throwaway';
  const result = runScript(MIGRATE_SCRIPT, { DATABASE_URL: url.href });
  assert.equal(result.status, 1, 'status');
  const output = `${result.stdout}${result.stderr}`;
  assert.equal(output.includes('wrong_password_throwaway'), false, 'the output holds the password');
  assert.equal(/postgres(?:ql)?:\/\//.test(output), false, 'the output holds a connection string');
  // Compared, not matched and shown: a failure here must not print the output.
  assert.equal(result.stderr.includes('db:migrate failed: 28P01: password authentication failed'), true, 'stderr should name the failure');
});

test('the script with no DATABASE_URL is refused, by name', () => {
  const result = runScript(MIGRATE_SCRIPT, {});
  assert.equal(result.status, 1, 'status');
  assert.equal(result.stderr, 'db:migrate refused: DATABASE_URL is missing.\n');
});
