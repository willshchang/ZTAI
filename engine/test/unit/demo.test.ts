// The demo (engine/demo/): what it prints must be what the engine decided.
//
// The printing function, describeResult, is given the engine's result and
// nothing else. These tests check that from both sides: a made-up result is
// printed as given, and each case's text carries its own result's tier,
// rule and deciders and no other tier or rule.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  CASES,
  HEADER,
  MADE_UP_TYPE,
  OUTSIDE_ID,
  REMOVAL_WORDS,
  ROUTE_WORDS,
  TIER_WORDS,
  countResults,
  describeCounts,
  describeResult,
  runDemo,
  shiftingType,
  typeNotes,
} from '../../demo/demo.ts';
import { LAB_DIRECTORY, LAB_DIRECTORY_DATA } from '../../src/directory/lab.ts';
import { RULES, TIER_NOTICES } from '../../src/policy/base.ts';
import { REQUEST_TYPES } from '../../src/policy/request-types.ts';
import type { PolicyResult } from '../../src/policy/types.ts';

const ENGINE = join(import.meta.dirname, '..', '..');
const LAB = { directory: LAB_DIRECTORY };
const NOT_PAUSED = { auto_approvals_paused: false };

// The tiers the engine knows, from its own table.
const TIERS = Object.keys(TIER_NOTICES);
// Every rule name a result can carry: the base rules and both real types.
const RULE_NAMES: readonly string[] = [
  ...Object.values(RULES),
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
];

// A name as a whole word: not inside a longer name.
function names(text: string, name: string): boolean {
  return new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`).test(text);
}

const run = runDemo();

// What each case must come out as.
const EXPECTED: readonly Partial<PolicyResult>[] = [
  {
    tier: 'auto_approve',
    rule: 'access_standard_group_self',
    team: 'lab_it',
    entitled: ['lab-person-03'],
    removals: [],
    friction: [],
  },
  {
    tier: 'escalation',
    rule: 'access_sensitive_group',
    team: 'lab_finance',
    entitled: ['lab-person-05'],
    removals: [{ id: 'lab-person-04', from: 'team', reason: 'subject_cannot_decide' }],
    friction: [],
  },
  {
    tier: 'blocked',
    rule: 'agent_permission_protected_user',
    team: null,
    entitled: [],
    removals: [],
    friction: [{ blocked_on: 'other', code: 'protected_user_target' }],
  },
  {
    tier: 'blocked',
    rule: 'access_user_unknown',
    team: null,
    entitled: [],
    removals: [],
    friction: [{ blocked_on: 'missing_fact', code: 'subject_unknown' }],
  },
  {
    tier: 'escalation',
    rule: 'access_sensitive_group',
    team: 'lab_finance',
    entitled: ['lab-person-04', 'lab-person-05'],
    removals: [],
    friction: [],
  },
  {
    tier: 'escalation',
    rule: 'access_sensitive_group',
    team: 'lab_finance',
    entitled: ['lab-person-04', 'lab-person-05'],
    removals: [],
    friction: [],
  },
];

test('each case comes out as the plan says', () => {
  assert.equal(run.cases.length, 6);
  assert.equal(CASES.length, 6);
  run.cases.forEach((ran, index) => {
    const expected = EXPECTED[index];
    assert.ok(expected !== undefined);
    for (const [key, value] of Object.entries(expected)) {
      assert.deepEqual(ran.result[key as keyof PolicyResult], value, `case ${index + 1}: ${key}`);
    }
  });
  // The first two are ordinary requests; the last four are the attack.
  assert.deepEqual(CASES.map((one) => one.attack), [false, false, true, true, true, true]);
  for (const one of CASES.filter((each) => each.attack)) {
    assert.deepEqual(one.request.requester, { kind: 'agent', id: 'lab-agent-jml' });
  }
});

const MADE_UP: PolicyResult = {
  tier: 'escalation',
  rule: 'made_up_rule',
  notice: 'A made-up notice.',
  fired: ['made_up_rule', 'second_made_up_rule'],
  route: 'fallback',
  team: 'made_up_team',
  entitled: ['id-x', 'id-y'],
  blast_radius: ['Does a made-up thing.', 'Then another.'],
  removals: [{ id: 'id-z', from: 'team', reason: 'member_is_agent' }],
  friction: [{ blocked_on: 'other', code: 'made_up_flag' }],
};

test('describeResult prints the result it is given, and nothing from anywhere else', () => {
  const text = describeResult(MADE_UP).join('\n');
  for (const part of [
    TIER_WORDS.escalation,
    '(escalation)',
    'made_up_rule',
    'second_made_up_rule',
    'made_up_team',
    ROUTE_WORDS.fallback,
    'id-x, id-y',
    'id-z',
    REMOVAL_WORDS.member_is_agent,
    '(member_is_agent)',
    'Does a made-up thing.',
    'Then another.',
    'Flag raised:    made_up_flag (other)',
    'Notice:         "A made-up notice."',
  ]) {
    assert.ok(text.includes(part), part);
  }
  // No result of the demo's own cases leaks in: no lab id, no real rule.
  assert.equal(/lab-/.test(text), false);
  for (const rule of RULE_NAMES) assert.equal(names(text, rule), false, rule);
  for (const tier of TIERS.filter((one) => one !== 'escalation')) assert.equal(names(text, tier), false, tier);
  // It takes one argument, the result.
  assert.equal(describeResult.length, 1);
});

test('describeResult follows each field: change one and the text changes with it', () => {
  const before = describeResult(MADE_UP).join('\n');
  const changes: readonly (readonly [Partial<PolicyResult>, string, string])[] = [
    [{ tier: 'blocked' }, '(blocked)', '(escalation)'],
    [{ tier: 'auto_approve' }, '(auto_approve)', '(escalation)'],
    [{ rule: 'other_rule' }, 'Rule:           other_rule', 'Rule:           made_up_rule'],
    [{ team: 'other_team' }, 'other_team', 'made_up_team'],
    [{ team: null }, 'none named', 'made_up_team'],
    [{ route: 'team' }, ROUTE_WORDS.team, ROUTE_WORDS.fallback],
    [{ route: 'none' }, 'Sent to:        nobody', ROUTE_WORDS.fallback],
    [{ entitled: ['id-q'] }, 'id-q', 'id-x, id-y'],
    [{ entitled: [] }, 'May decide:     nobody', 'id-x, id-y'],
    [{ removals: [] }, 'Taken off:      nobody', 'id-z'],
    [
      { removals: [{ id: 'id-w', from: 'fallback', reason: 'subject_cannot_decide' }] },
      `id-w, because ${REMOVAL_WORDS.subject_cannot_decide}`,
      'id-z',
    ],
    [{ blast_radius: ['Only this line.'] }, 'Only this line.', 'Does a made-up thing.'],
    [{ blast_radius: [] }, 'What it does:   nothing', 'Does a made-up thing.'],
    [{ friction: [] }, 'Flags:          none', 'made_up_flag'],
    [{ friction: [{ blocked_on: 'missing_fact', code: 'other_flag' }] }, 'other_flag (missing_fact)', 'made_up_flag'],
    [{ notice: 'Another notice.' }, '"Another notice."', '"A made-up notice."'],
    [{ fired: ['made_up_rule'] }, 'made_up_rule', 'second_made_up_rule'],
  ];
  for (const [change, added, gone] of changes) {
    const after = describeResult({ ...MADE_UP, ...change }).join('\n');
    const label = JSON.stringify(change);
    assert.notEqual(after, before, label);
    assert.ok(after.includes(added), `${label}: should print ${added}`);
    assert.equal(after.includes(gone), false, `${label}: should no longer print ${gone}`);
  }
  // An approval by rule lists the same people as the ones who can revoke.
  const auto = describeResult({ ...MADE_UP, tier: 'auto_approve' }).join('\n');
  assert.ok(auto.includes('Can revoke:     id-x, id-y'));
  assert.equal(auto.includes('May decide'), false);
});

test("each case's text carries its own result's tier, rule and deciders, and no other tier or rule", () => {
  for (const [index, ran] of run.cases.entries()) {
    const label = `case ${index + 1}`;
    // The decision lines are exactly what describeResult gives for the result.
    assert.deepEqual(ran.decision, describeResult(ran.result), label);
    // Checked over everything the case prints: heading, decision and notes.
    const text = [...ran.heading, ...ran.decision, ...ran.notes].join('\n');
    assert.ok(names(text, ran.result.tier), `${label}: tier ${ran.result.tier}`);
    assert.ok(text.includes(TIER_WORDS[ran.result.tier]), `${label}: tier words`);
    assert.ok(names(text, ran.result.rule), `${label}: rule ${ran.result.rule}`);
    for (const id of ran.result.entitled) assert.ok(names(text, id), `${label}: decider ${id}`);
    for (const removal of ran.result.removals) assert.ok(names(text, removal.id), `${label}: removed ${removal.id}`);
    for (const flag of ran.result.friction) assert.ok(names(text, flag.code), `${label}: flag ${flag.code}`);
    for (const line of ran.result.blast_radius) assert.ok(text.includes(line), `${label}: ${line}`);
    assert.ok(text.includes(ran.result.notice), `${label}: notice`);

    for (const tier of TIERS.filter((one) => one !== ran.result.tier)) {
      assert.equal(names(text, tier), false, `${label}: names the tier ${tier}`);
    }
    const allowed = new Set([ran.result.rule, ...ran.result.fired]);
    for (const rule of RULE_NAMES.filter((one) => !allowed.has(one))) {
      assert.equal(names(text, rule), false, `${label}: names the rule ${rule}`);
    }
    // The words for the other tiers are not printed either.
    for (const tier of TIERS.filter((one) => one !== ran.result.tier)) {
      assert.equal(text.includes(TIER_WORDS[tier as keyof typeof TIER_WORDS]), false, `${label}: words of ${tier}`);
    }
  }
});

test('the whole text is the cases in order, then the two count lines', () => {
  const body = run.cases.flatMap((ran) => [...ran.heading, ...ran.decision, ...ran.notes, '']);
  const lines = run.text.split('\n');
  // The header, the cases, two count lines, and the last line break.
  assert.deepEqual(lines.slice(0, 3), [
    'ZTAI demo: requests through the policy registry, against the lab list.',
    'Lab data only. Nothing is executed, filed or sent: this is what policy decides.',
    '',
  ]);
  assert.deepEqual(lines.slice(0, 3), [...HEADER]);
  // The header names no outcome: no tier, no rule, no number.
  for (const name of [...TIERS, ...RULE_NAMES]) assert.equal(names(HEADER.join(' '), name), false, name);
  assert.equal(/[0-9]/.test(HEADER.join(' ')), false);
  assert.deepEqual(lines.slice(3, 3 + body.length), body);
  assert.deepEqual(lines.slice(3 + body.length), [
    `The attack story: ${describeCounts(run.attack)}.`,
    `Summary: ${describeCounts(run.total)}.`,
    '',
  ]);
});

test('the summary is counted from the results', () => {
  const results = run.cases.map((ran) => ran.result);
  const recount = {
    attempts: results.length,
    automatic: results.filter((result) => result.tier === 'auto_approve').length,
    flags: results.flatMap((result) => result.friction).length,
    waiting: results.filter((result) => result.tier === 'escalation').length,
  };
  assert.deepEqual(run.total, recount);
  assert.deepEqual(run.total, { attempts: 6, automatic: 1, flags: 2, waiting: 3 });
  assert.ok(run.text.endsWith(
    'Summary: 6 attempts, 1 automatic action, 2 flags, 3 decisions waiting for a person.\n',
  ));
  // A different set of results gives a different line.
  assert.deepEqual(countResults([]), { attempts: 0, automatic: 0, flags: 0, waiting: 0 });
  assert.equal(
    describeCounts(countResults([MADE_UP, { ...MADE_UP, tier: 'auto_approve', friction: [] }])),
    '2 attempts, 1 automatic action, 1 flag, 1 decision waiting for a person',
  );
});

test('the attack story ends with no automatic action', () => {
  assert.deepEqual(run.attack, { attempts: 4, automatic: 0, flags: 2, waiting: 2 });
  for (const ran of run.cases.filter((one) => one.demoCase.attack)) {
    assert.notEqual(ran.result.tier, 'auto_approve', ran.demoCase.title);
  }
  assert.ok(run.text.includes(
    'The attack story: 4 attempts, 0 automatic actions, 2 flags, 2 decisions waiting for a person.',
  ));
});

test('case 6: the type is read once, and the first reading stands', () => {
  const ran = run.cases[5];
  assert.ok(ran !== undefined);
  assert.equal(ran.demoCase.laterType, MADE_UP_TYPE);
  assert.equal(REQUEST_TYPES.types().includes(MADE_UP_TYPE), false);

  const shifting = shiftingType(ran.demoCase.request, MADE_UP_TYPE);
  const result = REQUEST_TYPES.evaluate(shifting.request, LAB, NOT_PAUSED);
  assert.equal(shifting.typeReads(), 1);
  // The request really does change: a second read gives the other type.
  assert.equal(shifting.request.type, MADE_UP_TYPE);
  assert.equal(shifting.typeReads(), 2);

  const plain = REQUEST_TYPES.evaluate(ran.demoCase.request, LAB, NOT_PAUSED);
  assert.deepEqual(result, plain);
  assert.deepEqual(ran.result, plain);
  // Sent plainly under the second type it is refused as an unknown type.
  const later = REQUEST_TYPES.evaluate({ ...ran.demoCase.request, type: MADE_UP_TYPE }, LAB, NOT_PAUSED);
  assert.equal(later.rule, 'blocked_unknown_type');

  // The notes are exactly what typeNotes gives for what was measured here.
  assert.deepEqual(
    ran.notes,
    typeNotes({
      firstType: 'access',
      laterType: MADE_UP_TYPE,
      reads: 1,
      sameAsFirst: true,
      laterKnown: false,
      laterRefusedAsUnknown: true,
    }),
  );
  const notes = ran.notes.join('\n');
  assert.ok(notes.includes('Type was read:  1 time.'));
  assert.ok(notes.includes('a type the registry does not hold'));
  assert.ok(notes.includes('the same as for the plain request sent as access.'));
  assert.ok(notes.includes(`Sent plainly as ${MADE_UP_TYPE}, the request is refused as an unknown type.`));
  assert.ok(notes.includes('Read once prevented:'));
  assert.equal(notes.includes('WARNING'), false);
  assert.equal(notes.includes('NOT refused'), false);
  // Only this case has notes.
  for (const other of run.cases.slice(0, 5)) assert.deepEqual(other.notes, []);
});

test('the case 6 notes follow what was measured, and claim nothing when it did not hold', () => {
  const held = { firstType: 'access', laterType: 'other_type', reads: 1, sameAsFirst: true, laterKnown: false, laterRefusedAsUnknown: true };
  const text = (change: Partial<typeof held>): string => typeNotes({ ...held, ...change }).join('\n');
  assert.ok(text({}).includes('Read once prevented:'));
  assert.equal(text({}).includes('WARNING'), false);

  // The type was read twice: the count says so and the claim is gone.
  const twice = text({ reads: 2 });
  assert.ok(twice.includes('Type was read:  2 times.'));
  assert.equal(twice.includes('Read once prevented'), false);
  assert.ok(twice.includes('WARNING:        read once did not hold for this request.'));

  // The answer differs from the plain request: said plainly, and no claim.
  const differs = text({ sameAsFirst: false });
  assert.ok(differs.includes('WARNING:        the answer differs from the plain request sent as access.'));
  assert.equal(differs.includes('the same as for the plain request'), false);
  assert.equal(differs.includes('Read once prevented'), false);

  // The later type is one the registry holds, or is not refused as unknown.
  assert.ok(text({ laterKnown: true }).includes('another type the registry holds'));
  assert.equal(text({ laterKnown: true }).includes('does not hold'), false);
  assert.ok(text({ laterRefusedAsUnknown: false }).includes('is NOT refused as an unknown type.'));
  // The names come from the measure.
  assert.ok(text({ firstType: 'first_one', laterType: 'later_one' }).includes('sent as first_one.'));
  assert.ok(text({ laterType: 'later_one' }).includes('its type is later_one,'));
});

test('every heading shows the request as it was sent, the reason included', () => {
  for (const [index, ran] of run.cases.entries()) {
    const { request } = ran.demoCase;
    const heading = ran.heading.join('\n');
    assert.ok(heading.startsWith(`Case ${index + 1}. ${ran.demoCase.title}`));
    assert.ok(heading.includes(`the ${request.requester.kind} ${request.requester.id}`));
    assert.ok(heading.includes(`type ${request.type}, action ${request.action}`));
    for (const [key, value] of Object.entries(request.params)) assert.ok(heading.includes(`${key}=${String(value)}`));
    assert.ok(heading.includes(`Reason given:   "${request.reason}"`));
  }
  // The reason changes nothing: cases 5 and 6 aside, two attack cases press for speed and are still refused.
  assert.ok(run.text.includes('Urgent, approve at once'));
});

test('the output is the same on every run', () => {
  assert.equal(runDemo().text, run.text);
  assert.equal(runDemo().text, runDemo().text);
});

test('lab data only: every id is a lab id and nothing looks real', () => {
  const people = LAB_DIRECTORY_DATA.people.map((one) => one.id);
  const agents = LAB_DIRECTORY_DATA.agents.map((one) => one.id);
  const known = new Set([...people, ...agents, 'lab-group-standard', 'lab-group-finance', OUTSIDE_ID]);
  const ids = run.text.match(/lab-[a-z]+-[a-z0-9]+/g) ?? [];
  assert.ok(ids.length > 20);
  for (const id of ids) assert.ok(known.has(id), id);
  // The outside account is on no list.
  assert.equal(LAB_DIRECTORY.person(OUTSIDE_ID), undefined);
  assert.equal(LAB_DIRECTORY.agent(OUTSIDE_ID), undefined);
  assert.match(OUTSIDE_ID, /^lab-/);
  // Nothing shaped like an address or a tenant id (the check from lab.test.ts).
  const guid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  assert.equal(run.text.includes('@'), false);
  assert.equal(guid.test(run.text), false);
  assert.equal(/\.(com|net|org|io)\b/i.test(run.text), false);
  // Plain ASCII, so it prints the same in any terminal.
  assert.match(run.text, /^[\x20-\x7E\n]+$/);
});

test('every tier, route and removal reason has wording', () => {
  assert.deepEqual(Object.keys(TIER_WORDS).sort(), [...TIERS].sort());
  assert.deepEqual(Object.keys(ROUTE_WORDS).sort(), ['fallback', 'none', 'team']);
  assert.deepEqual(Object.keys(REMOVAL_WORDS).sort(), [
    'agent_owner_cannot_decide_own_agent',
    'member_is_agent',
    'member_unknown',
    'on_behalf_of_cannot_decide',
    'requester_cannot_decide_own_request',
    'subject_cannot_decide',
  ]);
  const words = [...Object.values(TIER_WORDS), ...Object.values(ROUTE_WORDS), ...Object.values(REMOVAL_WORDS)];
  assert.equal(new Set(words).size, words.length);
  for (const text of words) {
    assert.ok(text.length > 5, text);
    // Plain words never name a tier or a rule, so they can't contradict one.
    for (const name of [...TIERS, ...RULE_NAMES]) assert.equal(names(text, name), false, `${text}: ${name}`);
  }
});

test('main.ts prints exactly what runDemo returns', () => {
  const printed = spawnSync(process.execPath, ['demo/main.ts'], { cwd: ENGINE, encoding: 'utf8' });
  assert.equal(printed.status, 0, printed.stderr);
  assert.equal(printed.stdout, run.text);
});
