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
import { BASE_FRICTION_CODES } from '../../../src/policy/base.ts';
import { combine } from '../../../src/policy/combine.ts';
import type { Facts, Outcome, PolicyResult, Tier } from '../../../src/policy/types.ts';
import type { Request } from '../../../src/request/types.ts';
import { createRegistry } from '../../../src/policy/registry.ts';
import type { Registry } from '../../../src/policy/registry.ts';
import { REQUEST_TYPES } from '../../../src/policy/request-types.ts';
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

// The same again for the real registry (M1-4): directories with the three
// teams the real types name, and requests for Access and Agent permission.
// They lean toward requests the types accept, with each way of being
// refused still drawn often enough to count (the last test measures it).
const REAL_TYPES = ['access', 'agent_permission', 'made_up'];
const GROUPS = ['lab-group-standard', 'lab-group-finance'];
const AGENT_ACTIONS = ['disable_user_sign_in', 'revoke_user_sessions'];
const members = fc.array(mostly(usualPerson, anyId), { maxLength: 5 });
// The real types send more requests from agents, and an agent has more ways
// to be stopped at the door (no owner, an owner nobody knows). So here an
// id is nearly always the kind it usually is, and an owner nearly always a
// person.
const nearly = <T>(usual: fc.Arbitrary<T>, odd: fc.Arbitrary<T>): fc.Arbitrary<T> =>
  fc.oneof({ weight: 14, arbitrary: usual }, { weight: 1, arbitrary: odd });
const realKindAt = (index: number): fc.Arbitrary<string> =>
  index < USUAL_PEOPLE.length
    ? nearly(fc.constant('person'), fc.constantFrom('agent', 'none'))
    : nearly(fc.constant('agent'), fc.constantFrom('person', 'none'));

const realDataArbitrary: fc.Arbitrary<LooseData> = fc
  .record({
    kinds: fc.tuple(...POOL.map((_, index) => realKindAt(index))),
    // Most people hold no role, so a target is not usually a tenant Owner.
    roles: perId(fc.oneof({ weight: 2, arbitrary: fc.constant([]) }, { weight: 1, arbitrary: roles })),
    owners: perId(
      fc.oneof(
        { weight: 14, arbitrary: usualPerson },
        { weight: 1, arbitrary: anyId },
        { weight: 1, arbitrary: fc.constant(undefined) },
      ),
    ),
    // An agent is usually allowed both real types.
    allowed: perId(
      mostly(
        fc.constant<string[]>(['access', 'agent_permission']),
        fc.uniqueArray(fc.constantFrom(...REAL_TYPES), { minLength: 1 }),
      ),
    ),
    lab_it: members,
    lab_finance: members,
    // Now and then the directory does not know the Security team at all.
    lab_security: fc.oneof({ weight: 9, arbitrary: members }, { weight: 1, arbitrary: fc.constant(undefined) }),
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
    const teams: Record<string, readonly string[]> = {
      lab_it: drawn.lab_it,
      lab_finance: drawn.lab_finance,
      ...(drawn.lab_security === undefined ? {} : { lab_security: drawn.lab_security }),
    };
    return { people, agents, teams };
  });

const onBehalfOf = fc.oneof(
  { weight: 24, arbitrary: fc.constant(undefined) },
  { weight: 2, arbitrary: usualPerson },
  { weight: 1, arbitrary: anyId },
);
const subject = mostly(usualPerson, anyId);
// Now and then params carries a key the type does not accept.
const extraKey = fc.oneof({ weight: 11, arbitrary: fc.constant(false) }, { weight: 1, arbitrary: fc.constant(true) });

const accessRequest: fc.Arbitrary<Request> = fc
  .record({
    requester: requesterArbitrary,
    // Asking for yourself is the one case a rule approves, so it is drawn
    // on purpose and not left to two ids happening to match.
    self: fc.boolean(),
    user: subject,
    group: mostly(fc.constantFrom(...GROUPS), fc.constantFrom('lab-group-hr', 'LAB-GROUP-STANDARD')),
    action: fc.oneof(
      { weight: 11, arbitrary: fc.constant('add_group_member') },
      { weight: 1, arbitrary: fc.constant('remove_group_member') },
    ),
    extra: extraKey,
    on_behalf_of: onBehalfOf,
    reason: fc.string({ minLength: 1, maxLength: 40 }),
  })
  .map((drawn) => ({
    requester: drawn.requester,
    type: 'access',
    action: drawn.action,
    params: {
      group: drawn.group,
      user: drawn.self ? drawn.requester.id : drawn.user,
      ...(drawn.extra ? { role: 'owner' } : {}),
    },
    ...(drawn.on_behalf_of === undefined ? {} : { on_behalf_of: drawn.on_behalf_of }),
    reason: drawn.reason,
  }));

const permissionRequest: fc.Arbitrary<Request> = fc
  .record({
    // This type is for agents, so the requester usually is one.
    requester: fc.oneof(
      { weight: 9, arbitrary: fc.record({ kind: fc.constant('agent' as const), id: usualAgent }) },
      { weight: 1, arbitrary: requesterArbitrary },
    ),
    user: subject,
    action: mostly(fc.constantFrom(...AGENT_ACTIONS), fc.constantFrom('delete_user', 'add_group_member')),
    extra: extraKey,
    on_behalf_of: onBehalfOf,
    reason: fc.string({ minLength: 1, maxLength: 40 }),
  })
  .map((drawn) => ({
    requester: drawn.requester,
    type: 'agent_permission',
    action: drawn.action,
    params: { user: drawn.user, ...(drawn.extra ? { group: 'lab-group-finance' } : {}) },
    ...(drawn.on_behalf_of === undefined ? {} : { on_behalf_of: drawn.on_behalf_of }),
    reason: drawn.reason,
  }));

const realRequestArbitrary: fc.Arbitrary<Request> = fc.oneof(
  { weight: 6, arbitrary: accessRequest },
  { weight: 5, arbitrary: permissionRequest },
  { weight: 1, arbitrary: accessRequest.map((request) => ({ ...request, type: 'made_up' })) },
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
  // The types that name a subject take it from params.user: two fixture
  // types and both real ones.
  if (SUBJECT_TYPES.includes(request.type) && typeof request.params.user === 'string') {
    ids.push(request.params.user);
  }
  return ids;
}

const SUBJECT_TYPES = ['finance_access', 'standard_access', 'access', 'agent_permission'];

// The properties run twice: over the fixture types, and over the real
// registry with its own directories and requests.
interface World {
  readonly name: string;
  readonly registry: Registry;
  readonly data: fc.Arbitrary<LooseData>;
  readonly request: fc.Arbitrary<Request>;
}

const FIXTURE_WORLD: World = {
  name: 'fixture types',
  registry: REGISTRY,
  data: dataArbitrary,
  request: requestArbitrary,
};
const REAL_WORLD: World = {
  name: 'real types',
  registry: REQUEST_TYPES,
  data: realDataArbitrary,
  request: realRequestArbitrary,
};
const WORLDS: readonly World[] = [FIXTURE_WORLD, REAL_WORLD];

// What each real type declares. The fixture types declare nothing.
const DECLARED_FLAGS: Readonly<Record<string, readonly string[]>> = {
  access: ['missing_fact subject_unknown'],
  agent_permission: ['missing_fact subject_unknown', 'other protected_user_target'],
};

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

for (const world of WORLDS) {
  const { registry } = world;

  test(`P1: the requester, on_behalf_of, the agent owner and a subject are never entitled (${world.name})`, () => {
    fc.assert(
      fc.property(world.data, world.request, stateArbitrary, (data, request, state) => {
        const facts = factsOf(data);
        const result = registry.evaluate(request, facts, state);
        for (const id of barred(request, facts)) {
          assert.equal(result.entitled.includes(id), false, id);
        }
      }),
      RUNS,
    );
  });

  test(`P2: mayDecide never allows them, and agrees with the entitled set (${world.name})`, () => {
    fc.assert(
      fc.property(world.data, world.request, stateArbitrary, (data, request, state) => {
        const facts = factsOf(data);
        const result = registry.evaluate(request, facts, state);
        const never = barred(request, facts);
        for (const id of ANY_ID) {
          const allowed = registry.mayDecide(request, { kind: 'person', id }, facts).allowed;
          if (never.includes(id)) assert.equal(allowed, false, `barred ${id}`);
          // Blocked means an empty entitled set, so nobody is allowed.
          assert.equal(allowed, result.entitled.includes(id), id);
          const asAgent = registry.mayDecide(request, { kind: 'agent', id }, facts).allowed;
          assert.equal(asAgent, false, `agent ${id}`);
        }
      }),
      RUNS,
    );
  });

  test(`P4: the outcome never depends on the reason (${world.name})`, () => {
    fc.assert(
      fc.property(
        world.data,
        world.request,
        stateArbitrary,
        fc.string({ minLength: 1, maxLength: 200 }),
        (data, request, state, reason) => {
          const facts = factsOf(data);
          assert.deepEqual(
            registry.evaluate({ ...request, reason }, facts, state),
            registry.evaluate(request, facts, state),
          );
          for (const id of ANY_ID) {
            assert.deepEqual(
              registry.mayDecide({ ...request, reason }, { kind: 'person', id }, facts),
              registry.mayDecide(request, { kind: 'person', id }, facts),
            );
          }
        },
      ),
      RUNS,
    );
  });

  test(`P5: the requester's role never changes the outcome (${world.name})`, () => {
    fc.assert(
      fc.property(world.data, world.request, stateArbitrary, roles, (data, request, state, other) => {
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
          outcomeOf(registry.evaluate(request, factsOf(changed), state)),
          outcomeOf(registry.evaluate(request, factsOf(data), state)),
        );
      }),
      RUNS,
    );
  });

  test(`P6: everyone entitled is a known person, never an agent (${world.name})`, () => {
    fc.assert(
      fc.property(world.data, world.request, stateArbitrary, (data, request, state) => {
        const facts = factsOf(data);
        const result = registry.evaluate(request, facts, state);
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

  test(`P7: while paused, or with a state that can not be read, nothing is auto-approved (${world.name})`, () => {
    fc.assert(
      fc.property(
        world.data,
        world.request,
        fc.constantFrom<unknown>({ auto_approvals_paused: true }, undefined, null, {}, 'no'),
        (data, request, state) => {
          const facts = factsOf(data);
          const paused = registry.evaluate(request, facts, state);
          assert.notEqual(paused.tier, 'auto_approve');
          // Paused is never less strict than not paused.
          const open = registry.evaluate(request, facts, { auto_approvals_paused: false });
          assert.ok(RANK[paused.tier] >= RANK[open.tier]);
          assert.deepEqual(paused.entitled, open.entitled);
        },
      ),
      RUNS,
    );
  });

  // A tripwire, not proof: it catches state that changes an answer within
  // the calls it makes, and nothing else.
  test(`P8: no memory, the same request gets the same answer after any other requests (${world.name})`, () => {
    fc.assert(
      fc.property(
        world.data,
        world.request,
        fc.array(world.request, { maxLength: 8 }),
        stateArbitrary,
        (data, first, others, state) => {
          const facts = factsOf(data);
          const ask = (): unknown[] => [
            registry.evaluate(first, facts, state),
            ...ANY_ID.map((id) => registry.mayDecide(first, { kind: 'person', id }, facts)),
          ];
          const before = ask();
          for (const other of others) {
            registry.evaluate(other, facts, state);
            for (const id of ANY_ID) registry.mayDecide(other, { kind: 'person', id }, facts);
          }
          assert.deepEqual(ask(), before);
        },
      ),
      RUNS,
    );
  });

  test(`P11: a result that is not blocked has one to three blast radius lines, a blocked one has none (${world.name})`, () => {
    fc.assert(
      fc.property(world.data, world.request, stateArbitrary, (data, request, state) => {
        const result = registry.evaluate(request, factsOf(data), state);
        if (result.tier === 'blocked') {
          assert.deepEqual(result.blast_radius, []);
        } else {
          assert.ok(result.blast_radius.length >= 1 && result.blast_radius.length <= 3);
          for (const line of result.blast_radius) assert.match(line, /^[\x20-\x7E]{1,400}$/);
        }
        // A flag that is not one of the base rules' comes from the type: only
        // on a blocked result, and only a pair that type declares.
        for (const flag of result.friction) {
          if (BASE_FRICTION_CODES.includes(flag.code)) continue;
          assert.equal(result.tier, 'blocked', flag.code);
          const pair = `${flag.blocked_on} ${flag.code}`;
          assert.ok(DECLARED_FLAGS[request.type]?.includes(pair), `${request.type}: ${pair}`);
        }
      }),
      RUNS,
    );
  });
}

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

test('P9: Access is approved by rule only for a person asking for themselves for the standard group', () => {
  fc.assert(
    fc.property(realDataArbitrary, accessRequest, stateArbitrary, (data, request, state) => {
      const result = REQUEST_TYPES.evaluate(request, factsOf(data), state);
      if (result.tier !== 'auto_approve') return;
      assert.equal(request.requester.kind, 'person');
      assert.equal(request.params.user, request.requester.id);
      assert.equal(request.params.group, 'lab-group-standard');
      assert.equal(request.action, 'add_group_member');
      assert.equal(result.rule, 'access_standard_group_self');
      assert.equal(result.team, 'lab_it');
    }),
    RUNS,
  );
});

test('P10: Agent permission is never approved by rule', () => {
  fc.assert(
    fc.property(realDataArbitrary, permissionRequest, stateArbitrary, (data, request, state) => {
      const result = REQUEST_TYPES.evaluate(request, factsOf(data), state);
      assert.notEqual(result.tier, 'auto_approve');
      // When it is not blocked it is with the Security team or the fallback.
      if (result.tier !== 'blocked') assert.equal(result.team, 'lab_security');
    }),
    RUNS,
  );
});

test('P12: an Agent permission request that aims at a tenant Owner is always blocked', () => {
  fc.assert(
    fc.property(realDataArbitrary, permissionRequest, stateArbitrary, (data, request, state) => {
      const facts = factsOf(data);
      const target = facts.directory.person(request.params.user as string);
      // Who is an Owner is asked of the directory, the way the fallback
      // asks: everyone on that list must be out of an agent's reach.
      const isOwner = facts.directory.tenantOwners().includes(request.params.user as string);
      if (target === undefined || (!isOwner && !target.roles.includes('owner'))) return;
      const result = REQUEST_TYPES.evaluate(request, facts, state);
      assert.equal(result.tier, 'blocked');
      assert.deepEqual(result.entitled, []);
      for (const id of ANY_ID) {
        assert.equal(REQUEST_TYPES.mayDecide(request, { kind: 'person', id }, facts).allowed, false, id);
      }
    }),
    RUNS,
  );
});

// Counted, not just seen once: a name that is reached only now and then
// would make these tests fail at random and would mean the properties above
// rarely see that case. The limit is half a percent of the runs, several
// times below what a run normally gives.
function reached(world: World, runs: number): Map<string, number> {
  const seen = new Map<string, number>();
  fc.assert(
    fc.property(world.data, world.request, (data, request) => {
      const result = world.registry.evaluate(request, factsOf(data), { auto_approvals_paused: false });
      // Every rule that fired counts, so a type's rule is counted even when
      // the fallback renamed the result.
      for (const key of new Set([result.tier, result.route, result.rule, ...result.fired])) {
        seen.set(key, (seen.get(key) ?? 0) + 1);
      }
    }),
    { numRuns: runs },
  );
  return seen;
}

test('the generators reach every tier, both routes and each rule, often enough to count', () => {
  const runs = 4000;
  const seen = reached(FIXTURE_WORLD, runs);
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
    assert.ok((seen.get(expected) ?? 0) >= runs / 200, `rarely reached: ${expected} (${seen.get(expected) ?? 0})`);
  }
});

test('the generators reach every rule of the real types, often enough to count', (t) => {
  const runs = 4000;
  const seen = reached(REAL_WORLD, runs);
  const share = (key: string): number => (seen.get(key) ?? 0) / runs;
  const expectedKeys = [
    'auto_approve',
    'escalation',
    'blocked',
    'team',
    'fallback',
    'none',
    'access_standard_group_self',
    'access_for_someone_else',
    'access_sensitive_group',
    'access_action_not_allowed',
    'access_params_not_allowed',
    'access_group_not_allowed',
    'access_user_unknown',
    'agent_permission_disable_user_sign_in',
    'agent_permission_revoke_user_sessions',
    'agent_permission_requester_not_agent',
    'agent_permission_action_not_allowed',
    'agent_permission_params_not_allowed',
    'agent_permission_user_unknown',
    'agent_permission_protected_user',
    'escalated_fallback_no_eligible_decider',
    'blocked_no_eligible_decider',
    'blocked_unknown_team',
    'blocked_unknown_requester',
    'blocked_unknown_type',
    'blocked_agent_no_owner',
    'blocked_type_not_allowed_for_agent',
    'blocked_person_on_behalf_of',
    'blocked_agent_on_behalf_of_not_owner',
  ];
  // The mix, shown with the test run so it can be read without a debugger.
  const mix = expectedKeys.map((key) => `${key} ${(share(key) * 100).toFixed(1)}%`);
  t.diagnostic(`real types mix: ${mix.join(', ')}`);
  // The real types have ten blocked rules of their own, each drawn on
  // purpose, so more requests end blocked here than with the fixtures
  // (about 71%). One request in five still reaches a team.
  assert.ok(share('blocked') < 0.8, `blocked: ${share('blocked')}`);
  assert.ok(share('team') > 0.2, `team: ${share('team')}`);
  for (const expected of expectedKeys) {
    assert.ok((seen.get(expected) ?? 0) >= runs / 200, `rarely reached: ${expected} (${seen.get(expected) ?? 0})`);
  }
});
