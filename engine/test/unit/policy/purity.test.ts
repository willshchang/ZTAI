// A tripwire, not proof of purity. Policy must be a pure function: no
// clock, no random numbers, no network, no model (ADR 0003, threat model
// E8). This scan fails on the plain ways such a thing gets in. It can be
// written around on purpose; review and the property tests carry the rest.
//
// It reads every .ts file under engine/src/policy and engine/src/directory
// and reports each line that holds a banned word or an import that leaves
// the two folders for anything but types.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';

import { MESSAGES, NOTICES, TIER_NOTICES } from '../../../src/policy/base.ts';

const SRC = join(import.meta.dirname, '..', '..', '..', 'src');
const PURE_FOLDERS = ['policy', 'directory'];

// Matched on word boundaries, so "update" does not trip on Date and
// "evaluate" does not trip on eval. Comments are scanned too.
const BANNED: readonly (readonly [string, RegExp])[] = [
  ['Date', /\bDate\b/],
  ['Math.random', /\bMath\s*\.\s*random\b/],
  ['process', /\bprocess\b/],
  ['fetch', /\bfetch\b/],
  ['await', /\bawait\b/],
  ['async', /\basync\b/],
  ['eval', /\beval\b/],
  ['new Function', /\bnew\s+Function\b/],
  ['globalThis', /\bglobalThis\b/],
  ['performance', /\bperformance\b/],
  ['crypto', /\bcrypto\b/],
  ['setTimeout', /\bsetTimeout\b/],
  ['setInterval', /\bsetInterval\b/],
  ['require(', /\brequire\s*\(/],
  ['import(', /\bimport\s*\(/],
  // Five ways in that a review of this scan found it missed: output, a
  // clock behind Intl, asynchronous work with no keyword, code built from
  // text through a function's constructor, and import.meta.
  ['console', /\bconsole\b/],
  ['Intl', /\bIntl\b/],
  ['Promise', /\bPromise\b/],
  ['.constructor', /\.\s*constructor\b|\[\s*['"`]constructor['"`]\s*\]/],
  ['import.meta', /\bimport\s*\.\s*meta\b/],
  // Two more clocks: Temporal.Now, and a timer behind AbortSignal.timeout.
  ['Temporal', /\bTemporal\b/],
  ['AbortSignal', /\bAbortSignal\b/],
  // Module level holds const only, so no file can keep a value that changes
  // from one decision to the next. (A const object can still be changed
  // from inside; property P8 is the tripwire for that.)
  ['module-level let or var', /^(?:export\s+)?(?:let|var)\b/],
];

// The two files outside the two folders that policy or the directory may
// import a value from: canonical JSON and the name rules, which are pure
// themselves. Each is scanned with the same word list and must import
// nothing at all, so the exceptions can't go stale.
const PURE_FILES = ['canonical/canonical.ts', 'name-rules/name-rules.ts'];

// Matched against the whole file, not line by line, so an import wrapped
// over several lines is seen. Group 1 is what sits between the keyword and
// "from"; group 2 is the path.
const IMPORT_FROM = /^[ \t]*(?:import|export)\b([^'";]*?)\bfrom\s*['"]([^'"]+)['"]/gm;
const BARE_IMPORT = /^[ \t]*import\s*()['"]([^'"]+)['"]/gm;

// Returns "file:line word" for each finding, sorted.
function scan(
  src: string,
  folders: readonly string[],
  files: readonly string[] = [],
): string[] {
  const found: string[] = [];
  const pure = folders.map((folder) => resolve(src, folder) + sep);
  const allowed = files.map((file) => resolve(src, file));
  const scanFile = (file: string, importsAllowed: boolean): void => {
    const name = relative(src, file).replaceAll('\\', '/');
    const text = readFileSync(file, 'utf8');
    text.split('\n').forEach((line, index) => {
      for (const [word, pattern] of BANNED) {
        if (pattern.test(line)) found.push(`${name}:${index + 1} ${word}`);
      }
    });
    const imports = [...text.matchAll(IMPORT_FROM), ...text.matchAll(BARE_IMPORT)];
    for (const match of imports) {
      // The line the statement starts on.
      const where = `${name}:${text.slice(0, match.index).split('\n').length}`;
      const between = match[1] ?? '';
      const target = match[2] ?? '';
      if (!importsAllowed) {
        found.push(`${where} import in a file that must import nothing`);
        continue;
      }
      if (!target.startsWith('./') && !target.startsWith('../')) {
        found.push(`${where} outside import`);
        continue;
      }
      const resolved = resolve(dirname(file), target);
      const inside = pure.some((prefix) => resolved.startsWith(prefix));
      const typeOnly = /^\s+type\b/.test(between);
      if (!inside && !typeOnly && !allowed.includes(resolved)) {
        found.push(`${where} import leaves the pure folders`);
      }
    }
  };
  for (const folder of folders) {
    const root = join(src, folder);
    for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.ts')) continue;
      scanFile(join(entry.parentPath, entry.name), true);
    }
  }
  for (const file of files) scanFile(join(src, file), false);
  return found.sort();
}

test('nothing under policy or directory trips the scan', () => {
  assert.deepEqual(scan(SRC, PURE_FOLDERS, PURE_FILES), []);
});

test('no notice or message for a person holds a banned word', () => {
  // The scan reads the source, so it already covers these texts. This says
  // it out loud: a text for a person must be worded around the list, never
  // the other way round.
  const texts = [
    ...Object.values(NOTICES),
    ...Object.values(TIER_NOTICES),
    ...Object.values(MESSAGES),
  ];
  // 16 rule notices, 3 tier notices, 7 mayDecide messages.
  assert.equal(texts.length, 26);
  assert.ok(texts.includes("You can't approve your own request"));
  assert.ok(texts.includes("You can't decide this request"));
  assert.ok(texts.includes("This request can't be completed."));
  for (const text of texts) {
    for (const [word, pattern] of BANNED) {
      assert.equal(pattern.test(text), false, `"${text}" holds ${word}`);
    }
  }
});

test('the two files are imported, and each named exception lets only its own imports', () => {
  // Without an exception the same scan reports the imports it lets, and
  // nothing else: canonical JSON in base.ts, the name rules in six files.
  const files = (found: readonly string[]): string[] => {
    for (const line of found) assert.match(line, /^[\w/-]+\.ts:\d+ import leaves the pure folders$/);
    return found.map((line) => line.replace(/:\d+ .*$/, ''));
  };
  // Named from parts: written out as one quoted path, the two type policy
  // files would trip the scan for their importers (type-imports.test.ts).
  const inPolicy = (file: string): string => `policy/${file}`;
  const NAME_RULES_IMPORTERS = [
    'directory/static.ts',
    inPolicy('access.ts'),
    inPolicy('agent-permission.ts'),
    'policy/base.ts',
    'policy/registry.ts',
    'policy/version.ts',
  ];
  assert.deepEqual(files(scan(SRC, PURE_FOLDERS, ['canonical/canonical.ts'])), NAME_RULES_IMPORTERS);
  assert.deepEqual(files(scan(SRC, PURE_FOLDERS, ['name-rules/name-rules.ts'])), ['policy/base.ts']);
  assert.equal(scan(SRC, PURE_FOLDERS).length, NAME_RULES_IMPORTERS.length + 1);
});

test('the scan reads the real files', () => {
  const files = PURE_FOLDERS.flatMap((folder) =>
    readdirSync(join(SRC, folder)).filter((name) => name.endsWith('.ts')),
  );
  for (const name of [
    'base.ts',
    'combine.ts',
    'registry.ts',
    'version.ts',
    'static.ts',
    'lab.ts',
    // The real request types and their wiring (M1-4).
    'access.ts',
    'agent-permission.ts',
    'request-types.ts',
  ]) {
    assert.ok(files.includes(name), name);
  }
});

test('the scan catches each banned word, an outside import and a leaving import', () => {
  const root = mkdtempSync(join(tmpdir(), 'ztai-purity-'));
  try {
    mkdirSync(join(root, 'policy', 'deep'), { recursive: true });
    mkdirSync(join(root, 'directory'));
    mkdirSync(join(root, 'other'));
    const lines = [
      'const a = Date.now();',
      'const b = new Date();',
      'const c = Math.random();',
      'const d = process;',
      "const e = fetch('https://example.test');",
      'const f = await g();',
      'async function h() {}',
      "const i = eval('1');",
      "const j = new Function('return 1');",
      'const k = globalThis.x;',
      'const l = performance.now();',
      'const m = crypto.randomUUID();',
      'setTimeout(() => {}, 1);',
      'setInterval(() => {}, 1);',
      "const n = require('node:fs');",
      "const o = import('./x.ts');",
      "const p = import ('./x.ts');",
      "import { readFileSync } from 'node:fs';",
      "import pg from 'pg';",
      "import 'node:net';",
      "import { canonicalize } from '../other/thing.ts';",
      "export { x } from '../other/thing.ts';",
    ];
    writeFileSync(join(root, 'policy', 'bad.ts'), `${lines.join('\n')}\n`);
    // The five gaps a review found: output, a clock behind Intl, work that
    // is asynchronous with no keyword, code built from text, import.meta.
    const gaps = [
      "console.log('x');",
      'const a = new Intl.DateTimeFormat().format();',
      'const b = Promise.resolve(1).then(() => 2);',
      "const c = (() => 0).constructor('return this')();",
      "const d = (() => 0)['constructor']('return this')();",
      'const e = import.meta.url;',
      'const f = Temporal.Now.instant();',
      'const g = AbortSignal.timeout(1);',
    ];
    writeFileSync(join(root, 'policy', 'gaps.ts'), `${gaps.join('\n')}\n`);
    // Imports wrapped over several lines, the way a formatter leaves them.
    const wrapped = [
      'import {',
      '  readFileSync,',
      "} from 'node:fs';",
      'import {',
      '  pool,',
      "} from '../other/thing.ts';",
      'import type {',
      '  Thing,',
      "} from '../other/thing.ts';",
      'export {',
      '  again,',
      '}',
      "  from 'pg';",
    ];
    writeFileSync(join(root, 'policy', 'wrapped.ts'), `${wrapped.join('\n')}\n`);
    // Module-level let and var, and the forms that are fine.
    const levels = [
      'let count = 0;',
      'var seen = [];',
      'export let shared = 1;',
      'export var other = 2;',
      'const fine = 1;',
      'function inner() {',
      '  let local = 0;',
      '  var also = 1;',
      '  return local + also;',
      '}',
      'const letter = "let";',
    ];
    writeFileSync(join(root, 'policy', 'levels.ts'), `${levels.join('\n')}\n`);
    // The canonical file: allowed as a value import, and must import nothing.
    mkdirSync(join(root, 'canonical'));
    const canonical = ["import { x } from './other.ts';", 'const now = Date.now();', 'let kept = 0;'];
    writeFileSync(join(root, 'canonical', 'canonical.ts'), `${canonical.join('\n')}\n`);
    // The name rules: the same, allowed as a value import, must import nothing.
    mkdirSync(join(root, 'name-rules'));
    writeFileSync(join(root, 'name-rules', 'name-rules.ts'), "export { x } from '../canonical/canonical.ts';\n");
    const uses = [
      "import { canonicalize } from '../canonical/canonical.ts';",
      "import { y } from '../canonical/other.ts';",
    ];
    writeFileSync(join(root, 'policy', 'uses.ts'), `${uses.join('\n')}\n`);
    writeFileSync(join(root, 'policy', 'deep', 'bad.ts'), '// uses Date in a comment\n');
    writeFileSync(join(root, 'directory', 'bad.ts'), 'const z = Date.now();\n');
    writeFileSync(join(root, 'other', 'free.ts'), 'const z = Date.now();\n');
    writeFileSync(join(root, 'policy', 'notes.md'), 'Date and fetch are fine in notes\n');
    assert.deepEqual(scan(root, PURE_FOLDERS, PURE_FILES), [
      'canonical/canonical.ts:1 import in a file that must import nothing',
      'canonical/canonical.ts:2 Date',
      'canonical/canonical.ts:3 module-level let or var',
      'directory/bad.ts:1 Date',
      'name-rules/name-rules.ts:1 import in a file that must import nothing',
      'policy/bad.ts:1 Date',
      'policy/bad.ts:10 globalThis',
      'policy/bad.ts:11 performance',
      'policy/bad.ts:12 crypto',
      'policy/bad.ts:13 setTimeout',
      'policy/bad.ts:14 setInterval',
      'policy/bad.ts:15 require(',
      'policy/bad.ts:16 import(',
      'policy/bad.ts:17 import(',
      'policy/bad.ts:18 outside import',
      'policy/bad.ts:19 outside import',
      'policy/bad.ts:2 Date',
      'policy/bad.ts:20 outside import',
      'policy/bad.ts:21 import leaves the pure folders',
      'policy/bad.ts:22 import leaves the pure folders',
      'policy/bad.ts:3 Math.random',
      'policy/bad.ts:4 process',
      "policy/bad.ts:5 fetch",
      'policy/bad.ts:6 await',
      'policy/bad.ts:7 async',
      'policy/bad.ts:8 eval',
      'policy/bad.ts:9 new Function',
      'policy/deep/bad.ts:1 Date',
      'policy/gaps.ts:1 console',
      'policy/gaps.ts:2 Intl',
      'policy/gaps.ts:3 Promise',
      'policy/gaps.ts:4 .constructor',
      'policy/gaps.ts:5 .constructor',
      'policy/gaps.ts:6 import.meta',
      'policy/gaps.ts:7 Temporal',
      'policy/gaps.ts:8 AbortSignal',
      'policy/levels.ts:1 module-level let or var',
      'policy/levels.ts:2 module-level let or var',
      'policy/levels.ts:3 module-level let or var',
      'policy/levels.ts:4 module-level let or var',
      'policy/uses.ts:2 import leaves the pure folders',
      'policy/wrapped.ts:1 outside import',
      'policy/wrapped.ts:10 outside import',
      'policy/wrapped.ts:4 import leaves the pure folders',
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('ordinary words and allowed imports do not trip it', () => {
  const root = mkdtempSync(join(tmpdir(), 'ztai-purity-'));
  try {
    mkdirSync(join(root, 'policy'));
    mkdirSync(join(root, 'directory'));
    mkdirSync(join(root, 'request'));
    const lines = [
      '// update the candidate, evaluate the request, then validate it',
      '// a date, a processed list, a fetched snapshot, awaiting nothing',
      'const updated = evaluateWithBase(mandate);',
      'const important = requirement(reimport);',
      '// a promise kept, an international call, the meta, a consoled user',
      'class Kind {',
      '  constructor(name) {',
      '    this.name = name;',
      '  }',
      '}',
      'const promised = constructorName + consoles + importMeta;',
      '// a temporal order, an aborted call, a signal',
      'const temporalOrder = AbortSignals + TemporalOrder;',
      "import type { Request } from '../request/types.ts';",
      "import { combine } from './combine.ts';",
      "import { NAME_PATTERN } from '../policy/combine.ts';",
      "import type { Directory } from '../directory/types.ts';",
      "export type { Outcome } from './types.ts';",
      "export const text = 'from here on';",
      'import type {',
      '  Request,',
      "} from '../request/types.ts';",
      'import {',
      '  combine,',
      "} from './combine.ts';",
    ];
    writeFileSync(join(root, 'directory', 'good.ts'), `${lines.join('\n')}\n`);
    writeFileSync(join(root, 'policy', 'good.ts'), "import { x } from '../directory/good.ts';\n");
    assert.deepEqual(scan(root, PURE_FOLDERS), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
