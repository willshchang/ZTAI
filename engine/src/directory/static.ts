// A directory built from plain data, for the lab and for tests. It refuses
// data that doesn't hold together, copies what it is given and freezes the
// copy, so nothing can change a fact after the directory is built.
//
// Every lookup is a Map.get. A plain object lookup would find "constructor"
// or "__proto__" on any object, and those are legal ids.

import { ID_PATTERN, NAME_PATTERN } from '../policy/names.ts';
import type { AgentFact, Directory, PersonFact } from './types.ts';

export const OWNER_ROLE = 'owner';

export interface TeamData {
  readonly id: string;
  readonly members: readonly string[];
}

export interface DirectoryData {
  readonly people: readonly PersonFact[];
  readonly agents: readonly AgentFact[];
  readonly teams: readonly TeamData[];
}

export class DirectoryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DirectoryError';
  }
}

function checkId(id: unknown, label: string): asserts id is string {
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    throw new DirectoryError(
      `${label} must be 1 to 255 printable ASCII characters with no spaces`,
    );
  }
}

function checkNames(names: unknown, label: string): asserts names is string[] {
  if (
    !Array.isArray(names) ||
    !names.every((name) => typeof name === 'string' && NAME_PATTERN.test(name))
  ) {
    throw new DirectoryError(`${label} must be a list of lowercase names`);
  }
}

function checkCap(cap: unknown, label: string): asserts cap is number {
  if (typeof cap !== 'number' || !Number.isSafeInteger(cap) || cap < 1) {
    throw new DirectoryError(`${label} must be a whole number of 1 or more`);
  }
}

export function createStaticDirectory(data: DirectoryData): Directory {
  const people = new Map<string, PersonFact>();
  const agents = new Map<string, AgentFact>();
  const teams = new Map<string, readonly string[]>();

  // Read once: each field of the data is read a single time into a local
  // value or a copy, and the copy is what gets checked and stored. What was
  // checked is what the directory holds.
  const { people: peopleData, agents: agentsData, teams: teamsData } = data;

  for (const [index, person] of peopleData.entries()) {
    const label = `people[${index}]`;
    const { id, roles: rolesData, pending_cap } = person;
    const roles: unknown = Array.isArray(rolesData) ? [...rolesData] : rolesData;
    checkId(id, `${label}.id`);
    checkNames(roles, `${label}.roles`);
    checkCap(pending_cap, `${label}.pending_cap`);
    if (people.has(id)) {
      throw new DirectoryError(`${label}.id is already in the directory`);
    }
    people.set(id, Object.freeze({ id, roles: Object.freeze(roles), pending_cap }));
  }

  const namedOwners: (readonly [string, unknown])[] = [];
  for (const [index, agent] of agentsData.entries()) {
    const label = `agents[${index}]`;
    const { id, owner, allowed_types: typesData, pending_cap } = agent;
    const allowed_types: unknown = Array.isArray(typesData) ? [...typesData] : typesData;
    checkId(id, `${label}.id`);
    checkNames(allowed_types, `${label}.allowed_types`);
    checkCap(pending_cap, `${label}.pending_cap`);
    if (agents.has(id)) {
      throw new DirectoryError(`${label}.id is already in the directory`);
    }
    // One id is one thing. An id that is both a person and an agent would
    // let an agent be looked up as a person.
    if (people.has(id)) {
      throw new DirectoryError(`${label}.id is already a person`);
    }
    if (owner !== undefined) {
      checkId(owner, `${label}.owner`);
      namedOwners.push([`${label}.owner`, owner]);
    }
    agents.set(
      id,
      Object.freeze({
        id,
        ...(owner === undefined ? {} : { owner }),
        allowed_types: Object.freeze(allowed_types),
        pending_cap,
      }),
    );
  }

  // An agent may have no owner (policy blocks it and flags the missing
  // fact). An owner that is named must be a known person. Checked once
  // every agent is known, from the values read above.
  for (const [label, owner] of namedOwners) {
    if (typeof owner !== 'string') continue;
    if (agents.has(owner)) {
      throw new DirectoryError(`${label} is an agent; an owner must be a person`);
    }
    if (!people.has(owner)) {
      throw new DirectoryError(`${label} is not a known person`);
    }
  }

  for (const [index, team] of teamsData.entries()) {
    const label = `teams[${index}]`;
    const { id, members: membersData } = team;
    if (typeof id !== 'string' || !NAME_PATTERN.test(id)) {
      throw new DirectoryError(`${label}.id must be a lowercase name`);
    }
    if (teams.has(id)) {
      throw new DirectoryError(`${label}.id is already in the directory`);
    }
    if (!Array.isArray(membersData)) {
      throw new DirectoryError(`${label}.members must be a list`);
    }
    const members = new Set<string>();
    for (const member of [...membersData] as readonly unknown[]) {
      checkId(member, `${label}.members`);
      if (!people.has(member)) {
        throw new DirectoryError(`${label}.members holds an id that is not a known person`);
      }
      if (members.has(member)) {
        throw new DirectoryError(`${label}.members holds the same id twice`);
      }
      members.add(member);
    }
    teams.set(id, Object.freeze([...members]));
  }

  const owners: readonly string[] = Object.freeze(
    [...people.values()]
      .filter((person) => person.roles.includes(OWNER_ROLE))
      .map((person) => person.id),
  );

  return Object.freeze({
    person: (id: string) => people.get(id),
    agent: (id: string) => agents.get(id),
    teamMembers: (team: string) => teams.get(team),
    tenantOwners: () => owners,
  });
}
