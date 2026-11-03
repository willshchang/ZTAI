// Creates the two database roles. `npm run db:roles` from the repo root.
//
// ztai_owner runs migrations and owns the database. ztai_app is what the engine
// connects as. It starts with the right to connect and what every role holds by
// default on the public schema (USAGE), and it can't create a table: each
// migration grants what the app needs (ADR 0005). Neither is a superuser. The
// image's own superuser connects here to set them up, and the engine never uses
// it.
//
// Both role names and both passwords come from the two URLs, so each password
// is written once. Safe to run again: it sets the same attributes and passwords.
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
  if (admin.database !== owner.database || admin.database !== app.database) {
    throw new DbEnvError('ADMIN_DATABASE_URL, DATABASE_URL and APP_DATABASE_URL must name the same database.');
  }
  return Object.freeze({ admin, owner, app });
}

const ATTRIBUTES = 'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION';

async function setRole(client: pg.Client, role: DbUrl): Promise<void> {
  const name = client.escapeIdentifier(role.user);
  const found = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role.user]);
  if (found.rowCount === 0) await client.query(`CREATE ROLE ${name}`);
  // A password can't be a query parameter here: this kind of statement takes
  // none, so it goes in as an escaped literal.
  await client.query(`ALTER ROLE ${name} ${ATTRIBUTES} PASSWORD ${client.escapeLiteral(role.password)}`);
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
    const database = client.escapeIdentifier(config.admin.database);
    const owner = client.escapeIdentifier(config.owner.user);
    const app = client.escapeIdentifier(config.app.user);
    await client.query(`ALTER DATABASE ${database} OWNER TO ${owner}`);
    await client.query(`REVOKE ALL ON DATABASE ${database} FROM PUBLIC`);
    await client.query(`GRANT CONNECT ON DATABASE ${database} TO ${owner}, ${app}`);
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
    console.log(`Roles ready: ${config.owner.user}, ${config.app.user}.`);
  } catch (error) {
    console.error(`db:roles failed: ${describeError(error, rolesSecrets(config))}`);
    process.exitCode = 1;
  }
}

if (import.meta.main) await main();
