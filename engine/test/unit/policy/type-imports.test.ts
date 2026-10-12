// Only the registry's wiring imports a type policy file.
//
// request-types.ts is the one place that may import access.ts and
// agent-permission.ts, and it exports only the registry. So nothing can
// reach a type policy without the base rules around it. Two nets keep it
// that way: the text scan here, and a lint rule (eslint.config.mjs).
//
// The scan is a tripwire, not proof: it looks for a quoted path that ends
// in one of the two file names, wherever it stands (an import, a wrapped
// import, a dynamic import, a re-export). A path built at run time gets
// past it. This file builds its own sample paths from parts for that
// reason: written out, they would trip the scan.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { test } from 'node:test';

import { ESLint } from 'eslint';

import * as wiring from '../../../src/policy/request-types.ts';

const ENGINE = join(import.meta.dirname, '..', '..', '..');
const ROOT = join(ENGINE, '..');
const SCANNED = ['src', 'test', 'sweep', 'demo'];
const WIRING = 'src/policy/request-types.ts';

// A quoted path whose last part is one of the two files, with or without
// the extension. Group 2 is the file.
const TYPE_FILE = /(['"`])[^'"`\n]*[\\/](access|agent-permission)(?:\.[cm]?[jt]s)?\1/g;

// Returns "file name" for each place a type policy file is named, sorted.
function scan(base: string, folders: readonly string[]): string[] {
  const found: string[] = [];
  for (const folder of folders) {
    const root = join(base, folder);
    for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.ts')) continue;
      const file = join(entry.parentPath, entry.name);
      const name = relative(base, file).replaceAll('\\', '/');
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(TYPE_FILE)) found.push(`${name} ${match[2]}`);
    }
  }
  return found.sort();
}

// Sample paths, built from parts so this file does not trip the scan.
const path = (...parts: string[]): string => parts.join('/');
const ACCESS_HERE = path('.', 'access.ts');
const ACCESS_UP = path('..', '..', '..', 'src', 'policy', 'access.ts');
const AGENT_HERE = path('.', 'agent-permission.ts');
const AGENT_NO_EXTENSION = path('..', 'policy', 'agent-permission');

const SAMPLES: Readonly<Record<string, string>> = {
  plain: `import { ACCESS } from '${ACCESS_HERE}';\nexport const a = ACCESS;`,
  wrapped: ['import {', '  AGENT_PERMISSION,', '}', `  from "${AGENT_HERE}";`, 'export const a = AGENT_PERMISSION;'].join('\n'),
  dynamic: `export const a = () => import('${ACCESS_UP}');`,
  reexport: `export { ACCESS } from '${ACCESS_HERE}';`,
  reexport_all: `export * from '${AGENT_HERE}';`,
  type_only: `import type { ACCESS } from '${ACCESS_HERE}';\nexport type A = typeof ACCESS;`,
  no_extension: `import { AGENT_PERMISSION } from '${AGENT_NO_EXTENSION}';\nexport const a = AGENT_PERMISSION;`,
};

// Code that names neither file as a path.
const FINE = [
  "import { REQUEST_TYPES } from './request-types.ts';",
  "import { combine } from './combine.ts';",
  "import { log } from './access-log.ts';",
  "import { read } from './data-access.ts';",
  "import { more } from './accessory.ts';",
  "export const type = 'access';",
  "export const other = 'agent_permission';",
  "export const file = ['src', 'policy', 'agent-permission.ts'];",
  '// access.ts and agent-permission.ts are named here, in a comment',
  'export const a = [REQUEST_TYPES, combine, log, read, more];',
].join('\n');

// Test 22.
test('exactly one file imports each type policy file: the registry wiring', () => {
  assert.deepEqual(scan(ENGINE, SCANNED), [`${WIRING} access`, `${WIRING} agent-permission`]);
});

test('the scan reads the folders it names, the tests and the sweep included', () => {
  const seen = (folder: string): string[] =>
    readdirSync(join(ENGINE, folder), { recursive: true }).map((name) => String(name).replaceAll('\\', '/'));
  assert.ok(seen('src').includes(path('policy', 'access.ts')));
  assert.ok(seen('src').includes(path('policy', 'agent-permission.ts')));
  assert.ok(seen('test').includes('unit/policy/access.test.ts'));
  assert.ok(seen('sweep').includes('mutations.ts'));
  assert.ok(seen('demo').includes('demo.ts'));
});

test('the wiring exports the registry and nothing else', () => {
  assert.deepEqual(Object.keys(wiring), ['REQUEST_TYPES']);
  const source = readFileSync(join(ENGINE, WIRING), 'utf8');
  assert.equal((source.match(/^export\b/gm) ?? []).length, 1);
});

// Test 23, the scan.
test('the scan catches an import, a wrapped one, a dynamic one and a re-export, wherever they are', () => {
  const root = mkdtempSync(join(tmpdir(), 'ztai-type-imports-'));
  try {
    mkdirSync(join(root, 'src', 'policy'), { recursive: true });
    mkdirSync(join(root, 'src', 'intake'), { recursive: true });
    mkdirSync(join(root, 'test', 'unit'), { recursive: true });
    mkdirSync(join(root, 'sweep'));
    mkdirSync(join(root, 'demo'));
    mkdirSync(join(root, 'docs'));
    const write = (file: string, text: string): void => writeFileSync(join(root, file), `${text}\n`);
    write('src/policy/request-types.ts', `${SAMPLES.plain}\n${SAMPLES.wrapped}`);
    write('src/policy/base.ts', SAMPLES.plain ?? '');
    write('src/intake/wrapped.ts', SAMPLES.wrapped ?? '');
    write('src/intake/dynamic.ts', SAMPLES.dynamic ?? '');
    write('src/intake/again.ts', `${SAMPLES.reexport}\n${SAMPLES.reexport_all}`);
    write('test/unit/some.test.ts', SAMPLES.type_only ?? '');
    write('sweep/entry.ts', SAMPLES.no_extension ?? '');
    write('demo/show.ts', SAMPLES.plain ?? '');
    write('src/intake/fine.ts', FINE);
    // Not a .ts file, and not a scanned folder.
    write('src/intake/notes.md', SAMPLES.plain ?? '');
    write('docs/other.ts', SAMPLES.plain ?? '');
    assert.deepEqual(scan(root, SCANNED), [
      'demo/show.ts access',
      'src/intake/again.ts access',
      'src/intake/again.ts agent-permission',
      'src/intake/dynamic.ts access',
      'src/intake/wrapped.ts agent-permission',
      'src/policy/base.ts access',
      'src/policy/request-types.ts access',
      'src/policy/request-types.ts agent-permission',
      'sweep/entry.ts agent-permission',
      'test/unit/some.test.ts access',
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Test 23, the lint rule.
const eslint = new ESLint({ cwd: ROOT });
const IMPORT_RULES = ['no-restricted-imports', 'no-restricted-syntax'];

async function importErrors(code: string, file: string): Promise<string[]> {
  const [result] = await eslint.lintText(`${code}\n`, { filePath: join(ROOT, file) });
  assert.ok(result !== undefined);
  return result.messages
    .filter((message) => message.severity === 2)
    .map((message) => message.ruleId ?? 'parse error')
    .filter((rule) => IMPORT_RULES.includes(rule) || rule === 'parse error');
}

test('the lint rule reports the same samples anywhere in the engine', async () => {
  const files = [
    'engine/src/intake/example.ts',
    'engine/src/policy/base.ts',
    'engine/src/directory/example.ts',
    'engine/test/unit/policy/example.test.ts',
    'engine/sweep/example.ts',
  ];
  for (const [name, code] of Object.entries(SAMPLES)) {
    for (const file of files) {
      const rules = await importErrors(code, file);
      assert.equal(rules.length, 1, `${file}: ${name} gave [${rules.join(', ')}]`);
      assert.equal(rules.includes('parse error'), false, `${file}: ${name}`);
    }
  }
});

test('the lint rule allows the import in the registry wiring, and only there', async () => {
  const wiringFile = `engine/${WIRING}`;
  for (const name of ['plain', 'wrapped', 'no_extension']) {
    assert.deepEqual(await importErrors(SAMPLES[name] ?? '', wiringFile), [], name);
  }
  // A file with the same name somewhere else is not the wiring.
  for (const file of ['engine/src/intake/request-types.ts', 'engine/test/unit/policy/request-types.ts']) {
    assert.deepEqual(await importErrors(SAMPLES.plain ?? '', file), ['no-restricted-imports'], file);
  }
  // A dynamic import is not allowed even there.
  assert.deepEqual(await importErrors(SAMPLES.dynamic ?? '', wiringFile), ['no-restricted-syntax']);
});

test('the lint rule leaves other imports alone', async () => {
  for (const file of ['engine/src/intake/example.ts', 'engine/test/unit/policy/example.test.ts']) {
    assert.deepEqual(await importErrors(FINE, file), [], file);
  }
});

test('the real engine files pass the import rule', async () => {
  const results = await eslint.lintFiles(['engine/src/**/*.ts', 'engine/test/**/*.ts', 'engine/sweep/**/*.ts']);
  assert.ok(results.length >= 40);
  for (const result of results) {
    assert.deepEqual(
      result.messages.filter((message) => IMPORT_RULES.includes(message.ruleId ?? '')),
      [],
      result.filePath,
    );
  }
});
