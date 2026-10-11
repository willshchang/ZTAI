// Property-based tests: rules that must hold for every request and every
// directory, checked over generated ones (fast-check).
// https://fast-check.dev/docs/introduction/what-is-property-based-testing/
//
// The seed is random on every run. A failure prints the seed and the
// smallest failing case; that case is then added as a fixed test. A red run
// is a finding and is never rerun away.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import fc from 'fast-check';

import type { AgentFact, PersonFact } from '../../../src/directory/types.ts';
import { combine } from '../../../src/policy/combine.ts';
import type { Facts, Outcome, PolicyResult, Tier } from '../../../src/policy/types.ts';
import type { Request } from '../../../src/request/types.ts';
import { createRegistry } from '../../../src/policy/registry.ts';
import { REGISTRY, countsAcrossCalls, looseDirectory } from './fixtures.ts';
import type { LooseData } from './fixtures.ts';

const RUNS = { numRuns: 500 };

// A small pool, so the cases that matter happen often: the requester is on
// the owning team, an agent's owner is the only Owner, a team member is an
// agent. The last two ids are never in any directory.
const POOL = ['id-a', 'id-b', 'id-c', 'id-d', 'id-e', 'id-f', 'id-g', 'id-h'];
const ANY_ID = [...POOL, 'id-unknown-1', 'id-unknown-2'];
const TYPES = ['finance_access', 'standard_access', 'any_team', 'always_blocked', 'made_up'];
const ROLES = ['owner', 'it_admin', 'intern', 'security'];
const RANK: Record<Tier, number> = { auto_approve: 0, escalation: 1, blocked: 2 };

const anyId = fc.constantFrom(...ANY_ID);
const roles = fc.uniqueArray(fc.constantFrom(...ROLES), { maxLength: 3 });

// The generators lean toward the cases that are not blocked at the door.
// Drawn evenly, 95% of requests ended blocked (70% of them as an unknown
// requester), so the properties about who may decide were barely tested.
// Now the first five pool ids are usually people and the last three usually
// agents, a requester usually exists under the kind it claims, and an
// agent's owner is usually a person. The odd cases are still drawn, less
// often. A test at the end of this file measures the mix.
const USUAL_PEOPLE = POOL.slice(0, 5);
const USUAL_AGENTS = POOL.slice(5);
const usualPerson = fc.constantFrom(...USUAL_PEOPLE);
const usualAgent = fc.constantFrom(...USUAL_AGENTS);
const mostly = <T>(usual: fc.Arbitrary<T>, odd: fc.Arbitrary<T>): fc.Arbitrary<T> =>
  fc.oneof({ weight: 6, arbitrary: usual }, { weight: 1, arbitrary: odd });
const kindAt = (index: number): fc.Arbitrary<string> =>
  index < USUAL_PEOPLE.length
    ? mostly(fc.constant('person'), fc.constantFrom('agent', 'none'))
    : mostly(fc.constant('agent'), fc.constantFrom('person', 'none'));
const perId = <T>(one: fc.Arbitrary<T>): fc.Arbitrary<T[]> =>
  fc.array(one, { minLength: POOL.length, maxLength: POOL.length });

const dataArbitrary: fc.Arbitrary<LooseData> = fc
  .record({
    // Each pool id is a person, an agent or nobody.
    kinds: fc.tuple(...POOL.map((_, index) => kindAt(index))),
    roles: perId(roles),
    owners: perId(
      fc.oneof(
        { weight: 6, arbitrary: usualPerson },
        { weight: 1, arbitrary: anyId },
        { weight: 1, arbitrary: fc.constant(undefined) },
      ),
    ),
    allowed: perId(fc.uniqueArray(fc.constantFrom(...TYPES), { minLength: 2 })),
    finance: fc.array(mostly(usualPerson, anyId), { maxLength: 4 }),
    it: fc.array(mostly(usualPerson, anyId), { maxLength: 4 }),
  })
  .map((drawn) => {
    const people: PersonFact[] = [];
    const agents: AgentFact[] = [];
    POOL.forEach((id, index) => {
      if (drawn.kinds[index] === 'person') {
        people.push({ id, roles: drawn.roles[index] ?? [], pending_cap: 3 });
      }
      if (drawn.kinds[index] === 'agent') {
        const owner = drawn.owners[index];
        agents.push({
          id,
          ...(owner === undefined ? {} : { owner }),
          allowed_types: drawn.allowed[index] ?? [],
          pending_cap: 1,
        });
      }
    });
    return { people, agents, teams: { finance: drawn.finance, it: drawn.it, empty: [] } };
  });

const requesterArbitrary = fc.oneof(
  { weight: 6, arbitrary: fc.record({ kind: fc.constant('person' as const), id: usualPerson }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('agent' as const), id: usualAgent }) },
  {
    weight: 1,
    arbitrary: fc.record({ kind: fc.constantFrom('person' as const, 'agent' as const), id: anyId }),
  },
);

const requestArbitrary: fc.Arbitrary<Request> = fc
  .record({
    requester: requesterArbitrary,
    type: fc.oneof(
      { weight: 9, arbitrary: fc.constantFrom('finance_access', 'standard_access', 'any_team') },
      { weight: 2, arbitrary: fc.constantFrom('always_blocked', 'made_up') },
    ),
    user: anyId,
    team: fc.oneof(
      { weight: 5, arbitrary: fc.constantFrom('finance', 'it') },
      { weight: 3, arbitrary: fc.constantFrom('empty', 'nowhere') },
    ),
    tier: fc.constantFrom('auto_approve', 'escalation'),
    on_behalf_of: fc.oneof(
      { weight: 12, arbitrary: fc.constant(undefined) },
      { weight: 2, arbitrary: usualPerson },
      { weight: 1, arbitrary: anyId },
    ),
    reason: fc.string({ minLength: 1, maxLength: 40 }),
  })
  .map((drawn) => ({
    requester: drawn.requester,
    type: drawn.type,
    action: 'add_group_member',
    params: { user: drawn.user, team: drawn.team, tier: drawn.tier },
    ...(drawn.on_behalf_of === undefined ? {} : { on_behalf_of: drawn.on_behalf_of }),
    reason: drawn.reason,
  }));

const stateArbitrary = fc.constantFrom<unknown>(
  { auto_approvals_paused: false },
  { auto_approvals_paused: true },
  undefined,
  {},
);

function factsOf(data: LooseData): Facts {
  return { directory: looseDirectory(data) };
}

// The people who must never decide this request.
function barred(request: Request, facts: Facts): string[] {
  const ids = [request.requester.id];
  if (request.on_behalf_of !== undefined) ids.push(request.on_behalf_of);
  if (request.requester.kind === 'agent') {
    const owner = facts.directory.agent(request.requester.id)?.owner;
    if (owner !== undefined) ids.push(owner);
  }
  // The two fixture types that name a subject take it from params.user.
  if (request.type === 'finance_access' || request.type === 'standard_access') {
    ids.push(request.params.user as string);
  }
  return ids;
}

// The outcome without the removal list (see P5).
function outcomeOf(result: PolicyResult): Omit<PolicyResult, 'removals'> {
  return {
    tier: result.tier,
    rule: result.rule,
    notice: result.notice,
    fired: result.fired,
    route: result.route,
    team: result.team,
    entitled: result.entitled,
    blast_radius: result.blast_radius,
    friction: result.friction,
  };
}

test('P1: the requester, on_behalf_of, the agent owner and a subject are never entitled', () => {
  fc.assert(
    fc.property(dataArbitrary, requestArbitrary, stateArbitrary, (data, request, state) => {
      const facts = factsOf(data);
      const result = REGISTRY.evaluate(request, facts, state);
      for (const id of barred(request, facts)) {
        assert.equal(result.entitled.includes(id), false, id);
      }
    }),
    RUNS,
  );
});

test('P2: mayDecide never allows them, and agrees with the entitled set', () => {
  fc.assert(
    fc.property(dataArbitrary, requestArbitrary, stateArbitrary, (data, request, state) => {
      const facts = factsOf(data);
      const result = REGISTRY.evaluate(request, facts, state);
      const never = barred(request, facts);
      for (const id of ANY_ID) {
        const allowed = REGISTRY.mayDecide(request, { kind: 'person', id }, facts).allowed;
        if (never.includes(id)) assert.equal(allowed, false, `barred ${id}`);
        // Blocked means an empty entitled set, so nobody is allowed.
        assert.equal(allowed, result.entitled.includes(id), id);
        const asAgent = REGISTRY.mayDecide(request, { kind: 'agent', id }, facts).allowed;
        assert.equal(asAgent, false, `agent ${id}`);
      }
    }),
    RUNS,
  );
});

test('P3: combine never downgrades a blocked outcome and is never less strict than an input', () => {
  const outcomeArbitrary: fc.Arbitrary<Outcome> = fc.record({
    tier: fc.constantFrom<Tier>('auto_approve', 'escalation', 'blocked'),
    rule: fc.constantFrom('rule_a', 'rule_b', 'rule_c'),
  });
  fc.assert(
    fc.property(
      fc.array(outcomeArbitrary, { maxLength: 6 }),
      fc.constantFrom<unknown>(false, true, undefined, null, 'false', 0),
      (outcomes, paused) => {
        const result = combine(outcomes, paused);
        if (outcomes.some((outcome) => outcome.tier === 'blocked')) {
          assert.equal(result.tier, 'blocked');
        }
        for (const outcome of outcomes) {
          assert.ok(RANK[result.tier] >= RANK[outcome.tier]);
        }
        // The order of the inputs never changes the tier.
        assert.equal(combine([...outcomes].reverse(), paused).tier, result.tier);
        if (paused !== false) assert.notEqual(result.tier, 'auto_approve');
      },
    ),
    RUNS,
  );
});

test('P4: the outcome never depends on the reason', () => {
  fc.assert(
    fc.property(
      dataArbitrary,
      requestArbitrary,
      stateArbitrary,
      fc.string({ minLength: 1, maxLength: 200 }),
      (data, request, state, reason) => {
        const facts = factsOf(data);
        assert.deepEqual(
          REGISTRY.evaluate({ ...request, reason }, facts, state),
          REGISTRY.evaluate(request, facts, state),
        );
        for (const id of ANY_ID) {
          assert.deepEqual(
            REGISTRY.mayDecide({ ...request, reason }, { kind: 'person', id }, facts),
            REGISTRY.mayDecide(request, { kind: 'person', id }, facts),
          );
        }
      },
    ),
    RUNS,
  );
});

test("P5: the requester's role never changes the outcome", () => {
  fc.assert(
    fc.property(dataArbitrary, requestArbitrary, stateArbitrary, roles, (data, request, state, other) => {
      const changed: LooseData = {
        ...data,
        people: (data.people ?? []).map((one) =>
          one.id === request.requester.id ? { ...one, roles: other } : one,
        ),
      };
      // The removal list is left out: a requester who holds the Owner role
      // is listed as removed from the fallback, and one who does not hold
      // it was never on that list. Who may decide is the same either way.
      assert.deepEqual(
        outcomeOf(REGISTRY.evaluate(request, factsOf(changed), state)),
        outcomeOf(REGISTRY.evaluate(request, factsOf(data), state)),
      );
    }),
    RUNS,
  );
});

test('P6: everyone entitled is a known person, never an agent', () => {
  fc.assert(
    fc.property(dataArbitrary, requestArbitrary, stateArbitrary, (data, request, state) => {
      const facts = factsOf(data);
      const result = REGISTRY.evaluate(request, facts, state);
      for (const id of result.entitled) {
        assert.notEqual(facts.directory.person(id), undefined, id);
        assert.equal(facts.directory.agent(id), undefined, id);
      }
      assert.deepEqual(result.entitled, [...new Set(result.entitled)].sort());
      // Blocked means nobody; anything else means somebody.
      assert.equal(result.entitled.length === 0, result.tier === 'blocked');
    }),
    RUNS,
  );
});

test('P7: while paused, or with a state that can not be read, nothing is auto-approved', () => {
  fc.assert(
    fc.property(
      dataArbitrary,
      requestArbitrary,
      fc.constantFrom<unknown>({ auto_approvals_paused: true }, undefined, null, {}, 'no'),
      (data, request, state) => {
        const facts = factsOf(data);
        const paused = REGISTRY.evaluate(request, facts, state);
        assert.notEqual(paused.tier, 'auto_approve');
        // Paused is never less strict than not paused.
        const open = REGISTRY.evaluate(request, facts, { auto_approvals_paused: false });
        assert.ok(RANK[paused.tier] >= RANK[open.tier]);
        assert.deepEqual(paused.entitled, open.entitled);
      },
    ),
    RUNS,
  );
});

// A tripwire, not proof: it catches state that changes an answer within
// the calls it makes, and nothing else.
test('P8: no memory, the same request gets the same answer after any other requests', () => {
  fc.assert(
    fc.property(
      dataArbitrary,
      requestArbitrary,
      fc.array(requestArbitrary, { maxLength: 8 }),
      stateArbitrary,
      (data, first, others, state) => {
        const facts = factsOf(data);
        const ask = (): unknown[] => [
          REGISTRY.evaluate(first, facts, state),
          ...ANY_ID.map((id) => REGISTRY.mayDecide(first, { kind: 'person', id }, facts)),
        ];
        const before = ask();
        for (const other of others) {
          REGISTRY.evaluate(other, facts, state);
          for (const id of ANY_ID) REGISTRY.mayDecide(other, { kind: 'person', id }, facts);
        }
        assert.deepEqual(ask(), before);
      },
    ),
    RUNS,
  );
});

test('P8 catches a type policy that keeps state between calls', () => {
  const registry = createRegistry([countsAcrossCalls()]);
  const facts = factsOf({
    people: [{ id: 'id-a', roles: [], pending_cap: 3 }, { id: 'id-b', roles: [], pending_cap: 3 }],
    teams: { finance: ['id-b'] },
  });
  const first: Request = {
    requester: { kind: 'person', id: 'id-a' },
    type: 'counts_across_calls',
    action: 'add_group_member',
    params: {},
    reason: 'r',
  };
  assert.throws(
    () =>
      fc.assert(
        fc.property(fc.array(fc.constant(first), { maxLength: 3 }), (others) => {
          const before = registry.evaluate(first, facts, { auto_approvals_paused: false });
          for (const other of others) registry.evaluate(other, facts, { auto_approvals_paused: false });
          assert.deepEqual(registry.evaluate(first, facts, { auto_approvals_paused: false }), before);
        }),
        { numRuns: 20 },
      ),
    /Property failed/,
  );
});

test('the generators reach every tier, both routes and each rule, often enough to count', () => {
  // Counted, not just seen once: a name that is reached only now and then
  // would make this test fail at random and would mean the properties above
  // rarely see that case.
  const seen = new Map<string, number>();
  const runs = 4000;
  fc.assert(
    fc.property(dataArbitrary, requestArbitrary, (data, request) => {
      const result = REGISTRY.evaluate(request, factsOf(data), { auto_approvals_paused: false });
      for (const key of new Set([result.tier, result.route, result.rule])) {
        seen.set(key, (seen.get(key) ?? 0) + 1);
      }
    }),
    { numRuns: runs },
  );
  const share = (key: string): number => (seen.get(key) ?? 0) / runs;
  // At least one request in four gets past the door to a person or a rule.
  assert.ok(share('blocked') < 0.7, `blocked: ${share('blocked')}`);
  assert.ok(share('team') > 0.15, `team: ${share('team')}`);
  for (const expected of [
    'auto_approve',
    'escalation',
    'blocked',
    'team',
    'fallback',
    'none',
    'escalated_fallback_no_eligible_decider',
    'blocked_no_eligible_decider',
    'blocked_unknown_team',
    'blocked_unknown_requester',
    'blocked_unknown_type',
    'blocked_agent_no_owner',
    'blocked_type_not_allowed_for_agent',
    'blocked_person_on_behalf_of',
    'blocked_agent_on_behalf_of_not_owner',
  ]) {
    // Half a percent of the runs. Each of these comes out at 2% or more,
    // so this limit is several times below what a run normally gives.
    assert.ok((seen.get(expected) ?? 0) >= runs / 200, `rarely reached: ${expected} (${seen.get(expected) ?? 0})`);
  }
});
