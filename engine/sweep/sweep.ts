// The hand mutation sweep, made repeatable (CLAUDE.md, "Mutation testing is
// the standard"). For every entry in mutations.ts it breaks one safety
// control on purpose and checks that at least one test fails.
//
//   npm run sweep                 every mutation
//   npm run sweep -- X1 X2        only these
//   npm run sweep -- --markdown   the table as Markdown, for a PR body
//
// It never writes to the real tree. It copies engine/, the lint config, the
// git hooks, the CI check on changed files (with the workflow that runs it)
// and the Claude Code hooks (with the files that register them) into
// .sweep/ at the repo root (git ignores it), mutates and
// tests only the copy, puts each mutated file back from the real tree, and
// deletes the copy at the end. If the run is killed halfway, the worst case
// is a leftover .sweep/ folder, which the next run deletes first.
//
// Don't run two sweeps at once in the same repo: they share that one
// folder, and each would delete and rewrite the other's copy.
//
// The copy sits inside the repo on purpose: from there Node still finds the
// repo's node_modules by walking up, so nothing has to be installed.
//
// Not part of CI: it takes minutes. Mutation testing in CI is StrykerJS's
// job (M1 plan, PR 12).
// https://nodejs.org/api/child_process.html
// https://nodejs.org/api/fs.html#fscpsyncsrc-dest-options

import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';

import { applyMutation } from './apply.ts';
import {
  EXTRA_FILES,
  TEST_TIMEOUT_MS,
  allCaught,
  formatTime,
  isCleanRun,
  isSlow,
  judge,
  suiteFolder,
  summaryLine,
  testArgs,
} from './judge.ts';
import type { Judged, Suite, TestRun } from './judge.ts';
import { MUTATIONS } from './mutations.ts';
import type { Mutation } from './mutations.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const COPY = join(ROOT, '.sweep');
// Left out of the copy. The entries test must not run there: once a
// mutation has replaced an entry's "find" text, it would fail for every
// mutation and every one would look caught.
const LEFT_OUT = [
  join('engine', 'node_modules'),
  join('engine', 'test', 'unit', 'sweep-entries.test.ts'),
];

interface Row extends Judged {
  readonly mutation: Mutation;
  // How long the test run took, and whether that is SLOW next to the
  // baseline run of the same tests.
  readonly ms: number;
  readonly slow: boolean;
}

interface Timed {
  readonly run: TestRun;
  readonly ms: number;
}

function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
}

function removeCopy(): void {
  rmSync(COPY, { recursive: true, force: true });
}

function makeCopy(): void {
  removeCopy();
  mkdirSync(COPY);
  cpSync(join(ROOT, 'engine'), join(COPY, 'engine'), {
    recursive: true,
    filter: (source) => {
      const path = relative(ROOT, source);
      return !LEFT_OUT.some((skip) => path === skip || path.startsWith(skip + sep));
    },
  });
  for (const file of EXTRA_FILES) {
    mkdirSync(dirname(join(COPY, file)), { recursive: true });
    copyFileSync(join(ROOT, file), join(COPY, file));
  }
}

// Runs one suite of tests inside the copy, with a time limit, and times it.
// https://nodejs.org/api/perf_hooks.html#performancenow
function runTests(suite: Suite): Timed {
  const started = performance.now();
  const result = spawnSync(process.execPath, testArgs(suite), {
    cwd: join(COPY, suiteFolder(suite)),
    encoding: 'utf8',
    timeout: TEST_TIMEOUT_MS,
  });
  const ms = performance.now() - started;
  const timedOut =
    result.error !== undefined && (result.error as NodeJS.ErrnoException).code === 'ETIMEDOUT';
  return { run: { output: `${result.stdout ?? ''}\n${result.stderr ?? ''}`, timedOut }, ms };
}

function sweepOne(mutation: Mutation, baselines: ReadonlyMap<Suite, number>): Row {
  const suite = mutation.suite ?? 'engine';
  const real = join(ROOT, mutation.file);
  const copy = join(COPY, mutation.file);
  const applied = applyMutation(readFileSync(real, 'utf8'), mutation.find, mutation.replace);
  if (!applied.ok) {
    return {
      mutation,
      verdict: 'STALE',
      detail: `the text to find occurs ${applied.found} times`,
      failed: 0,
      ms: 0,
      slow: false,
    };
  }
  let timed: Timed;
  try {
    writeFileSync(copy, applied.text);
    timed = runTests(suite);
  } finally {
    // Back from the real tree, which nothing here ever writes to.
    copyFileSync(real, copy);
  }
  return {
    mutation,
    ...judge(timed.run),
    ms: timed.ms,
    slow: isSlow(timed.ms, baselines.get(suite) ?? 0),
  };
}

// The time an entry took, with the SLOW mark when it earned it.
function timeOf(row: Row): string {
  return `${formatTime(row.ms)}${row.slow ? ' SLOW' : ''}`;
}

function cell(text: string): string {
  return text.replaceAll('|', '/').replaceAll('\n', ' ');
}

function main(): number {
  const args = process.argv.slice(2);
  const markdown = args.includes('--markdown');
  const wanted = args.filter((arg) => !arg.startsWith('--'));
  const say = (line: string): void => {
    if (!markdown) console.log(line);
  };

  const unknown = wanted.filter((id) => !MUTATIONS.some((mutation) => mutation.id === id));
  if (unknown.length > 0) {
    console.error(`No such mutation: ${unknown.join(', ')}`);
    return 2;
  }
  // A sweep result is a statement about one exact commit, so the tree must
  // match it.
  const dirty = git('status', '--porcelain');
  if (dirty !== '') {
    console.error('The working tree has changes. Commit or stash them first:');
    console.error(dirty);
    return 2;
  }
  const commit = git('rev-parse', 'HEAD');
  const chosen = MUTATIONS.filter((mutation) => wanted.length === 0 || wanted.includes(mutation.id));
  const suites = [...new Set(chosen.map((mutation) => mutation.suite ?? 'engine'))];

  say(`Sweep of commit ${commit}`);
  say(`${chosen.length} of ${MUTATIONS.length} mutations, in a copy under ${relative(ROOT, COPY)}${sep}`);
  makeCopy();
  const rows: Row[] = [];
  // How long each suite takes before any mutation: what SLOW is measured
  // against.
  const baselines = new Map<Suite, number>();
  try {
    for (const suite of suites) {
      const baseline = runTests(suite);
      if (!isCleanRun(baseline.run)) {
        console.error(`The ${suite} tests do not pass before any mutation. Nothing was swept.`);
        return 1;
      }
      baselines.set(suite, baseline.ms);
      say(`Baseline run of the ${suite} tests: ${formatTime(baseline.ms)}`);
    }
    for (const mutation of chosen) {
      const row = sweepOne(mutation, baselines);
      rows.push(row);
      say(
        `${row.verdict.padEnd(19)} ${mutation.id.padEnd(5)} ${timeOf(row).padEnd(12)} ${mutation.what}  [${row.detail}]`,
      );
    }
  } finally {
    removeCopy();
  }

  const summary = summaryLine(rows);
  const baselineNote = [...baselines]
    .map(([suite, ms]) => `${suite} tests ${formatTime(ms)}`)
    .join(', ');

  if (markdown) {
    console.log(`Sweep of commit \`${commit}\`. ${summary} Baseline run: ${baselineNote}.`);
    console.log('');
    console.log('| # | File | Mutation | Result | Time | Tests | First failing test |');
    console.log('|---|---|---|---|---|---|---|');
    for (const row of rows) {
      const { id, file, what } = row.mutation;
      console.log(
        `| ${id} | \`${file}\` | ${cell(what)} | ${row.verdict} | ${timeOf(row)} | ${row.failed} | ${cell(row.detail)} |`,
      );
    }
  } else {
    console.log('');
    console.log(summary);
    for (const row of rows.filter((one) => one.slow)) {
      console.log(`SLOW ${row.mutation.id}: ${formatTime(row.ms)}  [${row.detail}]`);
    }
    console.log(`Baseline run: ${baselineNote}`);
    console.log(`Commit ${commit}`);
  }
  if (existsSync(COPY)) {
    console.error(`The copy at ${COPY} could not be removed.`);
    return 1;
  }
  // SLOW never changes the exit code: how long a run takes depends on the
  // machine.
  return allCaught(rows.map((row) => row.verdict)) ? 0 : 1;
}

// Ctrl+C: drop the copy and stop. The real tree was never touched.
process.on('SIGINT', () => {
  removeCopy();
  process.exit(130);
});

process.exitCode = main();
