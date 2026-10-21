---
name: claims-match-proof
description: Use when writing a doc, comment, plan, handoff, PR body, commit message, notice text or threat model row. Say only what a test or a recorded run shows. A threat row is Built only when a test fails without the control, otherwise Partial and saying what is missing. Untested is said as untested.
---

# Claims match proof

**The rule.** A doc, comment, plan, handoff, notice or threat row says only what a test or a recorded run shows. A threat row is Built only when a test fails without the control; otherwise it is Partial and says what is missing. Untested is written as untested.

## While writing

- For each claim, name what shows it: a test, a sweep entry, a command and its output, a live check with its date and version. If there is none, say "not tested" or "reasoned from the docs, not tested".
- Counts come from the output of the run, pasted, never from memory or arithmetic. Recount after any change.
- An instruction is not a control. "Read-only" in a prompt, or a rule in `CLAUDE.md`, is an instruction until something enforces it.
- Absolute words need absolute proof: "never", "nothing", "every", "always". If a test covers one path, say which path.
- A notice to a person states what the system did. "It has been reported" is true only if a report was raised.
- A behaviour change goes in the drift section even when it seems small, with the reason.
- Threat rows: Built needs a test that fails when the control breaks. Otherwise Partial, Manual or Gap, with what is missing named. Move a row down when proof turns out weaker than claimed.
- When text and code disagree, fix one of them in the same PR, and say which.

## Examples from this repo

1. **"Read-only" was only an instruction (#2).** The verifier subagent inherited the project's allow rules (`git add`, `commit`, `switch`), so "read-only" was only a line in its prompt. Fixed with a default-deny command hook; threat row B10. `7089ac2`.
2. **Four claims in one PR (#7).** The test count said 271; it was 270 tests plus a fixture file counted as a passing test. A notice said "It has been reported" where nothing was flagged. A comment said "Nothing is read twice", too strong, since canonical JSON reads an array's length more than once. And a fix changed behaviour (an owner that is not a string became a directory failure, not a block) without saying so. Plan `docs/plans/2026-10-10-m1-pr3-policy-base-rules.md`, "After the review of PR 7" (item 8), "After the verifier run on the review fixes", and "After the verifier run on the read-once fix".
3. **"The shell stays at the root" (#13).** The plan said that after a rewrite the verifier's shell stays at the root. In the live run it did not, and a git diff from a subfolder printed nothing with no error. The text was corrected and git paths now start with `:/`. Plan `docs/plans/2026-10-12-m1-4-follow-up-verifier-root.md`, "After the verifier run"; `4eb90d9`. In the same PR, threat row B4 went from Built to Partial once the subfolder gap was found: same plan, "After the reviewer's read of `171b607`"; `e348959`.

Also: #6, three doc claims that said more than the code (plan `docs/plans/2026-10-04-m1-pr2-canonical-fingerprint.md`, "After the fresh-session review of PR 6"; `59e0932`). #12, demo text that claimed what it had not measured (`docs/reviews/PR-12.md`, V-1; `a52d5f4`).

## Backstop, and what it does not cover

- **Backstop:** the rule in `CLAUDE.md` ("A threat model row is Built only when a test fails if the control breaks"), the review in a fresh session, and Will's read before merge.
- **Not covered:** no test reads prose. A wrong claim in a doc, comment or handoff is caught only by a reader.
- This skill is advisory.
