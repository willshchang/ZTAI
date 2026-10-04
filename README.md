# ZTAI

**ZTAI** is a Zero Trust engine for the AI era: every action, by a person or an agent, gets a verified identity, a policy decision and a record. **ReQ** is the first app built on it: the place a person decides when the policy says "this needs a person".

Status: Mark 1, milestone M0 (repo, CI and threat model). No engine or app code yet.

## Where things are

| What | Where |
|---|---|
| Product proposal and Mark 1 build spec | [docs/ReQ_Proposal.md](docs/ReQ_Proposal.md) |
| Threat model | [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) |
| Decisions (ADRs) | [docs/adr/](docs/adr/) |
| Plans, one per milestone or feature | [docs/plans/](docs/plans/) |

## How it's built

Every change goes through a branch and a pull request. A plan is accepted before any code, and nothing is pushed to `main` directly. See proposal B9.
