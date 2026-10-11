// The Agent permission request type (proposal B1): an agent asks before it
// does one named action itself.
//
// The actions are data: two lab examples. The final list belongs to M2,
// where the agent is built. Every allowed request goes to the Security
// team. No row here names a tier, so nothing of this type is ever approved
// by rule.
//
// params are the requester's own strings. They are compared exactly and
// never changed first.
//
// Only the registry's wiring (request-types.ts) imports this file.

import { ID_PATTERN } from './names.ts';
import type { Facts, FrictionFlag, PolicyInput, TypeOutcome, TypePolicy } from './types.ts';

// The team that decides every request of this type.
const TEAM = 'lab_security';

// An agent may not aim at a person who holds this role. A role here makes a
// request stricter, never looser.
const PROTECTED_ROLE = 'owner';

interface Action {
  readonly rule: string;
  // The first blast radius line, around the user's id.
  readonly before: string;
  readonly after: string;
  // The lines that follow it: how long it lasts, whether it can be undone.
  readonly then: readonly string[];
}

const ACTIONS: ReadonlyMap<string, Action> = new Map<string, Action>([
  [
    'disable_user_sign_in',
    Object.freeze({
      rule: 'agent_permission_disable_user_sign_in',
      before: 'The agent disables sign-in for ',
      after: '.',
      then: Object.freeze(['Lasts until someone enables it again.', 'Can be undone: enable sign-in.']),
    }),
  ],
  [
    'revoke_user_sessions',
    Object.freeze({
      rule: 'agent_permission_revoke_user_sessions',
      before: 'The agent signs ',
      after: ' out everywhere.',
      then: Object.freeze(['The user can sign in again at once.', "Can't be undone."]),
    }),
  ],
]);

// The two friction flags this type may raise.
const SUBJECT_UNKNOWN: FrictionFlag = Object.freeze({
  blocked_on: 'missing_fact',
  code: 'subject_unknown',
});
const PROTECTED_USER_TARGET: FrictionFlag = Object.freeze({
  blocked_on: 'other',
  code: 'protected_user_target',
});

function blocked(rule: string, friction: readonly FrictionFlag[] = []): TypeOutcome {
  return { tier: 'blocked', rule, friction };
}

// The checks run in this order and the first that fails names the result.
function decide(input: PolicyInput, facts: Facts): TypeOutcome {
  const { requester, action, params } = input;
  if (requester.kind !== 'agent') return blocked('agent_permission_requester_not_agent');

  const listed = ACTIONS.get(action);
  if (listed === undefined) return blocked('agent_permission_action_not_allowed');

  const { user } = params;
  if (Object.keys(params).length !== 1 || typeof user !== 'string') {
    return blocked('agent_permission_params_not_allowed');
  }

  // The subject must be a person the directory knows, and not an agent. A
  // string that is not the shape of an id is never sent to the directory.
  // The requester is always an agent here, and an agent that names a
  // subject nobody knows is wrong, so it is flagged.
  const person = ID_PATTERN.test(user) ? facts.directory.person(user) : undefined;
  if (person === undefined || facts.directory.agent(user) !== undefined) {
    return blocked('agent_permission_user_unknown', [SUBJECT_UNKNOWN]);
  }

  // An agent aiming at a tenant Owner is a mistake worth knowing about, or
  // an attack. Blocked, not sent to a person, and flagged.
  if (person.roles.includes(PROTECTED_ROLE)) {
    return blocked('agent_permission_protected_user', [PROTECTED_USER_TARGET]);
  }

  return {
    tier: 'escalation',
    rule: listed.rule,
    team: TEAM,
    subjects: [user],
    blast_radius: [`${listed.before}${user}${listed.after}`, ...listed.then],
  };
}

export const AGENT_PERMISSION: TypePolicy = Object.freeze({
  type: 'agent_permission',
  fallback: 'tenant_owner',
  friction_flags: Object.freeze([SUBJECT_UNKNOWN, PROTECTED_USER_TARGET]),
  create: () => ({ decide }),
});
