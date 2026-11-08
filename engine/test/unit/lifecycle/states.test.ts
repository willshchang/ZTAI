// The engine's copy of the lifecycle equals proposal B2, written out here a
// second time so that a move added to or dropped from states.ts fails by
// name. Feature M1-7 (intent/m1-database.md), threat model row E18, ADR 0013.
// engine/test/db/lifecycle.test.ts holds the database to the same list.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { STATES, TRANSITIONS, isMove } from '../../../src/lifecycle/states.ts';

const B2_STATES = [
  'received', 'pending', 'auto_approved', 'blocked', 'approved', 'declined', 'expired',
  'executing', 'executed', 'failed', 'revoking', 'revoke_failed', 'reverted',
];

// Proposal B2 with the intent's decision 1 (the Revoke states) and the M1-7
// plan's decision 2 (Escalate and Circle back are pending -> pending).
const B2_MOVES = [
  'received -> pending',
  'received -> auto_approved',
  'received -> blocked',
  'pending -> pending',
  'pending -> approved',
  'pending -> declined',
  'pending -> expired',
  'approved -> expired',
  'approved -> executing',
  'auto_approved -> executing',
  'executing -> executed',
  'executing -> failed',
  'executed -> revoking',
  'revoking -> reverted',
  'revoking -> revoke_failed',
  'revoke_failed -> revoking',
  'reverted -> pending',
];

test('the states are the 13 of B2', () => {
  assert.deepEqual([...STATES], B2_STATES);
});

test('the moves are the 17 of B2, and no other', () => {
  assert.deepEqual(TRANSITIONS.map(([from, to]) => `${from} -> ${to}`), B2_MOVES);
});

test('every move names two known states', () => {
  for (const [from, to] of TRANSITIONS) {
    assert.ok(B2_STATES.includes(from) && B2_STATES.includes(to), `${from} -> ${to}`);
  }
});

test('the lists and each move are frozen', () => {
  assert.equal(Object.isFrozen(STATES), true, 'STATES');
  assert.equal(Object.isFrozen(TRANSITIONS), true, 'TRANSITIONS');
  for (const pair of TRANSITIONS) assert.equal(Object.isFrozen(pair), true, pair.join(' -> '));
});

test('isMove is true for the 17 moves and false for the other 152 pairs', () => {
  let allowed = 0;
  for (const from of B2_STATES) {
    for (const to of B2_STATES) {
      const expected = B2_MOVES.includes(`${from} -> ${to}`);
      assert.equal(isMove(from, to), expected, `${from} -> ${to}`);
      if (expected) allowed += 1;
    }
  }
  assert.equal(allowed, 17);
});

test('a failed undo never moves straight to reverted, and the end states go nowhere', () => {
  assert.equal(isMove('revoke_failed', 'reverted'), false);
  assert.equal(isMove('executed', 'reverted'), false);
  for (const end of ['blocked', 'declined', 'expired', 'failed']) {
    for (const to of B2_STATES) assert.equal(isMove(end, to), false, `${end} -> ${to}`);
  }
});

test('isMove refuses names outside the list and values that are not strings', () => {
  for (const [from, to] of [
    ['received', 'bogus'],
    ['bogus', 'pending'],
    ['Received', 'pending'],
    ['received ', 'pending'],
    [undefined, 'pending'],
    ['received', null],
    [1, 2],
    [{ toString: () => 'received' }, 'pending'],
    [['received'], 'pending'],
  ] as const) {
    assert.equal(isMove(from, to), false, `${String(from)} -> ${String(to)}`);
  }
});
