// appendEvent with no database: what it refuses, and the statements it sends
// to a recording transaction. Threat model row E2, ADR 0006, ADR 0011.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  MAX_BODY_BYTES,
  RECORD_LOCK_CLASS,
  RecordInputError,
  RecordReadError,
  ZERO_HASH,
  appendEvent,
  bodyOf,
  chainHash,
  lockKey,
  readEvent,
  verifyChain,
} from '../../../src/record/record.ts';
import type { Queryable } from '../../../src/record/record.ts';

const GOOD = Object.freeze({
  tenantId: 'tenant-a',
  eventType: 'test.recorded',
  requestId: null,
  at: '2026-11-05T12:00:00.000Z',
  payload: { n: 1 },
});

function refusal(input: unknown): string {
  try {
    readEvent(input);
  } catch (error) {
    assert.ok(error instanceof RecordInputError, 'a refusal should be a RecordInputError');
    return error.message;
  }
  return assert.fail('the event should have been refused');
}

// A transaction that records each statement and answers the head query with
// the rows it is given.
function recordingTx(head: readonly unknown[]): { tx: Queryable; calls: Array<{ text: string; values: readonly unknown[] }> } {
  const calls: Array<{ text: string; values: readonly unknown[] }> = [];
  return {
    calls,
    tx: {
      async query(text, values) {
        calls.push({ text, values });
        return { rows: text.startsWith('SELECT seq::text') ? head : [] };
      },
    },
  };
}

test('the chain hash is ADR 0006\'s formula: SHA-256 of the previous hash\'s bytes, then the body\'s UTF-8', () => {
  // Both values from sha256sum, not from this code.
  assert.equal(chainHash(ZERO_HASH, '{"a":1}'), 'b06a229070741292512e8760f470dd7a4c46ccfdf253df781d88dabe58c1ccb1');
  assert.equal(chainHash('ab'.repeat(32), 'x'), '62a31025eb62f6ff8d784a3465a2d573f1fd99b08d4f83a5f19d884858feefed');
  assert.equal(ZERO_HASH, '0'.repeat(64));
});

test('the lock key is the first 4 bytes of SHA-256 of the tenant id, as a signed number', () => {
  // 80a707af, from sha256sum of "tenant-a".
  assert.equal(lockKey('tenant-a'), 0x80a707af - 2 ** 32);
});

test('a good event is read into a frozen copy, the payload copied from its canonical text', () => {
  const payload = { b: [1, 'x'], a: { c: null } };
  const event = readEvent({ ...GOOD, payload });
  assert.equal(Object.isFrozen(event), true);
  assert.equal(event.payloadText, '{"a":{"c":null},"b":[1,"x"]}');
  assert.deepEqual(event.payload, payload);
  assert.notEqual(event.payload, payload, 'the payload should be a copy');
  assert.equal(readEvent({ ...GOOD, requestId: 'req-1' }).requestId, 'req-1');
});

test('each rule on the event refuses by name', () => {
  const space = ' ';
  const nul = String.fromCharCode(0);
  const cases: Array<[unknown, RegExp]> = [
    [null, /must be a plain object/],
    [[], /must be a plain object/],
    [Object.create(null), /must be a plain object/],
    [{ ...GOOD, extra: 1 }, /a field the record does not take/],
    [{ ...GOOD, tenantId: '' }, /tenant id must be/],
    [{ ...GOOD, tenantId: `a${space}b` }, /tenant id must be/],
    [{ ...GOOD, tenantId: 'x'.repeat(256) }, /tenant id must be/],
    [{ ...GOOD, tenantId: 7 }, /tenant id must be/],
    [{ ...GOOD, eventType: 'recorded' }, /event type must match/],
    [{ ...GOOD, eventType: 'Test.recorded' }, /event type must match/],
    [{ ...GOOD, eventType: `t.${'a'.repeat(63)}` }, /event type must match/],
    [{ ...GOOD, requestId: '' }, /request id must be null/],
    [{ ...GOOD, requestId: undefined }, /request id must be null/],
    [{ ...GOOD, at: '2026-11-05T12:00:00Z' }, /time must be an ISO time/],
    [{ ...GOOD, at: '2026-02-30T12:00:00.000Z' }, /time must be an ISO time/],
    [{ ...GOOD, at: '2026-11-05T12:00:00.000+01:00' }, /time must be an ISO time/],
    [{ ...GOOD, payload: [1] }, /payload must be an object/],
    [{ ...GOOD, payload: null }, /payload must be an object/],
    [{ ...GOOD, payload: { n: 1.5 } }, /payload can't be written as canonical JSON: a number must be a safe integer/],
    // Review C-4 of #28: the database's jsonb refuses U+0000, in a text or a key.
    [{ ...GOOD, payload: { text: `a${nul}b` } }, /payload holds the character U\+0000/],
    [{ ...GOOD, payload: { [`k${nul}`]: 1 } }, /payload holds the character U\+0000/],
    [{ ...GOOD, payload: { list: [1, { deep: [nul] }] } }, /payload holds the character U\+0000/],
  ];
  for (const [input, rule] of cases) assert.match(refusal(input), rule, JSON.stringify(input));
  // A backslash and "u0000" as text is not the character, and is taken.
  const escapeText = `${String.fromCharCode(92)}u0000`;
  assert.equal(readEvent({ ...GOOD, payload: { text: escapeText } }).payload['text'], escapeText);
  const { tenantId: _tenant, ...noTenant } = GOOD;
  assert.equal(_tenant, 'tenant-a');
  assert.equal(refusal(noTenant), 'The event has no tenantId.');
  const getter = { ...GOOD };
  Object.defineProperty(getter, 'at', { get: () => GOOD.at, enumerable: true });
  assert.equal(refusal(getter), "The event's at must be a plain value.");
});

test('the first append: the lock, then the head, then a row with seq 1 and the zero hash before it', async () => {
  const { tx, calls } = recordingTx([]);
  const appended = await appendEvent(tx, GOOD);
  const body = '{"at":"2026-11-05T12:00:00.000Z","event_type":"test.recorded","payload":{"n":1},"request_id":null,"seq":1,"tenant_id":"tenant-a"}';
  assert.equal(bodyOf(readEvent(GOOD), 1), body);
  assert.deepEqual(appended, { seq: 1, hash: chainHash(ZERO_HASH, body) });
  assert.equal(Object.isFrozen(appended), true);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0], { text: 'SELECT pg_advisory_xact_lock($1::int4, $2::int4)', values: [RECORD_LOCK_CLASS, lockKey('tenant-a')] });
  assert.deepEqual(calls[1]?.values, ['tenant-a']);
  assert.match(calls[2]?.text ?? '', /^INSERT INTO record_chain \(tenant_id, seq, event_type, request_id, body, prev_hash, hash\)/);
  assert.deepEqual(calls[2]?.values, ['tenant-a', 1, 'test.recorded', null, body, ZERO_HASH, appended.hash]);
});

test('a later append follows the head: seq plus one, and the head\'s hash before it', async () => {
  const headHash = 'cd'.repeat(32);
  const { tx, calls } = recordingTx([{ seq: '41', hash: headHash }]);
  const appended = await appendEvent(tx, GOOD);
  assert.equal(appended.seq, 42);
  const values = calls[2]?.values ?? [];
  assert.equal(values[1], 42);
  assert.equal(values[5], headHash);
  assert.equal(appended.hash, chainHash(headHash, String(values[4])));
});

test('a head that can\'t be read is refused, and nothing is inserted', async () => {
  for (const head of [[{ seq: 41, hash: 'cd'.repeat(32) }], [{ seq: '41', hash: 'XY' }], [{ seq: '0', hash: 'cd'.repeat(32) }], [{}, {}], [null]]) {
    const { tx, calls } = recordingTx(head);
    await assert.rejects(appendEvent(tx, GOOD), RecordReadError, JSON.stringify(head));
    assert.equal(calls.some((call) => call.text.startsWith('INSERT')), false);
  }
});

test('an event larger than the cap is refused before it is inserted', async () => {
  const { tx, calls } = recordingTx([]);
  await assert.rejects(appendEvent(tx, { ...GOOD, payload: { text: 'x'.repeat(MAX_BODY_BYTES) } }), /larger than 65536 bytes/);
  assert.equal(calls.some((call) => call.text.startsWith('INSERT')), false);
});

// Review R1-7 of #28: the cap is on bytes, not characters.
test('an event under the cap in characters but over it in bytes is refused', async () => {
  const { tx, calls } = recordingTx([]);
  const text = String.fromCharCode(0xe9).repeat(33_000);
  assert.ok(text.length < MAX_BODY_BYTES && Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES);
  await assert.rejects(appendEvent(tx, { ...GOOD, payload: { text } }), /larger than 65536 bytes/);
  assert.equal(calls.some((call) => call.text.startsWith('INSERT')), false);
});

// Review R1-6 of #28.
test('verifyChain refuses a tenant id outside the rule, before it reads anything', async () => {
  const { tx, calls } = recordingTx([]);
  await assert.rejects(verifyChain(tx, `a${String.fromCharCode(32)}b`), RecordInputError);
  assert.equal(calls.length, 0);
});

test('verifyChain reports a row it can\'t read, at its place in the chain', async () => {
  const body = bodyOf(readEvent(GOOD), 1);
  const first = { tenant_id: 'tenant-a', seq: '1', event_type: 'test.recorded', request_id: null, body, prev_hash: ZERO_HASH, hash: chainHash(ZERO_HASH, body) };
  const tx: Queryable = {
    async query() {
      return { rows: [first, { ...first, seq: 2 }] };
    },
  };
  assert.deepEqual(await verifyChain(tx, 'tenant-a'), { ok: false, seq: 2, reason: 'unreadable' });
});
