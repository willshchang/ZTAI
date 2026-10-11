// The registry: every request type runs inside the base rules, and there is
// no way around them.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RegistryError, createRegistry } from '../../../src/policy/registry.ts';
import type { TypeOutcome, TypePolicy } from '../../../src/policy/types.ts';
import {
  LINES,
  FIXTURE_POLICIES,
  NOT_PAUSED,
  REGISTRY,
  checkBaseRules,
  facts,
  request,
  typePolicy,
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
  return typePolicy(type, () => answer as TypeOutcome);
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
      notice: 'This request was approved by policy.',
      fired: ['always_auto_rule'],
      route: 'team' as const,
      team: 'finance',
      entitled: ['p-fin-1', 'p-fin-2'],
      blast_radius: [...LINES],
      removals: [],
      friction: [],
    }),
    mayDecide: () => ({ allowed: true as const }),
  };
  assert.throws(() => checkBaseRules(bare, facts(), sample), assert.AssertionError);
});

test('a type that always says auto_approve still can not get past a base check', () => {
  const registry = createRegistry([
    policy('always_auto', { tier: 'auto_approve', rule: 'always_auto_rule', team: 'finance', blast_radius: LINES }),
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
    typePolicy('counted', (): TypeOutcome => {
      calls += 1;
      return { tier: 'auto_approve', rule: 'counted_rule', team: 'finance', blast_radius: LINES };
    }),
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
    { tier: 'auto_approve', rule: 'some_rule', blast_radius: LINES },
    { tier: 'escalation', rule: 'some_rule', blast_radius: LINES },
    { tier: 'manager_approval', rule: 'some_rule', team: 'finance', blast_radius: LINES },
    { tier: 'auto_approve', rule: 'Some Rule', team: 'finance', blast_radius: LINES },
    { tier: 'auto_approve', rule: 'a@b', team: 'finance', blast_radius: LINES },
    { tier: 'auto_approve', team: 'finance', blast_radius: LINES },
    { tier: 'auto_approve', rule: 'some_rule', team: 'Finance', blast_radius: LINES },
    { tier: 'auto_approve', rule: 'some_rule', team: 7, blast_radius: LINES },
    { tier: 'blocked', rule: 'some_rule', team: 7 },
    { tier: 'auto_approve', rule: 'some_rule', team: 'finance', blast_radius: LINES, subjects: 'p-fin-1' },
    { tier: 'auto_approve', rule: 'some_rule', team: 'finance', blast_radius: LINES, subjects: [7] },
    { tier: 'auto_approve', rule: 'some_rule', team: 'finance', blast_radius: LINES, subjects: ['has space'] },
    // A name only the base rules may use.
    { tier: 'escalation', rule: 'escalated_auto_approvals_paused', team: 'finance', blast_radius: LINES },
    { tier: 'escalation', rule: 'escalated_fallback_no_eligible_decider', team: 'finance', blast_radius: LINES },
    { tier: 'blocked', rule: 'blocked_unknown_requester' },
    { tier: 'blocked', rule: 'blocked_no_outcome' },
    // A function that carries the right fields is still not an answer.
    Object.assign(() => undefined, { tier: 'auto_approve', rule: 'some_rule', team: 'finance', blast_radius: LINES }),
  ];
  for (const answer of answers) {
    const registry = createRegistry([policy('odd', answer)]);
    const result = registry.evaluate(request({ type: 'odd' }), facts(), NOT_PAUSED);
    assert.equal(result.tier, 'blocked', JSON.stringify(answer));
    assert.equal(result.rule, 'blocked_invalid_type_outcome', JSON.stringify(answer));
    assert.deepEqual(result.entitled, []);
    // The notice says "It has been reported", so it must be flagged.
    assert.match(result.notice, /It has been reported\.$/);
    assert.deepEqual(result.friction, [{ blocked_on: 'other', code: 'invalid_type_outcome' }]);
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

test('a type with an unknown fallback or no create function is refused', () => {
  const create = () => ({ decide: () => ({ tier: 'blocked', rule: 'no' }) });
  const noFallback = { type: 'some_type', create };
  assert.throws(() => createRegistry([noFallback as unknown as TypePolicy]), RegistryError);
  const oddFallback = { ...noFallback, fallback: 'everyone' };
  assert.throws(() => createRegistry([oddFallback as unknown as TypePolicy]), RegistryError);
  const noCreate = { type: 'some_type', fallback: 'tenant_owner' };
  assert.throws(() => createRegistry([noCreate as unknown as TypePolicy]), RegistryError);
  // The old shape, a decide function with no create, is refused too.
  const oldShape = { ...noCreate, decide: () => ({ tier: 'blocked', rule: 'no' }) };
  assert.throws(() => createRegistry([oldShape as unknown as TypePolicy]), RegistryError);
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
    create: () => ({
      decide: (): TypeOutcome => ({ tier: 'escalation', rule: 'mine_rule', team: 'finance', blast_radius: LINES }),
    }),
  };
  const registry = createRegistry([mine]);
  mine.create = () => ({
    decide: (): TypeOutcome => ({ tier: 'auto_approve', rule: 'swapped', team: 'finance', blast_radius: LINES }),
  });
  mine.type = 'renamed';
  const result = registry.evaluate(request({ type: 'mine' }), facts(), NOT_PAUSED);
  assert.equal(result.tier, 'escalation');
  assert.equal(result.rule, 'mine_rule');
  assert.deepEqual(registry.types(), ['mine']);
});

test('a type policy can not swap the facts the base rules read', () => {
  const given = facts();
  let seen: unknown;
  const registry = createRegistry([
    typePolicy('swapper', (_input, view): TypeOutcome => {
      seen = view;
      try {
        // A directory that knows nobody, so no removal would apply.
        (view as { directory: unknown }).directory = facts({}).directory;
      } catch {
        // Frozen: the write is refused.
      }
      return { tier: 'escalation', rule: 'swapper_rule', team: 'finance', blast_radius: LINES };
    }),
  ]);
  const asked = request({ type: 'swapper', requester: { kind: 'person', id: 'p-fin-1' } });
  const result = registry.evaluate(asked, given, NOT_PAUSED);
  assert.notEqual(seen, given);
  assert.ok(Object.isFrozen(seen));
  assert.deepEqual(result.entitled, ['p-fin-2']);
  assert.equal(registry.mayDecide(asked, { kind: 'person', id: 'p-fin-1' }, given).allowed, false);
});

test('a type policy written as an object with its own data still works', () => {
  const stateful = {
    type: 'with_this',
    fallback: 'tenant_owner' as const,
    team: 'finance',
    create() {
      const { team } = this;
      return {
        decide: (): TypeOutcome => ({ tier: 'escalation', rule: 'with_this_rule', team, blast_radius: LINES }),
      };
    },
  };
  const registry = createRegistry([stateful]);
  const result = registry.evaluate(request({ type: 'with_this' }), facts(), NOT_PAUSED);
  assert.equal(result.rule, 'with_this_rule');
  assert.deepEqual(result.entitled, ['p-fin-1', 'p-fin-2']);
});

test('an empty registry blocks every type', () => {
  const registry = createRegistry([]);
  const result = registry.evaluate(request(), facts(), NOT_PAUSED);
  assert.equal(result.tier, 'blocked');
  assert.equal(result.rule, 'blocked_unknown_type');
});
