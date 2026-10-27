# Issue registry

**Purpose:** every issue raised in a PR's review or logged as its follow-up, in one place: what it is, how serious, when it gets fixed and why then, and what closed it. Every issue is closed in the end; the grade decides when, never whether.  
**Kind:** Record (a living register)  
**Topic:** the eZTrust Engine (ZTAI) and the Workshop around it  
**Owner:** the reviewer chat (Claude) drafts each update; Claude Code copies it in by hash; Will decides and merges  
**Source or copy:** source in this repo  
**Last Updated:** October 26, 2026 (round 1 of #24)  
**Related:** `docs/reviews/README.md` (the rules), `docs/reviews/PR-<number>.md` (the record each issue comes from), `docs/THREAT_MODEL.md`

---

## Fix day

Fix day 1 was PR #24 (Oct 26): it closed every open row whose When was the fix day. The count restarts: the next PR is 1, and the 4th PR after #24 (dependency updates don't count) is the next fix day. It works through the open issues below whose When is the fix day, oldest first.

## Open

| ID | Kind | Grade | Area | Module | Impact | Issue | Decision and why | When | Status |
|---|---|---|---|---|---|---|---|---|---|
| #14 R2-3 | Gap | Low | Workshop | Guards | Workshop | A stray `.git` in a subfolder makes the session guard treat that folder as a repo root, so a session opened there passes | Parked. Written down as a B12 limit in `4843068`; git doesn't track a `.git` entry, so one can't arrive by commit or PR | Guard hardening PR | Open |
| #18 R1-2 | Gap | Low | Workshop | Policy skills | Workshop | The skills walk skips `node_modules/` and the root `.sweep/`; a force-added file there, or an installed package with a `.claude/skills/` folder, is checked by nothing | Parked. CI's guard-file list flags a force-added file (B11); a failing check adds little while a red CI doesn't block a merge (B7). B14 names the limit (`1ed933c`) | When B7 closes | Open |
| #18 L-3 | Gap | Low | Workshop | Policy skills | Workshop | Not yet seen live: `/skills` shows no tool grants | Parked by Will: a look before work, no staged session | The next working session | Open |
| #18 L-4 | Gap | Low | Workshop | Guards | Workshop | Not yet seen live: a skill's shell line is replaced by `[shell command execution disabled by policy]` | Parked by Will. The registration test fails if `disableSkillShellExecution` is not `true`; the run-time behaviour is the settings reference's | Guard hardening PR | Open |
| #18 F-1 | Hardening | Low | Workshop | Guards | Workshop | Spaced shell-line spellings in skills (a space before the `!`) are not refused | Parked. The docs name no such form, and the setting covers every shell line at run time | When the skills docs name another form | Open |
| #18 F-2 | Docs | Low | Workshop | Guards | Workshop | B14 and B12 don't say that a cloud session with several repositories reads no hooks and no `disableSkillShellExecution` from the repo, while committed skills still load | Parked by Will | Guard hardening PR | Open |
| #18 F-3 | Hardening | Low | Workshop | Policy skills | Workshop | `Skill(...)` permission rules not yet looked at as a run-time control for project skills | Parked by Will; checked against the docs before anything is built | Guard hardening PR | Open |
| #18 F-6 | Gap | Low | Workshop | Policy skills | Workshop | Whether the project skills load on their own is not shown (L-2 not blind, L-2b inconclusive) | Parked by Will: prove it with a real case, not a staged prompt | The M1-5 build: the reviewer looks for a Skill row in Code's transcript | Open |
| #18 F-7 | Gap | Low | Workshop | Handoff and relay | Workshop | On 2026-10-13 a Write of the handoff went through while Claude Code was in plan mode; the permission modes docs say plan mode blocks edits until a plan is approved | Parked by Will. Seen again on 2026-10-21, when Code wrote #19's plan handoff in plan mode | Guard hardening PR | Open |
| #22 M-1 | Gap | Low | Engine | API and sign-in | Product | The API (proposal B4) has no call to read the decision record, so "who approved this?" is answered only from inside the engine | Parked: found while drawing the module map (Oct 22); the API isn't planned yet | When the API is planned (M1b) | Open |
| #22 P-21 | Gap | Nit | Workshop | Verifier agent | Workshop | The verifier can't hash a committed file (its hook refuses a pipe and `git show`), so the third hash check of a copied file is the writer's alone | Parked: the reviewer's Linux rerun is the second check | Guard hardening PR | Open |
| #23 P-22 | Gap | Low | Engine | Lifecycle; Executor (Graph) | Product | If the opposite action of a Revoke fails, B2 has no move for it (`executed --> reverted` assumes it worked) | Open: Will settles it in M1-5's `intent.md`, before the transitions table is built | M1-5 intent | Open |
| #23 R1-1 | Gap | Low | Engine | Lifecycle | Product | B2 labels `executed --> reverted` "auto-approvals", but a revoked request comes back through `pending` and can be approved by a person and executed again; the transitions table alone can't tell an auto-approval from a re-approved one | Open: M1-5's `intent.md` decides where the auto-approvals-only rule is held (the trigger, a column check, or code) and whether a re-approved request can be revoked | M1-5 intent | Open |
| #24 P-29 | Hardening | Low | Workshop | Cleaner and QA checks | Workshop | `source-ascii`, `purity` and `type-imports` read `.ts` files only; in `engine/test` and `engine/sweep` a `.mjs` or `.mts` file is not checked for hidden characters (the import scan now covers `engine/src`) | Parked: widen `source-ascii` to every file in its folders, with a sample case and a sweep entry | Fix day | Open |
| #24 P-30 | Gap | Low | Engine | Repo layout and ADRs | Workshop | The import scan skips a symbolic link inside a folder of `engine/src` (`Dirent.isFile()` is false for a link); not tried | Parked: report anything inside a folder that is neither a folder nor a `.ts` file | Guard hardening PR or fix day | Open |

## Closed

| ID | Kind | Grade | Area | Module | Impact | Issue | Decision and why | Settled by |
|---|---|---|---|---|---|---|---|---|
| #9 V-1 | Defect | High | Engine | Policy; Friction reports | Product | The same friction flag could be raised twice on one answer | Fixed in the PR | `4f6629c` |
| #9 V-2 | Defect | High | Engine | Mutation sweep | Product | Ten sweep entries were missing or didn't break what they named | Fixed in the PR | `4f6629c` |
| #12 V-1 | Defect | High | Engine | Demo | Product | The demo text claimed things it hadn't measured | Fixed: the demo states only what it measured | `a52d5f4` |
| #13 R-1 | Defect | High | Workshop | Verifier agent; CI | Workshop | The verifier hook didn't check git paths, and CI could pass by skipping the shell tests | Fixed; threat row B11 added | `ad7ccf0` |
| #13 R-2 | Defect | High | Workshop | Verifier agent | Workshop | With no session folder in the hook input, a git name before `--` was accepted | Fixed: refused | `c7bbed1` |
| #13 V-1 | Defect | High | Workshop | Verifier agent | Workshop | The shell doesn't stay at the repo root, so git paths must start with `:/` | Fixed | `4eb90d9` |
| #13 L-1 | Defect | High | Workshop | Guards | Workshop | A session opened in a subfolder (`engine/`) doesn't load the repo's settings and wrote a lock file unguarded | Fixed in its own PR, because a control change gets its own PR; threat row B12 | PR #14 (`67cf8a1`) |
| #13 L-2 | Gap | Low | Workshop | Guards | Workshop | The PowerShell form of a blocked command prompts instead of being blocked | Closed by design: a prompt in Manual mode is the intended stop | Live check, October 12 |
| #14 R2-1 | Defect | High | Workshop | Guards | Workshop | Nothing protected the user-level guard itself: Claude could edit `~/.claude/settings.json` and `~/.claude/hooks/**` | Fixed: both denied in user settings | `69d6de3` |
| #14 R2-2 | Defect | High | Workshop | CI | Workshop | `eslint.config.mjs` and `.gitignore` control checks but weren't on the guard file list | Fixed: added to the list | `69d6de3` |
| #14 V-1 | Docs | Low | Workshop | CI | Docs | Two comments in `ci.yml` named an old guard list and old shell tests | Fixed | `88b691a` |
| #17 R1-1 | Docs | Low | Docs | Intent and plans | Docs | `intent/README.md` says one intent per milestone or feature; three other files said milestone only | Fixed | `af7125c` |
| #18 V-1 | Docs | Low | Workshop | Intent and plans | Docs | The plan's drift section named one of the three checks added beyond the plan | Fixed | `a0ce7f8` |
| #18 V-2 | Docs | Nit | Workshop | Repo layout and ADRs | Docs | B14 left `git switch *` out of the allow rules it names | Fixed | `922bb9a` |
| #18 V-3 | Docs | Nit | Workshop | Policy skills | Docs | `claims-match-proof` cited the B4 change under the wrong section of the #13 plan | Fixed | `922bb9a` |
| #18 V-4 | Docs | Nit | Workshop | Policy skills | Docs | Two skills have an "Also" line beyond their three examples | Closed by design: one line each, with its source | `a0ce7f8` |
| #18 V-5 | Defect | Nit | Workshop | Policy skills | Workshop | `.claude/skills` itself was not checked for being a link | Fixed, sweep entry E32 | `922bb9a` |
| #18 V-6 | Defect | Nit | Workshop | Policy skills | Workshop | `.git` and `.sweep` were skipped at any depth | Fixed: root only, sweep entry E33 | `922bb9a` |
| #18 F-9 | Hardening | Nit | Workshop | Verifier agent | Workshop | The verifier can't run `node --test .claude/hooks/project-skills.test.mjs` on its own | Closed: it runs inside `npm run test:hooks`, which is on the list; the gap fails closed, and adding the line would widen the allow list | Record PR-18, section 5 |
| #18 R1-7 | Defect | Low | Workshop | Policy skills | Workshop | A project skill changes behaviour by its folder name alone: one named like a bundled skill replaces it, and one named `verify` or `simplify` runs before each commit | Fixed: only the listed skill names are allowed | `1ed933c` |
| #18 R1-3 | Defect | Low | Workshop | Policy skills | Workshop | A shell block opened with a tilde fence (`~~~!`) passed the guard test | Fixed: refused like the backtick form, sweep entry E35 | `1ed933c` |
| #18 R1-1 | Docs | Low | Workshop | Policy skills; Repo layout and ADRs | Docs | The test's comment and B14 claimed more about YAML values than the check does | Fixed: says what is checked and what still passes | `1ed933c` |
| #18 R1-8 | Docs | Nit | Workshop | Repo layout and ADRs | Docs | B14 named only `.claude/settings.local.json` as a way to turn the setting back on, not `--settings` | Fixed | `1ed933c` |
| #18 R1-6 | Docs | Nit | Workshop | Policy skills | Docs | `CLAUDE.md` didn't say the registration test also checks `disableSkillShellExecution` | Fixed | `1ed933c` |
| #18 R1-4 | Docs | Nit | Workshop | Policy skills | Docs | `refuse-unreadable`: a commit hash sat with the wrong item | Fixed | `1ed933c` |
| #18 R1-5 | Docs | Nit | Workshop | Intent and plans | Docs | The plan's count of the commits the verifier checked was wrong | Fixed | `1ed933c` |
| #18 L-2 | Defect | Low | Workshop | Clean room | Workshop | A behaviour check the session could read in advance: its prompt was in the handoff | Fixed: the clean room outside the repo, a line under Never in `CLAUDE.md`, the case named in B13 | `c94d9da` |
| #18 R2-1 | Docs | Nit | Workshop | Repo layout and ADRs | Docs | B13 said the `test-proves-control` skill loads while writing a test; no run showed it | Fixed: "meant to load", not yet seen | `c94d9da` |
| #18 F-4 | Docs | Low | Docs | Review and registry | Docs | The hash-check rule for copied files is not written in `docs/reviews/README.md` | Fixed in the ADR docs PR, as scheduled | PR #19 |
| #18 F-5 | Docs | Low | Docs | Review and registry | Docs | The rule for settling issues is not written in `docs/reviews/README.md` | Fixed in the ADR docs PR, as scheduled | PR #19 |
| #18 F-8 | Docs | Nit | Docs | Intent and plans | Docs | The #18 plan says "Will ran four live checks"; three ran (L-1, L-2, L-2b) and two were deferred | Fixed in the ADR docs PR, as scheduled | PR #19 |
| #19 P-1 | Docs | High | Docs | Repo layout and ADRs; Executor (Graph) | Product | The brief's draft of ADR 0008 said the executor identity is "scoped to the allowlisted groups"; proposal B7, threat row E4 and Microsoft's Graph reference say Graph group permissions are tenant-wide and the allowlist in code is the limit | Fixed in the PR (Will, decision 1A) | `7cccb91` |
| #19 P-3 | Docs | Nit | Docs | Repo layout and ADRs | Docs | Proposal B9's Review row said "a strict meaning of 'Important'" and "a cap on nits" | Fixed in the PR (decision 3A) | `7cccb91` |
| #19 P-4 | Docs | Low | Workshop | Review and registry | Workshop | `CLAUDE.md` capped nits at five while the registry holds every issue | Fixed in the PR: this PR made the two rules disagree | `7cccb91` |
| #19 P-5 | Docs | Nit | Docs | Review and registry | Docs | Registry rows #18 F-4, F-5 and F-8 said "Settled by: This PR" | Fixed in the reviewer's registry update | PR #19 |
| #19 P-6 | Docs | Nit | Docs | Repo layout and ADRs | Docs | Proposal A5 step 5 said "ReQ's executor"; A10 and ADR 0008 say the engine's executor | Fixed in the PR: the same sentence was being edited | `7cccb91` |
| #19 P-7 | Hardening | Nit | Workshop | Handoff and relay | Workshop | Code's handoff layout had no Items part | Fixed: Items is the handoff's last part; Code's memory note updated | Outside the repo |
| #19 R1-1 | Docs | Low | Engine | Repo layout and ADRs; Executor (Graph) | Docs | ADR 0008 quoted `GroupMember.ReadWrite.All` as covering memberships "for all groups", which is the `GroupMember.Read.All` entry's wording | Fixed in the fix commit #19 needed anyway: the ADR quotes the display text, "Read and write all group memberships" | PR #19, fix commit |
| #22 M-2 | Architecture | Low | Engine | Canonical; Fingerprint; Intake | Product | Canonical and Intake imported each other: `canonical/fingerprint.ts` imported `request/types.ts`, which imports `canonical.ts` | Fixed: Fingerprint is its own module that imports only Canonical, and `fingerprintRequest` moved to Intake; the import scan fails if it comes back | `a2a9aa8` |
| #22 M-3 | Architecture | Low | Engine | Policy; Directory; Name rules | Product | Policy and Directory imported each other: `directory/static.ts` imported `policy/names.ts`, while policy imports `directory/types.ts` | Fixed: the name rules are their own module (`name-rules/`), which imports nothing; the import scan fails if it comes back | `0674900` |
| #22 P-9 | Docs | Nit | Docs | Review and registry | Docs | #19 R1-1's Area stays Engine | Closed by design: ADR 0008 is an Engine decision | Record PR-22 |
| #22 P-10 | Hardening | Nit | Workshop | Handoff and relay | Workshop | Code's memory note: the questions' copy in plan mode (line 15) and the five-part layout (line 3) | Fixed in the note; shown before and after in the plan handoff (Oct 25) | Record PR-22 |
| #22 P-11 | Docs | Nit | Docs | Repo layout and ADRs | Docs | The threat model said "This file is written in M0 ... so most rows are Planned" | Fixed: "This file was first written in M0, before any engine or app code." | `e7b3f62` |
| #22 P-12 | Gap | Low | Engine | Fingerprint; Mutation sweep | Product | Threat row P3 was Built for the fingerprint, with no fingerprint entry in the sweep list (PR 6 swept it by hand) | Fixed: sweep entries F1 to F9, each caught by a fixed test | `a2a9aa8` |
| #22 P-13 | Docs | Nit | Docs | Review and registry | Docs | The Module field pointed at a Module Map that isn't in the repo | Fixed: the map stays private; `docs/reviews/README.md` section 4 lists the allowed values | `e7b3f62` |
| #22 P-14 | Docs | Nit | Docs | Fingerprint | Docs | The brief asked to update ADR 0006 and the `canonical.ts` comment, which name no path | Closed by design: nothing to change | Record PR-22 |
| #22 P-15 | Docs | Nit | Docs | Review and registry | Docs | Section 4 said the module is a part "on the Module Map", which a reader of the repo can't open | Fixed: "the module or Workshop part the issue sits in, one of the values below" | #22 round 1 fix commit |
| #22 P-16 | Docs | Nit | Docs | Intent and plans | Docs | GitHub numbered the PR #22; the commits, the plan and the title said #20 | Fixed: the title and the plan say #22, and the plan's drift section says why the commits say #20 (no force push) | #22 round 1 fix commit |
| #22 P-18 | Docs | Nit | Docs | Repo layout and ADRs | Docs | No threat row's Check it named the name rules' drift test after it moved to `engine/test/unit/name-rules/` | Fixed: threat row P12's Check it names it, since it keeps the policy copy of the id rule equal to the validator's | #22 round 1 fix commit |
| #22 P-19 | Docs | Nit | Docs | Intent and plans | Docs | The plan's Changes left out the `agent-permission.test.ts` change, the rewritten header of `name-rules.test.ts` and S21c | Fixed: added to the plan's drift section | #22 round 1 fix commit |
| #22 P-20 | Docs | Nit | Engine | Policy | Docs | Sample text in `purity.test.ts` still named `../policy/names.ts`, so the old path stayed in the tree | Fixed: the sample names `../policy/combine.ts` | #22 round 1 fix commit |
| #23 P-23 | Docs | Low | Docs | Repo layout and ADRs | Docs | The brief's A5 lede didn't name the paths the text has but the diagram leaves out: a decline, block or timeout also goes back to the source (A7), and a Revoke's opposite action runs through the executor (B2) | Fixed in the PR: the lede names them (Will) | `9fe7437` |
| #23 P-24 | Docs | Nit | Docs | Repo layout and ADRs | Docs | Step 6 says every step lands on the record, but only some record writes are drawn, and the lede didn't say so | Fixed in the PR: the lede says only some are drawn (Will) | `9fe7437` |
| #23 R1-3 | Docs | Nit | Docs | Repo layout and ADRs | Docs | On GitHub, B2's `approved --> executing` line ran from the bottom of the diagram back up, because the layout follows the order the moves are written in | Fixed: the same moves, written in the order a request goes through them; only `reverted --> pending` runs back up | `adc81a0` |
| #19 P-2 | Docs | Nit | Docs | Repo layout and ADRs | Docs | Threat row B12, `CLAUDE.md` and the #14 plan date the lock-file write 2026-10-13; git dates its record 2026-10-12 (`171b607`) | Fixed on fix day 1: `CLAUDE.md`, threat row B12 and the #14 plan say 2026-10-12, with a drift note in the plan | `3835361` |
| #19 P-8 | Docs | Nit | Docs | Repo layout and ADRs | Docs | Proposal B1 has three non-ASCII middle dots (lines 316 to 318), on `main` before #19 | Fixed on fix day 1: all five middle dots (#24 P-28), so the proposal is plain ASCII | `3835361` |
| #22 P-17 | Hardening | Low | Engine | Repo layout and ADRs | Workshop | The import scan reads `.ts` files only: a `.js`, `.mjs` or `.mts` file in `engine/src` is not reported as missing from the list, and its imports are not read. None exists today | Fixed on fix day 1: any file in `engine/src` that isn't `.ts`, at any depth, is reported and not read (a `.d.ts` counts as `.ts`); sample cases and sweep entries F19, F20 | `68ce42c` |
| #23 R1-2 | Docs | Nit | Docs | Repo layout and ADRs | Docs | The A5 lede writes docs/plans/ without backticks; the reviewer's wording, kept word for word | Fixed on fix day 1 | `3835361` |
| #23 P-25 | Docs | Nit | Workshop | Intent and plans | Workshop | The #23 plan didn't record round 1's B2 reorder or the files copied by hash | Fixed on fix day 1: a drift section in the #23 plan | `3835361` |
| #23 P-26 | Docs | Nit | Docs | Review and registry | Docs | The R1-3 row said "#23 round 1 commit" under Settled by, not a hash | Fixed: the row names `adc81a0` | Record PR-24 |
| #24 P-27 | Docs | Nit | Docs | Repo layout and ADRs; Intent and plans | Docs | Five more lines dated the #13 work 2026-10-13; git dates them 2026-10-12: threat rows B4 and B10 and the #13 plan's lines 178, 191 and 206 (`ad7ccf0`, `171b607`, `e348959`) | Fixed in the PR (Will: decision 1B, decision 2A), each named with its commit in a drift note | `3835361`; B10 in the #24 round 1 commit |
| #24 P-28 | Docs | Nit | Docs | Review and registry | Docs | #19 P-8 said three middle dots on lines 316 to 318; there were five on lines 329 to 331, one at a line end | Fixed in the PR: all five went | `3835361` |
| #24 P-31 | Docs | Nit | Docs | Repo layout and ADRs | Docs | Threat row B10 dated #13's live check 3 2026-10-13; git dates it 2026-10-12 (`171b607`). Missed while planning | Fixed in the PR (Will, decision 2A), folded into P-27 | #24 round 1 commit |

PRs #10, #11, #15, #16, #20 and #21 (dependency updates) and #1 to #8 (before review records) have no issues here. `P-n` IDs are Items Code raised in its plan or handoff; `M-n` IDs are issues found while drawing the module map.

---

## Change log

- **October 21, 2026:** first version, back-filled from the records for #9 to #18 and the follow-ups logged from #18. Grades for #9 to #17 map the records' severities: High and Medium are High here, Low and Nit stay.
- **October 21, 2026 (later):** #19: its Items P-1 to P-8 and R1-1; F-4, F-5 and F-8 settled by PR #19; F-7 seen again; the fix-day count starts with #19.
- **October 26, 2026:** #22: the Module column (allowed values in `docs/reviews/README.md` section 4) on every row; #19 P-2 and P-8 placed under Repo layout and ADRs, which also holds the threat model and the proposal; the queued rows logged (M-1 parked; M-2, M-3, P-9 and P-10 closed); Code's Items P-11 to P-21.
- **October 26, 2026 (later):** #23: Code's Items P-22 (open), P-23 and P-24 (fixed); the reviewer's R1-1 (open), R1-2 (parked) and R1-3 (fixed in round 1); #20 and #21 (Dependabot) have no issues; #23 is 3 in the fix-day count.
- **October 26, 2026 (fix day 1):** #24 closed #19 P-2 and P-8, #22 P-17, #23 R1-2, P-25 and P-26 (the R1-3 row names `adc81a0`); Code's Items P-27, P-28 and P-31 fixed, P-29 and P-30 parked; the fix-day count restarted.
