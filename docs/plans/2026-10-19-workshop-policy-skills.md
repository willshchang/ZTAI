# Plan: Workshop, policy skills

Accepted by Will on 2026-10-19, after the reviewer's read, with option A for decisions 1 to 4 and decision 5 added. A Workshop change, outside the milestone plans. The brief came from the reviewer chat.

- PR title: `Workshop: policy skills`.
- Branch: `workshop/policy-skills`, off `main` at `f008eb0` (the merge of #16).
- Intent: none. This is not a milestone.

## Context

Four rules came back across the reviews of #2 to #14: read an input once, refuse what can't be read, a test must prove its control, and say only what is proven. They live in the review records and the drift sections of the plans, so Claude meets them after a review finds the miss. As project skills they load while the code is written. A skill is advisory: where a rule must always hold, a test or a hook is its backstop.

A skill can also loosen the guards, so this PR adds a guard test for the skills folder and a setting that turns off shell lines in skills.

## What the docs say

From the skills page (https://code.claude.com/docs/en/skills), read on 2026-10-19 with Claude Code 2.1.299:

1. Where project skills live: "| Project | `.claude/skills/<skill-name>/SKILL.md` | Sessions in this repository. Commit it so your team gets it too |". That is inside `.claude/`, so every skill file is a guard file.
2. `allowed-tools`: "Workspace trust doesn't gate this field. Claude Code applies a project skill's `allowed-tools` even in a `-p` run in a folder you've never trusted. A skill can grant itself broad tool access, so review the `allowed-tools` of skills checked into a repository before you run Claude Code there." `hooks`: "Hooks that Claude Code registers when the skill is invoked and keeps running for the rest of the session."
3. Compaction: "Claude Code re-attaches the most recent invocation of each skill after the summary, keeping the first 5,000 tokens of each. Re-attached skills share a combined budget of 25,000 tokens." Length: "Keep `SKILL.md` under 500 lines."
4. The validator: "`claude plugin validate .claude/skills` for project skills ... Requires Claude Code v2.1.233 or later."
5. Shell lines at load: "The `` !`<command>` `` syntax runs shell commands before the skill content is sent to Claude", and a block opened with ```` ```! ```` does the same. "Injected commands never prompt for permission while the skill renders. Claude Code checks each one against your permission rules first." Our allow list holds `git add *`, `git commit *`, `git switch *` and `npm run test*`.
6. A skill folder as a plugin: "add a `.claude-plugin/plugin.json` to a skill folder and it loads as a plugin named `<name>@skills-dir`, so it can bundle agents, hooks, and MCP servers."
7. The same frontmatter in two more places: nested `<subdir>/.claude/skills/<skill-name>/SKILL.md` ("A session started above it loads the skill once Claude works on files there"), and `.claude/commands/` ("It supports the same frontmatter except `name` and `paths`").
8. Live loading: "When you add, edit, or remove a skill under ... the project `.claude/skills/` ... Claude Code picks up the change within the current session, without a restart." A test can't stop a skill being live locally before the tests run.
9. Frontmatter parsing: "Claude Code reads the frontmatter only when the opening `---` is the file's first line ... If the YAML between the markers doesn't parse, the skill still loads with no fields set."
10. A skill is advisory: "**Claude skipped a rule that must hold every time**: move the rule into a hook."

From the settings reference (https://code.claude.com/docs/en/settings-reference), for decision 5: `disableSkillShellExecution`: "Turn off inline shell execution for `` !`...` `` and ` ```! ` blocks in skills and custom commands from user, project, plugin, or additional-directory sources. Claude Code replaces each command with `[shell command execution disabled by policy]` instead of running it." "**Scope**: `Any file`. A `true` in managed settings can't be overridden by `false` elsewhere." The legend: "`Project` is `.claude/settings.json` ... `Any file` means all four". "Bundled skills and skills deployed through managed settings are unaffected."

## Changes

1. **Four skills**, `.claude/skills/<name>/SKILL.md`, written with the Write tool: `read-once`, `refuse-unreadable`, `test-proves-control`, `claims-match-proof`. Frontmatter `name` and `description` only. Body: the rule at the top, a checklist, two or three examples with their plan section or commit, the backstop and what it does not cover. Plain words, printable ASCII, well under 500 lines.
2. **A guard test**, `.claude/hooks/project-skills.test.mjs`, in `npm run test:hooks` (so CI runs it). A strict reader, no YAML package. It fails on:
   - a frontmatter key other than `name` and `description`;
   - a frontmatter it can't read: no `---` on line 1, no closing `---`, a blank line, a line that is not `key: value`, a repeated key, a value that starts with a YAML sign or holds `:` or `#`;
   - `name` missing or not the folder's name; `description` missing;
   - `` !` `` or ```` ```! ```` anywhere in the file;
   - a character outside printable ASCII and newline;
   - in `.claude/skills/`, anything that is not a real folder; in a skill folder, anything other than `SKILL.md`;
   - a `.claude/skills/` folder anywhere else in the repo, or a `.claude/commands/` folder anywhere (the walk skips `node_modules`, `.git` and `.sweep`);
   - and it checks that the four skills are found, so a walk that finds nothing fails.
3. **`disableSkillShellExecution: true`** in `.claude/settings.json` (decision 5), with a check in `hook-registration.test.mjs` that it is there and `true`.
4. **The sweep:** the new test in `CLAUDE_HOOK_TESTS` and `EXTRA_FILES` in `engine/sweep/judge.ts`, the four `SKILL.md` files in `EXTRA_FILES`, the expected list in `engine/test/unit/sweep-judge.test.ts`, and round E in `engine/sweep/mutations.ts`: one entry per check above, plus one that removes the setting.
5. **Threat model:** new rows B13 (a test passes while its control is broken) and B14 (a project skill grants itself tools or adds hooks).
6. **`CLAUDE.md`:** one line under Conventions for the skills; the `test:hooks` list and the sweep count kept accurate.
7. **Records:** `docs/reviews/PR-15.md` and `PR-16.md`, copied with `cp`, SHA-256 checked before and after.

No file under `engine/src/` changes. No hook is added.

## Decisions taken

| # | Decision | Taken | Not taken |
|---|---|---|---|
| 1 | How much the guard test refuses | **The brief's checks plus shell lines, folder layout, printable ASCII, and skills or commands elsewhere** | The brief only; or without the repo walk |
| 2 | Where the test lives | **`.claude/hooks/project-skills.test.mjs`** | `.claude/project-skills.test.mjs` |
| 3 | How much of the sweep runs | **Round E only.** The drift section says the full sweep was not run, and why | Round E and the full sweep |
| 4 | A verifier run | **One read-only run** before the PR is ready | None |
| 5 | `disableSkillShellExecution` (from the reviewer) | **In `.claude/settings.json`, with a test and a sweep entry.** B14 names it as the run-time control | Left for later |

## Steps

The branch is checked in the same command as every commit.

1. This plan (`docs:`). Both gitleaks scans, push, a draft PR for the number.
2. The four skills (`docs:`).
3. The guard test, the setting and its check, `package.json`, `judge.ts`, `sweep-judge.test.ts` (`test:`).
4. Round E (`test:`), then `npm run sweep -- E1 ...`.
5. Threat rows, `CLAUDE.md`, the two records (`docs:`).
6. The checks; one verifier run; results here and in the handoff; both scans; push; the PR body.

## Verification

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:hooks`.
- `npm run sweep -- E1 ...`: every entry caught by a fixed test, none slow.
- `claude plugin validate .claude/skills`, output pasted.
- `gitleaks git` and `gitleaks dir .`, clean before every push.
- The guard files changed, listed in the handoff.
- Not run: `npm ci` (no dependency change).

After the build: the reviewer's record goes in the fix commit; Will's live check (a fresh session at the root lists the four skills; a small task that should load `read-once`); Will's guard-file read; merge.

## Not in this PR

Hooks that enforce the rules in code (later, once it is clear where a skill gets skipped). Any change to policy or engine code. The workflow file.

## Drift from the plan

Kept current as the build goes.

- **The PR is #18.** The plan commit (`1b296c7`) was made before the number existed, so its subject has no number.
- **The skills are live in the building session at once.** Right after the four files were written, this session's skill list showed all four with their descriptions, with no restart. That matches the docs (point 8 above), and it is why B14 says a test can't stop a skill being live locally.
- **The skills are 30 to 34 lines each,** well under the 500-line tip and the 5,000 tokens kept after compaction. `claude plugin validate .claude/skills` on Claude Code 2.1.299: "Validating components in: C:\Users\iwill\Dev\ZTAI\.claude\skills", "Validation passed", exit 0.
- **The guard test checks three things more than the plan listed** (the first draft of this note named only the first; the verifier found the other two):
  - a `.claude` in any folder that is a link, not a real folder, is reported, since the walk does not follow links and would otherwise not see behind it (sweep entry E27);
  - a skill folder's name must be lower case words joined by `-` (E19);
  - `SKILL.md` must be a real file, not a link (E21).
- **A carriage return and a byte order mark fail as non-ASCII,** not as their own checks: the printable ASCII rule covers both (a Windows line ending in a sample fails with that message). Sweep entry E15 lets a carriage return through on its own.
- **33 sweep entries, E1 to E33,** against "about 21" in the plan: one per check in the test (30, decision 1 added checks, and E32 and E33 came after the verifier run), two for the setting in `.claude/settings.json` (removed, set to `false`) and one for its check in `hook-registration.test.mjs`.
- **`hook-registration.test.mjs` also changes** (the plan named only the check): a function `assertSkillShellOff`, a test of the real file, a test on samples (missing, `false`, the text `"true"`, `1`, the key in another case), and two lines in its header comment.
- **`CLAUDE.md` said 119 Claude Code hook entries; `main` had 121.** The two entries added after the reviewer's run in #14 (D76, D77) were not counted. Now 154 of 495.
- **The round E sweep** (`npm run sweep -- E1 ... E31`, at `e1ce1d6`, Windows): 31 mutations, 31 caught by a fixed test, 0 by property tests only, 0 survived, 0 did not complete, 0 stale, 0 slow. Baseline 16.1 s (claude-hooks); each entry 15.2 to 16.2 s, about 8 minutes in all. Each was first caught by the sample test written for its check; E14 and E16 by the byte order mark sample, which expects the printable ASCII message.
- **The full sweep was not run** (decision 3). The other 462 entries are unchanged code and unchanged tests. The `claude-hooks` suite now runs one more test file, which can only add failures, and the sweep checks that its baseline passes before any entry, so a new test that failed in the copy would have stopped the run, not made every entry look caught. That is reasoning, not a run. The last full run of the whole list is #14's (462 of 462 at `4843068`).
- **Two skills have an "Also" line beyond their three examples:** `refuse-unreadable` (#14) and `claims-match-proof` (#6, #12). The brief's table named those cases; each is one line with its source, so the three examples stay the body of the skill.
- **The two records:** SHA-256 of both sources matched the brief before the copy, and both copies matched after. The four commits they name (`d33812d`, `3e39e64`, `2c98821`, `f008eb0`) exist. The committed blobs (`git show HEAD:docs/reviews/PR-15.md | sha256sum`, the same for PR-16) match too.
- **CI on `ce30e70`, Linux: all three jobs passed.** 471 engine tests; 208 hook tests, 202 pass, 6 skipped (the Windows path cases), so the link samples (a junction on Windows, a symlink on Linux) pass on both systems. The `changes` job listed 8 guard files: the four skills, `project-skills.test.mjs`, `hook-registration.test.mjs`, `.claude/settings.json` and `package.json`. The plan's list had six; the setting and its check came with decision 5.

### After the verifier run

One read-only verifier run at `ce30e70`. It ran typecheck, lint, `npm test` (471) and `npm run test:hooks` (208, 207 pass, 1 skipped), resolved every commit the skills cite (16 distinct, cited 17 times; its list of 19 also held the four commits the two records name and `4843068`) and opened every plan section they cite, and passed every item. No Important finding. One plan finding (the extra checks, fixed in the note above) and five nits:

1. **B14 left `git switch *` out of the allow rules it names.** Fixed.
2. **`claims-match-proof` cited the B4 change under the wrong section** of the #13 plan. It is under "After the reviewer's read of `171b607`". Fixed; the commit `e348959` was right.
3. **"Two or three examples":** two skills have an "Also" line. Kept, see above.
4. **`.claude/skills` itself was not checked for being a link.** `readdirSync` follows a link, so a skills folder that is a link to good skills elsewhere passed. Fixed: the folder is checked with `lstat` first, with a sample and sweep entry E32.
5. **`.git` and `.sweep` were skipped at any depth,** so a force-added `docs/.sweep/.claude/commands/` would not be walked. Fixed: those two are skipped at the root only; `node_modules` still at any depth (E28 follows the renamed set). A sample and sweep entry E33.

**Found by the run, not changed here:** the verifier's command hook refused `node --test .claude/hooks/project-skills.test.mjs`, which is not on its list (only the three older `node --test` lines are). The file runs inside `npm run test:hooks`, which is on the list. Adding the line means a change to `verifier-commands.mjs` and its sweep entries, so it is left for Will to decide.

**Round E again, on the final code** (`npm run sweep -- E1 ... E33`, at `922bb9a`, Windows): 33 mutations, 33 caught by a fixed test, 0 by property tests only, 0 survived, 0 did not complete, 0 stale, 0 slow. Baseline 15.9 s (claude-hooks); each entry 15.2 to 15.9 s, about 9 minutes. E32 was first caught by "anything in the skills folder that is not a real folder is refused", E33 by "skills and commands outside the root .claude/skills are found". This replaces the run at `e1ce1d6` above. Every commit after `922bb9a` changes docs only.

The plan's Changes item 2 still says "the walk skips `node_modules`, `.git` and `.sweep`"; read it with nit 5. Not checked by the verifier, because its hook allows only the test commands: the sweep, `claude plugin validate`, gitleaks and the SHA-256 checks. Those results are this session's, above.

### After the reviewer's round 1

The reviewer's record (`Dev\pr-in-progress\Review PR-18.md`) has eight round 1 findings, R1-1 to R1-8. Will first chose to fix all eight in this PR, and a full plan was written here. Will then asked Code how much each fix adds; after that answer (the handoff of 2026-10-19, open item 1) he chose a lean fix, and the brief (`Dev\pr-in-progress\PR-18_Fix_Brief.md`) and the record were updated to match. The record's SHA-256 is now `07b97316447b2d77dc6c7bc8c1c193c2758ffeb2bc51f78efdbba6b1476348e9`, as Will gave it. The full plan is not kept here; the lean one is what was built.

Docs checked for the plan, from the pages fetched for this PR:
- R1-7, skills page: "Your skill replaces the bundled command, but not its aliases. A project `code-review` skill replaces `/code-review`". "When a session starts with a skill named `verify` or `simplify` in place, Claude Code's commit instructions tell Claude to run it right before each commit". `/verify` "writes what worked to `.claude/skills/verify/SKILL.md`"; `/run-skill-generator` "commits it as a per-project skill at `.claude/skills/run-<name>/`". None of the four names is a built-in or bundled command (https://code.claude.com/docs/en/commands).
- R1-8, settings page, "Settings precedence", item 2: "**Command line**: JSON you pass with `--settings <file-or-json>` when you start `claude`, for that session only ... A key you set there overrides the same key in your project and user settings files".
- R1-2: CI's guard-file list matches any path with a `.claude` segment (`.github/scripts/changed-files.mjs`, `isGuardFile`), so a force-added file under `node_modules/` is listed for Will's read.

What was built:

1. **R1-7.** `EXPECTED` is now `ALLOWED_SKILLS`. `checkSkillsFolder(dir, allowed)` refuses a folder not on the list, naming it, and the real test checks the skills found are exactly the list. A sample refuses well-formed `verify`, `simplify`, `code-review` and `run-app` skills by name. Sweep entry E34. B14 names the risk with the docs' words. `CLAUDE.md`: adding a skill means changing the test, and the bundled `/verify` and `/run-skill-generator` write a project skill that the test refuses, so don't run them here.
2. **R1-3.** Three tildes and `!` are refused like three backticks and `!`, built from codes. A sample; sweep entry E35. Decision 6 is B: no rule for a space before the `!`. The test's header comment and B14 say the test matches the documented forms and the tilde fence, and any other spelling relies on the setting.
3. **R1-2, no code** (Will). B14, "Not covered": a file force-added under `node_modules/` or the root `.sweep/` is flagged by CI's guard-file list (B11) and fails no test; an installed package that ships a `.claude/skills/` folder is checked by nothing. A failing check is left for when B7 closes.
4. **R1-1.** The test's header comment and B14 say what is checked (a value that starts with a YAML sign, or holds `:` or `#`), and that a plain value YAML reads as `true`, `null`, a number or a date still passes, which can't add a key.
5. **R1-8.** B14 names `--settings` with `false` next to `.claude/settings.local.json`. Not tested.
6. **R1-6.** `CLAUDE.md`, the registration test's line, names the setting.
7. **R1-4.** `refuse-unreadable`, the "Also" line for #14: `216d3c7` sits with the lookup passed in as a parameter; the byte order mark item says it was found by hand and refused by the guard's existing JSON check, with no commit of its own.
8. **R1-5.** The verifier note above now gives 16 distinct commits, cited 17 times, and what its 19 held.

Guard files changed in this round: `.claude/hooks/project-skills.test.mjs` and `.claude/skills/refuse-unreadable/SKILL.md`, both with the Edit tool. Also `engine/sweep/mutations.ts`, `docs/THREAT_MODEL.md`, `CLAUDE.md`, this plan, and `docs/reviews/PR-18.md` (new).

Not in this fix (Roadmap, per the brief): the verifier's command list, the hash-check rule and the rule for settling findings (ADR docs PR), the R1-2 check (when B7 closes), the cloud session note and the `Skill(...)` rules (guard hardening PR).

**The build result** (Windows 11, Node 24.21.0, Claude Code 2.1.299, at `1ed933c`):
- `npm run typecheck` and `npm run lint` clean. `npm test`: 471 pass. `npm run test:hooks`: 209 tests, 208 pass, 0 fail, 1 skipped (the file-permission case); one test more than before, the sample for R1-7.
- Round E on the fix (`npm run sweep -- E1 ... E35`): 35 mutations, 35 caught by a fixed test, 0 by property tests only, 0 survived, 0 did not complete, 0 stale, 0 slow. Baseline 15.9 s (claude-hooks); each entry 15.3 to 18.6 s, about 10 minutes. E34 was first caught by "a skill not on the allowed list is refused by name, however clean its file", E35 by "a shell line or block that runs when the skill loads is refused". This replaces the run at `922bb9a`. The commit after `1ed933c` changes docs only.
- The sweep list: 156 Claude Code hook entries of 497.
- `claude plugin validate .claude/skills`: "Validation passed".
- The review record: SHA-256 of the source matched Will's hash before the copy, and the working copy matched after.

### After the live checks

Will ran three live checks on October 19 and 20 and deferred two; the detail is in the record's section 4 (`docs/reviews/PR-18.md`).
- **L-1 passed:** the four skills were listed in a fresh session at the repo root.
- **L-2 was not blind** (finding L-2): the session read its memory and the handoff, which held the check's prompt, before the skill loaded. Fixed by the clean room outside the repo (passed with `--settings`) and a line under Never in `CLAUDE.md`. B13 names the case.
- **L-2b was blind and inconclusive:** no code was written, so no skill was due.
- **L-3 (`/skills`) and L-4 (the shell probe) were deferred by Will,** each with a trigger: L-3 to the next working session, L-4 to the guard hardening PR.
- **Whether the skills load on their own** is checked during the M1-5 build, with a real case, not a staged prompt. B13 now says the skill is meant to load while writing a test and has not yet been seen doing so (R2-1).
