# Plan: Workshop, ADR 0008 and the issue registry (docs only)

Accepted by Will on 2026-10-21, after the reviewer's read, with option A for all four decisions and two Items fixed in this PR (P-4, P-6). A Workshop change, outside the milestone plans. The brief came from the reviewer chat (`Dev\pr-in-progress\ADR_Docs_Brief.md`, outside the repo, SHA-256 `0fcf8207c8d33671f673f4455fbddcacf5fe3ee20d4f1251cd95a535e0e150e8`).

- PR title: `Workshop: ADR 0008 and the issue registry`.
- Branch: `docs/adr-0008-and-issue-registry`, off `main` at `4a35a6b` (the merge of #18).
- Intent: none. This is not a milestone or a feature.

## Context

Two things decided with Will on October 19 to 21 are not yet in the repo:

1. **Where enforcement sits.** The B12 live check showed that a guard living in the requester's own setup fails when the requester comes in another way. The engine has the same shape: an agent asks for an action on an Entra group. ADR 0008 writes down that the executor, not the agent, is the control.
2. **How review issues are graded and tracked.** The review records use Severity and Deferred, and parked issues live in the handoff and the reviewer chat. The new `docs/reviews/README.md` and `docs/reviews/issue-registry.md` give grades (High, Low, Nit), one registry for every issue, fix days, and Code's Items section.

## Found while planning

- **The source hashes match the brief.** `README.md` `a2fc4a476cc53497c003c6c9619598e6a7a740f9da4b0ecebaf7d8155d6fa0a8`, `issue-registry.md` `fb16a359770406e712f1505d20d18dd999bb04b92451ab036f83a95ea1d9fc41`. Both are plain ASCII with LF endings.
- **The executor identity is not scoped to groups (decision 1).** The brief's draft said "Its identity is scoped to the allowlisted groups (B7)". Proposal B7 and threat row E4 say Graph group permissions are broad, so the allowlist in code is the real limit. Microsoft's Graph permissions reference agrees: `GroupMember.ReadWrite.All` covers memberships "for all groups" (https://learn.microsoft.com/graph/permissions-reference#groupmemberreadwriteall). The documented way to narrow the identity itself is an Entra role such as Groups Administrator scoped to an administrative unit, which can be assigned to a service principal; it needs P1 or P2 and Directory Readers at tenant scope (https://learn.microsoft.com/entra/identity/role-based-access-control/manage-roles-portal#assign-roles-with-administrative-unit-scope). Not checked against this design.
- **"B7" means two things.** Proposal B7 is Architecture (the Executor row); threat row B7 is "a PR is merged while CI is red", which the registry cites (#18 R1-2). The ADR writes "proposal B7".
- **The incident date differs (decision 2).** The brief says 2026-10-12, and git dates the live check's record to 2026-10-12 (`171b607`). Threat row B12, `CLAUDE.md` and the #14 plan say 2026-10-13.
- **Proposal B9 would go stale (decision 3).** Its Review row in "Working with Claude Code" said the review rules have "a strict meaning of 'Important'".
- **The root `README.md` (decision 4)** has a row for the review records in `docs/reviews/`, where the registry also lives.
- **The proposal header** said October 4 while its last change log entry was October 11.

## Decisions taken

| # | Decision | Taken | Not taken |
|---|---|---|---|
| 1 | The ADR's line on the executor identity | **A.** Only the Graph permission the action needs; Graph's group permissions cover every group, so the allowlist in code is the real limit (proposal B7, threat row E4); narrowing the identity itself, for example a role scoped to an administrative unit, is looked at in M2. With the two Microsoft links | B: the brief's wording. C: A without the administrative unit line |
| 2 | The incident date | **A.** 2026-10-12 in the ADR. The three "2026-10-13" lines go to the registry as a Docs Nit for the fix day | B: fix the three lines here. C: 2026-10-13 |
| 3 | Proposal B9, Review row | **A.** Fixed in this PR | B: fix day |
| 4 | Root `README.md` | **A.** The row names the issue registry too | B: leave it |
| P-4 | The nit cap in `CLAUDE.md` Review rules | **Fixed in this PR.** "At most five nits; summarise the rest as a count." becomes "Report every nit; the registry holds them." | Fix day |
| P-6 | Proposal A5 step 5 said "ReQ's executor" | **Fixed in this PR:** "The engine's executor" | Fix day |

## Changes

1. **Copy two files exactly** with `cp` in Git Bash. Neither is a guard file, so a shell copy is allowed, and it avoids a rewrite by a file tool.
   - `README.md` to `docs/reviews/README.md` (replaces the October 18 version)
   - `issue-registry.md` to `docs/reviews/issue-registry.md` (new)
   - SHA-256 three times: the source before, the working file after, the committed blob (`git show HEAD:<path> | sha256sum`). On any mismatch: write nothing more, stop, expected and actual hashes in the handoff.
2. **`docs/adr/0008-enforcement-where-the-action-executes.md`**, in the format of 0001 to 0007, Status Accepted. Context: the B12 live check. Decision: enforcement sits where the action executes; the executor is the only holder of credentials for the resource; the requester's checks are a second layer; the Workshop follows the same rule. Consequences: the executor is NIST SP 800-207's policy enforcement point; the identity line per decision 1; secretless agent identity as the direction; a request that would need an agent to hold a credential gets an ADR.
3. **`docs/adr/README.md`**, the row for 0008.
4. **`docs/ReQ_Proposal.md`**: A10 (the Policy Enforcement Point cell), A5 step 5 (the sentence from the brief, and "The engine's executor", P-6), B9 Rules ("No secrets in Claude's context"), B9 Review row (decision 3), the header date and a change log entry.
5. **`CLAUDE.md`**: the Reviews row, a Workflow line for the Items section, the Important line replaced by the grades, and the nit cap replaced (P-4).
6. **`docs/plans/2026-10-19-workshop-policy-skills.md`**: "four live checks" becomes "three live checks ... and deferred two" (registry #18 F-8).
7. **The root `README.md`**: the review records row names the registry (decision 4).
8. **This plan**, with a drift section.

No code, test, hook, CI, settings, lock or guard file changes. No sweep: no control changes.

## Steps

The branch is checked in the same command as every commit.

1. The branch, off `main` after `git pull --ff-only`.
2. This plan committed (`docs:`). Both gitleaks scans, push, a draft PR so the number exists.
3. The two copies and their first two hash checks, then changes 2 to 7 (`docs:`). The third hash check on the committed blobs.
4. The checks below, results in the drift section and the handoff (`docs:`).
5. Both gitleaks scans, push, the PR body, the PR marked ready.
6. The handoff overwritten with the build result, ending with Items.

**Agents:** none. No verifier: a docs-only change with nothing to test beyond the commands below. Review is never the building session.

## Verification

- `npm run typecheck`, `npm run lint`, `npm test`, `ZTAI_REQUIRE_SHELLS=1 npm run test:hooks`: the same counts as `main` after #18 (471 engine; 209 hook tests on Windows, 208 pass, 1 skipped).
- `gitleaks git` and `gitleaks dir .`: both clean.
- Hashes: both copies equal to the brief's SHA-256 at all three points.
- ASCII: every changed file is printable ASCII and newlines only.
- Guard files: `git diff --stat 4a35a6b -- :/.claude :/.githooks :/.github :/package.json :/eslint.config.mjs :/.gitignore` prints nothing.
- Whole diff: `git diff --stat 4a35a6b` lists only the expected files.
- Not run: `npm ci` (no dependency change) and `npm run sweep` (no safety control changed). CI runs the rest on Linux.

## Drift from the plan

Kept current as the build goes.

- **The PR is #19.** The plan commit (`3518d7b`) was made before the number existed, so its subject has no number.
- **Proposal B9's Review row also said "a cap on nits",** which P-4 removes. It now reads "grades (High, Low, Nit; `docs/reviews/README.md`), every nit reported", in the same edit as decision 3.
- **The ASCII check found three non-ASCII lines in the proposal,** all in B1 (the middle dots between milestones, lines 316 to 318). They are on `main` already (`git show 4a35a6b:docs/ReQ_Proposal.md` has the same three), and every line this PR adds is ASCII. Not changed here: B1 is outside the brief. Logged as P-8.
- **The build result** (Windows 11, Node 24.21.0, at `7cccb91`):
  - Copy check: SHA-256 of both sources, both working files and both committed blobs equal to the brief's (`a2fc4a47...fa0a8`, `fb16a359...fc41`).
  - `npm run typecheck` and `npm run lint` clean. `npm test`: 471 pass, 0 fail. `ZTAI_REQUIRE_SHELLS=1 npm run test:hooks`: 209 tests, 208 pass, 0 fail, 1 skipped (the file-permission case). The same counts as after #18.
  - Guard files: the `git diff --stat 4a35a6b -- :/.claude :/.githooks :/.github :/package.json :/eslint.config.mjs :/.gitignore` check prints nothing.
  - Whole diff against `4a35a6b`: 9 files, the ones listed under Changes.
  - gitleaks: both scans clean before each push.
- **The fix commit, after the reviewer's round 1** (`docs/reviews/PR-19.md`): R1-1, ADR 0008 now quotes `GroupMember.ReadWrite.All` by its display text, "Read and write all group memberships" (the "for all groups" wording was the `GroupMember.Read.All` entry's; "Found while planning" above keeps the text as read). Three files copied by hash: `docs/reviews/PR-19.md` (new, `8c158e71...4833`), `docs/reviews/issue-registry.md` (`ed0dbf7a...167f`, with #19's Items and R1-1) and `docs/reviews/README.md` (`5f595b7a...705e`, `P-n` IDs).

## Items

In the registry's fields (`docs/reviews/README.md`, section 4). Suggested grades; Will and the reviewer decide.

| ID | Kind | Grade | Area | Impact | Issue | Decision | When |
|---|---|---|---|---|---|---|---|
| P-1 | Docs | High | Docs | Product | The brief's ADR draft said the executor identity is "scoped to the allowlisted groups"; proposal B7, threat row E4 and Microsoft's Graph reference say Graph group permissions are tenant-wide and the allowlist in code is the limit | Fixed in this PR (decision 1) | This PR |
| P-2 | Docs | Nit | Docs | Docs | Threat row B12, `CLAUDE.md` and the #14 plan date the lock-file write 2026-10-13; git dates its record 2026-10-12 (`171b607`) | Parked (decision 2) | Fix day |
| P-3 | Docs | Nit | Docs | Docs | Proposal B9's Review row said "a strict meaning of 'Important'", stale once `CLAUDE.md` uses grades | Fixed in this PR (decision 3) | This PR |
| P-4 | Docs | Low | Workshop | Workshop | `CLAUDE.md` capped nits at five and summarised the rest as a count, while the registry holds every issue | Fixed in this PR | This PR |
| P-5 | Docs | Nit | Docs | Docs | Registry rows #18 F-4, F-5 and F-8 say "Settled by: This PR"; after the merge that names no PR | Parked: the reviewer's next registry update writes the PR number | Next registry update |
| P-6 | Docs | Nit | Docs | Docs | Proposal A5 step 5 said "ReQ's executor"; A10 and ADR 0008 say the engine's executor | Fixed in this PR | This PR |
| P-7 | Hardening | Nit | Workshop | Workshop | Code's handoff layout (Status, Checks, What changed, Open items) had no Items part | Items is the handoff's last part, before the line to the reviewer; Code's memory note updated | This PR |
| P-8 | Docs | Nit | Docs | Docs | Proposal B1 has three non-ASCII middle dots (lines 316 to 318), so the brief's check "every changed file is printable ASCII" fails on the proposal for lines this PR doesn't touch | Parked: outside the brief | Fix day |
