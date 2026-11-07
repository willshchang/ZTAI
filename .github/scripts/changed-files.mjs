// The CI check on the files a pull request changes (threat model rows B11
// and B12). Run by the "changes" job in .github/workflows/ci.yml.
//
// 1. Lock files. A lock file that is added, changed or deleted needs a
//    changed package.json in its own folder or below it. Without one the job
//    fails: a lock file changes through the package manager, together with
//    its package.json, and never by hand.
// 2. Merged migrations (threat model row B15). A file under engine/migrations/
//    that is changed, deleted or renamed fails the job and is named: a file on
//    the merge base is on main, and a merged migration never changes (ADR 0004).
//    A file only added passes, and so does one added and then changed on the
//    same branch, which shows as added.
//    An added migration must also come after every migration on the base
//    branch (registry #26 P-40): one numbered at or below the highest number
//    there, two added with one number, or one whose number can't be read
//    fails the job and is named. CI's database is always empty, so the
//    migration tool's own order check has nothing to compare against there.
//    The base list is the base commit's (BASE_SHA), not the merge base's, so
//    a migration merged to main after the branch was cut counts.
// 3. Guard files. A change under .claude/ (at any depth), .githooks/,
//    .github/ or engine/migrations/, or to a package.json, an
//    eslint.config.mjs, a .gitignore or a compose.yaml, is listed: one warning
//    per file and a table in the job summary. The job stays green for this. The
//    list tells the owner which files to read before merging. It cannot tell
//    how they were changed.
//
// Default deny: a commit id that is not 40 hex characters, a git error, a
// status this file does not know, or a path with a control character fails
// the job.
//
// One file, Node built-ins only, no local imports. CI runs the base branch's
// copy of this file from the runner's temp folder, so a pull request cannot
// edit the script that judges it.
//
// https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands
// https://git-scm.com/docs/git-diff

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

// Must stay in step with LOCK_FILES in .claude/hooks/protect-paths.mjs. The
// test file fails if the two lists differ.
export const LOCK_FILES = [
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lock',
  'bun.lockb',
];

const MANIFEST = 'package.json';

// git's one-letter status, in words. The diff is read with --no-renames, so
// a rename arrives as a delete plus an add and never as R or C.
const STATUS_WORDS = new Map([
  ['A', 'added'],
  ['M', 'changed'],
  ['D', 'deleted'],
  ['T', 'changed (file type)'],
]);

const COMMIT_ID = /^[0-9a-f]{40}$/;

// git ends each field with this character when asked for -z.
const NUL = String.fromCharCode(0);

// True for a character below space, and for DEL. Checked by code, so this
// file holds no escape for such a character.
function hasControlCharacter(text) {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

// Reads the output of: git diff --name-status -z --no-renames
// Each change is two fields, the status and the path, each closed by NUL.
export function parseNameStatus(text) {
  const fields = text.split(NUL);
  if (fields.pop() !== '') throw new Error('the list of changed files does not end with a closed field');
  if (fields.length % 2 !== 0) throw new Error('the list of changed files has a status with no path');
  const changes = [];
  for (let index = 0; index < fields.length; index += 2) {
    const status = fields[index];
    const file = fields[index + 1];
    if (!STATUS_WORDS.has(status)) throw new Error(`a changed file has a status this check does not know: ${JSON.stringify(status)}`);
    if (file === '') throw new Error('a changed file has an empty path');
    if (hasControlCharacter(file)) throw new Error('a changed path holds a control character, so it cannot be shown as it is');
    changes.push({ status, file });
  }
  return changes;
}

function segmentsOf(file) {
  return file.split('/');
}

function nameOf(file) {
  const segments = segmentsOf(file);
  return segments[segments.length - 1];
}

// The folder a file sits in, with its closing slash. Empty at the repo root.
function folderOf(file) {
  return file.slice(0, file.lastIndexOf('/') + 1);
}

// Case is ignored: on Windows, Package-Lock.json is package-lock.json.
export function isLockFile(file) {
  return LOCK_FILES.includes(nameOf(file).toLowerCase());
}

// A package.json that can match a lock file: named exactly that, and not
// inside node_modules.
function isManifest(file) {
  return nameOf(file) === MANIFEST && !segmentsOf(file).includes('node_modules');
}

// The lock files that changed with no changed package.json in their own
// folder or below it. The root lock covers the workspaces, so
// engine/package.json matches package-lock.json; the root package.json does
// not match engine/yarn.lock.
export function lockProblems(changes) {
  const manifests = changes.map((change) => change.file).filter(isManifest);
  return changes
    .filter((change) => isLockFile(change.file))
    .filter((change) => !manifests.some((manifest) => manifest.startsWith(folderOf(change.file))));
}

// The folder of migrations, from the repo root only. Case is ignored, as for
// lock files.
export function isMigration(file) {
  const [first, second, ...rest] = segmentsOf(file.toLowerCase());
  return first === 'engine' && second === 'migrations' && rest.length > 0;
}

// A migration that was anything but added. The diff has no renames, so a
// rename is a delete, and the delete is here.
export function migrationProblems(changes) {
  return changes.filter((change) => isMigration(change.file) && change.status !== 'A');
}

// A migration's file name, as engine/test/unit/db/migrations-folder.test.ts
// takes it: four digits, then a name.
const MIGRATION_NAME = /^(\d{4})_[a-z0-9_]+\.sql$/;
const KEEP_FILE = '.gitkeep';

// The four digits of a migration's name, or null when the name has none this
// check can read.
export function migrationNumber(file) {
  const match = MIGRATION_NAME.exec(nameOf(file));
  return match === null ? null : match[1];
}

// Reads the output of: git ls-tree -r -z --name-only <commit> -- engine/migrations/
// Each path is closed by NUL.
export function parseFileList(text) {
  if (text === '') return [];
  const files = text.split(NUL);
  if (files.pop() !== '') throw new Error('the list of migrations on the base branch does not end with a closed field');
  for (const file of files) {
    if (file === '' || hasControlCharacter(file)) throw new Error('the list of migrations on the base branch holds a path this check cannot read');
    if (!isMigration(file)) throw new Error('the list of migrations on the base branch holds a path outside engine/migrations/');
    // Default deny: a file on main whose number can't be read would leave the
    // highest number unknown.
    if (nameOf(file) !== KEEP_FILE && migrationNumber(file) === null) {
      throw new Error(`the list of migrations on the base branch holds ${file}, whose number this check cannot read`);
    }
  }
  return files;
}

// Added migrations that don't come after every migration on the base branch,
// each with the reason. baseFiles is the base commit's list.
export function orderProblems(changes, baseFiles) {
  const baseNumbers = baseFiles.map(migrationNumber).filter((number) => number !== null).sort();
  const highest = baseNumbers.length > 0 ? baseNumbers[baseNumbers.length - 1] : null;
  const seen = new Map();
  const problems = [];
  for (const change of changes) {
    if (change.status !== 'A' || !isMigration(change.file) || nameOf(change.file) === KEEP_FILE) continue;
    const number = migrationNumber(change.file);
    if (number === null) {
      problems.push({ file: change.file, why: 'its name has no number this check can read (0001_name.sql)' });
    } else if (highest !== null && number <= highest) {
      problems.push({ file: change.file, why: `its number, ${number}, is not above ${highest}, the highest on the base branch` });
    } else if (seen.has(number)) {
      problems.push({ file: change.file, why: `it has the number of ${seen.get(number)}, also added here` });
    } else {
      seen.set(number, change.file);
    }
  }
  return problems;
}

// True when the change adds a migration, so the base branch's list is needed.
export function addsMigration(changes) {
  return changes.some((change) => change.status === 'A' && isMigration(change.file) && nameOf(change.file) !== KEEP_FILE);
}

// Files that are guard files by their name, at any depth. A workspace's
// package.json decides what npm test runs. eslint.config.mjs holds the lint
// rules that keep policy pure and the type policies behind the base rules.
// A .gitignore decides which files stay out of a commit, env and key files
// among them, and one in a subfolder can turn a rule of the root's around.
// compose.yaml decides which addresses the local database answers on.
const COMPOSE_FILE = 'compose.yaml';
const GUARD_NAMES = [MANIFEST, 'eslint.config.mjs', '.gitignore', COMPOSE_FILE];

// The guard paths of CLAUDE.md, a little wider: .claude at any depth (a
// nested settings file can switch a user-level hook off), the migrations
// (a shell write skips their ask rule), and the names above. Case is ignored,
// as for lock files.
export function isGuardFile(file) {
  const segments = segmentsOf(file.toLowerCase());
  if (segments.includes('.claude')) return true;
  if (segments[0] === '.githooks' || segments[0] === '.github') return true;
  if (isMigration(file)) return true;
  return GUARD_NAMES.includes(segments[segments.length - 1]);
}

// A workflow command is one line of the form ::name key=value::message. A
// file name printed as it is could close the line and start a command of its
// own, so the message and each value are escaped the way the Actions toolkit
// does it.
// https://github.com/actions/toolkit/blob/main/packages/core/src/command.ts
export function escapeData(text) {
  return text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}

export function escapeProperty(text) {
  return escapeData(text).replaceAll(':', '%3A').replaceAll(',', '%2C');
}

// For the job summary, which is Markdown. Every character outside a short
// safe list becomes a numeric HTML entity, so a file name cannot close the
// tag it sits in, open a link or break the table.
export function escapeForSummary(text) {
  let escaped = '';
  for (const character of text) {
    escaped += /^[A-Za-z0-9 ./-]$/.test(character) ? character : `&#${character.codePointAt(0)};`;
  }
  return escaped;
}

function errorLine(message) {
  return `::error title=Changed files check::${escapeData(message)}`;
}

function countOf(number, one, many) {
  return `${number} ${number === 1 ? one : many}`;
}

// What the job prints and writes for a list of changes: the workflow command
// lines, the Markdown for the job summary, and whether the job fails.
// baseFiles is the base commit's list of migrations.
export function report(changes, baseFiles = []) {
  const locks = changes.filter((change) => isLockFile(change.file));
  const unmatched = lockProblems(changes);
  const guards = changes.filter((change) => isGuardFile(change.file));
  const migrations = changes.filter((change) => isMigration(change.file));
  const merged = migrationProblems(changes);
  const disordered = orderProblems(changes, baseFiles);

  const lines = [];
  for (const { status, file } of unmatched) {
    const message = `${file} was ${STATUS_WORDS.get(status)}, and no package.json in its folder or below it changed in this pull request. A lock file changes through the package manager, together with its package.json (threat model rows B4 and B12).`;
    lines.push(`::error file=${escapeProperty(file)},title=Lock file changed with no package.json change::${escapeData(message)}`);
  }
  for (const { status, file } of merged) {
    const message = `${file} was ${STATUS_WORDS.get(status)}, and it is on main. A merged migration never changes: a mistake is fixed by a new migration (ADR 0004, threat model row B15). A rename shows as a delete and an add.`;
    lines.push(`::error file=${escapeProperty(file)},title=Merged migration changed::${escapeData(message)}`);
  }
  for (const { file, why } of disordered) {
    const message = `${file} was added, and ${why}. A new migration comes after every migration on main, or the migration tool refuses it on a database that already ran a later one (registry #26 P-40).`;
    lines.push(`::error file=${escapeProperty(file)},title=Migration out of order::${escapeData(message)}`);
  }
  if (guards.length > 0) {
    // First one line that names them all: GitHub shows a limited number of
    // annotations for a step, and this one must not be among those cut.
    const names = guards.map((change) => change.file).join(', ');
    const all = `${countOf(guards.length, 'guard file', 'guard files')} changed in this pull request: ${names}. Read each one before merging (threat model row B11). The job summary has the full list.`;
    lines.push(`::warning title=Guard files changed::${escapeData(all)}`);
    for (const { status, file } of guards) {
      const message = `${file} was ${STATUS_WORDS.get(status)}. Read this part of the diff before merging (threat model row B11).`;
      lines.push(`::warning file=${escapeProperty(file)},title=Guard file changed::${escapeData(message)}`);
    }
  }
  lines.push(
    `Changed files check: ${countOf(changes.length, 'changed file', 'changed files')}, ${countOf(unmatched.length, 'lock file', 'lock files')} with no package.json change, ${merged.length > 0 ? `${countOf(merged.length, 'merged migration', 'merged migrations')} changed, ` : ''}${disordered.length > 0 ? `${countOf(disordered.length, 'migration', 'migrations')} out of order, ` : ''}${countOf(guards.length, 'guard file', 'guard files')}.`,
  );

  const row = (file, text) => `| <code>${escapeForSummary(file)}</code> | ${text} |`;
  const summary = [
    '## Lock files and guard files',
    '',
    `${countOf(changes.length, 'file', 'files')} changed in this pull request.`,
    '',
    '### Lock files',
    '',
    ...(locks.length === 0
      ? ['No lock file changed.']
      : [
          '| File | Result |',
          '|---|---|',
          ...locks.map(({ status, file }) =>
            row(
              file,
              unmatched.some((change) => change.file === file)
                ? `**${STATUS_WORDS.get(status)}, with no package.json change in its folder or below it. The job fails.**`
                : `${STATUS_WORDS.get(status)}, with a package.json change`,
            ),
          ),
        ]),
    '',
    '### Migrations',
    '',
    ...(migrations.length === 0
      ? ['No migration changed.']
      : [
          '| File | Result |',
          '|---|---|',
          ...migrations.map(({ status, file }) => {
            const disorder = disordered.find((problem) => problem.file === file);
            return row(
              file,
              disorder !== undefined
                ? `**added, but ${escapeForSummary(disorder.why)}. The job fails.**`
                : status === 'A'
                  ? 'added. Read it before merging: it can\'t change once merged'
                  : `**${STATUS_WORDS.get(status)}, and it is on main. The job fails.**`,
            );
          }),
        ]),
    '',
    `### Guard files: ${guards.length}`,
    '',
    ...(guards.length === 0
      ? ['No guard file changed.']
      : [
          'Read each one before merging (threat model row B11). This list says which files changed, not how they were changed.',
          '',
          '| File | Change |',
          '|---|---|',
          ...guards.map(({ status, file }) => row(file, STATUS_WORDS.get(status))),
        ]),
    '',
  ].join('\n');

  return { lines, summary, failed: unmatched.length > 0 || merged.length > 0 || disordered.length > 0 };
}

// The files that differ between the merge base of the two commits and the
// head: what the pull request itself changes.
function gitDiff(base, head) {
  return execFileSync('git', ['diff', '--name-status', '-z', '--no-renames', `${base}...${head}`], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

// The migrations on one commit: the base branch's, for the order rule.
function gitBaseMigrations(base) {
  return execFileSync('git', ['ls-tree', '-r', '-z', '--name-only', base, '--', 'engine/migrations/'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

// The whole check. The two commit ids come from the environment, never from
// the command line, so nothing a pull request names is pasted into a shell.
// The base branch's migrations are read only when the change adds one.
export function run(env, readDiff = gitDiff, readBaseMigrations = gitBaseMigrations) {
  const base = env.BASE_SHA;
  const head = env.HEAD_SHA;
  if (typeof base !== 'string' || !COMMIT_ID.test(base) || typeof head !== 'string' || !COMMIT_ID.test(head)) {
    return {
      exitCode: 1,
      lines: [errorLine('BASE_SHA and HEAD_SHA must each be a full commit id (40 hex characters).')],
      summary: '',
    };
  }
  let changes;
  try {
    changes = parseNameStatus(readDiff(base, head));
  } catch (error) {
    return {
      exitCode: 1,
      lines: [errorLine(`The changed files could not be read, so nothing was checked: ${error instanceof Error ? error.message : String(error)}`)],
      summary: '',
    };
  }
  let baseFiles = [];
  if (addsMigration(changes)) {
    try {
      baseFiles = parseFileList(readBaseMigrations(base));
    } catch (error) {
      return {
        exitCode: 1,
        lines: [errorLine(`The migrations on the base branch could not be read, so nothing was checked: ${error instanceof Error ? error.message : String(error)}`)],
        summary: '',
      };
    }
  }
  const { lines, summary, failed } = report(changes, baseFiles);
  return { exitCode: failed ? 1 : 0, lines, summary };
}

// The check runs whenever this file is started, under any name, unless the
// file Node was started with is a test file that only imports it. Running is
// the default on purpose: a copy that did nothing would pass every pull
// request.
const STARTED_BY_A_TEST = /\.test\.mjs$/.test(process.argv[1] ?? '');

if (!STARTED_BY_A_TEST) {
  const { exitCode, lines, summary } = run(process.env);
  for (const line of lines) console.log(line);
  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  if (summary !== '' && typeof summaryFile === 'string' && summaryFile !== '') {
    appendFileSync(summaryFile, summary);
  }
  process.exitCode = exitCode;
}
