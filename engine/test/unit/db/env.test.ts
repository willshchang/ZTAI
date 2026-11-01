// The checks on a database URL, and what the two scripts read and print when
// they refuse. No database here: this runs in npm test. Threat model row B16.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';

import { ADMIN_USER, DbEnvError, ROLE_NAME, describeError, hideSecrets, readDbUrl } from '../../../db/env.ts';
import { migrateConfig } from '../../../db/migrate.ts';
import { rolesConfig, rolesSecrets } from '../../../db/roles.ts';

const ENGINE = join(import.meta.dirname, '..', '..', '..');
const ROLES_SCRIPT = join(ENGINE, 'db', 'roles.ts');
const MIGRATE_SCRIPT = join(ENGINE, 'db', 'migrate.ts');
const MARKER = 'MARKERpw12345';

function good(role: string, database = 'ztai'): string {
  return `postgres://${role}:${MARKER}@127.0.0.1:5432/${database}`;
}

function refusal(env: Record<string, string | undefined>, variable: string, rule: RegExp): string {
  try {
    readDbUrl(env, variable, rule);
  } catch (error) {
    assert.ok(error instanceof DbEnvError, 'a refusal should be a DbEnvError');
    assert.equal(error.message.includes(MARKER), false, 'a reason must not hold the password');
    return error.message;
  }
  return assert.fail('the value should have been refused');
}

test('a good URL is read into a frozen copy', () => {
  const read = readDbUrl({ DATABASE_URL: good('ztai_owner') }, 'DATABASE_URL', ROLE_NAME);
  assert.deepEqual(read, { variable: 'DATABASE_URL', url: good('ztai_owner'), user: 'ztai_owner', password: MARKER, database: 'ztai' });
  assert.equal(Object.isFrozen(read), true);
  assert.equal(readDbUrl({ A: 'postgresql://ztai_a:p@localhost/z' }, 'A', ROLE_NAME).password, 'p');
  assert.equal(readDbUrl({ A: good('postgres') }, 'A', ADMIN_USER).user, 'postgres');
});

test('a password is decoded, as the driver reads it', () => {
  assert.equal(readDbUrl({ A: 'postgres://ztai_a:it%27s@127.0.0.1/z' }, 'A', ROLE_NAME).password, "it's");
});

test('a variable that is missing or empty is refused, by name', () => {
  assert.equal(refusal({}, 'DATABASE_URL', ROLE_NAME), 'DATABASE_URL is missing.');
  assert.equal(refusal({ DATABASE_URL: '' }, 'DATABASE_URL', ROLE_NAME), 'DATABASE_URL is missing.');
  assert.equal(refusal({ DATABASE_URL: undefined }, 'DATABASE_URL', ROLE_NAME), 'DATABASE_URL is missing.');
});

test('a value that is not a text is refused, not converted', () => {
  assert.equal(refusal({ A: 7 as unknown as string }, 'A', ROLE_NAME), 'A is missing.');
});

test('a URL that can\'t be read is refused, and the reason holds nothing of it', () => {
  for (const text of [`postgres://u:${MARKER}@[bad:5432/z`, `postgres://u:${MARKER}@127.0.0.1:notaport/z`, MARKER]) {
    assert.equal(refusal({ A: text }, 'A', ROLE_NAME), "A can't be read as a URL.", text);
  }
});

test('only a Postgres URL is read', () => {
  assert.equal(refusal({ A: `http://ztai_a:${MARKER}@127.0.0.1/z` }, 'A', ROLE_NAME), 'A must start with postgres://.');
});

test('a host that is not this machine is refused', () => {
  for (const host of ['10.0.0.5', 'db.example.test', '0.0.0.0', '127.0.0.1.example.test', '[::2]']) {
    assert.equal(
      refusal({ A: `postgres://ztai_a:${MARKER}@${host}:5432/z` }, 'A', ROLE_NAME),
      'A must point at this machine (127.0.0.1 or localhost).',
      host,
    );
  }
});

test('a query or fragment is refused: the driver reads settings from the query, and ?host= would replace the host', () => {
  for (const tail of ['?host=db.example.test', '?port=1', '?user=postgres', `?password=${MARKER}`, '?sslmode=disable', '#x']) {
    assert.equal(
      refusal({ A: `postgres://ztai_a:${MARKER}@127.0.0.1:5432/z${tail}` }, 'A', ROLE_NAME),
      'A must have no query or fragment after the database name.',
      tail,
    );
  }
});

test('a role name outside the rule is refused', () => {
  for (const user of ['postgres', 'ZTAI_OWNER', 'ztai_', 'ztai_a%22b', 'ztai_a%20b', 'other']) {
    assert.match(refusal({ A: good(user) }, 'A', ROLE_NAME), /^A has a user name outside the rule /, user);
  }
  assert.match(refusal({ A: good('ztai_owner') }, 'A', ADMIN_USER), /^A has a user name outside the rule /);
});

test('a database name outside the rule is refused', () => {
  for (const database of ['', 'Ztai', 'a%22b', 'a/b', '1a']) {
    assert.match(refusal({ A: good('ztai_a', database) }, 'A', ROLE_NAME), /^A has a database name outside the rule /, database);
  }
});

test('a URL with no password, or a part that can\'t be decoded, is refused', () => {
  assert.equal(refusal({ A: 'postgres://ztai_a@127.0.0.1/z' }, 'A', ROLE_NAME), 'A has no password.');
  assert.equal(refusal({ A: 'postgres://ztai_a:%E0%A4%A@127.0.0.1/z' }, 'A', ROLE_NAME), "A has a password that can't be decoded.");
});

// Which variables each script reads. The script takes the environment as an
// object, so a Proxy can record every name it asks for.

function recording(values: Record<string, string>): { env: Record<string, string | undefined>; reads: string[] } {
  const reads: string[] = [];
  const env = new Proxy(values, {
    get(target, name) {
      reads.push(String(name));
      return Reflect.get(target, name);
    },
  });
  return { env, reads };
}

test('db:migrate reads DATABASE_URL once, and nothing else', () => {
  const { env, reads } = recording({
    DATABASE_URL: good('ztai_owner'),
    ADMIN_DATABASE_URL: good('postgres'),
    APP_DATABASE_URL: good('ztai_app'),
  });
  assert.equal(migrateConfig(env).user, 'ztai_owner');
  assert.deepEqual(reads, ['DATABASE_URL']);
});

test('db:roles reads its three variables once each', () => {
  const { env, reads } = recording({
    DATABASE_URL: good('ztai_owner'),
    ADMIN_DATABASE_URL: good('postgres'),
    APP_DATABASE_URL: good('ztai_app'),
    POSTGRES_PASSWORD: 'unused',
  });
  rolesConfig(env);
  assert.deepEqual(reads, ['ADMIN_DATABASE_URL', 'DATABASE_URL', 'APP_DATABASE_URL']);
});

// A tripwire next to the recording tests: a name built at run time gets past it.
function filesNaming(root: string, name: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    if (readFileSync(file, 'utf8').includes(name)) found.push(relative(ENGINE, file).replaceAll('\\', '/'));
  }
  return found;
}

test('under engine/db and engine/src only db:roles names the superuser\'s URL', () => {
  assert.deepEqual(filesNaming(join(ENGINE, 'db'), 'ADMIN_DATABASE_URL'), ['db/roles.ts']);
  assert.deepEqual(filesNaming(join(ENGINE, 'src'), 'ADMIN_DATABASE_URL'), []);
});

test('the scan finds the name when it is there', () => {
  assert.deepEqual(filesNaming(join(ENGINE, 'db'), 'DbEnvError').sort(), ['db/env.ts', 'db/migrate.ts', 'db/roles.ts']);
});

test('db:roles refuses settings that don\'t fit together', () => {
  const owner = good('ztai_owner');
  const app = good('ztai_app');
  const admin = good('postgres');
  assert.throws(() => rolesConfig({ ADMIN_DATABASE_URL: admin, DATABASE_URL: owner, APP_DATABASE_URL: owner }), /must name two different roles/);
  assert.throws(() => rolesConfig({ ADMIN_DATABASE_URL: admin, DATABASE_URL: owner, APP_DATABASE_URL: good('ztai_app', 'other') }), /must name the same database/);
  assert.throws(() => rolesConfig({ ADMIN_DATABASE_URL: good('postgres', 'other'), DATABASE_URL: owner, APP_DATABASE_URL: app }), /must name the same database/);
  assert.throws(() => rolesConfig({ ADMIN_DATABASE_URL: owner, DATABASE_URL: owner, APP_DATABASE_URL: app }), /ADMIN_DATABASE_URL has a user name outside the rule/);
});

test('db:roles keeps all three passwords out of a failure', () => {
  const url = (role: string, password: string) => `postgres://${role}:${password}@127.0.0.1:5432/ztai`;
  const config = rolesConfig({
    ADMIN_DATABASE_URL: url('postgres', 'pw_admin'),
    DATABASE_URL: url('ztai_owner', 'pw_owner'),
    APP_DATABASE_URL: url('ztai_app', 'pw_app'),
  });
  assert.deepEqual(rolesSecrets(config), ['pw_admin', 'pw_owner', 'pw_app']);
});

// Taking secrets out of text.

test('a secret is taken out of a message, as written and as it looks in a URL', () => {
  assert.equal(hideSecrets(`a ${MARKER} b`, [MARKER]), 'a [hidden] b');
  assert.equal(hideSecrets('a p%40ss b', ['p@ss']), 'a [hidden] b');
  assert.equal(hideSecrets('a p@ss b', ['p@ss']), 'a [hidden] b');
  assert.equal(hideSecrets('nothing here', [MARKER]), 'nothing here');
  assert.equal(hideSecrets(`connect ${good('ztai_a')} failed`, []), 'connect [database URL] failed');
  assert.equal(hideSecrets('postgresql://a:b@c/d', []), '[database URL]');
});

test('an error is described by its code and a safe message', () => {
  assert.equal(describeError(Object.assign(new Error(`bad ${MARKER}`), { code: '28P01' }), [MARKER]), '28P01: bad [hidden]');
  assert.equal(describeError(new Error('plain'), []), 'plain');
  assert.equal(describeError(Object.assign(new Error('x'), { code: 7 }), []), 'x');
});

test('an error that can\'t be read is refused, not converted', () => {
  assert.equal(describeError(`text with ${MARKER}`, [MARKER]), "an error that can't be read");
  assert.equal(describeError(undefined, []), "an error that can't be read");
  const throwing = new Error('x');
  Object.defineProperty(throwing, 'message', {
    get() {
      throw new Error('no');
    },
  });
  assert.equal(describeError(throwing, []), "an error that can't be read");
});

// The two scripts as child processes, when they refuse or can't reach a
// database. Nothing here needs one. Each child gets its own short limit.

function runScript(script: string, env: Record<string, string>): { status: number | null; output: string; stderr: string; stdout: string } {
  const base: Record<string, string | undefined> = { ...process.env };
  for (const name of ['ADMIN_DATABASE_URL', 'DATABASE_URL', 'APP_DATABASE_URL', 'NODE_TEST_CONTEXT']) delete base[name];
  const result = spawnSync(process.execPath, [script], { encoding: 'utf8', env: { ...base, ...env }, timeout: 30_000 });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, output: `${result.stdout}${result.stderr}` };
}

const ALL_GOOD = { ADMIN_DATABASE_URL: good('postgres'), DATABASE_URL: good('ztai_owner'), APP_DATABASE_URL: good('ztai_app') };

test('db:roles with a setting it can\'t use refuses by name, and prints no value', () => {
  const cases: Array<[Record<string, string>, string]> = [
    [{}, 'db:roles refused: ADMIN_DATABASE_URL is missing.\n'],
    [{ ...ALL_GOOD, APP_DATABASE_URL: '' }, 'db:roles refused: APP_DATABASE_URL is missing.\n'],
    [{ ...ALL_GOOD, DATABASE_URL: `postgres://ztai_owner:${MARKER}@[bad/z` }, "db:roles refused: DATABASE_URL can't be read as a URL.\n"],
    [{ ...ALL_GOOD, ADMIN_DATABASE_URL: `postgres://postgres:${MARKER}@db.example.test/ztai` }, 'db:roles refused: ADMIN_DATABASE_URL must point at this machine (127.0.0.1 or localhost).\n'],
  ];
  for (const [env, reason] of cases) {
    const result = runScript(ROLES_SCRIPT, env);
    assert.equal(result.status, 1, reason);
    assert.equal(result.stdout, '', reason);
    assert.equal(result.stderr.includes(MARKER), false, 'the output holds the password');
    assert.equal(result.stderr, reason);
  }
});

test('db:roles with no database to reach fails, and prints no value', () => {
  const closed = (role: string) => `postgres://${role}:${MARKER}@127.0.0.1:1/ztai`;
  const result = runScript(ROLES_SCRIPT, { ADMIN_DATABASE_URL: closed('postgres'), DATABASE_URL: closed('ztai_owner'), APP_DATABASE_URL: closed('ztai_app') });
  assert.equal(result.status, 1);
  assert.equal(result.output.includes(MARKER), false, 'the output holds the password');
  assert.equal(/postgres(?:ql)?:\/\//.test(result.output), false, 'the output holds a connection string');
  assert.match(result.stderr, /^db:roles failed: ECONNREFUSED: /);
});

test('db:migrate with no database to reach fails, and prints no value', () => {
  const result = runScript(MIGRATE_SCRIPT, { DATABASE_URL: `postgres://ztai_owner:${MARKER}@127.0.0.1:1/ztai` });
  assert.equal(result.status, 1);
  assert.equal(result.output.includes(MARKER), false, 'the output holds the password');
  assert.equal(/postgres(?:ql)?:\/\//.test(result.output), false, 'the output holds a connection string');
  assert.match(result.stderr, /db:migrate failed: ECONNREFUSED: /);
});

test('db:migrate with a URL it can\'t use refuses by name, and prints no value', () => {
  const result = runScript(MIGRATE_SCRIPT, { DATABASE_URL: `postgres://ztai_owner:${MARKER}@[bad/z` });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, "db:migrate refused: DATABASE_URL can't be read as a URL.\n");
});
