// How the sweep reads one test run and decides what it means. Kept apart
// from the runner so it has tests of its own (engine/test/unit/
// sweep-judge.test.ts) and entries of its own in the mutation list.

// Files outside engine/ that an entry may mutate. The runner copies each of
// them into its working copy next to the engine.
export const EXTRA_FILES: readonly string[] = [
  'eslint.config.mjs',
  'compose.yaml',
  'package.json',
  '.githooks/pre-commit',
  '.githooks/pre-push',
  '.githooks/git-hooks.test.mjs',
  '.github/workflows/ci.yml',
  '.github/scripts/changed-files.mjs',
  '.github/scripts/changed-files.test.mjs',
  '.github/scripts/ci-database.test.mjs',
  '.claude/hooks/protect-paths.mjs',
  '.claude/hooks/protect-paths.test.mjs',
  '.claude/hooks/verifier-commands.mjs',
  '.claude/hooks/verifier-rewrite.mjs',
  '.claude/hooks/verifier-commands.test.mjs',
  '.claude/hooks/hook-registration.test.mjs',
  '.claude/hooks/session-root-guard.mjs',
  '.claude/hooks/session-root-guard.test.mjs',
  '.claude/hooks/project-skills.test.mjs',
  '.claude/settings.json',
  '.claude/user-settings.snippet.json',
  '.claude/agents/verifier.md',
  // The skills test reads these; the copy needs them or its baseline fails.
  '.claude/skills/claims-match-proof/SKILL.md',
  '.claude/skills/read-once/SKILL.md',
  '.claude/skills/refuse-unreadable/SKILL.md',
  '.claude/skills/test-proves-control/SKILL.md',
  // The threat model's format test reads the threat model and every review
  // record a History link names (engine/test/unit/threat-model-format.test.ts).
  // A new link to another record needs its file here too, or the baseline
  // fails.
  'docs/THREAT_MODEL.md',
  'docs/reviews/PR-13.md',
  'docs/reviews/PR-14.md',
  'docs/reviews/PR-26.md',
  'docs/reviews/PR-28.md',
];

// Which tests a mutation is checked against: the engine's, the git hooks'
// together with the CI checks (.githooks/ and .github/), the Claude Code hooks'
// (.claude/), or the database tests (engine/db/, engine/migrations/, and the
// engine's store and record with their unit tests), which need a running
// database: without one the baseline fails and nothing is swept.
export type Suite = 'engine' | 'hooks' | 'claude-hooks' | 'db';

// The test files of each suite that is not the engine.
const GIT_HOOK_TESTS = [
  '.githooks/git-hooks.test.mjs',
  '.github/scripts/changed-files.test.mjs',
  '.github/scripts/ci-database.test.mjs',
];
const CLAUDE_HOOK_TESTS = [
  '.claude/hooks/protect-paths.test.mjs',
  '.claude/hooks/verifier-commands.test.mjs',
  '.claude/hooks/hook-registration.test.mjs',
  '.claude/hooks/session-root-guard.test.mjs',
  '.claude/hooks/project-skills.test.mjs',
];

// The folders the database tests cover: the scripts, the migrations, and the
// engine's store and record, whose controls only a real database shows.
const DB_FOLDERS = ['engine/db/', 'engine/migrations/', 'engine/src/store/', 'engine/src/record/'];

// The suite whose tests cover a file.
export function suiteOf(file: string): Suite {
  if (file.startsWith('.githooks/') || file.startsWith('.github/')) return 'hooks';
  if (file.startsWith('.claude/')) return 'claude-hooks';
  if (DB_FOLDERS.some((folder) => file.startsWith(folder))) return 'db';
  return 'engine';
}

// An entry may only touch the engine or one of the named extra files.
export function isSweepable(file: string): boolean {
  if (file.includes('..') || file.includes('\\')) return false;
  return file.startsWith('engine/') || EXTRA_FILES.includes(file);
}

// The reporter is named, never left to the default. The default differs
// between Node versions and between a terminal and a pipe; on Node 22 it
// printed no lines this file could read, and every mutation read as
// "property tests only".
// https://nodejs.org/api/test.html#test-reporters
export function testArgs(suite: Suite): string[] {
  const files =
    suite === 'engine' ? ['test/unit/**/*.test.ts', 'test/smoke.test.ts']
    : suite === 'db' ? ['test/db/**/*.test.ts', 'test/unit/db/**/*.test.ts', 'test/unit/store/**/*.test.ts', 'test/unit/record/**/*.test.ts']
    : suite === 'hooks' ? GIT_HOOK_TESTS
    : CLAUDE_HOOK_TESTS;
  return ['--test', '--test-reporter=spec', ...files];
}

// The folder a suite runs in, relative to the working copy.
export function suiteFolder(suite: Suite): string {
  return suite === 'engine' || suite === 'db' ? 'engine' : '.';
}

// A test run is stopped after this long. A mutation can turn a loop into
// one that never ends; without a limit the sweep would hang on it. A full
// run takes a few seconds.
export const TEST_TIMEOUT_MS = 180_000;

export type Verdict =
  | 'caught'
  | 'property tests only'
  | 'SURVIVED'
  | 'DID NOT COMPLETE'
  | 'STALE';

export interface TestRun {
  // Everything the run printed.
  readonly output: string;
  // The run was stopped at the time limit.
  readonly timedOut: boolean;
}

export interface Judged {
  readonly verdict: Verdict;
  readonly detail: string;
  // How many tests failed.
  readonly failed: number;
}

// A failed test is printed as a cross, its name and its time. The cross is
// built from its code, not typed: this file stays printable ASCII, like the
// rest of the engine (CLAUDE.md, "Things Claude gets wrong").
const CROSS = String.fromCharCode(0x2716);
const FAILED_TEST = new RegExp(`^${CROSS} (.+?) \\(\\d[\\d.]*ms\\)$`, 'gm');
// The summary line: an info mark, "fail" and the count.
const FAIL_COUNT = /^\S fail (\d+)$/m;

// A property test's name starts with "P" and a number, or says "property".
export function isPropertyTest(name: string): boolean {
  return /^P\d+:/.test(name) || /^property:/.test(name);
}

export function judge(run: TestRun): Judged {
  // A mutation that makes the tests run forever has been noticed: the run
  // had to be stopped.
  if (run.timedOut) return { verdict: 'caught', detail: 'timed out', failed: 0 };
  const count = FAIL_COUNT.exec(run.output)?.[1];
  // No summary line: the run stopped before it could report, or printed
  // something this file can't read. That is not a pass and not a catch.
  if (count === undefined) {
    return { verdict: 'DID NOT COMPLETE', detail: 'the test run printed no summary', failed: 0 };
  }
  const failed = Number(count);
  if (failed === 0) return { verdict: 'SURVIVED', detail: 'no test failed', failed: 0 };
  const names = [...new Set([...run.output.matchAll(FAILED_TEST)].map((match) => match[1] ?? ''))];
  // Tests failed but none could be named: the output is not what this file
  // expects, so nothing is claimed about which test caught it.
  if (names.length === 0) {
    return { verdict: 'DID NOT COMPLETE', detail: 'tests failed but none could be named', failed };
  }
  const fixed = names.filter((name) => !isPropertyTest(name));
  return {
    verdict: fixed.length > 0 ? 'caught' : 'property tests only',
    detail: fixed[0] ?? names[0] ?? '',
    failed,
  };
}

// Only "caught" is a pass. A mutation that only a random test catches is
// one a fixed test should be written for, and a run that did not complete
// proves nothing.
export function allCaught(verdicts: readonly Verdict[]): boolean {
  return verdicts.every((verdict) => verdict === 'caught');
}

// An entry is SLOW when its test run takes more than this many times the
// baseline run (the same tests, before any mutation). A catch that takes
// that long is usually a catch for the wrong reason: a test that loops or
// waits until something stops it, where a named assertion should have
// failed at once.
export const SLOW_FACTOR = 3;

// SLOW is reported and counted, never a failure: how long a run takes
// depends on the machine, so it must not decide the exit code. Without a
// usable baseline nothing is called slow.
export function isSlow(elapsedMs: number, baselineMs: number): boolean {
  if (!Number.isFinite(elapsedMs) || !Number.isFinite(baselineMs) || baselineMs <= 0) return false;
  return elapsedMs > SLOW_FACTOR * baselineMs;
}

// A time for a person to read: seconds with one decimal.
export function formatTime(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

export interface Counted {
  readonly verdict: Verdict;
  readonly slow: boolean;
}

// The one line that says how a sweep went.
export function summaryLine(rows: readonly Counted[]): string {
  const count = (verdict: Verdict): number =>
    rows.filter((row) => row.verdict === verdict).length;
  const slow = rows.filter((row) => row.slow).length;
  return (
    `${rows.length} mutations: ${count('caught')} caught by a fixed test, ` +
    `${count('property tests only')} caught by property tests only, ` +
    `${count('SURVIVED')} survived, ${count('DID NOT COMPLETE')} did not complete, ` +
    `${count('STALE')} stale. ${slow} slow (more than ${SLOW_FACTOR} times the baseline run).`
  );
}

// Before any mutation the tests must simply pass.
export function isCleanRun(run: TestRun): boolean {
  return !run.timedOut && FAIL_COUNT.exec(run.output)?.[1] === '0';
}
