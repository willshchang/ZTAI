// The Access request type (proposal B1): add a person to one of the
// allowlisted lab groups.
//
// The groups are data. A group key is a lab key, not an Entra id: the real
// ids are tenant data and are mapped from config by the executor (M2).
//
// params are the requester's own strings. They are compared exactly against
// the allowlist and never changed first: no lowercasing, no trimming, no
// pattern matching. Nothing here reads meaning from them.
//
// Only the registry's wiring (request-types.ts) imports this file.

import { ID_PATTERN } from '../name-rules/name-rules.ts';
import type { Facts, FrictionFlag, PolicyInput, Tier, TypeOutcome, TypePolicy } from './types.ts';

const ACTION = 'add_group_member';

interface Answer {
  readonly tier: Tier;
  readonly rule: string;
}

interface Group {
  // The team that owns the group. Its members decide.
  readonly team: string;
  // A person asking for themselves.
  readonly self: Answer;
  // Anyone asking for someone else, a person or an agent. Never auto in
  // Mark 1.
  readonly others: Answer;
}

const SENSITIVE: Answer = Object.freeze({ tier: 'escalation', rule: 'access_sensitive_group' });

const GROUPS: ReadonlyMap<string, Group> = new Map<string, Group>([
  [
    'lab-group-standard',
    Object.freeze({
      team: 'lab_it',
      self: Object.freeze({ tier: 'auto_approve', rule: 'access_standard_group_self' }),
      others: Object.freeze({ tier: 'escalation', rule: 'access_for_someone_else' }),
    }),
  ],
  ['lab-group-finance', Object.freeze({ team: 'lab_finance', self: SENSITIVE, others: SENSITIVE })],
]);

// The one friction flag this type may raise: an agent named a subject that
// is not a known person. The agent, or what feeds it, is wrong.
const SUBJECT_UNKNOWN: FrictionFlag = Object.freeze({
  blocked_on: 'missing_fact',
  code: 'subject_unknown',
});

function blocked(rule: string, friction: readonly FrictionFlag[] = []): TypeOutcome {
  return { tier: 'blocked', rule, friction };
}

// The checks run in this order and the first that fails names the result.
function decide(input: PolicyInput, facts: Facts): TypeOutcome {
  const { requester, action, params } = input;
  if (action !== ACTION) return blocked('access_action_not_allowed');

  const { group, user } = params;
  if (Object.keys(params).length !== 2 || typeof group !== 'string' || typeof user !== 'string') {
    return blocked('access_params_not_allowed');
  }

  const listed = GROUPS.get(group);
  if (listed === undefined) return blocked('access_group_not_allowed');

  // The subject must be a person the directory knows, and not an agent. A
  // string that is not the shape of an id is never sent to the directory.
  const known =
    ID_PATTERN.test(user) &&
    facts.directory.person(user) !== undefined &&
    facts.directory.agent(user) === undefined;
  if (!known) {
    // A person's bad input raises no flag: a report per bad request would
    // let anyone flood the record (threat model E11).
    return blocked('access_user_unknown', requester.kind === 'agent' ? [SUBJECT_UNKNOWN] : []);
  }

  // An agent is never the subject (the check above), so an agent is never
  // asking for itself and its request is never auto.
  const answer = user === requester.id ? listed.self : listed.others;
  return {
    tier: answer.tier,
    rule: answer.rule,
    team: listed.team,
    subjects: [user],
    blast_radius: [
      `Adds ${user} to the group ${group}.`,
      'Lasts until someone removes it.',
      'Can be undone: remove the member.',
    ],
  };
}

export const ACCESS: TypePolicy = Object.freeze({
  type: 'access',
  fallback: 'tenant_owner',
  friction_flags: Object.freeze([SUBJECT_UNKNOWN]),
  create: () => ({ decide }),
});
