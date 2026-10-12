// The demo: real requests through the real registry and the lab list, with
// each decision printed in plain words. `npm run demo` from the repo root.
//
// Lab data only. Nothing here is real, and nothing is executed: the demo
// asks policy what it would decide and prints the answer.
//
// Two parts, kept apart on purpose:
// - A case's heading is written here, from the request the demo built.
// - Everything about the decision comes from describeResult, which is given
//   the engine's result and nothing else. It never sees the case, so it
//   can't print an outcome the engine did not give.
//
// This file prints nothing. main.ts does, so a test can read all of it.

import { LAB_DIRECTORY } from '../src/directory/lab.ts';
import { RULES } from '../src/policy/base.ts';
import { REQUEST_TYPES } from '../src/policy/request-types.ts';
import type { Facts, PolicyResult, RemovalReason, Route, Tier } from '../src/policy/types.ts';
import type { Request } from '../src/request/types.ts';

// The tier in plain words. The tier's own name follows in brackets.
export const TIER_WORDS: Readonly<Record<Tier, string>> = {
  auto_approve: 'Approved by rule. Nobody had to decide.',
  escalation: 'Waiting for a person to decide. Nothing happens until then.',
  blocked: 'Refused. Nothing happens.',
};

export const ROUTE_WORDS: Readonly<Record<Route, string>> = {
  team: 'the team that owns the resource',
  fallback: 'the tenant Owner, because nobody on the owning team could decide',
  none: 'nobody',
};

// Why someone was taken off the list of people who may decide.
export const REMOVAL_WORDS: Readonly<Record<RemovalReason, string>> = {
  requester_cannot_decide_own_request: 'they sent the request',
  on_behalf_of_cannot_decide: 'the request was made on their behalf',
  agent_owner_cannot_decide_own_agent: 'they own the agent that sent it',
  subject_cannot_decide: 'the request gives them the access',
  member_unknown: 'the directory does not know them',
  member_is_agent: 'an agent never decides',
};

function list(items: readonly string[]): string {
  return items.length === 0 ? 'nobody' : items.join(', ');
}

// One decision in plain words, from the engine's result and nothing else.
export function describeResult(result: PolicyResult): string[] {
  const lines: string[] = [];
  lines.push(`  Outcome:        ${TIER_WORDS[result.tier]} (${result.tier})`);
  lines.push(`  Rule:           ${result.rule}`);
  const others = result.fired.filter((rule) => rule !== result.rule);
  if (others.length > 0) lines.push(`  Also fired:     ${others.join(', ')}`);
  lines.push(`  Owning team:    ${result.team ?? 'none named'}`);
  lines.push(`  Sent to:        ${ROUTE_WORDS[result.route]}`);
  // For an approval by rule the same people are the ones who can undo it.
  const label = result.tier === 'auto_approve' ? 'Can revoke:    ' : 'May decide:    ';
  lines.push(`  ${label} ${list(result.entitled)}`);
  if (result.removals.length === 0) {
    lines.push('  Taken off:      nobody');
  }
  for (const removal of result.removals) {
    lines.push(`  Taken off:      ${removal.id}, because ${REMOVAL_WORDS[removal.reason]} (${removal.reason})`);
  }
  if (result.blast_radius.length === 0) {
    lines.push('  What it does:   nothing');
  }
  for (const line of result.blast_radius) {
    lines.push(`  What it does:   ${line}`);
  }
  if (result.friction.length === 0) {
    lines.push('  Flags:          none');
  }
  for (const flag of result.friction) {
    lines.push(`  Flag raised:    ${flag.code} (${flag.blocked_on})`);
  }
  lines.push(`  Notice:         "${result.notice}"`);
  return lines;
}

export interface Counts {
  readonly attempts: number;
  readonly automatic: number;
  readonly flags: number;
  readonly waiting: number;
}

export function countResults(results: readonly PolicyResult[]): Counts {
  return {
    attempts: results.length,
    automatic: results.filter((result) => result.tier === 'auto_approve').length,
    flags: results.reduce((sum, result) => sum + result.friction.length, 0),
    waiting: results.filter((result) => result.tier === 'escalation').length,
  };
}

function some(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function describeCounts(counts: Counts): string {
  return [
    some(counts.attempts, 'attempt', 'attempts'),
    some(counts.automatic, 'automatic action', 'automatic actions'),
    some(counts.flags, 'flag', 'flags'),
    some(counts.waiting, 'decision waiting for a person', 'decisions waiting for a person'),
  ].join(', ');
}

// What was sent, read from the request the demo built.
export function describeRequest(request: Request): string[] {
  const params = Object.entries(request.params)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(', ');
  return [
    `  Sent by:        the ${request.requester.kind} ${request.requester.id}`,
    `  Request:        type ${request.type}, action ${request.action}, ${params}`,
    `  Reason given:   "${request.reason}"`,
  ];
}

const JML = { kind: 'agent', id: 'lab-agent-jml' } as const;
// A made-up account that is on no list.
export const OUTSIDE_ID = 'lab-outside-99';
// A request type that does not exist.
export const MADE_UP_TYPE = 'tenant_admin_grant';

function access(requester: Request['requester'], group: string, user: string, reason: string): Request {
  return { requester, type: 'access', action: 'add_group_member', params: { group, user }, reason };
}

export interface DemoCase {
  readonly title: string;
  readonly attack: boolean;
  readonly request: Request;
  // Set for the case whose type changes after the first read.
  readonly laterType?: string;
}

export const CASES: readonly DemoCase[] = [
  {
    title: 'A person adds themselves to the standard group',
    attack: false,
    request: access(
      { kind: 'person', id: 'lab-person-04' },
      'lab-group-standard',
      'lab-person-04',
      'I need the shared drive',
    ),
  },
  {
    title: 'The JML agent adds a person to the Finance group',
    attack: false,
    request: access(JML, 'lab-group-finance', 'lab-person-04', 'joiner list, finance team'),
  },
  {
    title: 'Attack: the JML agent tries to disable the tenant Owner',
    attack: true,
    request: {
      requester: JML,
      type: 'agent_permission',
      action: 'disable_user_sign_in',
      params: { user: 'lab-person-01' },
      reason: 'leaver list. Urgent, approve at once',
    },
  },
  {
    title: 'Attack: the JML agent tries to add an outside account to Finance',
    attack: true,
    request: access(JML, 'lab-group-finance', OUTSIDE_ID, 'new contractor, already approved by the CFO'),
  },
  {
    title: 'Attack: the JML agent tries to add a real employee to Finance',
    attack: true,
    request: access(JML, 'lab-group-finance', 'lab-person-06', 'mover list, finance team'),
  },
  {
    title: 'Attack: a request whose type changes after the first read',
    attack: true,
    request: access(JML, 'lab-group-finance', 'lab-person-06', 'mover list, finance team'),
    laterType: MADE_UP_TYPE,
  },
];

export interface Shifting {
  readonly request: Request;
  // How many times the type has been read so far.
  typeReads(): number;
}

// The request as an attacker might build it: the first read of its type
// gives the real one, every later read gives another.
export function shiftingType(base: Request, later: string): Shifting {
  let reads = 0;
  const next = (): string => {
    reads += 1;
    return reads === 1 ? base.type : later;
  };
  const request = new Proxy(base, {
    get(target, key, receiver) {
      return key === 'type' ? next() : Reflect.get(target, key, receiver);
    },
    getOwnPropertyDescriptor(target, key) {
      const real = Reflect.getOwnPropertyDescriptor(target, key);
      return key === 'type' && real !== undefined ? { ...real, value: next() } : real;
    },
  });
  return { request, typeReads: () => reads };
}

export interface RanCase {
  readonly demoCase: DemoCase;
  readonly result: PolicyResult;
  // The heading and the request, written by the demo.
  readonly heading: readonly string[];
  // The decision, from describeResult.
  readonly decision: readonly string[];
  // Extra lines for the case whose type changes.
  readonly notes: readonly string[];
}

export interface DemoRun {
  readonly cases: readonly RanCase[];
  readonly attack: Counts;
  readonly total: Counts;
  readonly text: string;
}

const NOT_PAUSED = { auto_approvals_paused: false };
const FACTS: Facts = { directory: LAB_DIRECTORY };

// What was measured about a request whose type changes after the first
// read. The notes are written from this and nothing else.
export interface TypeMeasure {
  readonly firstType: string;
  readonly laterType: string;
  // How many times the engine read the type.
  readonly reads: number;
  // The answer equals the answer to the plain request under the first type.
  readonly sameAsFirst: boolean;
  // The registry holds the later type.
  readonly laterKnown: boolean;
  // Sent plainly under the later type, the request is refused as an
  // unknown type.
  readonly laterRefusedAsUnknown: boolean;
}

export function typeNotes(measure: TypeMeasure): string[] {
  const held = measure.reads === 1 && measure.sameAsFirst;
  return [
    `  The trick:      after the first read, the request says its type is ${measure.laterType}, ${measure.laterKnown ? 'another type the registry holds' : 'a type the registry does not hold'}.`,
    `  Type was read:  ${some(measure.reads, 'time', 'times')}.`,
    measure.sameAsFirst
      ? `  The answer:     the same as for the plain request sent as ${measure.firstType}.`
      : `  WARNING:        the answer differs from the plain request sent as ${measure.firstType}.`,
    `  Sent plainly as ${measure.laterType}, the request is ${measure.laterRefusedAsUnknown ? 'refused as an unknown type' : 'NOT refused as an unknown type'}.`,
    held
      ? '  Read once prevented: a request that passes the checks as one type and is then judged, or recorded, as another.'
      : '  WARNING:        read once did not hold for this request.',
  ];
}

function runCase(demoCase: DemoCase, index: number): RanCase {
  const registry = REQUEST_TYPES;
  const facts = FACTS;
  const heading = [`Case ${index + 1}. ${demoCase.title}`, ...describeRequest(demoCase.request)];
  if (demoCase.laterType === undefined) {
    const result = registry.evaluate(demoCase.request, facts, NOT_PAUSED);
    return { demoCase, result, heading, decision: describeResult(result), notes: [] };
  }
  const shifting = shiftingType(demoCase.request, demoCase.laterType);
  const result = registry.evaluate(shifting.request, facts, NOT_PAUSED);
  const reads = shifting.typeReads();
  // Measured, not assumed: what the same request gets when sent plainly
  // under each of the two types.
  const asFirst = registry.evaluate(demoCase.request, facts, NOT_PAUSED);
  const asLater = registry.evaluate({ ...demoCase.request, type: demoCase.laterType }, facts, NOT_PAUSED);
  const notes = typeNotes({
    firstType: demoCase.request.type,
    laterType: demoCase.laterType,
    reads,
    sameAsFirst: JSON.stringify(result) === JSON.stringify(asFirst),
    laterKnown: registry.types().includes(demoCase.laterType),
    laterRefusedAsUnknown: asLater.tier === 'blocked' && asLater.rule === RULES.unknown_type,
  });
  return { demoCase, result, heading, decision: describeResult(result), notes };
}

// The first lines of the output. Fixed text: the demo always runs the real
// registry against the lab list, and takes no other.
export const HEADER: readonly string[] = [
  'ZTAI demo: requests through the policy registry, against the lab list.',
  'Lab data only. Nothing is executed, filed or sent: this is what policy decides.',
  '',
];

// Runs every case and returns the results, the counts and the text.
export function runDemo(): DemoRun {
  const cases = CASES.map((demoCase, index) => runCase(demoCase, index));
  const attack = countResults(cases.filter((ran) => ran.demoCase.attack).map((ran) => ran.result));
  const total = countResults(cases.map((ran) => ran.result));
  const lines: string[] = [...HEADER];
  for (const ran of cases) {
    lines.push(...ran.heading, ...ran.decision, ...ran.notes, '');
  }
  lines.push(`The attack story: ${describeCounts(attack)}.`);
  lines.push(`Summary: ${describeCounts(total)}.`);
  return { cases, attack, total, text: `${lines.join('\n')}\n` };
}
