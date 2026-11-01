// Database tests can't skip. Runs in npm test, with no database. Scenario:
// "Database tests can't skip" (intent/m1-database.md). Threat model row B13.
//
// npm run test:db runs here with the URL set to empty. Node keeps a value the
// environment already holds, even an empty one, so an .env file can't fill it
// in (seen in the M1-5 spike, on Windows; CI is the run on Linux).
// https://nodejs.org/api/cli.html#--env-filefile

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const ENGINE = join(import.meta.dirname, '..', '..', '..');
const ROOT = join(ENGINE, '..');

function scriptsIn(folder: string): Record<string, string> {
  return (JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;
}

const SCRIPTS = scriptsIn(ENGINE);

// From the repo root, the command CI, the README and CLAUDE.md all give.
function runTestDb(): { status: number | null; output: string } {
  const env: Record<string, string | undefined> = { ...process.env, ADMIN_DATABASE_URL: '', NO_COLOR: '1' };
  // A run inside a test run would otherwise take the outer run's reporter.
  delete env.NODE_TEST_CONTEXT;
  delete env.FORCE_COLOR;
  const result = spawnSync('npm run test:db', { cwd: ROOT, encoding: 'utf8', env, shell: true, timeout: 60_000 });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

test('with the URL missing, npm run test:db fails, says why, and skips nothing', () => {
  const { status, output } = runTestDb();
  assert.notEqual(status, 0, 'npm run test:db should fail');
  assert.notEqual(status, null, 'npm run test:db should end by itself, not by the time limit');
  assert.ok(output.includes('ADMIN_DATABASE_URL is missing.'), 'the output should name the missing URL');
  const skipped = /^. skipped (\d+)$/m.exec(output);
  assert.equal(skipped?.[1], '0', 'the summary should say nothing was skipped');
  const failed = /^. fail (\d+)$/m.exec(output);
  assert.ok(Number(failed?.[1]) > 0, 'the summary should count a failure');
});

test('the root scripts run the engine\'s, and nothing else', () => {
  const root = scriptsIn(ROOT);
  for (const name of ['test:db', 'db:roles', 'db:migrate']) {
    assert.equal(root[name], `npm run ${name} --workspace engine`, name);
  }
});

test('npm test stays database-free: its files don\'t reach test/db', () => {
  assert.equal(SCRIPTS.test, 'node --test "test/unit/**/*.test.ts" test/smoke.test.ts');
});

test('test:db runs the database tests, and loads .env only if it is there', () => {
  assert.equal(SCRIPTS['test:db'], 'node --env-file-if-exists=../.env --test --test-reporter=spec "test/db/**/*.test.ts"');
});
