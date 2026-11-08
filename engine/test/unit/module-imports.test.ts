// Each part of the engine imports only the parts it is allowed to (registry
// M-2 and M-3: no two modules import each other). The list names every
// folder and file directly under engine/src and what each may import from
// the rest of the engine. Default deny: an entry that is not on the list
// fails, and so does an import of an entry its line does not name. A
// type-only import counts too. Every allowance must be used, so the list
// can't hold more than the code needs. A file that isn't .ts, at any depth,
// is reported and not read, so the scan fails until someone decides (a .d.ts
// counts as .ts).
//
// A tripwire, not proof: it reads the quoted path of an import or export
// statement and of an import('...') with fixed text. A path built at run
// time gets past it. Imports of packages and node: modules are not engine
// imports; the purity scan and the lint rules look after those in policy.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { test } from 'node:test';

const SRC = join(import.meta.dirname, '..', '..', 'src');

const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  'canonical': [],
  'fingerprint': ['canonical'],
  'request': ['canonical', 'fingerprint'],
  'name-rules': [],
  'directory': ['name-rules'],
  'policy': ['canonical', 'name-rules', 'directory', 'request'],
  'outage': [],
  'store': ['outage'],
  'record': ['canonical', 'name-rules'],
  'lifecycle': [],
  'index.ts': [],
};

// The same patterns as the purity scan (policy/purity.test.ts), plus a
// dynamic import. Group 1 is what sits between the keyword and "from";
// group 2 is the path.
const IMPORT_FROM = /^[ \t]*(?:import|export)\b([^'";]*?)\bfrom\s*['"]([^'"]+)['"]/gm;
const BARE_IMPORT = /^[ \t]*import\s*()['"]([^'"]+)['"]/gm;
const DYNAMIC_IMPORT = /\bimport\s*\(()\s*['"]([^'"]+)['"]/g;
const PATTERNS = [IMPORT_FROM, BARE_IMPORT, DYNAMIC_IMPORT];

interface Scan {
  // "file:line problem", sorted.
  readonly found: string[];
  // "from -> to" for each import between two entries, sorted, no repeats.
  readonly edges: string[];
}

function scan(src: string, allowed: Readonly<Record<string, readonly string[]>>): Scan {
  const found: string[] = [];
  const edges = new Set<string>();
  const files: (readonly [string, string])[] = [];
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    const isDirectory = entry.isDirectory();
    if (!isDirectory && !entry.name.endsWith('.ts')) {
      found.push(`${entry.name} is not a .ts file`);
      continue;
    }
    if (!Object.hasOwn(allowed, entry.name)) {
      found.push(`${entry.name} is not on the list`);
      continue;
    }
    if (!isDirectory) {
      files.push([entry.name, join(src, entry.name)]);
      continue;
    }
    for (const inner of readdirSync(join(src, entry.name), { recursive: true, withFileTypes: true })) {
      if (!inner.isFile()) continue;
      const file = join(inner.parentPath, inner.name);
      if (!inner.name.endsWith('.ts')) {
        found.push(`${relative(src, file).replaceAll('\\', '/')} is not a .ts file`);
        continue;
      }
      files.push([entry.name, file]);
    }
  }
  for (const [entry, file] of files) {
    const name = relative(src, file).replaceAll('\\', '/');
    const text = readFileSync(file, 'utf8');
    for (const pattern of PATTERNS) {
      for (const match of text.matchAll(pattern)) {
        const target = match[2] ?? '';
        if (!target.startsWith('./') && !target.startsWith('../')) continue;
        const where = `${name}:${text.slice(0, match.index).split('\n').length}`;
        const path = relative(src, resolve(dirname(file), target));
        if (path.startsWith('..') || isAbsolute(path)) {
          found.push(`${where} import leaves engine/src`);
          continue;
        }
        const to = path.split(/[\\/]/)[0] ?? '';
        if (to === entry) continue;
        edges.add(`${entry} -> ${to}`);
        if (!(allowed[entry] ?? []).includes(to)) found.push(`${where} imports ${to}`);
      }
    }
  }
  return { found: found.sort(), edges: [...edges].sort() };
}

test('every entry in engine/src is on the list and imports only what its line allows', () => {
  assert.deepEqual(scan(SRC, ALLOWED).found, []);
});

test('every entry on the list exists and every allowance is used', () => {
  for (const entry of Object.keys(ALLOWED)) {
    assert.ok(existsSync(join(SRC, entry)), `${entry} is on the list and does not exist`);
  }
  const allowances = Object.entries(ALLOWED)
    .flatMap(([from, list]) => list.map((to) => `${from} -> ${to}`))
    .sort();
  assert.deepEqual(scan(SRC, ALLOWED).edges, allowances);
});

test('the foundation imports nothing above it', () => {
  // Said out loud, from the real tree: Canonical and the name rules import
  // nothing in the engine, Fingerprint only Canonical, nothing imports
  // Fingerprint but Intake, and the directory imports only the name rules.
  const { edges } = scan(SRC, ALLOWED);
  assert.deepEqual(edges.filter((edge) => edge.startsWith('canonical ->')), []);
  assert.deepEqual(edges.filter((edge) => edge.startsWith('name-rules ->')), []);
  assert.deepEqual(edges.filter((edge) => edge.startsWith('fingerprint ->')), ['fingerprint -> canonical']);
  assert.deepEqual(edges.filter((edge) => edge.endsWith('-> fingerprint')), ['request -> fingerprint']);
  assert.deepEqual(edges.filter((edge) => edge.startsWith('directory ->')), ['directory -> name-rules']);
});

test('the scan catches each kind of import it does not allow, and leaves the allowed ones alone', () => {
  const root = mkdtempSync(join(tmpdir(), 'ztai-module-imports-'));
  try {
    for (const folder of ['canonical', 'fingerprint', 'request', 'directory', 'policy/deep', 'intake']) {
      mkdirSync(join(root, folder), { recursive: true });
    }
    const write = (file: string, lines: readonly string[]): void =>
      writeFileSync(join(root, file), `${lines.join('\n')}\n`);
    write('canonical/a.ts', [
      "import { x } from '../policy/p.ts';",
      "import '../request/r.ts';",
      "import { y } from './b.ts';",
      "import { createHash } from 'node:crypto';",
      "// import { z } from '../policy/p.ts'; in a comment",
    ]);
    write('fingerprint/f.ts', [
      "import { canonicalize } from '../canonical/a.ts';",
      'import {',
      '  r,',
      "} from '../request/r.ts';",
      "import { t } from '../../test/x.ts';",
    ]);
    write('request/r.ts', [
      "import { f } from '../fingerprint/f.ts';",
      "export const lazy = () => import('../policy/p.ts');",
    ]);
    write('directory/d.ts', [
      "import type { P } from '../policy/p.ts';",
      "export { q } from '../policy/p.ts';",
      "export * from '../request/r.ts';",
    ]);
    write('policy/p.ts', ["import type { D } from '../directory/d.ts';"]);
    write('policy/deep/q.ts', [
      "import { c } from '../../canonical/a.ts';",
      "import { p } from '../p.ts';",
      "import { f } from '../../fingerprint/f.ts';",
    ]);
    write('intake/i.ts', ["import { x } from '../policy/p.ts';"]);
    write('extra.ts', ['export const a = 1;']);
    write('index.ts', ["export { a } from './extra.ts';"]);
    writeFileSync(join(root, 'notes.md'), "import { x } from './policy/p.ts';\n");
    write('extra.mjs', ["import { x } from './policy/p.ts';"]);
    write('canonical/x.js', ["import { x } from '../policy/p.ts';"]);
    const samples = { ...ALLOWED, directory: [], policy: ['canonical', 'directory'] };
    assert.deepEqual(scan(root, samples).found, [
      'canonical/a.ts:1 imports policy',
      'canonical/a.ts:2 imports request',
      'canonical/x.js is not a .ts file',
      'directory/d.ts:1 imports policy',
      'directory/d.ts:2 imports policy',
      'directory/d.ts:3 imports request',
      'extra.mjs is not a .ts file',
      'extra.ts is not on the list',
      'fingerprint/f.ts:2 imports request',
      'fingerprint/f.ts:5 import leaves engine/src',
      'index.ts:1 imports extra.ts',
      'intake is not on the list',
      'notes.md is not a .ts file',
      'policy/deep/q.ts:3 imports fingerprint',
      'request/r.ts:2 imports policy',
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
