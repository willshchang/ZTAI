// The engine's store against the database. Scenario: "The database is down
// during a write" (intent/m1-database.md), and how a refusal is logged (the
// M1-6 plan, change 1). Threat model rows E15 and E2, ADR 0011, ADR 0012.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import pg from 'pg';

import { RecordInputError, ZERO_HASH, appendEvent, bodyOf, chainHash, readEvent } from '../../src/record/record.ts';
import { StoreRefused, StoreUnavailable, TransactionEnded } from '../../src/store/store.ts';
import { migratedDatabase, testStore, withClient } from './harness.ts';
import type { TestDatabase } from './harness.ts';

const AT = '2026-11-05T12:00:00.000Z';

let database: TestDatabase;
before(async () => {
  database = await migratedDatabase();
});
after(async () => {
  await database.drop();
});

function event(tenantId: string, n: number) {
  return { tenantId, eventType: 'test.recorded', requestId: null, at: AT, payload: { n } };
}

async function count(tenantId: string): Promise<number> {
  return withClient(database.ownerUrl, async (client) =>
    (await client.query('SELECT count(*)::int AS n FROM record_chain WHERE tenant_id = $1', [tenantId])).rows[0].n as number,
  );
}

async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(() => assert.fail('should have failed'), (error: unknown) => error);
}

test('the connection is ended after the row is written and before COMMIT: unavailable, one alert, nothing stored, and the process lives', async () => {
  const { store, lines, alerts } = testStore(database.appUrl);
  try {
    const error = await failureOf(store.withTransaction(async (tx) => {
      await appendEvent(tx, event('tenant-dropped', 1));
      const pid = ((await tx.query('SELECT pg_backend_pid() AS pid')).rows[0] as { pid: number }).pid;
      await withClient(database.adminUrl, (client) => client.query('SELECT pg_terminate_backend($1)', [pid]));
      // Long enough for the server's message to arrive before COMMIT.
      await new Promise((resolve) => setTimeout(resolve, 300));
    }));
    assert.ok(error instanceof StoreUnavailable, 'should be StoreUnavailable');
    // 57P01 came on the client's error event; the failed COMMIT carried no code
    // of its own (the M1-6 spike).
    assert.deepEqual(lines, [{ event: 'store.unavailable', ref: error.ref, code: '57P01' }]);
    assert.deepEqual(alerts, [{ alert: 'outage', component: 'database', ref: error.ref }]);
    assert.equal(await count('tenant-dropped'), 0, 'nothing should be stored');
    // The pool hands out a new connection, and the store works again.
    await store.withTransaction((tx) => appendEvent(tx, event('tenant-dropped', 1)));
    assert.equal(await count('tenant-dropped'), 1);
  } finally {
    await store.end();
  }
});

test('a recovery between two failures gives two alerts, for two stores that share a watch', async () => {
  const working = testStore(database.appUrl);
  const url = new URL(database.appUrl);
  url.port = '1';
  const down = testStore(url.href, working);
  try {
    await failureOf(down.store.withTransaction(async () => {}));
    await failureOf(down.store.withTransaction(async () => {}));
    assert.equal(working.alerts.length, 1, 'one outage, one alert');
    await working.store.withTransaction((tx) => tx.query('SELECT 1'));
    await failureOf(down.store.withTransaction(async () => {}));
    assert.equal(working.alerts.length, 2, 'a new outage after the recovery');
    assert.deepEqual(working.lines.map((line) => line['event']), ['store.unavailable', 'store.unavailable', 'store.unavailable']);
  } finally {
    await working.store.end();
    await down.store.end();
  }
});

test('a refusal is logged as store.refused, with its code and no alert', async () => {
  const { store, lines, alerts } = testStore(database.appUrl);
  try {
    const error = await failureOf(store.withTransaction((tx) => tx.query('SELECT 1 / 0')));
    assert.ok(error instanceof StoreRefused);
    assert.equal(error.code, '22012');
    assert.equal(error.integrity, false);
    assert.equal(error.message, `The database refused the change. Reference ${error.ref}.`);
    assert.deepEqual(lines, [{ event: 'store.refused', ref: error.ref, code: '22012' }]);
    assert.deepEqual(alerts, []);
  } finally {
    await store.end();
  }
});

test('a row that doesn\'t link is logged as record.integrity, with ZT001 and no alert', async () => {
  const { store, lines, alerts } = testStore(database.appUrl);
  try {
    const error = await failureOf(store.withTransaction((tx) =>
      tx.query(
        "INSERT INTO record_chain (tenant_id, seq, event_type, request_id, body, prev_hash, hash) VALUES ('tenant-bad', 1, 'test.recorded', NULL, '{}', repeat('0', 64), repeat('a', 64))",
      ),
    ));
    assert.ok(error instanceof StoreRefused);
    assert.equal(error.integrity, true);
    assert.deepEqual(lines, [{ event: 'record.integrity', ref: error.ref, code: 'ZT001' }]);
    assert.deepEqual(alerts, []);
  } finally {
    await store.end();
  }
});

test('a change to a stored row is logged as record.integrity, with ZT002 and no alert', async () => {
  const app = testStore(database.appUrl);
  try {
    await app.store.withTransaction((tx) => appendEvent(tx, event('tenant-change', 1)));
  } finally {
    await app.store.end();
  }
  // As the owner, who may update the table, so the trigger is what refuses.
  const { store, lines, alerts } = testStore(database.ownerUrl);
  try {
    const error = await failureOf(store.withTransaction((tx) => tx.query("UPDATE record_chain SET body = '{}' WHERE tenant_id = 'tenant-change'")));
    assert.ok(error instanceof StoreRefused);
    assert.equal(error.integrity, true);
    assert.deepEqual(lines, [{ event: 'record.integrity', ref: error.ref, code: 'ZT002' }]);
    assert.deepEqual(alerts, []);
  } finally {
    await store.end();
  }
});

test('an error the work throws itself comes back as it was, nothing is stored, and nothing is logged', async () => {
  const { store, lines, alerts } = testStore(database.appUrl);
  const mine = new Error('the caller\'s own error');
  try {
    const error = await failureOf(store.withTransaction(async (tx) => {
      await appendEvent(tx, event('tenant-mine', 1));
      throw mine;
    }));
    assert.equal(error, mine);
    assert.equal(await count('tenant-mine'), 0, 'nothing should be stored');
    assert.deepEqual(lines, []);
    assert.deepEqual(alerts, []);
  } finally {
    await store.end();
  }
});

// The verifier's finding on the M1-6 build: Postgres answers COMMIT on a
// transaction with a failed statement with a ROLLBACK and no error, so a
// store that just sent COMMIT would report success with nothing stored.
test('a failed statement fails the transaction even when the work catches it and goes on', async () => {
  const { store, lines, alerts } = testStore(database.appUrl);
  try {
    const error = await failureOf(store.withTransaction(async (tx) => {
      await appendEvent(tx, event('tenant-swallowed', 1));
      await tx.query('SELECT 1 / 0').catch(() => 'caught and ignored');
      return 'the work says it is done';
    }));
    assert.ok(error instanceof StoreRefused, 'should be StoreRefused');
    assert.equal(error.code, '22012');
    assert.deepEqual(lines, [{ event: 'store.refused', ref: error.ref, code: '22012' }]);
    assert.deepEqual(alerts, []);
    assert.equal(await count('tenant-swallowed'), 0, 'nothing should be stored');
  } finally {
    await store.end();
  }
});

// Review C-1 of #28: the statement fails after the work has returned, so the
// store's check before COMMIT can't see it. The work returns with no I/O
// after it starts the statement, so its answer can't have come back yet.
test('a statement the work started and didn\'t wait for, failing after the work returned, fails the transaction', async () => {
  const { store, lines, alerts } = testStore(database.appUrl);
  try {
    const error = await failureOf(store.withTransaction(async (tx) => {
      await appendEvent(tx, event('tenant-unawaited', 1));
      void tx.query('SELECT 1 / 0').catch(() => 'never looked at');
      return 'ok';
    }));
    assert.ok(error instanceof StoreRefused, 'should be StoreRefused, with the statement\'s own code');
    assert.equal(error.code, '22012');
    assert.deepEqual(lines, [{ event: 'store.refused', ref: error.ref, code: '22012' }]);
    assert.deepEqual(alerts, []);
    assert.equal(await count('tenant-unawaited'), 0, 'nothing should be stored');
  } finally {
    await store.end();
  }
});

// Review C-1 of #28: a COMMIT the database answers with ROLLBACK and no failed
// statement. pg's Client sends ROLLBACK in its place for this test only, so
// the answer is the database's own.
test('a COMMIT answered with anything but COMMIT fails the transaction as an outage, and nothing is stored', async () => {
  const proto = pg.Client.prototype as unknown as { query: (...args: unknown[]) => unknown };
  const original = proto.query;
  proto.query = function (this: unknown, ...args: unknown[]): unknown {
    return original.apply(this, args[0] === 'COMMIT' ? ['ROLLBACK', ...args.slice(1)] : args);
  };
  const { store, lines, alerts } = testStore(database.appUrl);
  try {
    const error = await failureOf(store.withTransaction((tx) => appendEvent(tx, event('tenant-not-committed', 1))));
    assert.ok(error instanceof StoreUnavailable, 'should be StoreUnavailable');
    assert.deepEqual(lines, [{ event: 'store.unavailable', ref: error.ref, code: 'NOT_COMMITTED' }]);
    assert.deepEqual(alerts, [{ alert: 'outage', component: 'database', ref: error.ref }]);
  } finally {
    proto.query = original;
    await store.end();
  }
  assert.equal(await count('tenant-not-committed'), 0, 'nothing should be stored');
});

// Review C-4 of #28: before, the database refused this row as ZT001 and the
// store logged record.integrity.
test('a payload that holds U+0000 is refused before the database sees it: an input error, and nothing logged', async () => {
  const { store, lines, alerts } = testStore(database.appUrl);
  try {
    const error = await failureOf(store.withTransaction((tx) =>
      appendEvent(tx, { ...event('tenant-nul', 1), payload: { text: `a${String.fromCharCode(0)}b` } }),
    ));
    assert.ok(error instanceof RecordInputError, 'should be RecordInputError');
    assert.match(error.message, /U\+0000/);
    assert.deepEqual(lines, []);
    assert.deepEqual(alerts, []);
    assert.equal(await count('tenant-nul'), 0);
  } finally {
    await store.end();
  }
});

test('a check the table holds, through the store, is logged as store.refused (23514)', async () => {
  // A row that links, whose body is over the table's 65536-byte check: the
  // link trigger passes it, and the check refuses it.
  const body = bodyOf(readEvent({ ...event('tenant-big', 1), payload: { text: 'x'.repeat(66_000) } }), 1);
  const { store, lines, alerts } = testStore(database.appUrl);
  try {
    const error = await failureOf(store.withTransaction((tx) =>
      tx.query(
        'INSERT INTO record_chain (tenant_id, seq, event_type, request_id, body, prev_hash, hash) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        ['tenant-big', 1, 'test.recorded', null, body, ZERO_HASH, chainHash(ZERO_HASH, body)],
      ),
    ));
    assert.ok(error instanceof StoreRefused);
    assert.equal(error.integrity, false);
    assert.deepEqual(lines, [{ event: 'store.refused', ref: error.ref, code: '23514' }]);
    assert.deepEqual(alerts, []);
  } finally {
    await store.end();
  }
});

// Review R1-7 of #28: the cap is on bytes, not characters.
test('a body under the cap in characters but over it in bytes is refused by the table (23514)', async () => {
  const text = String.fromCharCode(0xe9).repeat(33_000);
  const body = bodyOf(readEvent({ ...event('tenant-bytes', 1), payload: { text } }), 1);
  assert.ok(body.length < 65536 && Buffer.byteLength(body, 'utf8') > 65536, 'the case should be under in characters and over in bytes');
  const { store, lines } = testStore(database.appUrl);
  try {
    const error = await failureOf(store.withTransaction((tx) =>
      tx.query(
        'INSERT INTO record_chain (tenant_id, seq, event_type, request_id, body, prev_hash, hash) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        ['tenant-bytes', 1, 'test.recorded', null, body, ZERO_HASH, chainHash(ZERO_HASH, body)],
      ),
    ));
    assert.ok(error instanceof StoreRefused);
    assert.deepEqual(lines, [{ event: 'store.refused', ref: error.ref, code: '23514' }]);
  } finally {
    await store.end();
  }
});

// Review R1-2 of #28: a backend that stops answering after connect.
test('a statement that runs past the query timeout is an outage: logged, one alert, and the write ends', async () => {
  const { store, lines, alerts } = testStore(database.appUrl, undefined, 300);
  try {
    const started = Date.now();
    const error = await failureOf(store.withTransaction((tx) => tx.query('SELECT pg_sleep(5)')));
    assert.ok(error instanceof StoreUnavailable, 'should be StoreUnavailable');
    assert.ok(Date.now() - started < 4000, 'the write should end at the timeout, not when the statement does');
    assert.deepEqual(lines, [{ event: 'store.unavailable', ref: error.ref, code: 'none' }]);
    assert.deepEqual(alerts, [{ alert: 'outage', component: 'database', ref: error.ref }]);
  } finally {
    await store.end();
  }
});

// Review R1-3 of #28: a statement failed, then the work threw its own error.
test('when a statement failed and the work then throws its own error, the database\'s failure wins', async () => {
  const refused = testStore(database.appUrl);
  try {
    const error = await failureOf(refused.store.withTransaction(async (tx) => {
      await tx.query('SELECT 1 / 0').catch(() => 'caught');
      throw new Error('the caller\'s own error');
    }));
    assert.ok(error instanceof StoreRefused, 'should be StoreRefused');
    assert.equal(error.code, '22012');
  } finally {
    await refused.store.end();
  }
  const dropped = testStore(database.appUrl);
  try {
    const error = await failureOf(dropped.store.withTransaction(async (tx) => {
      const pid = ((await tx.query('SELECT pg_backend_pid() AS pid')).rows[0] as { pid: number }).pid;
      await withClient(database.adminUrl, (client) => client.query('SELECT pg_terminate_backend($1)', [pid]));
      await new Promise((resolve) => setTimeout(resolve, 300));
      await tx.query('SELECT 1').catch(() => 'caught');
      throw new Error('the caller\'s own error');
    }));
    assert.ok(error instanceof StoreUnavailable, 'an outage should still be an outage');
    assert.equal(dropped.alerts.length, 1, 'and it should alert');
  } finally {
    await dropped.store.end();
  }
});

test('a database the store can\'t log in to is an outage: logged, one alert, whatever the code', async () => {
  const url = new URL(database.appUrl);
  url.password = 'wrong_password_throwaway';
  const { store, lines, alerts } = testStore(url.href);
  try {
    const error = await failureOf(store.withTransaction(async () => {}));
    assert.ok(error instanceof StoreUnavailable, 'should be StoreUnavailable');
    assert.deepEqual(lines, [{ event: 'store.unavailable', ref: error.ref, code: '28P01' }]);
    assert.deepEqual(alerts, [{ alert: 'outage', component: 'database', ref: error.ref }]);
  } finally {
    await store.end();
  }
});

test('a tx kept after its transaction ended is refused', async () => {
  const { store } = testStore(database.appUrl);
  try {
    const kept = await store.withTransaction(async (tx) => tx);
    await assert.rejects(kept.query('SELECT 1'), TransactionEnded);
  } finally {
    await store.end();
  }
});

test('a statement that fails inside the work rolls the whole transaction back', async () => {
  const { store } = testStore(database.appUrl);
  try {
    await failureOf(store.withTransaction(async (tx) => {
      await appendEvent(tx, event('tenant-half', 1));
      await tx.query('SELECT 1 / 0');
    }));
    assert.equal(await count('tenant-half'), 0, 'the first row should not be stored');
  } finally {
    await store.end();
  }
});
