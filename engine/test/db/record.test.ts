// The decision record against the database. Scenarios (intent/m1-database.md,
// Feature M1-6): "The app role can add to the record and read it", "An edit
// made as the owner is found", "The first row", and the database's own checks
// on a new row (ADR 0011). Threat model row E2.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import type pg from 'pg';

import { ZERO_HASH, appendEvent, bodyOf, chainHash, readEvent, verifyChain } from '../../src/record/record.ts';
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

function event(tenantId: string, n: number, requestId: string | null = null) {
  return { tenantId, eventType: 'test.recorded', requestId, at: AT, payload: { n } };
}

// Appends n events as the app, through the engine's store.
async function appendAll(tenantId: string, n: number): Promise<void> {
  const { store } = testStore(database.appUrl);
  try {
    for (let i = 1; i <= n; i += 1) await store.withTransaction((tx) => appendEvent(tx, event(tenantId, i)));
  } finally {
    await store.end();
  }
}

async function verify(tenantId: string) {
  const { store } = testStore(database.appUrl);
  try {
    return await store.withTransaction((tx) => verifyChain(tx, tenantId));
  } finally {
    await store.end();
  }
}

// As the owner, with one trigger off for the length of `use`, and back on
// after: what someone holding the owner's password can do.
async function asOwnerWithout<T>(trigger: string, use: (client: pg.Client) => Promise<T>): Promise<T> {
  return withClient(database.ownerUrl, async (client) => {
    await client.query(`ALTER TABLE record_chain DISABLE TRIGGER ${trigger}`);
    try {
      return await use(client);
    } finally {
      await client.query(`ALTER TABLE record_chain ENABLE TRIGGER ${trigger}`);
    }
  });
}

interface Row {
  readonly seq: string;
  readonly prev_hash: string;
  readonly hash: string;
  readonly body: string;
}

async function rows(tenantId: string): Promise<Row[]> {
  return withClient(database.ownerUrl, async (client) =>
    (await client.query('SELECT seq::text AS seq, prev_hash, hash, body FROM record_chain WHERE tenant_id = $1 ORDER BY seq', [tenantId])).rows as Row[],
  );
}

test('the app appends three events and reads the chain back, whole', async () => {
  await appendAll('tenant-read', 3);
  assert.deepEqual(await verify('tenant-read'), { ok: true, count: 3 });
  const stored = await rows('tenant-read');
  assert.deepEqual(stored.map((row) => row.seq), ['1', '2', '3']);
  assert.equal(stored[1]?.prev_hash, stored[0]?.hash);
  assert.equal(stored[2]?.prev_hash, stored[1]?.hash);
});

test('the first row: seq 1, and the zero hash before it (ADR 0006)', async () => {
  await appendAll('tenant-first', 1);
  const [first] = await rows('tenant-first');
  assert.equal(first?.seq, '1');
  assert.equal(first?.prev_hash, ZERO_HASH);
  assert.equal(first?.hash, chainHash(ZERO_HASH, first?.body ?? ''));
});

test('a body with letters outside ASCII hashes the same in Postgres and in Node', async () => {
  const note = `caf${String.fromCharCode(0xe9)} ${String.fromCodePoint(0x1f600)}`;
  const { store } = testStore(database.appUrl);
  try {
    await store.withTransaction((tx) => appendEvent(tx, { tenantId: 'tenant-utf8', eventType: 'test.recorded', requestId: null, at: AT, payload: { note } }));
  } finally {
    await store.end();
  }
  assert.deepEqual(await verify('tenant-utf8'), { ok: true, count: 1 });
});

test('the owner can\'t change or remove a row while the record\'s trigger is on (ZT002)', async () => {
  await appendAll('tenant-locked', 1);
  await withClient(database.ownerUrl, async (client) => {
    for (const statement of [
      "UPDATE record_chain SET body = '{}' WHERE tenant_id = 'tenant-locked'",
      "DELETE FROM record_chain WHERE tenant_id = 'tenant-locked'",
      'TRUNCATE record_chain',
    ]) {
      await assert.rejects(client.query(statement), { code: 'ZT002', message: `record_chain: rows are never changed or removed (${statement.split(' ')[0]})` }, statement);
    }
  });
  assert.equal((await rows('tenant-locked')).length, 1);
});

test('an edit made as the owner is found: the row whose body changed fails on hash', async () => {
  await appendAll('tenant-edit', 3);
  await asOwnerWithout('record_chain_no_change', (client) =>
    client.query(`UPDATE record_chain SET body = replace(body, '"n":2', '"n":9') WHERE tenant_id = 'tenant-edit' AND seq = 2`),
  );
  assert.deepEqual(await verify('tenant-edit'), { ok: false, seq: 2, reason: 'hash' });
});

test('an edit made and rehashed by the owner is found at the next row, on link', async () => {
  await appendAll('tenant-rehash', 3);
  await asOwnerWithout('record_chain_no_change', (client) =>
    client.query(
      `UPDATE record_chain SET body = replace(body, '"n":2', '"n":9'),
         hash = encode(sha256(decode(prev_hash, 'hex') || convert_to(replace(body, '"n":2', '"n":9'), 'UTF8')), 'hex')
       WHERE tenant_id = 'tenant-rehash' AND seq = 2`,
    ),
  );
  assert.deepEqual(await verify('tenant-rehash'), { ok: false, seq: 3, reason: 'link' });
});

test('a row removed by the owner is found at the next row, on seq', async () => {
  await appendAll('tenant-remove', 3);
  await asOwnerWithout('record_chain_no_change', (client) => client.query("DELETE FROM record_chain WHERE tenant_id = 'tenant-remove' AND seq = 2"));
  assert.deepEqual(await verify('tenant-remove'), { ok: false, seq: 3, reason: 'seq' });
});

// A row for seq after the tenant's one stored row, built the way the engine
// builds it; `change` breaks one thing.
async function insertAsApp(tenantId: string, change: (row: { seq: number; prev: string; body: string; hash: string; eventType: string; requestId: string | null }) => void): Promise<unknown> {
  const [head] = await rows(tenantId);
  assert.ok(head !== undefined, 'the tenant needs a first row');
  const row = { seq: 2, prev: head.hash, body: '', hash: '', eventType: 'test.recorded', requestId: null as string | null };
  row.body = bodyOf(readEvent(event(tenantId, 2)), 2);
  row.hash = chainHash(row.prev, row.body);
  change(row);
  return withClient(database.appUrl, (client) =>
    client.query(
      'INSERT INTO record_chain (tenant_id, seq, event_type, request_id, body, prev_hash, hash) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [tenantId, row.seq, row.eventType, row.requestId, row.body, row.prev, row.hash],
    ),
  ).then(() => 'stored', (error: unknown) => error);
}

const rehash = (row: { prev: string; body: string; hash: string }) => {
  row.hash = chainHash(row.prev, row.body);
};

test('the database refuses a new row that doesn\'t link, each rule on its own (ZT001)', async () => {
  const cases: Array<[string, (row: { seq: number; prev: string; body: string; hash: string; eventType: string; requestId: string | null }) => void]> = [
    ['record_chain: seq does not follow the last row', (row) => {
      row.seq = 3;
      row.body = bodyOf(readEvent(event('tenant-rules', 3)), 3);
      rehash(row);
    }],
    ["record_chain: prev_hash is not the last row's hash", (row) => {
      row.prev = 'ab'.repeat(32);
      rehash(row);
    }],
    ['record_chain: hash is not SHA-256 of prev_hash and body', (row) => {
      row.hash = 'cd'.repeat(32);
    }],
    ['record_chain: body is not JSON', (row) => {
      row.body = 'not json';
      rehash(row);
    }],
    ['record_chain: body is not a JSON object', (row) => {
      row.body = '[2]';
      rehash(row);
    }],
    ['record_chain: tenant_id differs from the body', (row) => {
      row.body = row.body.replace('"tenant_id":"tenant-rules"', '"tenant_id":"tenant-other"');
      rehash(row);
    }],
    ['record_chain: seq differs from the body', (row) => {
      row.body = row.body.replace('"seq":2', '"seq":7');
      rehash(row);
    }],
    ['record_chain: event_type differs from the body', (row) => {
      row.eventType = 'test.other';
    }],
    ['record_chain: request_id differs from the body', (row) => {
      row.requestId = 'req-9';
    }],
    // A body missing a field is refused by the six-fields rule, before any
    // field is compared.
    ['record_chain: body fields are not the six', (row) => {
      row.body = row.body.replace('"request_id":null,', '');
      rehash(row);
    }],
    // Review R1-1 of #28: bodies verifyChain refuses, refused at insert too.
    ['record_chain: body fields are not the six', (row) => {
      row.body = row.body.replace(/}$/, ',"zzz":true}');
      rehash(row);
    }],
    ['record_chain: body repeats a key', (row) => {
      row.body = row.body.replace('"tenant_id":"tenant-rules"', '"tenant_id":"tenant-rules","tenant_id":"tenant-rules"');
      rehash(row);
    }],
    ['record_chain: payload is not a JSON object', (row) => {
      row.body = row.body.replace('"payload":{"n":2}', '"payload":[2]');
      rehash(row);
    }],
    ['record_chain: at is not an ISO time in UTC with milliseconds', (row) => {
      row.body = row.body.replace('"at":"2026-11-05T12:00:00.000Z"', '"at":"2026-11-05"');
      rehash(row);
    }],
  ];
  await appendAll('tenant-rules', 1);
  for (const [message, change] of cases) {
    const result = await insertAsApp('tenant-rules', change);
    assert.equal((result as { code?: unknown }).code, 'ZT001', message);
    assert.equal((result as { message?: unknown }).message, message);
  }
  // A control: the same row with nothing broken is stored.
  assert.equal(await insertAsApp('tenant-rules', () => {}), 'stored');
  assert.deepEqual(await verify('tenant-rules'), { ok: true, count: 2 });
});

// The table's own constraints, with the link trigger off so that nothing else
// stands in front of them.
async function insertWithoutLink(values: readonly unknown[]): Promise<{ code?: unknown; constraint?: unknown } | 'stored'> {
  return asOwnerWithout('record_chain_link', (client) =>
    client.query('INSERT INTO record_chain (tenant_id, seq, event_type, request_id, body, prev_hash, hash) VALUES ($1, $2, $3, $4, $5, $6, $7)', [...values]),
  ).then(() => 'stored' as const, (error: { code?: unknown; constraint?: unknown }) => error);
}

test('with the link check off, the table still refuses a fork, a second first row and a repeated seq', async () => {
  await appendAll('tenant-fork', 1);
  const [first] = await rows('tenant-fork');
  const h = (c: string) => c.repeat(64);
  assert.equal(await insertWithoutLink(['tenant-fork', 2, 'test.recorded', null, '{}', first?.hash, h('a')]), 'stored');
  const fork = await insertWithoutLink(['tenant-fork', 3, 'test.recorded', null, '{}', first?.hash, h('b')]);
  assert.deepEqual([fork === 'stored' ? 'stored' : fork.code, fork === 'stored' ? '' : fork.constraint], ['23505', 'record_chain_no_fork']);
  const again = await insertWithoutLink(['tenant-fork', 2, 'test.recorded', null, '{}', h('c'), h('d')]);
  assert.deepEqual([again === 'stored' ? 'stored' : again.code, again === 'stored' ? '' : again.constraint], ['23505', 'record_chain_pkey']);
  const firstAgain = await insertWithoutLink(['tenant-fork-2', 2, 'test.recorded', null, '{}', ZERO_HASH, h('e')]);
  assert.deepEqual([firstAgain === 'stored' ? 'stored' : firstAgain.code, firstAgain === 'stored' ? '' : firstAgain.constraint], ['23514', 'record_chain_first_row']);
  const notZero = await insertWithoutLink(['tenant-fork-3', 1, 'test.recorded', null, '{}', h('f'), h('0')]);
  assert.deepEqual([notZero === 'stored' ? 'stored' : notZero.code, notZero === 'stored' ? '' : notZero.constraint], ['23514', 'record_chain_first_row']);
});

test('with the link check off, each column rule still holds', async () => {
  const space = ' ';
  // seq 2 with a hash before it that isn't zero, so the first-row check holds
  // for every case and only the column's rule can refuse it.
  const ok = ['tenant-cols', 2, 'test.recorded', null, '{}', '2'.repeat(64), '1'.repeat(64)] as const;
  const cases: Array<[number, unknown, string]> = [
    [0, `a${space}b`, 'record_chain_tenant_id_check'],
    [0, 'x'.repeat(256), 'record_chain_tenant_id_check'],
    [1, 0, 'record_chain_seq_check'],
    [1, 9007199254740992, 'record_chain_seq_check'],
    [2, 'Recorded', 'record_chain_event_type_check'],
    [2, `t.${'a'.repeat(63)}`, 'record_chain_event_type_check'],
    [3, `r${space}1`, 'record_chain_request_id_check'],
    [4, 'x'.repeat(65537), 'record_chain_body_check'],
    // Under 65536 characters, over 65536 bytes: the cap is on bytes.
    [4, String.fromCharCode(0xe9).repeat(33_000), 'record_chain_body_check'],
    [5, 'Z'.repeat(64), 'record_chain_prev_hash_check'],
    [6, 'abc', 'record_chain_hash_check'],
  ];
  for (const [index, value, constraint] of cases) {
    const values = [...ok];
    (values as unknown[])[index] = value;
    const result = await insertWithoutLink(values);
    assert.deepEqual([result === 'stored' ? 'stored' : result.code, result === 'stored' ? '' : result.constraint], ['23514', constraint], constraint);
  }
  // A control: the same row with nothing broken is stored.
  assert.equal(await insertWithoutLink(ok), 'stored');
});
