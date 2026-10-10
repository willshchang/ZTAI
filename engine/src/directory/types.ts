// The facts policy reads: who is known, who owns an agent, who is in a team.
// Types only.
//
// Every method answers at once with plain data. That is on purpose: a method
// that can't hand back a promise can't hide a network call, so policy stays a
// pure function (ADR 0003). A directory backed by Entra later has to load a
// snapshot first and serve it through this same interface.

export interface PersonFact {
  readonly id: string;
  // Kept as a fact for the kill switch (PR 10) and the fallback decider.
  // The requester's roles never change a policy outcome.
  readonly roles: readonly string[];
  // How many requests this person may have waiting. A fact only: intake
  // counts and enforces it (PR 8).
  readonly pending_cap: number;
}

export interface AgentFact {
  readonly id: string;
  // The person who answers for this agent. Policy blocks an agent without
  // one.
  readonly owner?: string;
  // The request types this agent may ask for. Read from the agent's own
  // entry only, never from its owner's.
  readonly allowed_types: readonly string[];
  readonly pending_cap: number;
}

export interface Directory {
  // undefined means "not known", and policy blocks what it doesn't know.
  person(id: string): PersonFact | undefined;
  agent(id: string): AgentFact | undefined;
  // undefined for a team the directory doesn't know. An empty list is a
  // known team with nobody in it.
  teamMembers(team: string): readonly string[] | undefined;
  // The people who hold the tenant Owner role: the Mark 1 fallback decider.
  tenantOwners(): readonly string[];
}
