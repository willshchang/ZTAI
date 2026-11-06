// What may sit in engine/migrations (ADR 0004, ADR 0009): plain .sql files with
// a number and a name, and no way back. A .sql file with no Down section can't
// run backwards, so forward only is held by refusing the section.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const FOLDER = join(import.meta.dirname, '..', '..', '..', 'migrations');

const FILE_NAME = /^\d{4}_[a-z0-9_]+\.sql$/;
// The tool's own pattern for the section (dist/legacy/sqlMigration.js, 9.0.0).
const DOWN_SECTION = /^\s*--[\s-]*down\s+migration/im;

function problems(files: ReadonlyArray<readonly [string, string]>): string[] {
  const found: string[] = [];
  // Two files with one number leave their order to the file names (registry
  // #26 P-40).
  const numbers = new Map<string, string>();
  for (const [name, text] of files) {
    if (name === '.gitkeep') continue;
    if (!FILE_NAME.test(name)) found.push(`${name}: not a file name this folder takes`);
    if (DOWN_SECTION.test(text)) found.push(`${name}: has a Down section`);
    const number = name.slice(0, 4);
    const first = numbers.get(number);
    if (first !== undefined) found.push(`${name}: has the number of ${first}`);
    else numbers.set(number, name);
  }
  return found;
}

test('the folder holds only numbered .sql files, none with a Down section', () => {
  const entries = readdirSync(FOLDER, { withFileTypes: true });
  for (const entry of entries) assert.ok(entry.isFile(), `${entry.name} should be a file`);
  const files = entries.map((entry) => [entry.name, readFileSync(join(FOLDER, entry.name), 'utf8')] as const);
  assert.ok(files.some(([name]) => name === '.gitkeep'), 'git keeps no empty folder, so .gitkeep stays');
  assert.deepEqual(problems(files), []);
});

test('a file name outside the rule is found', () => {
  for (const name of ['1_a.sql', '0001_a.js', '0001_a.SQL', '0001-a.sql', '0001_A.sql', 'README.md', '0001_.sql', 'x0001_a.sql', '0001_a.sql.bak']) {
    assert.deepEqual(problems([[name, 'SELECT 1;']]), [`${name}: not a file name this folder takes`], name);
  }
  assert.deepEqual(problems([['0001_a.sql', 'SELECT 1;'], ['0012_b_c2.sql', 'SELECT 1;'], ['.gitkeep', '']]), []);
});

test('a number used twice is found', () => {
  assert.deepEqual(problems([['0001_a.sql', 'SELECT 1;'], ['0001_b.sql', 'SELECT 1;']]), ['0001_b.sql: has the number of 0001_a.sql']);
  assert.deepEqual(problems([['0001_a.sql', 'SELECT 1;'], ['0002_a.sql', 'SELECT 1;']]), []);
});

test('a Down section is found, in each form the tool reads', () => {
  for (const line of ['-- Down Migration', '-- down migration', '--Down Migration', '  -- Down  Migration', '--- down migration']) {
    assert.deepEqual(problems([['0001_a.sql', `-- Up Migration\nSELECT 1;\n${line}\nSELECT 2;\n`]]), ['0001_a.sql: has a Down section'], line);
  }
  assert.deepEqual(problems([['0001_a.sql', '-- Up Migration\nSELECT 1; -- not down migration\n']]), []);
});
