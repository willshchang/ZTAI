// The registry: every request type runs inside the base rules, and there is
// no way around them.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RegistryError, createRegistry } from '../../../src/policy/registry.ts';
import type { TypeOutcome, TypePolicy } from '../../../src/policy/types.ts';
import {
  FIXTURE_POLICIES,
  NOT_PAUSED,
  REGISTRY,
  checkBaseRules,
  facts,
  request,
} from './fixtures.ts';
import type { TypeSample } from './fixtures.ts';

function sample(): TypeSample {
  return {
    requester: 'p-fin-1',
    action: 'add_group_member',
    params: { group: 'finance-reports', user: 'p-intern', team: 'finance' },
  };
}

function policy(type: string, answer: unknown): TypePolicy {
  return { type, fallback: 'tenant_owner', decide: () => answer as TypeOutcome };
}

test('every registered type keeps the base rules', () => {
  const checked = checkBaseRules(REGISTRY, facts(), sample);
  assert.equal(checked, FIXTURE_POLICIES.length);
  assert.ok(checked > 0);
});

test('the check fails on a registry that skips the base rules', () => {
  // A stand-in that hands the type policy's answer straight back.
  const bare = {
    types: () => ['always_auto'],
    evaluate: () => ({
      tier: 'auto_approve' as const,
      rule: 'always_auto_rule',
      fired: ['always_auto_rule'],
      route: 'team' as const,
      team: 'finance',
      entitled: ['p-fin-1', 'p-fin-2'],
      removals: [],
      friction: [],
    }),
    mayDecide: () => ({ allowed: true as const }),
  };
  assert.throws(() => checkBaseRules(bare, facts(), sample), assert.AssertionError);
});

test('a type that always says auto_approve still can not get past a base check', () => {
  const registry = createRegistry([
    policy('always_auto', { tier: 'auto_approve', rule: 'always_auto_rule', team: 'finance' }),
  ]);
  const ask = (changes: Parameters<typeof request>[0]) =>
    registry.evaluate(request({ type: 'always_auto', ...changes }), facts(), NOT_PAUSED);

  assert.equal(ask({}).tier, 'auto_approve');
  assert.equal(ask({ requester: { kind: 'person', id: 'p-stranger' } }).tier, 'blocked');
  assert.equal(ask({ requester: { kind: 'agent', id: 'a-orphan' } }).tier, 'blocked');
  assert.equal(ask({ requester: { kind: 'agent', id: 'a-jml' } }).tier, 'blocked');
  assert.equal(ask({ on_behalf_of: 'p-fin-1' }).tier, 'blocked');
  assert.equal(ask({ requester: { kind: 'person', id: 'p-fin-1' } }).entitled.includes('p-fin-1'), false);
});

test('the type policy does not run when a base check has fired', () => {
  let calls = 0;
  const registry = createRegistry([
    {
      type: 'counted',
      fallback: 'tenant_owner',
      decide: (): TypeOutcome => {
        calls += 1;
        return { tier: 'auto_approve', rule: 'counted_rule', team: 'finance' };
      },
    },
  ]);
  registry.evaluate(
    request({ type: 'counted', requester: { kind: 'person', id: 'p-stranger' } }),
    facts(),
    NOT_PAUSED,
  );
  registry.evaluate(request({ type: 'counted', on_behalf_of: 'p-fin-1' }), facts(), NOT_PAUSED);
  assert.equal(calls, 0);
  registry.evaluate(request({ type: 'counted' }), facts(), NOT_PAUSED);
  assert.equal(calls, 1);
});

test('a type policy answer that can not be read is blocked', () => {
  const answers: readonly unknown[] = [
    undefined,
    null,
    'auto_approve',
    {},
    { tier: 'auto_approve', rule: 'some_rule' },
    { tier: 'escalation', rule: 'some_rule' },
    { tier: 'manager_approval', rule: 'some_rule', team: 'finance' },
    { tier: 'auto_approve', rule: 'Some Rule', team: 'finance' },
    { tier: 'auto_approve', rule: 'a@b', team: 'finance' },
    { tier: 'auto_approve', team: 'finance' },
    { tier: 'auto_approve', rule: 'some_rule', team: 'Finance' },
    { tier: 'auto_approve', rule: 'some_rule', team: 7 },
    { tier: 'blocked', rule: 'some_rule', team: 7 },
    { tier: 'auto_approve', rule: 'some_rule', team: 'finance', subjects: 'p-fin-1' },
    { tier: 'auto_approve', rule: 'some_rule', team: 'finance', subjects: [7] },
    { tier: 'auto_approve', rule: 'some_rule', team: 'finance', subjects: ['has space'] },
    // A function that carries the right fields is still not an answer.
    Object.assign(() => undefined, { tier: 'auto_approve', rule: 'some_rule', team: 'finance' }),
  ];
  for (const answer of answers) {
    const registry = createRegistry([policy('odd', answer)]);
    const result = registry.evaluate(request({ type: 'odd' }), facts(), NOT_PAUSED);
    assert.equal(result.tier, 'blocked', JSON.stringify(answer));
    assert.equal(result.rule, 'blocked_invalid_type_outcome', JSON.stringify(answer));
    assert.deepEqual(result.entitled, []);
    assert.equal(
      registry.mayDecide(request({ type: 'odd' }), { kind: 'person', id: 'p-fin-1' }, facts()).allowed,
      false,
    );
  }
});

test('a duplicate type is refused', () => {
  const one = policy('same_name', { tier: 'blocked', rule: 'no' });
  assert.throws(() => createRegistry([one, one]), RegistryError);
});

test('a badly named type is refused', () => {
  for (const type of ['', 'Access', 'two words', 'a-b', '__proto__', '9lives']) {
    assert.throws(
      () => createRegistry([policy(type, { tier: 'blocked', rule: 'no' })]),
      RegistryError,
      type,
    );
  }
});

test('a type with an unknown fallback or no decide function is refused', () => {
  const noFallback = { type: 'some_type', decide: () => ({ tier: 'blocked', rule: 'no' }) };
  assert.throws(() => createRegistry([noFallback as unknown as TypePolicy]), RegistryError);
  const oddFallback = { ...noFallback, fallback: 'everyone' };
  assert.throws(() => createRegistry([oddFallback as unknown as TypePolicy]), RegistryError);
  const noDecide = { type: 'some_type', fallback: 'tenant_owner' };
  assert.throws(() => createRegistry([noDecide as unknown as TypePolicy]), RegistryError);
});

test('the registry hands out three functions and no type policy', () => {
  assert.ok(Object.isFrozen(REGISTRY));
  assert.deepEqual(Object.keys(REGISTRY).sort(), ['evaluate', 'mayDecide', 'types']);
  assert.deepEqual(REGISTRY.types(), ['finance_access', 'standard_access', 'any_team', 'always_blocked']);
  assert.ok(Object.isFrozen(REGISTRY.types()));
  for (const value of Object.values(REGISTRY)) assert.equal(typeof value, 'function');
});

test('changing a policy object after it is registered changes nothing', () => {
  const mine = {
    type: 'mine',
    fallback: 'tenant_owner' as const,
    decide: (): TypeOutcome => ({ tier: 'escalation', rule: 'mine_rule', team: 'finance' }),
  };
  const registry = createRegistry([mine]);
  mine.decide = (): TypeOutcome => ({ tier: 'auto_approve', rule: 'swapped', team: 'finance' });
  mine.type = 'renamed';
  const result = registry.evaluate(request({ type: 'mine' }), facts(), NOT_PAUSED);
  assert.equal(result.tier, 'escalation');
  assert.equal(result.rule, 'mine_rule');
  assert.deepEqual(registry.types(), ['mine']);
});

test('an empty registry blocks every type', () => {
  const registry = createRegistry([]);
  const result = registry.evaluate(request(), facts(), NOT_PAUSED);
  assert.equal(result.tier, 'blocked');
  assert.equal(result.rule, 'blocked_unknown_type');
});
