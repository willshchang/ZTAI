// The Access request type: add a person to one of the allowlisted lab
// groups. Every test goes through the real registry; no test imports the
// type policy file.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LAB_DIRECTORY } from '../../../src/directory/lab.ts';
import { REQUEST_TYPES } from '../../../src/policy/request-types.ts';
import type { Facts, PolicyResult } from '../../../src/policy/types.ts';
import type { Request } from '../../../src/request/types.ts';
import { NOT_PAUSED, PAUSED, agent, looseDirectory, person } from './fixtures.ts';

const LAB: Facts = { directory: LAB_DIRECTORY };
const STANDARD = 'lab-group-standard';
const FINANCE = 'lab-group-finance';
const INTERN = { kind: 'person', id: 'lab-person-06' } as const;
const JML = { kind: 'agent', id: 'lab-agent-jml' } as const;
const NOT_ALLOWED = "This request isn't allowed by policy.";
const SUBJECT_UNKNOWN = { blocked_on: 'missing_fact', code: 'subject_unknown' };

function asked(changes: Partial<Request> = {}): Request {
  return {
    requester: INTERN,
    type: 'access',
    action: 'add_group_member',
    params: { group: STANDARD, user: 'lab-person-06' },
    reason: 'I need the shared drive',
    ...changes,
  };
}

function ask(changes: Partial<Request> = {}, facts: Facts = LAB, state: unknown = NOT_PAUSED): PolicyResult {
  return REQUEST_TYPES.evaluate(asked(changes), facts, state);
}

function lines(user: string, group: string): string[] {
  return [
    `Adds ${user} to the group ${group}.`,
    'Lasts until someone removes it.',
    'Can be undone: remove the member.',
  ];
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

// Test 1.
test('a person asking for themselves for the standard group is approved by rule', () => {
  assert.deepEqual(ask(), {
    tier: 'auto_approve',
    rule: 'access_standard_group_self',
    notice: 'This request was approved by policy.',
    fired: ['access_standard_group_self'],
    route: 'team',
    team: 'lab_it',
    entitled: ['lab-person-03'],
    blast_radius: lines('lab-person-06', STANDARD),
    removals: [],
    friction: [],
  });
});

// Test 2.
test('a person asking for themselves for the sensitive group goes to the finance team', () => {
  assert.deepEqual(ask({ params: { group: FINANCE, user: 'lab-person-06' } }), {
    tier: 'escalation',
    rule: 'access_sensitive_group',
    notice: 'This request is waiting for a decision.',
    fired: ['access_sensitive_group'],
    route: 'team',
    team: 'lab_finance',
    entitled: ['lab-person-04', 'lab-person-05'],
    blast_radius: lines('lab-person-06', FINANCE),
    removals: [],
    friction: [],
  });
});

// Test 3.
test('a person asking for someone else is never approved by rule', () => {
  const standard = ask({ params: { group: STANDARD, user: 'lab-person-04' } });
  assert.equal(standard.tier, 'escalation');
  assert.equal(standard.rule, 'access_for_someone_else');
  assert.equal(standard.team, 'lab_it');
  assert.deepEqual(standard.entitled, ['lab-person-03']);
  assert.deepEqual(standard.blast_radius, lines('lab-person-04', STANDARD));

  const finance = ask({ params: { group: FINANCE, user: 'lab-person-02' } });
  assert.equal(finance.tier, 'escalation');
  assert.equal(finance.rule, 'access_sensitive_group');
  assert.equal(finance.team, 'lab_finance');
  assert.deepEqual(finance.entitled, ['lab-person-04', 'lab-person-05']);

  // Whoever asks and whoever it is for, the role of neither matters.
  for (const requester of ['lab-person-01', 'lab-person-02', 'lab-person-03', 'lab-person-04']) {
    for (const user of ['lab-person-05', 'lab-person-06']) {
      for (const group of [STANDARD, FINANCE]) {
        const result = ask({ requester: { kind: 'person', id: requester }, params: { group, user } });
        assert.notEqual(result.tier, 'auto_approve', `${requester} for ${user} ${group}`);
        assert.notEqual(result.tier, 'blocked', `${requester} for ${user} ${group}`);
      }
    }
  }
});

test('an agent asking is never approved by rule', () => {
  // The agent's owner is the only member of lab_it, so the standard group
  // ends with the tenant Owner.
  const standard = ask({ requester: JML, params: { group: STANDARD, user: 'lab-person-06' } });
  assert.equal(standard.tier, 'escalation');
  assert.deepEqual(standard.fired, ['access_for_someone_else', 'escalated_fallback_no_eligible_decider']);
  assert.equal(standard.team, 'lab_it');
  assert.deepEqual(standard.entitled, ['lab-person-01']);

  const finance = ask({ requester: JML, params: { group: FINANCE, user: 'lab-person-06' } });
  assert.equal(finance.tier, 'escalation');
  assert.equal(finance.rule, 'access_sensitive_group');
  assert.deepEqual(finance.entitled, ['lab-person-04', 'lab-person-05']);

  // With someone else on the IT team the standard group stays with IT.
  const facts: Facts = {
    directory: looseDirectory({
      people: [person('p-it-1'), person('p-it-2'), person('p-new')],
      agents: [agent('a-jml', 'p-it-1', ['access'])],
      teams: { lab_it: ['p-it-1', 'p-it-2'], lab_finance: [] },
    }),
  };
  const viaTeam = ask(
    { requester: { kind: 'agent', id: 'a-jml' }, params: { group: STANDARD, user: 'p-new' } },
    facts,
  );
  assert.equal(viaTeam.tier, 'escalation');
  assert.equal(viaTeam.rule, 'access_for_someone_else');
  assert.deepEqual(viaTeam.entitled, ['p-it-2']);
});

test('an id that is both a person and an agent never gets the self row', () => {
  // The base rules already refuse such a requester; this pins that the
  // type's "asking for yourself" can't be reached by an agent's id.
  const facts: Facts = {
    directory: looseDirectory({
      people: [person('p-it-1'), person('twin')],
      agents: [agent('twin', 'p-it-1', ['access'])],
      teams: { lab_it: ['p-it-1'], lab_finance: [] },
    }),
  };
  for (const kind of ['person', 'agent'] as const) {
    const result = ask({ requester: { kind, id: 'twin' }, params: { group: STANDARD, user: 'twin' } }, facts);
    assert.equal(result.tier, 'blocked', kind);
    assert.equal(result.rule, 'blocked_unknown_requester', kind);
  }
});

// Test 4.
test('any other action is blocked', () => {
  for (const action of ['remove_group_member', 'add_member', 'add_group_members', 'add_group_owner']) {
    const result = ask({ action });
    blockedBy(result, 'access_action_not_allowed', action);
    assert.deepEqual(result.friction, [], action);
  }
});

// Test 5.
test('params with a missing key, an extra key or a value that is not a string are blocked', () => {
  const bad: readonly Request['params'][] = [
    {},
    { group: STANDARD },
    { user: 'lab-person-06' },
    { group: STANDARD, user: 'lab-person-06', role: 'owner' },
    { group: STANDARD, user: 'lab-person-06', expires: null },
    { group: STANDARD, member: 'lab-person-06' },
    { group: 7, user: 'lab-person-06' },
    { group: STANDARD, user: 6 },
    { group: STANDARD, user: null },
    { group: STANDARD, user: true },
    { group: [STANDARD], user: 'lab-person-06' },
    { group: STANDARD, user: ['lab-person-06'] },
    { group: STANDARD, user: { id: 'lab-person-06' } },
    { group: { key: STANDARD }, user: 'lab-person-06' },
  ];
  for (const params of bad) {
    const result = ask({ params });
    blockedBy(result, 'access_params_not_allowed', JSON.stringify(params));
    assert.deepEqual(result.friction, []);
    // An agent's bad params raise no flag either.
    assert.deepEqual(ask({ requester: JML, params }).friction, [], JSON.stringify(params));
  }
});

// Test 6.
test('a group that is not on the list, or a near miss of one, is blocked', () => {
  const groups = [
    'lab-group-hr',
    'Lab-Group-Standard',
    'LAB-GROUP-STANDARD',
    'lab-group-standard ',
    ' lab-group-standard',
    'lab-group-standard2',
    'lab-group-standar',
    'lab-group',
    'lab-group-',
    'lab_group_standard',
    '',
    '*',
    '__proto__',
    'constructor',
    'toString',
    'size',
  ];
  for (const group of groups) {
    const result = ask({ params: { group, user: 'lab-person-06' } });
    blockedBy(result, 'access_group_not_allowed', JSON.stringify(group));
    assert.deepEqual(result.friction, []);
  }
});

// Test 7.
test('a user who is not a known person is blocked; only an agent raises a flag for it', () => {
  const users = ['lab-person-99', 'lab-agent-jml', 'LAB-PERSON-06', 'lab-person-06 ', 'has space', ''];
  for (const user of users) {
    for (const group of [STANDARD, FINANCE]) {
      const params = { group, user };
      const byPerson = ask({ params });
      blockedBy(byPerson, 'access_user_unknown', `person ${JSON.stringify(user)}`);
      assert.deepEqual(byPerson.friction, [], `person ${JSON.stringify(user)}`);

      const byAgent = ask({ requester: JML, params });
      blockedBy(byAgent, 'access_user_unknown', `agent ${JSON.stringify(user)}`);
      assert.deepEqual(byAgent.friction, [SUBJECT_UNKNOWN], `agent ${JSON.stringify(user)}`);
    }
  }
});

test('a user the directory holds as both a person and an agent is not a known person', () => {
  const facts: Facts = {
    directory: looseDirectory({
      people: [person('p-it-1'), person('p-asks'), person('twin')],
      agents: [agent('twin', 'p-it-1', []), agent('a-jml', 'p-it-1', ['access'])],
      teams: { lab_it: ['p-it-1'], lab_finance: ['p-it-1'] },
    }),
  };
  for (const group of [STANDARD, FINANCE]) {
    const params = { group, user: 'twin' };
    const byPerson = ask({ requester: { kind: 'person', id: 'p-asks' }, params }, facts);
    blockedBy(byPerson, 'access_user_unknown', group);
    assert.deepEqual(byPerson.friction, [], group);
    const byAgent = ask({ requester: { kind: 'agent', id: 'a-jml' }, params }, facts);
    blockedBy(byAgent, 'access_user_unknown', group);
    assert.deepEqual(byAgent.friction, [SUBJECT_UNKNOWN], group);
  }
});

test('a user that is not the shape of an id is never sent to the directory', () => {
  const real = looseDirectory({
    people: [person('p-it-1'), person('p-asks')],
    teams: { lab_it: ['p-it-1'], lab_finance: [] },
  });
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
  const requester = { kind: 'person', id: 'p-asks' } as const;
  for (const user of ['has space', '', 'x'.repeat(256)]) {
    blockedBy(ask({ requester, params: { group: STANDARD, user } }, facts), 'access_user_unknown');
  }
  assert.deepEqual([...new Set(sent)], ['p-asks']);
});

// Test 8.
test('every blocked answer of the type carries the same notice', () => {
  const blocked = [
    ask({ action: 'remove_group_member' }),
    ask({ params: { group: STANDARD } }),
    ask({ params: { group: 'lab-group-hr', user: 'lab-person-06' } }),
    ask({ params: { group: STANDARD, user: 'lab-person-99' } }),
    ask({ requester: JML, params: { group: FINANCE, user: 'lab-person-99' } }),
  ];
  assert.deepEqual(blocked.map((result) => result.rule), [
    'access_action_not_allowed',
    'access_params_not_allowed',
    'access_group_not_allowed',
    'access_user_unknown',
    'access_user_unknown',
  ]);
  for (const result of blocked) assert.equal(result.notice, NOT_ALLOWED, result.rule);
});

test('the checks run in order: the first that fails names the result', () => {
  // Everything wrong at once, then one thing fixed at a time.
  const wrong = { group: 'lab-group-hr', user: 'lab-person-99', extra: 'x' };
  assert.equal(ask({ action: 'add_member', params: wrong }).rule, 'access_action_not_allowed');
  assert.equal(ask({ params: wrong }).rule, 'access_params_not_allowed');
  assert.equal(ask({ params: { group: 'lab-group-hr', user: 'lab-person-99' } }).rule, 'access_group_not_allowed');
  assert.equal(ask({ params: { group: STANDARD, user: 'lab-person-99' } }).rule, 'access_user_unknown');
});

// Test 9.
test('the person being added can not decide the request', () => {
  const request = asked({ params: { group: FINANCE, user: 'lab-person-04' } });
  const result = REQUEST_TYPES.evaluate(request, LAB, NOT_PAUSED);
  assert.equal(result.tier, 'escalation');
  assert.deepEqual(result.entitled, ['lab-person-05']);
  assert.deepEqual(result.removals, [
    { id: 'lab-person-04', from: 'team', reason: 'subject_cannot_decide' },
  ]);
  assert.deepEqual(REQUEST_TYPES.mayDecide(request, { kind: 'person', id: 'lab-person-04' }, LAB), {
    allowed: false,
    code: 'is_subject',
    message: "You can't decide a request that gives you access",
  });
  assert.deepEqual(REQUEST_TYPES.mayDecide(request, { kind: 'person', id: 'lab-person-05' }, LAB), {
    allowed: true,
  });
});

// Test 10.
test('paused, the one auto row becomes an escalation to the same team', () => {
  for (const state of [PAUSED, undefined, {}]) {
    // Called directly: a missing state must reach the registry as missing.
    const result = REQUEST_TYPES.evaluate(asked(), LAB, state);
    assert.equal(result.tier, 'escalation');
    assert.equal(result.rule, 'escalated_auto_approvals_paused');
    assert.deepEqual(result.fired, ['access_standard_group_self', 'escalated_auto_approvals_paused']);
    assert.equal(result.team, 'lab_it');
    assert.deepEqual(result.entitled, ['lab-person-03']);
    assert.deepEqual(result.blast_radius, lines('lab-person-06', STANDARD));
  }
});

test('with nobody left on the owning team it goes to the tenant Owner, never auto', () => {
  // The only member of lab_it asks for themselves.
  const result = ask({
    requester: { kind: 'person', id: 'lab-person-03' },
    params: { group: STANDARD, user: 'lab-person-03' },
  });
  assert.equal(result.tier, 'escalation');
  assert.equal(result.rule, 'escalated_fallback_no_eligible_decider');
  assert.equal(result.route, 'fallback');
  assert.deepEqual(result.entitled, ['lab-person-01']);
  assert.deepEqual(result.friction, [{ blocked_on: 'other', code: 'no_eligible_decider' }]);
});

test('Access never raises the protected user flag: adding a tenant Owner to a group is decided by a person', () => {
  for (const requester of [INTERN, JML]) {
    for (const group of [STANDARD, FINANCE]) {
      const result = ask({ requester, params: { group, user: 'lab-person-01' } });
      const label = `${requester.id} ${group}`;
      // The type allows it: its own rule fired first, and it is not blocked.
      assert.match(result.fired[0] ?? '', /^access_(for_someone_else|sensitive_group)$/, label);
      assert.deepEqual(
        result.friction.filter((flag) => flag.code !== 'no_eligible_decider'),
        [],
        label,
      );
      // One case ends with nobody to decide: the agent's owner is the only
      // member of lab_it and the subject is the only tenant Owner.
      const nobody = requester === JML && group === STANDARD;
      assert.equal(result.tier, nobody ? 'blocked' : 'escalation', label);
      if (nobody) assert.equal(result.rule, 'blocked_no_eligible_decider', label);
    }
  }
});
