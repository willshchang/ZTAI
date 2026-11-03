// Runs the migrations. `npm run db:migrate` from the repo root.
//
// Called through runner(), never through the tool's own command line: there
// single-transaction defaults to on, which would undo every migration when one
// fails. ADR 0004 and ADR 0009: one transaction each, in order, forward only.
//
// Runs as the owner role, from DATABASE_URL. That is the only variable this
// file reads: only db:roles and the test harness need the superuser's URL
// (threat model row B16).
//
// https://salsita.github.io/node-pg-migrate/api

import { join } from 'node:path';

import { runner } from 'node-pg-migrate';

import { DbEnvError, ROLE_NAME, clientConfig, describeError, hideSecrets, readDbUrl } from './env.ts';
import type { DbUrl } from './env.ts';

const MIGRATIONS = join(import.meta.dirname, '..', 'migrations');

export function migrateConfig(env: Readonly<Record<string, string | undefined>>): DbUrl {
  return readDbUrl(env, 'DATABASE_URL', ROLE_NAME);
}

export async function runMigrations(
  owner: DbUrl,
  print: (line: string) => void,
  dir: string = MIGRATIONS,
): Promise<readonly string[]> {
  const say = (line: string) => print(hideSecrets(line, [owner.password]));
  const ran = await runner({
    // A client config, not a URL: runner() takes either (9.0.0,
    // dist/bundle/index.d.ts), and a URL would be read again by the driver.
    databaseUrl: clientConfig(owner),
    dir,
    direction: 'up',
    count: Number.POSITIVE_INFINITY,
    migrationsTable: 'pgmigrations',
    checkOrder: true,
    singleTransaction: false,
    logger: { debug: say, info: say, warn: say, error: say },
  });
  return ran.map((migration) => migration.name);
}

async function main(): Promise<void> {
  let owner: DbUrl;
  try {
    owner = migrateConfig(process.env);
  } catch (error) {
    console.error(`db:migrate refused: ${error instanceof DbEnvError ? error.message : 'the settings could not be read.'}`);
    process.exitCode = 1;
    return;
  }
  try {
    await runMigrations(owner, (line) => console.log(line));
  } catch (error) {
    console.error(`db:migrate failed: ${describeError(error, [owner.password])}`);
    process.exitCode = 1;
  }
}

if (import.meta.main) await main();
