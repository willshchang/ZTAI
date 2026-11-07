// checkChain with no database: each way a row can fail, and that the first row
// that fails is the one reported. Scenario: "An edit made as the owner is
// found" (intent/m1-database.md). Threat model row E2, ADR 0006.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ZERO_HASH, bodyOf, chainHash, checkChain, readEvent } from '../../../src/record/record.ts';
import type { ChainRow } from '../../../src/record/record.ts';

const TENANT = 'tenant-a';

// A good chain of n rows, built the way appendEvent builds them.
function chain(n: number, tenantId = TENANT): ChainRow[] {
  const rows: ChainRow[] = [];
  let previous = ZERO_HASH;
  for (let seq = 1; seq <= n; seq += 1) {
    const event = readEvent({ tenantId, eventType: 'test.recorded', requestId: seq === 2 ? 'req-2' : null, at: '2026-11-05T12:00:00.000Z', payload: { n: seq } });
    const body = bodyOf(event, seq);
    const hash = chainHash(previous, body);
    rows.push({ tenantId, seq, eventType: event.eventType, requestId: event.requestId, body, prevHash: previous, hash });
    previous = hash;
  }
  return rows;
}

// Row index i replaced, and the rows after it rehashed so they still link to
// it: only row i is wrong.
function withRow(rows: ChainRow[], index: number, change: (row: ChainRow) => ChainRow): ChainRow[] {
  const copy = rows.map((row) => ({ ...row }));
  copy[index] = change(copy[index] as ChainRow);
  return copy;
}

function rehashed(row: ChainRow, body: string): ChainRow {
  return { ...row, body, hash: chainHash(row.prevHash, body) };
}

test('a good chain passes, and an empty one too', () => {
  assert.deepEqual(checkChain(TENANT, chain(3)), { ok: true, count: 3 });
  assert.deepEqual(checkChain(TENANT, []), { ok: true, count: 0 });
});

test('a row whose body changed after it was hashed fails on hash', () => {
  const rows = withRow(chain(3), 1, (row) => ({ ...row, body: row.body.replace('"n":2', '"n":9') }));
  assert.deepEqual(checkChain(TENANT, rows), { ok: false, seq: 2, reason: 'hash' });
});

test('a row changed and rehashed fails the next row, on link', () => {
  const rows = withRow(chain(3), 1, (row) => rehashed(row, row.body.replace('"n":2', '"n":9')));
  assert.deepEqual(checkChain(TENANT, rows), { ok: false, seq: 3, reason: 'link' });
});

test('a row removed fails the next row, on seq', () => {
  const rows = chain(3);
  rows.splice(1, 1);
  assert.deepEqual(checkChain(TENANT, rows), { ok: false, seq: 3, reason: 'seq' });
});

test('a first row that does not follow the zero hash fails on link, and one not numbered 1 on seq', () => {
  assert.deepEqual(checkChain(TENANT, withRow(chain(2), 0, (row) => ({ ...row, prevHash: 'ab'.repeat(32) }))), { ok: false, seq: 1, reason: 'link' });
  assert.deepEqual(checkChain(TENANT, chain(3).slice(1)), { ok: false, seq: 2, reason: 'seq' });
});

test('a body that is not the canonical form of what it holds fails on body', () => {
  const bodies = [
    (body: string) => body.replace('{"at"', '{ "at"'),
    (body: string) => body.replace('"seq":2', '"seq":2,"seq":2'),
    // A field more, and a field less, each kept canonical (keys in order), so
    // only the check of the six fields sees them.
    (body: string) => body.replace(/}$/, ',"zzz":true}'),
    (body: string) => body.replace('"request_id":"req-2",', ''),
    (body: string) => body.replace('"payload":{"n":2}', '"payload":[2]'),
    () => 'not json',
    () => '[1]',
  ];
  for (const change of bodies) {
    const rows = withRow(chain(3), 1, (row) => rehashed(row, change(row.body)));
    // The next row is rehashed onto the changed one, so only row 2 is wrong.
    const third = rows[2] as ChainRow;
    rows[2] = { ...third, prevHash: (rows[1] as ChainRow).hash, hash: chainHash((rows[1] as ChainRow).hash, third.body) };
    assert.deepEqual(checkChain(TENANT, rows), { ok: false, seq: 2, reason: 'body' }, change('x'));
  }
});

test('a column that differs from the body fails on columns', () => {
  const changes: Array<(row: ChainRow) => ChainRow> = [
    (row) => ({ ...row, eventType: 'test.other' }),
    (row) => ({ ...row, requestId: null }),
    (row) => ({ ...row, requestId: 'req-9' }),
  ];
  for (const change of changes) {
    assert.deepEqual(checkChain(TENANT, withRow(chain(3), 1, change)), { ok: false, seq: 2, reason: 'columns' });
  }
  // The body names another tenant, or another seq, than its columns; it stays
  // canonical and is rehashed, and the next row is linked to it, so only the
  // check of the body against the columns sees it.
  for (const [from, to] of [['"tenant_id":"tenant-a"', '"tenant_id":"tenant-z"'], ['"seq":2', '"seq":9']] as const) {
    const rows = withRow(chain(3), 1, (row) => rehashed(row, row.body.replace(from, to)));
    const third = rows[2] as ChainRow;
    rows[2] = { ...third, prevHash: (rows[1] as ChainRow).hash, hash: chainHash((rows[1] as ChainRow).hash, third.body) };
    assert.deepEqual(checkChain(TENANT, rows), { ok: false, seq: 2, reason: 'columns' }, to);
  }
  // A whole, good chain, but another tenant's: only the tenant check sees it.
  assert.deepEqual(checkChain('tenant-b', chain(2, 'tenant-b')), { ok: true, count: 2 });
  assert.deepEqual(checkChain(TENANT, chain(2, 'tenant-b')), { ok: false, seq: 1, reason: 'columns' });
});

test('the first row that fails is the one reported', () => {
  let rows = withRow(chain(4), 3, (row) => ({ ...row, body: `${row.body} ` }));
  rows = withRow(rows, 1, (row) => ({ ...row, body: `${row.body} ` }));
  assert.deepEqual(checkChain(TENANT, rows), { ok: false, seq: 2, reason: 'hash' });
});
