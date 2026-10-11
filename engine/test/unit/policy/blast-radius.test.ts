// Two parts of a type policy's answer that the base rules check like any
// other input: the blast radius list (what the approver is shown) and the
// friction flags a type raises.
//
// A type raises a flag only on a blocked answer, and only a flag it
// declared, with the same blocked_on and the same code. Anything else is
// blocked_invalid_type_outcome.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { BASE_FRICTION_CODES } from '../../../src/policy/base.ts';
import { RegistryError, createRegistry } from '../../../src/policy/registry.ts';
import type { FrictionFlag, PolicyResult, TypeOutcome } from '../../../src/policy/types.ts';
import { LINES, NOT_PAUSED, facts, request, typePolicy } from './fixtures.ts';

const INVALID = [{ blocked_on: 'other', code: 'invalid_type_outcome' }];
const SUBJECT: FrictionFlag = { blocked_on: 'missing_fact', code: 'subject_unknown' };
const PROTECTED: FrictionFlag = { blocked_on: 'other', code: 'protected_user_target' };

// One request to a type that gives this answer and declares these flags.
function answered(answer: unknown, declared?: readonly FrictionFlag[]): PolicyResult {
  const registry = createRegistry([typePolicy('probe', () => answer as TypeOutcome, declared)]);
  return registry.evaluate(request({ type: 'probe' }), facts(), NOT_PAUSED);
}

function refused(result: PolicyResult, label: string): void {
  assert.equal(result.tier, 'blocked', label);
  assert.equal(result.rule, 'blocked_invalid_type_outcome', label);
  assert.deepEqual(result.entitled, [], label);
  assert.deepEqual(result.blast_radius, [], label);
  // Only the base flag: whatever the type tried to raise is dropped.
  assert.deepEqual(result.friction, INVALID, label);
}

const ALLOWED = { tier: 'escalation', rule: 'probe_rule', team: 'finance' };
const BLOCKED = { tier: 'blocked', rule: 'probe_blocked' };

// Test 28.
test('an answer that is not blocked needs a blast radius list of one to three good lines', () => {
  const control = String.fromCharCode(7);
  const lineBreak = String.fromCharCode(10);
  const accented = `caf${String.fromCharCode(233)}`;
  const lists: readonly unknown[] = [
    undefined,
    null,
    'Gives access.',
    [],
    ['one', 'two', 'three', 'four'],
    [''],
    ['good', ''],
    ['x'.repeat(401)],
    [7],
    ['good', null],
    [['nested']],
    [`bell${control}`],
    [`two${lineBreak}lines`],
    [accented],
    { 0: 'Gives access.', length: 1 },
  ];
  for (const blast_radius of lists) {
    for (const tier of ['escalation', 'auto_approve']) {
      refused(answered({ ...ALLOWED, tier, blast_radius }), `${tier} ${JSON.stringify(blast_radius)}`);
    }
  }
  // The limits themselves pass.
  for (const blast_radius of [['x'], ['x'.repeat(400)], ['one', 'two', 'three'], ['With a space ~ !']]) {
    const result = answered({ ...ALLOWED, blast_radius });
    assert.equal(result.tier, 'escalation', JSON.stringify(blast_radius));
    assert.deepEqual(result.blast_radius, blast_radius);
  }
});

test('a blocked answer needs no list, and a blocked result never carries one', () => {
  const plain = answered(BLOCKED);
  assert.equal(plain.rule, 'probe_blocked');
  assert.deepEqual(plain.blast_radius, []);
  assert.deepEqual(plain.friction, []);
  // A list on a blocked answer is left off the result.
  const withList = answered({ ...BLOCKED, blast_radius: LINES });
  assert.equal(withList.rule, 'probe_blocked');
  assert.deepEqual(withList.blast_radius, []);
  // A bad list is a bad answer, blocked or not.
  refused(answered({ ...BLOCKED, blast_radius: [] }), 'empty list on a blocked answer');
  refused(answered({ ...BLOCKED, blast_radius: [7] }), 'bad line on a blocked answer');
});

test('a request blocked after the type answered carries no list', () => {
  // The type allows it, then routing blocks it: the team is not known.
  const unknownTeam = answered({ ...ALLOWED, team: 'nowhere', blast_radius: LINES });
  assert.equal(unknownTeam.rule, 'blocked_unknown_team');
  assert.deepEqual(unknownTeam.blast_radius, []);
});

// Test 29.
test("the result's list is a frozen copy, in the order given", () => {
  const given = ['Third comes first.', 'Alpha.', 'Middle.'];
  const result = answered({ ...ALLOWED, blast_radius: given });
  assert.deepEqual(result.blast_radius, ['Third comes first.', 'Alpha.', 'Middle.']);
  assert.notEqual(result.blast_radius, given);
  assert.ok(Object.isFrozen(result.blast_radius));
  given[0] = 'Changed afterwards.';
  assert.equal(result.blast_radius[0], 'Third comes first.');
});

test('the list is read once and copied before it is checked', () => {
  // An array that passes a check and then hands out something else.
  let walks = 0;
  const shifty = new Proxy(['Shown line.'], {
    get(target, key, receiver) {
      if (key === Symbol.iterator) {
        walks += 1;
        const list = walks === 1 ? ['Shown line.'] : ['Another line.'];
        return list[Symbol.iterator].bind(list);
      }
      return Reflect.get(target, key, receiver);
    },
  });
  const result = answered({ ...ALLOWED, blast_radius: shifty });
  assert.equal(walks, 1);
  assert.deepEqual(result.blast_radius, ['Shown line.']);
});

// Test 32, with the rule that a type only raises what it declared.
test('a declared flag on a blocked answer is on the result', () => {
  const one = answered({ ...BLOCKED, friction: [SUBJECT] }, [SUBJECT, PROTECTED]);
  assert.equal(one.tier, 'blocked');
  assert.equal(one.rule, 'probe_blocked');
  assert.equal(one.notice, "This request isn't allowed by policy.");
  assert.deepEqual(one.friction, [SUBJECT]);
  assert.ok(Object.isFrozen(one.friction));
  assert.ok(Object.isFrozen(one.friction[0]));
  assert.notEqual(one.friction[0], SUBJECT);

  const two = answered({ ...BLOCKED, friction: [PROTECTED, SUBJECT] }, [SUBJECT, PROTECTED]);
  assert.deepEqual(two.friction, [PROTECTED, SUBJECT]);

  // An empty list raises nothing, on any tier.
  assert.deepEqual(answered({ ...BLOCKED, friction: [] }, [SUBJECT]).friction, []);
  const allowed = answered({ ...ALLOWED, blast_radius: LINES, friction: [] }, [SUBJECT]);
  assert.equal(allowed.tier, 'escalation');
  assert.deepEqual(allowed.friction, []);
});

test('a friction list that can not be read is refused', () => {
  const lists: readonly unknown[] = [
    null,
    'subject_unknown',
    SUBJECT,
    [null],
    ['subject_unknown'],
    [[SUBJECT]],
    [{ code: 'subject_unknown' }],
    [{ blocked_on: 'missing_fact' }],
    [{ blocked_on: 'somewhere_else', code: 'subject_unknown' }],
    [{ blocked_on: 'missing_fact', code: 'Subject Unknown' }],
    [{ blocked_on: 'missing_fact', code: 'p-owner@lab' }],
    [{ blocked_on: 'missing_fact', code: 7 }],
    [SUBJECT, { blocked_on: 'missing_fact', code: '' }],
  ];
  for (const friction of lists) {
    refused(answered({ ...BLOCKED, friction }, [SUBJECT]), JSON.stringify(friction));
  }
});

test('a type may raise a flag only on a blocked answer', () => {
  for (const tier of ['escalation', 'auto_approve']) {
    const result = answered({ ...ALLOWED, tier, blast_radius: LINES, friction: [SUBJECT] }, [SUBJECT]);
    refused(result, tier);
  }
});

test('a type may raise only a flag it declared', () => {
  // A code that is not on its list.
  refused(answered({ ...BLOCKED, friction: [PROTECTED] }, [SUBJECT]), 'undeclared code');
  // One good flag does not carry a bad one through.
  refused(answered({ ...BLOCKED, friction: [SUBJECT, PROTECTED] }, [SUBJECT]), 'one of two undeclared');
  // The declared code under another blocked_on is another flag.
  refused(
    answered({ ...BLOCKED, friction: [{ blocked_on: 'other', code: 'subject_unknown' }] }, [SUBJECT]),
    'declared code, wrong blocked_on',
  );
  refused(
    answered({ ...BLOCKED, friction: [{ blocked_on: 'missing_fact', code: 'protected_user_target' }] }, [
      SUBJECT,
      PROTECTED,
    ]),
    'the pairs swapped',
  );
  // A type that declares nothing may raise nothing.
  refused(answered({ ...BLOCKED, friction: [SUBJECT] }), 'no list declared');
  refused(answered({ ...BLOCKED, friction: [SUBJECT] }, []), 'an empty list declared');
  // A code of the base rules can never be raised by a type.
  for (const code of BASE_FRICTION_CODES) {
    refused(answered({ ...BLOCKED, friction: [{ blocked_on: 'other', code }] }, [SUBJECT]), code);
  }
});

test('a type can not raise the same flag twice on one answer', () => {
  refused(answered({ ...BLOCKED, friction: [SUBJECT, SUBJECT] }, [SUBJECT, PROTECTED]), 'twice');
  refused(
    answered({ ...BLOCKED, friction: [PROTECTED, SUBJECT, PROTECTED] }, [SUBJECT, PROTECTED]),
    'twice, apart',
  );
  refused(
    answered({ ...BLOCKED, friction: Array.from({ length: 50 }, () => SUBJECT) }, [SUBJECT]),
    'fifty times',
  );
});

test('a raised flag is read once: what was checked is what is on the result', () => {
  // A flag that names a declared code on the first read and another
  // declared code on every later one.
  const reads = { blocked_on: 0, code: 0 };
  const shifty = {
    get blocked_on(): string {
      reads.blocked_on += 1;
      return reads.blocked_on === 1 ? 'missing_fact' : 'other';
    },
    get code(): string {
      reads.code += 1;
      return reads.code === 1 ? 'subject_unknown' : 'protected_user_target';
    },
  };
  const result = answered({ ...BLOCKED, friction: [shifty] }, [SUBJECT, PROTECTED]);
  assert.deepEqual(reads, { blocked_on: 1, code: 1 });
  assert.equal(result.rule, 'probe_blocked');
  assert.deepEqual(result.friction, [SUBJECT]);
});

test('nobody may decide a request whose flags were refused', () => {
  const registry = createRegistry([
    typePolicy(
      'probe',
      (): TypeOutcome => ({ ...ALLOWED, tier: 'escalation', blast_radius: LINES, friction: [SUBJECT] }),
      [SUBJECT],
    ),
  ]);
  for (const id of ['p-fin-1', 'p-fin-2', 'p-owner']) {
    const answer = registry.mayDecide(request({ type: 'probe' }), { kind: 'person', id }, facts());
    assert.equal(answer.allowed, false, id);
  }
});

test('a declared list that can not be read is refused at registration', () => {
  const lists: readonly unknown[] = [
    null,
    'subject_unknown',
    SUBJECT,
    [null],
    ['subject_unknown'],
    [{ blocked_on: 'somewhere_else', code: 'subject_unknown' }],
    [{ blocked_on: 'missing_fact', code: 'Subject Unknown' }],
    [{ blocked_on: 'missing_fact' }],
    // The same code twice, even under two blocked_on values.
    [SUBJECT, SUBJECT],
    [SUBJECT, { blocked_on: 'other', code: 'subject_unknown' }],
  ];
  for (const declared of lists) {
    assert.throws(
      () => createRegistry([typePolicy('probe', () => BLOCKED as TypeOutcome, declared as FrictionFlag[])]),
      RegistryError,
      JSON.stringify(declared),
    );
  }
});

test('a type can not declare a friction code of the base rules', () => {
  assert.ok(BASE_FRICTION_CODES.length > 0);
  assert.ok(Object.isFrozen(BASE_FRICTION_CODES));
  for (const code of BASE_FRICTION_CODES) {
    for (const blocked_on of ['missing_fact', 'unknown_type', 'other'] as const) {
      assert.throws(
        () => createRegistry([typePolicy('probe', () => BLOCKED as TypeOutcome, [{ blocked_on, code }])]),
        RegistryError,
        `${blocked_on} ${code}`,
      );
    }
  }
});

test('every friction code the base rules raise is on the list a type can not declare', () => {
  // Read from the source, so a new base flag can't be added without it.
  const source = readFileSync(
    join(import.meta.dirname, '..', '..', '..', 'src', 'policy', 'base.ts'),
    'utf8',
  );
  const raised = [...source.matchAll(/blocked_on: '[a-z_]+', code: '([a-z_]+)'/g)].map((match) => match[1]);
  assert.ok(raised.length >= 6);
  assert.deepEqual([...new Set(raised)].sort(), [...BASE_FRICTION_CODES].sort());
});

test('changing the declared list after registration changes nothing', () => {
  const declared: FrictionFlag[] = [{ ...SUBJECT }];
  const registry = createRegistry([
    typePolicy('probe', (): TypeOutcome => ({ ...BLOCKED, tier: 'blocked', friction: [PROTECTED] }), declared),
  ]);
  const ask = (): PolicyResult => registry.evaluate(request({ type: 'probe' }), facts(), NOT_PAUSED);
  refused(ask(), 'before');
  // Widen the list that was passed in, and rewrite the flag inside it.
  declared.push({ ...PROTECTED });
  (declared[0] as { code: string }).code = 'protected_user_target';
  (declared[0] as { blocked_on: string }).blocked_on = 'other';
  refused(ask(), 'after');
});
