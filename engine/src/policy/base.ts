// The base rules: what every request type inherits and none can opt out of
// (proposal B5). The registry runs them around every type policy.
//
// - Unknown or unverifiable parties are blocked.
// - No delegation for persons. An agent may name only its own owner.
// - Nobody decides their own request, a request made on their behalf, a
//   request from an agent they own, or a request that gives them something.
// - The entitled set comes from the team that owns the resource, never from
//   who is asking.
// - Blocked always wins (combine.ts).
//
// Pending caps are the fifth base rule. Here the cap is only a fact in the
// directory; intake counts and enforces it (PR 8).
//
// Everything in this file is a pure function of its arguments.

import type { AgentFact } from '../directory/types.ts';
import type { Request } from '../request/types.ts';
import { combine, RULE_NO_OUTCOME, RULE_PAUSED, RULE_UNKNOWN_TIER } from './combine.ts';
import { ID_PATTERN, NAME_PATTERN } from './names.ts';
import type {
  Decider,
  Facts,
  FrictionFlag,
  MayDecideCode,
  MayDecideResult,
  Outcome,
  PolicyInput,
  PolicyResult,
  Removal,
  RemovalReason,
  Route,
  Tier,
  TypeOutcome,
  TypePolicy,
} from './types.ts';

export const RULES = {
  unknown_requester: 'blocked_unknown_requester',
  unknown_type: 'blocked_unknown_type',
  agent_no_owner: 'blocked_agent_no_owner',
  type_not_allowed_for_agent: 'blocked_type_not_allowed_for_agent',
  person_on_behalf_of: 'blocked_person_on_behalf_of',
  agent_on_behalf_of_not_owner: 'blocked_agent_on_behalf_of_not_owner',
  unknown_on_behalf_of: 'blocked_unknown_on_behalf_of',
  invalid_type_outcome: 'blocked_invalid_type_outcome',
  unknown_team: 'blocked_unknown_team',
  fallback_no_eligible_decider: 'escalated_fallback_no_eligible_decider',
  no_eligible_decider: 'blocked_no_eligible_decider',
  paused: RULE_PAUSED,
} as const;

// The names only the base rules may use.
const RESERVED_RULES: ReadonlySet<string> = new Set([
  ...Object.values(RULES),
  RULE_NO_OUTCOME,
  RULE_UNKNOWN_TIER,
]);

const TIERS: readonly string[] = ['auto_approve', 'escalation', 'blocked'];

type BarrierCode = Exclude<MayDecideCode, 'not_entitled'>;

const REMOVAL_REASONS: Readonly<Record<BarrierCode, RemovalReason>> = {
  decider_is_agent: 'member_is_agent',
  decider_unknown: 'member_unknown',
  is_requester: 'requester_cannot_decide_own_request',
  is_on_behalf_of: 'on_behalf_of_cannot_decide',
  is_agent_owner: 'agent_owner_cannot_decide_own_agent',
  is_subject: 'subject_cannot_decide',
};

// Fixed text. A message never carries an id or anything else a caller sent.
const MESSAGES: Readonly<Record<MayDecideCode, string>> = {
  decider_is_agent: 'Agents never decide requests',
  decider_unknown: "You are not in the directory, so you can't decide requests",
  is_requester: "You can't approve your own request",
  is_on_behalf_of: "You can't decide a request made on your behalf",
  is_agent_owner: "You can't decide a request from an agent you own",
  is_subject: "You can't decide a request that gives you access",
  not_entitled: 'You are not entitled to decide this request',
};

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
}

// Picks the fields policy may see, one by one, into a new object. The
// reason is not picked, so nothing after this line can read it. params is
// a frozen copy, so a type policy can't change the request it is judging.
export function toPolicyInput(request: Request): PolicyInput {
  return Object.freeze({
    requester: Object.freeze({
      kind: request.requester.kind,
      id: request.requester.id,
    }),
    type: request.type,
    action: request.action,
    params: deepFreeze(JSON.parse(JSON.stringify(request.params)) as PolicyInput['params']),
    ...(request.on_behalf_of === undefined
      ? {}
      : { on_behalf_of: request.on_behalf_of }),
  });
}

interface Findings {
  readonly outcomes: Outcome[];
  readonly friction: FrictionFlag[];
}

// The agent's owner, only if that owner is a known person.
function knownOwner(agent: AgentFact, facts: Facts): string | undefined {
  const { owner } = agent;
  if (owner === undefined) return undefined;
  if (facts.directory.person(owner) === undefined) return undefined;
  if (facts.directory.agent(owner) !== undefined) return undefined;
  return owner;
}

// The checks that block before any type policy runs. Each one that fires
// adds a blocked outcome; the first is the one that names the result.
function baseChecks(input: PolicyInput, facts: Facts, typeKnown: boolean): Findings {
  const { directory } = facts;
  const { requester, on_behalf_of } = input;
  const outcomes: Outcome[] = [];
  const friction: FrictionFlag[] = [];
  const block = (rule: string): void => {
    outcomes.push({ tier: 'blocked', rule });
  };

  // A requester is looked up under the kind it claims and no other, so an
  // agent's id sent as a person is unknown.
  const person = requester.kind === 'person' ? directory.person(requester.id) : undefined;
  const agent = requester.kind === 'agent' ? directory.agent(requester.id) : undefined;
  // One id is one thing. An id the directory holds as both a person and an
  // agent can't be told apart, so it is not known as either.
  const both =
    directory.person(requester.id) !== undefined &&
    directory.agent(requester.id) !== undefined;
  if (both || (person === undefined && agent === undefined)) {
    // Nothing more is checked and no friction flag is raised, or anyone
    // could fill the record with reports by sending made-up types.
    block(RULES.unknown_requester);
    return { outcomes, friction };
  }

  if (!typeKnown) {
    block(RULES.unknown_type);
    friction.push({ blocked_on: 'unknown_type', code: 'unknown_type' });
  }

  if (agent !== undefined) {
    if (knownOwner(agent, facts) === undefined) {
      block(RULES.agent_no_owner);
      friction.push({ blocked_on: 'missing_fact', code: 'agent_owner' });
    }
    // The agent's own list and nothing else. Its owner's access is never
    // read here: on_behalf_of grants nothing.
    if (!agent.allowed_types.includes(input.type)) {
      block(RULES.type_not_allowed_for_agent);
    }
  }

  if (on_behalf_of !== undefined) {
    if (agent === undefined) {
      // No delegation for persons in Mark 1, not even to themselves.
      block(RULES.person_on_behalf_of);
    } else if (on_behalf_of !== agent.owner) {
      block(RULES.agent_on_behalf_of_not_owner);
    }
    if (directory.person(on_behalf_of) === undefined) {
      block(RULES.unknown_on_behalf_of);
    }
  }

  return { outcomes, friction };
}

// A type policy's answer is checked like any other input.
function readTypeOutcome(answer: unknown): TypeOutcome | undefined {
  if (typeof answer !== 'object' || answer === null) return undefined;
  const { tier, rule, team, subjects } = answer as Record<string, unknown>;
  if (typeof tier !== 'string' || !TIERS.includes(tier)) return undefined;
  if (typeof rule !== 'string' || !NAME_PATTERN.test(rule)) return undefined;
  // A type can't sign its answer with a base rule's name.
  if (RESERVED_RULES.has(rule)) return undefined;
  if (tier !== 'blocked' || team !== undefined) {
    if (typeof team !== 'string' || !NAME_PATTERN.test(team)) return undefined;
  }
  if (subjects !== undefined) {
    if (
      !Array.isArray(subjects) ||
      !subjects.every((id) => typeof id === 'string' && ID_PATTERN.test(id))
    ) {
      return undefined;
    }
  }
  return {
    tier: tier as Tier,
    rule,
    ...(team === undefined ? {} : { team }),
    subjects: subjects === undefined ? [] : [...(subjects as string[])],
  };
}

interface Considered {
  readonly findings: Findings;
  // The checked answer of the type policy, when it ran and answered well.
  readonly typeOutcome: TypeOutcome | undefined;
}

// Runs the base checks, then the type policy only if none of them fired.
function consider(
  policy: TypePolicy | undefined,
  input: PolicyInput,
  facts: Facts,
): Considered {
  const findings = baseChecks(input, facts, policy !== undefined);
  if (findings.outcomes.length > 0 || policy === undefined) {
    return { findings, typeOutcome: undefined };
  }
  // The type policy gets its own frozen view of the facts. The base rules
  // keep reading the facts they were given, so a type policy can't swap
  // the directory under them.
  const view: Facts = Object.freeze({ directory: facts.directory });
  const typeOutcome = readTypeOutcome(policy.decide(input, view));
  if (typeOutcome === undefined) {
    findings.outcomes.push({ tier: 'blocked', rule: RULES.invalid_type_outcome });
    return { findings, typeOutcome: undefined };
  }
  findings.outcomes.push({ tier: typeOutcome.tier, rule: typeOutcome.rule });
  return { findings, typeOutcome };
}

interface Screening {
  readonly input: PolicyInput;
  readonly facts: Facts;
  readonly subjects: readonly string[];
}

// Why this id may not decide this request, apart from not being on the
// list. Empty means nothing stands in the way. The entitled set and
// mayDecide both use this one function, so they can't disagree.
function barriers(screening: Screening, id: string): BarrierCode[] {
  const { input, facts, subjects } = screening;
  const { directory } = facts;
  // Agents never decide (proposal A4, principle 1).
  if (directory.agent(id) !== undefined) return ['decider_is_agent'];
  if (directory.person(id) === undefined) return ['decider_unknown'];
  const codes: BarrierCode[] = [];
  if (id === input.requester.id) codes.push('is_requester');
  if (id === input.on_behalf_of) codes.push('is_on_behalf_of');
  const agent =
    input.requester.kind === 'agent' ? directory.agent(input.requester.id) : undefined;
  if (agent !== undefined && id === agent.owner) codes.push('is_agent_owner');
  if (subjects.includes(id)) codes.push('is_subject');
  return codes;
}

interface Screened {
  readonly entitled: string[];
  readonly removals: Removal[];
}

function screen(
  screening: Screening,
  candidates: readonly string[],
  from: 'team' | 'fallback',
): Screened {
  const entitled: string[] = [];
  const removals: Removal[] = [];
  for (const id of [...new Set(candidates)].sort()) {
    const codes = barriers(screening, id);
    if (codes.length === 0) entitled.push(id);
    // Every reason is listed, so a removal is never silent.
    for (const code of codes) {
      removals.push({ id, from, reason: REMOVAL_REASONS[code] });
    }
  }
  return { entitled, removals };
}

interface Routed {
  readonly route: Route;
  // Set when routing itself changes the tier.
  readonly rule: string | undefined;
  readonly blocked: boolean;
  readonly entitled: readonly string[];
  readonly removals: readonly Removal[];
  readonly friction: readonly FrictionFlag[];
}

const NO_DECIDER: FrictionFlag = { blocked_on: 'other', code: 'no_eligible_decider' };

// Who may decide: the owning team minus the removals. If nobody is left,
// the fallback (the tenant Owners) minus the same removals. If nobody is
// left there either, the request is blocked.
function routeRequest(
  screening: Screening,
  team: string,
  policy: TypePolicy,
): Routed {
  const { directory } = screening.facts;
  const members = directory.teamMembers(team);
  if (members === undefined) {
    // A team the directory doesn't know is a fact that can't be checked.
    // That is not the same as a known team with nobody in it.
    return {
      route: 'none',
      rule: RULES.unknown_team,
      blocked: true,
      entitled: [],
      removals: [],
      friction: [{ blocked_on: 'missing_fact', code: 'owning_team' }],
    };
  }
  const fromTeam = screen(screening, members, 'team');
  if (fromTeam.entitled.length > 0) {
    return {
      route: 'team',
      rule: undefined,
      blocked: false,
      entitled: fromTeam.entitled,
      removals: fromTeam.removals,
      friction: [],
    };
  }
  const owners = policy.fallback === 'tenant_owner' ? directory.tenantOwners() : [];
  const fromFallback = screen(screening, owners, 'fallback');
  const removals = [...fromTeam.removals, ...fromFallback.removals];
  if (fromFallback.entitled.length > 0) {
    return {
      route: 'fallback',
      rule: RULES.fallback_no_eligible_decider,
      blocked: false,
      entitled: fromFallback.entitled,
      removals,
      friction: [NO_DECIDER],
    };
  }
  return {
    route: 'none',
    rule: RULES.no_eligible_decider,
    blocked: true,
    entitled: [],
    removals,
    friction: [NO_DECIDER],
  };
}

function frozen(result: PolicyResult): PolicyResult {
  return Object.freeze({
    tier: result.tier,
    rule: result.rule,
    fired: Object.freeze([...result.fired]),
    route: result.route,
    team: result.team,
    entitled: Object.freeze([...result.entitled]),
    removals: Object.freeze(result.removals.map((removal) => Object.freeze({ ...removal }))),
    friction: Object.freeze(result.friction.map((flag) => Object.freeze({ ...flag }))),
  });
}

// One evaluation. policy is undefined when the registry doesn't know the
// request type. paused is the kill switch input (see combine).
export function evaluateWithBase(
  policy: TypePolicy | undefined,
  request: Request,
  facts: Facts,
  paused: unknown,
): PolicyResult {
  const input = toPolicyInput(request);
  const { findings, typeOutcome } = consider(policy, input, facts);
  const fired = findings.outcomes.map((outcome) => outcome.rule);
  const combined = combine(findings.outcomes, paused);
  if (combined.rule === RULES.paused) fired.push(RULES.paused);

  const team = typeOutcome?.team;
  if (
    combined.tier === 'blocked' ||
    policy === undefined ||
    typeOutcome === undefined ||
    team === undefined
  ) {
    // Default deny: without a checked answer and a team there is nobody to
    // send the request to, whatever tier came out.
    return frozen({
      tier: 'blocked',
      rule: combined.tier === 'blocked' ? combined.rule : RULES.invalid_type_outcome,
      fired,
      route: 'none',
      team: team ?? null,
      entitled: [],
      removals: [],
      friction: findings.friction,
    });
  }

  const screening: Screening = {
    input,
    facts,
    subjects: typeOutcome.subjects ?? [],
  };
  const routed = routeRequest(screening, team, policy);
  if (routed.rule !== undefined) fired.push(routed.rule);
  const friction = [...findings.friction, ...routed.friction];
  if (routed.blocked) {
    return frozen({
      tier: 'blocked',
      rule: routed.rule ?? RULES.no_eligible_decider,
      fired,
      route: 'none',
      team,
      entitled: [],
      removals: routed.removals,
      friction,
    });
  }
  // The fallback is an escalation whatever the tier was: an auto-approval
  // that nobody could revoke goes to a person instead (proposal A4,
  // principle 4).
  const viaFallback = routed.route === 'fallback';
  return frozen({
    tier: viaFallback ? 'escalation' : combined.tier,
    rule: viaFallback ? RULES.fallback_no_eligible_decider : combined.rule,
    fired,
    route: routed.route,
    team,
    entitled: routed.entitled,
    removals: routed.removals,
    friction,
  });
}

function refuse(code: MayDecideCode): MayDecideResult {
  return Object.freeze({ allowed: false, code, message: MESSAGES[code] });
}

// May this decider decide this request, given the facts as they are now?
// A pure function; PR 9 calls it on every decision and records a refusal.
// The specific reason comes before not_entitled, so the message helps.
export function mayDecideWithBase(
  policy: TypePolicy | undefined,
  request: Request,
  decider: Decider,
  facts: Facts,
): MayDecideResult {
  if (decider.kind !== 'person') return refuse('decider_is_agent');
  const input = toPolicyInput(request);
  const { findings, typeOutcome } = consider(policy, input, facts);
  const screening: Screening = {
    input,
    facts,
    subjects: typeOutcome?.subjects ?? [],
  };
  const [first] = barriers(screening, decider.id);
  if (first !== undefined) return refuse(first);

  const team = typeOutcome?.team;
  if (
    combine(findings.outcomes, true).tier === 'blocked' ||
    policy === undefined ||
    typeOutcome === undefined ||
    team === undefined
  ) {
    return refuse('not_entitled');
  }
  const routed = routeRequest(screening, team, policy);
  if (routed.blocked || !routed.entitled.includes(decider.id)) {
    return refuse('not_entitled');
  }
  return Object.freeze({ allowed: true });
}
