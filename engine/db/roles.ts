// Creates the database roles. `npm run db:roles` from the repo root.
//
// ztai_owner runs migrations and owns the database. ztai_app is what the engine
// connects as. It starts with the right to connect and what every role holds by
// default on the public schema (USAGE), and it can't create a table. Neither is
// a superuser. The image's own superuser connects here to set them up, and the
// engine never uses it.
//
// The migrations grant what the app needs to one group role, ztai_app_group,
// by that name (ADR 0010): roles belong to the whole server, and the tests make
// their own app login for each database, so a migration can't name the login.
// The group can't log in, holds no attribute and owns nothing. The app login
// is a member that uses the group's grants (INHERIT) and can't switch to it
// (SET FALSE): https://www.postgresql.org/docs/current/sql-grant.html
//
// Both role names and both passwords come from the two URLs, so each password
// is written once. Safe to run again: it sets the same attributes and passwords.
// Run it before db:migrate: a migration that grants to the group fails, in its
// own transaction, if the group isn't there.
//
// This script prints no secret, not a password and not a connection string
// (threat model row B16). It prints the role names, or a refusal.
//
// https://www.postgresql.org/docs/current/sql-createrole.html
// https://www.postgresql.org/docs/current/role-attributes.html
// https://node-postgres.com/apis/utilities

import pg from 'pg';

import { ADMIN_USER, DbEnvError, ROLE_NAME, clientConfig, describeError, readDbUrl } from './env.ts';
import type { DbUrl } from './env.ts';

interface RolesConfig {
  readonly admin: DbUrl;
  readonly owner: DbUrl;
  readonly app: DbUrl;
}

export function rolesConfig(env: Readonly<Record<string, string | undefined>>): RolesConfig {
  const admin = readDbUrl(env, 'ADMIN_DATABASE_URL', ADMIN_USER);
  const owner = readDbUrl(env, 'DATABASE_URL', ROLE_NAME);
  const app = readDbUrl(env, 'APP_DATABASE_URL', ROLE_NAME);
  if (owner.user === app.user) throw new DbEnvError('DATABASE_URL and APP_DATABASE_URL must name two different roles.');
  if (owner.user === APP_GROUP || app.user === APP_GROUP) {
    throw new DbEnvError(`DATABASE_URL and APP_DATABASE_URL must not name ${APP_GROUP}: it is the group the app's grants go to, and it can't log in.`);
  }
  if (admin.database !== owner.database || admin.database !== app.database) {
    throw new DbEnvError('ADMIN_DATABASE_URL, DATABASE_URL and APP_DATABASE_URL must name the same database.');
  }
  return Object.freeze({ admin, owner, app });
}

const ATTRIBUTES = 'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION';

// The group the migrations grant the app's rights to. The same name is in
// every migration that grants to the app; engine/test/db/record-grants.test.ts
// fails if a migration grants to anything else.
export const APP_GROUP = 'ztai_app_group';
const GROUP_ATTRIBUTES = 'NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION';
// "Already there", and nothing else, is accepted when the group is created.
// 42710 when it was there before the statement; 23505 when another run made it
// at the same moment, which the test files do (both seen in the M1-6 spike).
const ALREADY_THERE = ['42710', '23505'];

async function setRole(client: pg.Client, role: DbUrl): Promise<void> {
  const name = client.escapeIdentifier(role.user);
  const found = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role.user]);
  if (found.rowCount === 0) await client.query(`CREATE ROLE ${name}`);
  // A password can't be a query parameter here: this kind of statement takes
  // none, so it goes in as an escaped literal.
  await client.query(`ALTER ROLE ${name} ${ATTRIBUTES} PASSWORD ${client.escapeLiteral(role.password)}`);
}

function codeOf(error: unknown): string | undefined {
  try {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  } catch {
    return undefined;
  }
}

// The group is shared by every database on the server, so it is altered only
// when an attribute is wrong: two runs altering one role at the same moment
// can collide.
async function setGroup(client: pg.Client): Promise<void> {
  const name = client.escapeIdentifier(APP_GROUP);
  try {
    await client.query(`CREATE ROLE ${name} ${GROUP_ATTRIBUTES}`);
  } catch (error) {
    if (!ALREADY_THERE.includes(codeOf(error) ?? '')) throw error;
  }
  const found = await client.query(
    `SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls, rolreplication
     FROM pg_roles WHERE rolname = $1`,
    [APP_GROUP],
  );
  const row: Record<string, unknown> | undefined = found.rows[0];
  if (found.rows.length !== 1 || row === undefined || Object.values(row).some((value) => value !== false)) {
    await client.query(`ALTER ROLE ${name} ${GROUP_ATTRIBUTES}`);
  }
}

export async function applyRoles(config: RolesConfig): Promise<void> {
  const client = new pg.Client(clientConfig(config.admin));
  await client.connect();
  try {
    // The CREATE ROLE docs: a password "might also be logged in ... the server
    // log". These two keep this session's statements out of it, a failed one
    // included (threat model row B16; no test covers them, Item P-41).
    await client.query("SET log_statement = 'none'");
    await client.query("SET log_min_error_statement = 'panic'");
    await setRole(client, config.owner);
    await setRole(client, config.app);
    await setGroup(client);
    const database = client.escapeIdentifier(config.admin.database);
    const owner = client.escapeIdentifier(config.owner.user);
    const app = client.escapeIdentifier(config.app.user);
    const group = client.escapeIdentifier(APP_GROUP);
    await client.query(`ALTER DATABASE ${database} OWNER TO ${owner}`);
    await client.query(`REVOKE ALL ON DATABASE ${database} FROM PUBLIC`);
    await client.query(`GRANT CONNECT ON DATABASE ${database} TO ${owner}, ${app}`);
    await client.query(`GRANT ${group} TO ${app} WITH INHERIT TRUE, SET FALSE`);
  } finally {
    await client.end();
  }
}

// Every value that must not be printed, once the config could be read.
export function rolesSecrets(config: RolesConfig): readonly string[] {
  return [config.admin.password, config.owner.password, config.app.password];
}

async function main(): Promise<void> {
  let config: RolesConfig;
  try {
    config = rolesConfig(process.env);
  } catch (error) {
    console.error(`db:roles refused: ${error instanceof DbEnvError ? error.message : 'the settings could not be read.'}`);
    process.exitCode = 1;
    return;
  }
  try {
    await applyRoles(config);
    console.log(`Roles ready: ${config.owner.user}, ${config.app.user} (member of ${APP_GROUP}).`);
  } catch (error) {
    console.error(`db:roles failed: ${describeError(error, rolesSecrets(config))}`);
    process.exitCode = 1;
  }
}

if (import.meta.main) await main();
