// Checks for the two git hooks, pre-push and pre-commit. Run from the repo root:
//   node --test .githooks/git-hooks.test.mjs
//
// Every case runs the real hook file through sh, the way git does.
// The pre-commit cases put a stand-in gitleaks in a temp folder, so they test
// how the hook finds and runs gitleaks without needing gitleaks installed.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOKS_DIR = fileURLToPath(new URL('.', import.meta.url));
const REPO_ROOT = path.resolve(HOOKS_DIR, '..');
const PRE_PUSH = path.join(HOOKS_DIR, 'pre-push');
const PRE_COMMIT = path.join(HOOKS_DIR, 'pre-commit');

// On Windows sh is not on the PATH node gets outside Git Bash, so ask git where
// it lives and use the sh that ships with Git for Windows. git runs hooks with
// the same one.
function findSh() {
  if (process.platform !== 'win32') return '/bin/sh';
  const execPath = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim();
  const sh = path.resolve(execPath, '..', '..', '..', 'usr', 'bin', 'sh.exe');
  assert.ok(existsSync(sh), `sh not found at ${sh}`);
  return sh;
}

const SH = findSh();

const TEMP = mkdtempSync(path.join(tmpdir(), 'ztai-git-hooks-'));
after(() => rmSync(TEMP, { recursive: true, force: true }));

let folderCount = 0;
function newFolder() {
  folderCount += 1;
  const folder = path.join(TEMP, String(folderCount));
  mkdirSync(folder);
  return folder;
}

// pre-push

const SHA = 'a'.repeat(40);
const ZERO = '0'.repeat(40);

function push(stdin) {
  return spawnSync(SH, [PRE_PUSH], { input: stdin, encoding: 'utf8' });
}

function assertPushBlocked(stdin, label) {
  const result = push(stdin);
  assert.equal(result.status, 1, `${label}: expected exit 1, got ${result.status}`);
  assert.match(result.stderr, /^pre-push hook: blocked/, `${label}: stderr should carry the hook prefix`);
}

function assertPushAllowed(stdin, label) {
  const result = push(stdin);
  assert.equal(result.status, 0, `${label}: expected exit 0, got ${result.status} (${result.stderr.trim()})`);
  assert.equal(result.stderr, '', `${label}: stderr should be empty`);
}

test('pre-push blocks: a push to main', () => {
  assertPushBlocked(`refs/heads/main ${SHA} refs/heads/main ${SHA}\n`, 'main to main');
  assertPushBlocked(`refs/heads/feature ${SHA} refs/heads/main ${SHA}\n`, 'feature to main');
  assertPushBlocked(`HEAD ${SHA} refs/heads/main ${SHA}\n`, 'HEAD to main');
});

test('pre-push blocks: deleting main on the remote', () => {
  assertPushBlocked(`(delete) ${ZERO} refs/heads/main ${SHA}\n`, 'delete main');
});

test('pre-push blocks: main among other refs', () => {
  const feature = `refs/heads/feature ${SHA} refs/heads/feature ${SHA}`;
  const main = `refs/heads/feature ${SHA} refs/heads/main ${SHA}`;
  assertPushBlocked(`${main}\n${feature}\n`, 'main first');
  assertPushBlocked(`${feature}\n${main}\n`, 'main last');
});

test('pre-push blocks: main on a last line with no newline', () => {
  assertPushBlocked(`refs/heads/feature ${SHA} refs/heads/main ${SHA}`, 'only line');
  assertPushBlocked(`refs/heads/feature ${SHA} refs/heads/feature ${SHA}\nHEAD ${SHA} refs/heads/main ${SHA}`, 'second line');
});

test('pre-push blocks: a line it cannot read', () => {
  assertPushBlocked('refs/heads/feature\n', 'one field');
  assertPushBlocked(`refs/heads/feature ${SHA}\n`, 'two fields');
  assertPushBlocked(`refs/heads/feature ${SHA} refs/heads/feature\n`, 'three fields');
});

test('pre-push allows: a push to another branch', () => {
  assertPushAllowed(`refs/heads/feature ${SHA} refs/heads/feature ${SHA}\n`, 'feature branch');
  assertPushAllowed(`refs/heads/main ${SHA} refs/heads/chore/tooling-skeleton ${ZERO}\n`, 'local main to a new branch');
  assertPushAllowed(`(delete) ${ZERO} refs/heads/feature ${SHA}\n`, 'delete a feature branch');
});

test('pre-push allows: near misses of main', () => {
  assertPushAllowed(`refs/heads/x ${SHA} refs/heads/main-backup ${SHA}\n`, 'main-backup');
  assertPushAllowed(`refs/heads/x ${SHA} refs/heads/feature/main ${SHA}\n`, 'feature/main');
  assertPushAllowed(`refs/heads/x ${SHA} refs/heads/maintenance ${SHA}\n`, 'maintenance');
  assertPushAllowed(`refs/tags/main ${SHA} refs/tags/main ${ZERO}\n`, 'a tag named main');
});

test('pre-push allows: nothing to push', () => {
  assertPushAllowed('', 'empty stdin');
});

// pre-commit

const GITLEAKS_ARGS = ['git', '--pre-commit', '--redact', '--staged', '--verbose'];

// A stand-in gitleaks: writes its label and arguments to $STUB_OUT, then exits
// with $STUB_EXIT.
function writeStub(file, label) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `#!/bin/sh\nprintf '%s\\n' '${label}' "$@" > "$STUB_OUT"\nexit "$STUB_EXIT"\n`);
  chmodSync(file, 0o755);
}

function wingetPath(localAppData) {
  return path.join(localAppData, 'Microsoft', 'WinGet', 'Links', 'gitleaks.exe');
}

// Runs the hook with only the given folder on PATH, so the real gitleaks on
// this machine is never found.
function commit({ pathDir, localAppData, stubExit = 0 }) {
  const out = path.join(newFolder(), 'stub-output.txt');
  const env = { PATH: pathDir, STUB_OUT: out, STUB_EXIT: String(stubExit) };
  if (localAppData !== undefined) env.LOCALAPPDATA = localAppData;
  const result = spawnSync(SH, [PRE_COMMIT], { encoding: 'utf8', env });
  const ran = existsSync(out) ? readFileSync(out, 'utf8').trim().split('\n') : null;
  return { result, ran };
}

function assertCommitBlocked({ result, ran }, label) {
  assert.equal(result.status, 1, `${label}: expected exit 1, got ${result.status}`);
  assert.match(result.stderr, /^pre-commit hook: blocked, gitleaks was not found/, `${label}: stderr should say gitleaks is missing`);
  assert.equal(ran, null, `${label}: nothing should have run`);
}

test('pre-commit runs gitleaks from PATH with the staged scan arguments', () => {
  const pathDir = newFolder();
  writeStub(path.join(pathDir, 'gitleaks'), 'from-path');
  const { result, ran } = commit({ pathDir });
  assert.equal(result.status, 0, `expected exit 0, got ${result.status} (${result.stderr.trim()})`);
  assert.deepEqual(ran, ['from-path', ...GITLEAKS_ARGS]);
});

test('pre-commit prefers PATH over the winget folder', () => {
  const pathDir = newFolder();
  const localAppData = newFolder();
  writeStub(path.join(pathDir, 'gitleaks'), 'from-path');
  writeStub(wingetPath(localAppData), 'from-winget');
  const { result, ran } = commit({ pathDir, localAppData });
  assert.equal(result.status, 0, `expected exit 0, got ${result.status} (${result.stderr.trim()})`);
  assert.deepEqual(ran, ['from-path', ...GITLEAKS_ARGS]);
});

test('pre-commit falls back to the winget folder when gitleaks is not on PATH', () => {
  const localAppData = newFolder();
  writeStub(wingetPath(localAppData), 'from-winget');
  const { result, ran } = commit({ pathDir: newFolder(), localAppData });
  assert.equal(result.status, 0, `expected exit 0, got ${result.status} (${result.stderr.trim()})`);
  assert.deepEqual(ran, ['from-winget', ...GITLEAKS_ARGS]);
});

test('pre-commit refuses the commit when gitleaks finds a leak', () => {
  const pathDir = newFolder();
  writeStub(path.join(pathDir, 'gitleaks'), 'from-path');
  const onPath = commit({ pathDir, stubExit: 1 });
  assert.equal(onPath.result.status, 1, 'PATH: expected exit 1');
  assert.deepEqual(onPath.ran, ['from-path', ...GITLEAKS_ARGS]);

  const localAppData = newFolder();
  writeStub(wingetPath(localAppData), 'from-winget');
  const fallback = commit({ pathDir: newFolder(), localAppData, stubExit: 1 });
  assert.equal(fallback.result.status, 1, 'winget: expected exit 1');
  assert.deepEqual(fallback.ran, ['from-winget', ...GITLEAKS_ARGS]);
});

test('pre-commit blocks: gitleaks is nowhere', () => {
  assertCommitBlocked(commit({ pathDir: newFolder() }), 'no LOCALAPPDATA');
  assertCommitBlocked(commit({ pathDir: newFolder(), localAppData: newFolder() }), 'empty LOCALAPPDATA folder');
});

test('pre-commit blocks: gitleaks is near the winget path but not at it', () => {
  const wrongFolder = newFolder();
  writeStub(path.join(wrongFolder, 'Microsoft', 'WinGet', 'gitleaks.exe'), 'wrong-folder');
  assertCommitBlocked(commit({ pathDir: newFolder(), localAppData: wrongFolder }), 'one folder up');

  const wrongName = newFolder();
  writeStub(path.join(wrongName, 'Microsoft', 'WinGet', 'Links', 'gitleaks'), 'wrong-name');
  assertCommitBlocked(commit({ pathDir: newFolder(), localAppData: wrongName }), 'no .exe');
});

// Both files

test('both hooks are executable in the git index', () => {
  // git skips a hook that is not executable on Linux and macOS.
  const staged = execFileSync('git', ['ls-files', '--stage', '--', '.githooks/pre-push', '.githooks/pre-commit'], { cwd: REPO_ROOT, encoding: 'utf8' });
  const lines = staged.trim().split('\n');
  assert.equal(lines.length, 2, `expected both hooks in the index, got: ${staged}`);
  for (const line of lines) {
    assert.match(line, /^100755 /, `expected mode 100755: ${line}`);
  }
});

test('both hooks start with the sh line and have no carriage returns', () => {
  for (const hook of [PRE_PUSH, PRE_COMMIT]) {
    const text = readFileSync(hook, 'utf8');
    assert.ok(text.startsWith('#!/bin/sh\n'), `${hook}: first line should be #!/bin/sh`);
    assert.ok(!text.includes('\r'), `${hook}: has a carriage return`);
  }
});
