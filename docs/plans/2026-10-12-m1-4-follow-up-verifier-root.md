# Plan: M1-4 follow-up, the verifier runs the root scripts from any folder

Aligned with Will and the reviewer on 2026-10-12. A follow-up to M1-4 (#9), outside [the M1 plan](2026-10-04-m1-engine-core.md)'s step list. It is PR B of [the demo follow-up](2026-10-11-m1-4-follow-up-demo.md), whose PR A is #12.

## Context

The verifier's hook (`.claude/hooks/verifier-commands.mjs`) lets `npm test`, `npm run typecheck`, `npm run lint`, `npm run test*` and the three `node --test .claude/hooks/...` lines through as written. They only mean "the root scripts" when the shell is in the repo root. From `engine/`, `npm test` runs the engine's script alone and the `node --test` paths do not exist. #12 worked because its verifier run was started from the root.

This PR makes the hook send those commands to the repo root, makes both guard hooks block when they fail, and gives `.claude/` a sweep suite.

Branch: `fix/m1-4-follow-up-verifier-root`, off `main` at `80bdc17` (the merge of #12). Claude Code here: 2.1.296, the terminal CLI and the VS Code extension's own binary.

## What the docs say

Read on 2026-10-12. The reviewer confirmed the quotes word for word.

**A PreToolUse hook can return `updatedInput` without "allow".** So the hook rewrites and never approves.

- Agent SDK hooks page, "Modify tool input" (https://code.claude.com/docs/en/agent-sdk/hooks): "If you omit `permissionDecision`, the modified input still applies and flows through the normal permission evaluation." Under "Modified input not applied": "Omitting `permissionDecision` is fine: the modified input still applies through the normal permission evaluation."
- The same page: "SDK callback hooks use the same JSON output format as Claude Code shell command hooks".
- Hooks reference, "PreToolUse decision control" (https://code.claude.com/docs/en/hooks#pretooluse-decision-control), the `updatedInput` row: "Replaces the entire input object, so include unchanged fields alongside modified ones. Claude Code evaluates permission rules and a Bash command's auto-background eligibility against the input your hook returns, not the input Claude sent."
- The same table: "Deny and ask rules are still evaluated regardless of what the hook returns".

**A failed hook can be made to block.** Hooks reference, "Block the action when a hook fails" (https://code.claude.com/docs/en/hooks#block-the-action-when-a-hook-fails): "On most events, when a hook fails or times out, Claude Code still carries out the action, so a policy hook with a wrong path or a crashing script lets everything through. To block the action instead, set `"onFailure": "block"` on a `command` or `http` hook. The default value is `"continue"`. Requires Claude Code v2.1.295 or later." A failure is: can't start, an exit code other than 0 or 2, a timeout, or invalid output. "Plain-text stdout from a command hook isn't a failure".

**How the rewritten command meets the permission rules** (https://code.claude.com/docs/en/permissions):

- "A rule must match each subcommand independently." So `cd <root> && npm test` is judged as `cd <root>` and `npm test`, and the second matches the allow rule `Bash(npm test)`.
- "A `cd` into a path inside your working directory or an additional directory is also read-only".
- "`cd` with `git`: prompts when the `cd` changes into a different directory". So git commands are not rewritten.

Not verified from the docs, settled by the live checks below:

- The hooks reference has no sentence of its own for `updatedInput` with no decision; the plain statement is on the SDK page.
- Whether `onFailure` is honoured in a subagent's frontmatter. The docs say frontmatter hooks use "the same configuration format as settings-based hooks".
- Whether `Set-Location` in the PowerShell tool passes without a prompt.
- What happens in a session started inside `engine/`.

## Design

### The rewrite (`.claude/hooks/verifier-commands.mjs`)

All existing checks stay, in the same order. Only the last step of the npm and node branches changes: where they exit 0 today, they print a rewrite and exit 0.

- **Rewritten:** `npm test`, `npm run typecheck`, `npm run lint`, `npm run test*`, and the three `node --test .claude/hooks/*.test.mjs` lines. Always, whatever `cwd` says. No paths are compared; a `cd` to the folder you are in does nothing.
- **Not rewritten:** `git status`, `diff`, `log`. They pass as today: exit 0, no output.
- **Bash form:** `cd '<root>' && <line>`.
- **PowerShell form:** `Set-Location -LiteralPath '<root>' -ErrorAction Stop; <line>`.
- **`<line>`** is the checked words joined by single spaces, never the raw text.
- **`<root>`** is the folder two levels above the hook file, with backslashes turned into forward slashes. Not `cwd`, not an environment variable: nothing the verifier or its input can change.
- **The root's characters are ASCII only:** `A-Z a-z 0-9`, space and `_ . - / :`, written as explicit ranges. Anything else is blocked (default deny), so no quote character can close the quoting. PowerShell treats curly single quotes as quote characters ([about_Quoting_Rules](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_quoting_rules)).
- **Output:** `{"hookSpecificOutput":{"hookEventName":"PreToolUse","updatedInput":{...tool_input, command}}}`. No `permissionDecision`, ever. Every other `tool_input` field is carried over unchanged.
- **Tool name:** the form is chosen by `tool_name`. Anything but `Bash` or `PowerShell` is blocked.
- If Claude Code drops the rewrite, the original command runs where it is: today's behaviour, and already checked.

### Fail closed (`"onFailure": "block"`, timeout 30)

On both guard hooks: the verifier's frontmatter hook in `.claude/agents/verifier.md` and `protect-paths` in `.claude/settings.json`. Both timeouts go from 10 to 30 seconds, because a timeout now blocks and a slow start should not stop an ordinary edit.

With this set, rewrite JSON that fails schema validation blocks the command too. Both hooks only ever exit 0 or 2, so no existing path becomes a failure.

### Other files

- `.claude/agents/verifier.md`: the rules say the test commands run from the repo root wherever the session is, and to write them as before.
- `.claude/settings.json`: no allow rule is added, whatever the live check shows.

## Tests

**`.claude/hooks/verifier-commands.test.mjs`**

1. Every allowed npm and node line, on both tools: exit 0, and the output parses to exactly `hookEventName` and `updatedInput`. No `permissionDecision`, no top-level `decision` or `continue`.
2. The command is exactly the form for that tool, with the hook's own root. With extra spaces and tabs in the input, the tail is the single-spaced line.
3. `description`, `timeout` and `run_in_background` come back unchanged.
4. Every allowed git line: exit 0, empty output.
5. `assertBlocked` also requires empty stdout, so every existing blocked case proves a rewrite only follows the checks.
6. The root: a copy of the hook in a temp folder with a space gives a correctly quoted root. Copies under folders with `'`, `$`, `;`, `&` or U+2019 (the curly single quote) are blocked with no output.
7. A valid command with a missing or other `tool_name` is blocked.
8. A root that does not exist stops the line, in both shells. The test runs the real rewritten form with a missing folder and a harmless marker command in place of the line, and checks the marker did not run. The Bash case runs where `bash` is found, the PowerShell case where `powershell` or `pwsh` is found; a skipped case is reported as skipped, not passed.
9. The backslash conversion, fed a Windows-style path, so a broken conversion fails on Linux too.

**`.claude/hooks/hook-registration.test.mjs`:** both registrations must carry `onFailure: block` and `timeout: 30`. Cases for each missing or different.

## Sweep: a third suite, `claude-hooks`

Today there are two suites: `engine`, and `hooks` (the git hooks in `.githooks/`).

- `engine/sweep/judge.ts`: `Suite` gains `'claude-hooks'`. `testArgs` runs the three `.claude/hooks/*.test.mjs` files, `suiteFolder` is `.`. `EXTRA_FILES` gains the six files in `.claude/hooks/`, `.claude/settings.json` and `.claude/agents/verifier.md`.
- `engine/sweep/sweep.ts` and `mutations.ts`: comments. `sweep-entries.test.ts`: a file under `.claude/` must be in `claude-hooks`. `sweep-judge.test.ts`: the three suites.

**Entries, round C.**

| Group | Entries |
|---|---|
| The rewrite | emits `permissionDecision: "allow"`; the npm branch passes without a rewrite; the node branch passes without a rewrite; git is rewritten too; the raw command is used, not the checked line; the other input fields are dropped |
| The two forms | the quotes are dropped; `&&` becomes `;`; `-ErrorAction Stop` removed; PowerShell gets the Bash form; Bash gets the PowerShell form; an unknown tool passes |
| The root | the character check is dropped; widened by a single quote; non-ASCII letters accepted; the check loses `^`; loses `$`; the space becomes `\s`; `+` becomes `*`; the root is one level above the hook; the root comes from `cwd`; the root comes from `CLAUDE_PROJECT_DIR`; the backslash conversion is dropped |
| Fail closed | `onFailure` dropped from `settings.json`; dropped from `verifier.md`; each set to `continue`; the test no longer requires it; each timeout back to 10 |
| The existing checks of `verifier-commands.mjs` | one line only; plain words; each git argument rule; the git subcommand list; the npm script pattern; the exact npm and node lines; the final block; each fail-closed input |

Not in: entries for the checks inside `protect-paths.mjs`. The suite is ready for them.

## Docs

- `docs/THREAT_MODEL.md`, row B10:
  - the hook rewrites the test commands to run from the repo root and never approves; the permission rules still decide;
  - a hook that can't start, crashes, times out or prints invalid output blocks, from Claude Code 2.1.295;
  - whether `-ErrorAction Stop` stops the rest of the line depends on context ([about_Error_Handling](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_error_handling)); the missing-root test proves it for `powershell -Command` only, and if it ever failed inside Claude Code's tool the line runs where it is, which is today's behaviour;
  - the side effect: after a rewrite the verifier's shell stays at the root, and its later git commands give the same result from there;
  - what the live checks showed, with the version.
- Row B4: `onFailure`, and that a timeout, or `node` missing from `PATH`, now blocks an edit.
- `CLAUDE.md`: the three suites; the verifier runs the root scripts from any folder; `onFailure` and the minimum version.
- The M1 plan's drift section: a note closing its "Next, its own PR" line.
- No ADR: the hooks stay gates, with no new authority.

## Live checks

Recorded in B10, the PR and the handoff, with the Claude Code version.

1. **The rewrite applied, with no approval from the hook.** With the session's shell in `engine/`, the verifier runs typecheck, lint, test and `test:hooks`, one of them through PowerShell. The proof is the root's test counts, and whether any prompt appeared.
2. **If the PowerShell form prompts:** either the prompt is accepted, or Will allows the exact repo root in his own `settings.local.json`. No wildcard rule in the committed settings.
3. **A failed hook blocks.** With a hook file renamed for a moment, the action is blocked, once for each hook. Will approves each rename; the file is put back and `git status` shown clean.
4. **A session started inside `engine/`:** the action must be blocked, not run unguarded.

## Steps

Check the branch in the same command as every commit. Commit subjects: `<type>: M1-4 follow-up (#n) ...`. PR title: `M1-4 follow-up: the verifier runs the root scripts from any folder`.

1. Baseline on `main`, the branch, this plan committed (`docs:`), both gitleaks scans, push, a draft PR so the number exists.
2. The hook, `onFailure` and the timeouts, and their tests (`fix:`).
3. The sweep suite, its entries and their tests (`test:`).
4. Docs (`docs:`).
5. Verification below, output pasted. The live checks, and one verifier run (one read-only subagent, light, a few minutes), which is live check 1. Findings fixed.
6. The full sweep on the final commit, both gitleaks scans, push, the PR body, mark the PR ready.
7. Overwrite `Handoff Review.MD`. Review in a fresh session and by the reviewer on Linux. Will merges.

## Verification

- `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:hooks`, on `main` first and on the final commit.
- `npm run sweep`: every entry caught by a fixed test, none stale, three baselines printed.
- The live checks.

## Not in this PR

Sweep entries for the checks inside `protect-paths.mjs`. Git commands from a subfolder (they work there). Worktrees: the root is the checkout that holds the hook. Any engine or policy change.

## Drift from the plan

Kept current as the build goes.

- **The baseline on `main` (`80bdc17`) was green:** `npm ci` (0 vulnerabilities), typecheck and lint clean, 470 engine tests, 98 hook tests.
- **The PR is #13.** The plan commit was made before the number existed, so its subject has no number.
- **The rewrite lives in its own file, `.claude/hooks/verifier-rewrite.mjs`:** the root check, the backslash conversion and the two forms. The hook imports it, so the tests can call each piece. If the file is missing the hook can't start, and `onFailure` blocks.
- **The long lists in the verifier hook test start their hooks side by side.** One at a time they took 25 seconds on this machine, which the sweep pays once per entry; side by side they take about 8. The checks are the same.
- **74 entries in round C, C1 to C64,** more than the plan's table: one "passes without a rewrite" entry and one "only has to be the start of the command" entry per allowed line, and one more for the registration test (one copy of a registration that fails closed is enough). Existing entry J1 follows a changed line in `judge.ts`.
- **`suiteOf(file)` in `judge.ts`** names the suite that covers a file, used by the entries test, so the rule is written once.
- **A first sweep of the 74 entries and J1** (at `9499bff`): 75 caught by a fixed test, 0 stale, 0 slow. Baseline 9.5 s for the `claude-hooks` tests.
- **The frontmatter reader in the registration test** now reads a key with a capital letter (`onFailure`) and a whole number as a number, so the timeout can be compared.
- **Ids C36 to C39 are not used.** The existing checks start at C40, to leave room after the fail closed group.
- **A git command does not read the tool name.** The design says anything but Bash or PowerShell is blocked; that holds for the commands that are rewritten, where the tool name picks the form. A git command passes as written whatever the tool name is. The hook is registered on Bash and PowerShell only.
- **Two reference rows in the threat model** for the PowerShell pages, and two for the Claude Code pages on `onFailure` and `updatedInput`.

**After the verifier run** (one read-only subagent, at `6a8fe4a`, with the session's shell in `engine/`; one Important finding, three nits)

- **Live check 1 passed.** `npm run typecheck`, `npm run lint` and `npm test` through Bash, and `npm run test:hooks` and `node --test .claude/hooks/hook-registration.test.mjs` through PowerShell, all ran from the root: the output starts with `> ztai@0.0.0`, `npm test` reported 471 tests, `test:hooks` (a script only the root has) reported 111, and the `node --test` path resolves only from the root. `git add -A` was blocked with the hook's message. Claude Code 2.1.296.
- **The PowerShell prompt question is not settled.** No command came back denied or waiting, but the verifier can't see prompts and the session's permission mode was not recorded. No allow rule was added.
- **Important, fixed: the shell does not stay at the root.** The plan (and Will's fifth point) said that after a rewrite the verifier's shell stays at the root and its later git commands give the same result from there. In the live run it did not: after six rewritten commands, `git diff main...HEAD --stat --relative` listed only the engine's files, so the shell was in `engine/` again. A subagent's shell goes back to the session's folder between calls. The consequence is real: from `engine/`, `git diff main...HEAD -- docs/THREAT_MODEL.md` printed nothing and exited 0.
  - `verifier.md` no longer says the shell is at the root. It tells the verifier to start every git path with `:/`, which git reads from the repo root in any folder, and not to take an empty diff for a result.
  - Tests: `:/` paths pass the hook, and `:/.env`, `:/certs/server.pem` and `:/../x` are still refused.
  - Row B10 says what was seen, and that the `:/` rule is an instruction with no check behind it.
  - "Git commands from a subfolder (they work there)" under "Not in this PR" was wrong for a path given from the root. Making the hook enforce it is left as a decision for Will: it could refuse a git path that does not start with `:/`.
- **Nit, fixed:** the test that the hook never prints a decision matched the words "allow" and "approve" anywhere in the output, which holds the repo's path. It now matches key names.
- **Nits, noted above:** the unused ids, and the tool name on git commands.

**The full sweep** (at `4eb90d9`): 373 mutations, 373 caught by a fixed test, 0 by property tests only, 0 survived, 0 did not complete, 0 stale, 0 slow. Baseline 2.7 s (engine), 3.6 s (hooks), 9.2 s (claude-hooks). It took 27 minutes 34 seconds, against about seven before this PR: the 74 new entries run the Claude Code hook tests, about 9 seconds each. `CLAUDE.md` now says about 28 minutes. The commit after it changes docs only.

**Still to do, with Will:** live check 3 (a renamed hook file blocks, once for each hook) and live check 4 (a session started inside `engine/`). Rows B4 and B10 say "not yet exercised" for both until then.

**After the reviewer's Linux check** (aligned with Will on 2026-10-12)

- **The `:/` rule is now a check, not an instruction.** In the hook: after `--` every git path must start with `:/`. Before `--`, an argument that names an existing file or folder in the session's folder (the `cwd` in the hook input) is refused, with a message that shows the `:/` form. The `cwd` is used only to refuse, never to allow. The reviewer reproduced the reason: from `engine/`, `git diff HEAD package.json` quietly means `engine/package.json`, while a missing path before `--` already fails loudly (exit 128). Options and revisions (`main...HEAD`, `HEAD~1`, `origin/main`) pass. Sweep entries C65 to C70.
- **CI can't go green by skipping.** `ZTAI_REQUIRE_SHELLS=1` on the hook test step in `ci.yml` makes the two missing-root tests fail where no shell is found. A test covers both ways (skip without it, fail with it); sweep entry C71. No test fails if the variable is removed from the workflow.
- **B4 and `CLAUDE.md` wording:** "older versions don't support it (requires v2.1.295 or later)", which is what the docs say. The earlier text claimed an older version ignores the setting and lets the call through, which nobody tested.
- **New threat row B11:** Claude changes its own guard files. The ask rules cover the Edit tool only, and in this build some `.claude/` edits were made with a script through the shell. Status Partial. A line under "Never" in `CLAUDE.md`: guard files are changed only through the Edit tool. Every guard-file change after that line was made with the Edit tool.
- **The round C entries are now C1 to C71,** 81 in all.

**After the reviewer's read of `ad7ccf0`** (one Important finding)

- **Important, fixed: a missing `cwd` let a name through.** With `cwd` missing or not text, the hook looked nothing up and refused nothing before `--`, so `git diff HEAD package.json` passed. That broke "Default deny: input that can't be read or checked is refused". Now, with no usable `cwd`, every argument before `--` that is not an option and does not start with `:/` is refused, a revision such as `main...HEAD` too. `git status`, `git diff --stat` and `git diff -- :/x` still pass, since they need no lookup. The test that expected a pass now expects a block. Sweep entries C72 and C73; the round is C1 to C73, 83 entries.
- **The reviewer's other questions were answered "fine as built":** a deleted file's name before `--` fails loudly in git (exit 128, tested by the reviewer on Linux); a branch that shares a name with a folder is refused; the lookup follows the file system's case rule.

**The live checks** (2026-10-12, Claude Code 2.1.296 on Windows, the session switched from auto to the default permission mode by Will first)

- **Live check 3, a renamed hook file blocks: passed, for both hooks.**
  - `verifier-commands.mjs` renamed: the verifier's `git status` was refused on Bash and on PowerShell with `PreToolUse:Bash hook error: [node ${CLAUDE_PROJECT_DIR}/.claude/hooks/verifier-commands.mjs]: failed; blocking because onFailure is "block"`, then node's "Cannot find module". So `onFailure` is honoured in a subagent's frontmatter, which the docs did not say.
  - `protect-paths.mjs` renamed: a Write of a throwaway file in the scratchpad was refused with the same message for `PreToolUse:Write`. The file was not created.
  - Each file was renamed back and `git status` was clean after each.
- **Live check 2, the PowerShell prompt: it prompts.** In the default mode the verifier's `npm run typecheck` through PowerShell showed Will a prompt for `Set-Location -LiteralPath 'c:/Users/iwill/Dev/ZTAI' -ErrorAction Stop; npm run typecheck`. Through Bash the same command ran with no prompt and printed `> ztai@0.0.0 typecheck`. So the rewrite reaches the permission rules in both shells, and only the Bash form is covered by the existing allow rules. No allow rule was added.
- **The git path check, live:** the verifier's `git diff main...HEAD --stat -- docs/THREAT_MODEL.md` was blocked with the hook's message, which names `:/docs/THREAT_MODEL.md`.
- **Live check 4, a session opened in `engine/`: one half passed, one half found a gap.**
  - The verifier: found in that session, and its `git status` was refused with `failed; blocking because onFailure is "block"`. `${CLAUDE_PROJECT_DIR}` was `engine`, so the hook's path was `engine\.claude\hooks\verifier-commands.mjs`, which does not exist. It fails closed, as the plan required.
  - Edits: **not guarded.** A Write of `engine/yarn.lock` went through with no block and no `onFailure` message. That session did not load the root's `.claude/settings.json`, so `protect-paths` was never registered. `onFailure` can only catch a hook that is registered and then fails. The plan said such a session "must be blocked, not run unguarded"; for edits it is not. The gap is older than this PR.
  - Recorded in row B4 and in `CLAUDE.md` (open Claude Code at the repo root). Not tested: whether the deny and ask rules are absent there too. Likely, since they are in the same file.
  - Both test files (`engine/live-check-4.txt`, `engine/yarn.lock`) were deleted; `git status` clean.
  - The settings docs (https://code.claude.com/docs/en/settings) have no plain statement of where `.claude/settings.json` is looked up for a session opened in a subfolder, so this rests on what was seen.

**After the reviewer's read of `171b607`** (aligned with Will on 2026-10-12)

- **The check 4 reading is confirmed by the docs.** Permissions page (https://code.claude.com/docs/en/permissions): "Hooks and other `.claude/settings.json` keys load from the current working directory's `.claude/` folder with no parent-directory fallback, alongside your user `~/.claude/settings.json` and managed settings." So the deny rules and the ask rules are absent in a subfolder session too, not only the hook. The note above that said the docs had no plain statement was wrong: I had looked on the settings page only.
- **The gap is recorded here and fixed in its own PR,** which must merge before Will creates `.env` (before M1-5). Its two parts are in the M1 plan's drift section: checks at commit and in CI for changes, and user-level deny rules plus a session guard for reads.
- **New threat row B12,** "A session opened in a subfolder loses the project's guards", status Gap. B3 and B4 point to it. **B4 goes from Built to Partial.**
- **A correction to something I told Will:** "a secret is still caught at commit by gitleaks" covers committing only. Reading `.env` into Claude's context is not a commit, and no commit or CI check sees it. B3 says so now.
- **`CLAUDE.md`:** "If your session's folder is not the repo root, stop and tell Will."
- **The PowerShell prompt is accepted** (Will's decision). No allow rule, in the repo or in his local settings. B10 says a verifier run that uses PowerShell waits for a person.
- **An ADR and proposal edits follow as their own docs PR after #13:** "Enforcement sits where the action executes; an agent holds no credentials for the resources it asks about". Noted in the M1 plan's drift section, with the proposal rows to edit.
- **A `:/` path before `--` with no `cwd` passes:** agreed by the reviewer.

**The full sweep on the final code** (at `171b607`; every commit after it changes docs only): 382 mutations, 382 caught by a fixed test, 0 by property tests only, 0 survived, 0 did not complete, 0 stale, 0 slow. Baseline 2.7 s (engine), 3.6 s (hooks), 15.6 s (claude-hooks). It took 34 minutes 16 seconds, with other test runs going on the same machine for part of it. `CLAUDE.md` now says 30 to 35 minutes. The earlier full sweep (373 entries, at `4eb90d9`) is superseded.

**Fix day 1 (#24, 2026-10-26):** three dates in this section are corrected from 2026-10-13 to 2026-10-12, as git dates the commit that added each line (author and commit dates agree). Registry #24 P-27.

- "After the reviewer's Linux check (aligned with Will on ...)": `ad7ccf0`, 2026-10-12 13:08 -0600.
- "The live checks (...)": `171b607`, 2026-10-12 17:50 -0600.
- "After the reviewer's read of `171b607` (aligned with Will on ...)": `e348959`, 2026-10-12 18:25 -0600.
