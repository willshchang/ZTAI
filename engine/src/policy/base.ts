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

import { canonicalize } from '../canonical/canonical.ts';
import type { AgentFact, Directory, PersonFact } from '../directory/types.ts';
import { ID_PATTERN, NAME_PATTERN } from '../name-rules/name-rules.ts';
import { combine, RULE_NO_OUTCOME, RULE_PAUSED, RULE_UNKNOWN_TIER } from './combine.ts';
import type {
  Facts,
  FactsStep,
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
  invalid_request: 'blocked_invalid_request',
  unknown_requester: 'blocked_unknown_requester',
  unknown_type: 'blocked_unknown_type',
  agent_no_owner: 'blocked_agent_no_owner',
  type_not_allowed_for_agent: 'blocked_type_not_allowed_for_agent',
  person_on_behalf_of: 'blocked_person_on_behalf_of',
  agent_on_behalf_of_not_owner: 'blocked_agent_on_behalf_of_not_owner',
  unknown_on_behalf_of: 'blocked_unknown_on_behalf_of',
  type_policy_error: 'blocked_type_policy_error',
  invalid_type_outcome: 'blocked_invalid_type_outcome',
  unknown_team: 'blocked_unknown_team',
  fallback_no_eligible_decider: 'escalated_fallback_no_eligible_decider',
  no_eligible_decider: 'blocked_no_eligible_decider',
  paused: RULE_PAUSED,
  no_outcome: RULE_NO_OUTCOME,
  unknown_tier: RULE_UNKNOWN_TIER,
} as const;

// The names only the base rules may use.
const RESERVED_RULES: ReadonlySet<string> = new Set(Object.values(RULES));

const TIERS: readonly string[] = ['auto_approve', 'escalation', 'blocked'];

const BLOCKED_ON: readonly string[] = ['missing_fact', 'unknown_type', 'other'];

// The friction codes only the base rules may raise. A type can't declare
// one of them (registry.ts).
export const BASE_FRICTION_CODES: readonly string[] = Object.freeze([
  'unknown_type',
  'agent_owner',
  'type_policy_error',
  'invalid_type_outcome',
  'owning_team',
  'no_eligible_decider',
]);

// A blast radius list is one to three lines. A line is printable ASCII and
// long enough for the longest id (255) with the fixed text around it.
const MAX_LINES = 3;
const LINE_PATTERN = /^[\x20-\x7E]{1,400}$/;

// What the requester is told. Fixed and general on purpose: the rule name
// stays on the record, and the notice must not help anyone map the system.
// So an unknown requester is not told it is unknown, a type that does not
// exist reads the same as one an agent may not ask for, and all three
// on_behalf_of rules read the same.
const NOT_COMPLETED = "This request can't be completed.";
const NOT_AVAILABLE = "This request type isn't available.";
const NO_ON_BEHALF_OF = "On behalf of isn't allowed for this request.";
const TECHNICAL =
  "This request couldn't be completed because of a technical issue. It has been reported.";
const WAITING = 'This request is waiting for a decision.';

export const NOTICES: Readonly<Record<string, string>> = Object.freeze({
  [RULES.invalid_request]: "This request isn't in a format the engine accepts.",
  [RULES.unknown_requester]: NOT_COMPLETED,
  [RULES.agent_no_owner]: NOT_COMPLETED,
  [RULES.unknown_type]: NOT_AVAILABLE,
  [RULES.type_not_allowed_for_agent]: NOT_AVAILABLE,
  [RULES.person_on_behalf_of]: NO_ON_BEHALF_OF,
  [RULES.agent_on_behalf_of_not_owner]: NO_ON_BEHALF_OF,
  [RULES.unknown_on_behalf_of]: NO_ON_BEHALF_OF,
  [RULES.type_policy_error]: TECHNICAL,
  [RULES.invalid_type_outcome]: TECHNICAL,
  [RULES.unknown_team]: TECHNICAL,
  [RULES.no_outcome]: TECHNICAL,
  [RULES.unknown_tier]: TECHNICAL,
  [RULES.no_eligible_decider]: "This request can't be decided. It has been reported.",
  [RULES.fallback_no_eligible_decider]: WAITING,
  [RULES.paused]: WAITING,
});

// For a rule a type policy named, the notice goes by tier alone.
export const TIER_NOTICES: Readonly<Record<Tier, string>> = Object.freeze({
  blocked: "This request isn't allowed by policy.",
  escalation: WAITING,
  auto_approve: 'This request was approved by policy.',
});

function noticeFor(tier: Tier, rule: string): string {
  return Object.hasOwn(NOTICES, rule) ? (NOTICES[rule] ?? TIER_NOTICES[tier]) : TIER_NOTICES[tier];
}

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
// The first three share one text, so an answer doesn't tell a stranger
// whether an id is in the directory. The code still says which it was.
const CANT_DECIDE = "You can't decide this request";
export const MESSAGES: Readonly<Record<MayDecideCode, string>> = {
  decider_is_agent: CANT_DECIDE,
  decider_unknown: CANT_DECIDE,
  not_entitled: CANT_DECIDE,
  is_requester: "You can't approve your own request",
  is_on_behalf_of: "You can't decide a request made on your behalf",
  is_agent_owner: "You can't decide a request from an agent you own",
  is_subject: "You can't decide a request that gives you access",
};

// The directory failed while policy was reading it. Not a decision: the
// caller gets this one named error, with the step that failed and the
// original error as its cause. The message never carries an id.
export class PolicyFactsError extends Error {
  readonly step: FactsStep;

  constructor(step: FactsStep, cause: unknown) {
    super(`the directory failed at step ${step}`, { cause });
    this.name = 'PolicyFactsError';
    this.step = step;
  }
}

// Every directory read goes through here, so a failure always says where.
interface Lookups {
  person(step: FactsStep, id: string): PersonFact | undefined;
  agent(step: FactsStep, id: string): AgentFact | undefined;
  team(step: FactsStep, team: string): readonly string[] | undefined;
  owners(step: FactsStep): readonly string[];
}

// What a snapshot answers for a directory answer of the wrong shape.
const WRONG_SHAPE: unique symbol = Symbol('wrong shape');

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// A frozen copy of a list of ids. The copy is made first and the copy is
// what gets checked, so what was checked is what is used.
function idList(value: unknown): readonly string[] | typeof WRONG_SHAPE {
  if (!Array.isArray(value)) return WRONG_SHAPE;
  const copy: unknown[] = [...value];
  if (!copy.every((id) => typeof id === 'string')) return WRONG_SHAPE;
  return Object.freeze(copy as string[]);
}

// Read once. Within one evaluation every fact is read from the directory a
// single time and kept as a frozen copy: the directory itself, each of its
// four methods, each person, agent and team that is asked about, and each
// field of an answer. A check and the use that follows it always see the
// same value, even if the directory would answer differently when asked
// again.
function lookupsOf(facts: Facts): Lookups {
  // All four methods are bound up front, so a directory that is missing
  // one is not a directory: every lookup fails, starting with the first.
  let source: Directory | undefined;
  let unreadable: unknown;
  try {
    const { directory } = facts;
    source = {
      person: directory.person.bind(directory),
      agent: directory.agent.bind(directory),
      teamMembers: directory.teamMembers.bind(directory),
      tenantOwners: directory.tenantOwners.bind(directory),
    };
  } catch (cause) {
    // Reported by the first lookup, with its step.
    unreadable = cause;
  }
  const from = (): Directory => {
    if (source === undefined) throw unreadable;
    return source;
  };
  const attempt = <T>(
    step: FactsStep,
    read: (directory: Directory) => unknown,
    snapshot: (raw: unknown) => T | typeof WRONG_SHAPE,
  ): T => {
    let value: T | typeof WRONG_SHAPE;
    try {
      // Copying the answer can fail too (an answer that throws when it is
      // looked at), so it sits inside the same guard.
      value = snapshot(read(from()));
    } catch (cause) {
      throw new PolicyFactsError(step, cause);
    }
    // An answer of the wrong shape is a failed lookup too.
    if (value === WRONG_SHAPE) {
      throw new PolicyFactsError(step, new TypeError('the directory answer has the wrong shape'));
    }
    return value;
  };
  // Asks once per key and remembers the answer for the rest of the call.
  const once = <T>(seen: Map<string, T>, key: string, ask: () => T): T => {
    if (seen.has(key)) return seen.get(key) as T;
    const answer = ask();
    seen.set(key, answer);
    return answer;
  };

  const personCopy = (raw: unknown): PersonFact | undefined | typeof WRONG_SHAPE => {
    if (raw === undefined) return undefined;
    if (!isRecord(raw)) return WRONG_SHAPE;
    const { id, roles, pending_cap } = raw;
    return Object.freeze({
      id,
      roles: Array.isArray(roles) ? Object.freeze([...(roles as unknown[])]) : roles,
      pending_cap,
    }) as PersonFact;
  };
  const agentCopy = (raw: unknown): AgentFact | undefined | typeof WRONG_SHAPE => {
    if (raw === undefined) return undefined;
    if (!isRecord(raw)) return WRONG_SHAPE;
    const { id, owner, allowed_types, pending_cap } = raw;
    const allowed = idList(allowed_types);
    if (allowed === WRONG_SHAPE) return WRONG_SHAPE;
    // An owner that is not an id (null, a number) is no owner: the agent is
    // blocked as having none, which is a decision, not a directory failure.
    return Object.freeze({
      id,
      ...(typeof owner === 'string' ? { owner } : {}),
      allowed_types: allowed,
      pending_cap,
    }) as AgentFact;
  };
  const teamCopy = (raw: unknown): readonly string[] | undefined | typeof WRONG_SHAPE =>
    raw === undefined ? undefined : idList(raw);

  const people = new Map<string, PersonFact | undefined>();
  const agents = new Map<string, AgentFact | undefined>();
  const teams = new Map<string, readonly string[] | undefined>();
  const owners = new Map<string, readonly string[]>();
  return {
    person: (step, id) =>
      once(people, id, () => attempt(step, (directory) => directory.person(id), personCopy)),
    agent: (step, id) =>
      once(agents, id, () => attempt(step, (directory) => directory.agent(id), agentCopy)),
    team: (step, team) =>
      once(teams, team, () => attempt(step, (directory) => directory.teamMembers(team), teamCopy)),
    owners: (step) =>
      once(owners, 'owners', () => attempt(step, (directory) => directory.tenantOwners(), idList)),
  };
}

// What a getter leaves behind when a field is read: it is never run.
const REFUSED: unique symbol = Symbol('refused');

// Reads one own property without running any code. A getter gives REFUSED,
// a missing property gives undefined.
function ownData(holder: unknown, key: string): unknown {
  if (typeof holder !== 'object' || holder === null) return REFUSED;
  let property: PropertyDescriptor | undefined;
  try {
    property = Object.getOwnPropertyDescriptor(holder, key);
  } catch {
    // Only a Proxy can throw here. It is refused like a getter.
    return REFUSED;
  }
  if (property === undefined) return undefined;
  return 'value' in property ? property.value : REFUSED;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
}

// Picks the fields policy may see, one by one, into a new object, or
// returns undefined if the request is not the shape the validator produces
// (request/validate.ts). The reason is not picked and not even read, so
// nothing after this line can see it.
//
// Read once. Every field is read a single time, here, and the frozen copy
// this returns is the only thing the registry and the rules look at
// afterwards. The registry picks the type policy from this copy's type, so
// the type that picks the policy and the type the rules check can never
// differ.
//
// A getter is refused, not called, and no method of the request is called
// (no toJSON). params is copied through canonical JSON, which refuses
// anything it can't write one way only (a float, undefined, a function, an
// object that is not plain) and converts nothing (ADR 0006). The copy is
// frozen, so a type policy can't change the request it is judging.
//
// One kind of caller code can still run: the traps of a request built as a
// Proxy (or of a Proxy nested inside it), when it is looked at. They can't
// change the outcome after the read. No field of the request is read
// twice, and params ends up as one plain copy that nothing reads the
// original of again. (While it builds that copy, canonical JSON looks at an
// array's length more than once; a Proxy that lies about it only changes
// what goes into the one copy.) A trap that throws counts as "not the
// shape", like anything else that goes wrong while reading.
export function toPolicyInput(request: unknown): PolicyInput | undefined {
  try {
    return pickPolicyInput(request);
  } catch {
    return undefined;
  }
}

function pickPolicyInput(request: unknown): PolicyInput | undefined {
  const requester = ownData(request, 'requester');
  const kind = ownData(requester, 'kind');
  const id = ownData(requester, 'id');
  const type = ownData(request, 'type');
  const action = ownData(request, 'action');
  const on_behalf_of = ownData(request, 'on_behalf_of');
  if (kind !== 'person' && kind !== 'agent') return undefined;
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) return undefined;
  if (typeof type !== 'string' || !NAME_PATTERN.test(type)) return undefined;
  if (typeof action !== 'string' || !NAME_PATTERN.test(action)) return undefined;
  if (
    on_behalf_of !== undefined &&
    (typeof on_behalf_of !== 'string' || !ID_PATTERN.test(on_behalf_of))
  ) {
    return undefined;
  }
  // canonicalize throws on anything it refuses; toPolicyInput turns that
  // into "not the shape".
  const params: unknown = JSON.parse(canonicalize(ownData(request, 'params')));
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    return undefined;
  }
  return Object.freeze({
    requester: Object.freeze({ kind, id }),
    type,
    action,
    params: deepFreeze(params as PolicyInput['params']),
    ...(on_behalf_of === undefined ? {} : { on_behalf_of }),
  });
}

interface Findings {
  readonly outcomes: Outcome[];
  readonly friction: FrictionFlag[];
}

// The agent's owner, only if that owner is a known person.
function knownOwner(agent: AgentFact, lookups: Lookups): string | undefined {
  const { owner } = agent;
  if (owner === undefined) return undefined;
  if (lookups.person('agent_owner_lookup', owner) === undefined) return undefined;
  if (lookups.agent('agent_owner_lookup', owner) !== undefined) return undefined;
  return owner;
}

// The checks that block before any type policy runs. Each one that fires
// adds a blocked outcome; the first is the one that names the result.
function baseChecks(input: PolicyInput, lookups: Lookups, typeKnown: boolean): Findings {
  const { requester, on_behalf_of } = input;
  const outcomes: Outcome[] = [];
  const friction: FrictionFlag[] = [];
  const block = (rule: string): void => {
    outcomes.push({ tier: 'blocked', rule });
  };

  // A requester is looked up under the kind it claims and no other, so an
  // agent's id sent as a person is unknown.
  const asPerson = lookups.person('requester_lookup', requester.id);
  const asAgent = lookups.agent('requester_lookup', requester.id);
  const person = requester.kind === 'person' ? asPerson : undefined;
  const agent = requester.kind === 'agent' ? asAgent : undefined;
  // One id is one thing. An id the directory holds as both a person and an
  // agent can't be told apart, so it is not known as either.
  const both = asPerson !== undefined && asAgent !== undefined;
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
    if (knownOwner(agent, lookups) === undefined) {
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
    if (lookups.person('on_behalf_of_lookup', on_behalf_of) === undefined) {
      block(RULES.unknown_on_behalf_of);
    }
  }

  return { outcomes, friction };
}

// A frozen copy of a list of friction flags, or undefined if it is not one.
// Each flag is read once, into a new object, and the copy is what gets
// checked and used. The registry reads a type's declared flags with it, and
// the base rules read the flags on a type's answer.
export function readFrictionFlags(value: unknown): readonly FrictionFlag[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const flags: FrictionFlag[] = [];
  for (const raw of [...(value as unknown[])]) {
    if (!isRecord(raw)) return undefined;
    const { blocked_on, code } = raw;
    if (typeof blocked_on !== 'string' || !BLOCKED_ON.includes(blocked_on)) return undefined;
    if (typeof code !== 'string' || !NAME_PATTERN.test(code)) return undefined;
    flags.push(Object.freeze({ blocked_on: blocked_on as FrictionFlag['blocked_on'], code }));
  }
  return Object.freeze(flags);
}

// A frozen copy of a blast radius list, or WRONG_SHAPE.
function lineList(value: unknown): readonly string[] | typeof WRONG_SHAPE {
  const lines = idList(value);
  if (lines === WRONG_SHAPE) return WRONG_SHAPE;
  if (lines.length < 1 || lines.length > MAX_LINES) return WRONG_SHAPE;
  if (!lines.every((line) => LINE_PATTERN.test(line))) return WRONG_SHAPE;
  return lines;
}

// A type policy's answer is checked like any other input. declared is the
// list of friction flags the type may raise.
function readTypeOutcome(
  answer: unknown,
  declared: readonly FrictionFlag[],
): TypeOutcome | undefined {
  if (typeof answer !== 'object' || answer === null) return undefined;
  const { tier, rule, team, subjects, blast_radius, friction } = answer as Record<
    string,
    unknown
  >;
  if (typeof tier !== 'string' || !TIERS.includes(tier)) return undefined;
  if (typeof rule !== 'string' || !NAME_PATTERN.test(rule)) return undefined;
  // A type can't sign its answer with a base rule's name.
  if (RESERVED_RULES.has(rule)) return undefined;
  if (tier !== 'blocked' || team !== undefined) {
    if (typeof team !== 'string' || !NAME_PATTERN.test(team)) return undefined;
  }
  // The list is copied first and the copy is what gets checked and used.
  let named: readonly string[] = [];
  if (subjects !== undefined) {
    const copy = idList(subjects);
    if (copy === WRONG_SHAPE || !copy.every((id) => ID_PATTERN.test(id))) {
      return undefined;
    }
    named = copy;
  }
  // An answer that is not blocked must say what it gives. A blocked one
  // needs no list, but a list it sends is checked all the same.
  let lines: readonly string[] = [];
  if (tier !== 'blocked' || blast_radius !== undefined) {
    const checked = lineList(blast_radius);
    if (checked === WRONG_SHAPE) return undefined;
    lines = checked;
  }
  // A type raises a friction flag only on a blocked answer, and only a flag
  // it declared, with the same blocked_on and the same code. Otherwise any
  // type could fill the record with reports (threat model E11).
  let flags: readonly FrictionFlag[] = [];
  if (friction !== undefined) {
    const raised = readFrictionFlags(friction);
    if (raised === undefined) return undefined;
    if (raised.length > 0 && tier !== 'blocked') return undefined;
    const isDeclared = (flag: FrictionFlag): boolean =>
      declared.some((one) => one.code === flag.code && one.blocked_on === flag.blocked_on);
    if (!raised.every(isDeclared)) return undefined;
    // Each flag once: a type can't repeat one to fill the record.
    if (new Set(raised.map((flag) => flag.code)).size !== raised.length) return undefined;
    flags = raised;
  }
  return {
    tier: tier as Tier,
    rule,
    ...(team === undefined ? {} : { team }),
    subjects: named,
    blast_radius: lines,
    friction: flags,
  };
}

interface Considered {
  readonly findings: Findings;
  // The checked answer of the type policy, when it ran and answered well.
  readonly typeOutcome: TypeOutcome | undefined;
  // The type policy threw.
  readonly failed: boolean;
}

// The type policy's own frozen view of the facts. The base rules keep
// reading the facts they were given, so a type policy can't swap the
// directory under them.
function viewFor(lookups: Lookups): Facts {
  const step: FactsStep = 'type_policy_lookup';
  const directory: Directory = Object.freeze({
    person: (id: string) => lookups.person(step, id),
    agent: (id: string) => lookups.agent(step, id),
    teamMembers: (team: string) => lookups.team(step, team),
    tenantOwners: () => lookups.owners(step),
  });
  return Object.freeze({ directory });
}

// Runs the base checks, then the type policy only if none of them fired.
function consider(
  policy: TypePolicy | undefined,
  input: PolicyInput,
  lookups: Lookups,
): Considered {
  const findings = baseChecks(input, lookups, policy !== undefined);
  if (findings.outcomes.length > 0 || policy === undefined) {
    return { findings, typeOutcome: undefined, failed: false };
  }
  let typeOutcome: TypeOutcome | undefined;
  try {
    // A fresh decider for this one call, dropped when the call ends, so a
    // type policy has no memory between requests. Reading its answer is
    // inside the guard as well: an answer can throw when it is looked at.
    typeOutcome = readTypeOutcome(
      policy.create().decide(input, viewFor(lookups)),
      policy.friction_flags ?? [],
    );
  } catch (error) {
    // A directory failure is not the type policy's fault: it goes up as it
    // is. Anything else is a broken type policy. It never grants and never
    // escapes: the request is blocked and flagged for a friction report.
    if (error instanceof PolicyFactsError) throw error;
    findings.outcomes.push({ tier: 'blocked', rule: RULES.type_policy_error });
    findings.friction.push({ blocked_on: 'other', code: 'type_policy_error' });
    return { findings, typeOutcome: undefined, failed: true };
  }
  if (typeOutcome === undefined) {
    // An answer that can't be read is a fault in the type policy too, so it
    // is flagged: the requester's notice says it has been reported.
    findings.outcomes.push({ tier: 'blocked', rule: RULES.invalid_type_outcome });
    findings.friction.push({ blocked_on: 'other', code: 'invalid_type_outcome' });
    return { findings, typeOutcome: undefined, failed: false };
  }
  findings.outcomes.push({ tier: typeOutcome.tier, rule: typeOutcome.rule });
  findings.friction.push(...(typeOutcome.friction ?? []));
  return { findings, typeOutcome, failed: false };
}

interface Screening {
  readonly input: PolicyInput;
  readonly lookups: Lookups;
  readonly subjects: readonly string[];
}

// Why this id may not decide this request, apart from not being on the
// list. Empty means nothing stands in the way. The entitled set and
// mayDecide both use this one function, so they can't disagree.
function barriers(screening: Screening, id: string): BarrierCode[] {
  const { input, lookups, subjects } = screening;
  // Agents never decide (proposal A4, principle 1).
  if (lookups.agent('decider_lookup', id) !== undefined) return ['decider_is_agent'];
  if (lookups.person('decider_lookup', id) === undefined) return ['decider_unknown'];
  const codes: BarrierCode[] = [];
  if (id === input.requester.id) codes.push('is_requester');
  if (id === input.on_behalf_of) codes.push('is_on_behalf_of');
  const agent =
    input.requester.kind === 'agent'
      ? lookups.agent('requester_lookup', input.requester.id)
      : undefined;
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
  const { lookups } = screening;
  const members = lookups.team('owning_team_members', team);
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
  const owners = policy.fallback === 'tenant_owner' ? lookups.owners('fallback_members') : [];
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

// Freezes a result and adds the requester's notice for its rule.
function frozen(result: Omit<PolicyResult, 'notice'>): PolicyResult {
  return Object.freeze({
    tier: result.tier,
    rule: result.rule,
    notice: noticeFor(result.tier, result.rule),
    fired: Object.freeze([...result.fired]),
    route: result.route,
    team: result.team,
    entitled: Object.freeze([...result.entitled]),
    blast_radius: Object.freeze([...result.blast_radius]),
    removals: Object.freeze(result.removals.map((removal) => Object.freeze({ ...removal }))),
    friction: Object.freeze(result.friction.map((flag) => Object.freeze({ ...flag }))),
  });
}

// One evaluation. policy is undefined when the registry doesn't know the
// request type. paused is the kill switch input (see combine).
//
// input is the one copy of the request, made by toPolicyInput, or undefined
// if the request was not the validator's shape. The request itself never
// comes in here, so nothing can read it a second time.
//
// It returns a result for every input, and for a type policy that throws.
// The one thing it lets out is PolicyFactsError, when the directory itself
// fails.
export function evaluateWithBase(
  given: TypePolicy | undefined,
  input: PolicyInput | undefined,
  facts: Facts,
  paused: unknown,
): PolicyResult {
  // A policy for another type than the one on the input is no policy.
  const policy = given !== undefined && given.type === input?.type ? given : undefined;
  if (input === undefined) {
    // No friction flag: a malformed request is the sender's doing, and a
    // report per bad request would let anyone flood the record (threat
    // model E11).
    return frozen({
      tier: 'blocked',
      rule: RULES.invalid_request,
      fired: [RULES.invalid_request],
      route: 'none',
      team: null,
      entitled: [],
      blast_radius: [],
      removals: [],
      friction: [],
    });
  }
  const lookups = lookupsOf(facts);
  const { findings, typeOutcome } = consider(policy, input, lookups);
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
      blast_radius: [],
      removals: [],
      friction: findings.friction,
    });
  }

  const screening: Screening = {
    input,
    lookups,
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
      blast_radius: [],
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
    // The list as the type gave it, from the same answer as the tier.
    blast_radius: typeOutcome.blast_radius ?? [],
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
// Like evaluateWithBase, it answers for any input and lets out only
// PolicyFactsError.
export function mayDecideWithBase(
  given: TypePolicy | undefined,
  input: PolicyInput | undefined,
  decider: unknown,
  facts: Facts,
): MayDecideResult {
  if (input === undefined) return refuse('not_entitled');
  const policy = given !== undefined && given.type === input.type ? given : undefined;
  // The decider is read once too: its kind, then its id.
  const deciderKind = ownData(decider, 'kind');
  const deciderId = ownData(decider, 'id');
  if (deciderKind !== 'person') return refuse('decider_is_agent');
  // An id that is not the shape of an id is never sent to the directory.
  if (typeof deciderId !== 'string' || !ID_PATTERN.test(deciderId)) {
    return refuse('decider_unknown');
  }

  const lookups = lookupsOf(facts);
  const { findings, typeOutcome, failed } = consider(policy, input, lookups);
  if (failed) return refuse('not_entitled');
  const screening: Screening = {
    input,
    lookups,
    subjects: typeOutcome?.subjects ?? [],
  };
  const [first] = barriers(screening, deciderId);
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
  if (routed.blocked || !routed.entitled.includes(deciderId)) {
    return refuse('not_entitled');
  }
  return Object.freeze({ allowed: true });
}
