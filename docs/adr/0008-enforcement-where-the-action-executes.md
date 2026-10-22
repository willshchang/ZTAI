# 0008. Enforcement sits where the action executes

**Status:** Accepted  
**Date:** October 21, 2026  
**Source:** Proposal A5, A10 and B7, threat model rows B11 and B12, the live check of 2026-10-12 (M1-4 follow-up (#13))

## Context

On 2026-10-12 a Claude Code session opened in `engine/` skipped every guard in the repo's own settings and wrote a lock file (threat row B12). Claude Code loads `.claude/settings.json` from the folder the session starts in, with no fallback to a parent folder, so the path hook, the deny rules and the ask rules were never there. A guard that lives in the requester's own setup only works if the requester comes in the way it expects.

The engine has the same shape. An agent asks for an action on a resource: in Mark 1, a change to an Entra group. A check that lives in the agent's own setup (its hooks, its tool allowlist) is skipped by an agent that is tricked by its input, broken, or started some other way, just as that session skipped the repo's guards.

## Decision

**Enforcement sits where the action executes, not in the requester's setup.**

- **The executor holds the credentials.** The engine's executor, with its own scoped identity, is the only thing that holds credentials for the resource. An agent holds no credentials for the resources it asks about, so a tricked or broken agent has nothing to act with.
- **The requester's checks are a second layer.** An agent's hooks and tool allowlists, and Claude Code's own rules, catch mistakes early. They are never the control.
- **The Workshop follows the same rule.** Changes are checked where they land: CI on every pull request, the git hooks, and Will's merge (threat rows B11 and B12).

## Consequences

- The executor (M2) is the enforcement point in NIST SP 800-207's terms, the policy enforcement point (proposal A10): https://nvlpubs.nist.gov/nistpubs/specialpublications/NIST.SP.800-207.pdf
- The executor's identity holds only the Graph permission the action needs. Graph's group permissions cover every group in the tenant, so the group allowlist in the executor's code is the real limit (proposal B7, threat row E4). `GroupMember.ReadWrite.All`, for example, is listed as "Read and write all group memberships": https://learn.microsoft.com/graph/permissions-reference#groupmemberreadwriteall
- Narrowing the identity itself, for example a role such as Groups Administrator scoped to an administrative unit and assigned to the executor's service principal, is looked at in M2. Microsoft documents the option (it needs Entra ID P1 or P2, and Directory Readers at tenant scope): https://learn.microsoft.com/entra/identity/role-based-access-control/manage-roles-portal#assign-roles-with-administrative-unit-scope. Not checked against this design yet.
- Secretless agent identity is the direction for the agents' own keys. Not designed yet.
- A request that would need an agent to hold a credential for the resource is a design change and gets an ADR.
