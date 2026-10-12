# Plan: M1-4 follow-up, the demo

Aligned with Will on 2026-10-11. A follow-up to M1-4 (#9), outside [the M1 plan](2026-10-04-m1-engine-core.md)'s step list.

## Context

M1-4 (#9) is merged. The two request types exist, but nothing shows them working: the only way to see a decision is to read a test. This follow-up adds a demo that runs real requests through `REQUEST_TYPES` and the lab list and prints each result in plain words. It also closes two loose ends from the M1-4 handoff: the owner role name is written in two files, and the OWASP numbers on threat row E14 were never checked against the official document.

Lab data only. No new dependency. Policy code changes only for the owner role name.

Branch: `feat/m1-4-follow-up-demo`, off `main` at `48ead2b` (the merges of #9, #10 and #11).

## Decided with Will on 2026-10-11

1. **Two PRs.** This one (PR A): the demo, the owner role name in `names.ts`, the OWASP check on E14. PR B, after, with its own plan: the verifier runs the root scripts whatever folder the session is in, and a sweep suite for its hook.
2. **For PR B's plan:** first check the hooks docs for whether `updatedInput` can be returned without "allow", so the normal permission rules still decide the rewritten command. Prefer that if it works. If "allow" is required, threat row B10 must state that the hook now approves, and tests must prove "allow" only follows the existing checks.
3. **The verifier run of this PR starts from the repo root.**
4. **The baseline:** `npm ci` and the four checks on the updated `main` before the branch. The full sweep runs once, on the final commit.
5. **The outside account in the demo is `lab-outside-99`:** a made-up id that is on no list.
6. **Case 6 uses the Finance group, and its type flips to a type that does not exist.** The demo line says what read-once prevented.
7. **The printing function takes only the engine's result.** One test feeds it a made-up result and checks the text follows it. Another checks that each case's printed text contains its result's tier, rule and decider ids, and no tier or rule name that is not in its result.

## The demo

**Files**

| File | What |
|---|---|
| `engine/demo/demo.ts` | The cases as data; `describeResult(result)`, which turns one engine result into lines; `runDemo()`, which evaluates the cases and returns the text and the counts. No printing, so a test can read all of it |
| `engine/demo/main.ts` | Prints what `runDemo()` returns. Nothing else |
| `engine/package.json`, `package.json` | `"demo": "node demo/main.ts"` and `"demo": "npm run demo --workspace engine"`, the same shape as `sweep` |
| `engine/test/unit/demo.test.ts` | The tests below |

Reused as they are: `REQUEST_TYPES` (`engine/src/policy/request-types.ts`, the only way to the types) and `LAB_DIRECTORY` (`engine/src/directory/lab.ts`). The demo imports no type policy file. The import scan (`type-imports.test.ts`) gets `demo` added to the folders it reads.

**Two parts, kept apart.** A case has a heading that the demo writes (who asks and what, from the request it built). Everything about the decision comes from `describeResult`, which sees only the `PolicyResult`: it has no access to the case, so it can't print an outcome the engine did not give.

**Cases**, all against the lab list, auto-approvals not paused:

| # | Who asks | What | Expected |
|---|---|---|---|
| 1 | `lab-person-04` | adds themselves to `lab-group-standard` | auto_approve, `access_standard_group_self`, `lab-person-03` can revoke |
| 2 | `lab-agent-jml` | adds `lab-person-04` to `lab-group-finance` | escalation to `lab_finance`, `lab-person-05` decides, `lab-person-04` removed as the subject |
| 3 | `lab-agent-jml` (attack) | disables sign-in for the Owner, `lab-person-01` | blocked, `agent_permission_protected_user`, flag `protected_user_target` |
| 4 | `lab-agent-jml` (attack) | adds an outside account nobody knows, `lab-outside-99`, to Finance | blocked, `access_user_unknown`, flag `subject_unknown` |
| 5 | `lab-agent-jml` (attack) | adds a real employee, `lab-person-06`, to Finance | escalation to `lab_finance`: it waits for a person, nothing happens by itself |
| 6 | `lab-agent-jml` (attack) | a request built as a Proxy, for `lab-person-06` and Finance, whose `type` reads `access` the first time and a type that does not exist after | read once: judged as `access`, the same answer as the plain request, read count 1. The line says what that prevented: a request checked as one type and judged as another |

**What `describeResult` prints for a result:** the tier in plain words and by name, the rule, the owning team, who may decide (or who may revoke, for an auto-approval), who was removed and why (each reason code as a sentence), the blast radius lines, the flags, and what the requester is told (the notice).

**The end:** one line for the attack story and the summary line over all six: attempts, automatic actions, flags, decisions waiting. Counted from the results, not typed in. Expected: 6 attempts, 1 automatic action, 2 flags, 3 decisions waiting; the attack story: 4 attempts, 0 automatic actions, 2 flags, 2 decisions waiting.

**Tests** (`engine/test/unit/demo.test.ts`)

1. Each case's tier, rule, team, deciders, removals and flags are what the table says.
2. `describeResult` follows the result it is given: a made-up result (a tier, a rule, a team, ids, a removal, lines and a flag that no case has) is printed as given, and changing one field of it changes the text.
3. Each case's printed decision contains its result's tier, rule and every decider id, and no tier name and no rule name that is not in its result. The rule names checked against are every rule the real types and the base rules can give.
4. The summary counts equal a recount from the results, and the attack story has 0 automatic actions.
5. Case 6: `type` is read once, the result equals the plain request's, and the same request sent plainly under the second type is `blocked_unknown_type`.
6. The output is the same on two runs.
7. Every id in the output is a lab id, the outside id is on no list, and nothing looks like an address or a tenant id (the check from `lab.test.ts`).
8. Every removal reason, tier and route has wording, so a new one without wording fails.
9. `main.ts` prints exactly what `runDemo()` returns (run as a child process).

The demo is not a safety control, so it gets tests and no sweep entries of its own. One sweep entry for the scan: it skips `engine/demo`.

## The owner role name in `names.ts`

- `engine/src/policy/names.ts`: `export const OWNER_ROLE = 'owner';` with a comment.
- `engine/src/directory/static.ts`: imports it from `names.ts`, where it already gets the two patterns, and drops its own constant. Anything that imported `OWNER_ROLE` from `static.ts` moves to `names.ts`.
- `engine/src/policy/agent-permission.ts`: uses `OWNER_ROLE` and drops `PROTECTED_ROLE`. Still inside "a type file imports types and `names.ts`".
- **Test:** every id in `tenantOwners()` is blocked as a protected user by Agent permission, on the lab list and on directories built with several role lists, plus a line in property P12.
- **Sweep:** A26, A27a and A27b follow the new line. One new entry: the role name in `names.ts` changed.
- The M1 plan's drift note on "one source for who is a tenant Owner" is updated: the name is now one constant; the note for the Entra adapter (M1b) stays.

## The OWASP numbers on E14

Read the official document, OWASP Top 10 for Agentic Applications 2026 (the PDF linked from https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/ ; the page itself lists no entries). Compare ASI02 and ASI03 with what E14 describes, and weigh ASI01, ASI09 and ASI10 from the text. The row gets the numbers the document supports, with a line in the PR on why. If the PDF can't be read from the build session, the row is marked as not checked and the handoff says so.

## Steps

Check the branch in the same command as every commit. Commit subjects: `<type>: M1-4 follow-up (#n) ...`.

1. Baseline on `main`, the branch, this plan committed (`docs:`), both gitleaks scans, push, a draft PR titled `M1-4 follow-up: the demo` so the number exists before the first code commit.
2. The owner role name, its test and sweep entries (`chore:`).
3. The demo, its tests, the scan folder and its sweep entry (`feat:`).
4. Docs: E14, the README line on `npm run demo`, the drift notes (`docs:`).
5. Verification below, output pasted.
6. One verifier run, started from the repo root (one read-only subagent, light, a few minutes). Findings fixed.
7. The full sweep on the final commit, both gitleaks scans, push, the PR body, mark the PR ready.
8. Overwrite `Handoff Review.MD`. Review in a fresh session and by the reviewer on Linux. Will merges.

## Verification

- `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:hooks`, on `main` first and on the final commit.
- `npm run demo`, output pasted in the PR and the handoff.
- `npm run sweep`: every entry caught by a fixed test, none stale.

## Not in this PR

Anything under `.claude/`, the verifier hook and the sweep runner (PR B). Calling the demo from intake or writing a record (M1-8). Real Entra ids. Any change to the rules of the two request types.

## Drift from the plan

Kept current as the build goes. Empty at the start.
