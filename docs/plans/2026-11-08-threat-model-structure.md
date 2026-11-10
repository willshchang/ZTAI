# Plan: Workshop (#32), the threat model structure (fix day 2, part 1)

Planned and built in one fully agentic run, as Will asked on 2026-11-09: Code plans, builds, checks and opens the PR with no stops. The review and the merge stay Will's. Fix day 2 is two PRs (registry, Nov 8); this is the first, and it settles #26 F-2.

- PR title: `Workshop (#32): the threat model structure` (if GitHub gives another number, the title and this plan follow it; commits keep theirs)
- Branch: `docs/threat-model-structure`, off `main` at `d3ddbb6` (the merge of #29)
- Intent: `intent/threat-model-structure.md` (copied by hash, `3daea3cc...e7e5`)
- Registry before the build: copied by hash in its own commit (`4f8ad6cd...a651`)
- Modules: Repo layout and ADRs (the threat model); Review and registry (the records the stories move to); Mutation sweep; Intent and plans
- Guard files: none. No engine code, migration or `package.json` change.

## Context

`docs/THREAT_MODEL.md` grew row by row with no fixed shape. 17 of its 46 rows have a Status over 800 characters (P2, P3, P12, E2, E8, E15, E18, B1, B3, B4, B10, B11, B12, B13, B14, B15, B16, measured on `main`). Some hold dated live-check stories; others hold long lists of what each test fails on. A reader can't quickly see what holds, what is missing and what is accepted, and nothing stops a new row from growing the same way. This PR gives every row one shape, moves the stories word for word to the review records they came from, adds a format test with sweep entries, and maps NIST's ten agent identity tenets to the existing rows.

## Found while planning

1. **The count holds.** 17 rows over 800 characters, as the intent says.
2. **Where the stories are.** A date in running text appears in B3, B4, B10, B12 (its threat line and its Status), B13 (its Control), B15, B16 and E17. B14, which F-2 names, holds no dated story: its long Status is control detail and limits, so it is split, not moved.
3. **Dates that are not stories.** B1 (`(run through gitleaks stdin, 2026-10-31)`), B3 (`(M1-5 test with a dummy file, 2026-11-01)`) and B16 (`(seen 2026-11-01)`) cite, in parentheses, when one fact behind a limit was measured. Moving those sentences would take a limit out of its row. E12 has a date inside a plan file name, in a link.
4. **No summary line disagrees with its row.** All 46 index lines give the same status word as their row (checked by script on `main`). So no summary line is corrected; the handoff shows the check.
5. **The sweep can't see `docs/`.** It copies `engine/` and the files in `EXTRA_FILES` (`engine/sweep/judge.ts`). A test that reads the threat model and the records would fail its baseline in the copy and nothing would be swept. So `EXTRA_FILES` gains `docs/THREAT_MODEL.md` and the four records the History links name, as it already does for the skill files. `judge.ts` is the Mutation sweep module (Workshop), not engine code, but it is not in the intent's list of affected files, so it is named here.
6. **B1 says Built while one part says Partial.** Its Status opens "Built:", then "Partial: the CI `secrets` job", and its Limit says a real connection string passes both the hook and the job. The intent forbids a status change here. Item P-71.
7. **Moving B15's ask-rule live check takes "no test repeats it" out of the row.** The sentences that say so are about that live check ("It ran twice ...") and can't stay without it. The row's Built still claims only that the rule is in `.claude/settings.json`. Item P-72.
8. **Control is left as it is, except for stories.** The intent splits Status into its three bullets. B10's Control still holds "Limits: ..." sentences linked to the next one by "So the hook checks git paths", and the Controls of B10, B12, B14, B16, E15 and E18 run 1,400 to 2,700 characters. Item P-73.
9. **NIST's names, checked at the source.** The NIST page (Booth, Fisher, Galluzzo and Clancy, October 27, 2026) has ten tenets, "01 Distinct Agent Identification" to "10 Immutable Evidence"; the Lab's table uses the same names. The Lab's engine column uses other words (Built in part, Designed) and gives 01 and 10 as Planned, where the engine's rows give Partial (E7) and Later (E3). Item P-75.
10. **Commit names drift from PR numbers.** M1-5's commits say (#25) and M1-6's say (#27); the records are `PR-26.md` and `PR-28.md`. Stories go by the record's number.
11. **The registry copy says November 10.** Its Last Updated line reads November 10, 2026; this machine's date is November 9. Copied as given. Item P-76.

## Open question 1: a home for each story

The commit that first wrote each story into the threat model was found with `git log -S`.

| Row | Field | Story | Home | Why |
|---|---|---|---|---|
| B3 | Status | The install and live checks A1 to A5, 2026-10-13, with the method note | `PR-14.md` | Written in `59b5902`, M1-4 follow-up (#14) |
| B4 | Status | The 2026-10-12 live check (`protect-paths.mjs` renamed), and the `engine/yarn.lock` write in a subfolder session | `PR-13.md` | Written in `171b607`, #13's live checks (#13 L-1) |
| B10 | Status | The 2026-10-12 live runs: the root scripts from `engine/`, the renamed `verifier-commands.mjs`, the git path, the verifier in a subfolder session | `PR-13.md` | Written in `4eb90d9` and `171b607`, #13 |
| B12 | Threat | "Seen on 2026-10-12": the `engine/yarn.lock` write | `PR-13.md` | The same event as B4's, seen in #13 (L-1) |
| B12 | Status | The install and every live check, 2026-10-13 (B1 to E), with the method note | `PR-14.md` | Written in `59b5902`, #14 |
| B13 | Control | "Found by Will on 2026-11-02", the skills loading in the M1-5 build session | `PR-26.md` | Written in `9df34d2`, M1-5 (#26) round 1 |
| B15 | Status | The ask rule's live check, 2026-11-01 (L-2 of #26), and the CI rule's check on a real PR, 2026-11-04 (L-3 of #26) | `PR-26.md` | L-2 was written in #26; L-3 was written during M1-6 (`44b4020`) but is #26's check, so it goes with #26's record |
| B16 | Status | The port check, 2026-11-01 (L-1 of #26) | `PR-26.md` | Written in `d45e832`, #26 |
| E17 | Status | "Seen twice": the reviewer's repro and the probe of 2026-11-06 | `PR-28.md` | Written in `ed2a522`, #28 round 3 (review C-8 of #28) |

Where a story came from more than one PR: B12 has two stories with two homes, one each; B4 and B12 tell the same #13 event, so both go under `PR-13.md`, each under its own row; B15's L-3 goes to `PR-26.md` by its ID.

Each record gets a new last section before its change log, "Stories moved from the threat model" (section 5 in `PR-13.md` and `PR-14.md`, section 7 in `PR-26.md` and `PR-28.md`), with one line saying what it is, then one subsection per row, `### Row B4`, with the field it came from and the sentences in their old order. Each record's Last Updated and change log say so. The records are the reviewer chat's files; the intent asks for this move, and the handoff names the four files for the reviewer.

## Open question 2: the rule that tells a story from control detail

**A date in running text marks a story. A date inside parentheses is a citation and stays.**

- A date is an ISO date (`2026-10-12`) that is not part of a name (no letter, digit, `.`, `/` or `-` touching it, so `2026-10-04-m1-engine-core.md` is not one), or a month's name or its short form followed by a day (`October 12`, `Oct 12`).
- Text inside parentheses is removed first, innermost first, then the field is searched. So `(seen 2026-11-01)` and a link's address pass; "Live, on Claude Code 2.1.296 on Windows, 2026-10-12, ..." does not.
- It applies to every field except History, where the links and their dates belong.
- Why this rule and not "a date and a word such as seen or ran": B10's "On 2026-10-12, in the default permission mode: ... was refused" is a story with none of those words, and B1's dated citation has "run". A date in running text is the one mark every story here has, and the three citations are the only dates that back a limit.
- What it does not catch, said plainly: a story written inside parentheses, and a story with no date. A reviewer reads for those. Item P-74.
- When a story moves, the undated sentences that only tell the same run move with it (B3's "Only those runs count", B12's "B1:" to "E:" lines). A sentence that says what holds today stays in the row, even when it mentions the event (B3's "At the install Will replaced his user allow list, from 33 rules to 4").

The sweep entries that prove it are under "Sweep entries" (Q12 to Q17).

## The row shape

Written into "How to read this":

```
### B4: Claude edits a file it must never touch

- **Threat:** one line
- **OWASP:** ...
- **Where:** ...
- **Control:** what holds
- **Status:** one word: Built, Partial, Manual, Planned, Later or Gap
  - **Built:** each control in place, with the test that fails if it breaks
  - **Missing:** what is not built or not tested yet, with its registry row or milestone where it has one
  - **Limits:** what is accepted, and why
- **Check it:** the commands and files
- **History:** links to the review record sections that hold the row's stories, or None
```

How the move is done, so that every sentence keeps its words:

- **Sentence by sentence.** The old Status is split into sentences; each goes whole to Built, Missing, Limits or a record. A sentence is never cut. Inside a bullet, sentences keep their old order unless a reference needs another (B3, B4 and B12, named below).
- **The status word moves to the Status line.** "Partial. Built: ..." becomes `Partial`, and the rest is split. When the old status has more than the word in front ("Planned (M1 core, M1b API)", "Gap (review C-10 of #28).", "Built for the two id fields, ..."), that whole phrase stays a sentence and goes to its bullet; for a row where nothing is built, it opens Missing.
- **Labels.** A leading "Built:", "Missing:", "Limit:" or "Limits:" is dropped only when its sentence opens the bullet of that name, so the bullet doesn't say "Built: Built:". Labels with more in them ("Missing, so not Built:", "Built in M1-6 (#28):") stay.
- **Threat** is the row's bold line with its bold marks removed, or the heading's text when the row has none.
- **OWASP, Where and Check it** don't change. Control changes only where it holds a story (B13).
- **A bullet with nothing to say says None.** No other new words go into a row.
- The 17 rows whose old status is a word, or a word and a milestone (P1, P4 to P8, P10, P11, E1, E3 to E5, E9, E10, B6, B8, B9): Built None, Missing the old status phrase ("Planned (M3)", "Later"; None for B6 and B8, which are Manual), Limits None.

The other 29 rows, where the judgment calls are:

| Row | Built | Missing | Limits | Moved |
|---|---|---|---|---|
| P2 | the base rules and their tests | the call from the decision path (PR 9) | type policies are trusted code | |
| P3 | the fingerprint, the blast radius list | the check on approve, safe rendering (M1, M3) | ids shown as ids | |
| P9 | the one rule and its tests | not wired in (M1-8) | None | |
| P12 | Built for the id fields, `params` and `reason`, with the tests | the two Gaps (space characters; look-alikes, M3) | the Cf joiners | |
| E2 | M1-7's link; M1-6's tests | the owner can turn triggers off; the last rows; no schedule (P-57); `created_at` | the tenant lock and timeout (P-53) | |
| E6 | the named rule; the Revoke path | it checks the path, not policy (R1-1 of #29); the record, feed and Revoke (M1-8, M3, M2) | None | |
| E7 | the three checks | not wired in; sign-in (M1b); the agent's identity (M2); `tid` plus `oid` | None | |
| E8 | the input, read once, shapes, notices, the scan, the lint rules, `combine` | no model to test yet | tripwires; trusted type policies; the Proxy traps; `params` strings | |
| E11 | the no-flag rule; a type's flags | filing and caps (M1, PR 11) | None | |
| E12 | M1-7's top-level `params` check | Planned (M1b), the must-have | below the top level | |
| E13 | the policy core checks | not wired in | delegation for people is later | |
| E14 | the check and its tests | not wired in; privileged roles (M1b) | None | |
| E15 | M1-6's tests | no page before M4 (P-50), one alert (P-51), what the requester sees, the idle listener (P-58) | class 08 from a bug (P-60) | |
| E16 | None | Gap (C-10 of #28); the later fix | None | |
| E17 | None | Gap (C-8 of #28); no test; where a fix belongs | None | the probe, to `PR-28.md` |
| E18 | M1-7's tests | who chose the move (R1-1 of #29), and the list after it | None | |
| B1 | the ignore file and hook; the CI job | no test of the job | hooksPath (Manual); the connection string (P-36); no real secret until M4 | |
| B2 | the two hooks, sweep, CI | None | hooksPath (Manual); the deny rules | |
| B3 | the user-level rules, why user level, their tests | the project rules' test; the Gap and its three sentences | Manual install; what the rules cover; the allow list; no backup at commit; other machines | install and A1 to A5, to `PR-14.md` |
| B4 | root sessions; the registration test; CI | Not covered: a subfolder session, then what stands behind it; no sweep for the checks inside | None | the 2026-10-12 check, to `PR-13.md` |
| B5 | controls in place; the image pin and its tests | no test of pins, `contents: read` or timeouts; gitleaks by hand | Dependabot settings (Manual) | |
| B7 | None | None | the free plan; rulesets | |
| B10 | the hook, the rewrite, tests, sweep, CI | `ZTAI_REQUIRE_SHELLS` | the PowerShell prompt | the 2026-10-12 runs, to `PR-13.md` |
| B11 | the list and its tests | None | it doesn't stop a change; no stop at run time; the workflow from the PR | |
| B12 | the check, the guard, the snippet, their tests, then the guard's own two places | None | Windows-only path forms; Manual install; the list of limits | the install and checks, to `PR-14.md`; the threat line's "Seen", to `PR-13.md` |
| B13 | the verdicts, the coverage tests, M1-5's database guard | coverage outside two tests; the skill; blind checks | seen on Windows only; the workflow from the PR | the Control's "Found by Will", to `PR-26.md` |
| B14 | the guard test, the setting | not tested live | everything under "Not covered" | |
| B15 | the CI rule, how migrations run, M1-6's order rule | None | red doesn't block; workflow; shell writes; the empty database; the base commit (P-55) | L-2 and L-3, to `PR-26.md` |
| B16 | the tests, M1-6's tests, why R1-1 mattered | the `CREATE ROLE` log (P-41); reading `.env` is B3's | the `PG` check, the group, `takes only the variable it needs`, no `.env`, Docker, the override file, the superuser | L-1, to `PR-26.md` |

Reordered inside a bullet, so a reference reads: B3 Built ("Why user level" after the user-level rules), B4 Missing ("Not covered" first, then "Since M1-4 follow-up (#14) two things stand behind that gap"), B12 Built (the tests after the list they test, then the guard's own two places).

## NIST agent identity tenets

A new section after "What we protect": one line on the source, then a table of Tenet, Status and Rows, then one line on what no row covers. The status is the weakest of the cited rows, strongest to weakest Built, Partial, Manual, Planned, Later, Gap (this order is written into "How to read this"; it is used only here). No new threat rows. NIST's page goes into Official References.

| Tenet | Rows | Status | Why these rows |
|---|---|---|---|
| 01 Distinct Agent Identification | E7 | Partial | An agent is looked up under its own id and kind; sign-in and its own Entra identity are planned |
| 02 Agent Linking, Delegation & Attenuation | E7, E13 | Partial | E7 blocks an agent with no known owner; E13 lets an agent act only for its own owner, and the owner's standing lifts nothing |
| 03 Least & Zero Standing Privilege | P2, E4 | Planned | P2 keeps duties apart; E4 is the executor's scoped identity and allowlist (M2) |
| 04 Short-Lived, Dynamic & Revocable Authorization | E1, E6, E10 | Planned | The single-use, short-lived approval; Revoke with no time window; the pause |
| 05 Human-in-the-Loop Triggers | P1, P3, P8, P9 | Planned | P9's threshold; P1's routing to the entitled; P3's true context; P8's consent fatigue |
| 06 Mandates and Constraints | P3, E7 | Partial | Structured, fingerprinted requests; an agent held to its allowed types (the templates) |
| 07 Architectural Separation of Policy from Reasoning | E8 | Partial | Policy is code; a model never approves or routes; free text never reaches policy |
| 08 Deterministic Access Decisions | E8 | Partial | Policy is a pure function of structured fields and directory facts |
| 09 Continuous Monitoring | P8, E11, E14 | Planned | The pending cap and its alert; friction flags; the flag on an agent aimed at an Owner |
| 10 Immutable Evidence | E2, E3 | Later | The append-only, hash-chained record; the chain head kept elsewhere (Later) |

Not covered by any row, said under the table: tenet 06's signed mandates (nothing signs a request or a request type) and tenet 09's anomaly detection.

## The format test

`engine/test/unit/threat-model-format.test.ts`, one file, ASCII only. It reads `docs/THREAT_MODEL.md` and the records that History names, and fails, naming the row, if:

1. a row's fields are missing, extra or out of order (the ten names, in order);
2. a line in a row is not a field;
3. Built, Missing or Limits is not a bullet under Status, or another field is;
4. a field is empty (it says None);
5. the Status is not exactly one of the six words;
6. the row's status word differs from the first word of its index line; a row has no index line or two; an index line has no row; an index link doesn't lead to its row's heading;
7. any field but History holds a date in running text (the rule above);
8. History is not None or `[text](reviews/PR-<n>.md#anchor)` links joined by "; ", or a link names a record or a section that doesn't exist;
9. the NIST table's names are not NIST's ten, in order; a tenet cites a row that doesn't exist, or links to the wrong heading; a tenet's status is not the weakest of its rows.

The test on the real file asserts no problems and at least 46 rows. Each check also runs on a copy of the real text with one thing broken in memory, and asserts the exact list of problems, so a check that stops working changes the list and fails by name. Two unit cases pin the order used for "weakest" and the anchor rule (GitHub's lower case, punctuation dropped, spaces as `-`).

## Sweep entries

New letter Q (unused). Each breaks one check in the test file; the named case must fail. The final list, as built (29 entries; see the drift section):

| ID | Breaks | Caught by (the first failing test in the sweep run) |
|---|---|---|
| Q1 | fields compared as a set, so their order passes | a row with two fields in the wrong order is named |
| Q2 | a missing field passes | a row with a field missing is named |
| Q3 | a line in a row that is not a field passes | a line in a row that is not a field is named |
| Q4 | Built, Missing or Limits may stand outside Status | Built, Missing or Limits outside Status is named, and so is another field under it |
| Q5 | another field may stand under Status | the same |
| Q6 | an empty field passes | an empty field is named |
| Q7 | any status passes, not only one of the six words | a status that is not exactly one of the six words is named |
| Q8 | a row's status word is not compared with its index line | the same, and a status word that differs from its index line is named |
| Q9 | a row with no index line passes | a row with no index line, or two, is named |
| Q10 | a row with two index lines passes | the same |
| Q11 | an index line with no row passes | an index line with no row is named |
| Q12 | an index line may lead somewhere other than its row | an index line that does not lead to its row is named |
| Q13 | the story rule never finds an ISO date | a dated story in a Status bullet is named |
| Q14 | the story rule reads the Status bullets only | a dated story in Control or in Threat is named |
| Q15 | the story rule never finds a date written with its month's name | a date written with the name of its month is named |
| Q16 | the story rule reads inside parentheses | the real file (B1, B3 and B16's citations) |
| Q17 | the story rule counts a date inside a file name | a date in parentheses and a dated file name are not stories |
| Q18 | the story rule reads History too | the real file (History's dates) |
| Q19 | History may hold any text | History that is not None or links to review records is named |
| Q20 | a History link to a record that does not exist passes | a History link to a record or a section that does not exist is named |
| Q21 | a History link to a section that does not exist passes | the same |
| Q22 | the NIST table's names are not checked | a tenet that is missing or not named as NIST names it is named |
| Q23 | a tenet may be weaker than the weakest of its rows | a tenet whose status is not the weakest of its rows is named, stronger or weaker |
| Q24 | a tenet's status is not compared with its rows | the same |
| Q25 | a tenet citing a row that does not exist passes | a tenet that cites a row that does not exist is named |
| Q26 | a tenet's link may lead somewhere other than its row | a tenet's link that does not lead to its row is named |
| Q27 | the order for the weakest word swaps Partial and Manual | the order case (and the status message, which lists the words in order) |
| Q28 | an anchor keeps the heading's punctuation | the real file, and the anchor case |
| Q29 | a threat model with no NIST section passes | a threat model with no NIST section is named |

The sweep list's own test holds each find text to exactly one match. `CLAUDE.md`'s count goes from 872 to 901.

## Files

- `docs/THREAT_MODEL.md`: every row reshaped; "How to read this"; the NIST section; one reference
- `docs/reviews/PR-13.md`, `PR-14.md`, `PR-26.md`, `PR-28.md`: the new last section, Last Updated, change log
- `engine/test/unit/threat-model-format.test.ts`: new
- `engine/sweep/mutations.ts`: Q1 to Q29
- `engine/sweep/judge.ts`: five lines in `EXTRA_FILES`
- `intent/threat-model-structure.md`: the Plan line only
- `docs/plans/2026-11-08-threat-model-structure.md`: this plan, with a drift section filled during the build
- `CLAUDE.md`: the sweep count, and one Conventions line (drift section)

## Build order (commits)

0. Done before the plan: the registry copy (`45470b5`) and the intent copy (`552ce81`), each checked by SHA-256 on the source, the working file and the blob.
1. `docs:` this plan, and the intent's Plan line.
2. `docs:` the rows reshaped and the stories moved, in one commit. A script in the session scratchpad writes it from `main`'s text and a list that says where each sentence goes, so every sentence is copied, not retyped. It refuses a list that drops or repeats a sentence, or puts a sentence with no closing full stop before another.
3. `docs:` "How to read this", the NIST section and its reference (Edit tool).
4. `test:` the format test, `EXTRA_FILES`, the Q entries.
5. `docs:` `CLAUDE.md`'s count, the plan's drift section and results.

## Verification

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:hooks`, with counts.
- `npm run sweep -- Q1 ... Q29`, every entry caught by a fixed test, on a clean tree, with its table.
- **The proof script**, separate from the one that writes the rows, run against `main`'s threat model and records: every sentence of every row's old Threat, Control and Status is found word for word (bold marks and the dropped labels aside) in the same row's new fields or in that row's new record section; every sentence in a new row or record section is found in that row's old text, apart from None; OWASP, Where and Check it are unchanged; every status word and every index line is unchanged. It lists each moved sentence with its home, and the Missing sentences that have no registry row or milestone. The script and its output go in the handoff.
- gitleaks: `gitleaks git --redact` and `gitleaks dir . --redact`, before the push.
- CI green on the last commit (`gh pr checks`).
- The push hits the ask rule on `git push`: a quick approval for Will. The intent's stop rule is about guard-file prompts, and none is needed.

## Not verified, said plainly

- `npm run test:db` is not run: the PR changes no database code and it needs Will's `docker compose up`. CI runs it.
- The verifier subagent is not run: Will's rule is to tell him before starting one, and its PowerShell form waits for a person. Offered in the handoff.
- That GitHub renders each anchor the way the test's rule builds it is checked for the 46 headings on `main` (every index link matches), not for every heading GitHub could see.
- The full sweep is not run; only the Q entries. Adding files to `EXTRA_FILES` changes only what is copied.

## Items

| ID | Kind | Grade | Area | Module | Impact | Issue | Suggested decision and why | When |
|---|---|---|---|---|---|---|---|---|
| #32 P-71 | Docs | Low | Docs | Repo layout and ADRs | Docs | B1's status word is Built, while its CI `secrets` job is "Partial" with no test and its Limit lets a real connection string through both checks (Found 6) | Will decides whether B1 reads Partial, a weaker word, which the move-only rule kept out of this PR | Fix day 2, part 2 |
| #32 P-72 | Docs | Low | Docs | Repo layout and ADRs | Docs | B15's own bullets no longer say that the ask rule's prompt has no test; the words moved with the live check to `PR-26.md` (Found 7) | A Missing line in new words: "No test shows the ask rule prompts; the live check is in History" | Fix day 2, part 2 |
| #32 P-73 | Docs | Low | Docs | Repo layout and ADRs | Docs | Control is long in B10, B12, B14, B16, E15 and E18 (1,400 to 2,700 characters), and B10's holds limits (Found 8) | Move Control's limits into Limits with light rewording, in a docs PR | Next docs PR |
| #32 P-74 | Gap | Low | Workshop | Repo layout and ADRs | Docs | The story rule passes a story inside parentheses or with no date | Accept: named in "How to read this"; a reviewer reads for it | Closed by design, if Will agrees |
| #32 P-75 | Docs | Nit | Lab | Control Panel and docs | Docs | The Lab's engine column gives tenets 01 and 10 as Planned; the engine's table gives Partial (E7) and Later (E3) (Found 9) | Align the Lab's column at its next update | The Lab's next docs PR |
| #32 P-76 | Docs | Nit | Docs | Review and registry | Docs | The registry's Last Updated reads November 10, 2026; it was copied on November 9 (Found 11) | Fix in the next registry update | The next registry update |
| #32 P-77 | Gap | Nit | Workshop | Mutation sweep | Workshop | `EXTRA_FILES` must list each record a History link names; a new link to a new record fails the sweep's baseline until it is added | Accept: it fails loudly, not silently | Closed by design, if Will agrees |
| #32 P-78 | Docs | Low | Docs | Repo layout and ADRs | Docs | 13 Missing sentences name no registry row, milestone or row: P12, E2, E17 (2), E18, B3 (2), B4, B5, B13 (3), B14 (found by the proof script) | Give each a registry row, or move it to Limits where it is accepted, in new words | Fix day 2, part 2 |
| #32 P-79 | Docs | Nit | Docs | Review and registry | Docs | `docs/reviews/README.md` section 2 doesn't name the new last section a record can hold, "Stories moved from the threat model". It is the reviewer's file, so this PR doesn't edit it | The reviewer adds one line to section 2 | The next registry update |

## Drift from the plan

- **29 Q entries, not 27.** Writing the test added two checks the plan's list didn't have: a row with two index lines (Q10) and a threat model with no NIST section (Q29). The sweep table above is the final one; from Q10 on, the numbers moved.
- **The proof script's first run reported two false failures,** B6 and B8. Their whole old status was the word "Manual", which now sits on the Status line, and the script searched only the other fields. It now searches the Status line too. Then, to show it can fail: with one word changed in P2's Built and one moved sentence dropped from `PR-14.md`, it failed on both, in both directions; the generator restored the files and it passed again.
- **`CLAUDE.md` gains one Conventions line** besides the count: every row keeps one shape, a story goes to its PR's record, and a History link to a new record needs that file in `EXTRA_FILES`. The plan named the count only.
- **The index message** reads "the index line's word is Planned, the row's status is Partial", so a status with more than the word ("Planned (M3)") reads clearly too.
- **Missing sentences with no registry row or milestone:** the proof script lists 13 (Item P-78).

## Results

- Commits: `45470b5` (the registry, by hash), `552ce81` (the intent, by hash), `afb537a` (this plan), `f36d5ec` (the rows and the stories), `94f2731` (How to read this and the NIST table), `1be5613` (the test, `EXTRA_FILES`, Q1 to Q29), then this commit.
- `npm run typecheck` and `npm run lint`: clean. `npm test`: 595 tests, 595 pass, 0 fail, 0 skipped (24 of them new). `npm run test:hooks`: 244 tests, 243 pass, 0 fail, 1 skipped (the Windows-only case, a folder with no read access, proven on Linux in CI). Windows 11, Node 24.
- Sweep of `1be5613`, Q1 to Q29: 29 caught by a fixed test, 0 by property tests only, 0 survived, 0 slow; the engine tests' baseline run took 4.2 seconds.
- The proof script: 46 rows, 489 old sentences, every one found; 36 of them in the records; 565 new sentences checked, every one from the row's old text or None; no index line, OWASP, Where, Check it or status word changed; outside the rows, only the replaced sentence of "How to read this" (3 lines) left the file.
- gitleaks and CI: in the PR body and the handoff.
