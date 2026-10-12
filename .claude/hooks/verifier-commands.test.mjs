// Checks for verifier-commands.mjs. Run from the repo root:
//   node --test .claude/hooks/verifier-commands.test.mjs
//
// Every case spawns the real hook with the JSON Claude Code would send on stdin.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { atRoot, rootProblem, toForwardSlashes } from './verifier-rewrite.mjs';

const HOOKS_DIR = fileURLToPath(new URL('.', import.meta.url));
const HOOK = path.join(HOOKS_DIR, 'verifier-commands.mjs');
// The folder the test commands must run in: the one that holds .claude/.
const ROOT = toForwardSlashes(path.resolve(HOOKS_DIR, '..', '..'));

// Two folders the hook must never take the root from: the cwd in its input
// and the project folder in its environment.
const INPUT_CWD = 'C:\\Users\\sample\\repo';
const ENV = { ...process.env, CLAUDE_PROJECT_DIR: 'C:\\Users\\sample\\elsewhere' };

function runRaw(stdin, hook = HOOK) {
  return spawnSync(process.execPath, [hook], { input: stdin, encoding: 'utf8', env: ENV });
}

function hookInput(command, tool, more = {}) {
  return JSON.stringify({
    hook_event_name: 'PreToolUse',
    tool_name: tool,
    cwd: INPUT_CWD,
    tool_input: { command, description: 'sample', ...more },
  });
}

function run(command, tool = 'Bash', more = {}, hook = HOOK) {
  return runRaw(hookInput(command, tool, more), hook);
}

// The same run without waiting for it, so the long lists below start their
// hooks side by side. One hook at a time, they take most of a minute.
function runLater(command, tool) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [HOOK], { env: ENV });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
    child.stdin.end(hookInput(command, tool));
  });
}

// Runs every command on both tools and hands each result to the check.
function onBothTools(commands, check) {
  return Promise.all(commands.flatMap((c) => ['Bash', 'PowerShell'].map(async (tool) => {
    check(await runLater(c, tool), tool, c);
  })));
}

// A blocked call prints nothing on stdout: no rewrite and no decision ever
// comes out of a command that failed a check.
function assertBlocked(result, label) {
  assert.equal(result.status, 2, `${label}: expected exit 2, got ${result.status}`);
  assert.match(result.stderr, /^verifier-commands hook: blocked/, `${label}: stderr should carry the hook prefix`);
  assert.equal(result.stdout, '', `${label}: stdout should be empty`);
}

// Let through as written: exit 0 and no output at all.
function assertAllowed(result, label) {
  assert.equal(result.status, 0, `${label}: expected exit 0, got ${result.status} (${result.stderr.trim()})`);
  assert.equal(result.stderr, '', `${label}: stderr should be empty`);
  assert.equal(result.stdout, '', `${label}: stdout should be empty`);
}

// The rewritten command for a checked line, written out here and not taken
// from the code under test.
function expectedCommand(tool, line, root = ROOT) {
  return tool === 'Bash'
    ? `cd '${root}' && ${line}`
    : `Set-Location -LiteralPath '${root}' -ErrorAction Stop; ${line}`;
}

// Let through with a rewrite and nothing else: the output is exactly the
// event name and the new input. No permissionDecision, so the hook approves
// nothing and the permission rules decide.
function assertRewritten(result, tool, line, label, root = ROOT) {
  assert.equal(result.status, 0, `${label}: expected exit 0, got ${result.status} (${result.stderr.trim()})`);
  assert.equal(result.stderr, '', `${label}: stderr should be empty`);
  const output = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(output), ['hookSpecificOutput'], `${label}: top-level keys`);
  assert.deepEqual(
    Object.keys(output.hookSpecificOutput).sort(),
    ['hookEventName', 'updatedInput'],
    `${label}: hookSpecificOutput keys`,
  );
  assert.equal(output.hookSpecificOutput.hookEventName, 'PreToolUse', `${label}: event name`);
  assert.deepEqual(
    output.hookSpecificOutput.updatedInput,
    { command: expectedCommand(tool, line, root), description: 'sample' },
    `${label}: updatedInput`,
  );
}

function blocked(name, commands) {
  test(`blocks: ${name}`, async () => {
    assert.ok(commands.length > 0);
    await onBothTools(commands, (result, tool, c) => assertBlocked(result, `${tool}: ${c}`));
  });
}

function allowed(name, commands) {
  test(`allows: ${name}`, async () => {
    assert.ok(commands.length > 0);
    await onBothTools(commands, (result, tool, c) => assertAllowed(result, `${tool}: ${c}`));
  });
}

function rewritten(name, commands) {
  test(`sends to the repo root: ${name}`, async () => {
    assert.ok(commands.length > 0);
    await onBothTools(commands, (result, tool, c) => assertRewritten(result, tool, c, `${tool}: ${c}`));
  });
}

// The list. The test commands are sent to the repo root; git passes as written.

rewritten('the path hook test', ['node --test .claude/hooks/protect-paths.test.mjs']);
rewritten('the verifier hook test', ['node --test .claude/hooks/verifier-commands.test.mjs']);
rewritten('the hook registration test', ['node --test .claude/hooks/hook-registration.test.mjs']);
rewritten('npm test', ['npm test']);
rewritten('npm run typecheck', ['npm run typecheck']);
rewritten('npm run lint', ['npm run lint']);
rewritten('npm run test*', ['npm run test', 'npm run test:hooks', 'npm run test-engine', 'npm run test_all']);
allowed('git status', ['git status', 'git status --short', 'git status -sb', 'git status --porcelain=v1']);
allowed('git diff', [
  'git diff',
  'git diff main...HEAD',
  'git diff --stat main...HEAD',
  'git diff --cached',
  'git diff HEAD~1 HEAD^ -- :/engine/src/index.ts',
  'git diff main...HEAD -- :/.claude/hooks/protect-paths.mjs',
  'git diff -U0 --name-only',
  'git diff --exit-code',
  'git diff --text',
  // A path that starts with :/ is read from the repo root, whatever folder
  // the shell is in. After "--" it is the only form let through.
  'git diff main...HEAD -- :/engine/src/index.ts',
  'git diff main...HEAD -- :/docs/THREAT_MODEL.md :/.claude/settings.json',
  'git diff main...HEAD -- :/',
  'git diff HEAD :/package.json',
  'git diff origin/main HEAD~1',
]);
allowed('git log', [
  'git log',
  'git log main..HEAD --oneline',
  'git log -5 --stat',
  'git log -p -- :/docs/THREAT_MODEL.md',
  'git log --pretty=oneline --no-merges',
]);
blocked('a git path after -- that does not start with :/', [
  'git diff main...HEAD -- docs/x.md',
  'git diff HEAD~1 HEAD^ -- engine/src/index.ts',
  'git diff main...HEAD -- .claude/hooks/protect-paths.mjs',
  'git log -p -- docs/THREAT_MODEL.md',
  'git status -- engine',
  'git diff -- :/docs/x.md docs/y.md',
  'git diff -- docs/y.md :/docs/x.md',
  'git diff -- .',
  'git diff -- :docs/x.md',
  'git diff -- :x',
  'git diff -- :',
  'git diff -- /:/docs/x.md',
  'git diff -- x:/docs/x.md',
  'git diff -- --',
  'git diff -- --stat',
  'git diff -- -x',
  'git diff -- HEAD',
]);

// Before "--", a name that exists in the session's folder is refused: git
// would read it from that folder. A folder made here stands in for engine/.
test('a git path before -- that exists in the session\'s folder is refused', () => {
  const base = mkdtempSync(path.join(tmpdir(), 'ztai-cwd-'));
  try {
    const session = path.join(base, 'engine');
    mkdirSync(path.join(session, 'src'), { recursive: true });
    writeFileSync(path.join(session, 'package.json'), '{}');
    writeFileSync(path.join(session, 'only-here.txt'), '');
    const inFolder = (command, tool, cwd = session) => runRaw(JSON.stringify({
      hook_event_name: 'PreToolUse',
      tool_name: tool,
      cwd,
      tool_input: { command },
    }));

    for (const tool of ['Bash', 'PowerShell']) {
      // package.json is in the repo root too, only-here.txt is not: the
      // name is looked up in the session's folder and nowhere else.
      for (const c of [
        'git diff HEAD package.json',
        'git diff HEAD only-here.txt',
        'git diff main...HEAD src',
        'git diff HEAD src/',
        'git diff HEAD ./package.json',
        'git log -p package.json',
        'git status src',
        'git diff HEAD .',
        'git diff only-here.txt -- :/docs/x.md',
      ]) {
        const result = inFolder(c, tool);
        assertBlocked(result, `${tool}: ${c}`);
        assert.match(result.stderr, /is refused: it names a file or folder in the session's folder/, c);
        assert.match(result.stderr, /starting with ":\/"/, c);
      }
      // A revision, an option and a name that is not there pass: git reads
      // the first two as what they are, and fails loudly on the third.
      for (const c of [
        'git diff main...HEAD',
        'git diff HEAD~1',
        'git diff origin/main',
        'git diff HEAD~1 HEAD^',
        'git log main..HEAD --oneline',
        'git diff --stat main...HEAD',
        'git diff HEAD missing.txt',
        'git diff HEAD :/package.json',
        'git diff HEAD -- :/package.json :/only-here.txt',
        'git status',
      ]) {
        assertAllowed(inFolder(c, tool), `${tool}: ${c}`);
      }
      // After "--" the rule does not depend on what exists.
      assertBlocked(inFolder('git diff HEAD -- package.json', tool), `${tool}: after --`);
      assertBlocked(inFolder('git diff HEAD -- missing.txt', tool), `${tool}: after --, missing`);
    }

    // The folder is used only to refuse. With none given, or one that is not
    // text, nothing can be looked up.
    // Built by hand: inFolder() would turn a missing cwd into the folder.
    const withCwd = (cwd, command) =>
      runRaw(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command } }));
    for (const cwd of [undefined, '', 42, null, [session], { path: session }, true]) {
      const label = `cwd ${JSON.stringify(cwd)}`;
      // Default deny: with no folder to look in, nothing before "--" can be
      // checked, so every argument there that is not an option is refused,
      // a revision too.
      for (const c of [
        'git diff HEAD package.json',
        'git diff HEAD only-here.txt',
        'git diff HEAD missing.txt',
        'git diff main...HEAD',
        'git diff HEAD~1',
        'git log main..HEAD --oneline',
        'git status src',
        'git diff HEAD -- :/package.json',
      ]) {
        const result = withCwd(cwd, c);
        assertBlocked(result, `${label}: ${c}`);
        assert.match(result.stderr, /has no session folder \(cwd\)/, `${label}: ${c}`);
      }
      assertBlocked(withCwd(cwd, 'git diff -- package.json'), `${label}, after --`);
      // What needs no lookup still passes: no arguments, options, and paths
      // written from the repo root.
      for (const c of ['git status', 'git diff', 'git diff --stat', 'git log -5 --oneline', 'git diff -- :/package.json', 'git diff :/package.json']) {
        assertAllowed(withCwd(cwd, c), `${label}: ${c}`);
      }
    }
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('the message for a git path shows the :/ form', () => {
  const { stderr } = run('git diff main...HEAD -- docs/x.md');
  assert.match(stderr, /git path "docs\/x\.md" is refused: after "--" a path must start with ":\/"/);
  assert.match(stderr, /write ":\/docs\/x\.md"/);
});
allowed('extra spaces and tabs between words', ['  git   status  ', 'git\tdiff\t--stat']);

// The rewrite.

test('the rewrite carries the checked words, not the text as it was typed', () => {
  for (const tool of ['Bash', 'PowerShell']) {
    assertRewritten(run('npm  test', tool), tool, 'npm test', `${tool}: two spaces`);
    assertRewritten(run('  npm\trun \t test:hooks  ', tool), tool, 'npm run test:hooks', `${tool}: tabs and edges`);
    assertRewritten(
      run('node  --test\t.claude/hooks/protect-paths.test.mjs', tool),
      tool,
      'node --test .claude/hooks/protect-paths.test.mjs',
      `${tool}: node`,
    );
  }
});

test('the rewrite changes the command and no other field', () => {
  const more = { timeout: 120000, run_in_background: false, extra: { kept: [1, 2] } };
  for (const tool of ['Bash', 'PowerShell']) {
    const result = run('npm test', tool, more);
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout).hookSpecificOutput.updatedInput, {
      command: expectedCommand(tool, 'npm test'),
      description: 'sample',
      ...more,
    });
  }
});

test('the hook never prints a decision', () => {
  const commands = ['npm test', 'npm run lint', 'node --test .claude/hooks/hook-registration.test.mjs', 'git status', 'git add -A'];
  for (const c of commands) {
    for (const tool of ['Bash', 'PowerShell']) {
      const { stdout } = run(c, tool);
      // Key names only: the output also holds the repo's path, which may
      // contain any word.
      assert.doesNotMatch(stdout, /permissionDecision|"[^"]*decision[^"]*":|"continue":/i, `${tool}: ${c}`);
    }
  }
});

test('the root is the folder that holds .claude, whatever the input and the environment say', () => {
  assert.equal(existsSync(path.join(ROOT, '.claude', 'hooks', 'verifier-commands.mjs')), true);
  const { stdout } = run('npm test');
  assert.equal(stdout.includes(toForwardSlashes(INPUT_CWD)), false, 'the cwd from the input');
  assert.equal(stdout.includes(toForwardSlashes(ENV.CLAUDE_PROJECT_DIR)), false, 'CLAUDE_PROJECT_DIR');
  assert.equal(stdout.includes('\\'), false, 'no backslash in the output');
});

test('a tool that is not Bash or PowerShell gets no rewrite', () => {
  // Built by hand: run() would turn a missing tool into Bash.
  const withTool = (tool_name, command) =>
    runRaw(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name, tool_input: { command } }));
  for (const tool of ['bash', 'powershell', 'BASH', 'Shell', 'Edit', '', 42, null, ['Bash']]) {
    assertBlocked(withTool(tool, 'npm test'), `tool ${JSON.stringify(tool)}`);
    assertBlocked(withTool(tool, 'node --test .claude/hooks/protect-paths.test.mjs'), `tool ${JSON.stringify(tool)}, node`);
  }
  assertBlocked(runRaw(JSON.stringify({ tool_input: { command: 'npm test' } })), 'no tool_name');
  assertBlocked(runRaw(JSON.stringify({ tool_input: { command: 'npm run test:hooks' } })), 'no tool_name, npm run');
  // Git needs no rewrite, so the tool name is not read for it.
  assertAllowed(runRaw(JSON.stringify({ tool_input: { command: 'git status' } })), 'git with no tool_name');
  assert.equal(atRoot('bash', 'C:/x', 'npm test'), null);
  assert.equal(atRoot(undefined, 'C:/x', 'npm test'), null);
});

test('the two forms', () => {
  assert.equal(atRoot('Bash', 'C:/a b/repo', 'npm test'), "cd 'C:/a b/repo' && npm test");
  assert.equal(
    atRoot('PowerShell', 'C:/a b/repo', 'npm test'),
    "Set-Location -LiteralPath 'C:/a b/repo' -ErrorAction Stop; npm test",
  );
});

test('backslashes in a Windows path become forward slashes', () => {
  assert.equal(toForwardSlashes('C:\\Users\\sample\\repo'), 'C:/Users/sample/repo');
  assert.equal(toForwardSlashes('C:\\a b\\c\\'), 'C:/a b/c/');
  assert.equal(toForwardSlashes('/home/sample/repo'), '/home/sample/repo');
});

// Characters are built from their codes, never typed: a tool that writes
// this file could turn an escape into the real, hidden character.
const CURLY_QUOTE = String.fromCharCode(0x2019);
const CURLY_OPEN_QUOTE = String.fromCharCode(0x2018);
const E_ACUTE = String.fromCharCode(0xe9);
const CYRILLIC_A = String.fromCharCode(0x430);
const NO_BREAK_SPACE = String.fromCharCode(0xa0);

test('a root is refused unless every character is on the short ASCII list', () => {
  for (const good of ['C:/Users/sample/repo', '/home/sample/repo', 'C:/a b/my_repo-2.0', 'D:/x']) {
    assert.equal(rootProblem(good), null, good);
  }
  const bad = [
    '',
    "'",
    "C:/it's/repo",
    "'C:/repo",
    "C:/repo'",
    `C:/it${CURLY_QUOTE}s/repo`,
    `${CURLY_QUOTE}C:/repo`,
    `C:/repo${CURLY_QUOTE}`,
    `C:/${CURLY_OPEN_QUOTE}repo`,
    `C:/caf${E_ACUTE}/repo`,
    `C:/${CYRILLIC_A}/repo`,
    `C:/a${NO_BREAK_SPACE}b/repo`,
    'C:/a\tb/repo',
    'C:/a\nb/repo',
    'C:/repo\n',
    '\nC:/repo',
    'C:/$HOME/repo',
    'C:/a;b',
    'C:/a&b',
    'C:/a|b',
    'C:/a`b',
    'C:/a"b',
    'C:/a(b)',
    'C:\\Users\\sample\\repo',
    'C:/a*b',
    'C:/a%b',
    'C:/a#b',
    'C:/a,b',
    'C:/a=b',
    'C:/a~b',
  ];
  for (const root of bad) {
    assert.match(rootProblem(root) ?? '', /character outside ASCII/, JSON.stringify(root));
  }
  for (const root of [undefined, null, 42, ['C:/repo']]) {
    assert.match(rootProblem(root) ?? '', /not text/, String(root));
  }
});

// A copy of the hook under a folder with the given name, so the hook's own
// place decides the root. Returns the copy's path and the root it should use.
function hookCopyUnder(base, folderName) {
  const root = path.join(base, folderName);
  const hooks = path.join(root, '.claude', 'hooks');
  mkdirSync(hooks, { recursive: true });
  for (const file of ['verifier-commands.mjs', 'verifier-rewrite.mjs']) {
    copyFileSync(path.join(HOOKS_DIR, file), path.join(hooks, file));
  }
  return { hook: path.join(hooks, 'verifier-commands.mjs'), root: toForwardSlashes(root) };
}

test('the root follows the hook file, and a root that cannot be quoted is blocked', () => {
  const base = mkdtempSync(path.join(tmpdir(), 'ztai-hook-'));
  try {
    assert.equal(rootProblem(toForwardSlashes(base)), null, 'the temp folder itself should be a plain path');

    const plain = hookCopyUnder(base, 'a folder with spaces');
    for (const tool of ['Bash', 'PowerShell']) {
      assertRewritten(run('npm test', tool, {}, plain.hook), tool, 'npm test', `${tool}: spaces`, plain.root);
    }

    const names = ["it's", 'a$HOME', 'a;b', 'a&b', `it${CURLY_QUOTE}s`, `caf${E_ACUTE}`];
    for (const name of names) {
      const { hook } = hookCopyUnder(base, name);
      for (const tool of ['Bash', 'PowerShell']) {
        const result = run('npm test', tool, {}, hook);
        assertBlocked(result, `${tool}: folder ${JSON.stringify(name)}`);
        assert.match(result.stderr, /cannot be quoted safely/);
      }
      // A git command needs no root, so it still passes there.
      assertAllowed(run('git status', 'Bash', {}, hook), `git under ${JSON.stringify(name)}`);
    }
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// A root that does not exist must stop the line, in a real shell. The line
// here is a harmless marker; if the marker prints, the line ran.
const MARKER = 'ZTAI_MARKER_RAN';

// The first shell on the list that runs the form from a folder that exists.
// That run is also the control: it shows the marker is seen when the line
// does run.
function workingShell(tool, candidates, realRoot) {
  for (const [program, ...args] of candidates) {
    const result = spawnSync(program, [...args, atRoot(tool, realRoot, `echo ${MARKER}`)], { encoding: 'utf8' });
    if (result.status === 0 && result.stdout.includes(MARKER)) return [program, ...args];
  }
  return undefined;
}

// CI sets ZTAI_REQUIRE_SHELLS=1 (.github/workflows/ci.yml). There a missing
// shell fails the test: a runner that lost bash or pwsh must not turn the
// run green by skipping.
const SHELLS_REQUIRED = process.env.ZTAI_REQUIRE_SHELLS === '1';

function missingRootStopsTheLine(t, tool, candidates, required = SHELLS_REQUIRED) {
  const base = mkdtempSync(path.join(tmpdir(), 'ztai-root-'));
  try {
    const realRoot = toForwardSlashes(base);
    const shell = workingShell(tool, candidates, realRoot);
    if (shell === undefined) {
      const why = `no ${tool} shell here that runs the form from a real folder`;
      if (required) assert.fail(`${why}, and ZTAI_REQUIRE_SHELLS is set`);
      t.skip(why);
      return;
    }
    const [program, ...args] = shell;
    const missing = `${realRoot}/no-such-folder`;
    assert.equal(existsSync(missing), false);
    const result = spawnSync(program, [...args, atRoot(tool, missing, `echo ${MARKER}`)], { encoding: 'utf8' });
    assert.equal(result.stdout.includes(MARKER), false, `the line ran after a failed change of folder: ${result.stdout}`);
    assert.notEqual(result.status, 0, 'the shell should report the failure');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

// On Windows, Git's bash comes first: the bash in System32 is WSL, which
// does not know a C:/ path.
const BASH_CANDIDATES = [
  ...(process.platform === 'win32' && process.env.ProgramFiles
    ? [[path.join(process.env.ProgramFiles, 'Git', 'bin', 'bash.exe'), '-c']]
    : []),
  ['bash', '-c'],
];
const POWERSHELL_CANDIDATES = [
  ['powershell', '-NoProfile', '-NonInteractive', '-Command'],
  ['pwsh', '-NoProfile', '-NonInteractive', '-Command'],
];

test('Bash: a root that does not exist stops the line', (t) => {
  missingRootStopsTheLine(t, 'Bash', BASH_CANDIDATES);
});

test('PowerShell: a root that does not exist stops the line', (t) => {
  missingRootStopsTheLine(t, 'PowerShell', POWERSHELL_CANDIDATES);
});

test('with no shell, the missing-root test skips, or fails where shells are required', () => {
  const noShell = [['ztai-no-such-shell', '-c']];
  for (const tool of ['Bash', 'PowerShell']) {
    const skipped = [];
    missingRootStopsTheLine({ skip: (why) => skipped.push(why) }, tool, noShell, false);
    assert.equal(skipped.length, 1, `${tool}: skipped once`);
    assert.match(skipped[0], /no (Bash|PowerShell) shell here/);

    const never = { skip: () => assert.fail('a required shell must not be skipped') };
    assert.throws(
      () => missingRootStopsTheLine(never, tool, noShell, true),
      /ZTAI_REQUIRE_SHELLS is set/,
      `${tool}: required`,
    );
  }
});

// Everything else.

blocked('git commands that change the repo', [
  'git add -A',
  'git add .',
  'git commit -m x',
  'git commit',
  'git switch main',
  'git switch -c x',
  'git restore README.md',
  'git checkout -- README.md',
  'git stash',
  'git push',
  'git push origin main',
  'git reset --hard',
  'git clean -fd',
  'git rm README.md',
  'git merge main',
  'git rebase main',
  'git tag v1',
  'git branch -D x',
  'git config core.hooksPath .githooks',
  'git apply x.patch',
  'git fetch',
  'git pull',
  'git show HEAD',
  'git',
]);

blocked('git options before the subcommand', [
  'git -C . push origin main',
  'git -C . status',
  'git -c core.fsmonitor=x status',
  'git -c alias.status=push status',
  'git --no-pager log',
  'git --git-dir=.git diff',
]);

blocked('near misses on the git subcommand', [
  'git statusx',
  'git diff-files',
  'git difftool',
  'git log-x',
  'git logs',
  'gitk',
  'git.exe status',
  'Git status',
  'GIT DIFF',
  'git Status',
]);

blocked('git options that write a file or run a program', [
  'git diff --output=out.txt',
  'git log --output=out.txt',
  'git diff --output out.txt',
  'git diff --outp=out.txt',
  'git diff --ou=out.txt',
  'git log -p --OUTPUT=out.txt',
  'git diff --ext-diff',
  'git diff --ext',
  'git log -p --ext-diff',
  'git diff --textconv',
  'git diff --textc',
]);

blocked('git diff as a file reader', [
  'git diff --no-index a b',
  'git diff --no-ind a b',
  'git diff /dev/null README.md',
  'git diff /c/Users/sample/other/notes.md README.md',
  'git diff C:/Users/sample/other/notes.md README.md',
  'git diff c:/x README.md',
  'git diff ../other/notes.md README.md',
  'git diff engine/../../other/x README.md',
  'git diff -- ..',
  'git diff -- :/../other/notes.md',
  'git diff -- :/engine/../../other/x',
  'git diff ~/notes.md README.md',
  'git log -- /etc/passwd',
]);

blocked('env and key files as git arguments', [
  'git diff -- .env',
  'git diff HEAD -- engine/.env',
  'git diff -- .env.local',
  'git diff -- apps/req/.env.production',
  'git log -p -- .env',
  'git diff HEAD:.env',
  'git diff -- :/.env',
  'git diff main...HEAD -- :/engine/.env.local',
  'git log -p -- :/certs/server.pem',
  'git diff HEAD:engine/.env.local',
  'git diff -- .ENV',
  'git diff -- certs/server.pem',
  'git diff -- signing.key',
  'git diff -- cert.pfx',
  'git diff -- cert.P12',
  'git log --follow -- engine/tls.key',
  'git diff -Oengine/.env',
  'git diff --orderfile=.env',
]);
allowed('near misses on secret names', [
  'git diff -- :/.envrc',
  'git diff -- :/engine/src/env.ts',
  'git diff -- :/docs/keys.md',
  'git diff -- :/engine/src/key.ts',
  'git diff -- :/pem/readme.md',
]);

blocked('npm commands off the list', [
  'npm',
  'npm install',
  'npm i',
  'npm ci',
  'npm run',
  'npm run build',
  'npm run typecheck --fix',
  'npm run lint -- --fix',
  'npm run lint --fix',
  'npm test -- --watch',
  'npm test --watch',
  'npm run test -- --update',
  'npm run test:hooks extra',
  'npm run testing/../x',
  'npm run pretest',
  'npm run Test',
  'npm exec x',
  'npm exec test',
  'npm install test',
  'npm x test:hooks',
  'npm publish',
  'npx eslint .',
  'NPM test',
  'npm.cmd test',
]);

blocked('node commands off the list', [
  'node',
  'node --test',
  'node --test .claude/hooks/',
  'node --test .claude/hooks/protect-paths.test.mjs --watch',
  'node --test .claude/hooks/verifier-commands.test.mjs --watch',
  'node --test .claude/hooks/verifier-commands.mjs',
  'node --test .claude/hooks/verifier-commands.test.mjs .claude/hooks/other.test.mjs',
  'node --test ./.claude/hooks/verifier-commands.test.mjs',
  'node --test .claude/hooks/hook-registration.test.mjs --watch',
  'node --test .claude/hooks/hook-registration.test.mjs .claude/hooks/other.test.mjs',
  'node --test ./.claude/hooks/hook-registration.test.mjs',
  'node --test .claude/hooks/hook-registration.mjs',
  'node --test .claude/hooks/hook-registration.test.mjsx',
  'node --test .claude/hooks/hook-registrations.test.mjs',
  'node --test engine/test/smoke.test.ts',
  'node .claude/hooks/protect-paths.test.mjs',
  'node -e x',
  'node --eval=x',
  'node script.mjs',
  'node --test ./.claude/hooks/protect-paths.test.mjs',
  'Node --test .claude/hooks/protect-paths.test.mjs',
]);

blocked('other programs', [
  'ls',
  'cat README.md',
  'echo hi',
  'rm -rf .',
  'gh pr merge 2',
  'gh pr view 2',
  'curl example.com',
  'bash',
  'sh -c x',
  'pwsh',
  'powershell',
  'Get-Content README.md',
  'Remove-Item README.md',
  'Set-Content x y',
  'cd engine',
  'gitleaks git',
  'env',
]);

blocked('chaining and pipes', [
  'git status; git add -A',
  'git status;git add -A',
  'git status && git commit -m x',
  'git status || git push',
  'git status & git push',
  'git diff | tee out.txt',
  'git log | Out-File out.txt',
  'npm test; rm -rf .',
  'npm test && git push',
]);

blocked('redirects', [
  'git diff > out.txt',
  'git diff >out.txt',
  'git diff >> out.txt',
  'git status 2> out.txt',
  'git log < in.txt',
  'git diff 2>&1',
]);

blocked('substitution, variables and grouping', [
  'git diff $(git add -A)',
  'git diff `git add -A`',
  'git log $HOME',
  'git log $env:USERPROFILE',
  'git log ${x}',
  'git status (x)',
  'git status {x}',
  'git status @args',
  'git log HEAD@{1}',
  'git status %x%',
  'git status !x',
  'git status #x',
]);

blocked('quotes, escapes and globs', [
  'git "status"',
  "git 'status'",
  "git status 'x'",
  'git log --format="%H"',
  'git\\ status',
  'git status x\\y',
  'git diff -- *.ts',
  'git diff -- src/?.ts',
  'git diff -- [a]',
  'git status,x',
  'git status x,y',
  'git status "x"',
  'git diff "--output=out.txt"',
]);

blocked('more than one line', [
  'git status\ngit add -A',
  'git status\r\ngit add -A',
  'git status\rgit add -A',
  'npm test\n',
  'npm test\r',
  '\rgit status',
  '\ngit status',
]);

blocked('odd whitespace and hidden characters', [
  'git\u00a0status',
  'git status\u200b',
  'git\u2028status',
  'git status\u0000',
  'git\vstatus',
  'git\fstatus',
]);

test('the message lists what is allowed', () => {
  const result = run('git add -A');
  assert.match(result.stderr, /"git add -A" is not on the verifier's list/);
  assert.match(result.stderr, /npm run typecheck/);
  assert.match(result.stderr, /git status, git diff, git log/);
});

test('the message names the refused argument and why', () => {
  assert.match(run('git diff --output=out.txt').stderr, /git argument "--output=out\.txt" is refused: it writes the output to a file/);
  assert.match(run('git diff -- .env').stderr, /git argument "\.env" is refused: it names an env or key file/);
  assert.match(run('git status; git add -A').stderr, /"status;" has a character outside/);
  assert.match(run('npm test\r').stderr, /spans more than one line/);
  assert.match(run('').stderr, /has no tool_input\.command/);
  assert.match(run('   ').stderr, /has no tool_input\.command/);
});

// Default deny.

test('fails closed on input it cannot use', () => {
  assertBlocked(runRaw(''), 'empty stdin');
  assertBlocked(runRaw('not json'), 'invalid JSON');
  assertBlocked(runRaw('null'), 'JSON null');
  assertBlocked(runRaw('"git status"'), 'JSON string');
  assertBlocked(runRaw(JSON.stringify({})), 'no tool_input');
  assertBlocked(runRaw(JSON.stringify({ tool_input: {} })), 'no command');
  assertBlocked(runRaw(JSON.stringify({ tool_input: { command: '' } })), 'empty command');
  assertBlocked(runRaw(JSON.stringify({ tool_input: { command: '   ' } })), 'blank command');
  assertBlocked(runRaw(JSON.stringify({ tool_input: { command: 42 } })), 'non-string command');
  assertBlocked(runRaw(JSON.stringify({ tool_input: { command: ['git', 'status'] } })), 'array command');
  assertBlocked(runRaw(JSON.stringify({ tool_input: { file_path: 'README.md' } })), 'a file tool input');
});
