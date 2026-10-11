// A request that is not the shape the validator produces is blocked before
// policy looks at it. No getter and no method of the request is called,
// nothing is converted (ADR 0006), nothing throws, and no friction flag is
// raised (threat model E11: a report per bad request would let anyone flood
// the record). The traps of a Proxy do run when it is looked at; a Proxy is
// refused all the same.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { toPolicyInput } from '../../../src/policy/base.ts';
import { createRegistry } from '../../../src/policy/registry.ts';
import type { TypeOutcome } from '../../../src/policy/types.ts';
import { LINES, NOT_PAUSED, REGISTRY, facts, request, typePolicy } from './fixtures.ts';

const INVALID = {
  tier: 'blocked',
  rule: 'blocked_invalid_request',
  notice: "This request isn't in a format the engine accepts.",
  fired: ['blocked_invalid_request'],
  route: 'none',
  team: null,
  entitled: [],
  blast_radius: [],
  removals: [],
  friction: [],
};

function invalid(asked: unknown): void {
  assert.equal(toPolicyInput(asked), undefined);
  assert.deepEqual(REGISTRY.evaluate(asked, facts(), NOT_PAUSED), INVALID);
  // The same for mayDecide: a refusal, never a throw.
  assert.deepEqual(REGISTRY.mayDecide(asked, { kind: 'person', id: 'p-fin-1' }, facts()), {
    allowed: false,
    code: 'not_entitled',
    message: "You can't decide this request",
  });
}

// A standard request would be auto-approved, so a conversion that slipped
// through would show as an approval.
function withParams(params: unknown): unknown {
  return { ...request({ type: 'standard_access' }), params };
}

test('the request these tests bend is auto-approved as it stands', () => {
  const result = REGISTRY.evaluate(withParams({ group: 'g', user: 'p-fin-1' }), facts(), NOT_PAUSED);
  assert.equal(result.tier, 'auto_approve');
});

test('a getter in params is never run', () => {
  let ran = 0;
  const params = {
    group: 'g',
    get user() {
      ran += 1;
      return 'p-fin-1';
    },
  };
  invalid(withParams(params));
  const nested = { group: 'g', deep: { list: [params] } };
  invalid(withParams(nested));
  assert.equal(ran, 0);
});

test('a toJSON method in params is never run', () => {
  let ran = 0;
  const toJSON = (): unknown => {
    ran += 1;
    return { group: 'g' };
  };
  invalid(withParams({ group: 'g', toJSON }));
  invalid(withParams({ group: 'g', deep: { toJSON } }));
  // On the prototype, where a plain copy would still find it.
  invalid(withParams(Object.create({ toJSON })));
  assert.equal(ran, 0);
});

test('a Date in params is refused, not turned into text', () => {
  invalid(withParams({ group: 'g', until: new Date(0) }));
  invalid(withParams(new Date(0)));
});

test('undefined, a float and the like in params are refused, not dropped or rounded', () => {
  const values: readonly unknown[] = [
    undefined,
    1.5,
    Number.NaN,
    Infinity,
    2 ** 53,
    10n,
    () => 'g',
    Symbol('g'),
  ];
  for (const value of values) {
    invalid(withParams({ group: 'g', value }));
    invalid(withParams({ group: 'g', list: [value] }));
  }
});

test('an object in params that is not plain is refused', () => {
  class Group {
    name = 'g';
  }
  const values: readonly unknown[] = [
    new Group(),
    new Map([['group', 'g']]),
    new Set(['g']),
    Object.create(null),
    Object.create({ group: 'g' }),
    /g/,
  ];
  for (const value of values) {
    invalid(withParams(value));
    invalid(withParams({ group: 'g', value }));
  }
});

test('params that is not an object is refused', () => {
  for (const params of [undefined, null, 'g', 7, true, [], ['g']]) {
    invalid(withParams(params));
  }
  const noParams: Record<string, unknown> = { ...request() };
  delete noParams.params;
  invalid(noParams);
});

test('params that holds itself is refused', () => {
  const loop: Record<string, unknown> = { group: 'g' };
  loop.self = loop;
  invalid(withParams(loop));
});

test('a requester that is not the validator shape is refused', () => {
  const requesters: readonly unknown[] = [
    undefined,
    null,
    'p-intern',
    {},
    { kind: 'person' },
    { id: 'p-intern' },
    { kind: 'service', id: 'p-intern' },
    { kind: 'Person', id: 'p-intern' },
    { kind: 'person', id: '' },
    { kind: 'person', id: 'p intern' },
    { kind: 'person', id: 'p-intern\n' },
    { kind: 'person', id: 7 },
    { kind: 'person', id: ['p-intern'] },
    { kind: 'person', id: 'x'.repeat(256) },
    { kind: ['person'], id: 'p-intern' },
  ];
  for (const requester of requesters) {
    invalid({ ...request(), requester });
  }
});

test('a type, action or on_behalf_of that is not the validator shape is refused', () => {
  for (const type of [undefined, null, '', 'Access', 'two words', 'a-b', 7, ['finance_access']]) {
    invalid({ ...request(), type });
  }
  for (const action of [undefined, null, '', 'Add', 'add member', 7]) {
    invalid({ ...request(), action });
  }
  for (const on_behalf_of of [null, '', 'p fin', 7, ['p-fin-1'], { id: 'p-fin-1' }]) {
    invalid({ ...request(), on_behalf_of });
  }
});

test('a request that is not an object is refused', () => {
  for (const asked of [undefined, null, 'request', 7, [], () => request()]) {
    invalid(asked);
  }
});

test('a getter on the request itself is never run', () => {
  let ran = 0;
  const count = <T>(value: T): T => {
    ran += 1;
    return value;
  };
  const base = request({ type: 'standard_access' });
  const asked: readonly unknown[] = [
    { ...base, get requester() { return count(base.requester); } },
    { ...base, get type() { return count(base.type); } },
    { ...base, get action() { return count(base.action); } },
    { ...base, get params() { return count(base.params); } },
    { ...base, get on_behalf_of() { return count('p-fin-1'); } },
    { ...base, requester: { kind: 'person', get id() { return count('p-intern'); } } },
    { ...base, requester: { id: 'p-intern', get kind() { return count('person'); } } },
  ];
  for (const one of asked) invalid(one);
  assert.equal(ran, 0);
});

test('a request built as a Proxy is refused and never throws', () => {
  const trap = (): never => {
    throw new Error('thrown from inside a proxy');
  };
  const handler = { getOwnPropertyDescriptor: trap, get: trap, ownKeys: trap, getPrototypeOf: trap };
  const revoked = Proxy.revocable({ ...request() }, {});
  revoked.revoke();
  const revokedParams = Proxy.revocable({ group: 'g' }, {});
  revokedParams.revoke();
  const asked: readonly unknown[] = [
    new Proxy({ ...request() }, handler),
    revoked.proxy,
    { ...request(), params: new Proxy({ group: 'g' }, handler) },
    { ...request(), params: revokedParams.proxy },
    { ...request(), params: { group: 'g', inner: new Proxy({}, handler) } },
    { ...request(), requester: new Proxy({ kind: 'person', id: 'p-intern' }, handler) },
  ];
  for (const one of asked) invalid(one);
  // The same for a decider and for the engine state.
  const decider = Proxy.revocable({ kind: 'person', id: 'p-fin-1' }, {});
  decider.revoke();
  assert.equal(REGISTRY.mayDecide(request(), decider.proxy, facts()).allowed, false);
  const state = Proxy.revocable({ auto_approvals_paused: false }, {});
  state.revoke();
  const paused = REGISTRY.evaluate(request({ type: 'standard_access' }), facts(), state.proxy);
  assert.equal(paused.rule, 'escalated_auto_approvals_paused');
});

test('fields that are only inherited do not count', () => {
  invalid(Object.create(request()));
});

test('the reason is never read, not even by a getter', () => {
  let ran = 0;
  const asked = {
    ...request(),
    get reason() {
      ran += 1;
      return 'read me';
    },
  };
  assert.notEqual(toPolicyInput(asked), undefined);
  assert.equal(REGISTRY.evaluate(asked, facts(), NOT_PAUSED).tier, 'escalation');
  REGISTRY.mayDecide(asked, { kind: 'person', id: 'p-fin-1' }, facts());
  assert.equal(ran, 0);
});

test('on_behalf_of set to undefined is the same as leaving it out', () => {
  const asked = { ...request(), on_behalf_of: undefined };
  assert.deepEqual(
    REGISTRY.evaluate(asked, facts(), NOT_PAUSED),
    REGISTRY.evaluate(request(), facts(), NOT_PAUSED),
  );
});

test('an invalid request never reaches a type policy or the directory', () => {
  let calls = 0;
  const registry = createRegistry([
    typePolicy('counted', (): TypeOutcome => {
      calls += 1;
      return { tier: 'auto_approve', rule: 'counted_rule', team: 'finance', blast_radius: LINES };
    }),
  ]);
  const never = (): never => {
    throw new Error('the directory was read');
  };
  const closed = { directory: { person: never, agent: never, teamMembers: never, tenantOwners: never } };
  const asked = { ...request({ type: 'counted' }), params: { when: new Date(0) } };
  assert.equal(registry.evaluate(asked, closed, NOT_PAUSED).rule, 'blocked_invalid_request');
  assert.equal(
    registry.mayDecide(asked, { kind: 'person', id: 'p-fin-1' }, closed).allowed,
    false,
  );
  assert.equal(calls, 0);
});

test('a decider that is not the expected shape is refused, never a throw', () => {
  const deciders: readonly unknown[] = [
    undefined,
    null,
    'p-fin-1',
    {},
    { kind: 'person' },
    { kind: 'person', id: 7 },
    { kind: 'person', id: '' },
    { kind: 'person', id: 'p fin 1' },
    { kind: 'person', id: 'p-fin-1\n' },
    { id: 'p-fin-1' },
    { kind: 'person', get id() { return 'p-fin-1'; } },
    { id: 'p-fin-1', get kind() { return 'person'; } },
  ];
  for (const decider of deciders) {
    const result = REGISTRY.mayDecide(request(), decider, facts());
    assert.equal(result.allowed, false);
    if (!result.allowed) assert.equal(result.message, "You can't decide this request");
  }
});

test('a decider id that is not the shape of an id never reaches the directory', () => {
  const asked: string[] = [];
  const real = facts().directory;
  const watching = {
    directory: {
      ...real,
      person: (id: string) => {
        asked.push(id);
        return real.person(id);
      },
      agent: (id: string) => {
        asked.push(id);
        return real.agent(id);
      },
    },
  };
  for (const id of ['', 'p fin 1', 'p-fin-1\n', 'x'.repeat(256)]) {
    assert.deepEqual(REGISTRY.mayDecide(request(), { kind: 'person', id }, watching), {
      allowed: false,
      code: 'decider_unknown',
      message: "You can't decide this request",
    });
    assert.equal(asked.includes(id), false);
  }
});
