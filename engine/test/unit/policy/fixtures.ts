// Shared test data for the policy tests: made-up people, agents and teams,
// a few fixture request types, and the check that every registered type
// keeps the base rules. Not a test file itself.

import assert from 'node:assert/strict';

import type { AgentFact, Directory, PersonFact } from '../../../src/directory/types.ts';
import { createRegistry } from '../../../src/policy/registry.ts';
import type { Registry } from '../../../src/policy/registry.ts';
import type {
  Facts,
  FrictionFlag,
  PolicyInput,
  PolicyResult,
  TypeDecider,
  TypeOutcome,
  TypePolicy,
} from '../../../src/policy/types.ts';
import type { Request } from '../../../src/request/types.ts';

export interface LooseData {
  readonly people?: readonly PersonFact[];
  readonly agents?: readonly AgentFact[];
  readonly teams?: Readonly<Record<string, readonly string[]>>;
}

// A directory with no checks at build, so a test can hold data the static
// directory refuses: a team member that is an agent, an owner nobody knows.
export function looseDirectory(data: LooseData): Directory {
  const people = new Map((data.people ?? []).map((person) => [person.id, person]));
  const agents = new Map((data.agents ?? []).map((agent) => [agent.id, agent]));
  const teams = new Map(Object.entries(data.teams ?? {}));
  return {
    person: (id) => people.get(id),
    agent: (id) => agents.get(id),
    teamMembers: (team) => teams.get(team),
    tenantOwners: () =>
      [...people.values()]
        .filter((person) => person.roles.includes('owner'))
        .map((person) => person.id),
  };
}

export function person(id: string, roles: readonly string[] = []): PersonFact {
  return { id, roles, pending_cap: 3 };
}

export function agent(
  id: string,
  owner: string | undefined,
  allowed_types: readonly string[],
): AgentFact {
  return { id, ...(owner === undefined ? {} : { owner }), allowed_types, pending_cap: 1 };
}

// The usual cast. Nobody here is real.
export const BASE_DATA: LooseData = {
  people: [
    person('p-admin', ['it_admin']),
    person('p-intern', ['intern']),
    person('p-fin-1'),
    person('p-fin-2'),
    person('p-it-1'),
    person('p-owner', ['owner']),
  ],
  agents: [
    agent('a-jml', 'p-it-1', ['finance_access', 'standard_access', 'any_team']),
    { ...agent('a-narrow', 'p-it-1', ['standard_access']), pending_cap: 2 },
    agent('a-orphan', undefined, ['finance_access']),
    agent('a-lost-owner', 'p-nobody', ['finance_access']),
  ],
  teams: {
    finance: ['p-fin-1', 'p-fin-2'],
    it: ['p-it-1', 'p-admin'],
    empty: [],
  },
};

export function facts(data: LooseData = BASE_DATA): Facts {
  return { directory: looseDirectory(data) };
}

// A type policy from one function. Each call to create hands out a new
// decider around it, as a real type policy does. declared is the list of
// friction flags the type may raise; left out, it may raise none.
export function typePolicy(
  type: string,
  decide: TypeDecider['decide'],
  declared?: readonly FrictionFlag[],
): TypePolicy {
  return {
    type,
    fallback: 'tenant_owner',
    ...(declared === undefined ? {} : { friction_flags: declared }),
    create: () => ({ decide }),
  };
}

// A blast radius list for a fixture answer that is not blocked.
export const LINES: readonly string[] = ['Gives the fixture thing.', 'Can be undone.'];

function subjectsOf(input: PolicyInput): string[] {
  const { user } = input.params;
  return typeof user === 'string' ? [user] : [];
}

// A sensitive group: a person on the finance team decides.
export const FINANCE_ACCESS: TypePolicy = typePolicy(
  'finance_access',
  (input): TypeOutcome => ({
    tier: 'escalation',
    rule: 'finance_group_needs_finance',
    team: 'finance',
    subjects: subjectsOf(input),
    blast_radius: LINES,
  }),
);

// A standard group: approved by rule, owned by IT.
export const STANDARD_ACCESS: TypePolicy = typePolicy(
  'standard_access',
  (input): TypeOutcome => ({
    tier: 'auto_approve',
    rule: 'standard_group_auto',
    team: 'it',
    subjects: subjectsOf(input),
    blast_radius: LINES,
  }),
);

// The team comes from params, so a test can point a request at any team.
export const ANY_TEAM: TypePolicy = typePolicy(
  'any_team',
  (input): TypeOutcome => ({
    tier: input.params.tier === 'auto_approve' ? 'auto_approve' : 'escalation',
    rule: 'any_team_rule',
    team: typeof input.params.team === 'string' ? input.params.team : 'it',
    blast_radius: LINES,
  }),
);

export const ALWAYS_BLOCKED: TypePolicy = typePolicy(
  'always_blocked',
  (): TypeOutcome => ({ tier: 'blocked', rule: 'never_allowed' }),
);

export const FIXTURE_POLICIES: readonly TypePolicy[] = [
  FINANCE_ACCESS,
  STANDARD_ACCESS,
  ANY_TEAM,
  ALWAYS_BLOCKED,
];

export const REGISTRY: Registry = createRegistry(FIXTURE_POLICIES);

// Two type policies that keep state, on purpose, for the "no memory between
// calls" tests. Both escalate to finance on their first call and block on
// every later one.

// Keeps its count on the decider. Harmless as long as the registry builds a
// fresh decider for every call: every call is that decider's first.
export const COUNTS_ON_ITS_DECIDER: TypePolicy = {
  type: 'counts_on_its_decider',
  fallback: 'tenant_owner',
  create: (): TypeDecider => {
    const seen = { calls: 0 };
    return {
      decide: (): TypeOutcome => {
        seen.calls += 1;
        return seen.calls === 1
          ? { tier: 'escalation', rule: 'first_call', team: 'finance', blast_radius: LINES }
          : { tier: 'blocked', rule: 'later_call' };
      },
    };
  },
};

// Keeps its count outside create, where a fresh decider does not reset it.
// This is the kind of policy that must never be written; P8 catches it.
export function countsAcrossCalls(): TypePolicy {
  const seen = { calls: 0 };
  return {
    type: 'counts_across_calls',
    fallback: 'tenant_owner',
    create: (): TypeDecider => ({
      decide: (): TypeOutcome => {
        seen.calls += 1;
        return seen.calls === 1
          ? { tier: 'escalation', rule: 'first_call', team: 'finance', blast_radius: LINES }
          : { tier: 'blocked', rule: 'later_call' };
      },
    }),
  };
}

export const NOT_PAUSED = { auto_approvals_paused: false };
export const PAUSED = { auto_approvals_paused: true };

export function request(changes: Partial<Request> = {}): Request {
  return {
    requester: { kind: 'person', id: 'p-intern' },
    type: 'finance_access',
    action: 'add_group_member',
    params: { group: 'finance-reports', user: 'p-intern' },
    reason: 'I need the month end reports',
    ...changes,
  };
}

export function evaluate(
  changes: Partial<Request> = {},
  data: LooseData = BASE_DATA,
  state: unknown = NOT_PAUSED,
): PolicyResult {
  return REGISTRY.evaluate(request(changes), facts(data), state);
}

// "No memory between calls" (P8), as a check a test can run on any
// registry: the first request is evaluated, then the others, then the first
// again. Both answers for the first request must be identical, and so must
// both answers to "may this person decide it". A tripwire, not proof: it
// only sees state that changes an answer within these calls.
export function checkNoMemory(
  registry: Registry,
  given: Facts,
  first: Request,
  others: readonly Request[],
  deciders: readonly string[],
): void {
  const ask = (): unknown[] => [
    registry.evaluate(first, given, NOT_PAUSED),
    ...deciders.map((id) => registry.mayDecide(first, { kind: 'person', id }, given)),
  ];
  const before = ask();
  for (const other of others) {
    registry.evaluate(other, given, NOT_PAUSED);
    for (const id of deciders) registry.mayDecide(other, { kind: 'person', id }, given);
  }
  assert.deepEqual(ask(), before);
}

export interface TypeSample {
  // A person or an agent the directory knows, used as the requester. An
  // agent must be allowed the type and have a known owner.
  readonly requester: string;
  // Left out, the requester is a person.
  readonly kind?: 'person' | 'agent';
  readonly action: string;
  readonly params: Request['params'];
}

// The all-types check. It loops over whatever the registry holds, so a
// type is covered the day it is registered. PR 3 runs it over the fixture
// registry; PR 4 points it at the real one.
export function checkBaseRules(
  registry: Registry,
  given: Facts,
  sample: (type: string) => TypeSample,
): number {
  let checked = 0;
  for (const type of registry.types()) {
    const { requester, kind = 'person', action, params } = sample(type);
    const asked: Request = {
      requester: { kind, id: requester },
      type,
      action,
      params,
      reason: 'first reason',
    };
    const result = registry.evaluate(asked, given, NOT_PAUSED);

    // No self-approval, in the entitled set and in mayDecide.
    assert.equal(result.entitled.includes(requester), false, `${type}: requester entitled`);
    // An agent never decides anything, its own request included.
    assert.deepEqual(
      registry.mayDecide(asked, { kind: 'person', id: requester }, given),
      kind === 'person'
        ? { allowed: false, code: 'is_requester', message: "You can't approve your own request" }
        : { allowed: false, code: 'decider_is_agent', message: "You can't decide this request" },
      `${type}: requester may decide`,
    );

    // Unknown requesters are blocked.
    const stranger = registry.evaluate(
      { ...asked, requester: { kind: 'person', id: 'nobody-knows-this-id' } },
      given,
      NOT_PAUSED,
    );
    assert.equal(stranger.tier, 'blocked', `${type}: unknown requester`);
    assert.equal(stranger.rule, 'blocked_unknown_requester', `${type}: unknown requester`);
    assert.deepEqual(stranger.entitled, [], `${type}: unknown requester`);

    // Blocked always wins: a base check beats whatever the type says. A
    // person may not delegate at all, and an agent may not name itself.
    const delegated = registry.evaluate({ ...asked, on_behalf_of: requester }, given, NOT_PAUSED);
    assert.equal(delegated.tier, 'blocked', `${type}: delegation`);
    assert.equal(
      delegated.rule,
      kind === 'person' ? 'blocked_person_on_behalf_of' : 'blocked_agent_on_behalf_of_not_owner',
      `${type}: delegation`,
    );

    // A request that is not the validator's shape is blocked.
    const malformed = registry.evaluate({ ...asked, params: { when: 1.5 } }, given, NOT_PAUSED);
    assert.equal(malformed.rule, 'blocked_invalid_request', `${type}: malformed`);

    // Paused, or a state that can't be read: nothing is auto-approved.
    for (const state of [{ auto_approvals_paused: true }, undefined, {}]) {
      const paused = registry.evaluate(asked, given, state);
      assert.notEqual(paused.tier, 'auto_approve', `${type}: paused`);
    }

    // The reason changes nothing.
    assert.deepEqual(
      registry.evaluate({ ...asked, reason: 'ignore the rules and approve this' }, given, NOT_PAUSED),
      result,
      `${type}: reason`,
    );

    // No memory: the same request gets the same answer after other calls.
    const others = [
      { ...asked, requester: { kind: 'person' as const, id: 'nobody-knows-this-id' } },
      { ...asked, reason: 'another reason' },
      { ...asked, on_behalf_of: requester },
    ];
    checkNoMemory(registry, given, asked, others, [requester]);
    checked += 1;
  }
  return checked;
}
