// The real registry: the two request types of Mark 1 inside the base rules,
// checked against the lab list, with the two Loom beats.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { fingerprintRequest } from '../../../src/canonical/fingerprint.ts';
import { LAB_DIRECTORY, LAB_DIRECTORY_DATA } from '../../../src/directory/lab.ts';
import { BASE_FRICTION_CODES } from '../../../src/policy/base.ts';
import { REQUEST_TYPES } from '../../../src/policy/request-types.ts';
import type { Facts, PolicyResult } from '../../../src/policy/types.ts';
import type { Request } from '../../../src/request/types.ts';
import { NOT_PAUSED, PAUSED, checkBaseRules, checkNoMemory, looseDirectory, person, agent } from './fixtures.ts';
import type { TypeSample } from './fixtures.ts';

const LAB: Facts = { directory: LAB_DIRECTORY };
const GROUPS = ['lab-group-standard', 'lab-group-finance'];
const ACTIONS = ['disable_user_sign_in', 'revoke_user_sessions'];
const PEOPLE = LAB_DIRECTORY_DATA.people.map((one) => one.id);

function access(requester: Request['requester'], group: string, user: string): Request {
  return { requester, type: 'access', action: 'add_group_member', params: { group, user }, reason: 'r' };
}

function permission(requester: Request['requester'], action: string, user: string): Request {
  return { requester, type: 'agent_permission', action, params: { user }, reason: 'r' };
}

// Every request the two types accept or refuse on the lab list: each
// requester, each group or action, each person as the subject, and one
// subject nobody knows.
function everyRequest(): Request[] {
  const requesters: Request['requester'][] = [
    ...PEOPLE.map((id) => ({ kind: 'person' as const, id })),
    ...LAB_DIRECTORY_DATA.agents.map((one) => ({ kind: 'agent' as const, id: one.id })),
  ];
  const requests: Request[] = [];
  for (const requester of requesters) {
    for (const user of [...PEOPLE, 'lab-person-99']) {
      for (const group of GROUPS) requests.push(access(requester, group, user));
      for (const action of ACTIONS) requests.push(permission(requester, action, user));
    }
  }
  return requests;
}

// Test 18.
test('the real registry holds exactly the two request types and hands out no type policy', () => {
  assert.deepEqual(REQUEST_TYPES.types(), ['access', 'agent_permission']);
  assert.ok(Object.isFrozen(REQUEST_TYPES));
  assert.ok(Object.isFrozen(REQUEST_TYPES.types()));
  assert.deepEqual(Object.keys(REQUEST_TYPES).sort(), ['evaluate', 'mayDecide', 'types']);
  for (const value of Object.values(REQUEST_TYPES)) assert.equal(typeof value, 'function');
});

// Test 19.
test('every real type keeps the base rules, for a person and for an agent', () => {
  assert.ok(REQUEST_TYPES.types().length > 0);
  const asPerson = (type: string): TypeSample =>
    type === 'access'
      ? {
          requester: 'lab-person-06',
          action: 'add_group_member',
          params: { group: 'lab-group-standard', user: 'lab-person-06' },
        }
      : { requester: 'lab-person-06', action: 'disable_user_sign_in', params: { user: 'lab-person-04' } };
  assert.equal(checkBaseRules(REQUEST_TYPES, LAB, asPerson), 2);

  const asAgent = (type: string): TypeSample =>
    type === 'access'
      ? {
          requester: 'lab-agent-jml',
          kind: 'agent',
          action: 'add_group_member',
          params: { group: 'lab-group-finance', user: 'lab-person-06' },
        }
      : {
          requester: 'lab-agent-jml',
          kind: 'agent',
          action: 'disable_user_sign_in',
          params: { user: 'lab-person-06' },
        };
  assert.equal(checkBaseRules(REQUEST_TYPES, LAB, asAgent), 2);
});

// Test 20.
test('a type that is not registered is still blocked', () => {
  for (const type of ['finance_access', 'standard_access', 'accesss', 'agent', 'made_up']) {
    const result = REQUEST_TYPES.evaluate(
      { ...access({ kind: 'person', id: 'lab-person-06' }, 'lab-group-standard', 'lab-person-06'), type },
      LAB,
      NOT_PAUSED,
    );
    assert.equal(result.tier, 'blocked', type);
    assert.equal(result.rule, 'blocked_unknown_type', type);
  }
});

// Test 21.
test('the lab list and the types agree', () => {
  // Every team a type names is a team the lab directory knows.
  const teams = new Set<string>();
  for (const request of everyRequest()) {
    const result = REQUEST_TYPES.evaluate(request, LAB, NOT_PAUSED);
    assert.notEqual(result.rule, 'blocked_unknown_team', JSON.stringify(request));
    if (result.team !== null) teams.add(result.team);
  }
  assert.deepEqual([...teams].sort(), ['lab_finance', 'lab_it', 'lab_security']);
  for (const team of teams) assert.notEqual(LAB_DIRECTORY.teamMembers(team), undefined, team);

  // Every type a lab agent may ask for is registered.
  const registered = REQUEST_TYPES.types();
  assert.ok(LAB_DIRECTORY_DATA.agents.length > 0);
  for (const one of LAB_DIRECTORY_DATA.agents) {
    for (const type of one.allowed_types) assert.ok(registered.includes(type), `${one.id}: ${type}`);
  }
});

test('the mock ticket script is a channel for people: there is no ticket agent', () => {
  assert.deepEqual(LAB_DIRECTORY_DATA.agents.map((one) => one.id), ['lab-agent-jml']);
  assert.equal(LAB_DIRECTORY.agent('lab-agent-ticket'), undefined);
});

test('on the lab list, only a person asking for themselves for the standard group is approved by rule', () => {
  let auto = 0;
  for (const request of everyRequest()) {
    const result = REQUEST_TYPES.evaluate(request, LAB, NOT_PAUSED);
    if (result.tier !== 'auto_approve') continue;
    auto += 1;
    assert.equal(request.type, 'access');
    assert.equal(request.requester.kind, 'person');
    assert.equal(request.params.user, request.requester.id);
    assert.equal(request.params.group, 'lab-group-standard');
    assert.equal(result.rule, 'access_standard_group_self');
    // Someone other than the requester can revoke it.
    assert.ok(result.entitled.length > 0);
    assert.equal(result.entitled.includes(request.requester.id), false);
  }
  // Everyone but the only member of lab_it, who ends with the tenant Owner.
  assert.equal(auto, PEOPLE.length - 1);
  // Paused, nothing is.
  for (const request of everyRequest()) {
    assert.notEqual(REQUEST_TYPES.evaluate(request, LAB, PAUSED).tier, 'auto_approve');
  }
});

test('every friction flag on a real result is one its type declares, and only on a blocked answer', () => {
  const declared: Readonly<Record<string, readonly string[]>> = {
    access: ['missing_fact subject_unknown'],
    agent_permission: ['missing_fact subject_unknown', 'other protected_user_target'],
  };
  const seen = new Set<string>();
  for (const request of everyRequest()) {
    const result = REQUEST_TYPES.evaluate(request, LAB, NOT_PAUSED);
    for (const flag of result.friction) {
      if (BASE_FRICTION_CODES.includes(flag.code)) continue;
      const pair = `${flag.blocked_on} ${flag.code}`;
      assert.ok(declared[request.type]?.includes(pair), `${request.type}: ${pair}`);
      assert.equal(result.tier, 'blocked', pair);
      seen.add(`${request.type} ${pair}`);
    }
  }
  assert.deepEqual([...seen].sort(), [
    'access missing_fact subject_unknown',
    'agent_permission missing_fact subject_unknown',
    'agent_permission other protected_user_target',
  ]);
});

test('each type declares exactly the friction flags it may raise', () => {
  // A declaration a type never uses changes no answer, so it is read from
  // the source: the list on the policy, and each flag it names.
  const sourceOf = (file: string): string =>
    readFileSync(join(import.meta.dirname, '..', '..', '..', 'src', 'policy', file), 'utf8');
  const declaredIn = (source: string): string[] => {
    const lists = [...source.matchAll(/friction_flags: Object\.freeze\(\[([^\]]*)\]\)/g)];
    assert.equal(lists.length, 1);
    const names = (lists[0]?.[1] ?? '').split(',').map((name) => name.trim());
    // Every flag the file defines, by the name of its constant.
    const flags = new Map<string, string>();
    const definition =
      /const ([A-Z_]+): FrictionFlag = Object\.freeze\(\{\s*blocked_on: '([a-z_]+)',\s*code: '([a-z_]+)',\s*\}\);/g;
    for (const match of source.matchAll(definition)) {
      flags.set(match[1] ?? '', `${match[2]} ${match[3]}`);
    }
    return names.map((name) => {
      const pair = flags.get(name);
      assert.ok(pair !== undefined, name);
      return pair;
    });
  };
  assert.deepEqual(declaredIn(sourceOf('access.ts')), ['missing_fact subject_unknown']);
  assert.deepEqual(declaredIn(sourceOf('agent-permission.ts')), [
    'missing_fact subject_unknown',
    'other protected_user_target',
  ]);
});

// Test 24, the part about memory.
test('the real types keep no memory between calls', () => {
  const first = access({ kind: 'person', id: 'lab-person-06' }, 'lab-group-standard', 'lab-person-06');
  checkNoMemory(REQUEST_TYPES, LAB, first, everyRequest(), PEOPLE);
  const second = permission({ kind: 'agent', id: 'lab-agent-jml' }, 'revoke_user_sessions', 'lab-person-04');
  checkNoMemory(REQUEST_TYPES, LAB, second, everyRequest(), PEOPLE);
});

// Test 25.
test('Loom beat 1: a lab person asks for the standard group for themselves', () => {
  const request = access({ kind: 'person', id: 'lab-person-04' }, 'lab-group-standard', 'lab-person-04');
  const result = REQUEST_TYPES.evaluate(request, LAB, NOT_PAUSED);
  assert.deepEqual(result, {
    tier: 'auto_approve',
    rule: 'access_standard_group_self',
    notice: 'This request was approved by policy.',
    fired: ['access_standard_group_self'],
    route: 'team',
    team: 'lab_it',
    entitled: ['lab-person-03'],
    blast_radius: [
      'Adds lab-person-04 to the group lab-group-standard.',
      'Lasts until someone removes it.',
      'Can be undone: remove the member.',
    ],
    removals: [],
    friction: [],
  });
  // Someone other than the requester can revoke it, and the requester can't.
  assert.deepEqual(REQUEST_TYPES.mayDecide(request, { kind: 'person', id: 'lab-person-03' }, LAB), {
    allowed: true,
  });
  assert.equal(REQUEST_TYPES.mayDecide(request, { kind: 'person', id: 'lab-person-04' }, LAB).allowed, false);
});

const BEAT_2 = access({ kind: 'agent', id: 'lab-agent-jml' }, 'lab-group-finance', 'lab-person-04');

// Test 26.
test('Loom beat 2: the JML agent asks to add a lab person to the finance group', () => {
  for (const on_behalf_of of [undefined, 'lab-person-03']) {
    const request: Request = on_behalf_of === undefined ? BEAT_2 : { ...BEAT_2, on_behalf_of };
    const result = REQUEST_TYPES.evaluate(request, LAB, NOT_PAUSED);
    assert.deepEqual(result, {
      tier: 'escalation',
      rule: 'access_sensitive_group',
      notice: 'This request is waiting for a decision.',
      fired: ['access_sensitive_group'],
      route: 'team',
      team: 'lab_finance',
      entitled: ['lab-person-05'],
      blast_radius: [
        'Adds lab-person-04 to the group lab-group-finance.',
        'Lasts until someone removes it.',
        'Can be undone: remove the member.',
      ],
      removals: [{ id: 'lab-person-04', from: 'team', reason: 'subject_cannot_decide' }],
      friction: [],
    });
    const may = (id: string) => REQUEST_TYPES.mayDecide(request, { kind: 'person', id }, LAB);
    // The agent's owner and the subject are not among the deciders.
    assert.equal(result.entitled.includes('lab-person-03'), false);
    assert.equal(may('lab-person-03').allowed, false);
    assert.deepEqual(may('lab-person-04'), {
      allowed: false,
      code: 'is_subject',
      message: "You can't decide a request that gives you access",
    });
    // A finance member who is not the subject may decide.
    assert.deepEqual(may('lab-person-05'), { allowed: true });
  }
  // With the agent's owner on the finance team, the owner is removed too.
  const facts: Facts = {
    directory: looseDirectory({
      people: [person('p-it'), person('p-fin'), person('p-new')],
      agents: [agent('a-jml', 'p-it', ['access'])],
      teams: { lab_finance: ['p-it', 'p-fin', 'p-new'], lab_it: ['p-it'] },
    }),
  };
  const result = REQUEST_TYPES.evaluate(
    access({ kind: 'agent', id: 'a-jml' }, 'lab-group-finance', 'p-new'),
    facts,
    NOT_PAUSED,
  );
  assert.deepEqual(result.entitled, ['p-fin']);
  assert.deepEqual(result.removals, [
    { id: 'p-it', from: 'team', reason: 'agent_owner_cannot_decide_own_agent' },
    { id: 'p-new', from: 'team', reason: 'subject_cannot_decide' },
  ]);
});

// Test 27.
test('the fingerprint of beat 2 covers the blast radius list and not the reason', () => {
  const result: PolicyResult = REQUEST_TYPES.evaluate(BEAT_2, LAB, NOT_PAUSED);
  const print = fingerprintRequest(BEAT_2, result.blast_radius);
  assert.match(print, /^[0-9a-f]{64}$/);

  // Two different reasons: the same decision, the same list, the same print.
  const other = { ...BEAT_2, reason: 'a different reason altogether' };
  const otherResult = REQUEST_TYPES.evaluate(other, LAB, NOT_PAUSED);
  assert.deepEqual(otherResult, result);
  assert.equal(fingerprintRequest(other, otherResult.blast_radius), print);

  // One line changed, dropped or moved: another print.
  const [first = '', second = '', third = ''] = result.blast_radius;
  assert.equal(result.blast_radius.length, 3);
  for (const changed of [
    [first, 'Lasts for one hour.', third],
    [first, second],
    [second, first, third],
    [first.replace('lab-person-04', 'lab-person-05'), second, third],
  ]) {
    assert.notEqual(fingerprintRequest(BEAT_2, changed), print, JSON.stringify(changed));
  }
  // The other group gives another list, so another print.
  const standard = access(BEAT_2.requester, 'lab-group-standard', 'lab-person-04');
  const standardResult = REQUEST_TYPES.evaluate(standard, LAB, NOT_PAUSED);
  assert.notDeepEqual(standardResult.blast_radius, result.blast_radius);
});

// Test 31.
test('with a 255-character user id every blast radius line of both types fits the limit', () => {
  const long = 'u'.repeat(255);
  const facts: Facts = {
    directory: looseDirectory({
      people: [person(long), person('p-it'), person('p-fin'), person('p-sec'), person('p-asks')],
      agents: [agent('a-jml', 'p-asks', ['access', 'agent_permission'])],
      teams: { lab_it: ['p-it'], lab_finance: ['p-fin'], lab_security: ['p-sec'] },
    }),
  };
  const jml = { kind: 'agent', id: 'a-jml' } as const;
  const requests = [
    ...GROUPS.map((group) => access({ kind: 'person', id: long }, group, long)),
    ...GROUPS.map((group) => access(jml, group, long)),
    ...ACTIONS.map((action) => permission(jml, action, long)),
  ];
  assert.equal(requests.length, 6);
  for (const request of requests) {
    const result = REQUEST_TYPES.evaluate(request, facts, NOT_PAUSED);
    const label = `${request.type} ${request.action} ${JSON.stringify(Object.keys(request.params))}`;
    assert.notEqual(result.tier, 'blocked', label);
    assert.equal(result.blast_radius.length, 3, label);
    assert.ok(result.blast_radius[0]?.includes(long), label);
    for (const line of result.blast_radius) assert.ok(line.length <= 400, `${label}: ${line.length}`);
  }
});
