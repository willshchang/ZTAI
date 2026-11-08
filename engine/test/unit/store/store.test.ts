// The store with no database: what pg is handed, what it refuses at start, how
// a failure is classed, and a database that can't be reached or never
// answers. Scenario: "The database is down during a write"
// (intent/m1-database.md). Threat model rows B16 and E15.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import net from 'node:net';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

import pg from 'pg';

import { createOutageWatch } from '../../../src/outage/outage.ts';
import type { LogLine, OutageAlert } from '../../../src/outage/outage.ts';
import { pgVariables, pgVariablesReason } from '../../../src/store/environment.ts';
import { StoreConfigError, StoreUnavailable, classify, createStore, integrityEvent } from '../../../src/store/store.ts';
import type { ConnectionParts } from '../../../src/store/store.ts';

const MARKER = 'MARKERpw12345';
const PARTS: ConnectionParts = Object.freeze({ host: '127.0.0.1', port: 5432, user: 'ztai_app', password: MARKER, database: 'ztai' });
const NO_ENV = Object.freeze({});

function recorded() {
  const lines: LogLine[] = [];
  const alerts: OutageAlert[] = [];
  const log = (line: LogLine) => lines.push(line);
  return { lines, alerts, log, outage: createOutageWatch((alert) => alerts.push(alert), log) };
}

function refusal(make: () => unknown): string {
  try {
    make();
  } catch (error) {
    assert.ok(error instanceof StoreConfigError, 'a refusal should be a StoreConfigError');
    assert.equal(error.message.includes(MARKER), false, 'a reason must not hold the password');
    return error.message;
  }
  return assert.fail('the store should have refused');
}

// What the classes mean: https://www.postgresql.org/docs/current/errcodes-appendix.html
function answered(code: string): pg.DatabaseError {
  const error = new pg.DatabaseError('answered', 0, 'error');
  error.code = code;
  return error;
}

test('a code from Postgres of class 08, 53, 57P, 58 or XX is an outage; any other is a refusal', () => {
  for (const code of ['08000', '08006', '53300', '57P01', '57P02', '57P03', '58030', 'XX000']) {
    assert.deepEqual(classify(answered(code)), { kind: 'outage', code }, code);
  }
  for (const code of ['23505', '23514', '23503', '42501', '22012', '57014', 'P0001', '40001', 'ZT009']) {
    assert.deepEqual(classify(answered(code)), { kind: 'refused', code }, code);
  }
});

// The record's two codes (ADR 0011) and the lifecycle's six (ADR 0013), each
// by name, and no other code of the ZT class.
test('ZT001 to ZT008, and only those, are integrity refusals', () => {
  for (const code of ['ZT001', 'ZT002', 'ZT003', 'ZT004', 'ZT005', 'ZT006', 'ZT007', 'ZT008']) {
    assert.deepEqual(classify(answered(code)), { kind: 'integrity', code }, code);
  }
  for (const code of ['ZT000', 'ZT009', 'ZT010', 'ZT00A']) assert.equal(classify(answered(code)).kind, 'refused', code);
});

// Review C-10 of #29: each integrity code has its event, and a code without
// one throws instead of being logged as "undefined".
test('each integrity code has its log event, and a code with none throws', () => {
  for (const code of ['ZT001', 'ZT002']) assert.equal(integrityEvent(code), 'record.integrity', code);
  for (const code of ['ZT003', 'ZT004', 'ZT005', 'ZT006', 'ZT007', 'ZT008']) assert.equal(integrityEvent(code), 'lifecycle.integrity', code);
  for (const code of ['ZT009', '23503', 'toString', '__proto__']) {
    assert.throws(() => integrityEvent(code), /no log event for the integrity code/, code);
  }
});

test('a failure Postgres did not answer is an outage, with the Node code when there is one', () => {
  assert.deepEqual(classify(Object.assign(new Error('connect'), { code: 'ECONNREFUSED' })), { kind: 'outage', code: 'ECONNREFUSED' });
  // Five capital letters, like a SQLSTATE, but not an answer from Postgres.
  assert.deepEqual(classify(Object.assign(new Error('pipe'), { code: 'EPIPE' })), { kind: 'outage', code: 'EPIPE' });
  assert.deepEqual(classify(new Error('Connection terminated unexpectedly')), { kind: 'outage', code: 'none' });
  assert.deepEqual(classify(Object.assign(new Error('x'), { code: 'not a code!' })), { kind: 'outage', code: 'none' });
  assert.deepEqual(classify(answered('bad')), { kind: 'outage', code: 'none' });
  assert.deepEqual(classify(undefined), { kind: 'outage', code: 'none' });
});

test('a failure that throws when read is an outage', () => {
  const throwing = new Error('x');
  Object.defineProperty(throwing, 'code', {
    get() {
      throw new Error('no');
    },
  });
  assert.deepEqual(classify(throwing), { kind: 'outage', code: 'unreadable' });
});

test('the PG rule: any name starting with PG, in any case, set to anything', () => {
  assert.deepEqual(pgVariables({ PGOPTIONS: '-c x=1', pgsslmode: 'no-verify', PG: '', NOT_PG: 'x', npm_config_pg: 'x', PATH: 'x' }), ['PG', 'PGOPTIONS', 'pgsslmode']);
  assert.deepEqual(pgVariables({}), []);
  assert.equal(
    pgVariablesReason(['PGSSLMODE']),
    'Environment variables starting with PG are set (PGSSLMODE). pg reads them for any setting the config leaves out, so none may be set.',
  );
  assert.match(pgVariablesReason([`PG${String.fromCharCode(10)}X`]), /\(one with a name outside letters, digits and _\)/);
});

test('the store refuses to start when a PG variable is set, by name, never the value', () => {
  const { log, outage } = recorded();
  const reason = refusal(() => createStore(PARTS, { log, outage, env: { PGSSLMODE: 'no-verify', PGOPTIONS: '-c search_path=evil' } }));
  assert.equal(reason, pgVariablesReason(['PGOPTIONS', 'PGSSLMODE']));
  assert.equal(reason.includes('no-verify') || reason.includes('evil'), false, 'the reason holds a value');
  assert.match(refusal(() => createStore(PARTS, { log, outage, env: { pgappname: 'x' } })), /\(pgappname\)/);
});

test('the store reads the process environment when none is given', () => {
  const { log, outage } = recorded();
  const before = process.env['PGAPPNAME'];
  process.env['PGAPPNAME'] = 'from_the_process';
  try {
    assert.match(refusal(() => createStore(PARTS, { log, outage })), /\(PGAPPNAME\)/);
  } finally {
    if (before === undefined) delete process.env['PGAPPNAME'];
    else process.env['PGAPPNAME'] = before;
  }
});

test('the store refuses parts it can\'t use, by name', () => {
  const { log, outage } = recorded();
  const make = (parts: unknown) => () => createStore(parts as ConnectionParts, { log, outage, env: NO_ENV });
  assert.equal(refusal(make(null)), 'The connection parts must be an object.');
  for (const name of ['host', 'user', 'password', 'database'] as const) {
    assert.equal(refusal(make({ ...PARTS, [name]: '' })), `The connection's ${name} must be a text that isn't empty.`, name);
    const without: Record<string, unknown> = { ...PARTS };
    delete without[name];
    assert.equal(refusal(make(without)), `The connection's ${name} is missing.`, name);
  }
  for (const port of [0, 65536, 1.5, '5432']) {
    assert.equal(refusal(make({ ...PARTS, port })), "The connection's port must be a whole number from 1 to 65535.", String(port));
  }
  const getter = { ...PARTS };
  Object.defineProperty(getter, 'password', { get: () => MARKER, enumerable: true });
  assert.equal(refusal(make(getter)), "The connection's password is missing.");
});

test('the store needs a log, an outage watch and a sane timeout', () => {
  const { log, outage } = recorded();
  assert.equal(refusal(() => createStore(PARTS, { log: undefined as unknown as typeof log, outage, env: NO_ENV })), 'The store needs a log.');
  assert.equal(refusal(() => createStore(PARTS, { log, outage: undefined as unknown as typeof outage, env: NO_ENV })), 'The store needs an outage watch.');
  for (const timeout of [0, -1, 1.5, 60_001]) {
    assert.equal(
      refusal(() => createStore(PARTS, { log, outage, env: NO_ENV, connectionTimeoutMillis: timeout })),
      'connectionTimeoutMillis must be a whole number from 1 to 60000.',
      String(timeout),
    );
  }
  for (const timeout of [0, -1, 1.5, 600_001]) {
    assert.equal(
      refusal(() => createStore(PARTS, { log, outage, env: NO_ENV, queryTimeoutMillis: timeout })),
      'queryTimeoutMillis must be a whole number from 1 to 600000.',
      String(timeout),
    );
  }
});

// Review R1-5 of #28: a log that throws changes nothing for the caller.
test('a log that throws still gives StoreUnavailable and one alert', async () => {
  const alerts: OutageAlert[] = [];
  const throwing = () => {
    throw new Error('log down');
  };
  const outage = createOutageWatch((alert) => alerts.push(alert), () => {});
  const store = createStore({ ...PARTS, port: 1 }, { log: throwing, outage, env: NO_ENV });
  try {
    const error = await store.withTransaction(async () => {}).catch((caught: unknown) => caught);
    assert.ok(error instanceof StoreUnavailable, 'should be StoreUnavailable');
    assert.equal(alerts.length, 1);
  } finally {
    await store.end();
  }
});

// What pg is handed (registry #26 R2-1, threat model row B16): pg.Pool is
// replaced by one that records its config and never connects.
test('pg gets the five parts, the timeout and the pool size, and nothing else', async () => {
  const handed: unknown[] = [];
  class Recording {
    constructor(config: unknown) {
      handed.push(config);
    }
    on(): this {
      return this;
    }
    end(): Promise<void> {
      return Promise.resolve();
    }
  }
  const real = pg.Pool;
  assert.equal(Reflect.set(pg, 'Pool', Recording), true, 'pg.Pool could not be replaced');
  try {
    const { log, outage } = recorded();
    const parts = { ...PARTS, variable: 'APP_DATABASE_URL', connectionString: `postgres://elsewhere.example.test/x`, ssl: false, options: '-c x=1' };
    await createStore(parts, { log, outage, env: NO_ENV, connectionTimeoutMillis: 1234, queryTimeoutMillis: 5678 }).end();
    await createStore(PARTS, { log, outage, env: NO_ENV }).end();
  } finally {
    Reflect.set(pg, 'Pool', real);
  }
  assert.deepEqual(handed, [
    { host: '127.0.0.1', port: 5432, user: 'ztai_app', password: MARKER, database: 'ztai', connectionTimeoutMillis: 1234, query_timeout: 5678, max: 10 },
    // The defaults: 5 s to connect, 10 s for a statement.
    { host: '127.0.0.1', port: 5432, user: 'ztai_app', password: MARKER, database: 'ztai', connectionTimeoutMillis: 5000, query_timeout: 10_000, max: 10 },
  ]);
  assert.equal(Object.isFrozen(handed[0]), true);
});

test('a database that can\'t be reached: unavailable, logged with a reference id, one alert per outage', async () => {
  const { lines, alerts, log, outage } = recorded();
  const store = createStore({ ...PARTS, port: 1 }, { log, outage, env: NO_ENV });
  let ran = false;
  try {
    const first = await store.withTransaction(async () => {
      ran = true;
    }).then(() => assert.fail('should have failed'), (error: unknown) => error);
    assert.ok(first instanceof StoreUnavailable, 'the first failure should be StoreUnavailable');
    assert.match(first.ref, /^[0-9a-f]{16}$/);
    assert.equal(first.message, `The database is unavailable. Reference ${first.ref}.`);
    const second = await store.withTransaction(async () => {}).catch((error: unknown) => error);
    assert.ok(second instanceof StoreUnavailable);
    assert.notEqual(second.ref, first.ref, 'each failure gets its own reference id');
    assert.equal(ran, false, 'the work should not run');
    assert.deepEqual(lines, [
      { event: 'store.unavailable', ref: first.ref, code: 'ECONNREFUSED' },
      { event: 'store.unavailable', ref: second.ref, code: 'ECONNREFUSED' },
    ]);
    assert.deepEqual(alerts, [{ alert: 'outage', component: 'database', ref: first.ref }]);
    assert.equal(JSON.stringify(lines).includes(MARKER), false, 'a log line holds the password');
  } finally {
    await store.end();
  }
});

test('a database that never answers fails at the connect timeout, as an outage', async () => {
  const sockets: net.Socket[] = [];
  const server = net.createServer((socket) => sockets.push(socket));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(typeof address === 'object' && address !== null);
  const { lines, alerts, log, outage } = recorded();
  const store = createStore({ ...PARTS, port: address.port }, { log, outage, env: NO_ENV, connectionTimeoutMillis: 200 });
  let limit: NodeJS.Timeout | undefined;
  try {
    // The test's own limit, so a store with no timeout fails here by name.
    const hung = new Promise<'hung'>((resolve) => {
      limit = setTimeout(() => resolve('hung'), 5000);
    });
    const error = await Promise.race([store.withTransaction(async () => {}).catch((caught: unknown) => caught), hung]);
    assert.notEqual(error, 'hung', 'should fail at the timeout, not hang');
    assert.ok(error instanceof StoreUnavailable, 'should be StoreUnavailable');
    assert.deepEqual(lines, [{ event: 'store.unavailable', ref: error.ref, code: 'none' }]);
    assert.equal(alerts.length, 1);
  } finally {
    clearTimeout(limit);
    // The sockets first: a connect still waiting ends when its socket does.
    for (const socket of sockets) socket.destroy();
    server.close();
    await store.end();
  }
});

test('with the stderr writers, a failure is two JSON lines with one reference id and no secret', () => {
  const src = join(import.meta.dirname, '..', '..', '..', 'src');
  const url = (file: string) => JSON.stringify(pathToFileURL(join(src, file)).href);
  const script = [
    `const { createOutageWatch, stderrLine } = await import(${url('outage/outage.ts')});`,
    `const { createStore } = await import(${url('store/store.ts')});`,
    `const store = createStore({ host: '127.0.0.1', port: 1, user: 'ztai_app', password: '${MARKER}', database: 'ztai' }, { log: stderrLine, outage: createOutageWatch(stderrLine, stderrLine), env: {} });`,
    'await store.withTransaction(async () => {}).catch(() => {});',
    'await store.end();',
  ].join('\n');
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 30_000 });
  assert.equal(result.status, 0, 'the child should exit 0');
  assert.equal(result.stderr.includes(MARKER), false, 'stderr holds the password');
  const lines = result.stderr.trim().split('\n').map((line) => JSON.parse(line) as Record<string, string>);
  assert.equal(lines.length, 2);
  const [logged, alert] = lines;
  assert.equal(logged?.['event'], 'store.unavailable');
  assert.equal(logged?.['code'], 'ECONNREFUSED');
  assert.deepEqual(alert, { alert: 'outage', component: 'database', ref: logged?.['ref'] });
});
