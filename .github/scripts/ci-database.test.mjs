// Checks for the database in the check job of .github/workflows/ci.yml. Run from
// the repo root:
//   node --test .github/scripts/ci-database.test.mjs
//
// The job is read as text, laid out the way ci.yml writes it. There is no YAML
// package here on purpose. Scenario: "Database tests can't skip"
// (intent/m1-database.md). Threat model rows B13 and B16.
//
// Limit: the workflow comes from the pull request, so a pull request can change
// this test and the job together (threat model row B11).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const WORKFLOW = readFileSync(path.resolve(HERE, '..', 'workflows', 'ci.yml'), 'utf8');
const COMPOSE = readFileSync(path.resolve(HERE, '..', '..', 'compose.yaml'), 'utf8');

function activeLines(text) {
  return text.split(/\r?\n/).filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));
}

// The lines of one job, without comments. It ends at the next line that starts
// at the same depth or higher.
function jobLines(text, job) {
  const lines = activeLines(text);
  const start = lines.indexOf(`  ${job}:`);
  assert.notEqual(start, -1, `ci.yml should have a ${job} job`);
  const end = lines.findIndex((line, index) => index > start && /^ {0,2}\S/.test(line));
  return lines.slice(start, end === -1 ? lines.length : end);
}

// The lines under a key at one depth, up to the next line at that depth or
// higher.
function blockUnder(lines, key) {
  const start = lines.indexOf(key);
  assert.notEqual(start, -1, `the job should have ${key.trim()}`);
  const depth = key.search(/\S/);
  const end = lines.findIndex((line, index) => index > start && line.search(/\S/) <= depth);
  return lines.slice(start + 1, end === -1 ? lines.length : end);
}

const CHECK = jobLines(WORKFLOW, 'check');
const IMAGE_LINE = /^ *image: (\S+)$/;

// gitleaks' generic-api-key rule passes a value made of these and nothing else.
// A value of any other shape can turn the secrets job red.
const THROWAWAY = /^ci_only_[a-z_]*throwaway$/;

function imagesIn(lines) {
  return lines.flatMap((line) => {
    const match = IMAGE_LINE.exec(line);
    return match ? [match[1]] : [];
  });
}

test('the database runs from the same pinned image as compose.yaml', () => {
  const images = imagesIn(CHECK);
  assert.equal(images.length, 1, 'the check job should name one image');
  assert.match(images[0], /^postgres:\d+\.\d+@sha256:[0-9a-f]{64}$/);
  assert.deepEqual(imagesIn(activeLines(COMPOSE)), images);
});

test('the service asks for a password and answers on 127.0.0.1 only', () => {
  const service = blockUnder(CHECK, '      postgres:');
  assert.deepEqual(blockUnder(service, '        ports:'), ['          - "127.0.0.1:5432:5432"']);
  assert.ok(service.includes('          POSTGRES_DB: ztai'));
  assert.equal(CHECK.some((line) => line.includes('POSTGRES_HOST_AUTH_METHOD')), false);
});

test('the job waits for the database to be healthy', () => {
  assert.ok(CHECK.some((line) => line.includes('--health-cmd "pg_isready -U postgres -d ztai"')), 'the service should have a health check');
});

test('each password is a throwaway value in the workflow, never a GitHub secret', () => {
  assert.equal(CHECK.some((line) => line.includes('secrets.')), false, 'the check job should not use a GitHub secret');
  const service = blockUnder(CHECK, '      postgres:');
  const password = /^ {10}POSTGRES_PASSWORD: (\S+)$/.exec(service.find((line) => line.includes('POSTGRES_PASSWORD')) ?? '');
  assert.match(password?.[1] ?? '', THROWAWAY);
  for (const [name, user] of [['ADMIN_DATABASE_URL', 'postgres'], ['DATABASE_URL', 'ztai_owner'], ['APP_DATABASE_URL', 'ztai_app']]) {
    const line = CHECK.find((candidate) => candidate.startsWith(`      ${name}: `));
    assert.ok(line, `the job should set ${name}`);
    const url = new RegExp(`^ {6}${name}: postgres://${user}:([^@]+)@127\\.0\\.0\\.1:5432/ztai$`).exec(line);
    assert.ok(url, `${name} should be a URL for ${user} on 127.0.0.1`);
    assert.match(url[1], THROWAWAY, name);
  }
});

test('the admin URL and the service use the same password', () => {
  const service = blockUnder(CHECK, '      postgres:');
  const password = /POSTGRES_PASSWORD: (\S+)$/.exec(service.find((line) => line.includes('POSTGRES_PASSWORD')) ?? '')?.[1];
  assert.ok(CHECK.includes(`      ADMIN_DATABASE_URL: postgres://postgres:${password}@127.0.0.1:5432/ztai`));
});

test('the database steps run in order, after the workspace tests', () => {
  const runs = CHECK.filter((line) => line.startsWith('        run: ')).map((line) => line.trim());
  const at = (run) => {
    const index = runs.indexOf(run);
    assert.notEqual(index, -1, `the check job should have the step "${run}"`);
    return index;
  };
  assert.ok(at('run: npm test') < at('run: npm run db:roles'), 'db:roles should run after npm test');
  assert.ok(at('run: npm run db:roles') < at('run: npm run db:migrate'), 'db:migrate should run after db:roles');
  assert.ok(at('run: npm run db:migrate') < at('run: npm run test:db'), 'test:db should run after db:migrate');
});

test('nothing lets the database steps fail quietly', () => {
  assert.equal(CHECK.some((line) => line.includes('continue-on-error')), false);
  assert.equal(CHECK.some((line) => /\|\| *true|\|\| *:|set \+e/.test(line)), false);
  assert.equal(CHECK.some((line) => /^ {6,8}(- )?if:/.test(line)), false, 'no step of the check job should run on a condition');
});

test('the reader of ci.yml refuses what it cannot read', () => {
  assert.throws(() => jobLines('jobs:\n  check:\n    name: x\n', 'other'), /should have a other job/);
  assert.throws(() => blockUnder(['  a:'], '  b:'), /should have b:/);
  assert.deepEqual(jobLines('jobs:\n  one:\n    a: b\n\n  two:\n    c: d\n', 'one'), ['  one:', '    a: b']);
  assert.deepEqual(blockUnder(['  a:', '    b: c', '  d:'], '  a:'), ['    b: c']);
});

test('the shape held for each password is one gitleaks passes, and no other', () => {
  for (const value of ['ci_only_throwaway', 'ci_only_owner_throwaway', 'ci_only_app_throwaway']) {
    assert.match(value, THROWAWAY);
  }
  for (const value of ['Zk3vQ9xT2mLp8RsW', 'ci_only_1', 'throwaway', 'ci_only_throwaway1', 'password']) {
    assert.equal(THROWAWAY.test(value), false, value);
  }
});
