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

  for (const [index, person] of data.people.entries()) {
    const label = `people[${index}]`;
    checkId(person.id, `${label}.id`);
    checkNames(person.roles, `${label}.roles`);
    checkCap(person.pending_cap, `${label}.pending_cap`);
    if (people.has(person.id)) {
      throw new DirectoryError(`${label}.id is already in the directory`);
    }
    people.set(
      person.id,
      Object.freeze({
        id: person.id,
        roles: Object.freeze([...person.roles]),
        pending_cap: person.pending_cap,
      }),
    );
  }

  for (const [index, agent] of data.agents.entries()) {
    const label = `agents[${index}]`;
    checkId(agent.id, `${label}.id`);
    checkNames(agent.allowed_types, `${label}.allowed_types`);
    checkCap(agent.pending_cap, `${label}.pending_cap`);
    if (agents.has(agent.id)) {
      throw new DirectoryError(`${label}.id is already in the directory`);
    }
    // One id is one thing. An id that is both a person and an agent would
    // let an agent be looked up as a person.
    if (people.has(agent.id)) {
      throw new DirectoryError(`${label}.id is already a person`);
    }
    agents.set(
      agent.id,
      Object.freeze({
        id: agent.id,
        ...(agent.owner === undefined ? {} : { owner: agent.owner }),
        allowed_types: Object.freeze([...agent.allowed_types]),
        pending_cap: agent.pending_cap,
      }),
    );
  }

  // An agent may have no owner (policy blocks it and flags the missing
  // fact). An owner that is named must be a known person.
  for (const [index, agent] of data.agents.entries()) {
    if (agent.owner === undefined) continue;
    const label = `agents[${index}].owner`;
    checkId(agent.owner, label);
    if (agents.has(agent.owner)) {
      throw new DirectoryError(`${label} is an agent; an owner must be a person`);
    }
    if (!people.has(agent.owner)) {
      throw new DirectoryError(`${label} is not a known person`);
    }
  }

  for (const [index, team] of data.teams.entries()) {
    const label = `teams[${index}]`;
    if (typeof team.id !== 'string' || !NAME_PATTERN.test(team.id)) {
      throw new DirectoryError(`${label}.id must be a lowercase name`);
    }
    if (teams.has(team.id)) {
      throw new DirectoryError(`${label}.id is already in the directory`);
    }
    if (!Array.isArray(team.members)) {
      throw new DirectoryError(`${label}.members must be a list`);
    }
    const members = new Set<string>();
    for (const member of team.members as readonly unknown[]) {
      checkId(member, `${label}.members`);
      if (!people.has(member)) {
        throw new DirectoryError(`${label}.members holds an id that is not a known person`);
      }
      if (members.has(member)) {
        throw new DirectoryError(`${label}.members holds the same id twice`);
      }
      members.add(member);
    }
    teams.set(team.id, Object.freeze([...members]));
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
