// Scenario: "Two writers can't fork the chain" (intent/m1-database.md). Two
// appends for one tenant at the same moment both commit, one after the other.
// Threat model row E2, ADR 0006, ADR 0011.
//
// The second append is let go only once Postgres shows it waiting on a lock,
// so the test doesn't rest on timing. With the engine's lock it waits for the
// lock and then reads the new last row; without the lock it reads the old one
// and the database refuses it, so this test fails.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { ZERO_HASH, appendEvent, bodyOf, chainHash, readEvent, verifyChain } from '../../src/record/record.ts';
import { migratedDatabase, testStore, withClient } from './harness.ts';
import type { TestDatabase, TestStore } from './harness.ts';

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

// How many of the app's sessions are waiting on a lock right now.
async function waiting(): Promise<number> {
  return withClient(database.adminUrl, async (client) =>
    (await client.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename = $1 AND wait_event_type = 'Lock'", [database.app])).rows[0].n as number,
  );
}

async function until(what: string, check: () => Promise<boolean>): Promise<void> {
  const started = Date.now();
  while (!(await check())) {
    if (Date.now() - started > 10_000) assert.fail(`never seen: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

// Two appends for one tenant: the second starts while the first holds its
// transaction open, and the first is let go once the second waits on a lock.
// Both must commit, linked, and the chain must verify.
async function twoAppendsAtOnce(store: TestStore['store'], tenantId: string): Promise<void> {
  let release = (): void => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let firstIn = false;
  const first = store.withTransaction(async (tx) => {
    const appended = await appendEvent(tx, event(tenantId, 1));
    firstIn = true;
    await gate;
    return appended;
  });
  await until('the first append, holding its transaction open', async () => firstIn);
  const second = store.withTransaction((tx) => appendEvent(tx, event(tenantId, 2)));
  await until('the second append waiting on a lock', async () => (await waiting()) === 1);
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.deepEqual([a.seq, b.seq], [1, 2]);
  const rows = await withClient(database.ownerUrl, async (client) =>
    (await client.query('SELECT seq::text AS seq, prev_hash, hash FROM record_chain WHERE tenant_id = $1 ORDER BY seq', [tenantId])).rows as Array<{ seq: string; prev_hash: string; hash: string }>,
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[1]?.prev_hash, rows[0]?.hash, 'the second row should follow the first');
  assert.notEqual(rows[1]?.prev_hash, rows[0]?.prev_hash);
  assert.deepEqual(await store.withTransaction((tx) => verifyChain(tx, tenantId)), { ok: true, count: 2 });
}

test('two appends at once both commit, one after the other, and no two rows share a previous hash', async () => {
  const { store } = testStore(database.appUrl);
  try {
    await twoAppendsAtOnce(store, 'tenant-two');
  } finally {
    await store.end();
  }
});

// Review C-6 of #28. Under Repeatable Read the second writer would read the
// last row as it was before it got the lock, and the database would refuse
// its row, so the test fails if the store takes the role's default.
test('with the app role\'s default set to repeatable read, the store still runs at read committed, and two appends at once both commit', async () => {
  const role = `ALTER ROLE ${database.app} IN DATABASE ${database.name}`;
  await withClient(database.adminUrl, (client) => client.query(`${role} SET default_transaction_isolation TO 'repeatable read'`));
  const { store } = testStore(database.appUrl);
  try {
    const setting = await withClient(database.appUrl, async (client) =>
      (await client.query('SHOW default_transaction_isolation')).rows[0].default_transaction_isolation as string,
    );
    assert.equal(setting, 'repeatable read', 'the app\'s new sessions should take the role\'s default');
    const level = await store.withTransaction(async (tx) =>
      ((await tx.query('SHOW transaction_isolation')).rows[0] as { transaction_isolation: string }).transaction_isolation,
    );
    assert.equal(level, 'read committed');
    await twoAppendsAtOnce(store, 'tenant-repeatable');
  } finally {
    await store.end();
    await withClient(database.adminUrl, (client) => client.query(`${role} RESET default_transaction_isolation`));
  }
});

test('two writers that skip the lock: the database refuses the second, so the chain can\'t fork', async () => {
  const insert = 'INSERT INTO record_chain (tenant_id, seq, event_type, request_id, body, prev_hash, hash) VALUES ($1, $2, $3, $4, $5, $6, $7)';
  // Both build seq 1 from an empty chain, the way appendEvent would without
  // its lock.
  const { store: one } = testStore(database.appUrl);
  const { store: two } = testStore(database.appUrl);
  try {
    let release = (): void => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let firstIn = false;
    const values = (n: number) => {
      const body = bodyOf(readEvent(event('tenant-nolock', n)), 1);
      return ['tenant-nolock', 1, 'test.recorded', null, body, ZERO_HASH, chainHash(ZERO_HASH, body)];
    };
    const first = one.withTransaction(async (tx) => {
      await tx.query(insert, values(1));
      firstIn = true;
      await gate;
    });
    await until('the first insert, holding its transaction open', async () => firstIn);
    const second = two.withTransaction((tx) => tx.query(insert, values(2))).then(() => 'stored', (error: unknown) => error);
    await until('the second insert waiting on a lock', async () => (await waiting()) === 1);
    release();
    await first;
    const refused = await second;
    assert.equal((refused as { code?: unknown }).code, '23505', 'the second insert should be refused as a repeat');
  } finally {
    await one.end();
    await two.end();
  }
});
