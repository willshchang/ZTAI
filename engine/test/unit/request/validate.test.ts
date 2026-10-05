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

test('an empty or over-long on_behalf_of is refused', () => {
  refused(PERSON, body({ on_behalf_of: '' }));
  refused(PERSON, body({ on_behalf_of: 'x'.repeat(201) }));
  assert.equal(
    normalizeRequest(PERSON, body({ on_behalf_of: 'x'.repeat(200) })).ok,
    true,
  );
});

test('params that canonical JSON refuses are refused', () => {
  refused(PERSON, body({ params: { amount: 1.5 } }));
  refused(PERSON, body({ params: { when: new Date(0) } }));
  refused(PERSON, body({ params: { note: '\ud83d' } }));
  refused(PERSON, body({ params: { a: undefined } }));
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
  refused({ kind: 'person', id: '' }, body());
  refused({ kind: 'person', id: 'x'.repeat(201) }, body());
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
