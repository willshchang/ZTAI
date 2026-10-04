// Checks for protect-paths.mjs. Run from the repo root:
//   node --test .claude/hooks/protect-paths.test.mjs
//
// Every case spawns the real hook with the JSON Claude Code would send on stdin.
// Sample paths use a made-up user folder.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOOK = fileURLToPath(new URL('./protect-paths.mjs', import.meta.url));
const WIN_ROOT = 'C:\\Users\\sample\\repo';
const POSIX_ROOT = '/home/sample/repo';

function runRaw(stdin, { projectDir } = {}) {
  const env = { ...process.env };
  delete env.CLAUDE_PROJECT_DIR;
  if (projectDir !== undefined) env.CLAUDE_PROJECT_DIR = projectDir;
  return spawnSync(process.execPath, [HOOK], { input: stdin, encoding: 'utf8', env });
}

function run(filePath, { root = WIN_ROOT, tool = 'Edit' } = {}) {
  const stdin = JSON.stringify({
    hook_event_name: 'PreToolUse',
    tool_name: tool,
    cwd: root,
    tool_input: { file_path: filePath },
  });
  return runRaw(stdin, { projectDir: root });
}

function assertBlocked(result, label) {
  assert.equal(result.status, 2, `${label}: expected exit 2, got ${result.status}`);
  assert.match(result.stderr, /^protect-paths hook: blocked/, `${label}: stderr should carry the hook prefix`);
}

function assertAllowed(result, label) {
  assert.equal(result.status, 0, `${label}: expected exit 0, got ${result.status} (${result.stderr.trim()})`);
  assert.equal(result.stderr, '', `${label}: stderr should be empty`);
}

function blocked(name, paths, options) {
  test(`blocks: ${name}`, () => {
    for (const p of paths) assertBlocked(run(p, options), p);
  });
}

function allowed(name, paths, options) {
  test(`allows: ${name}`, () => {
    for (const p of paths) assertAllowed(run(p, options), p);
  });
}

// One group per protected pattern, each with a root-level and a nested path.

blocked('.env', ['.env', 'engine/.env']);
blocked('.env.*', ['.env.local', 'apps/req/.env.example']);
blocked('package-lock.json', ['package-lock.json', 'engine/package-lock.json']);
blocked('npm-shrinkwrap.json', ['npm-shrinkwrap.json', 'engine/npm-shrinkwrap.json']);
blocked('yarn.lock', ['yarn.lock', 'apps/req/yarn.lock']);
blocked('pnpm-lock.yaml', ['pnpm-lock.yaml', 'apps/req/pnpm-lock.yaml']);
blocked('bun.lock', ['bun.lock', 'apps/req/bun.lock']);
blocked('bun.lockb', ['bun.lockb', 'apps/req/bun.lockb']);
blocked('.git folder', [
  '.git/config',
  '.git/hooks/pre-push',
  '.git/info/exclude',
  '.git',
  'engine/.git/HEAD',
]);

allowed('ordinary files', [
  'README.md',
  'CLAUDE.md',
  'engine/src/index.ts',
  'engine/package.json',
  'apps/req/README.md',
  'docs/THREAT_MODEL.md',
  '.claude/settings.json',
]);

allowed('near misses', [
  '.envrc',
  'engine/src/env.ts',
  '.gitignore',
  '.gitattributes',
  '.gitkeep',
  '.github/workflows/ci.yml',
  '.github/dependabot.yml',
  '.githooks/pre-push',
  '.githooks/pre-commit',
  'docs/git/notes.md',
  'vendor/x.git/readme.md',
  'package.json',
  'lockfile.md',
  'docs/package-lock.json.md',
  'yarn.lock.md',
  'engine/bun.lock.ts',
]);

test('blocks the Write tool the same way', () => {
  assertBlocked(run('engine/.env', { tool: 'Write' }), 'Write .env');
  assertBlocked(run('package-lock.json', { tool: 'Write' }), 'Write package-lock.json');
  assertBlocked(run('.git/config', { tool: 'Write' }), 'Write .git/config');
});

test('the message names the path relative to the repo, or in full outside it', () => {
  assert.match(run('C:\\Users\\sample\\repo\\engine\\.env').stderr, /blocked edit to engine\/\.env \(env file/);
  assert.match(run('package-lock.json').stderr, /blocked edit to package-lock\.json \(lock file/);
  assert.match(run('.git/config').stderr, /blocked edit to \.git\/config \(\.git folder/);
  assert.match(run('C:\\Users\\sample\\other\\.env').stderr, /blocked edit to c:\/users\/sample\/other\/\.env \(env file/);
});

// Windows path forms.

blocked('backslash relative paths', [
  'engine\\.env',
  'engine\\package-lock.json',
  '.git\\config',
]);
allowed('backslash relative paths', [
  'engine\\src\\index.ts',
  '.github\\workflows\\ci.yml',
]);

blocked('full drive paths', [
  'C:\\Users\\sample\\repo\\engine\\.env',
  'C:\\Users\\sample\\repo\\package-lock.json',
  'C:\\Users\\sample\\repo\\.git\\config',
]);
allowed('full drive paths', [
  'C:\\Users\\sample\\repo\\README.md',
  'C:\\Users\\sample\\repo\\engine\\src\\index.ts',
]);

blocked('mixed capital letters', [
  'c:\\USERS\\Sample\\Repo\\Engine\\.Env.Local',
  '.ENV',
  'Package-Lock.JSON',
  'Yarn.Lock',
  'PNPM-Lock.YAML',
  'Bun.LockB',
  '.GIT\\Config',
  'c:\\USERS\\Sample\\Repo\\.Git\\HEAD',
]);
allowed('mixed capital letters', [
  'c:\\USERS\\Sample\\Repo\\Engine\\Src\\Index.ts',
  'ReadMe.MD',
  '.GitIgnore',
]);

blocked('mixed separators', [
  'C:\\Users\\sample\\repo/engine\\.env',
  'C:\\Users\\sample\\repo/.git\\config',
]);
allowed('mixed separators', ['C:\\Users\\sample\\repo/engine/src\\index.ts']);

allowed('ordinary paths outside the repo', [
  'C:\\Users\\sample\\other\\notes.md',
  'C:\\Users\\sample\\repo-two\\package.json',
  'D:\\Users\\sample\\repo\\engine\\src\\index.ts',
]);

// Every rule applies everywhere, not only inside the repo.
blocked('protected paths outside the repo', [
  'C:\\Users\\sample\\other\\.env',
  'C:\\Users\\sample\\repo-two\\.env.local',
  'D:\\work\\package-lock.json',
  'C:\\Users\\sample\\other\\yarn.lock',
  'C:\\Users\\sample\\other\\.git\\config',
  'D:\\work\\.git\\hooks\\pre-commit',
  '..\\other\\.env',
  '..\\other\\.git\\config',
  'C:\\Users\\sample\\repo\\..\\other\\.env',
]);

// Git Bash drive form: /c/ is C:\.
blocked('git bash drive paths', [
  '/c/Users/sample/repo/engine/.env',
  '/c/Users/sample/repo/package-lock.json',
  '/C/Users/sample/repo/.git/config',
  '/d/work/.git/config',
]);
allowed('git bash drive paths', [
  '/c/Users/sample/repo/README.md',
  '/c/Users/sample/other/notes.md',
]);
test('a project dir in git bash form matches a drive path', () => {
  const root = '/c/Users/sample/repo';
  const result = run('C:\\Users\\sample\\repo\\engine\\.env', { root });
  assertBlocked(result, 'blocked');
  assert.match(result.stderr, /blocked edit to engine\/\.env /, 'path is shown relative to the repo');
  assertAllowed(run('C:\\Users\\sample\\repo\\README.md', { root }), 'allowed');
});

// Extended-length and device prefixes name the same file.
blocked('\\\\?\\ and \\\\.\\ prefixes', [
  '\\\\?\\C:\\Users\\sample\\repo\\engine\\.env',
  '\\\\?\\C:\\Users\\sample\\repo\\package-lock.json',
  '\\\\.\\C:\\Users\\sample\\repo\\.git\\config',
  '//?/C:/Users/sample/repo/.git/HEAD',
]);
allowed('\\\\?\\ and \\\\.\\ prefixes', [
  '\\\\?\\C:\\Users\\sample\\repo\\README.md',
  '\\\\.\\C:\\Users\\sample\\repo\\engine\\src\\index.ts',
]);

// Windows drops a trailing dot or space, so these would open the real file.
blocked('trailing dot', [
  'package-lock.json.',
  'engine\\package-lock.json.',
  '.env.',
  '.git.\\config',
  'README.md.',
  'C:\\Users\\sample\\other\\notes.md.',
]);
blocked('trailing space', [
  '.env ',
  'engine\\.env ',
  'yarn.lock ',
  '.git \\config',
  'README.md ',
  'C:\\Users\\sample\\other\\notes.md ',
]);

// NTFS streams: "name:stream" opens a stream of "name".
blocked('colon in a segment', [
  '.env::$DATA',
  'engine\\.env::$DATA',
  'C:\\Users\\sample\\repo\\package-lock.json::$DATA',
  '.git::$INDEX_ALLOCATION\\config',
  'README.md:stream',
  'engine\\c:\\readme.md',
  'C:\\Users\\sample\\repo\\d:\\readme.md',
  'C:readme.md',
]);

// 8.3 short names are a second name for a long one.
blocked('8.3 short names', [
  'C:\\Users\\sample\\repo\\PACKAG~1.JSO',
  'C:\\Users\\sample\\repo\\GIT~1\\config',
  'C:\\Users\\sample\\repo\\ENGINE~1\\ENV~1',
  'PNPM-L~1.YAM',
  'README~2.md',
  'C:\\Users\\sample\\other\\NOTES~1.MD',
]);
allowed('a tilde with no digit after it', [
  '~notes.md',
  'docs\\a~b.md',
  'engine\\src\\index.ts~',
  'C:\\Users\\sample\\repo\\~tmp\\x.md',
]);

allowed('dots, spaces and drive letters in harmless places', [
  'docs\\my notes.md',
  'my docs\\readme.md',
  'engine\\src\\a.b.c.ts',
  ' leading-space.md',
  'D:\\work\\notes.md',
]);

// "." and ".." segments.

blocked('dot segments', [
  'engine\\src\\..\\.env',
  'engine/./package-lock.json',
  'docs/../.git/config',
  './.git/config',
  'C:\\Users\\sample\\repo\\docs\\..\\engine\\.env',
  'C:\\Users\\sample\\other\\..\\repo\\.git\\config',
]);
allowed('dot segments', [
  '.git/../README.md',
  'engine/../README.md',
  '..\\other\\notes.md',
  'C:\\Users\\sample\\repo\\..\\other\\notes.md',
]);

// POSIX roots, as on a Linux runner.

blocked('posix root', [
  '/home/sample/repo/engine/.env',
  '/home/sample/repo/package-lock.json',
  '/home/sample/repo/.git/config',
  '.git/config',
  '/home/sample/other/.env',
  '/home/sample/other/.git/HEAD',
  '/home/sample/repo/README.md.',
], { root: POSIX_ROOT });
allowed('posix root', [
  '/home/sample/repo/README.md',
  '/home/sample/repo/.github/workflows/ci.yml',
  '/home/sample/other/notes.md',
], { root: POSIX_ROOT });

test('a trailing slash on the project dir changes nothing', () => {
  const root = 'C:\\Users\\sample\\repo\\';
  const result = run('C:\\Users\\sample\\repo\\engine\\.env', { root });
  assertBlocked(result, 'blocked');
  assert.match(result.stderr, /blocked edit to engine\/\.env /, 'path is shown relative to the repo');
  assertBlocked(run('.git\\config', { root }), 'blocked relative');
  assertAllowed(run('C:\\Users\\sample\\repo\\README.md', { root }), 'allowed');
});

// Project directory lookup.

test('falls back to cwd when CLAUDE_PROJECT_DIR is not set', () => {
  const stdin = (p) => JSON.stringify({ cwd: WIN_ROOT, tool_input: { file_path: p } });
  assertBlocked(runRaw(stdin('C:\\Users\\sample\\repo\\engine\\.env')), 'blocked');
  assertBlocked(runRaw(stdin('..\\other\\.git\\config')), 'blocked relative');
  assertAllowed(runRaw(stdin('C:\\Users\\sample\\repo\\README.md')), 'allowed');
});

// Default deny.

test('fails closed on input it cannot use', () => {
  assertBlocked(runRaw('', { projectDir: WIN_ROOT }), 'empty stdin');
  assertBlocked(runRaw('not json', { projectDir: WIN_ROOT }), 'invalid JSON');
  assertBlocked(runRaw('null', { projectDir: WIN_ROOT }), 'JSON null');
  assertBlocked(runRaw(JSON.stringify({ tool_input: {} }), { projectDir: WIN_ROOT }), 'no file_path');
  assertBlocked(runRaw(JSON.stringify({ tool_input: { file_path: '' } }), { projectDir: WIN_ROOT }), 'empty file_path');
  assertBlocked(runRaw(JSON.stringify({ tool_input: { file_path: 42 } }), { projectDir: WIN_ROOT }), 'non-string file_path');
  assertBlocked(runRaw(JSON.stringify({ tool_input: { file_path: 'README.md' } })), 'no project dir');
});
