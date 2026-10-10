// The policy version string and the commit it is built from.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  PolicyVersionError,
  loadPolicyCommit,
  parsePolicyCommit,
  policyVersion,
} from '../../../src/policy/version.ts';

// A fixed, made-up commit id. Tests never read the real one.
const COMMIT = '0123456789abcdef0123456789abcdef01234567';

test('a 40 character lowercase hex value passes', () => {
  assert.equal(parsePolicyCommit(COMMIT), COMMIT);
  assert.equal(loadPolicyCommit({ ZTAI_POLICY_COMMIT: COMMIT }), COMMIT);
});

test('the version string is policy:<rule>@<commit>', () => {
  assert.equal(
    policyVersion('standard_group_auto', COMMIT),
    'policy:standard_group_auto@0123456789abcdef0123456789abcdef01234567',
  );
});

test('anything but exactly 40 lowercase hex characters is refused', () => {
  const refused: readonly unknown[] = [
    undefined,
    null,
    '',
    COMMIT.slice(0, 39),
    `${COMMIT}0`,
    `${COMMIT}${COMMIT.slice(0, 24)}`,
    COMMIT.toUpperCase(),
    `A${COMMIT.slice(1)}`,
    `g${COMMIT.slice(1)}`,
    ` ${COMMIT.slice(1)}`,
    ` ${COMMIT}`,
    `${COMMIT} `,
    `${COMMIT}\n`,
    `${COMMIT.slice(0, 39)}\n`,
    Number(COMMIT.slice(0, 10)),
    [COMMIT],
  ];
  for (const value of refused) {
    assert.throws(() => parsePolicyCommit(value), PolicyVersionError, String(value));
  }
});

test('a missing variable is refused: there is no default commit', () => {
  assert.throws(() => loadPolicyCommit({}), PolicyVersionError);
  assert.throws(() => loadPolicyCommit({ ZTAI_POLICY_COMMIT: undefined }), PolicyVersionError);
  assert.throws(() => loadPolicyCommit({ ZTAI_POLICY_COMMIT: '' }), PolicyVersionError);
  assert.throws(() => loadPolicyCommit({ OTHER: COMMIT }), PolicyVersionError);
  for (const odd of [undefined, null, COMMIT]) {
    assert.throws(
      () => loadPolicyCommit(odd as unknown as Record<string, string>),
      PolicyVersionError,
    );
  }
});

test('a variable that is only inherited is not read', () => {
  const inherited = Object.create({ ZTAI_POLICY_COMMIT: COMMIT }) as Record<string, string>;
  assert.throws(() => loadPolicyCommit(inherited), PolicyVersionError);
});

test('the error names the variable and never repeats the value', () => {
  assert.throws(
    () => parsePolicyCommit('not-a-commit-value'),
    (error: unknown) => {
      assert.ok(error instanceof PolicyVersionError);
      assert.match(error.message, /ZTAI_POLICY_COMMIT/);
      assert.doesNotMatch(error.message, /not-a-commit-value/);
      return true;
    },
  );
});

test('a rule name that could forge the string is refused', () => {
  for (const rule of ['a@b', 'two words', 'Upper', '', 'rule\n', `x@${COMMIT}`]) {
    assert.throws(() => policyVersion(rule, COMMIT), PolicyVersionError, rule);
  }
});

test('the version string refuses a bad commit too', () => {
  assert.throws(() => policyVersion('some_rule', 'abc'), PolicyVersionError);
});
