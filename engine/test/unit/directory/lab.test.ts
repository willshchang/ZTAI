// The lab list holds made-up ids only: no real tenant id, name or address.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { LAB_DIRECTORY, LAB_DIRECTORY_DATA } from '../../../src/directory/lab.ts';

const LAB_FILE = join(import.meta.dirname, '..', '..', '..', 'src', 'directory', 'lab.ts');
const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// What a real id, name or address would look like in the file.
function looksReal(text: string): boolean {
  return text.includes('@') || GUID.test(text) || /\.(com|net|org|io)\b/i.test(text);
}

test('the lab list builds into a directory', () => {
  assert.equal(LAB_DIRECTORY.person('lab-person-01')?.id, 'lab-person-01');
  assert.equal(LAB_DIRECTORY.agent('lab-agent-jml')?.owner, 'lab-person-03');
  assert.deepEqual(LAB_DIRECTORY.tenantOwners(), ['lab-person-01']);
  assert.deepEqual(LAB_DIRECTORY.teamMembers('lab_finance'), ['lab-person-04', 'lab-person-05']);
});

test('every person and agent id starts with lab-, every team with lab_', () => {
  const ids = [
    ...LAB_DIRECTORY_DATA.people.map((person) => person.id),
    ...LAB_DIRECTORY_DATA.agents.map((agent) => agent.id),
    ...LAB_DIRECTORY_DATA.agents.flatMap((agent) => (agent.owner === undefined ? [] : [agent.owner])),
    ...LAB_DIRECTORY_DATA.teams.flatMap((team) => team.members),
  ];
  assert.ok(ids.length > 0);
  for (const id of ids) assert.match(id, /^lab-(person|agent)-[a-z0-9]+$/);
  for (const team of LAB_DIRECTORY_DATA.teams) assert.match(team.id, /^lab_[a-z]+$/);
});

test('the lab file holds nothing shaped like an address or a tenant id', () => {
  assert.equal(looksReal(readFileSync(LAB_FILE, 'utf8')), false);
});

test('the check does catch an address and a tenant id', () => {
  assert.equal(looksReal("{ id: 'someone@example.test' }"), true);
  assert.equal(looksReal("{ id: '00000000-0000-4000-8000-000000000001' }"), true);
  assert.equal(looksReal("{ id: 'lab.example.com' }"), true);
  assert.equal(looksReal("{ id: 'lab-person-01' }"), false);
});
