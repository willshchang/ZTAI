# ZTAI

**ZTAI** is a Zero Trust engine for the AI era: every action, by a person or an agent, gets a verified identity, a policy decision and a record. **ReQ** is the first app built on it: the place a person decides when the policy says "this needs a person".

Status: Mark 1, milestone M1 (engine core) in progress. Built so far: canonical JSON, the fingerprint, the request validator, the base policy rules and the two request types of Mark 1 (Access and Agent permission) with their blast radius lists. Policy is not called by anything yet. No database, API or app code yet.

To see policy decide, run `npm run demo` from the repo root (after `npm ci`). It sends six requests through the policy registry against the lab list, two ordinary ones and an attack story by an agent, and prints each decision in plain words. Lab data only; nothing is executed.

## Where things are

| What | Where |
|---|---|
| Product proposal and Mark 1 build spec | [docs/ReQ_Proposal.md](docs/ReQ_Proposal.md) |
| Threat model | [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) |
| Decisions (ADRs) | [docs/adr/](docs/adr/) |
| Plans, one per milestone or feature | [docs/plans/](docs/plans/) |
| Intents, one per milestone or feature, written before its plan | [intent/](intent/) |
| Review records, one per PR, and the issue registry | [docs/reviews/](docs/reviews/) |

## How it's built

Every change goes through a branch and a pull request. A plan is accepted before any code, and nothing is pushed to `main` directly. See proposal B9.
