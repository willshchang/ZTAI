// The hand mutation sweep, made repeatable (CLAUDE.md, "Mutation testing is
// the standard"). For every entry in mutations.ts it breaks one safety
// control on purpose and checks that at least one test fails.
//
//   npm run sweep                 every mutation
//   npm run sweep -- X1 X2        only these
//   npm run sweep -- --markdown   the table as Markdown, for a PR body
//
// It never writes to the real tree. It copies engine/ and the lint config
// into .sweep/ at the repo root (git ignores it), mutates and tests only the
// copy, puts each mutated file back from the real tree, and deletes the copy
// at the end. If the run is killed halfway, the worst case is a leftover
// .sweep/ folder, which the next run deletes first.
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
import { join, relative, sep } from 'node:path';

import { applyMutation } from './apply.ts';
import { MUTATIONS } from './mutations.ts';
import type { Mutation } from './mutations.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const COPY = join(ROOT, '.sweep');
// Files outside engine/ that an entry may mutate.
const EXTRA_FILES = ['eslint.config.mjs'];
// Left out of the copy. The entries test must not run there: once a
// mutation has replaced an entry's "find" text, it would fail for every
// mutation and every one would look caught.
const LEFT_OUT = [
  join('engine', 'node_modules'),
  join('engine', 'test', 'unit', 'sweep-entries.test.ts'),
];
const TEST_GLOB = 'test/**/*.test.ts';
// A failed test is printed as a cross, its name and its time. The cross is
// built from its code, not typed: this file stays printable ASCII, like the
// rest of the engine (CLAUDE.md, "Things Claude gets wrong").
const CROSS = String.fromCharCode(0x2716);
const FAILED_TEST = new RegExp(`^${CROSS} (.+?) \\(\\d[\\d.]*ms\\)$`, 'gm');

interface Run {
  readonly failed: number;
  readonly names: readonly string[];
}

interface Row {
  readonly mutation: Mutation;
  readonly verdict: 'caught' | 'property tests only' | 'SURVIVED' | 'STALE';
  readonly detail: string;
  readonly failed: number;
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
  for (const file of EXTRA_FILES) copyFileSync(join(ROOT, file), join(COPY, file));
}

// Runs the engine tests inside the copy.
function runTests(): Run {
  const result = spawnSync(process.execPath, ['--test', TEST_GLOB], {
    cwd: join(COPY, 'engine'),
    encoding: 'utf8',
  });
  const output = `${result.stdout}\n${result.stderr}`;
  const failed = Number(/^. fail (\d+)$/m.exec(output)?.[1] ?? -1);
  const names = [...output.matchAll(FAILED_TEST)].map((match) => match[1] ?? '');
  return { failed, names: [...new Set(names)] };
}

// A property test's name starts with "P" and a number, or says "property".
function isPropertyTest(name: string): boolean {
  return /^P\d+:/.test(name) || /^property:/.test(name);
}

function sweepOne(mutation: Mutation): Row {
  const real = join(ROOT, mutation.file);
  const copy = join(COPY, mutation.file);
  const applied = applyMutation(readFileSync(real, 'utf8'), mutation.find, mutation.replace);
  if (!applied.ok) {
    return {
      mutation,
      verdict: 'STALE',
      detail: `the text to find occurs ${applied.found} times`,
      failed: 0,
    };
  }
  let run: Run;
  try {
    writeFileSync(copy, applied.text);
    run = runTests();
  } finally {
    // Back from the real tree, which nothing here ever writes to.
    copyFileSync(real, copy);
  }
  if (run.failed < 0) {
    // The tests did not finish (a mutation that stops a file from loading).
    return { mutation, verdict: 'caught', detail: 'the test run did not complete', failed: 0 };
  }
  if (run.failed === 0) {
    return { mutation, verdict: 'SURVIVED', detail: 'no test failed', failed: 0 };
  }
  const fixed = run.names.filter((name) => !isPropertyTest(name));
  return {
    mutation,
    verdict: fixed.length > 0 ? 'caught' : 'property tests only',
    detail: fixed[0] ?? run.names[0] ?? 'a test file failed to load',
    failed: run.failed,
  };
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

  say(`Sweep of commit ${commit}`);
  say(`${chosen.length} of ${MUTATIONS.length} mutations, in a copy under ${relative(ROOT, COPY)}${sep}`);
  makeCopy();
  const rows: Row[] = [];
  let baseline: Run;
  try {
    baseline = runTests();
    if (baseline.failed !== 0) {
      console.error('The tests do not pass before any mutation. Nothing was swept.');
      console.error(baseline.names.join('\n'));
      return 1;
    }
    for (const mutation of chosen) {
      const row = sweepOne(mutation);
      rows.push(row);
      say(`${row.verdict.padEnd(19)} ${mutation.id.padEnd(5)} ${mutation.what}  [${row.detail}]`);
    }
  } finally {
    removeCopy();
  }

  const count = (verdict: Row['verdict']): number =>
    rows.filter((row) => row.verdict === verdict).length;
  const caught = count('caught');
  const summary =
    `${rows.length} mutations: ${caught} caught by a fixed test, ` +
    `${count('property tests only')} caught by property tests only, ` +
    `${count('SURVIVED')} survived, ${count('STALE')} stale.`;

  if (markdown) {
    console.log(`Sweep of commit \`${commit}\`. ${summary}`);
    console.log('');
    console.log('| # | File | Mutation | Result | Tests | First failing test |');
    console.log('|---|---|---|---|---|---|');
    for (const row of rows) {
      const { id, file, what } = row.mutation;
      console.log(
        `| ${id} | \`${file}\` | ${cell(what)} | ${row.verdict} | ${row.failed} | ${cell(row.detail)} |`,
      );
    }
  } else {
    console.log('');
    console.log(summary);
    console.log(`Commit ${commit}`);
  }
  if (existsSync(COPY)) {
    console.error(`The copy at ${COPY} could not be removed.`);
    return 1;
  }
  // Only "caught" is a pass. A mutation that only a random test catches is
  // one a fixed test should be written for.
  return caught === rows.length ? 0 : 1;
}

// Ctrl+C: drop the copy and stop. The real tree was never touched.
process.on('SIGINT', () => {
  removeCopy();
  process.exit(130);
});

process.exitCode = main();
