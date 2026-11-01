// Every .ts file under engine/src, engine/test and engine/sweep must be
// printable ASCII,
// plus newline and tab. A tool that writes a file can turn a backslash-u
// escape into the real character, and a hidden character in a test of the
// fingerprint or the validator would be hard to see (CLAUDE.md, "Things
// Claude gets wrong"). Carriage returns fail too: .gitattributes keeps
// every file on LF.
// Write any other character as an escape, or build it with
// String.fromCharCode.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { test } from 'node:test';

const ENGINE = join(import.meta.dirname, '..', '..');
const SCANNED_FOLDERS = ['src', 'test', 'sweep', 'db'];
const CLEAN_LINE = /^[\x20-\x7E\t]*$/;

// Returns one "file:line" entry for each line that holds anything else.
function findOddLines(root: string): string[] {
  const found: string[] = [];
  const entries = readdirSync(root, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.ts')) continue;
    const file = join(entry.parentPath, entry.name);
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, index) => {
      if (!CLEAN_LINE.test(line)) {
        found.push(`${relative(root, file).replaceAll('\\', '/')}:${index + 1}`);
      }
    });
  }
  return found.sort();
}

for (const folder of SCANNED_FOLDERS) {
  test(`every .ts file under engine/${folder} is printable ASCII`, () => {
    assert.deepEqual(findOddLines(join(ENGINE, folder)), []);
  });
}

test('the scan finds a bad character, in any folder, and only in .ts files', () => {
  const root = mkdtempSync(join(tmpdir(), 'ztai-ascii-'));
  try {
    mkdirSync(join(root, 'deep', 'er'), { recursive: true });
    const hidden = String.fromCharCode(0x202e);
    const letter = String.fromCharCode(0xe9);
    writeFileSync(join(root, 'good.ts'), 'const a = 1;\n\tconst b = "~ ok";\n');
    writeFileSync(join(root, 'hidden.ts'), `const a = 1;\nconst b = "${hidden}";\n`);
    writeFileSync(join(root, 'deep', 'er', 'letter.ts'), `// caf${letter}\n`);
    writeFileSync(join(root, 'crlf.ts'), 'const a = 1;\r\n');
    writeFileSync(join(root, 'bell.ts'), `const a = "${String.fromCharCode(7)}";\n`);
    writeFileSync(join(root, 'delete.ts'), `const a = "${String.fromCharCode(0x7f)}";\n`);
    writeFileSync(join(root, 'notes.md'), `caf${letter}\n`);
    assert.deepEqual(findOddLines(root), [
      'bell.ts:1',
      'crlf.ts:1',
      'deep/er/letter.ts:1',
      'delete.ts:1',
      'hidden.ts:2',
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
