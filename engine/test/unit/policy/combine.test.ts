// combine(): strictest wins, and the kill switch input fails toward a
// person.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { combine } from '../../../src/policy/combine.ts';
import type { Outcome, Tier } from '../../../src/policy/types.ts';

const TIERS: readonly Tier[] = ['auto_approve', 'escalation', 'blocked'];
const RANK: Record<Tier, number> = { auto_approve: 0, escalation: 1, blocked: 2 };

function outcome(tier: Tier, rule = `rule_${tier}`): Outcome {
  return { tier, rule };
}

test('for every pair of tiers, in both orders, the stricter wins', () => {
  for (const first of TIERS) {
    for (const second of TIERS) {
      const expected = RANK[first] >= RANK[second] ? first : second;
      assert.deepEqual(
        combine([outcome(first), outcome(second)], false),
        outcome(expected),
        `${first} then ${second}`,
      );
    }
  }
});

test('blocked wins from any position in a longer list', () => {
  for (let position = 0; position < 4; position += 1) {
    const list = [
      outcome('auto_approve'),
      outcome('escalation'),
      outcome('auto_approve'),
      outcome('escalation'),
    ];
    list[position] = outcome('blocked', 'the_block');
    assert.deepEqual(combine(list, false), outcome('blocked', 'the_block'));
  }
});

test('on a tie the first outcome names the rule', () => {
  assert.deepEqual(
    combine([outcome('blocked', 'first'), outcome('blocked', 'second')], false),
    outcome('blocked', 'first'),
  );
  assert.deepEqual(
    combine([outcome('escalation', 'first'), outcome('escalation', 'second')], false),
    outcome('escalation', 'first'),
  );
});

test('an empty list is blocked', () => {
  assert.deepEqual(combine([], false), { tier: 'blocked', rule: 'blocked_no_outcome' });
});

test('a tier it does not know is blocked, wherever it sits', () => {
  const odd = { tier: 'manager_approval', rule: 'odd' } as unknown as Outcome;
  const expected = { tier: 'blocked', rule: 'blocked_unknown_tier' };
  assert.deepEqual(combine([odd], false), expected);
  assert.deepEqual(combine([outcome('auto_approve'), odd], false), expected);
  assert.deepEqual(combine([odd, outcome('escalation')], false), expected);
});

test('paused turns auto_approve into escalation and names the rule', () => {
  assert.deepEqual(combine([outcome('auto_approve')], true), {
    tier: 'escalation',
    rule: 'escalated_auto_approvals_paused',
  });
});

test('paused leaves escalation and blocked as they are', () => {
  assert.deepEqual(combine([outcome('escalation')], true), outcome('escalation'));
  assert.deepEqual(combine([outcome('blocked')], true), outcome('blocked'));
  assert.deepEqual(
    combine([outcome('auto_approve'), outcome('blocked')], true),
    outcome('blocked'),
  );
});

test('a paused state that is missing or unreadable is read as paused', () => {
  for (const paused of [undefined, null, 'false', 0, '', {}, [], Number.NaN]) {
    assert.equal(
      combine([outcome('auto_approve')], paused).tier,
      'escalation',
      `paused given as ${String(paused)}`,
    );
  }
});

test('only the exact value false lets an auto_approve through', () => {
  assert.deepEqual(combine([outcome('auto_approve')], false), outcome('auto_approve'));
});
