// Read once. Anything policy checks and then uses is read a single time,
// into a copy, so a value can't say one thing when it is checked and
// another when it is used.
//
// The bug this guards against: the registry read the request's type to pick
// the type policy, and the base rules read it again. A request built as a
// Proxy answered differently each time, so an agent was checked against one
// type and judged by the policy of another.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { AgentFact, Directory } from '../../../src/directory/types.ts';
import { createStaticDirectory } from '../../../src/directory/static.ts';
import { evaluateWithBase, mayDecideWithBase, toPolicyInput } from '../../../src/policy/base.ts';
import { combine } from '../../../src/policy/combine.ts';
import { createRegistry } from '../../../src/policy/registry.ts';
import type { Facts, Outcome, TypeOutcome } from '../../../src/policy/types.ts';
import { loadPolicyCommit } from '../../../src/policy/version.ts';
import type { Request } from '../../../src/request/types.ts';
import {
  LINES,
  ANY_TEAM,
  BASE_DATA,
  NOT_PAUSED,
  REGISTRY,
  facts,
  looseDirectory,
  request,
  typePolicy,
} from './fixtures.ts';

const DECIDER = { kind: 'person', id: 'p-admin' } as const;

// A request whose type answers with the next value from the list each time
// it is read. It also counts every read of every field.
function shifting(base: Request, types: readonly string[]): { asked: unknown; reads: Map<string, number> } {
  const reads = new Map<string, number>();
  const count = (key: string | symbol): number => {
    const seen = reads.get(String(key)) ?? 0;
    reads.set(String(key), seen + 1);
    return seen;
  };
  const typeAt = (seen: number): string => types[Math.min(seen, types.length - 1)] ?? '';
  const asked = new Proxy(
    { ...base },
    {
      getOwnPropertyDescriptor(target, key) {
        const seen = count(key);
        const real = Reflect.getOwnPropertyDescriptor(target, key);
        if (key !== 'type' || real === undefined) return real;
        return { ...real, value: typeAt(seen) };
      },
      get(target, key, receiver) {
        const seen = count(key);
        return key === 'type' ? typeAt(seen) : Reflect.get(target, key, receiver);
      },
    },
  );
  return { asked, reads };
}

// The agent may ask for standard_access only. any_team with this params is
// an auto-approval, for anyone allowed to ask for it.
const NARROW: Request = request({
  requester: { kind: 'agent', id: 'a-narrow' },
  type: 'standard_access',
  params: { team: 'it', tier: 'auto_approve' },
});
const PERSON: Request = request({ type: 'standard_access', params: { team: 'it', tier: 'auto_approve' } });

test('the fixtures behind these tests: what each type gives when asked plainly', () => {
  assert.equal(
    REGISTRY.evaluate({ ...NARROW, type: 'any_team' }, facts(), NOT_PAUSED).rule,
    'blocked_type_not_allowed_for_agent',
  );
  assert.equal(REGISTRY.evaluate(NARROW, facts(), NOT_PAUSED).tier, 'auto_approve');
  assert.equal(REGISTRY.evaluate({ ...PERSON, type: 'any_team' }, facts(), NOT_PAUSED).tier, 'auto_approve');
  assert.equal(REGISTRY.evaluate({ ...PERSON, type: 'made_up' }, facts(), NOT_PAUSED).rule, 'blocked_unknown_type');
});

test('evaluate: a type that changes between reads is read once, and the first answer stands', () => {
  // Every order of two answers, for an agent and for a person.
  const orders: readonly (readonly [Request, readonly string[]])[] = [
    // The reported case: pick the any_team policy, then pass the agent's
    // allowed-types check as standard_access.
    [NARROW, ['any_team', 'standard_access']],
    [NARROW, ['standard_access', 'any_team']],
    [NARROW, ['any_team', 'standard_access', 'any_team', 'standard_access']],
    // The reported case: an auto-approval under a type that does not exist.
    [PERSON, ['any_team', 'made_up']],
    [PERSON, ['made_up', 'any_team']],
    [PERSON, ['standard_access', 'made_up', 'standard_access']],
    [PERSON, ['made_up', 'standard_access', 'made_up']],
  ];
  for (const [base, types] of orders) {
    const { asked, reads } = shifting(base, types);
    const result = REGISTRY.evaluate(asked, facts(), NOT_PAUSED);
    const plain = REGISTRY.evaluate({ ...base, type: types[0] ?? '' }, facts(), NOT_PAUSED);
    assert.deepEqual(result, plain, types.join(' then '));
    assert.equal(reads.get('type'), 1, types.join(' then '));
  }
});

test('evaluate: the first reported case, an agent judged by the policy of another type, is blocked', () => {
  const agent = shifting(NARROW, ['any_team', 'standard_access']);
  const first = REGISTRY.evaluate(agent.asked, facts(), NOT_PAUSED);
  assert.equal(first.tier, 'blocked');
  assert.equal(first.rule, 'blocked_type_not_allowed_for_agent');
  assert.deepEqual(first.entitled, []);
  assert.equal(agent.reads.get('type'), 1);
});

test('the second reported case: a policy is never run for a type other than the one it was picked for', () => {
  // A result does not carry the type, so the type policy itself reports
  // which type it was asked to judge. Before the fix the policy registered
  // as real_type was picked on the first read and then handed a request
  // whose type read made_up: an approval under a type that does not exist.
  const judged: string[] = [];
  const registry = createRegistry([
    typePolicy('real_type', (input): TypeOutcome => {
      judged.push(input.type);
      return { tier: 'auto_approve', rule: 'real_type_auto', team: 'it', blast_radius: LINES };
    }),
  ]);
  const orders = [
    ['real_type', 'made_up'],
    ['real_type', 'made_up', 'real_type'],
    ['real_type', 'any_team'],
  ];
  for (const types of orders) {
    const forEvaluate = shifting(PERSON, types);
    const result = registry.evaluate(forEvaluate.asked, facts(), NOT_PAUSED);
    assert.equal(result.rule, 'real_type_auto');
    assert.equal(forEvaluate.reads.get('type'), 1);

    const forDecide = shifting(PERSON, types);
    registry.mayDecide(forDecide.asked, DECIDER, facts());
    assert.equal(forDecide.reads.get('type'), 1);
  }
  assert.equal(judged.length, orders.length * 2);
  assert.deepEqual([...new Set(judged)], ['real_type']);

  // The other way round: read as made_up, so no policy runs at all.
  const before = judged.length;
  const unknown = shifting(PERSON, ['made_up', 'real_type']);
  assert.equal(registry.evaluate(unknown.asked, facts(), NOT_PAUSED).rule, 'blocked_unknown_type');
  assert.equal(registry.mayDecide(shifting(PERSON, ['made_up', 'real_type']).asked, DECIDER, facts()).allowed, false);
  assert.equal(judged.length, before);
});

test('the requester and params are read once too, field by field', () => {
  const reads = new Map<string, number>();
  const counting = <T extends object>(name: string, target: T): T =>
    new Proxy(target, {
      getOwnPropertyDescriptor(inner, key) {
        const label = `${name}.${String(key)}`;
        reads.set(label, (reads.get(label) ?? 0) + 1);
        return Reflect.getOwnPropertyDescriptor(inner, key);
      },
    });
  const asked = {
    ...request(),
    requester: counting('requester', { kind: 'person', id: 'p-intern' }),
    params: counting('params', { group: 'finance-reports', user: 'p-fin-1' }),
  };
  const result = REGISTRY.evaluate(asked, facts(), NOT_PAUSED);
  assert.equal(result.rule, 'finance_group_needs_finance');
  assert.deepEqual(result.entitled, ['p-fin-2']);
  assert.deepEqual([...reads.entries()].sort(), [
    ['params.group', 1],
    ['params.user', 1],
    ['requester.id', 1],
    ['requester.kind', 1],
  ]);
});

test('mayDecide: a type that changes between reads is read once, and the first answer stands', () => {
  const orders: readonly (readonly [Request, readonly string[]])[] = [
    [NARROW, ['any_team', 'standard_access']],
    [NARROW, ['standard_access', 'any_team']],
    [PERSON, ['any_team', 'made_up']],
    [PERSON, ['made_up', 'any_team']],
    [PERSON, ['finance_access', 'any_team', 'finance_access']],
  ];
  for (const [base, types] of orders) {
    for (const id of ['p-admin', 'p-it-1', 'p-fin-1', 'p-owner']) {
      const { asked, reads } = shifting(base, types);
      const result = REGISTRY.mayDecide(asked, { kind: 'person', id }, facts());
      const plain = REGISTRY.mayDecide({ ...base, type: types[0] ?? '' }, { kind: 'person', id }, facts());
      assert.deepEqual(result, plain, `${types.join(' then ')} for ${id}`);
      assert.equal(reads.get('type'), 1);
    }
  }
  // The reported case, seen directly: nobody may decide what is blocked.
  const agent = shifting(NARROW, ['any_team', 'standard_access']);
  assert.equal(REGISTRY.mayDecide(agent.asked, DECIDER, facts()).allowed, false);
});

test('every field of a request is read at most once', () => {
  const base = request({ requester: { kind: 'agent', id: 'a-jml' }, on_behalf_of: 'p-it-1' });
  for (const run of [
    (asked: unknown) => REGISTRY.evaluate(asked, facts(), NOT_PAUSED),
    (asked: unknown) => REGISTRY.mayDecide(asked, { kind: 'person', id: 'p-fin-1' }, facts()),
  ]) {
    const { asked, reads } = shifting(base, ['finance_access']);
    run(asked);
    assert.deepEqual(
      [...reads.entries()].sort(),
      [
        ['action', 1],
        ['on_behalf_of', 1],
        ['params', 1],
        ['requester', 1],
        ['type', 1],
      ],
    );
  }
});

test('the base rules take the copy, not the request, and refuse a policy for another type', () => {
  const input = toPolicyInput(request({ type: 'standard_access', params: { team: 'it', tier: 'auto_approve' } }));
  assert.ok(input !== undefined);
  // ANY_TEAM would auto-approve; it is not the policy for this input's type.
  const result = evaluateWithBase(ANY_TEAM, input, facts(), false);
  assert.equal(result.tier, 'blocked');
  assert.equal(result.rule, 'blocked_unknown_type');
  assert.equal(mayDecideWithBase(ANY_TEAM, input, DECIDER, facts()).allowed, false);
  // With the matching type it is used.
  const matching = toPolicyInput(request({ type: 'any_team', params: { team: 'it', tier: 'auto_approve' } }));
  assert.equal(evaluateWithBase(ANY_TEAM, matching, facts(), false).tier, 'auto_approve');
  assert.equal(evaluateWithBase(ANY_TEAM, undefined, facts(), false).rule, 'blocked_invalid_request');
});

// A directory that counts what it is asked, and can change an answer after
// the first time.
function counting(change?: (method: string, key: string, seen: number, answer: unknown) => unknown): {
  given: Facts;
  asks: Map<string, number>;
} {
  const real = looseDirectory(BASE_DATA);
  const asks = new Map<string, number>();
  const answer = <T>(method: string, key: string, value: T): T => {
    const seen = asks.get(`${method}:${key}`) ?? 0;
    asks.set(`${method}:${key}`, seen + 1);
    return change === undefined ? value : (change(method, key, seen, value) as T);
  };
  const directory: Directory = {
    person: (id) => answer('person', id, real.person(id)),
    agent: (id) => answer('agent', id, real.agent(id)),
    teamMembers: (team) => answer('team', team, real.teamMembers(team)),
    tenantOwners: () => answer('owners', '', real.tenantOwners()),
  };
  return { given: { directory }, asks };
}

test('the directory is asked about each id at most once in one evaluation', () => {
  const asked: readonly Partial<Request>[] = [
    {},
    { requester: { kind: 'agent', id: 'a-jml' }, on_behalf_of: 'p-it-1' },
    { requester: { kind: 'agent', id: 'a-jml' }, type: 'any_team', params: { team: 'it' } },
    { type: 'any_team', params: { team: 'empty' } },
    { requester: { kind: 'person', id: 'p-fin-1' }, params: { group: 'g', user: 'p-fin-2' } },
  ];
  for (const changes of asked) {
    const forEvaluate = counting();
    REGISTRY.evaluate(request(changes), forEvaluate.given, NOT_PAUSED);
    assert.ok(forEvaluate.asks.size > 0);
    for (const [key, times] of forEvaluate.asks) assert.equal(times, 1, `evaluate asked ${key} ${times} times`);

    const forDecide = counting();
    REGISTRY.mayDecide(request(changes), { kind: 'person', id: 'p-it-1' }, forDecide.given);
    assert.ok(forDecide.asks.size > 0);
    for (const [key, times] of forDecide.asks) assert.equal(times, 1, `mayDecide asked ${key} ${times} times`);
  }
});

test("an agent's owner can not change between the check and the removal", () => {
  // The first answer names the real owner. Any later answer names someone
  // else, which would leave the real owner on the list.
  const flip = (method: string, key: string, seen: number, answer: unknown): unknown =>
    method === 'agent' && key === 'a-jml' && seen > 0
      ? { ...(answer as AgentFact), owner: 'p-admin' }
      : answer;
  const asked = request({ requester: { kind: 'agent', id: 'a-jml' }, type: 'any_team', params: { team: 'it' } });
  const result = REGISTRY.evaluate(asked, counting(flip).given, NOT_PAUSED);
  assert.deepEqual(result.entitled, ['p-admin']);
  assert.deepEqual(result.removals, [
    { id: 'p-it-1', from: 'team', reason: 'agent_owner_cannot_decide_own_agent' },
  ]);
  assert.equal(
    REGISTRY.mayDecide(asked, { kind: 'person', id: 'p-it-1' }, counting(flip).given).allowed,
    false,
  );
});

test('a directory answer is copied: changing it afterwards changes nothing', () => {
  const allowed = ['standard_access'];
  const narrow: AgentFact = { id: 'a-narrow', owner: 'p-it-1', allowed_types: allowed, pending_cap: 1 };
  const real = looseDirectory(BASE_DATA);
  const roles = ['intern'];
  const directory: Directory = {
    ...real,
    agent: (id) => (id === 'a-narrow' ? narrow : real.agent(id)),
    person: (id) => (id === 'p-intern' ? { id, roles, pending_cap: 3 } : real.person(id)),
  };
  const registry = createRegistry([
    typePolicy('widen', (_input, view): TypeOutcome => {
      // The same for a person's roles.
      const intern = view.directory.person('p-intern');
      assert.deepEqual(intern, { id: 'p-intern', roles: ['intern'], pending_cap: 3 });
      assert.ok(Object.isFrozen(intern));
      assert.ok(Object.isFrozen(intern?.roles));
      assert.notEqual(intern?.roles, roles);
      // A type policy that tries to widen the agent's list through the
      // answer it was handed.
      const seen = view.directory.agent('a-narrow');
      assert.ok(Object.isFrozen(seen));
      assert.ok(Object.isFrozen(seen?.allowed_types));
      assert.notEqual(seen?.allowed_types, allowed);
      return { tier: 'escalation', rule: 'widen_rule', team: 'finance', blast_radius: LINES };
    }),
  ]);
  const result = registry.evaluate(request({ type: 'widen' }), { directory }, NOT_PAUSED);
  assert.equal(result.rule, 'widen_rule');
  assert.deepEqual(allowed, ['standard_access']);
});

test('the facts object and the directory methods are read once', () => {
  const real = looseDirectory(BASE_DATA);
  const empty = looseDirectory({});
  let reads = 0;
  const given = {
    get directory(): Directory {
      reads += 1;
      // Anyone reading a second time would get a directory that knows nobody.
      return reads === 1 ? real : empty;
    },
  };
  const result = REGISTRY.evaluate(request({ requester: { kind: 'person', id: 'p-fin-1' } }), given, NOT_PAUSED);
  assert.equal(reads, 1);
  assert.deepEqual(result.entitled, ['p-fin-2']);

  let methodReads = 0;
  const swapping = {
    directory: {
      ...real,
      get person() {
        methodReads += 1;
        return methodReads === 1 ? real.person : empty.person;
      },
    },
  };
  const again = REGISTRY.evaluate(request({ requester: { kind: 'person', id: 'p-fin-1' } }), swapping, NOT_PAUSED);
  assert.equal(methodReads, 1);
  assert.deepEqual(again.entitled, ['p-fin-2']);
});

test('a decider is read once', () => {
  const reads = new Map<string, number>();
  const decider = new Proxy(
    { kind: 'person', id: 'p-fin-1' },
    {
      getOwnPropertyDescriptor(target, key) {
        const seen = reads.get(String(key)) ?? 0;
        reads.set(String(key), seen + 1);
        const real = Reflect.getOwnPropertyDescriptor(target, key);
        // A second read of the id would name the requester's teammate.
        return key === 'id' && seen > 0 && real !== undefined ? { ...real, value: 'p-intern' } : real;
      },
    },
  );
  assert.deepEqual(REGISTRY.mayDecide(request(), decider, facts()), { allowed: true });
  assert.deepEqual([...reads.entries()].sort(), [
    ['id', 1],
    ['kind', 1],
  ]);
});

test("a type policy's answer is read once, and its subjects list is copied before it is checked", () => {
  const reads = new Map<string, number>();
  const counted = <T>(key: string, value: T): T => {
    reads.set(key, (reads.get(key) ?? 0) + 1);
    return value;
  };
  // An array that passes a check and then hands out something else.
  let walks = 0;
  const shifty = new Proxy(['p-fin-1'], {
    get(target, key, receiver) {
      if (key === Symbol.iterator) {
        walks += 1;
        const list = walks === 1 ? ['p-fin-1'] : ['p-fin-2'];
        return list[Symbol.iterator].bind(list);
      }
      return Reflect.get(target, key, receiver);
    },
  });
  const registry = createRegistry([
    typePolicy('counted_answer', () => ({
      get tier() { return counted('tier', 'escalation' as const); },
      get rule() { return counted('rule', 'counted_rule'); },
      get team() { return counted('team', 'finance'); },
      get subjects() { return counted('subjects', shifty); },
      get blast_radius() { return counted('blast_radius', LINES); },
      get friction() { return counted('friction', []); },
    })),
  ]);
  const result = registry.evaluate(request({ type: 'counted_answer' }), facts(), NOT_PAUSED);
  assert.deepEqual([...reads.entries()].sort(), [
    ['blast_radius', 1],
    ['friction', 1],
    ['rule', 1],
    ['subjects', 1],
    ['team', 1],
    ['tier', 1],
  ]);
  assert.equal(walks, 1);
  assert.deepEqual(result.entitled, ['p-fin-2']);
  assert.deepEqual(result.removals, [{ id: 'p-fin-1', from: 'team', reason: 'subject_cannot_decide' }]);
});

test('combine reads each outcome once', () => {
  let reads = 0;
  const shifty = {
    get tier() {
      reads += 1;
      // Ranked as blocked on the first read; a second read would hand back
      // an approval.
      return reads === 1 ? 'blocked' : 'auto_approve';
    },
    rule: 'shifty_rule',
  } as unknown as Outcome;
  assert.deepEqual(combine([shifty], false), { tier: 'blocked', rule: 'shifty_rule' });
  assert.equal(reads, 1);
});

test('the engine state is read once', () => {
  let reads = 0;
  const state = new Proxy(
    { auto_approvals_paused: true },
    {
      getOwnPropertyDescriptor(target, key) {
        reads += 1;
        const real = Reflect.getOwnPropertyDescriptor(target, key);
        return reads > 1 && real !== undefined ? { ...real, value: false } : real;
      },
    },
  );
  const result = REGISTRY.evaluate(request({ type: 'standard_access' }), facts(), state);
  assert.equal(result.rule, 'escalated_auto_approvals_paused');
  assert.equal(reads, 1);
});

test('the policy commit variable is read once, with one look', () => {
  const commit = '0123456789abcdef0123456789abcdef01234567';
  let looks = 0;
  let gets = 0;
  const variables = new Proxy(
    { ZTAI_POLICY_COMMIT: commit },
    {
      getOwnPropertyDescriptor(target, key) {
        looks += 1;
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
      get(target, key, receiver) {
        gets += 1;
        return Reflect.get(target, key, receiver);
      },
    },
  );
  assert.equal(loadPolicyCommit(variables), commit);
  assert.equal(looks, 1);
  assert.equal(gets, 0);
});

test('the static directory reads each field of its data once and keeps what it checked', () => {
  const reads = new Map<string, number>();
  const counted = <T>(key: string, first: T, later: T): T => {
    const seen = reads.get(key) ?? 0;
    reads.set(key, seen + 1);
    return seen === 0 ? first : later;
  };
  const directory = createStaticDirectory({
    people: [
      {
        get id() { return counted('person.id', 'p-1', 'p-2'); },
        get roles() { return counted('person.roles', [] as string[], ['owner']); },
        get pending_cap() { return counted('person.cap', 3, 99); },
      },
    ],
    agents: [
      {
        get id() { return counted('agent.id', 'a-1', 'a-2'); },
        get owner() { return counted('agent.owner', 'p-1', 'p-9'); },
        get allowed_types() { return counted('agent.types', ['access'], ['access', 'admin']); },
        get pending_cap() { return counted('agent.cap', 1, 99); },
      },
    ],
    teams: [
      {
        get id() { return counted('team.id', 'it', 'finance'); },
        get members() { return counted('team.members', ['p-1'], [] as string[]); },
      },
    ],
  });
  for (const [key, times] of reads) assert.equal(times, 1, `${key} was read ${times} times`);
  assert.equal(reads.size, 9);
  assert.deepEqual(directory.person('p-1'), { id: 'p-1', roles: [], pending_cap: 3 });
  assert.deepEqual(directory.agent('a-1'), { id: 'a-1', owner: 'p-1', allowed_types: ['access'], pending_cap: 1 });
  assert.deepEqual(directory.teamMembers('it'), ['p-1']);
  assert.deepEqual(directory.tenantOwners(), []);
});
