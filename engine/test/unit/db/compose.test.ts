// compose.yaml, read as text the way it is laid out: the database answers on
// this machine only, and has no default password. Scenario: "The database
// answers on this machine only" (intent/m1-database.md). Threat model row B16.
//
// A text test can't see what Docker does. Live check L-1 in the plan is the
// proof that the port really listens on 127.0.0.1 and nowhere else.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const ROOT = join(import.meta.dirname, '..', '..', '..', '..');
const COMPOSE = readFileSync(join(ROOT, 'compose.yaml'), 'utf8');
const WORKFLOW = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');

function activeLines(text: string): string[] {
  return text.split(/\r?\n/).filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));
}

// The list under a key, by indent: "ports:" then its "- " lines.
function listUnder(lines: readonly string[], key: string): string[] {
  const start = lines.findIndex((line) => line.trim() === `${key}:`);
  assert.notEqual(start, -1, `compose.yaml should have ${key}:`);
  const indent = (lines[start] ?? '').search(/\S/);
  const items: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.search(/\S/) <= indent) break;
    items.push(line.trim());
  }
  return items;
}

const IMAGE_LINE = /^\s*image: (\S+)$/;

function imagesIn(text: string): string[] {
  return activeLines(text).flatMap((line) => {
    const match = IMAGE_LINE.exec(line);
    return match?.[1] === undefined ? [] : [match[1]];
  });
}

const LINES = activeLines(COMPOSE);

test('the port is published once, on 127.0.0.1 only', () => {
  assert.deepEqual(listUnder(LINES, 'ports'), ['- "127.0.0.1:5432:5432"']);
});

test('the reader of ports stops at the next key', () => {
  assert.deepEqual(listUnder(['    ports:', '      - "a"', '    volumes:', '      - "b"'], 'ports'), ['- "a"']);
  assert.throws(() => listUnder(['    volumes:'], 'ports'), /should have ports:/);
});

test('the password has no default: with no .env, Compose refuses to start', () => {
  assert.ok(LINES.includes('      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD in .env}'), 'the password should be required');
});

test('the server asks for a password: the image\'s default is left alone', () => {
  assert.equal(LINES.some((line) => line.includes('POSTGRES_HOST_AUTH_METHOD')), false);
  assert.equal(LINES.some((line) => /\btrust\b/.test(line)), false);
});

test('the image is pinned by tag and digest, and is the one CI uses', () => {
  const images = imagesIn(COMPOSE);
  assert.equal(images.length, 1, 'compose.yaml should name one image');
  assert.match(images[0] ?? '', /^postgres:\d+\.\d+@sha256:[0-9a-f]{64}$/);
  assert.deepEqual(imagesIn(WORKFLOW), images, 'ci.yml and compose.yaml should name the same image');
});

test('no override file can change the port quietly', () => {
  // Compose reads compose.override.yaml on its own when it sits next to
  // compose.yaml, or in a parent folder, which this test can't see.
  // https://docs.docker.com/compose/how-tos/multiple-compose-files/merge/
  const names = readdirSync(ROOT).filter((name) => /^(docker-)?compose\./i.test(name));
  assert.deepEqual(names, ['compose.yaml']);
});
