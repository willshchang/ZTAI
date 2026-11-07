// Checks for changed-files.mjs and for the CI job that runs it. Run from the
// repo root:
//   node --test .github/scripts/changed-files.test.mjs
//
// The rules are checked as plain functions first. Then the real script is run
// the way CI runs it, as a copy outside the repo, against small repos made
// under the system temp folder. Last, the job in ci.yml is read as text, and
// the shell lines of its step are run in a real shell.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  LOCK_FILES,
  escapeData,
  escapeForSummary,
  escapeProperty,
  isGuardFile,
  isLockFile,
  isMigration,
  lockProblems,
  migrationNumber,
  migrationProblems,
  orderProblems,
  parseFileList,
  parseNameStatus,
  report,
  run,
} from './changed-files.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const SCRIPT = path.join(HERE, 'changed-files.mjs');
const WORKFLOW = path.resolve(HERE, '..', 'workflows', 'ci.yml');
const PROTECT_PATHS = path.resolve(HERE, '..', '..', '.claude', 'hooks', 'protect-paths.mjs');

const NUL = String.fromCharCode(0);
const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);

const TEMP = mkdtempSync(path.join(tmpdir(), 'ztai-changed-files-'));
after(() => rmSync(TEMP, { recursive: true, force: true }));

let folderCount = 0;
function newFolder() {
  folderCount += 1;
  const folder = path.join(TEMP, String(folderCount));
  mkdirSync(folder);
  return folder;
}

// The text git prints for these changes with --name-status -z.
function nameStatus(pairs) {
  return pairs.map(([status, file]) => `${status}${NUL}${file}${NUL}`).join('');
}

function changesOf(pairs) {
  return pairs.map(([status, file]) => ({ status, file }));
}

function filesOf(changes) {
  return changes.map((change) => change.file);
}

// Reading git's output

test('the list of changed files is read as pairs of status and path', () => {
  assert.deepEqual(parseNameStatus(''), []);
  assert.deepEqual(
    parseNameStatus(nameStatus([['M', 'package.json'], ['A', 'engine/src/a b.ts'], ['D', '.githooks/pre-push'], ['T', 'docs/x.md']])),
    changesOf([['M', 'package.json'], ['A', 'engine/src/a b.ts'], ['D', '.githooks/pre-push'], ['T', 'docs/x.md']]),
  );
  // A name in another alphabet is a name like any other.
  const accented = `docs/caf${String.fromCharCode(233)}.md`;
  assert.deepEqual(parseNameStatus(nameStatus([['A', accented]])), changesOf([['A', accented]]));
});

test('a list that cannot be read is refused', () => {
  assert.throws(() => parseNameStatus(`M${NUL}a.txt`), /does not end with a closed field/);
  assert.throws(() => parseNameStatus(`M${NUL}`), /a status with no path/);
  assert.throws(() => parseNameStatus(`M${NUL}a.txt${NUL}A${NUL}`), /a status with no path/);
  assert.throws(() => parseNameStatus(`M${NUL}${NUL}`), /an empty path/);
  assert.throws(() => parseNameStatus('M a.txt\n'), /does not end with a closed field/);
});

test('a status this check does not know is refused', () => {
  for (const status of ['R100', 'C75', 'U', 'X', 'B', '', 'm', 'MM', ' M']) {
    assert.throws(() => parseNameStatus(nameStatus([[status, 'a.txt']])), /a status this check does not know/, JSON.stringify(status));
  }
});

test('a path with a control character is refused', () => {
  for (const code of [9, 10, 13, 27, 31, 127]) {
    const file = `docs/a${String.fromCharCode(code)}b.md`;
    assert.throws(() => parseNameStatus(nameStatus([['A', file]])), /holds a control character/, `character ${code}`);
  }
});

// The lock file rule

function problems(pairs) {
  return filesOf(lockProblems(changesOf(pairs)));
}

test('lock rule: nothing to report when no lock file changed', () => {
  assert.deepEqual(problems([]), []);
  assert.deepEqual(problems([['M', 'package.json'], ['M', 'engine/src/a.ts']]), []);
});

test('lock rule: the root lock passes with the root package.json or a workspace one', () => {
  assert.deepEqual(problems([['M', 'package-lock.json'], ['M', 'package.json']]), []);
  assert.deepEqual(problems([['M', 'package-lock.json'], ['M', 'engine/package.json']]), []);
  assert.deepEqual(problems([['M', 'package-lock.json'], ['A', 'apps/req/package.json']]), []);
  assert.deepEqual(problems([['D', 'package-lock.json'], ['D', 'package.json']]), []);
});

test('lock rule: a lock file changed alone is a problem', () => {
  assert.deepEqual(problems([['M', 'package-lock.json']]), ['package-lock.json']);
  assert.deepEqual(problems([['M', 'package-lock.json'], ['M', 'docs/x.md'], ['M', 'engine/src/a.ts']]), ['package-lock.json']);
  assert.deepEqual(problems([['A', 'package-lock.json']]), ['package-lock.json']);
  assert.deepEqual(problems([['D', 'package-lock.json']]), ['package-lock.json']);
  assert.deepEqual(problems([['T', 'package-lock.json']]), ['package-lock.json']);
});

test('lock rule: every lock file name counts, at any depth and in any case', () => {
  assert.deepEqual([...LOCK_FILES].sort(), ['bun.lock', 'bun.lockb', 'npm-shrinkwrap.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock']);
  for (const name of LOCK_FILES) {
    assert.deepEqual(problems([['A', name]]), [name], name);
    assert.deepEqual(problems([['A', `apps/req/${name}`]]), [`apps/req/${name}`], name);
    assert.equal(isLockFile(name.toUpperCase()), true, name);
  }
  assert.deepEqual(problems([['A', 'Package-Lock.json']]), ['Package-Lock.json']);
  assert.deepEqual(problems([['A', 'engine/YARN.LOCK']]), ['engine/YARN.LOCK']);
});

test('lock rule: a nested lock needs a package.json in its own folder or below it', () => {
  assert.deepEqual(problems([['A', 'engine/yarn.lock'], ['M', 'package.json']]), ['engine/yarn.lock']);
  assert.deepEqual(problems([['A', 'engine/yarn.lock'], ['M', 'apps/req/package.json']]), ['engine/yarn.lock']);
  assert.deepEqual(problems([['A', 'engine/yarn.lock'], ['M', 'enginex/package.json']]), ['engine/yarn.lock']);
  assert.deepEqual(problems([['A', 'engine/yarn.lock'], ['M', 'engine/package.json']]), []);
  assert.deepEqual(problems([['A', 'engine/yarn.lock'], ['M', 'engine/sub/package.json']]), []);
});

test('lock rule: only a file named exactly package.json, outside node_modules, matches', () => {
  for (const near of ['Package.json', 'package.json.bak', 'my-package.json', 'package.jsonx', 'package.json/x', 'node_modules/x/package.json', 'engine/node_modules/package.json']) {
    assert.deepEqual(problems([['M', 'package-lock.json'], ['M', near]]), ['package-lock.json'], near);
  }
});

test('lock rule: a near miss of a lock file name is not a lock file', () => {
  for (const near of ['package-lock.json.bak', 'yarn.lock.md', 'not-yarn.lock', 'docs/lock.md', 'bun.lockc', 'yarn.lock/readme.md']) {
    assert.equal(isLockFile(near), false, near);
    assert.deepEqual(problems([['M', near]]), [], near);
  }
});

test('lock rule: with two lock files, only the one with no match is reported', () => {
  assert.deepEqual(
    problems([['M', 'package-lock.json'], ['A', 'engine/yarn.lock'], ['M', 'apps/req/package.json']]),
    ['engine/yarn.lock'],
  );
});

// The merged-migrations rule (threat model row B15)

function migrationFiles(pairs) {
  return filesOf(migrationProblems(changesOf(pairs)));
}

test('migrations: a merged migration modified, deleted or changed in type is a problem', () => {
  assert.deepEqual(migrationFiles([['M', 'engine/migrations/0001_a.sql']]), ['engine/migrations/0001_a.sql']);
  assert.deepEqual(migrationFiles([['D', 'engine/migrations/0001_a.sql']]), ['engine/migrations/0001_a.sql']);
  assert.deepEqual(migrationFiles([['T', 'engine/migrations/0001_a.sql']]), ['engine/migrations/0001_a.sql']);
  // Every file in the folder counts, and at any depth inside it.
  assert.deepEqual(migrationFiles([['D', 'engine/migrations/.gitkeep']]), ['engine/migrations/.gitkeep']);
  assert.deepEqual(migrationFiles([['M', 'engine/migrations/sub/0001_a.sql']]), ['engine/migrations/sub/0001_a.sql']);
});

test('migrations: a file only added is not a problem', () => {
  assert.deepEqual(migrationFiles([['A', 'engine/migrations/0002_b.sql']]), []);
  assert.deepEqual(migrationFiles([]), []);
});

test('migrations: only the folder at the root counts, in any case', () => {
  for (const file of ['engine/migrations/0001_a.sql', 'Engine/Migrations/0001_a.sql', 'ENGINE/MIGRATIONS/0001_A.SQL']) {
    assert.equal(isMigration(file), true, file);
  }
  for (const file of ['engine/migrations', 'engine/migrations-old/0001_a.sql', 'docs/engine/migrations/0001_a.sql', 'migrations/0001_a.sql', 'engine/src/migrations/0001_a.sql', 'engine/migrations.md']) {
    assert.equal(isMigration(file), false, file);
    assert.deepEqual(migrationFiles([['M', file]]), [], file);
  }
});

// The order rule (registry #26 P-40): an added migration comes after every
// migration on the base branch.

function orderOf(pairs, baseFiles) {
  return orderProblems(changesOf(pairs), baseFiles);
}

const ON_BASE = ['engine/migrations/.gitkeep', 'engine/migrations/0001_public_schema.sql', 'engine/migrations/0002_record_chain.sql'];

test('order: a migration\'s number is its four digits, or null when the name has none', () => {
  assert.equal(migrationNumber('engine/migrations/0003_next.sql'), '0003');
  for (const file of ['engine/migrations/.gitkeep', 'engine/migrations/3_next.sql', 'engine/migrations/0003-next.sql', 'engine/migrations/0003_Next.sql', 'engine/migrations/0003_next.SQL', 'engine/migrations/README.md']) {
    assert.equal(migrationNumber(file), null, file);
  }
});

test('order: an added migration above the highest on the base passes', () => {
  assert.deepEqual(orderOf([['A', 'engine/migrations/0003_next.sql']], ON_BASE), []);
  assert.deepEqual(orderOf([['A', 'engine/migrations/0010_later.sql']], ON_BASE), []);
  assert.deepEqual(orderOf([['A', 'engine/migrations/0001_first.sql']], ['engine/migrations/.gitkeep']), [], 'an empty base has nothing to be below');
  assert.deepEqual(orderOf([['A', 'engine/migrations/.gitkeep']], ON_BASE), [], '.gitkeep is not a migration');
});

test('order: an added migration at or below the highest on the base is a problem', () => {
  for (const number of ['0001', '0002']) {
    assert.deepEqual(orderOf([['A', `engine/migrations/${number}_late.sql`]], ON_BASE), [
      { file: `engine/migrations/${number}_late.sql`, why: `its number, ${number}, is not above 0002, the highest on the base branch` },
    ], number);
  }
});

test('order: two added with one number, and a name with no number, are problems', () => {
  assert.deepEqual(orderOf([['A', 'engine/migrations/0003_a.sql'], ['A', 'engine/migrations/0003_b.sql']], ON_BASE), [
    { file: 'engine/migrations/0003_b.sql', why: 'it has the number of engine/migrations/0003_a.sql, also added here' },
  ]);
  assert.deepEqual(orderOf([['A', 'engine/migrations/next.sql']], ON_BASE), [
    { file: 'engine/migrations/next.sql', why: 'its name has no number this check can read (0001_name.sql)' },
  ]);
});

test('order: only added migrations are judged by number; a changed one is the merged-migrations rule\'s', () => {
  assert.deepEqual(orderOf([['M', 'engine/migrations/0001_public_schema.sql'], ['A', 'docs/0001_x.sql']], ON_BASE), []);
});

test('order: the base branch\'s list is read as NUL-closed paths under engine/migrations/, or refused', () => {
  assert.deepEqual(parseFileList(''), []);
  assert.deepEqual(parseFileList(`${ON_BASE.join(NUL)}${NUL}`), ON_BASE);
  assert.throws(() => parseFileList('engine/migrations/0001_a.sql'), /does not end with a closed field/);
  assert.throws(() => parseFileList(`docs/x.md${NUL}`), /outside engine\/migrations\//);
  assert.throws(() => parseFileList(`engine/migrations/a${String.fromCharCode(10)}b.sql${NUL}`), /a path this check cannot read/);
  assert.throws(() => parseFileList(`${NUL}${NUL}`), /a path this check cannot read/);
  // A file on main whose number can't be read leaves the highest unknown.
  assert.throws(() => parseFileList(`engine/migrations/.gitkeep${NUL}engine/migrations/README.md${NUL}`), /holds engine\/migrations\/README\.md, whose number this check cannot read/);
});

test('report: a migration out of order fails the job, names the file and says why', () => {
  const { lines, summary, failed } = report(changesOf([['A', 'engine/migrations/0002_late.sql']]), ON_BASE);
  assert.equal(failed, true);
  assert.equal(
    lines[0],
    '::error file=engine/migrations/0002_late.sql,title=Migration out of order::engine/migrations/0002_late.sql was added, and its number, 0002, is not above 0002, the highest on the base branch. A new migration comes after every migration on main, or the migration tool refuses it on a database that already ran a later one (registry #26 P-40).',
  );
  assert.equal(lines[lines.length - 1], 'Changed files check: 1 changed file, 0 lock files with no package.json change, 1 migration out of order, 1 guard file.');
  // The summary writes "_" as &#95; and "," as &#44; (escapeForSummary).
  assert.match(summary, /\| <code>engine\/migrations\/0002&#95;late\.sql<\/code> \| \*\*added, but its number&#44; 0002&#44; is not above 0002&#44; the highest on the base branch\. The job fails\.\*\* \|/);
});

test('run: the base branch\'s migrations are read from the base commit, and only when a migration is added', () => {
  const env = { BASE_SHA: SHA_A, HEAD_SHA: SHA_B };
  const asked = [];
  const listing = (commit) => {
    asked.push(commit);
    return `${ON_BASE.join(NUL)}${NUL}`;
  };
  assert.equal(run(env, () => nameStatus([['A', 'engine/migrations/0003_next.sql']]), listing).exitCode, 0);
  assert.equal(run(env, () => nameStatus([['A', 'engine/migrations/0002_late.sql']]), listing).exitCode, 1);
  assert.deepEqual(asked, [SHA_A, SHA_A]);
  assert.equal(run(env, () => nameStatus([['M', 'docs/x.md']]), () => assert.fail('the list must not be read')).exitCode, 0);
});

test('run: a base list that cannot be read fails, and says nothing was checked', () => {
  const env = { BASE_SHA: SHA_A, HEAD_SHA: SHA_B };
  const result = run(env, () => nameStatus([['A', 'engine/migrations/0003_next.sql']]), () => {
    throw new Error('fatal: not a tree');
  });
  assert.equal(result.exitCode, 1);
  assert.deepEqual(result.lines, ['::error title=Changed files check::The migrations on the base branch could not be read, so nothing was checked: fatal: not a tree']);
});

test('report: a merged migration changed fails the job and names the file', () => {
  const { lines, summary, failed } = report(changesOf([['M', 'engine/migrations/0001_a.sql']]));
  assert.equal(failed, true);
  assert.equal(
    lines[0],
    '::error file=engine/migrations/0001_a.sql,title=Merged migration changed::engine/migrations/0001_a.sql was changed, and it is on main. A merged migration never changes: a mistake is fixed by a new migration (ADR 0004, threat model row B15). A rename shows as a delete and an add.',
  );
  assert.equal(lines[lines.length - 1], 'Changed files check: 1 changed file, 0 lock files with no package.json change, 1 merged migration changed, 1 guard file.');
  assert.match(summary, /\| <code>engine\/migrations\/0001&#95;a\.sql<\/code> \| \*\*changed, and it is on main\. The job fails\.\*\* \|/);
});

test('report: a migration only added passes, and is listed to be read', () => {
  const { lines, summary, failed } = report(changesOf([['A', 'engine/migrations/0002_b.sql']]));
  assert.equal(failed, false);
  assert.equal(lines.some((line) => line.startsWith('::error')), false, lines.join('\n'));
  assert.match(lines[0], /^::warning title=Guard files changed::1 guard file changed in this pull request: engine\/migrations\/0002_b\.sql\./);
  assert.match(summary, /\| <code>engine\/migrations\/0002&#95;b\.sql<\/code> \| added\. Read it before merging/);
});

test('report: with no migration in the change, the summary says so', () => {
  const { summary } = report(changesOf([['M', 'docs/x.md']]));
  assert.match(summary, /### Migrations\n\nNo migration changed\./);
});

test('report: a crafted migration name cannot start a workflow command', () => {
  const crafted = 'engine/migrations/a,b:c%0A::error::owned.sql';
  const { lines } = report(changesOf([['D', crafted]]));
  for (const line of lines) assert.equal(/[\r\n]/.test(line), false, line);
  assert.ok(lines[0].startsWith('::error file=engine/migrations/a%2Cb%3Ac%250A%3A%3Aerror%3A%3Aowned.sql,title=Merged migration changed::'), lines[0]);
});

// The guard file list

test('guard files: the migrations and compose.yaml are listed', () => {
  for (const file of ['engine/migrations/0001_a.sql', 'engine/migrations/.gitkeep', 'compose.yaml', 'engine/compose.yaml', 'Compose.YAML']) {
    assert.equal(isGuardFile(file), true, file);
  }
  for (const file of ['engine/migrations-old/0001_a.sql', 'compose.yaml.bak', 'my-compose.yaml', 'compose.yml']) {
    assert.equal(isGuardFile(file), false, file);
  }
});

test('guard files: each guard path is listed', () => {
  for (const file of [
    '.claude/settings.json',
    '.claude/hooks/protect-paths.mjs',
    '.claude/agents/verifier.md',
    '.githooks/pre-commit',
    '.githooks/git-hooks.test.mjs',
    '.github/workflows/ci.yml',
    '.github/dependabot.yml',
    '.github/scripts/changed-files.mjs',
    'package.json',
    'engine/package.json',
    'apps/req/package.json',
  ]) {
    assert.equal(isGuardFile(file), true, file);
  }
});

test('guard files: the lint config and a .gitignore are listed, at the root and below it', () => {
  for (const file of ['eslint.config.mjs', 'engine/eslint.config.mjs', '.gitignore', 'engine/.gitignore', 'apps/req/src/.gitignore', 'ESLint.Config.mjs', '.GitIgnore']) {
    assert.equal(isGuardFile(file), true, file);
  }
  for (const file of ['eslint.config.mjs.bak', 'eslint.config.js', 'my-eslint.config.mjs', '.gitignore.old', '.gitattributes', 'docs/gitignore', '.gitignore/readme.md']) {
    assert.equal(isGuardFile(file), false, file);
  }
  const { lines } = report(changesOf([['M', 'eslint.config.mjs'], ['M', '.gitignore']]));
  assert.match(lines[0], /^::warning title=Guard files changed::2 guard files changed in this pull request: eslint\.config\.mjs, \.gitignore\./);
});

test('guard files: a nested .claude folder is listed too', () => {
  for (const file of ['engine/.claude/settings.json', 'apps/req/.claude/hooks/x.mjs', 'a/b/c/.claude/d']) {
    assert.equal(isGuardFile(file), true, file);
  }
});

test('guard files: case is ignored, and a file that takes a guard folder\'s name is listed', () => {
  for (const file of ['.CLAUDE/settings.json', '.GitHub/workflows/ci.yml', '.GITHOOKS/pre-push', 'Package.json', 'engine/PACKAGE.JSON', '.claude', '.githooks', '.github']) {
    assert.equal(isGuardFile(file), true, file);
  }
});

test('guard files: near misses are not listed', () => {
  for (const file of [
    '.githooks-old/pre-commit',
    '.github2/workflows/ci.yml',
    'docs/.github/workflows/ci.yml',
    'engine/.githooks/pre-commit',
    'package.json.bak',
    'my-package.json',
    'package-lock.json',
    '.claude.md',
    'x.claude/settings.json',
    'claude/settings.json',
    'docs/THREAT_MODEL.md',
    'engine/src/policy/base.ts',
    'CLAUDE.md',
  ]) {
    assert.equal(isGuardFile(file), false, file);
  }
});

// Escaping

test('a workflow command message and value are escaped', () => {
  assert.equal(escapeData('100% a\r\nb'), '100%25 a%0D%0Ab');
  // The percent sign goes first, or the other escapes would be escaped again.
  assert.equal(escapeData('\n'), '%0A');
  assert.equal(escapeData('%0A'), '%250A');
  assert.equal(escapeProperty('a:b,c%d\n'), 'a%3Ab%2Cc%25d%0A');
  assert.equal(escapeData('a:b,c'), 'a:b,c');
});

test('a file name in the job summary cannot break out of its cell', () => {
  assert.equal(escapeForSummary('engine/src/a-b.c 1.ts'), 'engine/src/a-b.c 1.ts');
  assert.equal(escapeForSummary('a|b'), 'a&#124;b');
  assert.equal(escapeForSummary('<img src=x>'), '&#60;img src&#61;x&#62;');
  assert.equal(escapeForSummary('a&b'), 'a&#38;b');
  assert.equal(escapeForSummary('`x` *y* _z_ [l](u) \\'), '&#96;x&#96; &#42;y&#42; &#95;z&#95; &#91;l&#93;&#40;u&#41; &#92;');
  // One character outside the first plane is one entity, not two halves.
  assert.equal(escapeForSummary(String.fromCodePoint(0x1f600)), '&#128512;');
});

// The report

test('report: a lock file with no match fails, and guard files are listed after one line that names them all', () => {
  const { lines, summary, failed } = report(
    changesOf([['M', 'package-lock.json'], ['M', '.github/workflows/ci.yml'], ['A', '.claude/hooks/x.mjs'], ['M', 'docs/x.md']]),
  );
  assert.equal(failed, true);
  assert.deepEqual(lines, [
    '::error file=package-lock.json,title=Lock file changed with no package.json change::package-lock.json was changed, and no package.json in its folder or below it changed in this pull request. A lock file changes through the package manager, together with its package.json (threat model rows B4 and B12).',
    '::warning title=Guard files changed::2 guard files changed in this pull request: .github/workflows/ci.yml, .claude/hooks/x.mjs. Read each one before merging (threat model row B11). The job summary has the full list.',
    '::warning file=.github/workflows/ci.yml,title=Guard file changed::.github/workflows/ci.yml was changed. Read this part of the diff before merging (threat model row B11).',
    '::warning file=.claude/hooks/x.mjs,title=Guard file changed::.claude/hooks/x.mjs was added. Read this part of the diff before merging (threat model row B11).',
    'Changed files check: 4 changed files, 1 lock file with no package.json change, 2 guard files.',
  ]);
  assert.match(summary, /^## Lock files and guard files\n/);
  assert.match(summary, /\| <code>package-lock\.json<\/code> \| \*\*changed, with no package\.json change in its folder or below it\. The job fails\.\*\* \|/);
  assert.match(summary, /### Guard files: 2\n/);
  assert.match(summary, /\| <code>\.github\/workflows\/ci\.yml<\/code> \| changed \|/);
  assert.match(summary, /\| <code>\.claude\/hooks\/x\.mjs<\/code> \| added \|/);
});

test('report: nothing to flag gives one plain line and a summary that says so', () => {
  const { lines, summary, failed } = report(changesOf([['M', 'docs/x.md']]));
  assert.equal(failed, false);
  assert.deepEqual(lines, ['Changed files check: 1 changed file, 0 lock files with no package.json change, 0 guard files.']);
  assert.match(summary, /No lock file changed\./);
  assert.match(summary, /### Guard files: 0\n\nNo guard file changed\./);
});

test('report: a lock file with its package.json passes, and the package.json is a guard file', () => {
  const { lines, summary, failed } = report(changesOf([['M', 'package-lock.json'], ['M', 'engine/package.json']]));
  assert.equal(failed, false);
  assert.deepEqual(lines, [
    '::warning title=Guard files changed::1 guard file changed in this pull request: engine/package.json. Read each one before merging (threat model row B11). The job summary has the full list.',
    '::warning file=engine/package.json,title=Guard file changed::engine/package.json was changed. Read this part of the diff before merging (threat model row B11).',
    'Changed files check: 2 changed files, 0 lock files with no package.json change, 1 guard file.',
  ]);
  assert.match(summary, /\| <code>package-lock\.json<\/code> \| changed, with a package\.json change \|/);
});

test('report: a guard file is listed whatever happened to it', () => {
  const { lines } = report(changesOf([['A', '.githooks/new'], ['D', '.githooks/pre-push'], ['T', '.claude/settings.json']]));
  assert.match(lines[1], /\.githooks\/new was added\./);
  assert.match(lines[2], /\.githooks\/pre-push was deleted\./);
  assert.match(lines[3], /\.claude\/settings\.json was changed \(file type\)\./);
});

test('report: a crafted file name cannot start a workflow command or break the table', () => {
  const crafted = '.github/a,b:c%0A::error::owned|<b>.yml';
  const { lines, summary } = report(changesOf([['A', crafted]]));
  assert.equal(lines.length, 3);
  for (const line of lines) assert.equal(/[\r\n]/.test(line), false, line);
  // In the value: the comma, the colons and the percent sign are escaped.
  assert.ok(lines[1].startsWith('::warning file=.github/a%2Cb%3Ac%250A%3A%3Aerror%3A%3Aowned|<b>.yml,title=Guard file changed::'), lines[1]);
  // In a message only the percent sign needs it: a line break is what would
  // start a new command, and %250A is read back as the text %0A.
  assert.ok(lines[0].includes('.github/a,b:c%250A::error::owned|<b>.yml'), lines[0]);
  assert.equal(summary.includes('<b>'), false);
  assert.equal(summary.includes('owned|'), false);
  assert.ok(summary.includes('owned&#124;&#60;b&#62;.yml'), summary);
});

// The whole check, with the diff handed in

function neverRead() {
  throw new Error('the diff must not be read');
}

test('run: both commit ids must be 40 hex characters, or nothing is read', () => {
  const bad = [undefined, '', 'main', 'a'.repeat(39), 'a'.repeat(41), 'A'.repeat(40), 'g'.repeat(40), ` ${SHA_A}`, `${SHA_A}\n`, `${'a'.repeat(38)}..`, 7];
  for (const value of bad) {
    for (const env of [{ BASE_SHA: value, HEAD_SHA: SHA_B }, { BASE_SHA: SHA_A, HEAD_SHA: value }]) {
      const result = run(env, neverRead);
      assert.equal(result.exitCode, 1, JSON.stringify(value));
      assert.deepEqual(result.lines, ['::error title=Changed files check::BASE_SHA and HEAD_SHA must each be a full commit id (40 hex characters).']);
      assert.equal(result.summary, '');
    }
  }
});

test('run: the two commit ids are handed to the diff as they are', () => {
  const seen = [];
  const result = run({ BASE_SHA: SHA_A, HEAD_SHA: SHA_B }, (base, head) => {
    seen.push([base, head]);
    return nameStatus([['M', 'docs/x.md']]);
  });
  assert.deepEqual(seen, [[SHA_A, SHA_B]]);
  assert.equal(result.exitCode, 0);
});

test('run: a diff that cannot be read fails, and says nothing was checked', () => {
  const failing = run({ BASE_SHA: SHA_A, HEAD_SHA: SHA_B }, () => {
    throw new Error('fatal: bad object\nsecond line');
  });
  assert.equal(failing.exitCode, 1);
  assert.deepEqual(failing.lines, ['::error title=Changed files check::The changed files could not be read, so nothing was checked: fatal: bad object%0Asecond line']);

  const unreadable = run({ BASE_SHA: SHA_A, HEAD_SHA: SHA_B }, () => nameStatus([['R100', 'a.txt']]));
  assert.equal(unreadable.exitCode, 1);
  assert.match(unreadable.lines[0], /could not be read, so nothing was checked: a changed file has a status this check does not know/);
});

test('run: the exit code follows the lock rule and nothing else', () => {
  const env = { BASE_SHA: SHA_A, HEAD_SHA: SHA_B };
  assert.equal(run(env, () => nameStatus([['M', 'package-lock.json']])).exitCode, 1);
  assert.equal(run(env, () => nameStatus([['M', 'package-lock.json'], ['M', 'package.json']])).exitCode, 0);
  // Guard files are flagged, and the job stays green.
  assert.equal(run(env, () => nameStatus([['M', '.github/workflows/ci.yml'], ['A', '.claude/settings.json']])).exitCode, 0);
  assert.equal(run(env, () => '').exitCode, 0);
});

// The real script against real repos, run the way CI runs it: a copy named
// changed-files.mjs in a folder outside the repo.

function git(repo, ...args) {
  // No hooks, no signing and a fixed author, whatever this machine's own
  // git config says.
  const fixed = ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'core.hooksPath=', '-c', 'commit.gpgsign=false'];
  return execFileSync('git', [...fixed, ...args], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function write(repo, file, text) {
  const target = path.join(repo, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, text);
}

function commitAll(repo, message) {
  git(repo, 'add', '--all');
  git(repo, 'commit', '--quiet', '--message', message);
  return git(repo, 'rev-parse', 'HEAD');
}

function newRepo() {
  const repo = newFolder();
  git(repo, 'init', '--quiet', '--initial-branch=main');
  return repo;
}

function copyOfScript(name = 'changed-files.mjs') {
  const copy = path.join(newFolder(), name);
  copyFileSync(SCRIPT, copy);
  return copy;
}

function runCopy(repo, env, name) {
  const summaryFile = path.join(newFolder(), 'summary.md');
  // The summary file is always this test's own: on a CI runner the variable
  // is set, and the real job summary must not get test output.
  const result = spawnSync(process.execPath, [copyOfScript(name)], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, ...env, GITHUB_STEP_SUMMARY: summaryFile },
  });
  const summary = existsSync(summaryFile) ? readFileSync(summaryFile, 'utf8') : null;
  return { result, summary, lines: result.stdout.split(/\r?\n/).filter((line) => line !== '') };
}

// One repo for the cases below.
//   main:  base, then one more commit that touches ci.yml (so main has moved on)
//   one:   base + the lock file changed alone
//   two:   base + the lock with a workspace package.json, guard files added,
//          one guard file renamed, a nested .claude folder, one plain file
const REPO = newRepo();
write(REPO, 'package.json', '{}\n');
write(REPO, 'package-lock.json', '{}\n');
write(REPO, 'engine/package.json', '{}\n');
write(REPO, '.githooks/pre-commit', '#!/bin/sh\n');
write(REPO, '.github/workflows/ci.yml', 'name: CI\n');
write(REPO, 'src/a.txt', 'a\n');
const BASE = commitAll(REPO, 'base');

git(REPO, 'switch', '--quiet', '--create', 'one');
write(REPO, 'package-lock.json', '{ "changed": true }\n');
const HEAD_ONE = commitAll(REPO, 'the lock file alone');

git(REPO, 'switch', '--quiet', 'main');
git(REPO, 'switch', '--quiet', '--create', 'two');
write(REPO, 'package-lock.json', '{ "changed": true }\n');
write(REPO, 'engine/package.json', '{ "changed": true }\n');
write(REPO, '.claude/hooks/x.mjs', 'export {};\n');
write(REPO, 'engine/.claude/settings.json', '{}\n');
write(REPO, 'src/a.txt', 'changed\n');
git(REPO, 'mv', '.githooks/pre-commit', '.githooks/old-name');
const HEAD_TWO = commitAll(REPO, 'the lock file with a package.json, and guard files');

git(REPO, 'switch', '--quiet', 'main');
write(REPO, '.github/workflows/ci.yml', 'name: CI on main\n');
const MAIN_TIP = commitAll(REPO, 'main moves on');

test('the script, run as CI runs it: a lock file changed alone fails the job', () => {
  const { result, summary, lines } = runCopy(REPO, { BASE_SHA: BASE, HEAD_SHA: HEAD_ONE });
  assert.equal(result.status, 1, result.stderr);
  assert.ok(lines[0].startsWith('::error file=package-lock.json,title=Lock file changed with no package.json change::'), lines[0]);
  assert.equal(lines[lines.length - 1], 'Changed files check: 1 changed file, 1 lock file with no package.json change, 0 guard files.');
  assert.match(summary, /The job fails\./);
});

test('the script, run as CI runs it: guard files are flagged and the job passes', () => {
  const { result, summary, lines } = runCopy(REPO, { BASE_SHA: BASE, HEAD_SHA: HEAD_TWO });
  assert.equal(result.status, 0, result.stderr);
  const flagged = lines.filter((line) => line.startsWith('::warning file=')).map((line) => /^::warning file=([^,]+),/.exec(line)[1]).sort();
  // The rename shows as a delete and an add, so the old name is still listed.
  assert.deepEqual(flagged, ['.claude/hooks/x.mjs', '.githooks/old-name', '.githooks/pre-commit', 'engine/.claude/settings.json', 'engine/package.json']);
  assert.ok(lines.some((line) => line.includes('.githooks/pre-commit was deleted.')));
  assert.ok(lines.some((line) => line.includes('.githooks/old-name was added.')));
  assert.equal(lines.some((line) => line.startsWith('::error')), false);
  assert.equal(lines[lines.length - 1], 'Changed files check: 7 changed files, 0 lock files with no package.json change, 5 guard files.');
  assert.match(summary, /### Guard files: 5\n/);
  assert.match(summary, /\| <code>package-lock\.json<\/code> \| changed, with a package\.json change \|/);
});

test('the script, run as CI runs it: a change made only on the base branch is not the pull request\'s', () => {
  // main touched ci.yml after the branch was cut. Compared from the merge
  // base, the pull request did not.
  const { result, lines } = runCopy(REPO, { BASE_SHA: MAIN_TIP, HEAD_SHA: HEAD_TWO });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(lines.some((line) => line.includes('ci.yml')), false, lines.join('\n'));
  assert.equal(lines[lines.length - 1], 'Changed files check: 7 changed files, 0 lock files with no package.json change, 5 guard files.');
});

test('the script, run as CI runs it: a commit id that is missing, malformed or unknown fails the job', () => {
  const missing = runCopy(REPO, { BASE_SHA: '', HEAD_SHA: HEAD_ONE });
  assert.equal(missing.result.status, 1);
  assert.match(missing.lines[0], /^::error title=Changed files check::BASE_SHA and HEAD_SHA must each be a full commit id/);
  assert.equal(missing.summary, null);

  const unknown = runCopy(REPO, { BASE_SHA: BASE, HEAD_SHA: 'c'.repeat(40) });
  assert.equal(unknown.result.status, 1);
  assert.match(unknown.lines[0], /^::error title=Changed files check::The changed files could not be read, so nothing was checked/);
  assert.equal(unknown.lines.length, 1);
});

test('the script runs the check under any file name: a copy that did nothing would pass every pull request', () => {
  const { result, lines } = runCopy(REPO, { BASE_SHA: BASE, HEAD_SHA: HEAD_ONE }, 'another-name.mjs');
  assert.equal(result.status, 1, result.stderr);
  assert.ok(lines[0].startsWith('::error file=package-lock.json,'), lines[0]);
});

// The merged-migrations rule on real repos, run the way CI runs it. Each
// branch below starts from a base that has one merged migration.
//   edit, gone, moved: what the rule refuses
//   added: a new file only
//   redo: a new file, changed in a second commit on the same branch

const MIG_REPO = newRepo();
write(MIG_REPO, 'engine/migrations/.gitkeep', '\n');
write(MIG_REPO, 'engine/migrations/0001_merged.sql', 'SELECT 1;\n');
const MIG_BASE = commitAll(MIG_REPO, 'base');

function migrationBranch(name, change) {
  git(MIG_REPO, 'switch', '--quiet', '--create', name, MIG_BASE);
  change();
  return commitAll(MIG_REPO, name);
}

const MIG_EDIT = migrationBranch('edit', () => write(MIG_REPO, 'engine/migrations/0001_merged.sql', 'SELECT 2;\n'));
const MIG_GONE = migrationBranch('gone', () => rmSync(path.join(MIG_REPO, 'engine/migrations/0001_merged.sql')));
const MIG_MOVED = migrationBranch('moved', () => git(MIG_REPO, 'mv', 'engine/migrations/0001_merged.sql', 'engine/migrations/0002_new_name.sql'));
const MIG_ADDED = migrationBranch('added', () => write(MIG_REPO, 'engine/migrations/0002_new.sql', 'SELECT 3;\n'));
migrationBranch('redo', () => write(MIG_REPO, 'engine/migrations/0002_new.sql', 'SELECT 3;\n'));
write(MIG_REPO, 'engine/migrations/0002_new.sql', 'SELECT 4;\n');
const MIG_REDO = commitAll(MIG_REPO, 'redo, second commit');

function errorFiles(lines) {
  return lines.filter((line) => line.startsWith('::error')).map((line) => /^::error file=([^,]+),title=Merged migration changed::/.exec(line)?.[1]);
}

test('the script, run as CI runs it: a merged migration modified fails the job and names the file', () => {
  const { result, lines, summary } = runCopy(MIG_REPO, { BASE_SHA: MIG_BASE, HEAD_SHA: MIG_EDIT });
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(errorFiles(lines), ['engine/migrations/0001_merged.sql']);
  assert.match(summary, /The job fails\./);
});

test('the script, run as CI runs it: a merged migration deleted fails the job and names the file', () => {
  const { result, lines } = runCopy(MIG_REPO, { BASE_SHA: MIG_BASE, HEAD_SHA: MIG_GONE });
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(errorFiles(lines), ['engine/migrations/0001_merged.sql']);
});

test('the script, run as CI runs it: a merged migration renamed fails the job and names the old file', () => {
  const { result, lines } = runCopy(MIG_REPO, { BASE_SHA: MIG_BASE, HEAD_SHA: MIG_MOVED });
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(errorFiles(lines), ['engine/migrations/0001_merged.sql']);
});

test('the script, run as CI runs it: a pull request that only adds a migration passes', () => {
  const { result, lines } = runCopy(MIG_REPO, { BASE_SHA: MIG_BASE, HEAD_SHA: MIG_ADDED });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(errorFiles(lines), []);
});

test('the script, run as CI runs it: a new migration changed again on its own branch passes', () => {
  const { result, lines } = runCopy(MIG_REPO, { BASE_SHA: MIG_BASE, HEAD_SHA: MIG_REDO });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(errorFiles(lines), []);
});

// The order rule on real repos (registry #26 P-40). The branches start from a
// base with 0001; main then merges 0003. A branch that adds 0002 comes after
// everything at the merge base, but not after main, so only a check of the
// base commit's own list finds it.
//   late: adds 0002, below main's 0003
//   next: adds 0004

const ORD_REPO = newRepo();
write(ORD_REPO, 'engine/migrations/.gitkeep', '\n');
write(ORD_REPO, 'engine/migrations/0001_merged.sql', 'SELECT 1;\n');
const ORD_BASE = commitAll(ORD_REPO, 'base');
git(ORD_REPO, 'switch', '--quiet', '--create', 'late', ORD_BASE);
write(ORD_REPO, 'engine/migrations/0002_mine.sql', 'SELECT 2;\n');
const ORD_LATE = commitAll(ORD_REPO, 'late');
git(ORD_REPO, 'switch', '--quiet', '--create', 'next', ORD_BASE);
write(ORD_REPO, 'engine/migrations/0004_mine.sql', 'SELECT 4;\n');
const ORD_NEXT = commitAll(ORD_REPO, 'next');
git(ORD_REPO, 'switch', '--quiet', 'main');
write(ORD_REPO, 'engine/migrations/0003_main.sql', 'SELECT 3;\n');
const ORD_MAIN_TIP = commitAll(ORD_REPO, 'main merges 0003');

test('the script, run as CI runs it: a migration numbered below one merged to main after the branch was cut fails the job', () => {
  const { result, lines, summary } = runCopy(ORD_REPO, { BASE_SHA: ORD_MAIN_TIP, HEAD_SHA: ORD_LATE });
  assert.equal(result.status, 1, result.stderr);
  const errors = lines.filter((line) => line.startsWith('::error'));
  assert.equal(errors.length, 1, lines.join('\n'));
  assert.ok(errors[0].startsWith('::error file=engine/migrations/0002_mine.sql,title=Migration out of order::'), errors[0]);
  assert.ok(errors[0].includes('is not above 0003, the highest on the base branch'), errors[0]);
  assert.match(summary, /The job fails\./);
});

test('the script, run as CI runs it: a migration numbered above every one on main passes', () => {
  const { result, lines } = runCopy(ORD_REPO, { BASE_SHA: ORD_MAIN_TIP, HEAD_SHA: ORD_NEXT });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(lines.some((line) => line.startsWith('::error')), false, lines.join('\n'));
});

// The two lists of lock file names

test('the lock file names here are the ones protect-paths blocks', () => {
  const source = readFileSync(PROTECT_PATHS, 'utf8');
  const list = /const LOCK_FILES = new Set\(\[([^\]]*)\]\);/.exec(source);
  assert.ok(list, 'protect-paths.mjs should define LOCK_FILES as a Set of names');
  const names = [...list[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
  assert.ok(names.length > 0);
  assert.deepEqual([...LOCK_FILES].sort(), [...names].sort());
});

// The job in ci.yml. There is no YAML package here on purpose: the job is
// read as text, laid out the way ci.yml writes it, and a line this reader
// does not know is a failure.

const STEP_NAME = "Check the changed files with the base branch's copy of the script";

function jobLines(workflow, job) {
  const lines = workflow.split(/\r?\n/);
  const start = lines.indexOf(`  ${job}:`);
  assert.notEqual(start, -1, `ci.yml should have a ${job} job`);
  // The job ends at the next line that starts at the same depth or higher.
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^ {0,2}\S/.test(lines[index])) {
      end = index;
      break;
    }
  }
  return lines.slice(start, end);
}

// The lines of one step, and the text of its "run: |" block, which must be
// the step's last key.
function stepOf(job, name) {
  const start = job.indexOf(`      - name: ${name}`);
  assert.notEqual(start, -1, `the job should have a step named "${name}"`);
  let end = job.findIndex((line, index) => index > start && /^ {6}- /.test(line));
  if (end === -1) end = job.length;
  const lines = job.slice(start, end);
  const run = lines.indexOf('        run: |');
  assert.notEqual(run, -1, 'the step should have a "run: |" block');
  const script = [];
  for (const line of lines.slice(run + 1)) {
    if (line.trim() === '') {
      script.push('');
      continue;
    }
    assert.ok(line.startsWith('          '), `cannot read this line of the run block: ${JSON.stringify(line)}`);
    script.push(line.slice(10));
  }
  return { lines, script: `${script.join('\n').trimEnd()}\n` };
}

function withoutComments(lines) {
  return lines.filter((line) => !line.trim().startsWith('#'));
}

const CI = readFileSync(WORKFLOW, 'utf8');

test('ci.yml: the changes job runs on pull requests, with full history and a read-only token', () => {
  const job = withoutComments(jobLines(CI, 'changes'));
  assert.ok(job.includes("    if: github.event_name == 'pull_request'"), 'the job should run on pull requests only');
  assert.ok(job.includes('          fetch-depth: 0'), 'the checkout needs full history for the merge base');
  assert.ok(job.includes('          persist-credentials: false'));
  assert.ok(job.some((line) => /^ {4}timeout-minutes: \d+$/.test(line)), 'the job should have a timeout');
  // The token is set once for the whole workflow, and this job does not widen it.
  assert.match(CI, /\npermissions:\n {2}contents: read\n/);
  assert.equal(job.some((line) => line.includes('permissions:')), false, 'the job should not set permissions of its own');
});

test('ci.yml: the changes job cannot be made to pass, and installs nothing', () => {
  const job = withoutComments(jobLines(CI, 'changes'));
  assert.equal(job.some((line) => line.includes('continue-on-error')), false);
  assert.equal(job.some((line) => /\|\| *true|\|\| *:|set \+e/.test(line)), false, 'a failure of the script must fail the step');
  // The job that judges the lock file must not install from it.
  assert.equal(job.some((line) => /\b(npm|npx|yarn|pnpm|bun)\b/.test(line)), false);
});

test('ci.yml: the two commit ids reach the step through the environment only', () => {
  const { lines, script } = stepOf(jobLines(CI, 'changes'), STEP_NAME);
  assert.ok(lines.includes('          BASE_SHA: ${{ github.event.pull_request.base.sha }}'));
  assert.ok(lines.includes('          HEAD_SHA: ${{ github.event.pull_request.head.sha }}'));
  assert.equal(script.includes('${{'), false, 'no expression is pasted into the shell lines');
  assert.equal(lines.some((line) => /^ {8}(shell|working-directory|if|continue-on-error):/.test(line)), false);
});

test('the reader of ci.yml refuses what it cannot read', () => {
  assert.throws(() => jobLines('jobs:\n  check:\n    name: x\n', 'changes'), /should have a changes job/);
  const job = ['  changes:', '    steps:', '      - name: one', '        run: |', '          echo one', '      - name: two', '        run: echo two'];
  assert.deepEqual(stepOf(job, 'one').script, 'echo one\n');
  assert.throws(() => stepOf(job, 'three'), /should have a step named "three"/);
  assert.throws(() => stepOf(job, 'two'), /should have a "run: \|" block/);
  assert.throws(
    () => stepOf(['      - name: one', '        run: |', '          echo one', '        env:'], 'one'),
    /cannot read this line of the run block/,
  );
  // A job ends where the next one starts.
  assert.deepEqual(jobLines('jobs:\n  changes:\n    name: x\n\n  other:\n    name: y\n', 'changes'), ['  changes:', '    name: x', '']);
});

// The step's shell lines, run in a real shell. GitHub runs a step with no
// "shell:" key as: bash -e {0}
// https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idstepsshell

const MARKER = 'ztai-shell-ok';

function toForwardSlashes(text) {
  return text.replace(/\\/g, '/');
}

// On Windows, Git's bash comes first: the bash in System32 is WSL, which
// does not know a C:/ path. The control is a line run from a real folder.
function bashCandidates() {
  const candidates = [];
  if (process.platform === 'win32') {
    try {
      const execPath = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim();
      candidates.push(path.resolve(execPath, '..', '..', '..', 'bin', 'bash.exe'));
    } catch {
      // No git: the candidates below are tried.
    }
    if (process.env.ProgramFiles) candidates.push(path.join(process.env.ProgramFiles, 'Git', 'bin', 'bash.exe'));
  }
  candidates.push('bash');
  return candidates;
}

function workingBash(candidates) {
  const folder = toForwardSlashes(newFolder());
  for (const program of candidates) {
    const result = spawnSync(program, ['-e', '-c', `cd '${folder}' && echo ${MARKER}`], { encoding: 'utf8' });
    if (result.status === 0 && result.stdout.includes(MARKER)) return program;
  }
  return undefined;
}

// CI sets ZTAI_REQUIRE_SHELLS=1 (.github/workflows/ci.yml). There a missing
// shell fails the test: a runner that lost bash must not turn the run green
// by skipping.
const SHELLS_REQUIRED = process.env.ZTAI_REQUIRE_SHELLS === '1';

function bashOrSkip(t, candidates = bashCandidates(), required = SHELLS_REQUIRED) {
  const bash = workingBash(candidates);
  if (bash === undefined) {
    const why = 'no bash here that runs a line from a real folder';
    if (required) assert.fail(`${why}, and ZTAI_REQUIRE_SHELLS is set`);
    t.skip(why);
  }
  return bash;
}

// A stand-in for the script: it says which copy ran, and exits as told.
function stub(label, exitCode = 0) {
  return `console.log('ran: ${label}');\nprocess.exitCode = ${exitCode};\n`;
}

// Runs the step's own shell lines in a repo whose base commit holds
// baseScript (or no script at all) and whose head holds headScript.
function runStep(bash, { baseScript, headScript }) {
  const repo = newRepo();
  write(repo, 'readme.md', 'x\n');
  if (baseScript !== undefined) write(repo, '.github/scripts/changed-files.mjs', baseScript);
  const base = commitAll(repo, 'base');
  if (headScript === undefined) {
    rmSync(path.join(repo, '.github'), { recursive: true, force: true });
    write(repo, 'readme.md', 'y\n');
  } else {
    write(repo, '.github/scripts/changed-files.mjs', headScript);
  }
  const head = commitAll(repo, 'head');

  const { script } = stepOf(jobLines(CI, 'changes'), STEP_NAME);
  const runnerTemp = newFolder();
  const file = path.join(newFolder(), 'step.sh');
  writeFileSync(file, script);
  const result = spawnSync(bash, ['-e', toForwardSlashes(file)], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, BASE_SHA: base, HEAD_SHA: head, RUNNER_TEMP: toForwardSlashes(runnerTemp) },
  });
  return { result, runnerTemp };
}

test('ci.yml step, in a real shell: the base branch\'s copy of the script is the one that runs', (t) => {
  const bash = bashOrSkip(t);
  if (bash === undefined) return;
  const { result, runnerTemp } = runStep(bash, { baseScript: stub('the base copy'), headScript: stub('the pull request copy') });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /ran: the base copy/);
  assert.equal(result.stdout.includes('the pull request copy'), false, result.stdout);
  assert.equal(result.stdout.includes('::warning'), false, result.stdout);
  // The copy that ran sits outside the repo, under the name the script expects.
  assert.equal(readFileSync(path.join(runnerTemp, 'changed-files.mjs'), 'utf8'), stub('the base copy'));
});

test('ci.yml step, in a real shell: with no copy on the base branch, the pull request\'s runs and the run says so', (t) => {
  const bash = bashOrSkip(t);
  if (bash === undefined) return;
  const { result } = runStep(bash, { baseScript: undefined, headScript: stub('the pull request copy') });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^::warning title=Check script taken from this pull request::/m);
  assert.match(result.stdout, /ran: the pull request copy/);
});

test('ci.yml step, in a real shell: a failing script fails the step, and so does a script that is nowhere', (t) => {
  const bash = bashOrSkip(t);
  if (bash === undefined) return;
  const failing = runStep(bash, { baseScript: stub('the base copy', 1), headScript: stub('the pull request copy') });
  assert.equal(failing.result.status, 1, failing.result.stderr);
  assert.match(failing.result.stdout, /ran: the base copy/);

  const nowhere = runStep(bash, { baseScript: undefined, headScript: undefined });
  assert.notEqual(nowhere.result.status, 0);
  assert.equal(nowhere.result.stdout.includes('ran:'), false, nowhere.result.stdout);
});

test('with no bash, the step tests skip, or fail where shells are required', () => {
  const noShell = ['ztai-no-such-shell'];
  const skipped = [];
  assert.equal(bashOrSkip({ skip: (why) => skipped.push(why) }, noShell, false), undefined);
  assert.deepEqual(skipped, ['no bash here that runs a line from a real folder']);

  const never = { skip: () => assert.fail('a required shell must not be skipped') };
  assert.throws(() => bashOrSkip(never, noShell, true), /ZTAI_REQUIRE_SHELLS is set/);
});
