# Intent: one structure for the threat model, and the NIST agent identity tenets

**Author:** Will Chang  
**Status:** ready  
**Date:** November 8, 2026  
**Plan:** `docs/plans/2026-11-08-threat-model-structure.md`

---

## Problem

`docs/THREAT_MODEL.md` was written row by row as each control was built, with no fixed shape. 17 of its 46 rows have a Status over 800 characters: some hold live-check stories (B3, B10, B12 and B14 among them, registry #26 F-2), others dense lists of what each test fails on (E8, E18, E2, B16). A reader can't quickly tell what holds, what is missing and what is accepted, and nothing stops the other rows from growing the same way. Nothing checks that a row's status word matches its line in the summary tables either.

Separately, NIST's ten design tenets for agent identity (October 27, 2026) are mapped in the public Lab's threat model, but not in the engine's own.

## Proposed outcome

1. **One shape for every row, all 46,** written into the threat model's "How to read this" section:
   - **Threat:** one line.
   - **OWASP** and **Where**, as today.
   - **Control:** what holds, in a few sentences.
   - **Status:** one word (Built, Partial, Planned, Manual, Later or Gap), then three sub-bullets: **Built** (each control with the test that fails if it breaks), **Missing** (each with its registry row or milestone), **Limits** (what is accepted, and why). A bullet with nothing to say says "None".
   - **Check it:** the commands and files.
   - **History:** links to the review record sections that hold the row's live-check stories.
2. **Every row reshaped into it, with the same words.** Live-check stories move word for word to a new section at the end of the review record they came from (`docs/reviews/PR-<n>.md`), and the row's History links there. Dense control detail is split into the Built, Missing and Limits bullets. No rule, limit or status word changes.
3. **A format test** that reads `docs/THREAT_MODEL.md` and fails, naming the row, if a row is missing a field or has them out of order, if its status word isn't one of the six, if its status word differs from its line in a summary table, or if a Status holds a dated live-check story instead of a History link. With sweep entries that break each check.
4. **A table, "NIST agent identity tenets",** with one row per tenet: NIST's exact name, the engine's status taken from the existing rows (the stricter word where two disagree), and the row IDs it rests on. No new threat rows.

## Affected users and systems

`docs/THREAT_MODEL.md`; the review records the stories came from; one new test file under `engine/test/unit/` and its sweep entries. No engine code, migration, guard file or `package.json` change.

## Constraints

- Move and split, don't rewrite: every sentence removed from a row appears in the same row's bullets or in the linked review record, word for word.
- No status gets stronger, and no rule, limit or Check it command is dropped.
- The summary tables at the top keep their rows; only a status that already disagrees with its row is corrected, to the row's word, and the PR lists each one.
- Plain words, no em dashes.
- **Fully agentic:** Code plans, builds, checks and opens the PR in auto mode with no stops. The review and the merge stay human. If a step would need a prompt (a guard file), Code stops and says so instead.
- Counts as part of fix day 2, with #26 F-2. The other fix-day rows are a separate PR.

## Acceptance scenarios

```gherkin
Feature: every threat row has one shape

  Scenario: Every row follows the format
    Given every threat row in docs/THREAT_MODEL.md after this PR
    When the format test reads it
    Then each has Threat, OWASP, Where, Control, Status with Built, Missing and Limits, Check it and History, in that order

  Scenario: The format test catches a broken row
    Given a copy of the threat model with one row missing a field, or with a status word not in the six, or differing from its summary table line
    When the format test runs
    Then it fails and names the row

  Scenario: Nothing is lost in the reshape
    Given every sentence removed from any row
    When the same row and the review records are searched
    Then each sentence appears there word for word

  Scenario: No rule changes
    Given every row before and after this PR
    When their status words, limits and Check it commands are compared
    Then none is removed or made stronger, and each corrected summary line is listed in the PR

Feature: the engine maps to NIST's agent identity tenets

  Scenario: Every tenet is mapped
    Given the new "NIST agent identity tenets" table
    When a reader looks for any of the ten tenets by NIST's exact name
    Then it has one row with the engine's status and the threat row IDs it rests on

  Scenario: Every cited row exists and no status is stronger than its rows
    Given each row ID the table cites
    When it is looked up in the threat model
    Then the row exists, and the table's status is no stronger than the row's
```

## Open questions

1. Which review record holds each story, when one came from more than one PR. The plan proposes a home for each.
2. How the format test tells a live-check story from control detail (for example a date and a "seen", "ran" or "live check" word in a Status line). The plan proposes the rule, and its sweep entries prove it.
