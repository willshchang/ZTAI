// The engine's database access (ADR 0005): one pg pool, and withTransaction,
// so that a state change, its decision row and its record entry commit
// together or not at all. Threat model rows B16 and E15.
//
// The caller hands over the five checked parts of a connection (engine/db's
// readDbUrl and clientConfig make them from a URL); reading a URL at run time
// belongs to whatever starts the engine (M1b). pg gets those five parts,
// copied one by one, and nothing else, so it has no text to read its own way.
//
// When a write fails, the store decides whether the database is down:
// - An outage: the store couldn't connect, whatever the code (a wrong
//   password and a missing database included), or the database didn't
//   answer a statement, or answered with a code of class 08 (connection), 53
//   (resources), 57P (shutdown), 58 (system) or XX (internal):
//   https://www.postgresql.org/docs/current/errcodes-appendix.html
//   It throws StoreUnavailable, logs store.unavailable and tells the outage
//   watch, which raises one alert per outage (ADR 0012).
// - A refusal: the database answered with any other code. It throws
//   StoreRefused and logs store.refused. ZTAI's own codes are logged by what
//   refused: ZT001 and ZT002, from the record's triggers, as record.integrity
//   (ADR 0011); ZT003 to ZT008, from the lifecycle's, as lifecycle.integrity
//   (ADR 0013). No alert for any of them.
// - An error from the caller's own code, not from a statement, goes back as it
//   was, after the rollback, unless a statement had failed first: then the
//   database's failure wins.
// - A statement that failed fails the transaction, even when the caller's
//   code caught it and went on, or didn't wait for it. A COMMIT the database
//   answers with anything but COMMIT fails it too.
// - Each transaction runs at Read Committed, whatever the role's default.
// - A statement that takes longer than the query timeout is an outage.
// Every failure gets a reference id. A log line holds the reference id and
// the code, never the error's message (a Postgres message can quote row
// values) and never a setting.
//
// https://node-postgres.com/apis/pool
// https://node-postgres.com/features/transactions

import { randomBytes } from 'node:crypto';

import pg from 'pg';

import type { LogLine, OutageWatch } from '../outage/outage.ts';
import { pgVariables, pgVariablesReason } from './environment.ts';

// The five checked parts of one connection. A caller may hand an object with
// more on it; only these are read.
export interface ConnectionParts {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly password: string;
  readonly database: string;
}

export interface QueryResult {
  readonly rows: readonly unknown[];
  readonly rowCount: number | null;
}

// A transaction's one way to the database. Values travel apart from the SQL
// text, as parameters.
export interface Tx {
  query(text: string, values?: readonly unknown[]): Promise<QueryResult>;
}

export interface Store {
  withTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  end(): Promise<void>;
}

export interface StoreOptions {
  readonly log: (line: LogLine) => void;
  readonly outage: OutageWatch;
  // How long to wait for a connection. pg's default is 0, which means no
  // timeout, so a database that drops packets would hang a write.
  readonly connectionTimeoutMillis?: number;
  // How long one statement may take before the store gives up on it (pg's
  // query_timeout, which has no default). A backend that stops answering
  // after connect would otherwise hold a write with no log and no alert
  // (review R1-2 of #28). It counts as an outage.
  readonly queryTimeoutMillis?: number;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

export class StoreConfigError extends Error {
  override readonly name = 'StoreConfigError';
}

export class StoreUnavailable extends Error {
  override readonly name = 'StoreUnavailable';
  readonly ref: string;
  constructor(ref: string) {
    super(`The database is unavailable. Reference ${ref}.`);
    this.ref = ref;
  }
}

export class StoreRefused extends Error {
  override readonly name = 'StoreRefused';
  readonly ref: string;
  readonly code: string;
  // True for ZTAI's own codes, ZT001 to ZT008: a record row or a request
  // refused by the database itself.
  readonly integrity: boolean;
  constructor(ref: string, code: string, integrity: boolean) {
    super(`The database refused the change. Reference ${ref}.`);
    this.ref = ref;
    this.code = code;
    this.integrity = integrity;
  }
}

// A tx used after its transaction ended: a bug in the caller.
export class TransactionEnded extends Error {
  override readonly name = 'TransactionEnded';
  constructor() {
    super('This transaction has ended; its tx can no longer be used.');
  }
}

const DEFAULT_CONNECTION_TIMEOUT_MS = 5000;
const DEFAULT_QUERY_TIMEOUT_MS = 10_000;
const MAX_CLIENTS = 10;

const SQLSTATE = /^[0-9A-Z]{5}$/;
// A code a Node error carries, such as ECONNREFUSED.
const NODE_CODE = /^[A-Z][A-Z0-9_]{1,31}$/;
const OUTAGE_CLASSES = ['08', '53', '57P', '58', 'XX'];
// ZTAI's own codes, each with the event it is logged as: the record's
// triggers (ADR 0011) and the lifecycle's, one per rule (ADR 0013). Exactly
// these count; any other refusal is store.refused.
const INTEGRITY_EVENTS: Readonly<Record<string, string>> = Object.freeze({
  ZT001: 'record.integrity',
  ZT002: 'record.integrity',
  ZT003: 'lifecycle.integrity',
  ZT004: 'lifecycle.integrity',
  ZT005: 'lifecycle.integrity',
  ZT006: 'lifecycle.integrity',
  ZT007: 'lifecycle.integrity',
  ZT008: 'lifecycle.integrity',
});
const INTEGRITY_CODES: readonly string[] = Object.freeze(Object.keys(INTEGRITY_EVENTS));

// The event an integrity code is logged as. A code with no event is a bug in
// this file, so it throws rather than log "undefined" (review C-10 of #29).
export function integrityEvent(code: string): string {
  const event = Object.hasOwn(INTEGRITY_EVENTS, code) ? INTEGRITY_EVENTS[code] : undefined;
  if (typeof event !== 'string') throw new Error(`The store has no log event for the integrity code ${code}.`);
  return event;
}

// A statement's failure, marked as the database's, so withTransaction can tell
// it from an error the caller's own code threw.
class DatabaseFailure extends Error {
  readonly failure: unknown;
  constructor(failure: unknown) {
    super('a statement failed');
    this.failure = failure;
  }
}

// A COMMIT the database answered with anything but COMMIT, with no failed
// statement to say why. Nothing shows what happened to the work, so it is
// read as an outage, as an error that can't be read is (review C-1 of #28).
const NOT_COMMITTED = Object.freeze({ code: 'NOT_COMMITTED' });

type Kind = 'outage' | 'refused' | 'integrity';

interface Classified {
  readonly kind: Kind;
  readonly code: string;
}

// The code a failure carries, read once. A failure that can't be read is an
// outage: nothing shows the database answered.
export function classify(failure: unknown): Classified {
  try {
    if (failure instanceof pg.DatabaseError) {
      const code: unknown = failure.code;
      if (typeof code === 'string' && SQLSTATE.test(code)) {
        if (OUTAGE_CLASSES.some((prefix) => code.startsWith(prefix))) return { kind: 'outage', code };
        if (INTEGRITY_CODES.includes(code)) return { kind: 'integrity', code };
        return { kind: 'refused', code };
      }
      return { kind: 'outage', code: 'none' };
    }
    const code: unknown = (failure as { code?: unknown } | null)?.code;
    return { kind: 'outage', code: typeof code === 'string' && NODE_CODE.test(code) ? code : 'none' };
  } catch {
    return { kind: 'outage', code: 'unreadable' };
  }
}

function newRef(): string {
  return randomBytes(8).toString('hex');
}

// The five parts, each read once and checked. A refusal names the part,
// never its value.
function readParts(parts: unknown): ConnectionParts {
  if (typeof parts !== 'object' || parts === null) throw new StoreConfigError('The connection parts must be an object.');
  const read = (name: keyof ConnectionParts): unknown => {
    const property = Object.getOwnPropertyDescriptor(parts, name);
    if (property === undefined || !('value' in property)) throw new StoreConfigError(`The connection's ${name} is missing.`);
    return property.value;
  };
  const text = (name: 'host' | 'user' | 'password' | 'database'): string => {
    const value = read(name);
    if (typeof value !== 'string' || value === '') throw new StoreConfigError(`The connection's ${name} must be a text that isn't empty.`);
    return value;
  };
  const host = text('host');
  const port = read('port');
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new StoreConfigError("The connection's port must be a whole number from 1 to 65535.");
  }
  return Object.freeze({ host, port, user: text('user'), password: text('password'), database: text('database') });
}

export function createStore(parts: ConnectionParts, options: StoreOptions): Store {
  const { log, outage } = options;
  if (typeof log !== 'function') throw new StoreConfigError('The store needs a log.');
  if (typeof outage !== 'object' || outage === null) throw new StoreConfigError('The store needs an outage watch.');
  const timeout = options.connectionTimeoutMillis ?? DEFAULT_CONNECTION_TIMEOUT_MS;
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 60_000) {
    throw new StoreConfigError('connectionTimeoutMillis must be a whole number from 1 to 60000.');
  }
  const queryTimeout = options.queryTimeoutMillis ?? DEFAULT_QUERY_TIMEOUT_MS;
  if (!Number.isInteger(queryTimeout) || queryTimeout < 1 || queryTimeout > 600_000) {
    throw new StoreConfigError('queryTimeoutMillis must be a whole number from 1 to 600000.');
  }
  const names = pgVariables(options.env ?? process.env);
  if (names.length > 0) throw new StoreConfigError(pgVariablesReason(names));
  const connection = readParts(parts);

  const say = (line: LogLine): void => {
    try {
      log(line);
    } catch {
      // A log that throws must not change what the caller gets.
    }
  };

  const pool = new pg.Pool(Object.freeze({
    host: connection.host,
    port: connection.port,
    user: connection.user,
    password: connection.password,
    database: connection.database,
    connectionTimeoutMillis: timeout,
    query_timeout: queryTimeout,
    max: MAX_CLIENTS,
  }));
  // An idle client's connection can fail while it waits in the pool. With no
  // listener Node treats that as an uncaught error (pool docs). Logged only:
  // the next write finds out and decides.
  pool.on('error', (error: unknown) => say({ event: 'store.idle_client_error', ref: newRef(), code: classify(error).code }));

  // What a failure from the database turns into. eventCode is a code the
  // client's error event carried, used when the failed statement carried none
  // (the M1-6 spike: a connection ended by the server gave 57P01 there and no
  // code on the statement).
  // A failure to connect is an outage whatever its code: a database the
  // engine can't log in to, or that isn't there (28P01, 28000, 3D000), can't
  // be used at all, as much as one that is down (the verifier's finding on
  // the M1-6 build).
  const failure = (cause: unknown, eventCode: string | undefined, connecting = false): Error => {
    const ref = newRef();
    const classified = classify(cause);
    const kind = connecting ? 'outage' : classified.kind;
    const { code } = classified;
    if (kind === 'outage') {
      say({ event: 'store.unavailable', ref, code: code === 'none' && eventCode !== undefined ? eventCode : code });
      outage.failed('database', ref);
      return new StoreUnavailable(ref);
    }
    say({ event: kind === 'integrity' ? integrityEvent(code) : 'store.refused', ref, code });
    return new StoreRefused(ref, code, kind === 'integrity');
  };

  return Object.freeze({
    async withTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
      let client: pg.PoolClient;
      try {
        client = await pool.connect();
      } catch (error) {
        throw failure(error, undefined, true);
      }
      let eventCode: string | undefined;
      // The first statement that failed, kept even if the work catches it: a
      // transaction with a failed statement is over in Postgres, and COMMIT
      // on it rolls back without an error, so the store fails it instead of
      // reporting success.
      let firstFailure: DatabaseFailure | undefined;
      let open = true;
      // pg-pool takes its own listener off a client while it is checked out
      // (pg-pool 3.14.0, index.js), and with none an error from a dropped
      // connection ends the process (seen in the M1-6 spike). So the store
      // listens while it holds the client.
      const onError = (error: unknown): void => {
        const { code } = classify(error);
        if (code !== 'none' && code !== 'unreadable') eventCode = code;
      };
      client.on('error', onError);
      // Every statement goes through here, so its failure is marked as the
      // database's and kept.
      const run = async (text: string, values: readonly unknown[] = []): Promise<pg.QueryResult> => {
        // A tx kept after its transaction ended would run on a client that
        // is back in the pool, or destroyed.
        if (!open) throw new TransactionEnded();
        try {
          return await client.query(text, [...values]);
        } catch (error) {
          const failed = new DatabaseFailure(error);
          firstFailure ??= failed;
          throw failed;
        }
      };
      const tx: Tx = Object.freeze({
        async query(text: string, values: readonly unknown[] = []): Promise<QueryResult> {
          const result = await run(text, values);
          return { rows: result.rows, rowCount: result.rowCount };
        },
      });
      let broken = false;
      try {
        // Pinned, not taken from the role or the database: the record's
        // per-tenant lock works only if the second writer reads the last row
        // after it gets the lock, which Repeatable Read doesn't do (review C-6
        // of #28). https://www.postgresql.org/docs/current/transaction-iso.html
        await run('BEGIN ISOLATION LEVEL READ COMMITTED');
        const result = await fn(tx);
        const committed = await run('COMMIT');
        // COMMIT on a transaction with a failed statement rolls back with no
        // error and answers ROLLBACK (https://www.postgresql.org/docs/current/sql-commit.html).
        // The store looks for a failed statement after COMMIT, not before, so
        // one the work started and didn't wait for is seen too: pg sends
        // statements in order, so its answer is in by then. And it fails
        // unless the answer is COMMIT (review C-1 of #28).
        if (firstFailure !== undefined) throw firstFailure;
        if (committed.command !== 'COMMIT') throw new DatabaseFailure(NOT_COMMITTED);
        outage.recovered('database');
        return result;
      } catch (error) {
        broken = true;
        try {
          await client.query('ROLLBACK');
        } catch {
          // The connection is gone; the server ends the transaction itself.
        }
        if (error instanceof DatabaseFailure) throw failure(error.failure, eventCode);
        // A statement failed before the caller's code threw its own error:
        // the database's failure wins, so an outage still alerts (review
        // R1-3 of #28).
        if (firstFailure !== undefined) throw failure(firstFailure.failure, eventCode);
        throw error;
      } finally {
        open = false;
        if (broken) {
          // Destroyed, not returned: a client whose transaction failed may
          // have lost its connection. Its listener stays, so an error while
          // it closes can't end the process.
          client.release(true);
        } else {
          client.removeListener('error', onError);
          client.release();
        }
      }
    },
    async end(): Promise<void> {
      await pool.end();
    },
  });
}
