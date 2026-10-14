// Checks for session-root-guard.mjs. Run from the repo root:
//   node --test .claude/hooks/session-root-guard.test.mjs
//
// Every case spawns the real hook with the JSON Claude Code would send on
// stdin. The folders are made under the system temp folder: a ".git" and a
// ".claude/settings.json" that are empty stand-ins. No test here creates,
// reads or names an env file.
//
// CI is Linux only. The cases marked "Windows:" are skipped there, with the
// reason, and are proven by running this file on Windows. The one case that
// needs file permissions is skipped on Windows and proven in CI.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Importing the hook does not run it: this file's name ends in .test.mjs.
import { decide } from './session-root-guard.mjs';

const HOOK = fileURLToPath(new URL('./session-root-guard.mjs', import.meta.url));

// Every run of the hook has a time limit. A walk up the folders that never
// ended would otherwise hang the test instead of failing it.
const TIME_LIMIT_MS = 10_000;

const WINDOWS = process.platform === 'win32';
const WINDOWS_ONLY = WINDOWS ? false : 'Windows only: CI is Linux, so this case is proven by running the file on Windows';

const TEMP = mkdtempSync(path.join(tmpdir(), 'ztai-session-guard-'));
after(() => rmSync(TEMP, { recursive: true, force: true }));

function folder(...parts) {
  const target = path.join(TEMP, ...parts);
  mkdirSync(target, { recursive: true });
  return target;
}

function file(text, ...parts) {
  const target = path.join(TEMP, ...parts);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, text);
  return target;
}

// A repo root with settings of its own, and folders below it.
const REPO = folder('repo');
folder('repo', '.git');
file('{}\n', 'repo', '.claude', 'settings.json');
const ENGINE = folder('repo', 'engine');
const DEEP = folder('repo', 'engine', 'src', 'deep');

// A worktree or submodule root: .git is a file there.
const WORKTREE = folder('worktree');
file('gitdir: elsewhere\n', 'worktree', '.git');
file('{}\n', 'worktree', '.claude', 'settings.json');
const WORKTREE_SUB = folder('worktree', 'engine');

// Roots with nothing to lose: no .claude folder, a .claude folder with no
// settings.json, and one with the local settings file only.
const BARE_SUB = folder('bare', 'sub');
folder('bare', '.git');
const EMPTY_CLAUDE_SUB = folder('empty-claude', 'sub');
folder('empty-claude', '.git');
folder('empty-claude', '.claude');
const LOCAL_ONLY_SUB = folder('local-only', 'sub');
folder('local-only', '.git');
file('{}\n', 'local-only', '.claude', 'settings.local.json');

// A repo nested inside another one that has settings.
const OUTER = folder('outer');
folder('outer', '.git');
file('{}\n', 'outer', '.claude', 'settings.json');
const BETWEEN = folder('outer', 'vendor');
const INNER = folder('outer', 'vendor', 'inner');
folder('outer', 'vendor', 'inner', '.git');
const INNER_SUB = folder('outer', 'vendor', 'inner', 'sub');

// Not in a repo at all.
const PLAIN = folder('plain');
const PLAIN_SUB = folder('plain', 'sub');

const PROMPT = 'PROMPT-TEXT-THE-HOOK-MUST-NOT-PRINT';

function inputFor(event, cwd) {
  const input = { session_id: 'sample', hook_event_name: event };
  if (cwd !== undefined) input.cwd = cwd;
  if (event === 'UserPromptSubmit') input.prompt = PROMPT;
  if (event === 'PreToolUse') {
    input.tool_name = 'Read';
    input.tool_input = { file_path: 'package.json' };
  }
  return input;
}

function runRaw(stdin, { projectDir } = {}) {
  const env = { ...process.env };
  // This file may itself run inside a Claude Code session.
  delete env.CLAUDE_PROJECT_DIR;
  if (projectDir !== undefined) env.CLAUDE_PROJECT_DIR = projectDir;
  return spawnSync(process.execPath, [HOOK], { input: stdin, encoding: 'utf8', env, timeout: TIME_LIMIT_MS });
}

// projectDir is the variable, cwd the field in the hook input. Leave one out
// to send the hook the other alone.
function run({ projectDir, cwd, event = 'PreToolUse' }) {
  return runRaw(JSON.stringify(inputFor(event, cwd)), { projectDir });
}

function assertFinished(result, label) {
  assert.equal(result.error, undefined, `${label}: the hook did not finish in ${TIME_LIMIT_MS} ms`);
}

function assertRefused(result, label, pattern = /./) {
  assertFinished(result, label);
  assert.equal(result.status, 2, `${label}: expected exit 2, got ${result.status} (${result.stderr.trim()})`);
  assert.match(result.stderr, /^session-root-guard hook: blocked\. /, `${label}: stderr should carry the hook prefix`);
  assert.match(result.stderr, pattern, label);
  assert.equal(result.stdout, '', `${label}: stdout should be empty`);
}

function belowRootReason(session, root) {
  return `This session was opened in ${session}, below the repo root ${root}. That repo has its own .claude/settings.json, and a session opened below the root loads none of it (hooks, deny rules, ask rules). Close this session and open Claude Code at ${root}.`;
}

// Refused because the session is below a root that has settings.
function assertBelowRoot(result, label, session, root) {
  assertRefused(result, label);
  assert.equal(result.stderr, `session-root-guard hook: blocked. ${belowRootReason(session, root)}\n`, label);
}

function assertPassed(result, label) {
  assertFinished(result, label);
  assert.equal(result.status, 0, `${label}: expected exit 0, got ${result.status} (${result.stderr.trim()})`);
  assert.equal(result.stdout, '', `${label}: stdout should be empty`);
  assert.equal(result.stderr, '', `${label}: stderr should be empty`);
}

// Refuses

test('refuses: a session opened one level below a root that has settings', () => {
  assertBelowRoot(run({ projectDir: ENGINE }), 'engine', ENGINE, REPO);
});

test('refuses: a session opened three levels below the root', () => {
  assertBelowRoot(run({ projectDir: DEEP }), 'engine/src/deep', DEEP, REPO);
});

test('refuses: on both events, with the same message', () => {
  for (const event of ['UserPromptSubmit', 'PreToolUse']) {
    assertBelowRoot(run({ projectDir: ENGINE, event }), event, ENGINE, REPO);
  }
});

test('refuses: below a root where .git is a file, as in a worktree', () => {
  assertBelowRoot(run({ projectDir: WORKTREE_SUB }), 'worktree/engine', WORKTREE_SUB, WORKTREE);
});

test('refuses: with no CLAUDE_PROJECT_DIR, the cwd in the hook input is used', () => {
  assertBelowRoot(run({ cwd: ENGINE }), 'cwd only', ENGINE, REPO);
  assertBelowRoot(run({ projectDir: '', cwd: ENGINE }), 'an empty variable', ENGINE, REPO);
});

test('refuses: between an outer root that has settings and a repo nested in it', () => {
  assertBelowRoot(run({ projectDir: BETWEEN }), 'outer/vendor', BETWEEN, OUTER);
});

// Passes

test('passes: a session opened at the root', () => {
  for (const event of ['UserPromptSubmit', 'PreToolUse']) {
    assertPassed(run({ projectDir: REPO, event }), `repo, ${event}`);
  }
  assertPassed(run({ projectDir: WORKTREE }), 'a root where .git is a file');
  assertPassed(run({ cwd: REPO }), 'cwd only');
});

test('passes: below a root that has no .claude/settings.json', () => {
  assertPassed(run({ projectDir: BARE_SUB }), 'no .claude folder');
  assertPassed(run({ projectDir: EMPTY_CLAUDE_SUB }), 'a .claude folder with no settings.json');
  assertPassed(run({ projectDir: LOCAL_ONLY_SUB }), 'settings.local.json only');
});

test('passes: outside any repo', () => {
  assertPassed(run({ projectDir: PLAIN }), 'plain');
  assertPassed(run({ projectDir: PLAIN_SUB }), 'plain/sub');
  assertPassed(run({ projectDir: TEMP }), 'the folder all of these sit in');
});

test('passes: at the root of a repo nested inside another, and below it', () => {
  // The nearest root is the nested repo's, and it has no settings to lose.
  assertPassed(run({ projectDir: INNER }), 'the nested root');
  assertPassed(run({ projectDir: INNER_SUB }), 'below the nested root');
});

// Which folder is judged

test('CLAUDE_PROJECT_DIR is judged, not the cwd, which follows Claude\'s own cd', () => {
  // A root session after "cd engine": still a root session.
  assertPassed(run({ projectDir: REPO, cwd: ENGINE }), 'root in the variable, subfolder in cwd');
  // A subfolder session whose shell moved to the root: still a subfolder session.
  assertBelowRoot(run({ projectDir: ENGINE, cwd: REPO }), 'subfolder in the variable, root in cwd', ENGINE, REPO);
});

// Default deny

test('refuses: hook input that is not valid JSON', () => {
  for (const stdin of ['', ' ', 'not json', '{', '{"cwd": ']) {
    assertRefused(runRaw(stdin, { projectDir: REPO }), JSON.stringify(stdin), /The hook input is not valid JSON\./);
  }
});

test('refuses: hook input that is not an object', () => {
  for (const stdin of ['null', '[]', '"text"', '7', 'true']) {
    assertRefused(runRaw(stdin, { projectDir: REPO }), stdin, /The hook input is not a JSON object\./);
  }
});

test('refuses: no session folder at all', () => {
  assertRefused(run({}), 'no variable, no cwd', /The session folder is unknown/);
  assertRefused(run({ projectDir: '' }), 'an empty variable, no cwd', /The session folder is unknown/);
  for (const cwd of ['', 7, null, true, ['x'], { path: REPO }]) {
    const stdin = JSON.stringify({ hook_event_name: 'PreToolUse', cwd });
    assertRefused(runRaw(stdin), `cwd ${JSON.stringify(cwd)}`, /The session folder is unknown/);
  }
});

test('refuses: a session folder that is not an absolute path', () => {
  for (const relative of ['engine', './engine', '..', '.', 'repo/engine']) {
    assertRefused(run({ projectDir: relative }), relative, /is not an absolute path/);
    assertRefused(run({ cwd: relative }), `cwd ${relative}`, /is not an absolute path/);
  }
});

test('refuses: a session folder that does not exist, or is a file', () => {
  const missing = path.join(REPO, 'no-such-folder');
  assert.equal(existsSync(missing), false);
  assertRefused(run({ projectDir: missing }), 'missing', /does not exist or is not a folder/);
  assertRefused(run({ projectDir: path.join(PLAIN, 'no', 'such', 'folder') }), 'missing, outside a repo', /does not exist or is not a folder/);
  const notAFolder = file('x\n', 'repo', 'engine', 'a-file.txt');
  assertRefused(run({ projectDir: notAFolder }), 'a file', /does not exist or is not a folder/);
});

test('refuses: a folder that cannot be looked into, on a system with file permissions', { skip: WINDOWS ? 'not on Windows: chmod does not take read access away there. Proven in CI, on Linux' : false }, (t) => {
  if (process.getuid?.() === 0) {
    t.skip('running as root, which file permissions do not stop');
    return;
  }
  // The root's .claude folder is closed, so nobody can say whether it holds
  // a settings.json. That is not a "no".
  const sub = folder('locked', 'engine');
  folder('locked', '.git');
  file('{}\n', 'locked', '.claude', 'settings.json');
  const closed = path.join(TEMP, 'locked', '.claude');
  chmodSync(closed, 0o000);
  try {
    assertRefused(run({ projectDir: sub }), 'a closed .claude folder', /could not be checked \(EACCES\)/);
  } finally {
    chmodSync(closed, 0o755);
  }
});

// The same decision, called as a function, so that a lookup can be made to
// fail on every platform.

function inputText(cwd) {
  return JSON.stringify(inputFor('PreToolUse', cwd));
}

// fs.statSync, except that looking at one path fails with the given code.
function failingStat(target, code) {
  return (asked) => {
    if (asked === target) throw Object.assign(new Error(`cannot look at ${asked}`), code === undefined ? {} : { code });
    return statSync(asked);
  };
}

test('as a function, the decision is the one the hook prints', () => {
  assert.equal(decide(inputText(REPO), {}), null);
  assert.equal(decide(inputText(ENGINE), {}), belowRootReason(ENGINE, REPO));
  assert.equal(decide(inputText(REPO), { CLAUDE_PROJECT_DIR: ENGINE }), belowRootReason(ENGINE, REPO));
  assert.equal(decide('not json', { CLAUDE_PROJECT_DIR: REPO }), 'The hook input is not valid JSON.');
});

test('refuses: a lookup that fails for another reason than "not there"', () => {
  // Whether the root holds a settings file cannot be told. That is not a "no".
  const settings = path.join(REPO, '.claude', 'settings.json');
  assert.equal(decide(inputText(ENGINE), {}, failingStat(settings, 'EACCES')), `The folders above ${ENGINE} could not be checked (EACCES).`);
  assert.equal(decide(inputText(ENGINE), {}, failingStat(settings, 'EPERM')), `The folders above ${ENGINE} could not be checked (EPERM).`);
  // Whether a folder on the way up is a repo root cannot be told.
  assert.equal(decide(inputText(DEEP), {}, failingStat(path.join(ENGINE, '.git'), 'EACCES')), `The folders above ${DEEP} could not be checked (EACCES).`);
  // Without the failure this session would pass: it is outside any repo.
  assert.equal(decide(inputText(PLAIN_SUB), {}, statSync), null);
  assert.equal(decide(inputText(PLAIN_SUB), {}, failingStat(path.join(PLAIN, '.git'), 'EIO')), `The folders above ${PLAIN_SUB} could not be checked (EIO).`);
  // An error with no code is still an error.
  assert.equal(decide(inputText(ENGINE), {}, failingStat(settings)), `The folders above ${ENGINE} could not be checked (unknown error).`);
});

test('"not there" is the one answer that means no', () => {
  const settings = path.join(TEMP, 'bare', '.claude', 'settings.json');
  for (const code of ['ENOENT', 'ENOTDIR']) {
    assert.equal(decide(inputText(BARE_SUB), {}, failingStat(settings, code)), null, code);
  }
});

test('refuses: a failure of the check itself', () => {
  const env = {
    get CLAUDE_PROJECT_DIR() {
      throw new Error('the environment cannot be read');
    },
  };
  assert.equal(decide(inputText(REPO), env), 'The check itself failed (the environment cannot be read).');
});

// What the hook prints

test('the prompt never appears in what the hook prints', () => {
  const refused = run({ projectDir: ENGINE, event: 'UserPromptSubmit' });
  assertRefused(refused, 'refused');
  assert.equal(refused.stderr.includes(PROMPT), false);
  assertPassed(run({ projectDir: REPO, event: 'UserPromptSubmit' }), 'passed');
  // A prompt far longer than one pipe buffer is still read to its end.
  const long = JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: PROMPT.repeat(20_000) });
  assertBelowRoot(runRaw(long, { projectDir: ENGINE }), 'a long prompt, refused', ENGINE, REPO);
  assertPassed(runRaw(long, { projectDir: REPO }), 'a long prompt, passed');
});

// Path forms, on every platform

test('a trailing separator changes nothing', () => {
  assertBelowRoot(run({ projectDir: `${ENGINE}${path.sep}` }), 'subfolder', `${ENGINE}${path.sep}`, REPO);
  assertPassed(run({ projectDir: `${REPO}${path.sep}` }), 'root');
  assertPassed(run({ projectDir: `${PLAIN_SUB}${path.sep}` }), 'outside a repo');
});

test('a dot or a way back up in the path is read as the folder it names', () => {
  // Written out, not through path.join, which would tidy the ".." away.
  assertPassed(run({ projectDir: `${ENGINE}${path.sep}..` }), 'engine/.. is the root');
  assertRefused(run({ projectDir: `${ENGINE}${path.sep}.` }), 'engine/. is the subfolder', /below the repo root/);
  assertRefused(run({ projectDir: `${REPO}${path.sep}.${path.sep}engine` }), 'root/./engine is the subfolder', /below the repo root/);
});

// The top of the drive (Windows) or of the file system. If this machine has
// a .git there, every folder is inside that repo and the case says nothing.
const TOP = path.parse(TEMP).root;
const TOP_IS_A_REPO = existsSync(path.join(TOP, '.git'));

test('the walk up the folders ends at the top, and a session opened there passes', { skip: TOP_IS_A_REPO ? `${TOP} holds a .git on this machine` : false }, () => {
  assertPassed(run({ projectDir: TOP }), TOP);
  assertPassed(run({ cwd: TOP }), `cwd ${TOP}`);
});

// Path forms, Windows only

test('Windows: the drive root passes, and a bare drive letter is refused', { skip: WINDOWS_ONLY || (TOP_IS_A_REPO ? `${TOP} holds a .git on this machine` : false) }, () => {
  assert.match(TOP, /^[A-Za-z]:\\$/);
  assertPassed(run({ projectDir: TOP }), TOP);
  assertPassed(run({ projectDir: TOP.toLowerCase() }), TOP.toLowerCase());
  assertPassed(run({ projectDir: `${TOP.slice(0, 2)}/` }), 'with a forward slash');
  // "C:" alone means "the current folder on drive C", which is not a fixed place.
  assertRefused(run({ projectDir: TOP.slice(0, 2) }), TOP.slice(0, 2), /is not an absolute path/);
});

test('Windows: a path in another case names the same folder', { skip: WINDOWS_ONLY }, () => {
  for (const change of [(text) => text.toUpperCase(), (text) => text.toLowerCase()]) {
    assert.notEqual(change(ENGINE), ENGINE, 'the temp folder name should have both cases in it');
    assertBelowRoot(run({ projectDir: change(ENGINE) }), change(ENGINE), change(ENGINE), change(REPO));
    assertBelowRoot(run({ projectDir: change(DEEP) }), change(DEEP), change(DEEP), change(REPO));
    assertPassed(run({ projectDir: change(REPO) }), change(REPO));
    assertPassed(run({ projectDir: change(PLAIN_SUB) }), change(PLAIN_SUB));
  }
});

test('Windows: a trailing backslash or forward slash changes nothing', { skip: WINDOWS_ONLY }, () => {
  for (const tail of ['\\', '/', '\\\\']) {
    assertRefused(run({ projectDir: `${ENGINE}${tail}` }), `subfolder${tail}`, /below the repo root/);
    assertPassed(run({ projectDir: `${REPO}${tail}` }), `root${tail}`);
  }
});

test('Windows: forward slashes name the same folder', { skip: WINDOWS_ONLY }, () => {
  const forward = (text) => text.replace(/\\/g, '/');
  assertRefused(run({ projectDir: forward(ENGINE) }), forward(ENGINE), /below the repo root/);
  assertRefused(run({ projectDir: forward(DEEP) }), forward(DEEP), /below the repo root/);
  assertPassed(run({ projectDir: forward(REPO) }), forward(REPO));
  assertRefused(run({ cwd: forward(ENGINE) }), `cwd ${forward(ENGINE)}`, /below the repo root/);
});

test('Windows: the long-path form of a folder names the same folder', { skip: WINDOWS_ONLY }, () => {
  const long = (text) => `\\\\?\\${text}`;
  assertRefused(run({ projectDir: long(ENGINE) }), long(ENGINE), /below the repo root/);
  assertPassed(run({ projectDir: long(REPO) }), long(REPO));
});

test('Windows: the Git Bash form of a path is refused, not passed', { skip: WINDOWS_ONLY }, () => {
  // /c/Users/... is how Git Bash writes C:\Users\... Node reads it as a
  // folder named "c" at the top of the current drive, which is not there. A
  // guard that passed what it could not find would pass every such session.
  const gitBash = (text) => `/${text[0].toLowerCase()}${text.slice(2).replace(/\\/g, '/')}`;
  assert.match(gitBash(ENGINE), /^\/[a-z]\//);
  assertRefused(run({ projectDir: gitBash(ENGINE) }), gitBash(ENGINE), /does not exist or is not a folder/);
  assertRefused(run({ projectDir: gitBash(REPO) }), gitBash(REPO), /does not exist or is not a folder/);
});
