// Feature M1-7, the lifecycle is held by the database (intent/m1-database.md):
// only the B2 moves pass, a new request starts as received, Revoke undoes an
// auto-approval only, a failed undo is never shown as done, and a re-approved
// request can't be revoked. Also two moves at once, the store's codes and the
// record's link to requests. Threat model rows E18 and E2, ADR 0013.
//
// Most cases run as the app on a plain client, in savepoints, so a refused
// move can be tried and undone; the store can't take savepoints (its tx sends
// no transaction control). The cases about the store go through the store.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import type pg from 'pg';

import { STATES, TRANSITIONS, isMove } from '../../src/lifecycle/states.ts';
import type { State } from '../../src/lifecycle/states.ts';
import { appendEvent } from '../../src/record/record.ts';
import { StoreRefused } from '../../src/store/store.ts';
import { migratedDatabase, testStore, withClient } from './harness.ts';
import type { TestDatabase, TestStore } from './harness.ts';
import { ASKED, PATH, PERSON_PATH, TENANT, addRequest, askedValues, codeOf, moveTo, outcome, readRequest, walk } from './lifecycle-helpers.ts';

let database: TestDatabase;
before(async () => {
  database = await migratedDatabase();
});
after(async () => {
  await database.drop();
});

const asApp = <T>(use: (client: pg.Client) => Promise<T>): Promise<T> => withClient(database.appUrl, use);
const asOwner = <T>(use: (client: pg.Client) => Promise<T>): Promise<T> => withClient(database.ownerUrl, use);

test('only the B2 moves pass: all 169 pairs of the 13 states, tried as the app', async () => {
  const seen: string[] = [];
  await asApp(async (client) => {
    await client.query('BEGIN');
    try {
      for (const from of STATES) {
        const id = await addRequest(client);
        await walk(client, id, PATH[from]);
        assert.equal((await readRequest(client, id)).state, from, `walked to ${from}`);
        for (const to of STATES) {
          await client.query('SAVEPOINT pair');
          let rows: number | null = null;
          const got = await outcome(moveTo(client, id, to).then((result) => {
            rows = result.rowCount;
          }));
          // An allowed move must land: one row, and the state read back is
          // the target (review R1-2 of #29). A trigger that returned NULL
          // would skip the row with no error.
          const landed = got.code === 'ok' ? (await readRequest(client, id)).state : undefined;
          await client.query('ROLLBACK TO SAVEPOINT pair');
          const expected = isMove(from, to) ? 'ok' : 'ZT003';
          assert.equal(got.code, expected, `${from} -> ${to}`);
          if (got.code === 'ok') {
            assert.deepEqual([rows, landed], [1, to], `${from} -> ${to} landed`);
            seen.push(`${from} -> ${to}`);
          }
        }
      }
    } finally {
      await client.query('ROLLBACK');
    }
  });
  assert.deepEqual(seen.sort(), TRANSITIONS.map(([from, to]) => `${from} -> ${to}`).sort());
  assert.equal(seen.length, 17);
});

test('the table holds exactly the engine\'s moves, and a state outside the 13 is refused', async () => {
  const rows = await asApp(async (client) => (await client.query('SELECT from_state, to_state FROM request_transitions')).rows as Array<{ from_state: string; to_state: string }>);
  assert.deepEqual(rows.map((row) => `${row.from_state} -> ${row.to_state}`).sort(), TRANSITIONS.map(([from, to]) => `${from} -> ${to}`).sort());
  await asApp(async (client) => {
    const id = await addRequest(client);
    assert.equal(await codeOf(moveTo(client, id, 'bogus')), 'ZT003');
    assert.equal(await codeOf(moveTo(client, id, 'Pending')), 'ZT003');
  });
});

test('a new request starts as received: the app can\'t name a state, and the owner\'s insert in any other state is refused', async () => {
  const columns = 'tenant_id, requester_kind, requester_id, type, action, params, on_behalf_of, reason';
  await asApp(async (client) => {
    for (const state of STATES) {
      assert.equal(
        await codeOf(client.query(`INSERT INTO requests (${columns}, state) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [...askedValues(ASKED), state])),
        '42501',
        `the app naming ${state}`,
      );
    }
    const id = await addRequest(client);
    assert.deepEqual(await readRequest(client, id), { state: 'received', execution_authorized_by: null });
  });
  await asOwner(async (client) => {
    for (const state of STATES) {
      const got = await codeOf(client.query(`INSERT INTO requests (${columns}, state) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [...askedValues(ASKED), state]));
      assert.equal(got, state === 'received' ? 'ok' : 'ZT004', `the owner inserting ${state}`);
    }
    for (const by of ['policy', 'person']) {
      assert.equal(
        await codeOf(client.query(`INSERT INTO requests (${columns}, execution_authorized_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [...askedValues(ASKED), by])),
        'ZT004',
        `the owner inserting an execution by ${by}`,
      );
    }
  });
});

test('Revoke works on an auto-approval', async () => {
  await asApp(async (client) => {
    const id = await addRequest(client);
    await walk(client, id, PATH.executed);
    assert.equal((await readRequest(client, id)).execution_authorized_by, 'policy');
    await walk(client, id, ['revoking']);
    assert.deepEqual(await readRequest(client, id), { state: 'revoking', execution_authorized_by: 'policy' });
  });
});

test('Revoke is refused on a person\'s approval', async () => {
  await asApp(async (client) => {
    const id = await addRequest(client);
    await walk(client, id, PERSON_PATH);
    assert.equal((await readRequest(client, id)).execution_authorized_by, 'person');
    assert.equal(await codeOf(moveTo(client, id, 'revoking')), 'ZT006');
    assert.equal((await readRequest(client, id)).state, 'executed');
  });
});

test('the app can\'t claim an auto-approval, alone or with a move; the owner\'s change is refused too', async () => {
  const sets = [
    "UPDATE requests SET execution_authorized_by = 'policy' WHERE tenant_id = $1 AND id = $2",
    "UPDATE requests SET execution_authorized_by = 'policy', state = 'revoking' WHERE tenant_id = $1 AND id = $2",
  ];
  const id = await asApp(async (client) => {
    const made = await addRequest(client);
    await walk(client, made, PERSON_PATH);
    for (const sql of sets) assert.equal(await codeOf(client.query(sql, [TENANT, made])), '42501', sql);
    return made;
  });
  await asOwner(async (client) => {
    for (const sql of sets) assert.equal(await codeOf(client.query(sql, [TENANT, id])), 'ZT005', sql);
  });
  assert.equal((await asApp((client) => readRequest(client, id))).execution_authorized_by, 'person');
});

test('a failed undo is never shown as done, and another try passes', async () => {
  await asApp(async (client) => {
    const id = await addRequest(client);
    await walk(client, id, PATH.revoke_failed);
    assert.equal(await codeOf(moveTo(client, id, 'reverted')), 'ZT003');
    await walk(client, id, ['revoking']);
    assert.deepEqual(await readRequest(client, id), { state: 'revoking', execution_authorized_by: 'policy' });
  });
});

test('a re-approved request can\'t be revoked', async () => {
  await asApp(async (client) => {
    const id = await addRequest(client);
    await walk(client, id, [...PATH.reverted, 'pending', 'approved', 'executing', 'executed']);
    assert.deepEqual(await readRequest(client, id), { state: 'executed', execution_authorized_by: 'person' });
    assert.equal(await codeOf(moveTo(client, id, 'revoking')), 'ZT006');
  });
});

// Default deny: even if the table held a move into executing from another
// state, the trigger would refuse it, since only an approval authorizes one.
test('a move into executing from anything but an approval is refused, even when the table holds it', async () => {
  const extra = async (sql: string): Promise<void> => {
    await asOwner(async (client) => {
      await client.query('BEGIN');
      await client.query('ALTER TABLE request_transitions DISABLE TRIGGER request_transitions_no_change');
      await client.query(sql);
      await client.query('ALTER TABLE request_transitions ENABLE TRIGGER request_transitions_no_change');
      await client.query('COMMIT');
    });
  };
  await extra("INSERT INTO request_transitions (from_state, to_state) VALUES ('pending', 'executing')");
  try {
    await asApp(async (client) => {
      const id = await addRequest(client);
      await walk(client, id, ['pending']);
      const got = await outcome(moveTo(client, id, 'executing'));
      assert.deepEqual([got.code, got.message], ['ZT003', 'requests: an execution starts only from an approval']);
    });
  } finally {
    await extra("DELETE FROM request_transitions WHERE from_state = 'pending' AND to_state = 'executing'");
  }
});

// How many of the app's sessions wait on a lock. Read as the superuser:
// another role's wait shows only to a superuser (the M1-7 spike).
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

const MOVE = 'UPDATE requests SET state = $1 WHERE tenant_id = $2 AND id = $3';

// Two store transactions move one request: the first holds its move open,
// the second is let go once Postgres shows it waiting, and must then be
// checked against the first's result.
async function twoMovesAtOnce(held: TestStore, id: string, first: State, second: State): Promise<unknown> {
  let release = (): void => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let firstIn = false;
  const one = held.store.withTransaction(async (tx) => {
    await tx.query(MOVE, [first, TENANT, id]);
    firstIn = true;
    await gate;
  });
  await until('the first move, holding its transaction open', async () => firstIn);
  const two = held.store.withTransaction((tx) => tx.query(MOVE, [second, TENANT, id])).then(() => 'stored', (error: unknown) => error);
  await until('the second move waiting on the row', async () => (await waiting()) === 1);
  release();
  await one;
  return two;
}

function assertLifecycleRefusal(refused: unknown, lines: TestStore['lines'], code: string): void {
  assert.ok(refused instanceof StoreRefused, `refused with ${code}`);
  assert.deepEqual([refused.code, refused.integrity], [code, true]);
  assert.match(refused.ref, /^[0-9a-f]{16}$/, 'a reference id');
  assert.deepEqual(lines.at(-1), { event: 'lifecycle.integrity', ref: refused.ref, code });
}

test('two moves at once: the second waits, then is checked against the first, and is refused', async () => {
  const held = testStore(database.appUrl);
  try {
    const id = await asApp(async (client) => {
      const id = await addRequest(client);
      await walk(client, id, ['pending']);
      return id;
    });
    assertLifecycleRefusal(await twoMovesAtOnce(held, id, 'approved', 'declined'), held.lines, 'ZT003');
    assert.equal((await asApp((client) => readRequest(client, id))).state, 'approved');
    // One approval, one execution: a second move into executing is no move.
    assertLifecycleRefusal(await twoMovesAtOnce(held, id, 'executing', 'executing'), held.lines, 'ZT003');
    assert.deepEqual(await asApp((client) => readRequest(client, id)), { state: 'executing', execution_authorized_by: 'person' });
    assert.deepEqual(held.alerts, []);
  } finally {
    await held.store.end();
  }
});

// Review C-6 of #28, for the new caller: at Repeatable Read the second move
// would fail with 40001, not be checked against the first (the M1-7 spike).
test('with the app role\'s default set to repeatable read, two moves at once still give ZT003', async () => {
  const role = `ALTER ROLE ${database.app} IN DATABASE ${database.name}`;
  await withClient(database.adminUrl, (client) => client.query(`${role} SET default_transaction_isolation TO 'repeatable read'`));
  const held = testStore(database.appUrl);
  try {
    const id = await asApp(async (client) => {
      const made = await addRequest(client);
      await walk(client, made, ['pending']);
      return made;
    });
    assertLifecycleRefusal(await twoMovesAtOnce(held, id, 'approved', 'declined'), held.lines, 'ZT003');
    assertLifecycleRefusal(await twoMovesAtOnce(held, id, 'executing', 'executing'), held.lines, 'ZT003');
    assert.deepEqual(await asApp((client) => readRequest(client, id)), { state: 'executing', execution_authorized_by: 'person' });
    assert.deepEqual(held.alerts, []);
  } finally {
    await held.store.end();
    await withClient(database.adminUrl, (client) => client.query(`${role} RESET default_transaction_isolation`));
  }
});

test('each lifecycle code, through the store, is logged as lifecycle.integrity with no alert; the record\'s stay record.integrity', async () => {
  const app = testStore(database.appUrl);
  const owner = testStore(database.ownerUrl);
  const all = 'tenant_id, requester_kind, requester_id, type, action, params, on_behalf_of, reason';
  try {
    const id = await asApp((client) => addRequest(client));
    const person = await asApp(async (client) => {
      const made = await addRequest(client);
      await walk(client, made, PERSON_PATH);
      return made;
    });
    const cases: Array<[string, TestStore, string, unknown[]]> = [
      ['ZT003', app, MOVE, ['executed', TENANT, id]],
      ['ZT004', owner, `INSERT INTO requests (${all}, state) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending')`, askedValues(ASKED)],
      ['ZT005', owner, "UPDATE requests SET type = 'other' WHERE tenant_id = $1 AND id = $2", [TENANT, id]],
      ['ZT006', app, MOVE, ['revoking', TENANT, person]],
      ['ZT007', owner, 'DELETE FROM requests WHERE tenant_id = $1 AND id = $2', [TENANT, id]],
      ['ZT008', owner, "INSERT INTO request_transitions (from_state, to_state) VALUES ('declined', 'approved')", []],
    ];
    for (const [code, through, sql, values] of cases) {
      const refused = await through.store.withTransaction((tx) => tx.query(sql, values)).then(() => 'stored', (error: unknown) => error);
      assertLifecycleRefusal(refused, through.lines, code);
    }
    const record = await app.store.withTransaction((tx) => tx.query(
      "INSERT INTO record_chain (tenant_id, seq, event_type, request_id, body, prev_hash, hash) VALUES ('tenant-zt', 2, 'test.recorded', NULL, '{}', repeat('1', 64), repeat('2', 64))",
    )).then(() => 'stored', (error: unknown) => error);
    assert.ok(record instanceof StoreRefused);
    assert.deepEqual(app.lines.at(-1), { event: 'record.integrity', ref: record.ref, code: 'ZT001' });
    assert.deepEqual([...app.alerts, ...owner.alerts], []);
  } finally {
    await app.store.end();
    await owner.store.end();
  }
});

const AT = '2026-11-07T12:00:00.000Z';

test('the record\'s link: an event names a stored request of its own tenant, or none', async () => {
  const app = testStore(database.appUrl);
  try {
    const id = await asApp((client) => addRequest(client));
    const append = (tenantId: string, requestId: string | null) =>
      app.store.withTransaction((tx) => appendEvent(tx, { tenantId, eventType: 'test.recorded', requestId, at: AT, payload: { n: 1 } })).then(() => 'stored', (error: unknown) => error);
    assert.equal(await append(TENANT, id), 'stored', 'a stored request');
    assert.equal(await append(TENANT, null), 'stored', 'no request');
    for (const [tenantId, requestId, label] of [
      [TENANT, 'no-such-request', 'an unknown request'],
      ['tenant-other', id, 'another tenant\'s request'],
    ] as const) {
      const refused = await append(tenantId, requestId);
      assert.ok(refused instanceof StoreRefused, label);
      assert.deepEqual([refused.code, refused.integrity], ['23503', false], label);
      assert.deepEqual(app.lines.at(-1), { event: 'store.refused', ref: refused.ref, code: '23503' }, label);
    }
  } finally {
    await app.store.end();
  }
  // The store keeps no constraint name, so the refusal is read on a plain
  // client: it is the link, not another key (review R1-6 of #29).
  const id = await asApp((client) => addRequest(client));
  for (const [tenantId, requestId] of [[TENANT, 'no-such-request'], ['tenant-other', id]] as const) {
    const got = await asApp(async (client) => {
      await client.query('BEGIN');
      try {
        return await outcome(appendEvent({ query: (text, values) => client.query(text, [...values]) }, { tenantId, eventType: 'test.recorded', requestId, at: AT, payload: { n: 2 } }));
      } finally {
        await client.query('ROLLBACK');
      }
    });
    assert.deepEqual([got.code, got.constraint], ['23503', 'record_chain_request'], `${tenantId} ${requestId}`);
  }
});

// 0004's comment: an append's key-share lock on the request it names doesn't
// hold up a move of that request (review R1-7 of #29).
test('an open append that names a request doesn\'t hold up a move of it', async () => {
  const id = await asApp((client) => addRequest(client));
  await asApp(async (holder) => {
    await holder.query('BEGIN');
    try {
      await appendEvent({ query: (text, values) => holder.query(text, [...values]) }, { tenantId: TENANT, eventType: 'test.recorded', requestId: id, at: AT, payload: { n: 3 } });
      await asApp(async (mover) => {
        await mover.query("SET statement_timeout = '2s'");
        const result = await moveTo(mover, id, 'pending');
        assert.equal(result.rowCount, 1, 'the move went through while the append was open');
      });
    } finally {
      await holder.query('ROLLBACK');
    }
  });
  assert.equal((await asApp((client) => readRequest(client, id))).state, 'pending');
});
