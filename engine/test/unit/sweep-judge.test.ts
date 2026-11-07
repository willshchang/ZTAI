// How the sweep reads a test run. A wrong reading here would make a sweep
// report "all caught" when it proved nothing.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  EXTRA_FILES,
  SLOW_FACTOR,
  TEST_TIMEOUT_MS,
  allCaught,
  formatTime,
  isCleanRun,
  isPropertyTest,
  isSlow,
  isSweepable,
  judge,
  suiteFolder,
  suiteOf,
  summaryLine,
  testArgs,
} from '../../sweep/judge.ts';

// The marks the spec reporter prints, built from their codes.
const CROSS = String.fromCharCode(0x2716);
const TICK = String.fromCharCode(0x2714);
const INFO = String.fromCharCode(0x2139);

function output(failed: number, names: readonly string[] = []): string {
  return [
    `${TICK} a passing test (0.5ms)`,
    ...names.map((name) => `${CROSS} ${name} (1.25ms)`),
    `${INFO} tests 10`,
    `${INFO} pass ${10 - failed}`,
    `${INFO} fail ${failed}`,
    '',
    `${CROSS} failing tests:`,
    ...names.map((name) => `${CROSS} ${name} (1.25ms)`),
  ].join('\n');
}

test('the reporter is named, for every suite', () => {
  assert.deepEqual(testArgs('engine'), ['--test', '--test-reporter=spec', 'test/unit/**/*.test.ts', 'test/smoke.test.ts']);
  assert.deepEqual(testArgs('db'), [
    '--test',
    '--test-reporter=spec',
    'test/db/**/*.test.ts',
    'test/unit/db/**/*.test.ts',
    'test/unit/store/**/*.test.ts',
    'test/unit/record/**/*.test.ts',
  ]);
  assert.deepEqual(testArgs('hooks'), [
    '--test',
    '--test-reporter=spec',
    '.githooks/git-hooks.test.mjs',
    '.github/scripts/changed-files.test.mjs',
    '.github/scripts/ci-database.test.mjs',
  ]);
  assert.deepEqual(testArgs('claude-hooks'), [
    '--test',
    '--test-reporter=spec',
    '.claude/hooks/protect-paths.test.mjs',
    '.claude/hooks/verifier-commands.test.mjs',
    '.claude/hooks/hook-registration.test.mjs',
    '.claude/hooks/session-root-guard.test.mjs',
    '.claude/hooks/project-skills.test.mjs',
  ]);
  assert.equal(suiteFolder('engine'), 'engine');
  assert.equal(suiteFolder('db'), 'engine');
  assert.equal(suiteFolder('hooks'), '.');
  assert.equal(suiteFolder('claude-hooks'), '.');
});

test('a file is checked by the suite that covers it', () => {
  assert.equal(suiteOf('engine/src/policy/base.ts'), 'engine');
  assert.equal(suiteOf('engine/db/roles.ts'), 'db');
  // The migrations, the store and the record: their controls show only
  // against a real database.
  assert.equal(suiteOf('engine/migrations/0002_record_chain.sql'), 'db');
  assert.equal(suiteOf('engine/src/store/store.ts'), 'db');
  assert.equal(suiteOf('engine/src/record/record.ts'), 'db');
  assert.equal(suiteOf('engine/src/outage/outage.ts'), 'engine');
  assert.equal(suiteOf('engine/src/storefront/x.ts'), 'engine', 'a folder is matched whole');
  assert.equal(suiteOf('engine/test/db/harness.ts'), 'engine');
  assert.equal(suiteOf('compose.yaml'), 'engine');
  assert.equal(suiteOf('eslint.config.mjs'), 'engine');
  assert.equal(suiteOf('.githooks/pre-commit'), 'hooks');
  // The CI check on changed files is tested with the git hooks.
  assert.equal(suiteOf('.github/workflows/ci.yml'), 'hooks');
  assert.equal(suiteOf('.github/scripts/changed-files.mjs'), 'hooks');
  assert.equal(suiteOf('.claude/hooks/verifier-commands.mjs'), 'claude-hooks');
  assert.equal(suiteOf('.claude/hooks/session-root-guard.mjs'), 'claude-hooks');
  assert.equal(suiteOf('.claude/settings.json'), 'claude-hooks');
  assert.equal(suiteOf('.claude/user-settings.snippet.json'), 'claude-hooks');
  assert.equal(suiteOf('.claude/agents/verifier.md'), 'claude-hooks');
  // Every test file a hook suite runs is copied into the working copy.
  for (const suite of ['hooks', 'claude-hooks'] as const) {
    for (const file of testArgs(suite).slice(2)) {
      assert.ok(EXTRA_FILES.includes(file), file);
      assert.equal(suiteOf(file), suite, file);
    }
  }
});

test('the output of a real run with those arguments can be read', () => {
  // Not a canned string: Node itself, run the way the sweep runs it.
  const folder = mkdtempSync(join(tmpdir(), 'ztai-sweep-judge-'));
  try {
    const file = join(folder, 'sample.test.mjs');
    writeFileSync(
      file,
      [
        "import { test } from 'node:test';",
        "import assert from 'node:assert/strict';",
        "test('this one passes', () => {});",
        "test('this one fails', () => { assert.equal(1, 2); });",
        "test('P9: a property that fails', () => { assert.equal(1, 2); });",
      ].join('\n'),
    );
    const [flag, reporter] = testArgs('engine');
    // Checked before anything is started. If the reporter were missing, the
    // second argument would be the engine's test glob, and the run below
    // would start the whole suite, this file included, again and again.
    assert.equal(flag, '--test');
    assert.equal(reporter, '--test-reporter=spec');
    // No colour codes, like a run inside the sweep. NODE_TEST_CONTEXT is
    // what Node sets for a test file it started itself; with it set, the
    // inner run would report to this test run and print nothing readable.
    const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(process.execPath, [flag, reporter, file], {
      encoding: 'utf8',
      env,
      // Three small tests take well under a second. A limit of its own, so
      // a mistake here fails this test by name and never hangs a run.
      timeout: 30_000,
    });
    assert.equal(result.error, undefined, 'the inner run did not finish in time');
    const judged = judge({ output: `${result.stdout}\n${result.stderr}`, timedOut: false });
    assert.deepEqual(judged, { verdict: 'caught', detail: 'this one fails', failed: 2 });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('a fixed test that fails: caught, and it is named', () => {
  assert.deepEqual(judge({ output: output(1, ['the requester is removed']), timedOut: false }), {
    verdict: 'caught',
    detail: 'the requester is removed',
    failed: 1,
  });
  // A property test failing next to it does not change that, and the fixed
  // test is the one named.
  const mixed = output(2, ['P1: never entitled', 'the requester is removed']);
  assert.deepEqual(judge({ output: mixed, timedOut: false }), {
    verdict: 'caught',
    detail: 'the requester is removed',
    failed: 2,
  });
});

test('only property tests fail: not a pass', () => {
  const judged = judge({ output: output(2, ['P1: never entitled', 'property: a notice']), timedOut: false });
  assert.deepEqual(judged, { verdict: 'property tests only', detail: 'P1: never entitled', failed: 2 });
  assert.equal(isPropertyTest('P12: something'), true);
  assert.equal(isPropertyTest('property: something'), true);
  assert.equal(isPropertyTest('Property tests are fine'), false);
  assert.equal(isPropertyTest('P: no number'), false);
  assert.equal(isPropertyTest('the P1 rule holds'), false);
});

test('no test fails: survived', () => {
  assert.deepEqual(judge({ output: output(0), timedOut: false }), {
    verdict: 'SURVIVED',
    detail: 'no test failed',
    failed: 0,
  });
});

test('a run with no summary did not complete: not caught, not survived', () => {
  const runs = [
    '',
    'node: bad option',
    'Error: Cannot find module',
    `${CROSS} a test (1ms)`,
    'TAP version 13\nnot ok 1 - a test',
    `${INFO} fail many`,
    `${INFO} tests 10\n${INFO} pass 10`,
  ];
  for (const text of runs) {
    const judged = judge({ output: text, timedOut: false });
    assert.equal(judged.verdict, 'DID NOT COMPLETE', JSON.stringify(text));
    assert.equal(judged.detail, 'the test run printed no summary');
  }
});

test('tests failed but none can be named: did not complete', () => {
  // What a reporter this file can not read looks like: a count and no
  // names. Before, this read as "property tests only" for every mutation.
  const judged = judge({ output: `${INFO} tests 10\n${INFO} fail 3`, timedOut: false });
  assert.deepEqual(judged, {
    verdict: 'DID NOT COMPLETE',
    detail: 'tests failed but none could be named',
    failed: 3,
  });
});

test('a run stopped at the time limit: caught, with the detail "timed out"', () => {
  for (const text of ['', output(0), output(1, ['a test'])]) {
    assert.deepEqual(judge({ output: text, timedOut: true }), {
      verdict: 'caught',
      detail: 'timed out',
      failed: 0,
    });
  }
  // Long enough for a slow machine, short enough to notice a hang.
  assert.ok(TEST_TIMEOUT_MS >= 60_000);
  assert.ok(TEST_TIMEOUT_MS <= 600_000);
});

test('only "caught" is a pass', () => {
  assert.equal(allCaught(['caught', 'caught']), true);
  assert.equal(allCaught([]), true);
  for (const other of ['property tests only', 'SURVIVED', 'DID NOT COMPLETE', 'STALE'] as const) {
    assert.equal(allCaught(['caught', other, 'caught']), false, other);
  }
});

test('an entry is SLOW when it takes more than three times the baseline run', () => {
  assert.equal(SLOW_FACTOR, 3);
  assert.equal(isSlow(3001, 1000), true);
  assert.equal(isSlow(180_000, 1400), true);
  // Exactly three times is not more than three times.
  assert.equal(isSlow(3000, 1000), false);
  assert.equal(isSlow(2999, 1000), false);
  assert.equal(isSlow(1000, 1000), false);
  assert.equal(isSlow(0, 1000), false);
  // The rule follows the baseline, so a slow machine is not called slow.
  assert.equal(isSlow(14_000, 5000), false);
  assert.equal(isSlow(14_000, 4000), true);
});

test('without a usable baseline nothing is called slow', () => {
  for (const baseline of [0, -1, Number.NaN, Infinity]) {
    assert.equal(isSlow(999_999, baseline), false, String(baseline));
  }
  for (const elapsed of [Number.NaN, Infinity]) {
    assert.equal(isSlow(elapsed, 1000), false, String(elapsed));
  }
});

test('a time is shown in seconds with one decimal', () => {
  assert.equal(formatTime(0), '0.0 s');
  assert.equal(formatTime(1449), '1.4 s');
  assert.equal(formatTime(1450), '1.4 s');
  assert.equal(formatTime(1460), '1.5 s');
  assert.equal(formatTime(180_000), '180.0 s');
});

test('the summary counts each verdict, and counts SLOW next to them', () => {
  const rows = [
    { verdict: 'caught', slow: false },
    { verdict: 'caught', slow: true },
    { verdict: 'caught', slow: true },
    { verdict: 'property tests only', slow: false },
    { verdict: 'SURVIVED', slow: false },
    { verdict: 'DID NOT COMPLETE', slow: true },
    { verdict: 'STALE', slow: false },
  ] as const;
  assert.equal(
    summaryLine(rows),
    '7 mutations: 3 caught by a fixed test, 1 caught by property tests only, ' +
      '1 survived, 1 did not complete, 1 stale. 3 slow (more than 3 times the baseline run).',
  );
  assert.equal(
    summaryLine([]),
    '0 mutations: 0 caught by a fixed test, 0 caught by property tests only, ' +
      '0 survived, 0 did not complete, 0 stale. 0 slow (more than 3 times the baseline run).',
  );
});

test('SLOW is reported, never a failure: it has no say in what passes', () => {
  // What decides the exit code looks at verdicts only, and a slow catch is
  // still a catch.
  const rows = [
    { verdict: 'caught', slow: true },
    { verdict: 'caught', slow: true },
  ] as const;
  assert.equal(allCaught(rows.map((row) => row.verdict)), true);
  assert.equal(allCaught.length, 1);
  assert.match(summaryLine(rows), /2 caught by a fixed test.* 2 slow /);
});

test('the run before any mutation must pass outright', () => {
  assert.equal(isCleanRun({ output: output(0), timedOut: false }), true);
  assert.equal(isCleanRun({ output: output(1, ['a test']), timedOut: false }), false);
  assert.equal(isCleanRun({ output: output(0), timedOut: true }), false);
  assert.equal(isCleanRun({ output: '', timedOut: false }), false);
});

test('an entry may only touch the engine or a named extra file', () => {
  assert.equal(isSweepable('engine/src/policy/base.ts'), true);
  assert.equal(isSweepable('engine/test/unit/policy/purity.test.ts'), true);
  for (const file of EXTRA_FILES) assert.equal(isSweepable(file), true, file);
  assert.ok(EXTRA_FILES.includes('eslint.config.mjs'));
  assert.ok(EXTRA_FILES.includes('.githooks/pre-commit'));
  for (const file of [
    'package-lock.json',
    '.github/dependabot.yml',
    '.github/scripts/other.mjs',
    '.claude/settings.local.json',
    '.claude/hooks/other.mjs',
    '.githooks/other',
    'engine/../package.json',
    '../engine/src/policy/base.ts',
    'engine\\src\\policy\\base.ts',
    'apps/req/index.ts',
    'enginex/file.ts',
    '',
  ]) {
    assert.equal(isSweepable(file), false, file);
  }
});
