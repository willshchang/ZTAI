// name-rules/name-rules.ts holds its own copy of the name rule and the id
// rule, so the policy folder imports nothing but types from the validator.
// This test fails if the two copies drift apart.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ID_PATTERN, NAME_PATTERN } from '../../../src/name-rules/name-rules.ts';
import { ID, NAME } from '../../../src/request/validate.ts';

test('the name rule is the same in policy and in the validator', () => {
  assert.equal(NAME_PATTERN.source, NAME.source);
  assert.equal(NAME_PATTERN.flags, NAME.flags);
});

test('the id rule is the same in policy and in the validator', () => {
  assert.equal(ID_PATTERN.source, ID.source);
  assert.equal(ID_PATTERN.flags, ID.flags);
});

test('neither pattern keeps state between uses', () => {
  // A g or y flag would make test() remember where it stopped.
  for (const pattern of [NAME_PATTERN, ID_PATTERN, NAME, ID]) {
    assert.equal(pattern.global, false);
    assert.equal(pattern.sticky, false);
  }
});
