// What the database tests share. Each test file gets its own new database and
// its own two random roles, made by the real db:roles script, and drops them
// after. So the tests never touch ztai_owner, ztai_app or the database ztai,
// and a mutated script run by the sweep can't leave a real role changed.
//
// The URL is read when this file loads. With no URL every test file fails, so
// npm run test:db fails and says why. It never skips (threat model row B13).

import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

import pg from 'pg';

import { ADMIN_USER, clientConfig, readDbUrl } from '../../db/env.ts';

const ADMIN = readDbUrl(process.env, 'ADMIN_DATABASE_URL', ADMIN_USER);
// Every user a test connects as: the superuser, or a role of the tests' own.
const TEST_USER = /^(?:postgres|ztai_[a-z0-9_]+)$/;

const ROLES_SCRIPT = join(import.meta.dirname, '..', '..', 'db', 'roles.ts');
export const MIGRATE_SCRIPT = join(import.meta.dirname, '..', '..', 'db', 'migrate.ts');

function suffix(): string {
  return randomBytes(6).toString('hex');
}

// For a test that checks a script's output doesn't hold it. Never printed.
export const ADMIN_PASSWORD = ADMIN.password;

// A URL on the superuser's host and port, built from the checked parts.
function urlOf(user: string, password: string, database: string): string {
  return `postgres://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${ADMIN.host}:${ADMIN.port}/${database}`;
}

// The admin URL, pointed at another database.
export function adminUrl(database: string): string {
  return urlOf(ADMIN.user, ADMIN.password, database);
}

// The URL goes through the same reader and the same client config as the
// scripts, so pg never gets the text.
export async function withClient<T>(url: string, use: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client(clientConfig(readDbUrl({ TEST_URL: url }, 'TEST_URL', TEST_USER)));
  await client.connect();
  try {
    return await use(client);
  } finally {
    await client.end();
  }
}

// Runs a script as a child process, with exactly these database settings. A
// test's own limit: a child that hangs fails here, by name.
export function runScript(script: string, env: Readonly<Record<string, string>>): SpawnSyncReturns<string> {
  const clean: Record<string, string | undefined> = { ...process.env };
  for (const name of ['ADMIN_DATABASE_URL', 'DATABASE_URL', 'APP_DATABASE_URL', 'NODE_TEST_CONTEXT']) delete clean[name];
  return spawnSync(process.execPath, [script], { encoding: 'utf8', env: { ...clean, ...env }, timeout: 30_000 });
}

export interface TestDatabase {
  readonly name: string;
  readonly owner: string;
  readonly app: string;
  readonly ownerPassword: string;
  readonly appPassword: string;
  readonly adminUrl: string;
  readonly ownerUrl: string;
  readonly appUrl: string;
  // The three settings db:roles takes.
  readonly env: Readonly<Record<string, string>>;
  drop(): Promise<void>;
}

export function runRoles(database: Pick<TestDatabase, 'env'>): SpawnSyncReturns<string> {
  return runScript(ROLES_SCRIPT, database.env);
}

// A new empty database, and the settings for its two roles. The roles exist
// only once runRoles has run.
export async function newDatabase(appPassword = suffix()): Promise<TestDatabase> {
  const tag = suffix();
  const name = `ztai_test_${tag}`;
  const owner = `ztai_test_owner_${tag}`;
  const app = `ztai_test_app_${tag}`;
  const ownerPassword = suffix();
  await withClient(adminUrl(ADMIN.database), (client) => client.query(`CREATE DATABASE ${name}`));
  const urls = {
    adminUrl: adminUrl(name),
    ownerUrl: urlOf(owner, ownerPassword, name),
    appUrl: urlOf(app, appPassword, name),
  };
  return Object.freeze({
    name,
    owner,
    app,
    ownerPassword,
    appPassword,
    ...urls,
    env: Object.freeze({ ADMIN_DATABASE_URL: urls.adminUrl, DATABASE_URL: urls.ownerUrl, APP_DATABASE_URL: urls.appUrl }),
    async drop() {
      await withClient(adminUrl(ADMIN.database), async (client) => {
        await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
        await client.query(`DROP ROLE IF EXISTS ${owner}`);
        await client.query(`DROP ROLE IF EXISTS ${app}`);
      });
    },
  });
}
