---
name: test-proves-control
description: Use when writing or changing a test for a safety control, a property test generator, a coverage check or a mutation sweep entry. The test must fail by name when the control breaks, not by a time limit or by luck. Generated inputs must reach every rule they claim to cover in a measured share, and a check matches exactly what it means to match.
---

# A test proves its control

**The rule.** A test of a safety control must fail when the control breaks, and fail by name: not by a time limit, not by luck. Generated inputs must reach every rule they claim to cover, in a measured share. A check matches exactly what it means to match.

## While writing

- Break the control on purpose and watch the test fail, before calling it done. Add the break to `engine/sweep/mutations.ts` in the same PR. Only a catch by a fixed test counts.
- The failure must name the control: an assertion message or a test name. A run stopped by a time limit, or a crash somewhere else, is not a catch.
- A test that starts a child process from a value under test checks that value first, and gives the child its own short time limit.
- Property tests: measure where the generated inputs land. Every tier, route and rule they claim must come out in a set share, and a test fails when it does not. Draw toward the cases that matter, not evenly.
- Match exactly. Compare a key name, a whole line or a parsed value, never "the word appears somewhere in the output". Output can hold paths and names that contain any word.
- A rule or check that can't be shown to fire on a sample is not a control. Show it on a sample, or remove it and say so.
- When a sweep entry is SLOW (more than 3 times the baseline), find out why. It is usually a catch for the wrong reason.

## Examples from this repo

1. **95.5% of generated requests ended blocked (#7).** The property generators drew evenly, so 70% were unknown requesters, and the properties about who may decide ran on about 22 useful cases out of 500. The generators now lean toward real requesters, and the coverage test counts: each tier, route and rule must come out of at least 0.5% of 4,000 runs, fewer than 70% may end blocked, more than 15% must reach a team. Plan `docs/plans/2026-10-10-m1-pr3-policy-base-rules.md`, "After the third review of PR 7"; `e594c2e`. The test is "the generators reach every tier, both routes and each rule, often enough to count" in `engine/test/unit/policy/properties.test.ts`. Same plan, "After the verifier run on the read-once fix": the lint rule `no-implied-eval` was removed because it could not be made to report, "and a rule that can't be shown to bite is not a control" (`fc0b65e`).
2. **J1 was caught only by the time limit (#8).** J1 removes the reporter flag. The test that runs Node the way the sweep does then started the whole suite again and again until the 180 second limit. Caught, but for the wrong reason. Fixed: the test checks its two arguments first and the inner run has its own 30 second limit, so J1 fails by name. Plan `docs/plans/2026-10-10-sweep-script-and-purity-follow-up.md`, "After the reviewer's rerun of the review fixes"; `74c4b9c`. This led to the SLOW mark.
3. **A test matched "allow" anywhere (#13).** The test that the verifier hook never prints a decision matched the words "allow" and "approve" anywhere in the output, which holds the repo's path. It now matches key names. Plan `docs/plans/2026-10-12-m1-4-follow-up-verifier-root.md`, "After the verifier run"; `4eb90d9`.

## Backstop, and what it does not cover

- **Backstop:** the mutation sweep (`npm run sweep`). Only a catch by a fixed test counts; a run with no summary is DID NOT COMPLETE; an entry over 3 times the baseline is marked SLOW. The two coverage tests in `properties.test.ts` measure the policy generators. Threat row B13.
- **Not covered:** the sweep runs by hand, not in CI. A run stopped at the time limit still counts as caught, and SLOW is reported, not a failure. Nothing measures coverage for generated inputs outside those two coverage tests. Nothing checks that a new control adds its sweep entries; review does. "Matches exactly" is checked by review only.
- This skill is advisory.
