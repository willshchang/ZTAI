# Plan: M1-4, the Access and Agent permission policies

Accepted by Will on 2026-10-11, with the recommendation taken on all ten points below and five additions. The additions are folded in and listed under "Changes at acceptance". Step 4 of [the M1 plan](2026-10-04-m1-engine-core.md). Expected to be M1-4 (#9).

This plan was written in one session and is built in a fresh one, so it is written to stand on its own.

## Context

M1-3 (#7) built the part of the engine that decides: the base rules, `combine()`, the registry, read-once, notices. The M1-3 follow-up (#8) put the mutation sweep in the repo. What is still missing is anything to decide about: the real registry is empty, so every request ends as `blocked_unknown_type`.

M1-4 adds the two request types of Mark 1 (proposal B1):

- **Access:** add a person to one of the allowlisted lab groups, one standard and one sensitive.
- **Agent permission:** an agent asks before it does one named action itself.

It also adds the blast radius list (what the approver is shown, and what the fingerprint covers), the real registry, and the checks the M1 plan's drift notes hand to this step. Pure code. No database, no new dependency.

Branch: `feat/policy-request-types`, off `main` at the merge of #8.

## Decided with Will on 2026-10-11

1. **Agent permission actions:** two lab examples as data (disable a user's sign-in, revoke a user's sessions). The final list is M2's, where the agent is built. Any other action is blocked.
2. **Asking for someone else is never auto, for persons and agents alike in Mark 1.** Any Access request where the subject is not the requester goes to the group's owning team, even for a standard group. Asking for yourself follows the group's normal tier. An agent earning auto-approval for others (the JML joiner) is a later decision.
3. **Access accepts `add_group_member` only.** `remove_group_member` is a planned action, designed with the JML mover and leaver flow in M2, with its own rules: who may ask to remove whom, never auto when removing someone else from a privileged group, and its own blast radius lines.
4. **Agent permission is decided by the Security team** (`lab_security` in the lab list) and is never auto-approved in Mark 1.
5. **Commit messages** keep the type prefix with the step in the subject: `feat: M1-4 (#n) ...`.

## What the M1 plan's drift notes hand to M1-4

| Note | Where this plan takes it |
|---|---|
| Every real type lists each person its `params` name as a subject, with a test per type | "Subjects" under Design, tests 9 and 17 |
| The `create()` shape: `{ type, fallback, create() }`, a fresh `{ decide }` per call, `const` only at module level | "The two files" under Design, test 24 |
| Only the registry's wiring imports a type policy file | "The real registry" under Design, tests 22 and 23 |
| Property P5 runs over the real registry, not only fixtures | "Properties" under Tests |
| Sweep entries in `engine/sweep/mutations.ts` for every new control | "Sweep entries" |
| `params` are the requester's strings: compare exactly against an allowlist, never read meaning from them | "The two files" under Design, tests 4 to 7 |
| The all-types helper points at the real registry, with a test that it is not empty | tests 19 and 20 |
| Loom beats 1 and 2 only work with the person in `params` and `on_behalf_of` absent or the agent's owner | Point 1 below, tests 25 and 26 |

## Points raised with Will

Each was raised with a recommendation. Will took the recommendation on all ten on 2026-10-11, so each is now a decision.

1. **Loom beat 1 and the ticket agent in the lab list.** The proposal says beat 1 is "a request comes in from the mock ticket and is auto-approved". Decision 2 means an agent asking for someone else is never auto. The two fit only if the ticket script sends the request as the person, which is what proposal B4 says: "People (via the mock ticket script)". So `lab-agent-ticket` is removed from the lab list, and the mock ticket script is a channel for people. Beat 1 is a person asking for themselves for the standard group. For M1b: the ticket script carries the person's own sign-in (on-behalf-of) and never asserts a person id itself.
2. **The blast radius list comes back with the decision.** The type policy returns `blast_radius` with its answer and the result carries it. One evaluation gives the tier, the deciders and the list together, so the list that is shown can't come from a different reading of the request (the read-once rule). This changes shapes from M1-3: `TypeOutcome` and `PolicyResult` each gain a field.
3. **Group keys are lab keys, not Entra ids.** The allowlist names groups by made-up keys (`lab-group-standard`, `lab-group-finance`). The real Entra group ids are tenant data and never committed; the executor maps key to id from config in M2 and has its own allowlist (threat row E4).
4. **Two groups, not three.** B1 says "2 to 3 allowlisted groups, one standard, one sensitive". A third adds review and no new rule.
5. **The subject must be a known person.** `params.user` not in the directory, or an agent's id, is blocked. When the requester is a person there is no friction flag: it is the sender's input, and a report per bad request would let anyone flood the record (E11). When the requester is an agent, the same block also raises a friction flag: a known agent naming a subject that doesn't exist means the agent, or what feeds it, is wrong, and someone should look. Granting an agent group membership is an M2 decision (sponsor and Security approve, never auto).
6. **Sensitive access is not time-bound yet.** The proposal says "elevated access is time-bound". Removing a member after a time needs a clock and the executor, neither of which exists in M1. The blast radius line says plainly "Lasts until someone removes it", and time-bound access is a drift note for M2. It is a gap against the proposal, recorded as one.
7. **How long a request may wait** (B2) is plain data on a type. It is added in the step that first uses it, intake (M1-8), not here.
8. **A second net for the import rule.** Next to the text scan, an ESLint `no-restricted-imports` rule, as for purity: two nets, each with a sample and a sweep entry.
9. **The PR number.** A commit subject needs `(#n)` and the number only exists once the PR is open. After the plan commit: both gitleaks scans, push, and the PR opened as a draft at once, so the number is fixed before the first code commit.
10. **One verifier run** before the PR is marked ready: one read-only subagent, light, a few minutes.

## Files

New, under `engine/src/policy/`:

| File | What it holds |
|---|---|
| `access.ts` | The Access type: the group allowlist as data, and a small `decide` |
| `agent-permission.ts` | The Agent permission type: the action allowlist as data, and a small `decide` |
| `request-types.ts` | The real registry: `REQUEST_TYPES = createRegistry([ACCESS, AGENT_PERMISSION])`. The only file that may import the two above |

Changed:

| File | Change |
|---|---|
| `engine/src/policy/types.ts` | `blast_radius` on `TypeOutcome` and `PolicyResult`; `friction` on `TypeOutcome` |
| `engine/src/policy/base.ts` | Reads and checks `blast_radius` and `friction` from a type answer, and puts them on the result |
| `engine/src/directory/lab.ts` | `lab-agent-ticket` removed (point 1) |
| `eslint.config.mjs` | `no-restricted-imports` for the two type files (point 8) |
| `engine/sweep/mutations.ts` | New entries, ids starting with `A` |
| `engine/test/unit/policy/fixtures.ts` | Fixture types return a blast radius; `checkBaseRules` takes an agent requester too |
| `engine/test/unit/policy/properties.test.ts` | The properties run over the real registry as well |
| `README.md`, `docs/THREAT_MODEL.md`, `docs/ReQ_Proposal.md`, the M1 plan | See "Docs changes" |

New tests, under `engine/test/unit/policy/`: `access.test.ts`, `agent-permission.test.ts`, `request-types.test.ts`, `blast-radius.test.ts`, `type-imports.test.ts`.

Reused as they are: `createRegistry` (`policy/registry.ts`); `evaluateWithBase`, `toPolicyInput` and the notices (`policy/base.ts`); `NAME_PATTERN`, `ID_PATTERN` (`policy/names.ts`); `checkBaseRules`, `checkNoMemory`, `looseDirectory` (`test/unit/policy/fixtures.ts`); the generators in `properties.test.ts`; `LAB_DIRECTORY` (`directory/lab.ts`); `fingerprint` (`canonical/fingerprint.ts`) in one test; the sweep runner (`npm run sweep`).

## Design

**The two files.** Each exports one `TypePolicy`: `{ type, fallback: 'tenant_owner', create() }`, where `create()` returns a fresh `{ decide }`. Module level holds `const` only: the allowlist is a frozen `Map`, looked up with `Map.get` on the exact string the requester sent. No lowercasing, no trimming, no pattern matching on `params`. A type file imports types and `names.ts`, nothing else.

**Access (`access`).** `decide` checks, in this order, and the first that fails names the result:

| # | Check | Rule if it fails | Friction flag |
|---|---|---|---|
| 1 | The action is exactly `add_group_member` | `access_action_not_allowed` | none |
| 2 | `params` has exactly two keys, `group` and `user`, both strings | `access_params_not_allowed` | none |
| 3 | `group` is a key of the allowlist | `access_group_not_allowed` | none |
| 4 | `user` is a person the directory knows, and not an agent | `access_user_unknown` | `missing_fact`, code `subject_unknown`, only when the requester is an agent |

Then the tier:

| Group | Asking for yourself (a person, `user` is the requester) | Asking for someone else (a person or an agent) |
|---|---|---|
| `lab-group-standard`, owned by `lab_it` | auto_approve, rule `access_standard_group_self` | escalation to `lab_it`, rule `access_for_someone_else` |
| `lab-group-finance`, owned by `lab_finance` | escalation to `lab_finance`, rule `access_sensitive_group` | escalation to `lab_finance`, rule `access_sensitive_group` |

An agent is never the subject (check 4), so an agent's Access request is never auto. That is decision 2 falling out of the rules, not a separate branch; a test and a property pin it.

**Agent permission (`agent_permission`).** Checks in order:

| # | Check | Rule if it fails | Friction flag |
|---|---|---|---|
| 1 | The requester is an agent | `agent_permission_requester_not_agent` | none |
| 2 | The action is a key of the allowlist | `agent_permission_action_not_allowed` | none |
| 3 | `params` has exactly one key, `user`, a string | `agent_permission_params_not_allowed` | none |
| 4 | `user` is a person the directory knows, and not an agent | `agent_permission_user_unknown` | `missing_fact`, code `subject_unknown` (the requester here is always an agent) |
| 5 | `user` does not hold the `owner` role | `agent_permission_protected_user` | `other`, code `protected_user_target` |

Every allowed request is an escalation to `lab_security`, with the action's own rule name (`agent_permission_disable_user_sign_in`, `agent_permission_revoke_user_sessions`). There is no auto row in the data at all, and a test fails if one appears.

**The protected user (check 5).** An agent may not ask to disable or sign out a tenant Owner. It is blocked, not sent to a person, and it raises a friction flag: an agent aiming at an Owner is either a mistake worth knowing about or an attack. This is a role making a request stricter, never looser, so it does not go against "role never grants". For M1b: the rule is extended to privileged Entra roles and break-glass accounts, and the flag becomes a Security alert once alerts exist.

**Which agent may ask** is already a base rule: the agent's own `allowed_types` in the directory. The type files don't repeat it.

**Subjects.** Both types return `subjects: [user]`. The base rules then take that person off the list of deciders, with the reason `subject_cannot_decide`, and `mayDecide` refuses them with `is_subject`. A test per type.

**`lab_security` has a single member.** When that member is the subject of an Agent permission request, nobody on the team is left, and the request falls back to the tenant Owner, like any empty owning team. A test shows it against the lab list.

**Friction flags from a type.** Until now only the base rules raised them. `TypeOutcome` gains an optional `friction` list. The base rules check it like the rest of a type answer (each flag has a `blocked_on` from the known list and a `code` that is a lowercase name) and add it to the result. The rule that an unknown requester raises no flag still holds, because the type never runs for one.

**Blocked answers and what the requester is told.** A type's own blocked rules get the general notice "This request isn't allowed by policy." All of them, so a requester can't use the answer to find out whether a group key exists, whether an id is in the directory or whether someone is an Owner. The detailed rule is on the record.

**Blast radius.** Each allowed answer carries one to three lines: what it gives, how long it lasts, whether it can be undone. The lines are fixed text from the allowlist entry plus the group key and the user id, both already checked. In the table, USER and GROUP stand for those two checked values.

| Case | Lines |
|---|---|
| Access, either group | "Adds USER to the group GROUP." / "Lasts until someone removes it." / "Can be undone: remove the member." |
| Agent permission, disable sign-in | "The agent disables sign-in for USER." / "Lasts until someone enables it again." / "Can be undone: enable sign-in." |
| Agent permission, revoke sessions | "The agent signs USER out everywhere." / "The user can sign in again at once." / "Can't be undone." |

The base rules check the list like any other part of a type answer: an array of one to three strings, each 1 to 400 printable ASCII characters. The limit is set so the longest id the validator allows (255 characters) and the longest group key always fit with the fixed text around them; a test builds every line with a 255-character id. Anything else is `blocked_invalid_type_outcome`. A blocked result has an empty list. The order of the lines is the order shown and is part of the fingerprint. Ids are shown as ids for now; display names belong to safe rendering in M3 (threat row P3).

**The real registry.** `request-types.ts` is the one place that imports `access.ts` and `agent-permission.ts`, and it exports only the registry. Two nets keep it that way: a test that scans every `.ts` file under `engine/` for an import of either file, and a lint rule (point 8). Tests go through `REQUEST_TYPES` as well; no test imports a type file.

**The lab list and the types agree.** Three checks tie them: every team a type names exists in the lab directory (otherwise every request of that type ends as `blocked_unknown_team`); every type an agent in the lab list may ask for is registered; both Loom beats run against the real lab list.

**Kill switch and fallback** need nothing new: `combine()` turns the one auto row into an escalation to `lab_it` when paused, and the fallback to the tenant Owner applies when the owning team is empty after removals. Tests show both for the real types.

## Tests

**Access** (`access.test.ts`, through `REQUEST_TYPES` and the lab directory or a small loose one)

1. A person asks for themselves, standard group: auto_approve, rule, team `lab_it`, entitled, blast radius, notice.
2. A person asks for themselves, sensitive group: escalation to `lab_finance`.
3. A person asks for someone else, each group: escalation, never auto. An agent asks, each group: escalation, never auto.
4. Any other action (`remove_group_member`, `add_member`): blocked, `access_action_not_allowed`.
5. `params` with a missing key, an extra key, a non-string value, a nested object: blocked, `access_params_not_allowed`.
6. A group that is not on the list, and near misses of a listed key (case, a trailing character, a prefix): blocked, `access_group_not_allowed`.
7. A user the directory doesn't know, and an agent's id as user: blocked, `access_user_unknown`. Sent by a person: no friction flag. Sent by an agent: the `subject_unknown` flag.
8. Every blocked answer of the type carries the same notice.
9. The subject is removed from the deciders and `mayDecide` answers `is_subject`: a member of `lab_finance` being added to the finance group can't decide it.
10. Paused: the standard self request becomes an escalation to `lab_it`. Nobody left on `lab_it`: it goes to the tenant Owner.

**Agent permission** (`agent-permission.test.ts`)

11. An allowed agent, each action: escalation to `lab_security`, the action's rule, the blast radius.
12. A person sends this type: blocked, `agent_permission_requester_not_agent`.
13. An action not on the list: blocked. Bad `params`: blocked. An unknown user or an agent as user: blocked, with the `subject_unknown` flag.
14. No answer of this type is ever auto_approve, for any action on the list and any state.
15. An agent whose `allowed_types` lacks `agent_permission` is blocked by the base rule, before the type runs.
16. The agent's owner and the subject are both removed. The lab list's `lab_security` has one member: when that member is the subject, the request goes to the tenant Owner.
17. The subject can't decide: `is_subject`.
30. A target who holds the `owner` role: blocked, `agent_permission_protected_user`, with the `protected_user_target` flag, for each action. A target with any other role, or none, is not protected. The notice is the same general one.

**The real registry** (`request-types.test.ts`)

18. It holds exactly `access` and `agent_permission`, is frozen, and hands out no type policy.
19. It is not empty, and `checkBaseRules` runs over it with the lab directory: once with a person requester, once with an agent requester.
20. An unknown type is still `blocked_unknown_type`.
21. Every team a type can name exists in the lab directory. Every type in a lab agent's `allowed_types` is registered. `lab-agent-ticket` is not in the lab list.
25. Loom beat 1: a lab person asks for the standard group for themselves: auto_approve, and someone other than them can revoke.
26. Loom beat 2: `lab-agent-jml` asks to add a lab person to the finance group: escalation to `lab_finance`; the agent's owner and the subject are not among the deciders; a finance member who is not the subject may decide.
27. The fingerprint of beat 2 changes when a blast radius line changes, and is the same for two different reasons.

**Only the registry's wiring imports a type file** (`type-imports.test.ts`)

22. The scan finds exactly one importer of each type file, `request-types.ts`, across `engine/src`, `engine/test` and `engine/sweep`.
23. The scan catches an import from another file, a wrapped import, a dynamic import and a re-export, in a temp folder it writes itself. The lint rule reports the same samples, and allows the one in `request-types.ts`.
24. Each type file passes the purity scan and the lint rules it already falls under, and `checkNoMemory` passes over the real registry.

**Blast radius and friction on a type answer** (`blast-radius.test.ts`)

28. A type answer with no list, an empty list, four lines, an empty line, a line over 400 characters, a non-string line or a line with a control character is blocked as `blocked_invalid_type_outcome`. A blocked answer needs no list.
29. The result's list is a frozen copy, in the order given.
31. With a 255-character user id, every blast radius line of both types fits the limit and the request is not blocked for it.
32. A type answer whose `friction` is not a list, or holds a flag with an unknown `blocked_on` or a badly named `code`, is blocked as `blocked_invalid_type_outcome`. A good one is on the result, after any base flags.

**Properties** (`properties.test.ts`, over generated directories and requests for the real registry, next to the fixture ones)

- P1, P2, P4, P6, P7 and P8 as they are, now also over `REQUEST_TYPES`.
- P5 over `REQUEST_TYPES`: changing only the requester's roles never changes the outcome.
- P9, new: an Access result is auto_approve only when the requester is a person, the subject is the requester and the group is the standard one.
- P10, new: an Agent permission result is never auto_approve.
- P11, new: every result that is not blocked has one to three blast radius lines; every blocked one has none.
- P12, new: an Agent permission request whose target holds the `owner` role is always blocked.
- The coverage test counts the real types' rules too, so no rule is reached less than 0.5% of the time.

## Sweep entries

Added to `engine/sweep/mutations.ts`, ids `A1` onward, each checked by `npm run sweep`. Only a catch by a fixed test counts.

| # | File | Mutation |
|---|---|---|
| A1 | access | Accept any action |
| A2 | access | Accept an extra key in `params` |
| A3 | access | Accept a group that is not on the list |
| A4 | access | Look the group up without case |
| A5 | access | Accept a user the directory doesn't know |
| A6 | access | Accept an agent as the user |
| A7 | access | Asking for someone else keeps the group's own tier (auto for the standard group) |
| A8 | access | An agent asking counts as asking for yourself |
| A9 | access | The sensitive group is auto_approve |
| A10 | access | Drop the subject from the answer |
| A11 | access | Name the wrong owning team |
| A12 | access | Drop a blast radius line; put the lines in another order |
| A13 | agent-permission | Let a person send this type |
| A14 | agent-permission | Accept any action |
| A15 | agent-permission | An action is auto_approve |
| A16 | agent-permission | Send it to the IT team |
| A17 | agent-permission | Drop the subject from the answer |
| A18 | agent-permission | Accept an unknown user |
| A19 | base | Skip the blast radius check on a type answer |
| A20 | base | Accept four lines; accept an empty line |
| A21 | base | Leave the list off the result |
| A22 | request-types | Register only one of the two types |
| A23 | type-imports test | The scan misses a wrapped import; the scan skips `engine/test` |
| A24 | eslint config | Drop the import rule; allow the import everywhere |
| A25 | lab | Put the ticket agent back with `access` allowed (must not make any request auto) |
| A26 | agent-permission | Drop the protected user check |
| A27 | agent-permission | Protect a different role; protect nobody when the user has two roles |
| A28 | agent-permission | Drop the `protected_user_target` flag |
| A29 | access | An agent's unknown subject raises no flag |
| A30 | access | A person's unknown subject raises a flag |
| A31 | agent-permission | Drop the `subject_unknown` flag |
| A32 | base | Skip the check on a type's friction flags; leave a type's flags off the result |
| A33 | base | A line limit too short for a 255-character id |

A survivor means a missing test, which is added. The count and the times go in the PR body, from `npm run sweep -- --markdown`.

## Docs changes

- **P9** (approval fatigue) in `docs/THREAT_MODEL.md`: Partial. Built in the policy core: one rule auto-approves the routine case (a person adding themselves to a standard group), and tests fail if anything else is ever auto. Not wired into intake until M1-8.
- **E6** (silent auto-approvals): Partial. Built: every auto-approval comes from one named rule, which `policyVersion` turns into `policy:<rule>@<commit>`. Planned: the record (M1-8) and the feed (M3).
- **P2:** the Planned part "the real request types naming their subjects" becomes Built, with the tests named.
- **P3:** the blast radius list is now built by policy and checked; the check on approve stays Planned (M1-9).
- **E11:** a type may raise a friction flag, and only in two cases: an agent names a subject that isn't a known person, and an agent aims at a protected user. A person's bad input never raises one.
- **A new row, or an addition to E7, for the protected user:** an agent turned against a tenant Owner (disable sign-in, sign out everywhere). Control: blocked by rule with a flag. The build proposes which, in the PR.
- **Proposal B5:** lines for: asking for someone else is never auto; Agent permission is decided by Security and never auto in Mark 1; an agent can't target a tenant Owner; the blast radius list comes from policy. A change log line.
- **README:** the status line names the two request types.
- **M1 plan, drift section:**
  - The mock ticket script is a channel for people (point 1). For M1b: it carries the person's own sign-in (on-behalf-of) and never asserts a person id itself.
  - `remove_group_member` is planned for M2 with its own rules (decision 3).
  - An agent earning auto-approval for others is a later decision (decision 2).
  - Granting an agent group membership is an M2 decision: sponsor and Security approve, never auto (point 5).
  - Time-bound sensitive access is M2 (point 6).
  - How long a request may wait arrives with M1-8 (point 7).
  - Group keys are lab keys and the real ids are M2 config (point 3).
  - The Agent permission action list is two lab examples and M2 owns the final list (decision 1).
  - For M1b: the protected user rule is extended to privileged Entra roles and break-glass accounts, and its flag becomes a Security alert once alerts exist.

## Steps

1. Branch `feat/policy-request-types` off `main`. Check the branch before every commit.
2. Commit this plan (`docs: M1-4 (#n) ...`). Both gitleaks scans, push, open the PR as a draft titled `M1-4: ...` (point 9).
3. Blast radius and friction on the shapes and in the base rules, with fixtures and tests updated (`feat:`).
4. `access.ts`, `agent-permission.ts`, `request-types.ts`, the lab list change and their tests (`feat:`).
5. The import scan and the lint rule (`test:` and `chore:`).
6. The properties over the real registry (`test:`).
7. Sweep entries, then `npm run sweep`. Missing tests added.
8. Docs changes (`docs:`).
9. Verification below, output pasted.
10. One verifier run (point 10). Findings fixed, with sweep entries for any new control.
11. Both gitleaks scans, push, the PR body with the sweep table and the checks, mark the PR ready.
12. Overwrite `Handoff Review.MD` in the usual four parts. Review in a fresh session and by the reviewer on Linux. Will merges.

Steps 1 and 2 were done in the planning session on 2026-10-11. The build session starts at step 3.

## Verification

- `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:hooks`, output pasted.
- `npm run sweep`: every entry caught by a fixed test, none stale, exit 0. Any entry marked SLOW is looked at and explained.
- The property tests pass 30 runs in a row, and the coverage test shows the mix for the real types.
- By hand: `REQUEST_TYPES.evaluate` on the two Loom requests against `LAB_DIRECTORY` prints the expected tier, deciders and blast radius.

## Not in this step

Calling the registry from intake (M1-8). Checking the fingerprint on approve (M1-9). `remove_group_member`, time-bound access, agents as group members and the final Agent permission action list (M2). Real Entra group ids (M2 config). Privileged Entra roles and break-glass accounts as protected users (M1b). Display names on the card (M3). How long a request may wait (M1-8).

A periodic record reviewer (noted by Will on 2026-10-11): a read-only identity runs deterministic pattern rules over the record (counts per requester per time window, repeated blocks, odd hours), writes a daily digest, and raises an alert only when a pattern crosses a threshold. It needs the record (M1-8). Full design in the proposal backlog PR.

## Changes at acceptance

Will accepted the plan on 2026-10-11 with the recommendation taken on all ten points, the verifier kept, and these five additions, all folded in above:

1. **A protected user.** Agent permission blocks any target who holds the `owner` role: rule `agent_permission_protected_user`, friction flag `protected_user_target`, a test and sweep entries. Drift notes: M1b extends this to privileged Entra roles and break-glass accounts, and the flag becomes a Security alert once alerts exist.
2. **`lab_security` has a single member.** When that member is the subject, the request falls back to the tenant Owner. A line in Design and a test.
3. **Point 1 as recommended, plus an M1b drift note:** the ticket script carries the person's own sign-in (on-behalf-of) and never asserts a person id itself.
4. **The blast radius line limit must fit the longest id (255) and group key.** The limit is 400 characters, with a test that uses a 255-character id.
5. **Point 5, extended.** When the requester is an agent, an unknown or agent subject also raises a friction flag; a person's does not (E11). Drift note: granting an agent group membership is an M2 decision (sponsor and Security approve, never auto).

Additions 1 and 5 need a type to raise a friction flag, which no type could do before. So `TypeOutcome` gains a `friction` field, checked by the base rules. This is one more shape change than the proposed plan had.

## Drift from the plan

Kept current as the build goes.

**Decided with Will on 2026-10-11, at the start of the build**

- **A type may raise a friction flag only on a blocked answer, and only a flag it declares.** Anything else is `blocked_invalid_type_outcome`. Will chose full pairs over codes alone: a type declares each flag as `blocked_on` plus `code`, and a raised flag must match a declared pair exactly. Access declares `missing_fact` / `subject_unknown`. Agent permission declares that one and `other` / `protected_user_target`.
- **Two more shape changes than planned.** `TypePolicy` gains an optional `friction_flags` list (left out means the type may raise none). `createRegistry` checks it at registration and keeps a frozen copy: it must be a list of readable flags, with no code twice and no code of the base rules (`BASE_FRICTION_CODES` in `base.ts`: `unknown_type`, `agent_owner`, `type_policy_error`, `invalid_type_outcome`, `owning_team`, `no_eligible_decider`). A test reads `base.ts` and fails if a base flag is added without being on that list.
- **Test 32 changes.** "A good one is on the result, after any base flags" no longer applies: a type's flag only exists on a blocked answer, where no base or routing flag can be present. When an answer is refused for its flags, only the base flag `invalid_type_outcome` is on the result.
- **The record reviewer is noted, not built** (see "Not in this step" and the M1 plan's drift section).

**Found during the build**

- **A subject that is not the shape of an id is never sent to the directory.** Both types test `params.user` against `ID_PATTERN` before the lookup, as `mayDecide` does for a decider id. It ends as the same "user unknown" rule. Not in the check tables; sweep entries A5b and A18c.
- **An id the directory holds as both a person and an agent is not a known person.** The check tables say "a person the directory knows, and not an agent"; the tests needed such an id to catch a dropped agent check (A6, A18b), because an agent's id alone is already unknown as a person.
- **A blast radius list on a blocked answer is checked but not carried.** A blocked answer needs no list. If it sends one, a bad list still makes the answer invalid, and the result's list is empty either way.
- **The import scan looks for a quoted path, not an import statement.** It reports any quoted path that ends in `access` or `agent-permission` (with or without the extension), anywhere in a `.ts` file under `engine/src`, `engine/test` and `engine/sweep`. That covers a plain, wrapped, dynamic, re-exported and type-only import with one pattern. Two files name those paths from parts so they don't trip it: the scan's own test and `engine/sweep/mutations.ts`. So sweep entry A23 is "sees single-quoted paths only" (which misses the wrapped sample), "skips `engine/test`" and "misses a path without the extension".
- **The lint rule has two parts.** `no-restricted-imports` does not see a dynamic import, so a `no-restricted-syntax` selector covers `import()` of the two files. In the policy folder the existing rule already bans every dynamic import.
- **The protected user is a new threat row, E14,** not an addition to E7. E7 is about proving who the caller is; this is a proven agent aimed at the wrong target.
- **Sweep entries: 60 at first, not 33** (70 after the verifier run, below). Ids A1 to A39, with some split by letter where one row of the table is more than one text change (A5a/b, A12a/b, A14a/b, A18a/b/c, A20a to A20e, A23a/b/c, A24a/b/c, A27a/b, A32a to A32d, A35a/b, A37a to A37d). A34 to A39 are for the declared friction flags. One existing entry (S35i) follows the registry line it mutates.
- **Three tests added for the sweep:** a user that is both a person and an agent (one per type), and a test that reads each type file's declared friction flags from the source (a declaration a type never uses changes no answer, so nothing else could catch A39).
- **`checkBaseRules` takes an agent requester** through an optional `kind` on the sample. For an agent it expects `decider_is_agent` and `blocked_agent_on_behalf_of_not_owner` where a person gets `is_requester` and `blocked_person_on_behalf_of`.
- **Properties.** P1, P2 and P4 to P8 run twice, over the fixture types and over `REQUEST_TYPES`, with the world in the test name. P11 runs over both and also checks that a type's flag is declared and only on a blocked result. The real registry has its own generators. Its coverage test allows up to 80% blocked (it measures about 71%): the real types have ten blocked rules of their own, each drawn on purpose. Every rule is reached in at least 1% of runs, against a limit of 0.5%.
- **Test numbers are in comments.** The tests have plain names; the plan's number sits in a comment above each.

**After the verifier run (no Important finding)**

- **A type can't raise the same flag twice on one answer.** The declared list had no repeats, but nothing stopped a type from raising one declared flag fifty times. Now a repeated code makes the answer `blocked_invalid_type_outcome`. A test and sweep entry A40.
- **A raised flag is read once.** A test hands back a flag whose fields read differently the second time, and sweep entry A41 keeps the type's own object in place of the copy.
- **Eight more sweep entries for controls that had a test but no entry:** the "is a string" checks on `params` (A2b, A14c), the standard group's owning team (A11b), the Agent permission blast radius lines (A12c, A12d), the check of a list on a blocked answer (A19b), and "a blocked result carries no list" (A21b, A21c). 70 entries in all.
- **Test 31 is in `request-types.test.ts`,** not `blast-radius.test.ts`: it goes through the real registry, like the other tests in that file.
- **The allowlists are `Map`s typed `ReadonlyMap` with frozen entries.** The plan says "a frozen `Map`"; `Object.freeze` does not stop `Map.set`, so the type and the module-level `const` are what keep them fixed, with property P8 as the tripwire.
- **"Owner" is read from two places.** The protected user check reads the `owner` role on the person; the fallback reads `tenantOwners()`. The static directory derives one from the other, so they agree today. An Entra-backed directory must keep them the same, or a fallback Owner could be left unprotected. Handed to M1b in the M1 plan.

**Seen on the lab list, not changed**

- **An agent's Access request for the standard group always ends with the tenant Owner.** `lab_it` has one member, and that member owns `lab-agent-jml`, so the owner is removed and the team is empty. If the person being added is the tenant Owner, nobody is left and the request is `blocked_no_eligible_decider`. The rules are working as designed; a second member on `lab_it` would keep these with IT. For Will to decide with the lab list (M1b).
