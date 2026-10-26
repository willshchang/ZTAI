// The lint rules that keep policy pure (eslint.config.mjs). They look at
// how a name is used, not at text: a word in a comment or in a message for
// a person is fine, and an alias such as `const p = process` is caught.
// The text scan in purity.test.ts is the second net.
// https://eslint.org/docs/latest/rules/no-restricted-globals
// https://eslint.org/docs/latest/integrate/nodejs-api

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';

import { ESLint } from 'eslint';

const ROOT = join(import.meta.dirname, '..', '..', '..', '..');
const eslint = new ESLint({ cwd: ROOT });

// The rule ids ESLint reports for this code, as if it were the named file.
async function rulesFor(code: string, file: string): Promise<string[]> {
  const [result] = await eslint.lintText(`${code}\n`, { filePath: join(ROOT, file) });
  assert.ok(result !== undefined);
  return result.messages
    .map((message) => message.ruleId ?? 'parse error')
    .filter((rule) => !rule.startsWith('@typescript-eslint/') && rule !== 'no-unused-vars');
}

const POLICY = 'engine/src/policy/example.ts';
const DIRECTORY = 'engine/src/directory/example.ts';
// The two files outside the two folders that policy or the directory
// imports a value from.
const CANONICAL = 'engine/src/canonical/canonical.ts';
const NAME_RULES = 'engine/src/name-rules/name-rules.ts';

const BANNED: readonly (readonly [string, string])[] = [
  ['export const a = process.env.X;', 'no-restricted-globals'],
  ['const p = process; export const a = p;', 'no-restricted-globals'],
  ['const { env } = process; export const a = env;', 'no-restricted-globals'],
  ['export const a = process?.env;', 'no-restricted-globals'],
  ['export const a = globalThis;', 'no-restricted-globals'],
  ['export const a = global;', 'no-restricted-globals'],
  ['export const a = new XMLHttpRequest();', 'no-restricted-globals'],
  ["export const a = new WebSocket('wss://example.test');", 'no-restricted-globals'],
  ['export const a = await Promise.resolve(1);', 'no-restricted-syntax'],
  ['export const a = Date.now();', 'no-restricted-globals'],
  ['export const a = new Date();', 'no-restricted-globals'],
  ["export const a = fetch('https://example.test');", 'no-restricted-globals'],
  ['export const a = performance.now();', 'no-restricted-globals'],
  ['export const a = crypto.randomUUID();', 'no-restricted-globals'],
  ['setTimeout(() => undefined, 1);', 'no-restricted-globals'],
  ['setInterval(() => undefined, 1);', 'no-restricted-globals'],
  ['setImmediate(() => undefined);', 'no-restricted-globals'],
  ['queueMicrotask(() => undefined);', 'no-restricted-globals'],
  ["export const a = require('node:fs');", 'no-restricted-globals'],
  ["console.log('x');", 'no-restricted-globals'],
  ['const c = console; c.warn(1);', 'no-restricted-globals'],
  ['export const a = new Intl.DateTimeFormat().format();', 'no-restricted-globals'],
  ['export const a = Promise.resolve(1).then(() => 2);', 'no-restricted-globals'],
  ['export const a = new Promise(() => undefined);', 'no-restricted-globals'],
  ["export const a = (() => 0).constructor('return this')();", 'no-restricted-syntax'],
  ["export const a = (() => 0)['constructor']('return this')();", 'no-restricted-syntax'],
  ['export const a = import.meta.url;', 'no-restricted-syntax'],
  ['export const a = import.meta.dirname;', 'no-restricted-syntax'],
  ['export const a = Temporal.Now.instant();', 'no-restricted-globals'],
  ['const t = Temporal; export const a = t.Now;', 'no-restricted-globals'],
  ['export const a = AbortSignal.timeout(1);', 'no-restricted-globals'],
  ['export const a = Math.random();', 'no-restricted-properties'],
  ["export const a = eval('1');", 'no-eval'],
  ["export const a = new Function('return 1');", 'no-new-func'],
  ["export const a = () => import('../name-rules/name-rules.ts');", 'no-restricted-syntax'],
  ['export async function a(): Promise<number> { return 1; }', 'no-restricted-syntax'],
  ['export const a = async (): Promise<number> => 1;', 'no-restricted-syntax'],
];

test('each impure use is an error in the policy folder and the directory folder', async () => {
  for (const [code, rule] of BANNED) {
    for (const file of [POLICY, DIRECTORY, CANONICAL, NAME_RULES]) {
      const rules = await rulesFor(code, file);
      assert.ok(rules.includes(rule), `${file}: ${code} gave [${rules.join(', ')}]`);
    }
  }
});

test('the words alone are fine: in a comment, a message or a name', async () => {
  const code = [
    '// process the request, update the date, fetch nothing, evaluate it',
    'export const notice = "We could not process this request on that date";',
    'export const processed = 1;',
    'export const updated = { process: 1, Date: 2 };',
    'export function evaluate(crypto: number): number {',
    '  return crypto + Math.max(1, 2);',
    '}',
    '// a promise kept, a console table, an international call, import meta',
    'export class Kind {',
    '  readonly name: string;',
    '  constructor(name: string) {',
    '    this.name = name;',
    '  }',
    '}',
    'export const words = { console: 1, Intl: 2, Promise: 3, constructor: 4 };',
    '// a temporal order, an aborted signal',
    'export const more = { Temporal: 1, AbortSignal: 2 };',
  ].join('\n');
  assert.deepEqual(await rulesFor(code, POLICY), []);
});

test('the rules are scoped: the same code is not an error elsewhere in the engine', async () => {
  for (const file of [
    'engine/src/record/example.ts',
    'engine/src/fingerprint/fingerprint.ts',
    'engine/test/unit/policy/example.test.ts',
  ]) {
    const rules = await rulesFor('export const a = Date.now() + Math.random();', file);
    assert.deepEqual(rules, []);
  }
});

test('the real policy and directory files pass these rules', async () => {
  const results = await eslint.lintFiles([
    'engine/src/policy/**/*.ts',
    'engine/src/directory/**/*.ts',
    CANONICAL,
    NAME_RULES,
  ]);
  assert.ok(results.length >= 10);
  for (const result of results) {
    assert.deepEqual(
      result.messages.map((message) => `${message.ruleId}: ${message.message}`),
      [],
      result.filePath,
    );
  }
});
