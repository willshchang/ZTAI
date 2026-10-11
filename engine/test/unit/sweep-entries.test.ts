// The mutation list must keep matching the code. Each entry's "find" text
// has to occur exactly once in its file, or the sweep would change nothing
// (stale) or change a place nobody chose (ambiguous). This runs in npm
// test, so a stale entry shows up the day the code changes, without anyone
// running the sweep.
//
// The sweep leaves this file out of its copy: once a mutation has replaced
// an entry's "find" text, this test would fail for every mutation.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { applyMutation, occurrences } from '../../sweep/apply.ts';
import { EXTRA_FILES, isSweepable } from '../../sweep/judge.ts';
import { MUTATIONS } from '../../sweep/mutations.ts';

const ROOT = join(import.meta.dirname, '..', '..', '..');

test('the list is not empty and every id is used once', () => {
  assert.ok(MUTATIONS.length >= 200);
  const ids = MUTATIONS.map((mutation) => mutation.id);
  const repeated = ids.filter((id, index) => ids.indexOf(id) !== index);
  assert.deepEqual(repeated, []);
  for (const id of ids) assert.match(id, /^[A-Z]\d+[a-z]?$/);
});

test('every entry names a file under engine/ or one of the named extra files', () => {
  // The sweep only copies those into its working copy. An entry for any
  // other file would be applied to nothing.
  for (const { id, file } of MUTATIONS) {
    assert.equal(file.includes('..'), false, `${id}: ${file}`);
    assert.equal(file.includes('\\'), false, `${id}: ${file}`);
    assert.ok(isSweepable(file), `${id}: ${file} is not under engine/ or in EXTRA_FILES`);
    assert.ok(existsSync(join(ROOT, file)), `${id}: ${file} does not exist`);
  }
  for (const file of EXTRA_FILES) {
    assert.ok(existsSync(join(ROOT, file)), `${file} is in EXTRA_FILES and does not exist`);
  }
});

test('an entry is checked against the tests that cover its file', () => {
  for (const { id, file, suite } of MUTATIONS) {
    const expected = file.startsWith('.githooks/') ? 'hooks' : 'engine';
    assert.equal(suite ?? 'engine', expected, `${id}: ${file}`);
  }
});

test("every entry's find text occurs exactly once in its file", () => {
  const texts = new Map<string, string>();
  const problems: string[] = [];
  for (const { id, file, find } of MUTATIONS) {
    let text = texts.get(file);
    if (text === undefined) {
      text = readFileSync(join(ROOT, file), 'utf8');
      texts.set(file, text);
    }
    const found = occurrences(text, find);
    if (found !== 1) problems.push(`${id}: occurs ${found} times in ${file}`);
  }
  assert.deepEqual(problems, []);
});

test('every entry changes something and says what it breaks', () => {
  for (const { id, find, replace, what } of MUTATIONS) {
    assert.notEqual(find, replace, id);
    assert.ok(find.length > 0, id);
    assert.ok(what.trim().length > 5, id);
  }
});

test('a mutation is applied only when its text occurs exactly once', () => {
  assert.deepEqual(applyMutation('a b c', 'b', 'x'), { ok: true, text: 'a x c' });
  assert.deepEqual(applyMutation('a b c', 'z', 'x'), { ok: false, found: 0 });
  assert.deepEqual(applyMutation('a b b', 'b', 'x'), { ok: false, found: 2 });
  assert.deepEqual(applyMutation('a b c', '', 'x'), { ok: false, found: 0 });
  // Removing text is a change too.
  assert.deepEqual(applyMutation('one\ntwo\n', 'two\n', ''), { ok: true, text: 'one\n' });
});

test('the replacement is put in as plain text', () => {
  // String.replace would read these as "the match" and "group 1".
  assert.deepEqual(applyMutation('a b c', 'b', '$&$&'), { ok: true, text: 'a $&$& c' });
  assert.deepEqual(applyMutation('a b c', 'b', '$1'), { ok: true, text: 'a $1 c' });
  assert.equal(occurrences('a.b.c', '.'), 2);
  assert.equal(occurrences('aaa', 'aa'), 1);
});
