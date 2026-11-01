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

export class DbEnvError extends Error {
  override readonly name = 'DbEnvError';
}

export interface DbUrl {
  readonly variable: string;
  // The URL as written, for connecting. Never printed.
  readonly url: string;
  readonly user: string;
  readonly password: string;
  readonly database: string;
}

export const ADMIN_USER = /^postgres$/;
export const ROLE_NAME = /^ztai_[a-z0-9_]+$/;
const DATABASE_NAME = /^[a-z][a-z0-9_]*$/;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost'];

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
  const text = env[variable];
  if (typeof text !== 'string' || text === '') throw new DbEnvError(`${variable} is missing.`);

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
  const user = decode(variable, 'user', url.username);
  if (!userRule.test(user)) throw new DbEnvError(`${variable} has a user name outside the rule ${String(userRule)}.`);
  const password = decode(variable, 'password', url.password);
  if (password === '') throw new DbEnvError(`${variable} has no password.`);
  const database = url.pathname.slice(1);
  if (!DATABASE_NAME.test(database)) throw new DbEnvError(`${variable} has a database name outside the rule ${String(DATABASE_NAME)}.`);

  return Object.freeze({ variable, url: text, user, password, database });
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
