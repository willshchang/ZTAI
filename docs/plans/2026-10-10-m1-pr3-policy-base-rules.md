# Plan: M1 PR 3, `feat/policy-base-rules`

Accepted by Will on 2026-10-10, with the recommendation taken on all ten points below and three additions. The additions are folded in and listed under "Changes at acceptance". A PR-level plan under [the M1 plan](2026-10-04-m1-engine-core.md), row 3 of its PR split.

## Context

PR 2 (#6) merged canonical JSON, the fingerprint and the request validator. This PR builds the part that decides: the policy interface, the base rules every request type inherits, `combine()`, the registry, the policy version string, and the directory (the facts policy reads) with a static lab list. All pure code. No database, no network, one new dev dependency (fast-check).

It touches threat rows P2, E7 (the unknown requester part) and E8.

Mark 1 tiers are `auto_approve`, `escalation` and `blocked`. Manager approval is not built, so a request a manager would decide goes to the resource's owning team through escalation.

Seventeen decisions were made with Will on 2026-10-10. They are listed under "Decisions" with the test and the sweep line for each. Where one conflicted with the M1 plan, an ADR or the proposal, or left a hole, it was raised under "Points raised with Will" and nothing was picked silently.

## Points raised with Will

Each was raised with a recommendation. Will took the recommendation on all ten on 2026-10-10, so each one below is now a decision.

1. **The person who receives the access can still decide (a hole in decision 2).** Decision 2 removes the requester, the `on_behalf_of` person and the agent's owner. It does not remove the person the request is about. Example: Alice asks "add Bob to the finance group", Bob is on the finance team, Bob approves his own access. The beneficiary sits in `params`, which only the type policy understands. Recommendation: the type policy may return a `subjects` list (ids the request gives something to), and the base rules remove them like the other three, with reason code `subject_cannot_decide` and `mayDecide` code `is_subject`. PR 3 builds the mechanism and tests it with a fixture type; PR 4 fills `subjects` for Access and Agent permission. Needs a proposal line (point 4).
2. **An auto-approval nobody can revoke.** Proposal A4 principle 4 says every auto-approval is "visible to a person who can overrule it". Decision 3 speaks of escalation. Recommendation: the empty-set rule applies to every tier that isn't blocked. If the owning team is empty after removals, an `auto_approve` also becomes escalation to the fallback, and blocked if that is empty too. So the entitled set is computed for auto-approvals as well (the record needs it, B6, and Revoke uses it, A6).
3. **ADR 0007 rule 2 and decision 3.** The ADR says a request with a friction report "takes the stricter outcome: Blocked or refused, never Auto-approve". Decision 3 files one for a request that ends as escalation to the fallback. Escalation is not auto-approve, so the "never" holds, but the wording "Blocked or refused" doesn't fit. Also, the ADR's `blocked_on` list has no value for "no eligible decider". Recommendation: use `blocked_on: other` with a fixed code (`no_eligible_decider`), change nothing in the ADR now, and fix the wording of rule 2 and the call site list in PR 11, where reports are really filed. Drift note in the M1 plan now.
4. **The proposal doesn't list these.** The M1 plan's rule is "if Part B doesn't list it, Mark 1 doesn't build it". The fallback decider (tenant Owner), "no delegation for persons", "an agent's `on_behalf_of` is its owner only" and (if point 1 is taken) "the person who receives access can't decide" are not in Part B. Recommendation: three or four short lines added to B5 plus a change log line, in this PR.
5. **"Role never grants" and "the fallback is the tenant Owner role".** Read literally they clash: the fallback is a role that grants the right to decide. I read decision 1 as: the requester's role and team never change the outcome, and nobody gets into an entitled set because of what the requester is. The fallback set is a directory fact (the people who hold the Owner role), named by the type, and the same removals apply to it. The plan and the docs use that wording.
6. **Where the all-types test lives.** The M1 plan puts it in PR 4. Decision 12 puts it here. In PR 3 the real registry is empty (the two types land in PR 4), so a loop over it would pass while checking nothing. Recommendation: PR 3 writes the check as a helper that takes a registry and runs it over a fixture registry. PR 4 points the same helper at the real registry and adds a test that the real registry is not empty.
7. **A static list of fake ids can't serve the real lab.** Decision 14 (fake ids only) is right for a committed file. It does mean the lab list in this PR is a working example and test data, not the lab tenant. The real people and agents arrive in M1b from Entra or from config that is not committed. Drift note against the M1 module table ("M1 has a static list for the lab").
8. **`mayDecide` reads the facts as they are when it is called.** Its inputs are (request, decider, facts), so it works out the entitled set again at decision time. Someone who left the owning team after the request came in can no longer decide; someone who joined can. I think that is the right Zero Trust reading (check at the time of use). The record still holds who was entitled at intake. PR 9 should record both. No change needed here, just so you know.
9. **Loom beats 1 and 2 with decisions 5 and 6.** They still work, but only this way: the person being added is in `params`, and `on_behalf_of` is absent, or for an agent equals its owner. A mock ticket script that signs in as one identity and sets `on_behalf_of` to the employee would be blocked. Noted for PR 4 and M2.
10. **fast-check seed.** Recommendation: a random seed on every run (the default), not a fixed one. A fixed seed tests the same cases forever. On a failure fast-check prints the seed and the smallest failing case, and that case is added as a normal fixed test in the same PR. The cost: a rare red CI run that a rerun turns green. That is a real finding, not noise, and must not be rerun away.

## Files

New code, under `engine/src/`:

| File | What it holds |
|---|---|
| `policy/types.ts` | Types only. `Tier` (`auto_approve`, `escalation`, `blocked`). `PolicyInput`: requester, type, action, params, `on_behalf_of`. No `reason`. `TypeOutcome` (what a type policy returns: tier, rule name, owning team, optional subjects). `TypePolicy` (type name, fallback, a `decide` function). `PolicyResult` (tier, rule, route, entitled ids, removals, friction flags, every rule that fired). `MayDecideResult`. `Facts` and `EngineState` |
| `policy/combine.ts` | `combine(outcomes, paused)`: strictest wins, then the kill switch input |
| `policy/base.ts` | `toPolicyInput(request)`, the base checks that block, the entitled set with its removals and the fallback, and the one `eligibility` function that both the entitled set and `mayDecide` use |
| `policy/registry.ts` | `createRegistry(policies)`. Holds the type policies privately and exposes only `evaluate(request, facts, state)`, `mayDecide(request, decider, facts)` and `types()` |
| `policy/version.ts` | `parsePolicyCommit(value)`, `loadPolicyCommit(env)`, `policyVersion(rule, commit)` |
| `directory/types.ts` | The `Directory` interface and the fact shapes: `PersonFact` (id, roles, pending cap), `AgentFact` (id, owner, allowed types, pending cap) |
| `directory/static.ts` | `createStaticDirectory(data)`: builds a read-only directory from plain data and refuses bad data |
| `directory/lab.ts` | The lab list: fake people, agents and teams |

Tests, under `engine/test/unit/`: `policy/combine.test.ts`, `policy/base.test.ts`, `policy/may-decide.test.ts`, `policy/registry.test.ts`, `policy/version.test.ts`, `policy/properties.test.ts` (fast-check), `policy/purity.test.ts` (a source scan), `directory/static.test.ts`, `directory/lab.test.ts`, plus `policy/fixtures.ts` (fixture type policies, directories and the base-rules check helper).

Changed: `engine/package.json` and `package-lock.json` (through `npm install`, never by hand), `README.md`, `docs/THREAT_MODEL.md`, `docs/ReQ_Proposal.md` (point 4), the drift section of the M1 plan.

Reused from PR 2: the `Request` and `Requester` types in `engine/src/request/types.ts`; the name rule `^[a-z][a-z0-9_]{0,63}$` from `engine/src/request/validate.ts` (the same pattern for rule names, team names and type names); the key-by-key picking pattern from `fingerprintRequest` in `engine/src/canonical/fingerprint.ts`; the ASCII guard in `engine/test/unit/source-ascii.test.ts`, which covers the new files with no change.

## Design choices

**The flow of one evaluation** (`registry.evaluate(request, facts, state)`):

1. `toPolicyInput(request)` picks requester, type, action, params and `on_behalf_of` by name into a new object. `reason` is not picked, so no rule can read it.
2. The base checks run in a fixed order. Each one that fires adds a blocked outcome with its rule name.
3. If none fired, the type's `decide(input, facts)` runs and its answer is checked: a tier outside the three, a bad rule name or a bad team name is turned into blocked (`blocked_invalid_type_outcome`).
4. `combine()` picks the strictest outcome and applies the paused input.
5. If the result isn't blocked, the entitled set is built: the owning team's members, minus the removals. Empty: the fallback, with the same removals. Still empty: blocked.

**Base checks, in this order.** The first one that fires gives the rule name; all that fired are listed in the result.

| # | Check | Rule name | Friction flag |
|---|---|---|---|
| 1 | Requester not in the directory under the kind it claims | `blocked_unknown_requester` | none |
| 2 | Request type not in the registry | `blocked_unknown_type` | `unknown_type` |
| 3 | Agent has no owner, or its owner is not a known person | `blocked_agent_no_owner` | `missing_fact` |
| 4 | Agent asks for a type outside its own allowed list | `blocked_type_not_allowed_for_agent` | none |
| 5 | A person sets `on_behalf_of` (to anyone, themselves included) | `blocked_person_on_behalf_of` | none |
| 6 | An agent sets `on_behalf_of` to anyone but its own owner | `blocked_agent_on_behalf_of_not_owner` | none |
| 7 | `on_behalf_of` is not a known person | `blocked_unknown_on_behalf_of` | none |

After the type policy has run:

| Case | Rule name | Friction flag |
|---|---|---|
| The owning team is not in the directory | `blocked_unknown_team` | `missing_fact` |
| Auto-approvals are paused, or the paused state can't be read | `escalated_auto_approvals_paused` | none |
| The owning team is empty after removals, the fallback is not | `escalated_fallback_no_eligible_decider` | `other`, code `no_eligible_decider` |
| The fallback is empty too | `blocked_no_eligible_decider` | `other`, code `no_eligible_decider` |

Two choices of mine in those tables, beyond the decisions:

- **The requester check comes first, and an unknown requester never raises a friction flag.** Otherwise anyone could flood the record with reports by sending made-up types (threat row E11).
- **A team the directory doesn't know is blocked, not treated as empty.** An empty team is a fact; a missing team is a fact that can't be checked (default deny).

**Kinds are checked against the directory.** A requester that says `person` is looked up among people only, and one that says `agent` among agents only. The static directory refuses to be built if one id is both.

**Ids (decision 8).** Compared as exact strings. Every lookup is a `Map.get` or `Set.has`, never a plain object lookup, so ids like `constructor` or `__proto__` find nothing. No lowercasing, trimming or Unicode normalising anywhere in `policy/` or `directory/`. From M1b the one stable form is the token's `tid` plus `oid` (M1 plan, must-haves for M1b).

**The directory is a synchronous, read-only interface.** `person(id)`, `agent(id)`, `teamMembers(team)`, `tenantOwners()`, each returning plain data or `undefined`. Synchronous on purpose: a function that can't return a promise can't hide a network call, which keeps policy pure (ADR 0003). The Entra-backed directory later has to hand policy a snapshot it fetched beforehand, behind the same interface.

**One eligibility function.** `eligibility(input, candidate, facts)` answers "may this id decide this request" apart from set membership: not in the directory, is an agent, is the requester, is the `on_behalf_of` person, is the agent's owner, is a subject (point 1). The entitled set is "candidates that pass it" and `mayDecide` is "in the candidate list and passes it". They can't disagree because they are the same code, and a property test checks it anyway.

**`mayDecide` order of answers:** `decider_unknown`, `decider_is_agent`, `is_requester`, `is_on_behalf_of`, `is_agent_owner`, `is_subject`, then `not_entitled`. The specific reason comes first so the message helps ("You can't approve your own request"). A decider whose claimed kind is `agent`, or whose id is an agent in the directory, gets `decider_is_agent` (proposal A4 principle 1). Messages are fixed strings and never carry an id. With decision 5 in force, `on_behalf_of` always equals the agent's owner on a request that passed policy, so `is_on_behalf_of` is a second layer; it is still tested on its own through `mayDecide`.

**Removals are listed (decision 2).** `removals` holds `{ id, reason }` for each id taken out of a candidate list, sorted, for the record: `requester_cannot_decide_own_request`, `on_behalf_of_cannot_decide`, `agent_owner_cannot_decide_own_agent`, `subject_cannot_decide`, and for a team member that isn't a known person, `member_unknown` or `member_is_agent`. Removals from the fallback list are listed too, marked with the list they came from.

**`combine(outcomes, paused)` (decision 11).** Order: blocked, then escalation, then auto_approve. An empty list gives blocked. A tier it doesn't know gives blocked. On a tie the first outcome's rule name wins. Then the paused input: only the exact value `false` means "not paused". `true`, `undefined`, `null`, a string, anything else: paused, and an `auto_approve` becomes escalation to the type's team. Blocked is never changed by it.

**The registry (decision 12).** `createRegistry` takes the list of type policies, refuses a duplicate or badly named type, and keeps them in a private field. There is no method that returns a type policy or runs one without the base rules, so the only way to a decision is through them. The result of `createRegistry` and every `PolicyResult` are frozen.

**Policy never sees free text (decision 7).** `PolicyInput` has no `reason` field, and `toPolicyInput` builds it key by key. `params` still holds strings the requester chose. They are structured, and a type policy may only compare them exactly against an allowlist (PR 4). No clock, no random numbers, no network, no model: `purity.test.ts` scans every file under `engine/src/policy` and `engine/src/directory` and fails on `Date`, `Math.random`, `process`, `fetch`, `await`, `async`, `import(` (a dynamic import), `require(`, `eval`, `new Function`, `globalThis`, `performance`, `crypto`, `setTimeout`, `setInterval`, or an import that isn't a relative path. Each word is matched on word boundaries, so "update" in a comment doesn't trip on `Date`. The scan is a tripwire, not proof of purity: it catches the obvious ways in and can be written around on purpose. Review and the property tests carry the rest.

**Policy version (decision 13).** `parsePolicyCommit(value)` accepts exactly 40 characters of `0-9a-f` and throws `PolicyVersionError` on anything else: wrong length, an uppercase letter, a 64-character SHA-256 id, padding, a trailing line break, not a string. `loadPolicyCommit(env)` reads `ZTAI_POLICY_COMMIT` from the object it is given. It does not touch `process.env` itself, which keeps the policy folder pure; the engine's start code passes `process.env` in (there is no start code until M1b, so "refuses to start" means "this function throws" for now). `policyVersion(rule, commit)` returns `policy:<rule>@<commit>` and refuses a rule name outside the name pattern, so a rule can't forge the string with its own `@`.

**Pending caps (decision 9).** `pending_cap` is a number on each person and each agent in the directory, checked as a positive safe integer when the directory is built. Nothing in this PR counts or enforces. Intake does that in PR 8.

**`on_behalf_of` grants nothing (decision 6).** An agent's allowed types and cap are read from its own entry only. No code path reads the owner's entry for anything except "is this a known person".

**The lab list (decision 14).** Ids are plainly fake and fit the validator's id rule: `lab-person-01` to `lab-person-06`, `lab-agent-jml`, `lab-agent-ticket`, teams `lab_it`, `lab_security`, `lab_finance`. No names, emails or tenant ids. `lab.test.ts` fails if any id doesn't start with `lab-`, or if the file holds an `@` or anything shaped like a GUID.

**fast-check (decision 15).** What I checked on 2026-10-10:

| Fact | Value | Source |
|---|---|---|
| Latest version | 4.10.2, MIT | https://registry.npmjs.org/fast-check/latest |
| Node | `engines.node` is `>=12.17.0`, so Node 24 is inside the range | same |
| Module format | ESM and CommonJS builds, with types | same |
| Dependencies | one: `pure-rand` | same |
| TypeScript | 5.0 or later (we are on `~6.0`) | https://fast-check.dev/docs/migration-guide/from-3.x-to-4.x/ |
| Test runner | "agnostic of the test runner", works with any | https://fast-check.dev/docs/introduction/getting-started/ |
| Failure | `fc.assert` throws, with a readable error | https://fast-check.dev/docs/core-blocks/runners/ |

Not verified: the docs don't name Node 24 or `node:test` in words, and I did not find the page that lists the `seed` and `numRuns` options (I know them from the API, not from this session's reading). So the build starts with a five-line property under `node --test` on this machine. If it doesn't run cleanly with type stripping, I stop and tell you before going further.

Install command, which you will be asked to allow: `npm install --save-dev fast-check --workspace engine`. It adds `"fast-check": "^4.10.2"` to `engine/package.json` under `devDependencies` and updates `package-lock.json`. Property-based testing in one line: you state a rule that must hold for every input, and the tool generates hundreds of inputs and shrinks any failure to the smallest case. https://fast-check.dev/docs/introduction/what-is-property-based-testing/

Generators draw ids from a small pool (about eight) plus a few unknown ones, so the interesting collisions happen often: the requester is on the owning team, the agent's owner is the only Owner, a team member is an agent.

## Decisions, tests and sweep lines

| # | Decision (short) | Tests | Sweep |
|---|---|---|---|
| 1 | Role never grants | 1, 2, P5 | S1, S2 |
| 2 | Removals are never silent | 3, 4, 5 | S3 to S6 |
| 3 | Empty set: fallback, then blocked, with friction flags | 6 to 9 | S7 to S10 |
| 4 | Unknown or unverifiable parties are blocked | 10 to 15 | S11 to S16 |
| 5 | No delegation for persons; an agent only to its owner | 16 to 18 | S17, S18 |
| 6 | `on_behalf_of` grants nothing | 19 | S19 |
| 7 | Policy never sees free text; pure | 20 to 22, P4 | S20, S21 |
| 8 | Exact string ids | 23, 24 | S22, S23 |
| 9 | Caps are a fact only | 25 | S24 |
| 10 | `mayDecide` | 26 to 29, P2 | S25 to S28 |
| 11 | `combine` and paused | 30 to 34, P3 | S29 to S33 |
| 12 | Registry wraps every type | 35 to 37 | S34, S35 |
| 13 | Policy version | 38 to 40 | S36 to S38 |
| 14 | Fake ids only | 41 | S39 |
| 15 | Property tests | P1 to P7 | every S line that names a P test |
| 16 | Threat model | docs | n/a |
| 17 | README | docs | n/a |

## Test cases

**Base rules and the entitled set** (`base.test.ts`)

1. An IT admin and an intern ask for the same finance group: the two results are deeply equal apart from the requester's own id in `removals`, and neither is in `entitled`.
2. The requester is on the owning team: removed. The requester holds the Owner role and the fallback is used: removed there too.
3. A person's request: the requester's removal is listed with `requester_cannot_decide_own_request`.
4. An agent's request: the owner's removal is listed with `agent_owner_cannot_decide_own_agent`; with `on_behalf_of` set to the owner the listing is still one clear entry per reason.
5. A team member who is an agent, and one who isn't in the directory, are removed and listed.
6. The team is only the requester, an Owner exists: escalation, route `fallback`, rule `escalated_fallback_no_eligible_decider`, friction flag present.
7. The same, and the requester is the only Owner: blocked, `blocked_no_eligible_decider`, friction flag present.
8. The same two cases starting from an `auto_approve` type (point 2).
9. A team with one eligible member left: no fallback, no friction flag.
10. A requester not in the directory: blocked, and no friction flag even when the type is unknown too.
11. A person's id sent with kind `agent`, and an agent's id sent with kind `person`: blocked.
12. An unknown type from a known requester: blocked, friction flag `unknown_type`.
13. An agent with no owner, and one whose owner isn't in the directory: blocked, friction flag `missing_fact`.
14. An agent asking for a type outside its list: blocked. Its owner's standing changes nothing.
15. A team the directory doesn't know: blocked, friction flag `missing_fact`.
16. A person with `on_behalf_of` set to another person, and to themselves: blocked.
17. An agent with `on_behalf_of` set to its owner: passes on to the type policy.
18. An agent with `on_behalf_of` set to another known person, to an unknown id, and to another agent: blocked.
19. Two agents with the same owner and different allowed lists and caps: each gets only its own. An agent whose owner is on every team and holds the Owner role is still blocked outside its own list.
20. The same request with twenty different reasons (short, long, with line breaks, text that reads like an instruction): every result is deeply equal.
21. A fixture type policy that tries to read `reason` from its input gets `undefined`.
22. `purity.test.ts`: the scan passes on the real folders, and catches each banned word in a temp folder it writes itself (the same pattern as the ASCII guard).
23. Ids that differ only by case, and an id with a space added, are unknown. `constructor`, `__proto__`, `toString` and `hasOwnProperty` as requester, as `on_behalf_of` and as decider are unknown.
24. Two directory ids that differ only by case stay two people: one on the team, one not.
25. `pending_cap` is readable for a person and an agent, and nothing in a `PolicyResult` depends on it.
8a. Subjects (point 1): a subject on the owning team is removed and listed; `mayDecide` answers `is_subject`.

**`mayDecide`** (`may-decide.test.ts`)

26. A team member who is none of the removed people: allowed.
27. One test per reason code, checking the code and the exact message.
28. A decider with kind `agent`, and a decider whose id is an agent's while claiming `person`: `decider_is_agent`.
29. For a request policy would block, and for an unknown type: nobody is allowed. When the fallback is in use, a fallback member is allowed and a team member who was removed is not.

**`combine`** (`combine.test.ts`)

30. All nine pairs of tiers, in both orders: the stricter wins.
31. Blocked in any position of a longer list wins. An empty list is blocked. An unknown tier is blocked.
32. Paused `true`: `auto_approve` becomes escalation with `escalated_auto_approvals_paused`; escalation and blocked are unchanged.
33. Paused `undefined`, `null`, `'false'`, `0`, `{}`: treated as paused.
34. Paused exactly `false`: `auto_approve` stays.

**Registry** (`registry.test.ts`)

35. The base-rules check helper runs over every type in the fixture registry: for each type, the requester is never entitled, an unknown requester is blocked, a blocked base check beats an `auto_approve` type policy, paused turns auto into escalation.
36. A fixture type whose policy always says `auto_approve` still can't get past any base check.
37. A duplicate type name, a badly named type, and a type policy that returns a bad tier or rule name are refused. The registry object has no member that hands out a type policy.

**Version** (`version.test.ts`)

38. A fixed 40-character value passes and gives `policy:<rule>@<commit>` exactly.
39. Refused: missing, empty, 39 and 41 characters, one uppercase letter, a `g`, 64 hex characters, a leading or trailing space, a trailing line break, a number.
40. A rule name with `@`, a space or an uppercase letter is refused by `policyVersion`.

**Directory** (`static.test.ts`, `lab.test.ts`)

41. The lab list builds, every id starts with `lab-`, and the file holds no `@` and nothing shaped like a GUID.
42. Refused at build: an id that is both a person and an agent, an agent whose owner is an agent, a team member that isn't a known person, a cap that isn't a positive safe integer, a duplicate id. An agent with no owner is allowed to exist (policy blocks it).
43. The directory's answers are frozen: changing a returned list throws or changes nothing.

**Properties** (`properties.test.ts`, over generated directories and requests)

- P1. The requester, the `on_behalf_of` person, the agent's owner and any subject are never in `entitled`.
- P2. `mayDecide` never allows any of them, and for a result that isn't blocked, `mayDecide` allows an id exactly when it is in `entitled`.
- P3. If any outcome given to `combine` is blocked, the result is blocked, for any order and any paused value. The result is never less strict than any input.
- P4. Changing only `reason` never changes the result.
- P5. Changing only the requester's roles in the directory never changes the result.
- P6. Every id in `entitled` is a known person, never an agent.
- P7. With paused set to anything but `false`, no result is `auto_approve`.

## Mutation sweep

By hand, one at a time. Each source file is copied to the scratchpad first and restored from that copy, never with `git checkout --`. The PR body lists each mutation and the test that failed. A survivor means a missing test, which I add, unless no input can tell the two versions apart, in which case it is named and explained.

| # | File | Mutation |
|---|---|---|
| S1 | base | Add the requester's team to the candidates |
| S2 | base | Let a role (admin) skip the removal |
| S3 | base | Drop the requester removal |
| S4 | base | Drop the `on_behalf_of` removal |
| S5 | base | Drop the agent owner removal |
| S6 | base | Remove silently (don't list the removal), and list it with the wrong reason code |
| S7 | base | Return an empty entitled set as escalation (no fallback) |
| S8 | base | Skip the removals on the fallback list |
| S9 | base | Empty fallback gives escalation, not blocked |
| S10 | base | Drop the friction flag on each of the two cases |
| S11 | base | Drop the unknown requester check |
| S12 | base | Look the requester up in both kinds |
| S13 | base | Drop the unknown type check, and its friction flag |
| S14 | base | Drop the no-owner check; accept an owner that isn't in the directory |
| S15 | base | Drop the allowed-types check |
| S16 | base | Treat an unknown team as empty |
| S17 | base | Let a person set `on_behalf_of` |
| S18 | base | Let an agent set `on_behalf_of` to any known person |
| S19 | base | Read allowed types from the owner when the agent's list doesn't hold the type |
| S20 | base | `toPolicyInput` passes the whole request through |
| S21 | policy | Add a `Date.now()` call, a non-relative import and a dynamic `import(` (three runs, caught by the scan). In the scan itself: drop one banned word, and drop the word boundaries |
| S22 | directory | Lowercase ids on lookup; trim ids on lookup |
| S23 | directory | Swap the `Map` for a plain object lookup |
| S24 | directory | Drop the cap check at build |
| S25 | base | `mayDecide`: drop each of the six specific checks in turn |
| S26 | base | `mayDecide`: drop the membership check |
| S27 | base | `mayDecide`: trust the decider's claimed kind only |
| S28 | base | `mayDecide`: always use the team list, never the fallback |
| S29 | combine | Reverse the order; first outcome wins; last outcome wins |
| S30 | combine | Empty list gives `auto_approve` |
| S31 | combine | Paused check `=== true` (missing state reads as not paused) |
| S32 | combine | Paused also downgrades blocked to escalation |
| S33 | combine | Ignore paused |
| S34 | registry | Run the type policy without the base checks |
| S35 | registry | Allow a duplicate type; skip the check on the type policy's answer |
| S36 | version | Pattern accepts uppercase; accepts any length of 40 or more; drops the end anchor |
| S37 | version | Fall back to a default commit when the variable is missing |
| S38 | version | Drop the rule name check |
| S39 | lab | Add an id that looks real (an email, a GUID) |
| S40 | static | Drop each build check in turn (both kinds, owner is an agent, member unknown) |
| S41 | base | Drop the subject removal (point 1) |

## Docs changes

- **P2** in `docs/THREAT_MODEL.md`: Partial. Built: the policy functions. The requester, the `on_behalf_of` person, the agent's owner (and subjects) are removed from every entitled set with a recorded reason, and `mayDecide` refuses each by name. Planned: the call from the decision path and the record of refused attempts (PR 9). "Check it" names `npm test` and the folder.
- **E7**: status gains "Partial. Built in the policy core: a requester the directory doesn't know, under the kind it claims, is blocked; so is an agent with no owner and an agent outside its allowed types. Not wired into intake until PR 8." The M1b and M2 parts stay Planned.
- **E8**: Partial. Built: policy sets the tier and the entitled set from structured fields and directory facts only; the reason never reaches it; a scan fails on a clock, a network call or an outside import in the policy folder. Nothing in M1 calls a model, so "a model may only make a request stricter" has nothing to test yet; it stays Planned for the milestone that adds a model.
- **The "acts for someone else" case (decision 16).** Recommendation: a new row, **E13, "A requester claims to act for someone else"**, mapped to ASI03. Threat: a person names another person in `on_behalf_of` to borrow their standing or to put their name on the request; an agent names someone other than its owner. Control: decisions 5 and 6. Why not extend E7: E7 is about proving who the caller is (sign-in, M1b and M2). This is about a claim a proven caller makes about a third party, with a different control and different tests, and it deserves its own status line. P12 already covers the characters in the field.
- **Proposal** (point 4): lines in B5 for the fallback decider, no delegation, the agent `on_behalf_of` rule and subjects, plus a change log line.
- **README** (decision 17): the status line becomes "Status: Mark 1, milestone M1 (engine core) in progress. Built so far: canonical JSON, the fingerprint, the request validator and the base policy rules. No database, API or app code yet."
- **M1 plan, drift section:** caps are a fact only in PR 3 and enforced in PR 8 (decision 9); the fallback decider and the two new friction call sites; `combine` takes the paused input from PR 3 on; the all-types helper (point 6); the lab list is fake (point 7); this PR has its own plan; ADR 0007 wording to fix in PR 11 (point 3).
- **M1 plan, drift section, for PR 9:** record the entitled set at intake and again at decision time, and flag a decider who was not entitled at intake (someone added to the owning team after the request arrived).
- **M1 plan, drift section, for PR 4:** every real type lists each person its `params` name as a subject, with a test per type; and property P5 runs over the real registry, not only fixtures.
- No ADR is edited. No new ADR: these are rules inside ADR 0003's frame, not a new big decision.

## Steps

1. `git switch main`, `git pull`, then `git switch -c feat/policy-base-rules`.
2. Commit this plan as `docs/plans/2026-10-10-m1-pr3-policy-base-rules.md` (`docs:`).
3. `npm install --save-dev fast-check --workspace engine`, then the five-line smoke property. Stop and report if it doesn't run (`chore:`).
4. Code and tests in this order: directory, version, combine, base, registry, properties, purity scan (`feat:`).
5. The sweep, from scratchpad copies. Missing tests added (`test:`).
6. Docs changes (`docs:`).
7. Verification below, output pasted.
8. One `verifier` subagent run against this plan: read-only, light, a few minutes. No other agents.
9. Both gitleaks scans (`gitleaks git` and `gitleaks dir .`, full path from memory). Push only if both are clean.
10. `git push -u origin feat/policy-base-rules`, then `gh pr create` with the plan link, the sweep table, the test output and both scan results.
11. For Will: a plain-English walkthrough of each new file, and the exact merge steps. Review runs in a fresh session of Will's. Will merges.

## Verification

- `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:hooks`, all output pasted.
- `npm test` shows the new test files running and the test count rising.
- Every sweep line fails at least one test, or is named as a survivor with the reason. The count goes in the PR body.
- The property tests run at least 200 cases each. If one ever fails, its smallest case becomes a fixed test.
- The ASCII guard passes on the new files.
- `git diff main -- package-lock.json` shows only fast-check and pure-rand added.

## Not in this PR

The Access and Agent permission policies and their blast radius lists (PR 4). Counting and enforcing pending caps (PR 8). Calling `evaluate` from intake (PR 8). Calling `mayDecide` from the decision path and recording refused attempts (PR 9). The kill switch table and who may flip it (PR 10). Filing friction reports (PR 11): this PR only raises flags in the result. Delegation for persons, Manager approval, Entra as the directory, real lab ids.

## Changes at acceptance

Will accepted the plan on 2026-10-10 with the recommendation taken on all ten points, and these three additions, all folded in above:

- **A. A wider purity scan.** It also fails on `import(`, `require(`, `eval`, `new Function`, `globalThis`, `performance`, `crypto`, `setTimeout` and `setInterval`, matched on word boundaries. The plan says the scan is a tripwire, not proof of purity.
- **B. A drift note in the M1 plan for PR 9:** the entitled set is recorded at intake and at decision time, and a decider who was not entitled at intake is flagged.
- **C. A drift note in the M1 plan for PR 4:** every real type lists each person its `params` name as a subject, with a test per type, and property P5 runs over the real registry.

Also set at acceptance: if the fast-check smoke property doesn't run under `node --test`, the build stops and Will is told.

## Drift from the plan

Kept current as the build goes.

- **fast-check runs.** The smoke property ran under `node --test` on Node 24.21.0 with type stripping: 200 runs, and a false property threw an error that names its seed. Installed version: 4.10.2. The `numRuns` option works as expected. The property tests run 500 cases each, not 200.
- **One more source file: `policy/names.ts`.** It holds the name rule and the id rule. The plan said to reuse them from `request/validate.ts`, but they are not exported there, and importing the validator would take the policy folder outside itself. So the two patterns are written again in `names.ts`, with a comment that says where they come from. If one changes, the other must too; nothing checks that yet.
- **The static directory refuses one more thing.** An agent whose owner is not a known person is refused when the directory is built, next to an owner that is an agent. Policy still checks both itself, and the tests for that use a second, unchecked directory in `fixtures.ts`, because the static one can't hold such data.
- **`mayDecide` answers `decider_is_agent` before `decider_unknown`.** The plan listed them the other way round. An agent's id is never a person's, so with the plan's order an agent sent as a person would read "unknown" and never "agents never decide".
- **Every reason is listed.** A person removed for two reasons (the `on_behalf_of` person who is also the agent's owner) gets two entries in `removals`, one per reason. `mayDecide` answers with the first.
- **The result has two more fields than the plan's list:** `team` (the owning team the type named, or null) and `fired` (every rule that fired, in order). `rule` is the one that set the tier.
- **Two more rule names, both in `combine`:** `blocked_no_outcome` for an empty list and `blocked_unknown_tier` for a tier it can't rank.
- **A blocked type answer needs no team.** A team is required for the other two tiers. If a blocked answer does name a team, nobody is entitled and nobody may decide (found by the sweep).
- **Inherited values are not read.** The registry reads `auto_approvals_paused` and `loadPolicyCommit` reads `ZTAI_POLICY_COMMIT` only as the object's own property. A value that is only inherited counts as missing.
- **Property P5 leaves the removal list out of the comparison.** A requester who holds the Owner role is listed as removed from the fallback; one who doesn't was never on that list. Tier, rule, route, team, entitled set, fired rules and friction flags must all be identical.
- **Two more properties ride along:** the entitled set is sorted with no repeats and is empty exactly when the result is blocked (in P6); paused is never less strict than not paused and never changes who is entitled (in P7). One more test checks that the generators reach every tier, both routes and the main rule names, so a property can't pass by only ever seeing blocked requests.
- **The purity scan also checks where a relative import goes.** An import that leaves `policy/` and `directory/` must be `import type`. It scans comments too, so those two folders avoid the banned words even in prose.
- **Tests are grouped by decision, not numbered 1 to 43.** Every case in the plan's list has a test; some share one. `fixtures.ts` sits in the test folder, so `node --test` loads it as a file with no tests in it.
- **The sweep grew from 41 lines to 109 mutations, and all 109 fail a test.** It was run by a small script kept in the scratchpad: one text change at a time, the engine tests, then the file restored from the scratchpad copy. The first run had 106 failing a test. Three survived and one was caught only by the property tests, so four fixed tests were added: a requester who holds a role is still removed from their own team; an owner whose id is also an agent is not an owner; nobody may decide a request its type blocks even when the type names a team; a function that carries the right fields is not a type answer.
- **The registry refuses two more things at build:** a type whose fallback is not `tenant_owner`, and a type with no `decide` function.
- **Every friction flag carries a code,** not only the "no eligible decider" one: `unknown_type`, `agent_owner`, `owning_team`, `no_eligible_decider`.
- **The lab test also fails on `.com`, `.net`, `.org` and `.io`** in the lab file, next to `@` and a GUID shape.
- **Docs, beyond the plan:** proposal B8 gets a row for threat E13 next to the B5 lines; the threat model's terms table gains "Subject" and "Fallback decider"; E8 is also mapped to LLM01, since free text steering policy is a prompt injection path.

### After the verifier run

The verifier read the code against this plan and passed all seventeen decisions, the ten points and the three additions. It could not run the test commands: it started in plan mode, which only allows reading. The command output in the PR is from the writing session. It found one Important issue and eleven nits. What changed:

- **Important, fixed: the purity scan missed an import wrapped over several lines,** the way a formatter leaves a long import. The scan now matches imports against the whole file, and its own test holds wrapped imports of each kind.
- **A type policy can't change what it is judging.** It gets a deep-frozen copy of `params` and its own frozen view of the facts. Before, it was handed the request's own `params` and the same facts object the base rules read afterwards, so a buggy or hostile type policy could have swapped the directory under the removals.
- **A type policy can't use a base rule's name.** An answer signed `escalated_auto_approvals_paused`, or any other name the base rules or `combine` own, is refused as `blocked_invalid_type_outcome`.
- **An id the directory holds as both a person and an agent is not a known requester.** The static directory already refuses to be built that way; policy no longer relies on that.
- **The registry keeps a type policy's `decide` tied to its object,** so a policy written as an object with its own data works.
- **`loadPolicyCommit` given something that is not an object** throws `PolicyVersionError`, not a `TypeError`.
- **Tests:** twenty reasons, as the plan says (there were eight); `toString` and `hasOwnProperty` as decider; the two fixture agents have different caps.
- **Sweep after these fixes: 118 mutations, all 118 fail a test.** This replaces the count of 109 above. None is caught by a property test alone.

Known limits at that point (the first two were closed by the review of PR 7, below; the third is a PR 4 note):

- **A type policy that throws makes `evaluate` and `mayDecide` throw.** Nothing is granted, but there is no blocked result and no friction flag either. Turning a throw into a blocked outcome with a flag is a small change; it hides a bug behind a tidy result, so it is Will's call.
- **A type policy that answers differently on a second call** could make the entitled set at intake and `mayDecide` later disagree for reasons other than changed facts. The purity scan looks for clocks and network calls, not for kept state.
- **`evaluateWithBase` and `mayDecideWithBase` are exported from `base.ts`** and take any policy object. The base rules still run. And a type policy's own `decide` can be called by any code that imports its file. PR 4, where the real type files appear, should add a check that only the registry imports them.

### After the review of PR 7

A fresh session reviewed PR 7 and Will aligned the findings on 2026-10-10. Eight items, a short plan shown in chat first, then built on Will's go.

1. **Important (Security), fixed: `params` was copied with `JSON.stringify`.** A probe showed a getter and a `toJSON` method in `params` both ran inside policy, and a `Date` was quietly turned into text while the request was still auto-approved. That broke ADR 0006 ("refused, not converted") and the purity of policy. Now:
   - Every field of the request is read as plain data. A getter is refused and never called. The reason is not read at all.
   - `params` is copied through `canonicalize`, which refuses what it can't write one way only and converts nothing. The copy is deep-frozen.
   - The requester, type, action and `on_behalf_of` must be the shapes the validator produces.
   - Anything else is blocked with rule `blocked_invalid_request`, before any lookup or rule, with no friction flag (threat row E11). `mayDecide` answers `not_entitled` and never throws.
   - The policy folder may now import one value from outside itself, `canonical/canonical.ts`. The purity scan names that one file, scans it with the same word list, and fails if it ever imports anything.
2. **A type policy that throws is blocked, never rethrown.** Rule `blocked_type_policy_error`, friction flag `other` with code `type_policy_error`. `mayDecide` answers `not_entitled`. This closes the first open limit above.
3. **Every result carries a `notice` for the requester.** Fixed, general text per rule; the detailed rule stays for the record. The table, approved by Will:

   | Rule | Notice |
   |---|---|
   | `blocked_unknown_requester`, `blocked_agent_no_owner` | This request can't be completed. (First approved as "can't be processed"; reworded in the second review, below.) |
   | `blocked_invalid_request` | This request isn't in a format the engine accepts. |
   | `blocked_unknown_type`, `blocked_type_not_allowed_for_agent` | This request type isn't available. |
   | the three `on_behalf_of` rules | On behalf of isn't allowed for this request. |
   | `blocked_type_policy_error`, `blocked_invalid_type_outcome`, `blocked_unknown_team`, `blocked_no_outcome`, `blocked_unknown_tier` | This request couldn't be completed because of a technical issue. It has been reported. |
   | `blocked_no_eligible_decider` | This request can't be decided. It has been reported. |
   | a type policy's own blocked rule | This request isn't allowed by policy. |
   | any escalation | This request is waiting for a decision. |
   | auto_approve | This request was approved by policy. |

   The grouping is on purpose: an unknown requester is not told it is unknown, an agent can't tell "no such type" from "not on my list", and `on_behalf_of` can't be used to test whether an id is in the directory. Two tests Will asked for: every rule code has a notice in the table, and a notice never holds the request's ids, params or reason.
4. **`mayDecide` messages follow the same idea.** `decider_unknown`, `decider_is_agent` and `not_entitled` share "You can't decide this request". The codes stay distinct for the record.
5. **No memory between calls.** A type policy is now `{ type, fallback, create() }`, and `create()` returns a fresh `{ decide }`. The registry keeps only `create` and builds one decider per `evaluate` and one per `mayDecide`, dropped when the call ends. I chose a `create` function over cloning an object because it is plain and a test can count the calls. The purity scan now fails on `let` or `var` at module level. Property P8: evaluate a request, then a batch of other generated requests, then the first again; both results, and both sets of `mayDecide` answers, must be deeply equal. Two stateful fixtures prove the controls bite: one keeps a count on its decider (harmless under fresh deciders, and a test fails if the registry reuses one), one keeps a count outside `create` (the P8 check fails on it). P8 and the scan are tripwires, not proof: a `const` object changed from inside is only seen if it changes an answer within the calls a test makes. This narrows the second open limit above; it does not close it.
6. **A directory that throws stays a throw, with a name.** Policy lets out one error, `PolicyFactsError`, with the step that failed and the original error as `cause`. Its message never carries an id. A directory answer of the wrong shape counts as a failed lookup. A directory failure inside a type policy keeps its own step and is not turned into a type policy error. What the callers do with it (log, one alert per outage, "temporarily unavailable" for the requester, nothing stored) is a drift note in the M1 plan for PR 8 and M1b.
7. **The two patterns can't drift.** `request/validate.ts` now exports `NAME` and `ID`, and a test fails if they differ from the copies in `policy/names.ts`.
8. **The test count is honest.** `node --test` loaded `fixtures.ts` as a test file and counted it as one passing test, so 271 was 270 real tests plus one. The engine script is now `node --test "test/**/*.test.ts"`. Checked on Windows by running the new script on the commit before these fixes: 270.

Also in this round:

- **A new convention, "Lightweight",** in `CLAUDE.md` and the M1 plan, with the order security, then correctness, then lightweight.
- **Drift notes in the M1 plan:** the cap count under a per-identity lock (PR 8), what to do when the directory fails (PR 8 and M1b), ids as opaque strings with `tid` plus `oid` only in the Entra adapter, the new type policy shape (PR 4).
- **The outage alert is its own roadmap item** (proposal C1): page-now, separate from friction reports, which are fix-later. I listed it as "not scheduled yet"; it needs a milestone from Will.
- **One scan rule got narrower.** The banned word `process` now means the Node global in use (`process.` or `process[`), not the plain word, because an approved notice says "We couldn't process this request". A bare alias such as `const p = process` would now pass the scan.
- **Run-time cost.** Items 1 to 4 add one canonical copy of `params`, one small object and a few string compares per call. That is reasoning, not a measurement; timing arrives with tracing. They are security controls, so by the new convention they would stay even if they did cost something.
- **Sweep: 155 mutations, all 155 fail a test.** This replaces the count of 118 above. 37 are new, for the controls in this round. None is caught by a property test alone.
- **Tests: 320**, up from 270.

### After the verifier run on the review fixes

One read-only verifier run. This time it ran the commands itself: typecheck and lint clean, `npm test` 320 pass, `npm run test:hooks` 91 pass, no line for `fixtures.ts`. It passed seven of the eight items and found two Important issues and seven nits. What changed:

- **Important, fixed: an error thrown while reading a type policy's answer could escape.** The answer was read after the guard had closed, so an answer with a throwing getter got out as a raw error. Reading the answer is now inside the same guard, and a test covers an answer that throws on each field.
- **Important, fixed: a notice said "It has been reported" where nothing was flagged.** A type answer that can't be read (`blocked_invalid_type_outcome`) now raises a friction flag, `other` with code `invalid_type_outcome`, and a test ties the notice text to the flag.
- **A Proxy can't make policy throw.** A request, a decider or an engine state built as a Proxy (a revoked one, or one whose traps throw) is refused like any other odd shape. The limit that remains is below.
- **A decider id that is not the shape of an id** is refused as `decider_unknown` and never sent to the directory.
- **A directory answer that throws when it is looked at,** or a person or agent answer that is an array, is a failed lookup with its step.
- **The comment in `policy/names.ts`** now says ids are opaque to the engine.
- **A direct test** that a stateful type policy changes a `mayDecide` answer, next to the one for `evaluate`.
- **Sweep: 162 mutations, all 162 fail a test.** This replaces the count of 155 above. **Tests: 323.**

Not changed, and why:

- **`-0` in `params` becomes `0`.** That is RFC 8785 and ADR 0006, the one conversion canonical JSON makes.
- **An `async` type policy** would hand back a promise, which is read as an unreadable answer and blocked. The purity scan already fails on `async` and `await` in the policy folder.
- **The sweep script and its output are not in the repo.** They live in the session's scratchpad, as in PR 2, and the full table is in the PR body. If Will wants the sweep to be rerunnable by a reviewer, the script can be committed under a tools folder; that is a new decision, so it is not done here.

Also written down here because it was not in the plan: the registry's two functions now take `unknown` for the request and the decider; a getter on the state's `auto_approvals_paused` counts as missing, so it reads as paused; the scan's one exception covers an import of `canonical/canonical.ts` from `directory/` as well as from `policy/`.

Known limits after this round:

- **A request built as a Proxy** can still run its own trap code when it is inspected, even though it can no longer make policy throw or pass. The engine only builds requests with the validator, which returns plain copies.
- **Policy checks the shape of the fields it reads, not everything the validator checks.** Extra fields are ignored, the reason is not read, and the validator's rules on hidden characters and reserved keys inside `params` are not repeated. Requests reach policy through the validator.
- **The narrowed `process` rule** misses `const p = process`, a destructure, `process?.env` and a `.env` on the next line.
- **`PolicyFactsError.cause` is the directory's own error and may hold an id.** The message never does. PR 8 must not log the cause blindly (noted in the M1 plan).
- **State kept outside a decider** is caught by tripwires only (item 5).
- **A type policy file can be imported and called directly** (PR 4 note, unchanged).

### After the second review of PR 7

The review chat found one Important (Security) issue in the review fixes, and Will settled the four open items. A short plan was shown in chat and built in the same turn (a small, fully specified fix).

**Important (Security), fixed: the request's type was read twice.** The registry read `type` to pick the type policy, and `toPolicyInput` read it again for the rules. A request built as a Proxy answered differently each time. Two cases the reviewer proved: agent `a-narrow` (allowed `standard_access` only) got an auto-approval under `any_team`, and a person got an auto-approval on a type that doesn't exist. My fault: the item 1 fix of the first review added the second read.

- **Read once.** The registry calls `toPolicyInput` first and picks the policy from `input.type`. `evaluateWithBase` and `mayDecideWithBase` now take that one frozen copy, never the request, so nothing can read the request again. As a second layer, they refuse a policy whose type differs from the input's.
- **Regression tests** (`read-once.test.ts`) for `evaluate` and `mayDecide`, with a Proxy whose type changes on each read: for every order of answers the result must equal the result for a plain request of the first answer, and `type` must be read exactly once. Both reported cases are tested by name.
- **The comment was wrong.** "No code of the caller's runs here" is not true of a Proxy: its traps run when a field is looked at. The comment now says what holds: no getter and no method of the request is called, nothing is read twice, and a trap that throws is refused.

**The same rule applied to the whole policy path.** Will asked for every other double read to be found. What was found and changed:

| Where | What was read more than once | Now |
|---|---|---|
| The facts object | `facts.directory`, on every lookup | Read once per call, with its four methods |
| The directory | The same person, agent or team asked about several times (the requester's agent entry once per candidate) | Asked once per id per call, the answer kept |
| A directory answer | `owner` and `allowed_types` of an agent, read at the check and again at the removal | Copied once into a frozen object |
| A list of ids (team members, owners, a type policy's subjects) | Checked, then copied | Copied, then the copy is checked and used |
| `combine` | An outcome's `tier`, at the ranking and at the return | Read once into a copy |
| `loadPolicyCommit` | "Is it there", then "what is it" | One look answers both |
| The static directory | Each field of its data, at the check and at the copy | Read once into a local value; the copy is what is checked and stored |

Already read once, and now tested as such: the other fields of a request, a decider, the engine state, and the fields of a type policy's answer. The case that mattered most among these is the agent's owner: a directory that named a different owner on a second ask would have left the real owner on the list of deciders.

**Notices reworded** (Will, 2026-10-10), so no text for a person holds a word the purity scan bans:

- `blocked_unknown_requester`, `blocked_agent_no_owner`: "This request can't be completed."
- The technical one: "This request couldn't be completed because of a technical issue. It has been reported."

Every notice and every `mayDecide` message was checked against the full banned list; a test now does the same.

**The four open items, as Will decided them:**

1. **Outage alert: M1b, with the Entra adapter.** A must-have for the M1b plan and a line in proposal B4. The "not scheduled yet" row in C1 is gone.
2. **The sweep script: a separate follow-up PR.** Not in this PR. Noted in the M1 plan.
3. **The `process` rule.** The narrowed text rule is replaced by ESLint rules scoped to `engine/src/policy/` and `engine/src/directory/`: `no-restricted-globals` (`process`, `globalThis`, `Date`, `fetch`, `performance`, `crypto`, the timers, `require` and a few more), `no-restricted-properties` for `Math.random`, `no-restricted-syntax` for a dynamic import, `await` and an `async` function, plus `no-eval`, `no-implied-eval` and `no-new-func`. They look at how a name is used, so an alias such as `const p = process` is caught and a word in a comment is not. A test (`lint-rules.test.ts`) runs them on sample code and on the real files. The text scan stays as a second net, with the strict word `process` back. https://eslint.org/docs/latest/rules/no-restricted-globals
4. **Policy does not repeat the validator's checks.** A drift note for PR 8: the registry is reachable only through intake, which validates first, with a test.

**Counts after this round.** Tests: 344 (323 before). Sweep: 184 mutations, all 184 fail a test; this replaces the count of 162 above. 22 are new (X1 to X22). Two of the new ones did not fail a test on the first run: one had a stale search text, and one (a person's roles not copied from a directory answer) had no test, which was added.

### After the verifier run on the read-once fix

One read-only verifier run. It ran the commands (344 engine tests and 91 hook tests passed, typecheck and lint clean) and went through every read in the policy path. It confirmed the main fix: `toPolicyInput` is called once per `evaluate` and once per `mayDecide`, the policy is picked from the copy, and the base functions never see the request. It found no remaining double read that could split an outcome. It found one Important issue and several weak spots. What changed:

- **Important, fixed: an unwritten behaviour change.** Copying a directory's agent answer, I had made an owner that is not a string (null, a number) a wrong-shape answer, which is a directory failure and, from M1b, a page. Before the fix it was a block (`blocked_agent_no_owner`). It is a block again: an owner that is not an id is no owner. Test added.
- **The regression test for the second reported case was too weak.** A result carries no type, so the person case passed on the old code. The new test registers a type policy that records which type it was asked to judge, and fails if it is ever run for a type other than the one it was picked for. Both `evaluate` and `mayDecide`.
- **The "no banned word in a text for a person" test** now reads the three tables directly (16 rule notices, 3 tier notices, 7 `mayDecide` messages), where before it missed the shared "You can't decide this request".
- **Lint rules with no sample** now have one each (`global`, `XMLHttpRequest`, `WebSocket`, `await`). `no-implied-eval` is removed: I could not make it report in this setup, and a rule that can't be shown to bite is not a control. `setTimeout` and `setInterval` are restricted globals anyway.
- **Read counts** now cover the requester's `kind` and `id` and each key of `params`.
- **Wording.** "Nothing is read twice" was too strong: canonical JSON looks at an array's length more than once while it builds the one copy of `params`. The comment and threat row E8 now say: no field of the request is read twice, and nothing reads the original `params` after the copy.

Written down because they changed and were not in the plan:

- **A directory that is missing one of its four methods fails every call,** at the first lookup, not only when that method is needed. The methods are bound once, up front. Test added.
- **A person answer's `roles` are copied,** so an answer that throws when its fields are read is a failed lookup.
- **The static directory reports a badly formed owner earlier** than before (in the agent loop), which can change which error comes first for data with several faults.
- **The outage alert in proposal B4 names the directory only.** The roadmap row it replaced said "the directory or the database". A database outage is a different failure with no code yet; it is an open item for Will.

**Counts.** Tests: 348. Sweep: 190 mutations, all 190 fail a test. This replaces the count of 184 above.

Known limits, unchanged or new:

- **Tripwires, not proof.** The verifier listed impure code that both the lint rules and the text scan miss: `Intl.DateTimeFormat` (reads the clock), `Promise.resolve().then(...)`, a function built through `.constructor`, `import.meta`, `console`. Review carries those.
- **`canonical/canonical.ts` is covered by the text scan, not by the lint block.**
- **A second reader of `params` arrives in PR 8.** The fingerprint canonicalizes `params` on its own. That is safe only because the validator returns a plain copy; PR 8 should hand policy and the fingerprint the same validated request (covered by the "registry only through intake" note).
- **The base functions trust the policy object they are given.** Through the registry it is a frozen copy. A direct caller could pass an object that throws when its `type` is read.
- **The fixes in this section have tests and sweep lines (Y1 to Y7) but no further verifier run.**

### After the third review of PR 7

The review chat confirmed the read-once fix on Linux at `fc0b65e` (348 tests pass, the original Proxy probe is blocked, a directory that changes its answers is asked once). Two things to do before merge and four decisions. Built in the same turn; Will said no verifier run is needed for the lint additions.

- **The five tripwire gaps are closed in both nets.** The lint block and the text scan now also fail on `console` (output), `Intl` (a clock and the locale behind it), `Promise` (asynchronous work with no keyword), `.constructor` and `["constructor"]` (the way to the Function constructor without the word; a class's own `constructor(...)` is not matched), and `import.meta`. Each has a sample in `lint-rules.test.ts` and a line in the scan's own test.
- **The lint block also covers `canonical/canonical.ts`,** the one file outside the two folders that policy imports a value from. Before, only the text scan covered it.
- **Sweep row names spelled out.** The handoff and the PR body said "X rows" and "Y rows". Those are groups of rows in the sweep table (X1 to X22, Y1 to Y7), not blanks left to fill, but they read like blanks. Both now give the ranges.

Decisions by Will, 2026-10-10:

- **A database outage uses the same urgent channel,** scheduled with the first PR that writes to the database. Proposal B4 says "the directory or the database" again. The C1 roadmap row itself stays removed, because the item is now scheduled inside Mark 1 and lives in B4. Say if the row should come back as well.
- **The strict behaviour for a directory missing a method stays.**
- **PR 8:** the request is canonicalized once, and that one copy feeds both the fingerprint and policy (M1 plan drift note).
- **The sweep script stays a follow-up PR.**

Found while doing this, and fixed:

- **A flaky test of mine.** During the sweep, "the generators reach every tier" failed once for a reason that had nothing to do with the mutation. Measured over 300,000 draws: one rule (`blocked_agent_on_behalf_of_not_owner`) came out of 0.22% of generated requests, so that test missed it about once in 830 runs.
- **The cause was a bigger weakness: the property generators drew evenly, and 95.5% of generated requests ended blocked** (70% as an unknown requester). So the properties about who may decide ran on about 22 useful cases out of 500. The generators now lean toward a requester that exists under the kind it claims and an owner who is a person. Measured after: about 40% of requests get past the door, 28% reach a team and 12% the fallback. All eight properties hold on the new mix. The coverage test now counts: each tier, route and rule must come out of at least 0.5% of 4,000 runs (each comes out at 2% or more), fewer than 70% may end blocked, and more than 15% must reach a team. Run 30 times in a row with no failure.

**Counts.** Tests: 348 (the same number: tests were changed and extended, none added). Sweep: 203 mutations, all 203 fail a test; this replaces the count of 190 above. Rows Z1 to Z13 are new.
