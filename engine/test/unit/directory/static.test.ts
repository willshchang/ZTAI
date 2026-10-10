// The static directory: exact lookups, frozen answers, and bad data refused
// when it is built.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DirectoryError, createStaticDirectory } from '../../../src/directory/static.ts';
import type { DirectoryData } from '../../../src/directory/static.ts';

function data(changes: Partial<DirectoryData> = {}): DirectoryData {
  return {
    people: [
      { id: 'p-1', roles: ['owner'], pending_cap: 5 },
      { id: 'p-2', roles: [], pending_cap: 3 },
      { id: 'P-2', roles: ['intern'], pending_cap: 3 },
    ],
    agents: [
      { id: 'a-1', owner: 'p-2', allowed_types: ['access'], pending_cap: 1 },
      { id: 'a-2', allowed_types: [], pending_cap: 2 },
    ],
    teams: [
      { id: 'it', members: ['p-2'] },
      { id: 'nobody', members: [] },
    ],
    ...changes,
  };
}

function refused(changes: Partial<DirectoryData>, pattern: RegExp): void {
  assert.throws(
    () => createStaticDirectory(data(changes)),
    (error: unknown) => {
      assert.ok(error instanceof DirectoryError);
      assert.match(error.message, pattern);
      return true;
    },
  );
}

test('people, agents, teams and owners are found by exact id', () => {
  const directory = createStaticDirectory(data());
  assert.deepEqual(directory.person('p-1'), { id: 'p-1', roles: ['owner'], pending_cap: 5 });
  assert.deepEqual(directory.agent('a-1'), {
    id: 'a-1',
    owner: 'p-2',
    allowed_types: ['access'],
    pending_cap: 1,
  });
  assert.deepEqual(directory.teamMembers('it'), ['p-2']);
  assert.deepEqual(directory.teamMembers('nobody'), []);
  assert.deepEqual(directory.tenantOwners(), ['p-1']);
});

test('an agent with no owner may exist, and has no owner field', () => {
  const directory = createStaticDirectory(data());
  assert.deepEqual(directory.agent('a-2'), { id: 'a-2', allowed_types: [], pending_cap: 2 });
});

test('the pending cap is a readable fact for a person and an agent', () => {
  const directory = createStaticDirectory(data());
  assert.equal(directory.person('p-2')?.pending_cap, 3);
  assert.equal(directory.agent('a-1')?.pending_cap, 1);
});

test('what is not in the directory is not found', () => {
  const directory = createStaticDirectory(data());
  assert.equal(directory.person('p-9'), undefined);
  assert.equal(directory.agent('p-1'), undefined);
  assert.equal(directory.person('a-1'), undefined);
  assert.equal(directory.teamMembers('finance'), undefined);
});

test('ids are compared exactly: no lowercasing, no trimming', () => {
  const directory = createStaticDirectory(data());
  // Two ids that differ only by case are two people.
  assert.deepEqual(directory.person('p-2')?.roles, []);
  assert.deepEqual(directory.person('P-2')?.roles, ['intern']);
  assert.equal(directory.person('P-1'), undefined);
  assert.equal(directory.person(' p-1'), undefined);
  assert.equal(directory.person('p-1 '), undefined);
  assert.equal(directory.agent('A-1'), undefined);
  assert.equal(directory.teamMembers('IT'), undefined);
  assert.equal(directory.teamMembers(' it'), undefined);
});

test('names every object has are not ids', () => {
  const directory = createStaticDirectory(data());
  for (const id of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf']) {
    assert.equal(directory.person(id), undefined, id);
    assert.equal(directory.agent(id), undefined, id);
    assert.equal(directory.teamMembers(id), undefined, id);
  }
});

test('the directory is a copy: changing the data afterwards changes nothing', () => {
  const people = [{ id: 'p-1', roles: ['owner'], pending_cap: 5 }];
  const members = ['p-1'];
  const directory = createStaticDirectory({
    people,
    agents: [],
    teams: [{ id: 'it', members }],
  });
  people[0]?.roles.push('security');
  people.push({ id: 'p-2', roles: [], pending_cap: 1 });
  members.push('p-2');
  assert.deepEqual(directory.person('p-1')?.roles, ['owner']);
  assert.equal(directory.person('p-2'), undefined);
  assert.deepEqual(directory.teamMembers('it'), ['p-1']);
});

test('the answers are frozen', () => {
  const directory = createStaticDirectory(data());
  assert.ok(Object.isFrozen(directory));
  assert.ok(Object.isFrozen(directory.person('p-1')));
  assert.ok(Object.isFrozen(directory.person('p-1')?.roles));
  assert.ok(Object.isFrozen(directory.agent('a-1')));
  assert.ok(Object.isFrozen(directory.agent('a-1')?.allowed_types));
  assert.ok(Object.isFrozen(directory.teamMembers('it')));
  assert.ok(Object.isFrozen(directory.tenantOwners()));
  assert.throws(() => (directory.teamMembers('it') as string[]).push('p-1'), TypeError);
});

test('an id that is both a person and an agent is refused', () => {
  refused(
    { agents: [{ id: 'p-1', allowed_types: [], pending_cap: 1 }] },
    /agents\[0\]\.id is already a person/,
  );
});

test('a duplicate id is refused', () => {
  refused(
    {
      people: [
        { id: 'p-1', roles: [], pending_cap: 1 },
        { id: 'p-1', roles: [], pending_cap: 1 },
      ],
      agents: [],
      teams: [],
    },
    /people\[1\]\.id is already in the directory/,
  );
  refused(
    {
      agents: [
        { id: 'a-1', allowed_types: [], pending_cap: 1 },
        { id: 'a-1', allowed_types: [], pending_cap: 1 },
      ],
    },
    /agents\[1\]\.id is already in the directory/,
  );
  refused(
    {
      teams: [
        { id: 'it', members: [] },
        { id: 'it', members: [] },
      ],
    },
    /teams\[1\]\.id is already in the directory/,
  );
});

test('an owner that is an agent, or that nobody knows, is refused', () => {
  refused(
    {
      agents: [
        { id: 'a-1', allowed_types: [], pending_cap: 1 },
        { id: 'a-2', owner: 'a-1', allowed_types: [], pending_cap: 1 },
      ],
    },
    /agents\[1\]\.owner is an agent/,
  );
  refused(
    { agents: [{ id: 'a-1', owner: 'p-9', allowed_types: [], pending_cap: 1 }] },
    /agents\[0\]\.owner is not a known person/,
  );
});

test('a team member that is not a known person is refused', () => {
  refused({ teams: [{ id: 'it', members: ['p-9'] }] }, /not a known person/);
  refused({ teams: [{ id: 'it', members: ['a-1'] }] }, /not a known person/);
  refused({ teams: [{ id: 'it', members: ['p-2', 'p-2'] }] }, /the same id twice/);
});

test('a cap that is not a whole number of 1 or more is refused', () => {
  for (const cap of [0, -1, 1.5, Number.NaN, Infinity, 2 ** 53, '3']) {
    refused(
      { people: [{ id: 'p-1', roles: [], pending_cap: cap as number }], agents: [], teams: [] },
      /people\[0\]\.pending_cap/,
    );
    refused(
      { agents: [{ id: 'a-9', allowed_types: [], pending_cap: cap as number }] },
      /agents\[0\]\.pending_cap/,
    );
  }
});

test('a badly formed id, role, type or team name is refused', () => {
  for (const id of ['', 'has space', 'tab\there', 'x'.repeat(256)]) {
    refused({ people: [{ id, roles: [], pending_cap: 1 }], agents: [], teams: [] }, /people\[0\]\.id/);
    refused({ agents: [{ id, allowed_types: [], pending_cap: 1 }] }, /agents\[0\]\.id/);
  }
  refused(
    { people: [{ id: 'p-1', roles: ['Owner'], pending_cap: 1 }], agents: [], teams: [] },
    /people\[0\]\.roles/,
  );
  refused(
    { agents: [{ id: 'a-9', allowed_types: ['Access'], pending_cap: 1 }] },
    /agents\[0\]\.allowed_types/,
  );
  refused({ teams: [{ id: 'IT', members: [] }] }, /teams\[0\]\.id/);
});

test('an error never repeats an id it was given', () => {
  assert.throws(
    () =>
      createStaticDirectory(
        data({ teams: [{ id: 'it', members: ['secret-looking-id'] }] }),
      ),
    (error: unknown) => {
      assert.ok(error instanceof DirectoryError);
      assert.doesNotMatch(error.message, /secret-looking-id/);
      return true;
    },
  );
});
