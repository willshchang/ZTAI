// Checks for verifier-commands.mjs. Run from the repo root:
//   node --test .claude/hooks/verifier-commands.test.mjs
//
// Every case spawns the real hook with the JSON Claude Code would send on stdin.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOOK = fileURLToPath(new URL('./verifier-commands.mjs', import.meta.url));

function runRaw(stdin) {
  return spawnSync(process.execPath, [HOOK], { input: stdin, encoding: 'utf8' });
}

function run(command, tool = 'Bash') {
  return runRaw(JSON.stringify({
    hook_event_name: 'PreToolUse',
    tool_name: tool,
    cwd: 'C:\\Users\\sample\\repo',
    tool_input: { command, description: 'sample' },
  }));
}

function assertBlocked(result, label) {
  assert.equal(result.status, 2, `${label}: expected exit 2, got ${result.status}`);
  assert.match(result.stderr, /^verifier-commands hook: blocked/, `${label}: stderr should carry the hook prefix`);
}

function assertAllowed(result, label) {
  assert.equal(result.status, 0, `${label}: expected exit 0, got ${result.status} (${result.stderr.trim()})`);
  assert.equal(result.stderr, '', `${label}: stderr should be empty`);
}

function blocked(name, commands) {
  test(`blocks: ${name}`, () => {
    for (const c of commands) {
      assertBlocked(run(c, 'Bash'), `Bash: ${c}`);
      assertBlocked(run(c, 'PowerShell'), `PowerShell: ${c}`);
    }
  });
}

function allowed(name, commands) {
  test(`allows: ${name}`, () => {
    for (const c of commands) {
      assertAllowed(run(c, 'Bash'), `Bash: ${c}`);
      assertAllowed(run(c, 'PowerShell'), `PowerShell: ${c}`);
    }
  });
}

// The list.

allowed('the path hook test', ['node --test .claude/hooks/protect-paths.test.mjs']);
allowed('the verifier hook test', ['node --test .claude/hooks/verifier-commands.test.mjs']);
allowed('the hook registration test', ['node --test .claude/hooks/hook-registration.test.mjs']);
allowed('npm test', ['npm test']);
allowed('npm run typecheck', ['npm run typecheck']);
allowed('npm run lint', ['npm run lint']);
allowed('npm run test*', ['npm run test', 'npm run test:hooks', 'npm run test-engine', 'npm run test_all']);
allowed('git status', ['git status', 'git status --short', 'git status -sb', 'git status --porcelain=v1']);
allowed('git diff', [
  'git diff',
  'git diff main...HEAD',
  'git diff --stat main...HEAD',
  'git diff --cached',
  'git diff HEAD~1 HEAD^ -- engine/src/index.ts',
  'git diff main...HEAD -- .claude/hooks/protect-paths.mjs',
  'git diff -U0 --name-only',
  'git diff --exit-code',
  'git diff --text',
]);
allowed('git log', [
  'git log',
  'git log main..HEAD --oneline',
  'git log -5 --stat',
  'git log -p -- docs/THREAT_MODEL.md',
  'git log --pretty=oneline --no-merges',
]);
allowed('extra spaces and tabs between words', ['  git   status  ', 'git\tdiff\t--stat', 'npm  test']);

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
  'git diff -- .envrc',
  'git diff -- engine/src/env.ts',
  'git diff -- docs/keys.md',
  'git diff -- engine/src/key.ts',
  'git diff -- pem/readme.md',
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
