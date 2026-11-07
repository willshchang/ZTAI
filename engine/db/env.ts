// Reads one database URL from the environment and checks it, for the database
// scripts (threat model row B16). The caller names the one variable it needs,
// so this file names none, and a script can't read a variable by accident.
//
// Default deny: a variable that is missing, empty or can't be read as a URL, a
// host that is not this machine, or a name outside the rules is refused with a
// reason that names the variable and the rule. A reason never holds the value:
// the URL holds a password.
//
// The host rule is here because the test harness creates and drops databases.
//
// One reader: the text is read here, once, and the driver gets the checked
// parts (clientConfig), never the text. The driver's own reader
// (pg-connection-string) and URL don't always agree: with a leading space URL
// reads 127.0.0.1 and the driver a host named "base" (review R1-1 of #26).
//
// And no PG variable: pg fills every setting the config leaves out from one
// (PGSSLMODE, PGOPTIONS and others), so an environment holding any is refused
// (registry #26 P-47). The rule is the engine store's, so both keep one copy.

import type { ClientConfig } from 'pg';

import { pgVariables, pgVariablesReason } from '../src/store/environment.ts';

export class DbEnvError extends Error {
  override readonly name = 'DbEnvError';
}

// The checked parts of one URL. The text itself is not kept.
export interface DbUrl {
  readonly variable: string;
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly password: string;
  readonly database: string;
}

export const ADMIN_USER = /^postgres$/;
export const ROLE_NAME = /^ztai_[a-z0-9_]+$/;
// Printable ASCII with no space: no tab, line break or control character
// either. URL drops some of those and the driver doesn't.
const PRINTABLE = /^[\x21-\x7E]+$/;
const DATABASE_NAME = /^[a-z][a-z0-9_]*$/;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost'];
const DEFAULT_PORT = 5432;

function parse(variable: string, text: string): URL {
  try {
    return new URL(text);
  } catch {
    // The error from URL carries the input on it, so it stays here.
    throw new DbEnvError(`${variable} can't be read as a URL.`);
  }
}

function decode(variable: string, part: string, text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    throw new DbEnvError(`${variable} has a ${part} that can't be decoded.`);
  }
}

export function readDbUrl(env: Readonly<Record<string, string | undefined>>, variable: string, userRule: RegExp): DbUrl {
  const pgNames = pgVariables(env);
  if (pgNames.length > 0) throw new DbEnvError(pgVariablesReason(pgNames));
  const text = env[variable];
  if (typeof text !== 'string' || text === '') throw new DbEnvError(`${variable} is missing.`);
  if (!PRINTABLE.test(text)) {
    throw new DbEnvError(`${variable} has a character outside the rule ${String(PRINTABLE)}: printable ASCII, no space.`);
  }

  const url = parse(variable, text);
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new DbEnvError(`${variable} must start with postgres://.`);
  }
  if (!LOCAL_HOSTS.includes(url.hostname)) {
    throw new DbEnvError(`${variable} must point at this machine (127.0.0.1 or localhost).`);
  }
  // The driver reads settings from the query too, and ?host= would replace the
  // host checked above. Nothing here needs one.
  if (url.search !== '' || url.hash !== '') {
    throw new DbEnvError(`${variable} must have no query or fragment after the database name.`);
  }
  // URL has already refused a port that isn't digits or is above 65535, and
  // gives '' when there is none.
  const port = url.port === '' ? DEFAULT_PORT : Number(url.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new DbEnvError(`${variable} has a port outside 1 to 65535.`);
  const user = decode(variable, 'user', url.username);
  if (!userRule.test(user)) throw new DbEnvError(`${variable} has a user name outside the rule ${String(userRule)}.`);
  const password = decode(variable, 'password', url.password);
  if (password === '') throw new DbEnvError(`${variable} has no password.`);
  const database = url.pathname.slice(1);
  if (!DATABASE_NAME.test(database)) throw new DbEnvError(`${variable} has a database name outside the rule ${String(DATABASE_NAME)}.`);

  return Object.freeze({ variable, host: url.hostname, port, user, password, database });
}

// What pg gets, for every connection the scripts and the test harness make:
// the checked parts and nothing else, so pg has no text to read its own way.
export function clientConfig(db: DbUrl): ClientConfig {
  return Object.freeze({ host: db.host, port: db.port, user: db.user, password: db.password, database: db.database });
}

// Text about a failure, safe to print: each password is taken out, as written
// and as it looks in a URL, and so is anything that looks like a database URL.
export function hideSecrets(text: string, secrets: readonly string[]): string {
  let safe = text.replace(/postgres(?:ql)?:\/\/\S*/g, '[database URL]');
  for (const secret of secrets) {
    safe = safe.replaceAll(secret, '[hidden]').replaceAll(encodeURIComponent(secret), '[hidden]');
  }
  return safe;
}

// One line about an error that came from outside: Postgres's code if it gave
// one, and the message with the secrets taken out. Reading an unknown error can
// throw, and that is refused like the rest.
export function describeError(error: unknown, secrets: readonly string[]): string {
  try {
    if (!(error instanceof Error)) return 'an error that can\'t be read';
    const code = (error as { code?: unknown }).code;
    const message = hideSecrets(error.message, secrets);
    return typeof code === 'string' ? `${code}: ${message}` : message;
  } catch {
    return 'an error that can\'t be read';
  }
}
