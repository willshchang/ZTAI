// Proves the tooling works end to end: Node strips the types, the .ts import
// resolves, the test runner finds this file, and tsc checks it.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ENGINE_NAME } from '../src/index.ts';

test('the engine module loads through type stripping', () => {
  assert.equal(ENGINE_NAME, 'ztai-engine');
});
