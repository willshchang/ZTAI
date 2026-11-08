// What was asked can't change, the transitions table can't change, and a
// request is never removed, each held twice: by the app's grants (42501) and
// by a trigger that refuses anyone, the owner included. Also the column
// checks, and the settings of the migration's functions. Feature M1-7
// (intent/m1-database.md), threat model rows E18 and E12, ADR 0013.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import type pg from 'pg';

import { migratedDatabase, withClient } from './harness.ts';
import type { TestDatabase } from './harness.ts';
import { ASKED, TENANT, addRequest, askedValues, codeOf, outcome } from './lifecycle-helpers.ts';
import type { Asked } from './lifecycle-helpers.ts';

let database: TestDatabase;
before(async () => {
  database = await migratedDatabase();
});
after(async () => {
  await database.drop();
});

const asApp = <T>(use: (client: pg.Client) => Promise<T>): Promise<T> => withClient(database.appUrl, use);
const asOwner = <T>(use: (client: pg.Client) => Promise<T>): Promise<T> => withClient(database.ownerUrl, use);

// Every column but the state, with a new value for it. The test below fails
// if the table has a column this list doesn't name, so a column added later
// gets a row here the day it is added (the intent's outline: "each one is a
// row here").
const LOCKED: Readonly<Record<string, string>> = Object.freeze({
  tenant_id: "'tenant-moved'",
  id: "'other-id'",
  requester_kind: "'agent'",
  requester_id: "'person-2'",
  type: "'agent_permission'",
  action: "'other_action'",
  params: `'{"group":"lab-group-finance"}'`,
  on_behalf_of: "'person-9'",
  reason: "'another reason'",
  execution_authorized_by: "'policy'",
  created_at: "created_at + interval '1 second'",
});

async function columnsOfRequests(): Promise<string[]> {
  return asOwner(async (client) => (await client.query(
    `SELECT attname::text AS name FROM pg_attribute
     WHERE attrelid = 'public.requests'::regclass AND attnum > 0 AND NOT attisdropped ORDER BY attnum`,
  )).rows.map((row: { name: string }) => row.name));
}

test('the table\'s columns are the state and the eleven locked ones, and no other', async () => {
  assert.deepEqual((await columnsOfRequests()).sort(), [...Object.keys(LOCKED), 'state'].sort());
});

test('what was asked can\'t change: each locked column, as the app (grant) and as the owner (trigger)', async () => {
  const id = await asApp((client) => addRequest(client));
  for (const [column, value] of Object.entries(LOCKED)) {
    const sql = `UPDATE requests SET ${column} = ${value} WHERE tenant_id = $1 AND id = $2`;
    assert.equal(await asApp((client) => codeOf(client.query(sql, [TENANT, id]))), '42501', `the app changing ${column}`);
    assert.equal(await asOwner((client) => codeOf(client.query(sql, [TENANT, id]))), 'ZT005', `the owner changing ${column}`);
  }
});

test('a column added later is locked the day it is added, by the grant and by the trigger', async () => {
  const id = await asApp((client) => addRequest(client));
  await asOwner((client) => client.query('ALTER TABLE requests ADD COLUMN added_later text'));
  try {
    const sql = "UPDATE requests SET added_later = 'x' WHERE tenant_id = $1 AND id = $2";
    assert.equal(await asApp((client) => codeOf(client.query(sql, [TENANT, id]))), '42501', 'the app');
    assert.equal(await asOwner((client) => codeOf(client.query(sql, [TENANT, id]))), 'ZT005', 'the owner');
  } finally {
    await asOwner((client) => client.query('ALTER TABLE requests DROP COLUMN added_later'));
  }
});

test('the app role can\'t change the transitions table; the owner is refused by its trigger', async () => {
  const writes = [
    "INSERT INTO request_transitions (from_state, to_state) VALUES ('declined', 'approved')",
    "UPDATE request_transitions SET to_state = 'approved' WHERE from_state = 'received' AND to_state = 'pending'",
    "DELETE FROM request_transitions WHERE from_state = 'received' AND to_state = 'pending'",
    'TRUNCATE request_transitions',
  ];
  for (const sql of writes) {
    assert.equal(await asApp((client) => codeOf(client.query(sql))), '42501', `the app: ${sql}`);
    assert.equal(await asOwner((client) => codeOf(client.query(sql))), 'ZT008', `the owner: ${sql}`);
  }
  const count = await asApp(async (client) => (await client.query('SELECT count(*)::int AS n FROM request_transitions')).rows[0].n as number);
  assert.equal(count, 17);
});

test('a request is never removed: the app has no right to, and the owner is refused', async () => {
  const id = await asApp((client) => addRequest(client));
  assert.equal(await asApp((client) => codeOf(client.query('DELETE FROM requests WHERE tenant_id = $1 AND id = $2', [TENANT, id]))), '42501', 'the app\'s DELETE');
  assert.equal(await asApp((client) => codeOf(client.query('TRUNCATE requests'))), '42501', 'the app\'s TRUNCATE');
  assert.equal(await asOwner((client) => codeOf(client.query('DELETE FROM requests WHERE tenant_id = $1 AND id = $2', [TENANT, id]))), 'ZT007', 'the owner\'s DELETE');
  // The record's link refuses a TRUNCATE of requests alone (0A000, the M1-7
  // spike). Truncating both, with the record's own trigger off, reaches the
  // requests trigger. Rolled back.
  assert.equal(await asOwner((client) => codeOf(client.query('TRUNCATE requests'))), '0A000', 'the owner\'s TRUNCATE of requests alone');
  const both = await asOwner(async (client) => {
    await client.query('BEGIN');
    try {
      await client.query('ALTER TABLE record_chain DISABLE TRIGGER record_chain_no_truncate');
      return await codeOf(client.query('TRUNCATE requests, record_chain'));
    } finally {
      await client.query('ROLLBACK');
    }
  });
  assert.equal(both, 'ZT007', 'the owner\'s TRUNCATE of both');
});

test('the column checks refuse what the engine\'s rules refuse, as the app', async () => {
  const space = ' ';
  const e = String.fromCharCode(0xe9);
  const cases: Array<[Partial<Asked>, string]> = [
    [{ tenantId: `a${space}b` }, 'requests_tenant_id_check'],
    [{ tenantId: 'x'.repeat(256) }, 'requests_tenant_id_check'],
    [{ requesterKind: 'robot' }, 'requests_requester_kind_check'],
    [{ requesterId: `a${space}b` }, 'requests_requester_id_check'],
    [{ requesterId: 'x'.repeat(256) }, 'requests_requester_id_check'],
    [{ type: 'Access' }, 'requests_type_check'],
    [{ type: 'a'.repeat(65) }, 'requests_type_check'],
    [{ action: 'add-member' }, 'requests_action_check'],
    [{ action: 'a'.repeat(65) }, 'requests_action_check'],
    [{ onBehalfOf: `a${space}b` }, 'requests_on_behalf_of_check'],
    [{ onBehalfOf: 'x'.repeat(256) }, 'requests_on_behalf_of_check'],
    [{ reason: '' }, 'requests_reason_check'],
    [{ reason: '  \t\n ' }, 'requests_reason_check'],
    [{ reason: 'x'.repeat(2001) }, 'requests_reason_check'],
    [{ params: '{' }, 'requests_params_object'],
    [{ params: '[1]' }, 'requests_params_object'],
    [{ params: '"text"' }, 'requests_params_object'],
    // Change at acceptance 1: json keeps both keys, jsonb one (threat row E12).
    [{ params: '{"group":"lab-group-standard","group":"lab-group-finance"}' }, 'requests_params_keys_once'],
    [{ params: `{"a":"${'x'.repeat(16380)}"}` }, 'requests_params_size'],
    // Under 16384 characters, over 16384 bytes: the cap is on bytes.
    [{ params: `{"a":"${e.repeat(8200)}"}` }, 'requests_params_size'],
  ];
  await asApp(async (client) => {
    for (const [change, constraint] of cases) {
      const got = await outcome(addRequest(client, change));
      assert.deepEqual([got.code, got.constraint], ['23514', constraint], constraint);
    }
    // Controls: the same rows at their limits are stored. A repeated key
    // below the top level isn't the database's to see (registry #29 P-62).
    for (const change of [
      {},
      { reason: 'x'.repeat(2000) },
      { type: 'a'.repeat(64) },
      { tenantId: 'x'.repeat(255) },
      { onBehalfOf: 'person-1' },
      { onBehalfOf: 'x'.repeat(255) },
      { requesterId: 'x'.repeat(255) },
      { action: 'a'.repeat(64) },
      { requesterKind: 'agent' },
      // Exactly 16384 bytes: the cap is at most, not under (review R1-3 of #29).
      { params: `{"a":"${'x'.repeat(16376)}"}` },
      { params: '{}' },
      { params: '{"a":{"b":1,"b":2}}' },
    ] satisfies Array<Partial<Asked>>) {
      assert.equal((await outcome(addRequest(client, change))).code, 'ok', JSON.stringify(change).slice(0, 80));
    }
  });
});

test('with the triggers off, the owner still meets the checks on the state, the execution, the id and the keys', async () => {
  const all = 'tenant_id, requester_kind, requester_id, type, action, params, on_behalf_of, reason';
  const values = askedValues(ASKED);
  const cases: Array<[string, string, string, unknown[]]> = [
    ['requests_start', 'requests_state_check', `INSERT INTO requests (${all}, state) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'bogus')`, values],
    ['requests_start', 'requests_execution_authorized_by_check', `INSERT INTO requests (${all}, execution_authorized_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'robot')`, values],
    ['requests_start', 'requests_id_check', `INSERT INTO requests (${all}, id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'a b')`, values],
    ['requests_start', 'requests_id_check', `INSERT INTO requests (${all}, id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, repeat('x', 256))`, values],
    ['requests_start', 'requests_pkey', `INSERT INTO requests (${all}, id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'same'), ($1, $2, $3, $4, $5, $6, $7, $8, 'same')`, values],
    ['request_transitions_no_change', 'request_transitions_from_state_check', "INSERT INTO request_transitions VALUES ('bogus', 'pending')", []],
    ['request_transitions_no_change', 'request_transitions_to_state_check', "INSERT INTO request_transitions VALUES ('pending', 'bogus')", []],
    ['request_transitions_no_change', 'request_transitions_pkey', "INSERT INTO request_transitions VALUES ('received', 'pending')", []],
  ];
  for (const [trigger, constraint, sql, args] of cases) {
    const table = trigger.startsWith('request_transitions') ? 'request_transitions' : 'requests';
    const got = await asOwner(async (client) => {
      await client.query('BEGIN');
      try {
        await client.query(`ALTER TABLE ${table} DISABLE TRIGGER ${trigger}`);
        return await outcome(client.query(sql, args));
      } finally {
        await client.query('ROLLBACK');
      }
    });
    const code = constraint.endsWith('_pkey') ? '23505' : '23514';
    assert.deepEqual([got.code, got.constraint], [code, constraint], constraint);
  }
});

// The functions 0003 makes. The params check is called by a CHECK as whoever
// inserts, so the group may run it; it must change nothing and resolve names
// one way only. The trigger functions need no EXECUTE (the M1-6 spike). The
// grants themselves are in record-grants.test.ts's exact list.
test('each function of the migration pins its search_path and runs as its caller; the params check is immutable', async () => {
  const rows = await asOwner(async (client) => (await client.query(
    `SELECT proname::text AS name, provolatile AS volatility, prosecdef AS definer, proconfig AS config
     FROM pg_proc WHERE pronamespace = 'public'::regnamespace
       AND proname IN ('request_params_keys_once', 'requests_start', 'requests_move', 'requests_no_delete', 'request_transitions_no_change')
     ORDER BY 1`,
  )).rows as Array<{ name: string; volatility: string; definer: boolean; config: string[] | null }>);
  assert.equal(rows.length, 5);
  for (const row of rows) {
    assert.deepEqual(row.config, ['search_path=pg_catalog, public'], `${row.name}: search_path`);
    assert.equal(row.definer, false, `${row.name}: runs as its caller`);
  }
  assert.equal(rows.find((row) => row.name === 'request_params_keys_once')?.volatility, 'i', 'the params check is immutable');
});

// Review C-4 of #29: exactly these triggers, by name, on the three tables.
// Triggers fire in name order, so one added later could sort after
// requests_move and change a column after its check; this fails by name the
// day one is added. The foreign key's own triggers are internal and left out.
test('the three tables have exactly the triggers the migrations make', async () => {
  const rows = await asOwner(async (client) => (await client.query(
    `SELECT c.relname::text AS table_name, t.tgname::text AS trigger_name
     FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
     WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('requests', 'request_transitions', 'record_chain') AND NOT t.tgisinternal`,
  )).rows as Array<{ table_name: string; trigger_name: string }>);
  assert.deepEqual(rows.map((row) => `${row.table_name}.${row.trigger_name}`).sort(), [
    'record_chain.record_chain_link',
    'record_chain.record_chain_no_change',
    'record_chain.record_chain_no_truncate',
    'request_transitions.request_transitions_no_change',
    'request_transitions.request_transitions_no_truncate',
    'requests.requests_move',
    'requests.requests_no_delete',
    'requests.requests_no_truncate',
    'requests.requests_start',
  ]);
});
