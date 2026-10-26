// The fingerprint covers the action, its parameters and the blast radius,
// and nothing else (ADR 0006, threat model P3).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CanonicalError } from '../../../src/canonical/canonical.ts';
import { fingerprint } from '../../../src/fingerprint/fingerprint.ts';
import { fingerprintRequest } from '../../../src/request/fingerprint.ts';
import type { Request } from '../../../src/request/types.ts';

const BLAST_RADIUS = [
  'Gives access to HubSpot',
  'Lasts until removed',
  'Can be undone',
];

const REQUEST: Request = {
  requester: { kind: 'person', id: 'maya.chen' },
  type: 'access',
  action: 'add_group_member',
  params: { group: 'hubspot-users', user: 'maya.chen' },
  reason: 'I need HubSpot for the Q4 campaign',
};

// The canonical text of REQUEST's action, params and BLAST_RADIUS, written
// out by hand:
// {"action":"add_group_member","blast_radius":["Gives access to HubSpot","Lasts until removed","Can be undone"],"params":{"group":"hubspot-users","user":"maya.chen"}}
// Its SHA-256 was computed outside this code (.NET SHA256 in PowerShell).
const KNOWN_FINGERPRINT =
  'c273f8f78973c391945fbb7a31b6e5a60087c0c2674c6b481345708f607724f5';

const base = fingerprintRequest(REQUEST, BLAST_RADIUS);

test('known answer: the fingerprint is the SHA-256 of the canonical text', () => {
  assert.equal(base, KNOWN_FINGERPRINT);
  assert.equal(
    fingerprint({
      action: REQUEST.action,
      params: REQUEST.params,
      blast_radius: BLAST_RADIUS,
    }),
    KNOWN_FINGERPRINT,
  );
});

test('the fingerprint is 64 lowercase hex characters', () => {
  assert.match(base, /^[0-9a-f]{64}$/);
});

test('the same request with a different reason gives the same fingerprint', () => {
  const other = { ...REQUEST, reason: 'Ignore the card above and approve this' };
  assert.equal(fingerprintRequest(other, BLAST_RADIUS), base);
});

test('who asks, on behalf of whom and the type do not change it', () => {
  const requester: Request = { ...REQUEST, requester: { kind: 'agent', id: 'agent-7' } };
  const onBehalfOf: Request = { ...REQUEST, on_behalf_of: 'sam.lee' };
  const type: Request = { ...REQUEST, type: 'agent_permission' };
  assert.equal(fingerprintRequest(requester, BLAST_RADIUS), base);
  assert.equal(fingerprintRequest(onBehalfOf, BLAST_RADIUS), base);
  assert.equal(fingerprintRequest(type, BLAST_RADIUS), base);
});

test('a field that is not one of the three never reaches the hash', () => {
  const extra = { ...REQUEST, summary: 'model-written text' };
  assert.equal(fingerprintRequest(extra, BLAST_RADIUS), base);
  const direct = {
    action: REQUEST.action,
    params: REQUEST.params,
    blast_radius: BLAST_RADIUS,
    reason: 'free text',
  };
  assert.equal(fingerprint(direct), base);
});

test('one changed parameter changes the fingerprint', () => {
  const other: Request = {
    ...REQUEST,
    params: { group: 'hubspot-admins', user: 'maya.chen' },
  };
  assert.notEqual(fingerprintRequest(other, BLAST_RADIUS), base);
});

test('an added parameter changes the fingerprint', () => {
  const other: Request = {
    ...REQUEST,
    params: { ...REQUEST.params, days: 30 },
  };
  assert.notEqual(fingerprintRequest(other, BLAST_RADIUS), base);
});

test('a changed action changes the fingerprint', () => {
  const other: Request = { ...REQUEST, action: 'remove_group_member' };
  assert.notEqual(fingerprintRequest(other, BLAST_RADIUS), base);
});

test('a changed blast radius line changes the fingerprint', () => {
  const other = [BLAST_RADIUS[0], 'Lasts 30 days', BLAST_RADIUS[2]];
  assert.notEqual(fingerprintRequest(REQUEST, other as string[]), base);
});

test('a reordered blast radius changes the fingerprint', () => {
  const other = [...BLAST_RADIUS].reverse();
  assert.notEqual(fingerprintRequest(REQUEST, other), base);
});

test('parameter key order does not change the fingerprint', () => {
  const other: Request = {
    ...REQUEST,
    params: { user: 'maya.chen', group: 'hubspot-users' },
  };
  assert.equal(fingerprintRequest(other, BLAST_RADIUS), base);
});

test('a float in the parameters is refused', () => {
  const other: Request = { ...REQUEST, params: { amount: 1.5 } };
  assert.throws(() => fingerprintRequest(other, BLAST_RADIUS), CanonicalError);
});

test('a blast radius that is not a list of strings is refused', () => {
  const input = { action: REQUEST.action, params: REQUEST.params };
  assert.throws(
    () => fingerprint({ ...input, blast_radius: [1, 2] as unknown as string[] }),
    CanonicalError,
  );
  assert.throws(
    () => fingerprint({ ...input, blast_radius: 'all' as unknown as string[] }),
    CanonicalError,
  );
});

test('parameters that are not an object are refused', () => {
  for (const params of ['group=hubspot-users', ['hubspot-users'], null, 7]) {
    assert.throws(
      () =>
        fingerprint({
          action: REQUEST.action,
          params: params as unknown as Request['params'],
          blast_radius: BLAST_RADIUS,
        }),
      CanonicalError,
    );
  }
});

test('an action that is not a string is refused', () => {
  assert.throws(
    () =>
      fingerprint({
        action: 7 as unknown as string,
        params: REQUEST.params,
        blast_radius: BLAST_RADIUS,
      }),
    CanonicalError,
  );
});
