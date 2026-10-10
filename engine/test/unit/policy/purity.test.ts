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
];

const IMPORT_FROM = /^\s*(import|export)\b(.*)\bfrom\s*['"]([^'"]+)['"]/;
const BARE_IMPORT = /^\s*import\s*['"]([^'"]+)['"]/;

// Returns "file:line word" for each finding, sorted.
function scan(src: string, folders: readonly string[]): string[] {
  const found: string[] = [];
  const pure = folders.map((folder) => resolve(src, folder) + sep);
  for (const folder of folders) {
    const root = join(src, folder);
    for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.ts')) continue;
      const file = join(entry.parentPath, entry.name);
      const name = relative(src, file).replaceAll('\\', '/');
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, index) => {
          const where = `${name}:${index + 1}`;
          for (const [word, pattern] of BANNED) {
            if (pattern.test(line)) found.push(`${where} ${word}`);
          }
          const from = IMPORT_FROM.exec(line);
          const bare = BARE_IMPORT.exec(line);
          const target = from?.[3] ?? bare?.[1];
          if (target === undefined) return;
          if (!target.startsWith('./') && !target.startsWith('../')) {
            found.push(`${where} outside import`);
            return;
          }
          const inside = pure.some((prefix) =>
            resolve(dirname(file), target).startsWith(prefix),
          );
          const typeOnly = from !== null && /^\s+type\b/.test(from[2] ?? '');
          if (!inside && !typeOnly) found.push(`${where} import leaves the pure folders`);
        });
    }
  }
  return found.sort();
}

test('nothing under policy or directory trips the scan', () => {
  assert.deepEqual(scan(SRC, PURE_FOLDERS), []);
});

test('the scan reads the real files', () => {
  const files = PURE_FOLDERS.flatMap((folder) =>
    readdirSync(join(SRC, folder)).filter((name) => name.endsWith('.ts')),
  );
  for (const name of ['base.ts', 'combine.ts', 'registry.ts', 'version.ts', 'static.ts', 'lab.ts']) {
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
      'const d = process.env.X;',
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
    writeFileSync(join(root, 'policy', 'deep', 'bad.ts'), '// uses Date in a comment\n');
    writeFileSync(join(root, 'directory', 'bad.ts'), 'const z = Date.now();\n');
    writeFileSync(join(root, 'other', 'free.ts'), 'const z = Date.now();\n');
    writeFileSync(join(root, 'policy', 'notes.md'), 'Date and fetch are fine in notes\n');
    assert.deepEqual(scan(root, PURE_FOLDERS), [
      'directory/bad.ts:1 Date',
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
      "import type { Request } from '../request/types.ts';",
      "import { combine } from './combine.ts';",
      "import { NAME_PATTERN } from '../policy/names.ts';",
      "import type { Directory } from '../directory/types.ts';",
      "export type { Outcome } from './types.ts';",
    ];
    writeFileSync(join(root, 'directory', 'good.ts'), `${lines.join('\n')}\n`);
    writeFileSync(join(root, 'policy', 'good.ts'), "import { x } from '../directory/good.ts';\n");
    assert.deepEqual(scan(root, PURE_FOLDERS), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
