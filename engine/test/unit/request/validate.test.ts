// The request validator: default deny on unknown fields, wrong types and
// anything canonical JSON can't hold.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { normalizeRequest } from '../../../src/request/validate.ts';

const PERSON = { kind: 'person', id: 'maya.chen' };
const AGENT = { kind: 'agent', id: 'agent-7' };

function body(changes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: 'access',
    action: 'add_group_member',
    params: { group: 'hubspot-users', user: 'maya.chen' },
    reason: 'I need HubSpot for the Q4 campaign',
    ...changes,
  };
}

function without(field: string): Record<string, unknown> {
  const rest = body();
  delete rest[field];
  return rest;
}

function refused(requester: unknown, input: unknown): readonly string[] {
  const result = normalizeRequest(requester, input);
  assert.equal(result.ok, false);
  assert.equal('request' in result, false);
  if (result.ok) throw new Error('unreachable');
  assert.ok(result.errors.length > 0);
  return result.errors;
}

test('a valid request from a person passes', () => {
  const result = normalizeRequest(PERSON, body());
  assert.deepEqual(result, {
    ok: true,
    request: { requester: PERSON, ...body() },
  });
});

test('a valid request from an agent, on behalf of a person, passes', () => {
  const result = normalizeRequest(AGENT, body({ on_behalf_of: 'maya.chen' }));
  assert.deepEqual(result, {
    ok: true,
    request: { requester: AGENT, ...body({ on_behalf_of: 'maya.chen' }) },
  });
});

test('the result is a fresh copy, not the input', () => {
  const input = body();
  const result = normalizeRequest(PERSON, input);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.notEqual(result.request.params, input.params);
  assert.notEqual(result.request.requester, PERSON);
  (input.params as Record<string, unknown>).group = 'hubspot-admins';
  assert.equal(result.request.params.group, 'hubspot-users');
});

test('on_behalf_of is left out of the result when it was not sent', () => {
  const result = normalizeRequest(PERSON, body());
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(Object.hasOwn(result.request, 'on_behalf_of'), false);
});

test('an unknown but well-formed type passes: policy decides, not this', () => {
  assert.equal(normalizeRequest(PERSON, body({ type: 'made_up_type' })).ok, true);
});

test('an unknown field is refused', () => {
  const errors = refused(PERSON, body({ approved: true }));
  assert.match(errors.join('\n'), /unknown field "approved"/);
});

test('a requester field in the body is refused', () => {
  const errors = refused(AGENT, body({ requester: PERSON }));
  assert.match(errors.join('\n'), /unknown field "requester"/);
});

test('a __proto__ field in the body is refused', () => {
  const parsed = JSON.parse(
    '{"type":"access","action":"a","params":{},"reason":"r","__proto__":{"x":1}}',
  );
  refused(PERSON, parsed);
});

test('each required field missing is refused', () => {
  for (const field of ['type', 'action', 'params', 'reason']) {
    refused(PERSON, without(field));
  }
});

test('each field with the wrong type is refused', () => {
  refused(PERSON, body({ type: 7 }));
  refused(PERSON, body({ action: ['add_group_member'] }));
  refused(PERSON, body({ params: 'group=hubspot-users' }));
  refused(PERSON, body({ params: ['hubspot-users'] }));
  refused(PERSON, body({ params: null }));
  refused(PERSON, body({ on_behalf_of: 7 }));
  refused(PERSON, body({ on_behalf_of: null }));
  refused(PERSON, body({ reason: null }));
});

test('a badly formed type or action name is refused', () => {
  for (const name of ['', 'Access', '1access', 'add-member', 'add member', 'a'.repeat(65), 'acc\u0435ss']) {
    refused(PERSON, body({ type: name }));
    refused(PERSON, body({ action: name }));
  }
  assert.equal(normalizeRequest(PERSON, body({ type: 'a'.repeat(64) })).ok, true);
});

test('an empty, blank or over-long reason is refused', () => {
  refused(PERSON, body({ reason: '' }));
  refused(PERSON, body({ reason: '   ' }));
  refused(PERSON, body({ reason: 'x'.repeat(2001) }));
  assert.equal(normalizeRequest(PERSON, body({ reason: 'x'.repeat(2000) })).ok, true);
});

// Built from code points, so this file stays plain ASCII.
const RIGHT_TO_LEFT_OVERRIDE = String.fromCharCode(0x202e);
const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b);
const E_ACUTE = String.fromCharCode(0xe9);

const BAD_IDS: readonly (readonly [string, string])[] = [
  ['empty', ''],
  ['256 characters', 'x'.repeat(256)],
  ['a space inside', 'maya chen'],
  ['spaces only', '   '],
  ['a tab', 'maya\tchen'],
  ['a line break', 'maya\nchen'],
  ['a line break at the end', 'maya.chen\n'],
  ['a right-to-left override', `maya${RIGHT_TO_LEFT_OVERRIDE}chen`],
  ['a zero-width space', `maya${ZERO_WIDTH_SPACE}chen`],
  ['a non-ASCII letter', `jos${E_ACUTE}`],
  ['a DEL character', `maya${String.fromCharCode(0x7f)}chen`],
];

const GOOD_IDS: readonly (readonly [string, string])[] = [
  ['a GUID', '3f2504e0-4f89-41d3-9a0c-0305e82c3301'],
  ['an apostrophe', "o'brien@contoso.com"],
  ['a plus sign', 'will+test@example.com'],
  ['a 21-digit number', '110169484474386276334'],
  ['an Okta-style id', '00u1a2b3c4D5e6F7g8h9'],
  ['exactly 255 characters', 'x'.repeat(255)],
];

for (const [name, id] of BAD_IDS) {
  test(`requester.id is refused: ${name}`, () => {
    const errors = refused({ kind: 'person', id }, body());
    assert.deepEqual(errors, [
      'requester.id must be 1 to 255 printable ASCII characters with no spaces',
    ]);
  });

  test(`on_behalf_of is refused: ${name}`, () => {
    const errors = refused(PERSON, body({ on_behalf_of: id }));
    assert.deepEqual(errors, [
      'on_behalf_of must be 1 to 255 printable ASCII characters with no spaces',
    ]);
  });
}

for (const [name, id] of GOOD_IDS) {
  test(`requester.id is accepted: ${name}`, () => {
    const result = normalizeRequest({ kind: 'agent', id }, body());
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.request.requester.id, id);
  });

  test(`on_behalf_of is accepted: ${name}`, () => {
    const result = normalizeRequest(PERSON, body({ on_behalf_of: id }));
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.request.on_behalf_of, id);
  });
}

test('params that canonical JSON refuses are refused', () => {
  refused(PERSON, body({ params: { amount: 1.5 } }));
  refused(PERSON, body({ params: { when: new Date(0) } }));
  refused(PERSON, body({ params: { note: '\ud83d' } }));
  refused(PERSON, body({ params: { a: undefined } }));
});

for (const key of ['__proto__', 'constructor', 'prototype']) {
  // JSON.parse makes __proto__ a real key; an object literal would not.
  const holder = (value: string): unknown => JSON.parse(`{"${key}": ${value}}`);

  test(`a params key named ${key} is refused at the top level`, () => {
    const errors = refused(PERSON, body({ params: holder('{"admin": true}') }));
    assert.deepEqual(errors, [`params.${key} is a key that is not allowed`]);
  });

  test(`a params key named ${key} is refused inside an object`, () => {
    const errors = refused(PERSON, body({ params: { target: holder('1') } }));
    assert.deepEqual(errors, [`params.target.${key} is a key that is not allowed`]);
  });

  test(`a params key named ${key} is refused inside an array`, () => {
    const errors = refused(PERSON, body({ params: { targets: ['a', holder('1')] } }));
    assert.deepEqual(errors, [`params.targets[1].${key} is a key that is not allowed`]);
  });
}

const HIDDEN_CHARACTERS: readonly (readonly [string, string])[] = [
  ['a right-to-left override', RIGHT_TO_LEFT_OVERRIDE],
  ['a zero-width space', ZERO_WIDTH_SPACE],
  ['a line break', String.fromCharCode(10)],
  ['a tab', String.fromCharCode(9)],
  ['a line separator', String.fromCharCode(0x2028)],
  ['a paragraph separator', String.fromCharCode(0x2029)],
];

const CR = String.fromCharCode(13);
const LF = String.fromCharCode(10);
const TAB = String.fromCharCode(9);

const BAD_REASONS: readonly (readonly [string, string])[] = [
  ['a right-to-left override', RIGHT_TO_LEFT_OVERRIDE],
  ['a zero-width space', ZERO_WIDTH_SPACE],
  ['a tag character', String.fromCodePoint(0xe0041)],
  ['a line separator', String.fromCharCode(0x2028)],
  ['a paragraph separator', String.fromCharCode(0x2029)],
  ['a bare carriage return', CR],
  ['a carriage return after a line break', LF + CR],
  ['the bell character', String.fromCharCode(7)],
];

for (const [name, character] of BAD_REASONS) {
  test(`a reason with ${name} is refused`, () => {
    const errors = refused(PERSON, body({ reason: `I need HubSpot${character}for Q4` }));
    assert.deepEqual(errors, [
      'reason holds a control or invisible character (line breaks and tabs are allowed)',
    ]);
  });
}

const GOOD_REASONS: readonly (readonly [string, string])[] = [
  ['line breaks', `First line${LF}second line${LF}${LF}third line`],
  ['Windows line breaks', `First line${CR}${LF}second line${CR}${LF}third line`],
  ['tabs', `Group:${TAB}HubSpot${TAB}Users`],
  ['an accented name', `Access for Jos${E_ACUTE}`],
];

for (const [name, reason] of GOOD_REASONS) {
  test(`a reason with ${name} is accepted and kept as sent`, () => {
    const result = normalizeRequest(PERSON, body({ reason }));
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.request.reason, reason);
  });
}

for (const [name, character] of HIDDEN_CHARACTERS) {
  const text = `hubspot${character}users`;
  const rule = 'a control or invisible character';

  test(`a top-level params value with ${name} is refused`, () => {
    const errors = refused(PERSON, body({ params: { group: text } }));
    assert.deepEqual(errors, [`params.group holds ${rule}`]);
  });

  test(`a nested params value with ${name} is refused`, () => {
    const errors = refused(PERSON, body({ params: { target: { group: text } } }));
    assert.deepEqual(errors, [`params.target.group holds ${rule}`]);
  });

  test(`a params value inside an array with ${name} is refused`, () => {
    const errors = refused(PERSON, body({ params: { groups: ['ok', text] } }));
    assert.deepEqual(errors, [`params.groups[1] holds ${rule}`]);
  });

  test(`a params key with ${name} is refused, and is not echoed`, () => {
    const errors = refused(PERSON, body({ params: { [text]: 'x' } }));
    assert.deepEqual(errors, [`params has a key that holds ${rule}`]);
    const nested = refused(PERSON, body({ params: { a: [{ [text]: 'x' }] } }));
    assert.deepEqual(nested, [`params.a[0] has a key that holds ${rule}`]);
  });
}

test('a hidden character below a hidden key is reported without either', () => {
  const key = `a${RIGHT_TO_LEFT_OVERRIDE}b`;
  const errors = refused(PERSON, body({ params: { [key]: { note: key } } }));
  assert.deepEqual(errors, [
    'params has a key that holds a control or invisible character',
    'params.(key).note holds a control or invisible character',
  ]);
});

test('params text in other languages passes', () => {
  const jose = `Jos${E_ACUTE}`;
  const french = `Comptabilit${E_ACUTE} fran${String.fromCharCode(0xe7)}aise`;
  const result = normalizeRequest(
    PERSON,
    body({ params: { user: jose, groups: [french], [french]: { owner: jose } } }),
  );
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.request.params.user, jose);
});

test('an over-long params key is not echoed in a message', () => {
  const key = 'k'.repeat(65);
  const errors = refused(PERSON, body({ params: { [key]: `a${ZERO_WIDTH_SPACE}` } }));
  assert.deepEqual(errors, ['params.(key) holds a control or invisible character']);
});

test('a params key written to read like a message is not echoed', () => {
  const value = `a${ZERO_WIDTH_SPACE}`;
  for (const key of ['a holds a control or invisible character', '(key)', 'a.b', 'a[0]']) {
    const errors = refused(PERSON, body({ params: { [key]: value } }));
    assert.deepEqual(errors, ['params.(key) holds a control or invisible character']);
  }
});

test('an empty params key and a long printable one are allowed', () => {
  const params = { '': 'x', ['k'.repeat(300)]: 'y', 'a key with spaces': 'z' };
  assert.equal(normalizeRequest(PERSON, body({ params })).ok, true);
});

test('an over-long unknown field name is not echoed', () => {
  const errors = refused(PERSON, body({ ['f'.repeat(65)]: true }));
  assert.deepEqual(errors, ['body has an unknown field']);
  const shown = refused(PERSON, body({ ['f'.repeat(64)]: true }));
  assert.deepEqual(shown, [`body has an unknown field "${'f'.repeat(64)}"`]);
});

test('an unknown field name with a hidden character is not echoed', () => {
  const field = `approved${RIGHT_TO_LEFT_OVERRIDE}`;
  const errors = refused(PERSON, body({ [field]: true }));
  assert.deepEqual(errors, ['body has an unknown field']);
  const requester = refused({ ...PERSON, [field]: true }, body());
  assert.deepEqual(requester, ['requester has an unknown field']);
});

test('a body that is not a plain object is refused', () => {
  refused(PERSON, null);
  refused(PERSON, undefined);
  refused(PERSON, 'type=access');
  refused(PERSON, [body()]);
  refused(PERSON, new Map());
});

test('a requester of an unknown kind is refused', () => {
  const errors = refused({ kind: 'service', id: 'svc-1' }, body());
  assert.match(errors.join('\n'), /requester\.kind/);
});

test('a badly formed requester is refused', () => {
  refused(null, body());
  refused('maya.chen', body());
  refused({ kind: 'person' }, body());
  refused({ kind: 'person', id: 7 }, body());
  refused({ kind: 'person', id: 'maya.chen', roles: ['owner'] }, body());
});

test('several faults give several errors', () => {
  const errors = refused(
    { kind: 'service', id: 'svc-1' },
    body({ type: 'Access', reason: '', extra: 1 }),
  );
  assert.equal(errors.length, 4);
});
