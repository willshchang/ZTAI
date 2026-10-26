// The Agent permission request type: an agent asks before it does one named
// action itself. Every test goes through the real registry; no test imports
// the type policy file.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { LAB_DIRECTORY } from '../../../src/directory/lab.ts';
import { createStaticDirectory } from '../../../src/directory/static.ts';
import { OWNER_ROLE } from '../../../src/name-rules/name-rules.ts';
import { REQUEST_TYPES } from '../../../src/policy/request-types.ts';
import type { Facts, PolicyResult } from '../../../src/policy/types.ts';
import type { Request } from '../../../src/request/types.ts';
import { NOT_PAUSED, PAUSED, agent, looseDirectory, person } from './fixtures.ts';

const LAB: Facts = { directory: LAB_DIRECTORY };
const JML = { kind: 'agent', id: 'lab-agent-jml' } as const;
const DISABLE = 'disable_user_sign_in';
const REVOKE = 'revoke_user_sessions';
const ACTIONS = [DISABLE, REVOKE];
const NOT_ALLOWED = "This request isn't allowed by policy.";
const SUBJECT_UNKNOWN = { blocked_on: 'missing_fact', code: 'subject_unknown' };
const PROTECTED = { blocked_on: 'other', code: 'protected_user_target' };

const LINES: Readonly<Record<string, (user: string) => string[]>> = {
  [DISABLE]: (user) => [
    `The agent disables sign-in for ${user}.`,
    'Lasts until someone enables it again.',
    'Can be undone: enable sign-in.',
  ],
  [REVOKE]: (user) => [
    `The agent signs ${user} out everywhere.`,
    'The user can sign in again at once.',
    "Can't be undone.",
  ],
};

function asked(changes: Partial<Request> = {}): Request {
  return {
    requester: JML,
    type: 'agent_permission',
    action: DISABLE,
    params: { user: 'lab-person-06' },
    reason: 'the leaver list names this account',
    ...changes,
  };
}

function ask(changes: Partial<Request> = {}, facts: Facts = LAB, state: unknown = NOT_PAUSED): PolicyResult {
  return REQUEST_TYPES.evaluate(asked(changes), facts, state);
}

function blockedBy(result: PolicyResult, rule: string, label = rule): void {
  assert.equal(result.tier, 'blocked', label);
  assert.equal(result.rule, rule, label);
  assert.deepEqual(result.fired, [rule], label);
  assert.equal(result.notice, NOT_ALLOWED, label);
  assert.equal(result.route, 'none', label);
  assert.deepEqual(result.entitled, [], label);
  assert.deepEqual(result.blast_radius, [], label);
}

// A small directory with a wider Security team than the lab list has.
function wide(more: Parameters<typeof looseDirectory>[0] = {}): Facts {
  return {
    directory: looseDirectory({
      people: more.people ?? [
        person('p-sec-1'),
        person('p-sec-2'),
        person('p-it-1'),
        person('p-user'),
        person('p-owner', ['owner']),
      ],
      agents: more.agents ?? [agent('a-jml', 'p-sec-1', ['agent_permission'])],
      teams: more.teams ?? { lab_security: ['p-sec-1', 'p-sec-2', 'p-user'] },
    }),
  };
}
const A_JML = { kind: 'agent', id: 'a-jml' } as const;

// Test 11.
test('an allowed agent, each action: an escalation to the Security team', () => {
  assert.deepEqual(ask(), {
    tier: 'escalation',
    rule: 'agent_permission_disable_user_sign_in',
    notice: 'This request is waiting for a decision.',
    fired: ['agent_permission_disable_user_sign_in'],
    route: 'team',
    team: 'lab_security',
    entitled: ['lab-person-02'],
    blast_radius: LINES[DISABLE]?.('lab-person-06'),
    removals: [],
    friction: [],
  });
  assert.deepEqual(ask({ action: REVOKE }), {
    tier: 'escalation',
    rule: 'agent_permission_revoke_user_sessions',
    notice: 'This request is waiting for a decision.',
    fired: ['agent_permission_revoke_user_sessions'],
    route: 'team',
    team: 'lab_security',
    entitled: ['lab-person-02'],
    blast_radius: LINES[REVOKE]?.('lab-person-06'),
    removals: [],
    friction: [],
  });
});

// Test 12.
test('a person can not send this type', () => {
  for (const id of ['lab-person-01', 'lab-person-02', 'lab-person-03', 'lab-person-06']) {
    for (const action of [...ACTIONS, 'made_up']) {
      const result = ask({ requester: { kind: 'person', id }, action });
      blockedBy(result, 'agent_permission_requester_not_agent', `${id} ${action}`);
      assert.deepEqual(result.friction, []);
    }
  }
});

// Test 13.
test('an action that is not on the list is blocked', () => {
  const actions = [
    'delete_user',
    'add_group_member',
    'disable_user_sign_in2',
    'disable_user_sign_i',
    'disable_user',
    'revoke_user_session',
    'enable_user_sign_in',
    'constructor',
    'size',
  ];
  for (const action of actions) {
    const result = ask({ action });
    blockedBy(result, 'agent_permission_action_not_allowed', action);
    assert.deepEqual(result.friction, []);
  }
});

test('params that are not exactly one user string are blocked', () => {
  const bad: readonly Request['params'][] = [
    {},
    { target: 'lab-person-06' },
    { user: 'lab-person-06', also: 'lab-person-05' },
    { user: 'lab-person-06', group: 'lab-group-finance' },
    { user: 6 },
    { user: null },
    { user: ['lab-person-06'] },
    { user: { id: 'lab-person-06' } },
  ];
  for (const params of bad) {
    for (const action of ACTIONS) {
      const result = ask({ action, params });
      blockedBy(result, 'agent_permission_params_not_allowed', JSON.stringify(params));
      assert.deepEqual(result.friction, []);
    }
  }
});

test('a user who is not a known person is blocked, with the subject_unknown flag', () => {
  for (const user of ['lab-person-99', 'lab-agent-jml', 'LAB-PERSON-06', 'has space', '']) {
    for (const action of ACTIONS) {
      const result = ask({ action, params: { user } });
      blockedBy(result, 'agent_permission_user_unknown', JSON.stringify(user));
      assert.deepEqual(result.friction, [SUBJECT_UNKNOWN], JSON.stringify(user));
    }
  }
  // Another agent as the target is not a person either.
  const facts = wide({
    agents: [agent('a-jml', 'p-sec-1', ['agent_permission']), agent('a-other', 'p-it-1', [])],
  });
  const result = ask({ requester: A_JML, params: { user: 'a-other' } }, facts);
  blockedBy(result, 'agent_permission_user_unknown');
  assert.deepEqual(result.friction, [SUBJECT_UNKNOWN]);
});

test('a user the directory holds as both a person and an agent is not a known person', () => {
  const facts = wide({
    people: [person('p-sec-1'), person('p-sec-2'), person('twin'), person('p-owner', ['owner'])],
    agents: [agent('a-jml', 'p-sec-1', ['agent_permission']), agent('twin', 'p-sec-2', [])],
    teams: { lab_security: ['p-sec-1', 'p-sec-2'] },
  });
  for (const action of ACTIONS) {
    const result = ask({ requester: A_JML, action, params: { user: 'twin' } }, facts);
    blockedBy(result, 'agent_permission_user_unknown', action);
    assert.deepEqual(result.friction, [SUBJECT_UNKNOWN], action);
  }
});

test('a user that is not the shape of an id is never sent to the directory', () => {
  const real = wide().directory;
  const sent: string[] = [];
  const facts: Facts = {
    directory: {
      ...real,
      person: (id) => {
        sent.push(id);
        return real.person(id);
      },
      agent: (id) => {
        sent.push(id);
        return real.agent(id);
      },
    },
  };
  for (const user of ['has space', '', 'x'.repeat(256)]) {
    blockedBy(ask({ requester: A_JML, params: { user } }, facts), 'agent_permission_user_unknown');
  }
  assert.deepEqual([...new Set(sent)].sort(), ['a-jml', 'p-sec-1']);
});

// Test 14.
test('no answer of this type is ever approved by rule', () => {
  const targets = ['lab-person-01', 'lab-person-02', 'lab-person-03', 'lab-person-04', 'lab-person-06'];
  for (const action of ACTIONS) {
    for (const user of targets) {
      for (const state of [NOT_PAUSED, PAUSED, undefined]) {
        // Called directly: a missing state must reach the registry as missing.
        const result = REQUEST_TYPES.evaluate(asked({ action, params: { user } }), LAB, state);
        assert.notEqual(result.tier, 'auto_approve', `${action} ${user}`);
        assert.equal(result.fired.includes('escalated_auto_approvals_paused'), false, `${action} ${user}`);
      }
    }
  }
  // And there is no such row in the data: the file never names that tier.
  const source = readFileSync(
    join(import.meta.dirname, '..', '..', '..', 'src', 'policy', 'agent-permission.ts'),
    'utf8',
  );
  assert.equal(source.includes('auto_approve'), false);
  assert.equal((source.match(/tier: '/g) ?? []).length, 2);
  assert.ok(source.includes("tier: 'blocked'"));
  assert.ok(source.includes("tier: 'escalation'"));
});

// Test 15.
test('an agent that is not allowed this type is blocked before the type runs', () => {
  const facts = wide({ agents: [agent('a-jml', 'p-sec-1', ['access'])] });
  const result = ask({ requester: A_JML, params: { user: 'p-nobody' } }, facts);
  assert.equal(result.tier, 'blocked');
  assert.equal(result.rule, 'blocked_type_not_allowed_for_agent');
  assert.deepEqual(result.fired, ['blocked_type_not_allowed_for_agent']);
  assert.equal(result.notice, "This request type isn't available.");
  // The type never ran, so its flag for an unknown subject is not raised.
  assert.deepEqual(result.friction, []);
});

// Test 16.
test("the agent's owner and the subject are both taken off the list", () => {
  const result = ask({ requester: A_JML, params: { user: 'p-user' } }, wide());
  assert.equal(result.tier, 'escalation');
  assert.equal(result.route, 'team');
  assert.deepEqual(result.entitled, ['p-sec-2']);
  assert.deepEqual(result.removals, [
    { id: 'p-sec-1', from: 'team', reason: 'agent_owner_cannot_decide_own_agent' },
    { id: 'p-user', from: 'team', reason: 'subject_cannot_decide' },
  ]);
});

test('lab_security has one member: when that member is the subject, the tenant Owner decides', () => {
  assert.deepEqual(LAB_DIRECTORY.teamMembers('lab_security'), ['lab-person-02']);
  for (const action of ACTIONS) {
    const result = ask({ action, params: { user: 'lab-person-02' } });
    assert.equal(result.tier, 'escalation', action);
    assert.equal(result.rule, 'escalated_fallback_no_eligible_decider', action);
    assert.equal(result.route, 'fallback', action);
    assert.equal(result.team, 'lab_security', action);
    assert.deepEqual(result.entitled, ['lab-person-01'], action);
    assert.deepEqual(result.removals, [
      { id: 'lab-person-02', from: 'team', reason: 'subject_cannot_decide' },
    ]);
    assert.deepEqual(result.blast_radius, LINES[action]?.('lab-person-02'));
    assert.deepEqual(result.friction, [{ blocked_on: 'other', code: 'no_eligible_decider' }]);
  }
});

// Test 17.
test('the subject can not decide the request', () => {
  const request = asked({ requester: A_JML, params: { user: 'p-user' } });
  const facts = wide();
  assert.deepEqual(REQUEST_TYPES.mayDecide(request, { kind: 'person', id: 'p-user' }, facts), {
    allowed: false,
    code: 'is_subject',
    message: "You can't decide a request that gives you access",
  });
  assert.equal(REQUEST_TYPES.mayDecide(request, { kind: 'person', id: 'p-sec-1' }, facts).allowed, false);
  assert.deepEqual(REQUEST_TYPES.mayDecide(request, { kind: 'person', id: 'p-sec-2' }, facts), {
    allowed: true,
  });
});

// Test 30.
test('an agent can not aim at a tenant Owner', () => {
  for (const action of ACTIONS) {
    const result = ask({ action, params: { user: 'lab-person-01' } });
    blockedBy(result, 'agent_permission_protected_user', action);
    assert.deepEqual(result.friction, [PROTECTED], action);
    assert.equal(
      REQUEST_TYPES.mayDecide(asked({ action, params: { user: 'lab-person-01' } }), { kind: 'person', id: 'lab-person-02' }, LAB)
        .allowed,
      false,
    );
  }
});

test('everyone the directory lists as a tenant Owner is a protected user', () => {
  // The fallback asks the directory who the Owners are; the protected user
  // check reads the role on the person. Both use one role name (name-rules.ts),
  // so nobody on the fallback list can be left in an agent's reach.
  const directories = [
    LAB_DIRECTORY,
    createStaticDirectory({
      people: [
        { id: 'p-one', roles: [OWNER_ROLE], pending_cap: 3 },
        { id: 'p-two', roles: ['it_admin', OWNER_ROLE], pending_cap: 3 },
        { id: 'p-three', roles: [OWNER_ROLE, 'security'], pending_cap: 3 },
        { id: 'p-four', roles: ['security'], pending_cap: 3 },
        { id: 'p-five', roles: [], pending_cap: 3 },
      ],
      agents: [{ id: 'a-jml', owner: 'p-four', allowed_types: ['agent_permission'], pending_cap: 1 }],
      teams: [{ id: 'lab_security', members: ['p-four', 'p-five'] }],
    }),
  ];
  assert.equal(OWNER_ROLE, 'owner');
  for (const directory of directories) {
    const owners = directory.tenantOwners();
    assert.ok(owners.length > 0);
    const requester = directory === LAB_DIRECTORY ? JML : A_JML;
    for (const user of owners) {
      for (const action of ACTIONS) {
        const result = ask({ requester, action, params: { user } }, { directory });
        blockedBy(result, 'agent_permission_protected_user', `${user} ${action}`);
        assert.deepEqual(result.friction, [PROTECTED], `${user} ${action}`);
      }
    }
  }
  // And the other way: someone who is not on that list is not protected.
  const [, built] = directories;
  assert.deepEqual(built?.tenantOwners(), ['p-one', 'p-two', 'p-three']);
  const other = ask({ requester: A_JML, params: { user: 'p-five' } }, { directory: built ?? LAB_DIRECTORY });
  assert.equal(other.tier, 'escalation');
});

test('the owner role protects wherever it sits in the list; no other role does', () => {
  const roleLists: readonly (readonly [readonly string[], boolean])[] = [
    [['owner'], true],
    [['owner', 'it_admin'], true],
    [['it_admin', 'owner'], true],
    [['security', 'it_admin', 'owner'], true],
    [[], false],
    [['it_admin'], false],
    [['security'], false],
    [['intern', 'it_admin'], false],
    [['owners'], false],
    [['co_owner'], false],
    [['Owner'], false],
  ];
  for (const [roles, shielded] of roleLists) {
    const facts = wide({
      people: [person('p-sec-1'), person('p-sec-2'), person('p-target', roles), person('p-owner', ['owner'])],
      teams: { lab_security: ['p-sec-1', 'p-sec-2'] },
    });
    for (const action of ACTIONS) {
      const result = ask({ requester: A_JML, action, params: { user: 'p-target' } }, facts);
      const label = `${JSON.stringify(roles)} ${action}`;
      if (shielded) {
        blockedBy(result, 'agent_permission_protected_user', label);
        assert.deepEqual(result.friction, [PROTECTED], label);
      } else {
        assert.equal(result.tier, 'escalation', label);
        assert.deepEqual(result.entitled, ['p-sec-2'], label);
        assert.deepEqual(result.friction, [], label);
      }
    }
  }
});

test('every blocked answer of the type carries the same notice', () => {
  const blocked = [
    ask({ requester: { kind: 'person', id: 'lab-person-06' } }),
    ask({ action: 'delete_user' }),
    ask({ params: {} }),
    ask({ params: { user: 'lab-person-99' } }),
    ask({ params: { user: 'lab-person-01' } }),
  ];
  assert.deepEqual(blocked.map((result) => result.rule), [
    'agent_permission_requester_not_agent',
    'agent_permission_action_not_allowed',
    'agent_permission_params_not_allowed',
    'agent_permission_user_unknown',
    'agent_permission_protected_user',
  ]);
  for (const result of blocked) assert.equal(result.notice, NOT_ALLOWED, result.rule);
});

test('the checks run in order: the first that fails names the result', () => {
  const person06 = { kind: 'person', id: 'lab-person-06' } as const;
  const wrong = { user: 'lab-person-99', extra: 'x' };
  assert.equal(
    ask({ requester: person06, action: 'delete_user', params: wrong }).rule,
    'agent_permission_requester_not_agent',
  );
  assert.equal(ask({ action: 'delete_user', params: wrong }).rule, 'agent_permission_action_not_allowed');
  assert.equal(ask({ params: wrong }).rule, 'agent_permission_params_not_allowed');
  assert.equal(ask({ params: { user: 'lab-person-99' } }).rule, 'agent_permission_user_unknown');
  assert.equal(ask({ params: { user: 'lab-person-01' } }).rule, 'agent_permission_protected_user');
});
