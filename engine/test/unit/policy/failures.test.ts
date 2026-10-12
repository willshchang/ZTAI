// What happens when something breaks under a decision.
//
// A type policy that throws: the request is blocked and flagged, and the
// error never escapes. A directory that throws: not a decision at all. The
// caller gets one named error that says which step failed and keeps the
// original error as its cause.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PolicyFactsError } from '../../../src/policy/base.ts';
import type { Directory } from '../../../src/directory/types.ts';
import { createRegistry } from '../../../src/policy/registry.ts';
import type { Registry } from '../../../src/policy/registry.ts';
import type { Facts, FactsStep, TypeOutcome, TypePolicy } from '../../../src/policy/types.ts';
import type { Request } from '../../../src/request/types.ts';
import { LINES, NOT_PAUSED, REGISTRY, facts, looseDirectory, request, BASE_DATA, typePolicy } from './fixtures.ts';

const POLICY_ERROR = {
  tier: 'blocked',
  rule: 'blocked_type_policy_error',
  notice:
    "This request couldn't be completed because of a technical issue. It has been reported.",
  fired: ['blocked_type_policy_error'],
  route: 'none',
  team: null,
  entitled: [],
  blast_radius: [],
  removals: [],
  friction: [{ blocked_on: 'other', code: 'type_policy_error' }],
};

function broken(policy: TypePolicy): void {
  const registry = createRegistry([policy]);
  const asked = request({ type: policy.type });
  assert.deepEqual(registry.evaluate(asked, facts(), NOT_PAUSED), POLICY_ERROR);
  for (const id of ['p-fin-1', 'p-fin-2', 'p-owner', 'p-intern', 'p-stranger']) {
    assert.deepEqual(registry.mayDecide(asked, { kind: 'person', id }, facts()), {
      allowed: false,
      code: 'not_entitled',
      message: "You can't decide this request",
    });
  }
}

test('a type policy that throws is blocked, with a friction flag', () => {
  broken(
    typePolicy('throws_error', () => {
      throw new Error('a bug in the type policy');
    }),
  );
});

test('whatever a type policy throws, it never escapes', () => {
  const thrown: readonly unknown[] = [
    new TypeError('x is not a function'),
    new RangeError('too deep'),
    'a string',
    undefined,
    null,
    { tier: 'auto_approve', rule: 'thrown_rule', team: 'finance', blast_radius: LINES },
  ];
  for (const value of thrown) {
    broken(
      typePolicy('throws_value', () => {
        throw value;
      }),
    );
  }
});

test('a type policy whose create throws, or hands out no decider, is blocked', () => {
  broken({
    type: 'create_throws',
    fallback: 'tenant_owner',
    create: () => {
      throw new Error('could not build');
    },
  });
  for (const made of [undefined, null, {}, { decide: 'not a function' }]) {
    broken({
      type: 'create_odd',
      fallback: 'tenant_owner',
      create: () => made as unknown as { decide(): TypeOutcome },
    });
  }
});

test('an answer that throws when it is read never escapes either', () => {
  const trap = (): never => {
    throw new Error('thrown while the answer was read');
  };
  const answers: readonly unknown[] = [
    { get tier() { return trap(); }, rule: 'some_rule', team: 'finance' },
    { tier: 'auto_approve', get rule() { return trap(); }, team: 'finance' },
    { tier: 'auto_approve', rule: 'some_rule', get team() { return trap(); } },
    { tier: 'auto_approve', rule: 'some_rule', team: 'finance', get subjects() { return trap(); } },
    new Proxy({}, { get: trap }),
  ];
  for (const answer of answers) {
    broken(typePolicy('odd_answer', () => answer as TypeOutcome));
  }
});

test('a throw never grants: a policy that throws after deciding is still blocked', () => {
  const registry = createRegistry([
    typePolicy('auto_then_throws', (): TypeOutcome => {
      const answer: TypeOutcome = { tier: 'auto_approve', rule: 'would_approve', team: 'finance', blast_radius: LINES };
      if (answer.tier === 'auto_approve') throw new Error('late failure');
      return answer;
    }),
  ]);
  const result = registry.evaluate(request({ type: 'auto_then_throws' }), facts(), NOT_PAUSED);
  assert.equal(result.tier, 'blocked');
  assert.deepEqual(result.entitled, []);
});

test('a base check still comes first: a broken type policy is not even run', () => {
  const registry = createRegistry([
    typePolicy('throws_error', () => {
      throw new Error('a bug in the type policy');
    }),
  ]);
  const result = registry.evaluate(
    request({ type: 'throws_error', requester: { kind: 'person', id: 'p-stranger' } }),
    facts(),
    NOT_PAUSED,
  );
  assert.equal(result.rule, 'blocked_unknown_requester');
  assert.deepEqual(result.friction, []);
});

// A directory that works until one named method is called.
class Outage extends Error {}

function failingAt(method: keyof Directory, onlyFor?: string): Facts {
  const real = looseDirectory(BASE_DATA);
  const fail = (argument?: string): void => {
    if (onlyFor === undefined || argument === onlyFor) throw new Outage('the directory is down');
  };
  const directory: Directory = {
    person: (id) => {
      if (method === 'person') fail(id);
      return real.person(id);
    },
    agent: (id) => {
      if (method === 'agent') fail(id);
      return real.agent(id);
    },
    teamMembers: (team) => {
      if (method === 'teamMembers') fail(team);
      return real.teamMembers(team);
    },
    tenantOwners: () => {
      if (method === 'tenantOwners') fail();
      return real.tenantOwners();
    },
  };
  return { directory };
}

function failsAt(run: () => unknown, step: FactsStep): void {
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof PolicyFactsError);
    assert.equal(error.name, 'PolicyFactsError');
    assert.equal(error.step, step);
    assert.ok(error.cause instanceof Outage);
    assert.equal(error.message, `the directory failed at step ${step}`);
    return true;
  });
}

const AGENT = { kind: 'agent', id: 'a-jml' } as const;
const DECIDER = { kind: 'person', id: 'p-fin-1' } as const;

function both(registry: Registry, asked: Request, given: Facts, step: FactsStep): void {
  failsAt(() => registry.evaluate(asked, given, NOT_PAUSED), step);
  failsAt(() => registry.mayDecide(asked, DECIDER, given), step);
}

test('a directory that fails on the requester lookup', () => {
  both(REGISTRY, request(), failingAt('person', 'p-intern'), 'requester_lookup');
  both(REGISTRY, request({ requester: AGENT }), failingAt('agent', 'a-jml'), 'requester_lookup');
});

test("a directory that fails on the agent's owner lookup", () => {
  both(REGISTRY, request({ requester: AGENT }), failingAt('person', 'p-it-1'), 'agent_owner_lookup');
});

test('a directory that fails on the on_behalf_of lookup', () => {
  // The owner lookup comes first for the same id, so use a person's request.
  both(REGISTRY, request({ on_behalf_of: 'p-fin-2' }), failingAt('person', 'p-fin-2'), 'on_behalf_of_lookup');
});

test('a directory that fails on the owning team members', () => {
  both(REGISTRY, request(), failingAt('teamMembers'), 'owning_team_members');
});

test('a directory that fails on the fallback members', () => {
  const asked = request({ type: 'any_team', params: { team: 'empty' } });
  both(REGISTRY, asked, failingAt('tenantOwners'), 'fallback_members');
});

test('a directory that fails on a decider lookup', () => {
  // p-fin-2 is only ever looked up as a candidate to decide.
  failsAt(() => REGISTRY.evaluate(request(), failingAt('person', 'p-fin-2'), NOT_PAUSED), 'decider_lookup');
  failsAt(() => REGISTRY.mayDecide(request(), DECIDER, failingAt('agent', 'p-fin-1')), 'decider_lookup');
});

test('a directory that fails inside a type policy is a directory failure, not a policy error', () => {
  const registry = createRegistry([
    typePolicy('reads_directory', (_input, view): TypeOutcome => {
      view.directory.teamMembers('it');
      return { tier: 'escalation', rule: 'reads_rule', team: 'finance', blast_radius: LINES };
    }),
  ]);
  both(registry, request({ type: 'reads_directory' }), failingAt('teamMembers', 'it'), 'type_policy_lookup');
});

test('a directory answer of the wrong shape is a failed lookup', () => {
  const real = looseDirectory(BASE_DATA);
  const odd = (changes: Partial<Record<keyof Directory, unknown>>): Facts =>
    ({ directory: { ...real, ...changes } }) as Facts;
  const shape = (run: () => unknown, step: FactsStep): void => {
    assert.throws(run, (error: unknown) => {
      assert.ok(error instanceof PolicyFactsError);
      assert.equal(error.step, step);
      assert.ok(error.cause instanceof TypeError);
      return true;
    });
  };
  shape(() => REGISTRY.evaluate(request(), odd({ teamMembers: () => 'p-fin-1' }), NOT_PAUSED), 'owning_team_members');
  shape(() => REGISTRY.evaluate(request(), odd({ teamMembers: () => [7] }), NOT_PAUSED), 'owning_team_members');
  shape(() => REGISTRY.evaluate(request(), odd({ person: () => 'yes' }), NOT_PAUSED), 'requester_lookup');
  shape(() => REGISTRY.evaluate(request(), odd({ person: () => [] }), NOT_PAUSED), 'requester_lookup');
  // An answer that throws when it is looked at is a failed lookup as well,
  // with what it threw as the cause.
  const sour = {
    id: 'a-jml',
    get allowed_types(): string[] {
      throw new TypeError('thrown while the answer was read');
    },
  };
  shape(
    () => REGISTRY.evaluate(request({ requester: AGENT }), odd({ agent: () => sour }), NOT_PAUSED),
    'requester_lookup',
  );
  shape(
    () => REGISTRY.evaluate(request({ requester: AGENT }), odd({ agent: () => ({ id: 'a-jml' }) }), NOT_PAUSED),
    'requester_lookup',
  );
  shape(
    () =>
      REGISTRY.evaluate(
        request({ type: 'any_team', params: { team: 'empty' } }),
        odd({ tenantOwners: () => undefined }),
        NOT_PAUSED,
      ),
    'fallback_members',
  );
  shape(() => REGISTRY.evaluate(request(), { directory: undefined } as unknown as Facts, NOT_PAUSED), 'requester_lookup');
  shape(() => REGISTRY.evaluate(request(), undefined as unknown as Facts, NOT_PAUSED), 'requester_lookup');
});

test('an agent whose owner is not an id has no owner: blocked, not a directory failure', () => {
  const real = looseDirectory(BASE_DATA);
  for (const owner of [null, 42, {}, ['p-it-1'], true]) {
    const given = {
      directory: {
        ...real,
        agent: (id: string) =>
          id === 'a-jml'
            ? { id, owner, allowed_types: ['finance_access'], pending_cap: 1 }
            : real.agent(id),
      },
    } as unknown as Facts;
    const result = REGISTRY.evaluate(request({ requester: AGENT }), given, NOT_PAUSED);
    assert.equal(result.rule, 'blocked_agent_no_owner', String(owner));
    assert.deepEqual(result.friction, [{ blocked_on: 'missing_fact', code: 'agent_owner' }]);
    assert.equal(REGISTRY.mayDecide(request({ requester: AGENT }), DECIDER, given).allowed, false);
  }
});

test('a directory that is missing a method is not a directory: the first lookup fails', () => {
  const real = looseDirectory(BASE_DATA);
  for (const missing of ['person', 'agent', 'teamMembers', 'tenantOwners'] as const) {
    const partial: Record<string, unknown> = { ...real };
    delete partial[missing];
    const given = { directory: partial } as unknown as Facts;
    // Even for a request that would never need the missing method.
    assert.throws(
      () => REGISTRY.evaluate(request(), given, NOT_PAUSED),
      (error: unknown) => {
        assert.ok(error instanceof PolicyFactsError);
        assert.equal(error.step, 'requester_lookup');
        assert.ok(error.cause instanceof TypeError);
        return true;
      },
      missing,
    );
  }
});

test('the error never carries an id or a team name', () => {
  for (const [given, asked] of [
    [failingAt('person', 'p-intern'), request()],
    [failingAt('teamMembers'), request()],
  ] as const) {
    try {
      REGISTRY.evaluate(asked, given, NOT_PAUSED);
      assert.fail('expected a throw');
    } catch (error) {
      assert.ok(error instanceof PolicyFactsError);
      for (const text of ['p-intern', 'finance', 'p-fin-1']) {
        assert.equal(error.message.includes(text), false);
      }
    }
  }
});
