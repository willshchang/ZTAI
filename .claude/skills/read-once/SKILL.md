---
name: read-once
description: Use when writing code that reads an input and then checks it or acts on it, such as a request field, a directory answer, a database row, a type policy answer, or any value from outside the function. Read each input one time into a frozen copy, and make every later check and decision from that copy.
---

# Read once

**The rule.** Read every input one time into a frozen copy, and make every later check and decision from that copy. A value read twice can answer differently the second time, so what was checked is not what is used.

This applies to anything the code did not build itself: a request and each of its fields, a decider, the engine state, a directory or database answer, a type policy's answer, hook input, a value from the environment.

## While writing

- Read the input once, at the edge, into a local copy. Freeze it (`Object.freeze`, deep for nested data). Pass the copy on, never the original.
- Pick behaviour from the copy. If a field chooses a branch (a type picks a policy), the same copy is what that branch then checks.
- A list from outside: copy it first, then check the copy and use the copy. Never check the original and then copy it.
- A lookup: ask once per id per call and keep the answer. Do not ask the directory the same question twice in one decision.
- Data from a database: read it inside one transaction, and decide from what that read returned.
- Do not add a second read while fixing something else. A fix that reads the field again to check it is how the bug in #7 came back.
- Write a test that counts reads: a Proxy whose field answers differently on each read. The result must equal the result for a plain input with the first answer, and the field must be read exactly once.

## Examples from this repo

1. **The request's type was read twice (#7).** The registry read `type` to pick the type policy, and `toPolicyInput` read it again for the rules. A request built as a Proxy answered differently each time: an agent allowed only `standard_access` got an auto-approval under `any_team`. Fixed in `219dcbf`: the registry reads the request once into a frozen copy and picks the policy from that copy. Plan `docs/plans/2026-10-10-m1-pr3-policy-base-rules.md`, "After the second review of PR 7", with the audit table of every other double read that was found and fixed (the facts object, repeated directory asks, an agent's owner, `combine`, the static directory).
2. **A raised flag is read once (#9).** A type policy's friction flag is copied once and the copy is what is checked and recorded. A test hands back a flag whose fields read differently the second time, and sweep entry A41 keeps the type's own object in place of the copy. Plan `docs/plans/2026-10-11-m1-4-policy-request-types.md`, "Drift from the plan"; `4f6629c`.
3. **The rule for what comes next (M1 plan).** `docs/plans/2026-10-04-m1-engine-core.md`, "Drift from the plan", "Read once, as a rule for later PRs": intake canonicalizes the request once and that one copy feeds both the fingerprint and policy; decisions read what they need from the database inside one transaction.

## Backstop, and what it does not cover

- **Backstop:** `engine/test/unit/policy/read-once.test.ts` and the read counts in the policy tests fail if a field of the request, a decider, the engine state, a directory answer or a type answer is read twice. Each is in the mutation sweep (`engine/sweep/mutations.ts`).
- **Not covered:** a new read path with no read-count test. Intake (M1-8) and decisions (M1-9) are not built yet; their tests must be written with them.
- **Not covered:** a Proxy's traps still run when a field is read once (threat row E8). Read once stops a second answer from changing the outcome; it does not stop the first read from running caller code.
- This skill is advisory. Only a test that fails on a second read proves the rule for a given path.
