# Issue registry

**Purpose:** every issue raised in a PR's review or logged as its follow-up, in one place: what it is, how serious, when it gets fixed and why then, and what closed it. Every issue is closed in the end; the grade decides when, never whether.  
**Kind:** Record (a living register)  
**Topic:** the eZTrust Engine (ZTAI) and the Workshop around it  
**Owner:** the reviewer chat (Claude) drafts each update; Claude Code copies it in by hash; Will decides and merges  
**Source or copy:** source in this repo  
**Last Updated:** October 21, 2026 (round 1 of #19)  
**Related:** `docs/reviews/README.md` (the rules), `docs/reviews/PR-<number>.md` (the record each issue comes from), `docs/THREAT_MODEL.md`

---

## Fix day

PR #19 (the ADR docs PR) is 1. The 4th PR, counting #19 as 1 (dependency updates don't count), is the next fix day. It works through the open issues below, oldest first.

## Open

| ID | Kind | Grade | Area | Impact | Issue | Decision and why | When | Status |
|---|---|---|---|---|---|---|---|---|
| #14 R2-3 | Gap | Low | Workshop | Workshop | A stray `.git` in a subfolder makes the session guard treat that folder as a repo root, so a session opened there passes | Parked. Written down as a B12 limit in `4843068`; git doesn't track a `.git` entry, so one can't arrive by commit or PR | Guard hardening PR | Open |
| #18 R1-2 | Gap | Low | Workshop | Workshop | The skills walk skips `node_modules/` and the root `.sweep/`; a force-added file there, or an installed package with a `.claude/skills/` folder, is checked by nothing | Parked. CI's guard-file list flags a force-added file (B11); a failing check adds little while a red CI doesn't block a merge (B7). B14 names the limit (`1ed933c`) | When B7 closes | Open |
| #18 L-3 | Gap | Low | Workshop | Workshop | Not yet seen live: `/skills` shows no tool grants | Parked by Will: a look before work, no staged session | The next working session | Open |
| #18 L-4 | Gap | Low | Workshop | Workshop | Not yet seen live: a skill's shell line is replaced by `[shell command execution disabled by policy]` | Parked by Will. The registration test fails if `disableSkillShellExecution` is not `true`; the run-time behaviour is the settings reference's | Guard hardening PR | Open |
| #18 F-1 | Hardening | Low | Workshop | Workshop | Spaced shell-line spellings in skills (a space before the `!`) are not refused | Parked. The docs name no such form, and the setting covers every shell line at run time | When the skills docs name another form | Open |
| #18 F-2 | Docs | Low | Workshop | Workshop | B14 and B12 don't say that a cloud session with several repositories reads no hooks and no `disableSkillShellExecution` from the repo, while committed skills still load | Parked by Will | Guard hardening PR | Open |
| #18 F-3 | Hardening | Low | Workshop | Workshop | `Skill(...)` permission rules not yet looked at as a run-time control for project skills | Parked by Will; checked against the docs before anything is built | Guard hardening PR | Open |
| #18 F-6 | Gap | Low | Workshop | Workshop | Whether the project skills load on their own is not shown (L-2 not blind, L-2b inconclusive) | Parked by Will: prove it with a real case, not a staged prompt | The M1-5 build: the reviewer looks for a Skill row in Code's transcript | Open |
| #18 F-7 | Gap | Low | Workshop | Workshop | On 2026-10-13 a Write of the handoff went through while Claude Code was in plan mode; the permission modes docs say plan mode blocks edits until a plan is approved | Parked by Will. Seen again on 2026-10-21, when Code wrote #19's plan handoff in plan mode | Guard hardening PR | Open |
| #19 P-2 | Docs | Nit | Docs | Docs | Threat row B12, `CLAUDE.md` and the #14 plan date the lock-file write 2026-10-13; git dates its record 2026-10-12 (`171b607`) | Parked (Will, decision 2A): a date, not a security claim | Fix day | Open |
| #19 P-8 | Docs | Nit | Docs | Docs | Proposal B1 has three non-ASCII middle dots (lines 316 to 318), on `main` before #19 | Parked: outside #19's brief | Fix day | Open |

## Closed

| ID | Kind | Grade | Area | Impact | Issue | Decision and why | Settled by |
|---|---|---|---|---|---|---|---|
| #9 V-1 | Defect | High | Engine | Product | The same friction flag could be raised twice on one answer | Fixed in the PR | `4f6629c` |
| #9 V-2 | Defect | High | Engine | Product | Ten sweep entries were missing or didn't break what they named | Fixed in the PR | `4f6629c` |
| #12 V-1 | Defect | High | Engine | Product | The demo text claimed things it hadn't measured | Fixed: the demo states only what it measured | `a52d5f4` |
| #13 R-1 | Defect | High | Workshop | Workshop | The verifier hook didn't check git paths, and CI could pass by skipping the shell tests | Fixed; threat row B11 added | `ad7ccf0` |
| #13 R-2 | Defect | High | Workshop | Workshop | With no session folder in the hook input, a git name before `--` was accepted | Fixed: refused | `c7bbed1` |
| #13 V-1 | Defect | High | Workshop | Workshop | The shell doesn't stay at the repo root, so git paths must start with `:/` | Fixed | `4eb90d9` |
| #13 L-1 | Defect | High | Workshop | Workshop | A session opened in a subfolder (`engine/`) doesn't load the repo's settings and wrote a lock file unguarded | Fixed in its own PR, because a control change gets its own PR; threat row B12 | PR #14 (`67cf8a1`) |
| #13 L-2 | Gap | Low | Workshop | Workshop | The PowerShell form of a blocked command prompts instead of being blocked | Closed by design: a prompt in Manual mode is the intended stop | Live check, October 12 |
| #14 R2-1 | Defect | High | Workshop | Workshop | Nothing protected the user-level guard itself: Claude could edit `~/.claude/settings.json` and `~/.claude/hooks/**` | Fixed: both denied in user settings | `69d6de3` |
| #14 R2-2 | Defect | High | Workshop | Workshop | `eslint.config.mjs` and `.gitignore` control checks but weren't on the guard file list | Fixed: added to the list | `69d6de3` |
| #14 V-1 | Docs | Low | Workshop | Docs | Two comments in `ci.yml` named an old guard list and old shell tests | Fixed | `88b691a` |
| #17 R1-1 | Docs | Low | Docs | Docs | `intent/README.md` says one intent per milestone or feature; three other files said milestone only | Fixed | `af7125c` |
| #18 V-1 | Docs | Low | Workshop | Docs | The plan's drift section named one of the three checks added beyond the plan | Fixed | `a0ce7f8` |
| #18 V-2 | Docs | Nit | Workshop | Docs | B14 left `git switch *` out of the allow rules it names | Fixed | `922bb9a` |
| #18 V-3 | Docs | Nit | Workshop | Docs | `claims-match-proof` cited the B4 change under the wrong section of the #13 plan | Fixed | `922bb9a` |
| #18 V-4 | Docs | Nit | Workshop | Docs | Two skills have an "Also" line beyond their three examples | Closed by design: one line each, with its source | `a0ce7f8` |
| #18 V-5 | Defect | Nit | Workshop | Workshop | `.claude/skills` itself was not checked for being a link | Fixed, sweep entry E32 | `922bb9a` |
| #18 V-6 | Defect | Nit | Workshop | Workshop | `.git` and `.sweep` were skipped at any depth | Fixed: root only, sweep entry E33 | `922bb9a` |
| #18 F-9 | Hardening | Nit | Workshop | Workshop | The verifier can't run `node --test .claude/hooks/project-skills.test.mjs` on its own | Closed: it runs inside `npm run test:hooks`, which is on the list; the gap fails closed, and adding the line would widen the allow list | Record PR-18, section 5 |
| #18 R1-7 | Defect | Low | Workshop | Workshop | A project skill changes behaviour by its folder name alone: one named like a bundled skill replaces it, and one named `verify` or `simplify` runs before each commit | Fixed: only the listed skill names are allowed | `1ed933c` |
| #18 R1-3 | Defect | Low | Workshop | Workshop | A shell block opened with a tilde fence (`~~~!`) passed the guard test | Fixed: refused like the backtick form, sweep entry E35 | `1ed933c` |
| #18 R1-1 | Docs | Low | Workshop | Docs | The test's comment and B14 claimed more about YAML values than the check does | Fixed: says what is checked and what still passes | `1ed933c` |
| #18 R1-8 | Docs | Nit | Workshop | Docs | B14 named only `.claude/settings.local.json` as a way to turn the setting back on, not `--settings` | Fixed | `1ed933c` |
| #18 R1-6 | Docs | Nit | Workshop | Docs | `CLAUDE.md` didn't say the registration test also checks `disableSkillShellExecution` | Fixed | `1ed933c` |
| #18 R1-4 | Docs | Nit | Workshop | Docs | `refuse-unreadable`: a commit hash sat with the wrong item | Fixed | `1ed933c` |
| #18 R1-5 | Docs | Nit | Workshop | Docs | The plan's count of the commits the verifier checked was wrong | Fixed | `1ed933c` |
| #18 L-2 | Defect | Low | Workshop | Workshop | A behaviour check the session could read in advance: its prompt was in the handoff | Fixed: the clean room outside the repo, a line under Never in `CLAUDE.md`, the case named in B13 | `c94d9da` |
| #18 R2-1 | Docs | Nit | Workshop | Docs | B13 said the `test-proves-control` skill loads while writing a test; no run showed it | Fixed: "meant to load", not yet seen | `c94d9da` |
| #18 F-4 | Docs | Low | Docs | Docs | The hash-check rule for copied files is not written in `docs/reviews/README.md` | Fixed in the ADR docs PR, as scheduled | PR #19 |
| #18 F-5 | Docs | Low | Docs | Docs | The rule for settling issues is not written in `docs/reviews/README.md` | Fixed in the ADR docs PR, as scheduled | PR #19 |
| #18 F-8 | Docs | Nit | Docs | Docs | The #18 plan says "Will ran four live checks"; three ran (L-1, L-2, L-2b) and two were deferred | Fixed in the ADR docs PR, as scheduled | PR #19 |
| #19 P-1 | Docs | High | Docs | Product | The brief's draft of ADR 0008 said the executor identity is "scoped to the allowlisted groups"; proposal B7, threat row E4 and Microsoft's Graph reference say Graph group permissions are tenant-wide and the allowlist in code is the limit | Fixed in the PR (Will, decision 1A) | `7cccb91` |
| #19 P-3 | Docs | Nit | Docs | Docs | Proposal B9's Review row said "a strict meaning of 'Important'" and "a cap on nits" | Fixed in the PR (decision 3A) | `7cccb91` |
| #19 P-4 | Docs | Low | Workshop | Workshop | `CLAUDE.md` capped nits at five while the registry holds every issue | Fixed in the PR: this PR made the two rules disagree | `7cccb91` |
| #19 P-5 | Docs | Nit | Docs | Docs | Registry rows #18 F-4, F-5 and F-8 said "Settled by: This PR" | Fixed in the reviewer's registry update | PR #19 |
| #19 P-6 | Docs | Nit | Docs | Docs | Proposal A5 step 5 said "ReQ's executor"; A10 and ADR 0008 say the engine's executor | Fixed in the PR: the same sentence was being edited | `7cccb91` |
| #19 P-7 | Hardening | Nit | Workshop | Workshop | Code's handoff layout had no Items part | Fixed: Items is the handoff's last part; Code's memory note updated | Outside the repo |
| #19 R1-1 | Docs | Low | Engine | Docs | ADR 0008 quoted `GroupMember.ReadWrite.All` as covering memberships "for all groups", which is the `GroupMember.Read.All` entry's wording | Fixed in the fix commit #19 needed anyway: the ADR quotes the display text, "Read and write all group memberships" | PR #19, fix commit |

PRs #10, #11, #15 and #16 (dependency updates) and #1 to #8 (before review records) have no issues here. `P-n` IDs are Items Code raised in its plan or handoff.

---

## Change log

- **October 21, 2026:** first version, back-filled from the records for #9 to #18 and the follow-ups logged from #18. Grades for #9 to #17 map the records' severities: High and Medium are High here, Low and Nit stay.
- **October 21, 2026 (later):** #19: its Items P-1 to P-8 and R1-1; F-4, F-5 and F-8 settled by PR #19; F-7 seen again; the fix-day count starts with #19.
