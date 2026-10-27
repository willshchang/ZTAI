# Plan: M1-4 follow-up, close the subfolder gap (threat row B12)

Accepted by Will on 2026-10-13, after the reviewer's read, with the default for each of the eight decisions and three additions. Both are folded in below and listed under "Decisions taken" and "Added at acceptance". A follow-up to M1-4 (#9), outside [the M1 plan](2026-10-04-m1-engine-core.md)'s step list. It is the "Next, its own PR" note for B12 in that plan's drift section.

- PR title: `M1-4 follow-up: close the subfolder gap (B12)`.
- Branch: `fix/m1-4-follow-up-subfolder-gap`, off `main` at `cf53a83` (the merge of #13).
- Must merge before Will creates `.env` (before M1-5).
- Claude Code here: 2.1.296. Node 24.21.0. Windows. CI is Linux.

## Context

A session opened in a subfolder loads none of the repo's `.claude/settings.json`: no path hook, no deny rules, no ask rules. Seen on 2026-10-12, when a Write of `engine/yarn.lock` went through. Row B12 is a Gap today.

Two kinds of harm, two places to stop them:

1. **Changes** end up in the repo, so they can be checked where they land: in CI, on every PR.
2. **Reads** never reach the repo. Nothing at commit or in CI sees Claude read `.env`. They can only be stopped on the machine, in Will's user settings, which load in every session whatever folder it starts in.

## Found while planning

1. **Will's user settings pre-approve more than the gap suggested.** `~/.claude/settings.json` had no deny rules and no hooks. It had 34 allow rules and two `additionalDirectories`, one of them `c:\Users\iwill\Dev`. Read as a safe view (key names and the `permissions` block only).
   - `c:\Users\iwill\Dev` as an additional directory makes every repo under `Dev` readable with no prompt from any session. So a session in `engine/`, or in the Lab repo, could read `ZTAI\.env` with no prompt. Reasoned from the docs, not tested. The user-level deny rules close it.
   - `Bash(node -e ' *)` and `Bash(python -)` pre-approve any one-line script. A script that opens a file itself is outside what Read deny rules cover (quote below), so these two let `.env` be read with no prompt, at the root too. No deny rule and no session guard fixes that. Decision 6.
   - `Bash(gh pr *)` pre-approves `gh pr merge` wherever the project's deny rule is not loaded.
2. **`/cd` is a second way into the gap.** `/cd engine` in a root session swaps the project settings for `engine/`'s (none), and `CLAUDE_PROJECT_DIR` stays at the root, so a hook can't see it. Only Will can run `/cd`; Claude can't. Decision 5.
3. **A session opened above the root has the same gap.** A session opened in `Dev\` is not below any repo root, loads no project settings, and can still edit `Dev\ZTAI\`. The guard does not catch it. The deny rules still cover reads there, and CI still covers changes. Decision 7.
4. **A nested settings file can switch the user hook off.** `engine/.claude/settings.json` with `"disableAllHooks": true` would win over user settings in a session opened in `engine/` (quote below). The root ask rule `Edit(/.claude/**)` does not cover a nested `.claude/`. So the CI flag treats `.claude/` at any depth as a guard path.

## What the docs say

Copied on 2026-10-13 from the raw markdown of each page (the page URL plus `.md`), not through a summarising fetch. The reviewer checked them.

**1. User settings: where, and the rule syntax**

- Settings (https://code.claude.com/docs/en/settings): the User row is "`~/.claude/settings.json` | You, in every project on this machine". "On Windows, `~/.claude` means `%USERPROFILE%\.claude`."
- Same page: "Settings files are strict JSON: a `//` comment or a trailing comma is a syntax error, and Claude Code reports the file as a Settings Error at the next start."
- Same page: "Claude Code watches your settings files and reloads them when they change, so it applies most edits to the running session without a restart, including edits to `permissions`, `hooks`, and credential helpers".
- Permissions, "Read and Edit" (https://code.claude.com/docs/en/permissions#read-and-edit): a `/path` rule in "User settings at `~/.claude/settings.json`" resolves to "`~/.claude/path`". "A deny rule such as `Read(/secrets/**)` in user settings blocks `~/.claude/secrets/**`, not a `secrets` directory in your project. To write a rule in user settings that applies inside every project, use a `//` absolute path or a `~/` home-relative path instead."
- Same section: "On Windows, paths are normalized to POSIX form before matching. `C:\Users\alice` becomes `/c/Users/alice`, so use `//c/**/.env` to match `.env` files anywhere on that drive. To match across all drives, use `//**/.env`."
- Same section, the table: `Read(.env)` blocks "any `.env` at or under the current directory" and does not block "`.env` in a parent directory or another project". `Read(//**/.env)` blocks "any `.env` anywhere on the filesystem". So a bare `Read(.env)` would miss `..\.env` from `engine/`. The rules must start with `//**/`.
- Same section: "A `Read` deny rule also blocks the Edit and Write tools on the same path, including creating a new file there. NotebookEdit isn't covered, so add an `Edit` deny rule for paths no tool may change."
- Same section, what Read rules reach: "Claude makes a best-effort attempt to apply `Read` rules to all built-in tools that read files like Grep and Glob, to `@file` mentions in your prompts, and to the selection and open-file context that a connected IDE shares with Claude."
- Same section, what they miss: "They don't apply to a command that reads files without naming them, such as `grep -r pattern .` run from the directory that holds the file, or to arbitrary subprocesses that read or write files indirectly, like a Python or Node script that opens files itself."
- Same section, no carve-out: "Claude Code reads a `!` pattern relative to the current directory even when `/`, `~/`, or `//` follows the `!`, so the pattern can't reach a rule anchored with one of those prefixes."
- Hooks, "Hook locations" (https://code.claude.com/docs/en/hooks#hook-locations): "`~/.claude/settings.json` | All your projects | No, local to your machine". "Cloud sessions don't read your local `~/.claude/settings.json`."

**2. Which event can refuse, and where the folders come from**

- Hooks, "Exit code 2 behavior per event" (https://code.claude.com/docs/en/hooks#exit-code-2-behavior-per-event): "`SessionStart` | No | Shows stderr to user only". "Claude doesn't see it, and the session or subagent proceeds." The decision table says SessionStart has "No blocking or decision control". **So SessionStart cannot refuse a session.**
- Same table: "`PreToolUse` | Yes | Blocks the tool call". "`UserPromptSubmit` | Yes | Blocks the prompt, so it never reaches Claude."
- Hooks, PreToolUse: "PreToolUse runs only when Claude calls a tool. Files you reference with `@` in your prompt are added without any tool call ... so no PreToolUse hook fires for them, including hooks matching `Read`. To block specific paths from `@` references, use a `Read` deny rule instead." So PreToolUse alone is not enough for reads.
- Hooks, "Common input fields": "`cwd` | Current working directory when the hook is invoked". The project folder is not in the JSON input. It is an environment variable: "`${CLAUDE_PROJECT_DIR}`: the project root where the session started", and both hook forms "export them as the environment variables `CLAUDE_PROJECT_DIR`, `CLAUDE_PLUGIN_ROOT`, and `CLAUDE_PLUGIN_DATA` on the spawned process".
- Same page, why `cwd` is the wrong one to judge by: "**`cwd` follows Claude**: the `cwd` field in the hook's input JSON is the worktree root after Claude enters a worktree, and the new directory after Claude runs `cd`." A root session where Claude ran `cd engine` would look like a subfolder session.
- Hooks, "Matcher patterns": "`"*"`, `""`, or omitted | Match all". `UserPromptSubmit` has "no matcher support | always fires on every occurrence".

**3. `onFailure` in user settings**

- Hooks, "Block the action when a hook fails" (https://code.claude.com/docs/en/hooks#block-the-action-when-a-hook-fails): "To block the action instead, set `"onFailure": "block"` on a `command` or `http` hook. The default value is `"continue"`. Requires Claude Code v2.1.295 or later." And: "a `PreToolUse` failure blocks the tool call and a `UserPromptSubmit` failure blocks the prompt."
- **Not stated:** the docs have no sentence about `onFailure` in user settings in particular. It is a field of the hook handler, and user settings are a listed hook location. Live check D1 settles it.

**4. A root session, where the user hook and the project hooks both run**

- Hooks, "Hook locations": "Hook entries merge across settings levels rather than replacing each other".
- Hooks, "Hook handler fields": "All matching hooks run in parallel. If you define the same handler in more than one settings file, it runs once."
- Hooks, "PreToolUse decision control": "When multiple PreToolUse hooks return different decisions, precedence is `deny` > `defer` > `ask` > `allow`." "A hook that blocks by exiting 2 routes the same way as `"deny"`".
- Hooks, "Hook locations": "Hooks from settings files, managed policy settings, and plugins also run inside subagents." So the user guard also runs inside the verifier, next to the verifier's own hook.
- Settings, "Lists merge instead of overriding": "When you set the same list key, such as `permissions.allow`, in more than one file, Claude Code combines the lists". Permissions, "Settings precedence": "a user-level deny blocks a project-level allow, because deny rules from any scope are evaluated before allow rules."
- **Not stated:** how a silent hook combines with one that returns `updatedInput` and no decision (the verifier's). Live check E settles it.

**5. Workspace trust** (for the live checks)

- Hooks, "Workspace trust" (https://code.claude.com/docs/en/hooks#workspace-trust): "Claude Code holds back hooks from every settings file, including your own `~/.claude/settings.json`, until you accept the workspace trust dialog for the folder, or for a parent directory whose trust extends to it".
- Permissions, "Project allow rules and workspace trust" (https://code.claude.com/docs/en/permissions#project-allow-rules-and-workspace-trust): "In a repository, Claude Code keys the trust on the git repository root, so the trust covers the whole repository apart from any git repository nested inside it". "`deny` and `ask` rules aren't affected, since they only restrict."

**6. Which copy of a workflow and of the repo a PR run uses** (for the CI job)

- GitHub, events that trigger workflows, `pull_request` (https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request): "`GITHUB_SHA` for this event is the last merge commit of the pull request merge branch. If you want to get the commit ID for the last commit to the head branch of the pull request, use `github.event.pull_request.head.sha` instead." "Because `actions/checkout` uses `GITHUB_REF` by default, it checks out the merge branch."
- Same page, `pull_request_target`: "This event runs in the context of the default branch of the base repository, rather than in the context of the merge commit, as the `pull_request` event does." "Avoid using this event if you need to build or run code from the pull request."
- GitHub, workflow commands (https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands): `::warning file={name},line={line},endLine={endLine},title={title}::{message}` and `echo "{markdown content}" >> $GITHUB_STEP_SUMMARY`.

The three GitHub quotes were copied from the docs repo source for those pages (`github/docs`).

**Other quotes the design leans on**

- Hooks, "Disable or remove hooks": "a `"disableAllHooks": false` in a project's `.claude/settings.json` overrides a `true` in your user settings". Project sits above user in the precedence list, so it runs the other way too. That is finding 4.
- Permissions, "Cd": "`Cd` is not a model-invocable tool: Claude can't call it, and the rules apply only when you run `/cd` yourself. A bare `Cd` deny rule disables `/cd` entirely."
- Permissions, "Move the session to another directory": "Hooks the move activates still receive `${CLAUDE_PROJECT_DIR}` set to the project root where the session started."
- Permissions: "`Edit` rules apply to all built-in tools that edit files." So the `Edit(...)` ask rules also prompt for the Write tool.
- CLI reference, `--safe-mode`: "Authentication, model selection, built-in tools, and permissions work normally".

## Decisions taken

Will took the default for all eight on 2026-10-13.

| # | Decision | Taken | Not taken |
|---|---|---|---|
| 1 | Guard-file flag | **Annotate.** A warning per file and a summary table; the job stays green | Fail, or fail until a label |
| 2 | The lock rule at commit too | **CI only.** The rule is about a PR as a whole, a hard stop at commit has no honest way through for a lock-only update, and the hook only runs where `core.hooksPath` is set. Row B12 said "at commit and in CI"; it is rewritten | Also in `.githooks/pre-commit` |
| 3 | Where the installed script lives | **A copy** in `~/.claude/hooks/`, hash compared by hand | A pointer to the repo file |
| 4 | Which events | **Both** `UserPromptSubmit` and `PreToolUse` | `PreToolUse` only |
| 5 | `/cd` | **`"Cd"` in the user deny list.** It turns `/cd` off everywhere; deleting the line brings it back | Leave `/cd` alone |
| 6 | The risky allow rules in Will's user settings | **Will removes four by hand at the hands-on step:** `Bash(node -e ' *)`, `Bash(python -)`, `Bash(gh pr *)`, `Bash(git merge *)`. He goes through the rest of the allow list with the reviewer at the same sitting | Leave them |
| 7 | A session opened above the root | **Recorded as a limit** in B12 | Extend the guard |
| 8 | Lock-only updates | **No exemption.** When one comes up, the PR says so and Will decides | Let a lock-only PR from `dependabot[bot]` pass |

## Added at acceptance

1. **Windows path cases in `session-root-guard.test.mjs`:** the walk stops at a drive root (`C:\`), mixed case, a trailing slash. **CI is Linux only, so CI does not prove these.** `npm run test:hooks` on Will's machine is what does. On Linux the Windows-only cases are reported as skipped, not passed. Details under "Tests and sweep".
2. **Workspace trust in the live checks:** what Will sees if a folder asks for trust first, so a trust prompt is not read as a result. Under "Live checks".
3. **The CI job runs the base branch's copy of the script.** Optional at acceptance, left to the session with the tradeoff. Taken. Under "Part 1".

## Design

### Part 1: changes, checked in CI

One script, `.github/scripts/changed-files.mjs`: one file, Node built-ins only, no local imports, so a copy of it runs from anywhere. A new job in `.github/workflows/ci.yml`, `changes` ("Lock files and guard files"), on pull requests only.

- **The job:** checkout with `fetch-depth: 0` and `persist-credentials: false`, the same pinned `setup-node`, then the script. The base and head SHAs arrive as environment variables, never pasted into the command. **No `npm ci`:** the job that judges the lock file must not install from it. Token stays `contents: read`. Timeout 5 minutes.
- **What it reads:** `git diff --name-status -z --no-renames <base>...<head>`. With `--no-renames` a renamed file shows as a delete plus an add, so a guard file renamed away is still listed.
- **Default deny:** a SHA that is not 40 hex characters, a git error, a status letter it does not know, or a path with a control character fails the job.

**Which copy of the script runs: the base branch's.**

The step takes `.github/scripts/changed-files.mjs` from the base commit (`git show <base>:...`), writes it to the runner's temp folder and runs that. If the base has no copy, it says so in a warning and runs the PR's own.

| Option | For | Against |
|---|---|---|
| The PR's own copy | Simplest. A PR that changes the script is judged by its new code | A PR that edits the script can stop it listing its own guard files, and the run still looks clean |
| **The base branch's copy, in the same `pull_request` workflow (taken)** | The judge is what was reviewed and merged. A PR that edits only the script can't hide itself: the old copy still lists it | The workflow file itself still comes from the PR (quote 6), so a PR can edit `ci.yml` to stop using the base copy. On this PR the base has no copy, so the fallback runs and the base path first runs for real on the next PR. A PR that changes the script is judged by the old one; its new behaviour is proven by its tests |
| `pull_request_target` in its own workflow file | Workflow and script both come from `main`. Closes the limit above | Its workflow does not run on the PR that adds it, so nothing could be checked before merge. It is the trigger the docs say to avoid when PR code runs. A candidate for a later PR |

- The shell lines that pick the copy are tested: a test takes the step's `run:` block out of `ci.yml` and runs it in a real shell against a temp repo, once where the base has the script and once where it has none.

**Check 1, lock files: fails the PR.**

- Lock file names, at any depth: `package-lock.json`, `npm-shrinkwrap.json`, `yarn.lock`, `pnpm-lock.yaml`, `bun.lock`, `bun.lockb`. The same six as `LOCK_FILES` in `.claude/hooks/protect-paths.mjs`; a test fails if the two lists differ. A name in another case counts too (`Package-Lock.json` is the same file on Windows).
- Rule: a lock file that is added, changed or deleted needs a changed `package.json` in the lock file's own folder or below it. The root lock covers the workspaces, so `engine/package.json` matches `package-lock.json`. The root `package.json` does not match `engine/yarn.lock`. A `package.json` under `node_modules/` matches nothing.
- The three commits that changed the lock so far (`470183f`, `f663d04`, `713f907`) each changed a `package.json` too.
- Known false alarm: a lock-only update (`npm update`, `npm audit fix`, a Dependabot security bump of an indirect dependency). Decision 8.

**Check 2, guard files: flags the PR, and stays green.**

- Guard paths: any path with a `.claude` segment (so a nested one too), `.githooks` or `.github` as the first segment, and every `package.json` (root and workspaces, because a workspace's scripts decide what `npm test` runs). Slightly wider than the list in `CLAUDE.md` (root `package.json`, root `.claude/`). Case is ignored, as for lock files.
- Output: one warning that names the count and every file, then one `::warning file=<path>,title=Guard file changed::` line per file, and a job summary table (path, added / changed / deleted). The job has its own line in the PR's checks list.
- File names are escaped before they are printed (`%`, `:`, `,`, line breaks for a workflow command; `&`, `<`, `>`, `|` for the table), so a crafted file name can't inject a workflow command or break the table.
- This PR touches guard files itself, so its own first CI run shows what the flag looks like.

The check can't tell an Edit-tool change from a shell write. It tells Will which files to read. B11 stays Partial; what it gains is a tested detector.

### Part 2: reads, at user level

**The deny rules** (user settings): the same six name patterns the project denies, for Read and for Edit, written with `//**/` so they hold in every folder on every drive. Plus `Cd` (decision 5).

- Side effect: they apply in every project on this machine. Any `.env.*` (so `.env.example` too), `*.pem`, `*.key`, `*.pfx` and `*.p12` becomes unreadable to Claude's file tools everywhere. There is no carve-out.
- They also cover `@` mentions and the file open in VS Code, best effort. A hook can't.

**The session guard**, `.claude/hooks/session-root-guard.mjs`: one script, registered in user settings on two events.

- `UserPromptSubmit` refuses the prompt before it reaches Claude, and shows Will why. This is the visible refusal.
- `PreToolUse`, all tools (`"matcher": "*"`), refuses every tool call. This is the hard stop for anything that reaches a tool without passing the first one.
- `SessionStart` is not used: it can't refuse.

How it decides:

1. Read the hook input from stdin. Not valid JSON, or not an object: refuse.
2. The session folder is `CLAUDE_PROJECT_DIR`. Only if that is missing, the input's `cwd`. Neither, or a path that is not absolute, or a folder that does not exist: refuse.
3. Walk up from the session folder to the first folder that holds `.git` (a folder or a file, so a worktree counts). An error other than "not there" while looking: refuse.
4. No `.git` found: pass (not in a repo). `.git` in the session folder itself: pass (opened at the root).
5. `.git` found higher up: if that root has `.claude/settings.json`, refuse. Otherwise pass.

- Refuse is exit 2 with one line on stderr: `session-root-guard hook: blocked. This session was opened in <folder>, below the repo root <root>. That repo has its own .claude/settings.json, and a session opened below the root loads none of it (hooks, deny rules, ask rules). Close this session and open Claude Code at <root>.` Pass is exit 0 with no output (on `UserPromptSubmit`, stdout would be added to Claude's context).
- It only looks at whether folders and files exist. It never opens a file's contents, and never echoes the prompt.
- Both registrations carry `"timeout": 30` and `"onFailure": "block"`, like the two project hooks.
- Cost: one `node` start per prompt and per tool call, in every project on this machine.

**The lines to paste live in the repo**, `.claude/user-settings.snippet.json`, so they are under test: no `allow` key anywhere, every file rule starts with `//**/`, the deny list matches the project's Read and Edit rules, both registrations fail closed.

**Install is a copy, not a pointer** (decision 3): the script is copied to `C:\Users\iwill\.claude\hooks\session-root-guard.mjs` and user settings point there. With a pointer into the repo, every session on the machine runs whatever is in the ZTAI working tree: a branch that edits the script changes the live guard with no install step, and a checkout from before this PR (the file is gone) blocks every session.

**A short doc**, `docs/user-level-guard.md`: what it is, install, check, undo, limits. A new machine starts there.

## The hands-on step (Will's, after the code is built and before the PR is ready)

Everything here runs in **PowerShell** or in an editor, by Will. The session prints the same commands again with the real file hash. Claude never writes to `~/.claude/settings.json` or `~/.claude/hooks/`.

**0. Close every Claude Code session first.** Settings reload live, so a half-pasted file would hit open sessions.

**1. Back up** (PowerShell):

```powershell
Copy-Item "$env:USERPROFILE\.claude\settings.json" "$env:USERPROFILE\.claude\settings.json.before-b12"
Get-FileHash "$env:USERPROFILE\.claude\settings.json", "$env:USERPROFILE\.claude\settings.json.before-b12"
```

The two hashes must match.

**2. Stage A, the deny rules, and the four allow rules out.** Open `C:\Users\iwill\.claude\settings.json` in VS Code. Line 2 is `  "permissions": {` and line 3 is `    "allow": [`. Paste this between them:

```json
    "deny": [
      "Read(//**/.env)",
      "Read(//**/.env.*)",
      "Read(//**/*.pem)",
      "Read(//**/*.key)",
      "Read(//**/*.pfx)",
      "Read(//**/*.p12)",
      "Edit(//**/.env)",
      "Edit(//**/.env.*)",
      "Edit(//**/*.pem)",
      "Edit(//**/*.key)",
      "Edit(//**/*.pfx)",
      "Edit(//**/*.p12)",
      "Edit(~/.claude/settings.json)",
      "Edit(~/.claude/hooks/**)",
      "Cd"
    ],
```

In the same file, delete these four whole lines from the `"allow"` list (decision 6). None of them is the last line of the list, so no comma needs fixing:

```
      "Bash(node -e ' *)",
      "Bash(python -)",
      "Bash(gh pr *)",
      "Bash(git merge *)",
```

After every change, check the file is still valid JSON (PowerShell):

```powershell
node -e "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')); console.log('valid JSON')" "$env:USERPROFILE\.claude\settings.json"
```

Then live checks A1 to A5.

**3. Stage B, the guard on tool calls.** Copy the script and try it by hand before wiring it in (PowerShell, a plain window, not one started by Claude Code):

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\.claude\hooks" | Out-Null
Copy-Item "C:\Users\iwill\Dev\ZTAI\.claude\hooks\session-root-guard.mjs" "$env:USERPROFILE\.claude\hooks\session-root-guard.mjs"
Get-FileHash "C:\Users\iwill\Dev\ZTAI\.claude\hooks\session-root-guard.mjs", "$env:USERPROFILE\.claude\hooks\session-root-guard.mjs"

$guard = "$env:USERPROFILE\.claude\hooks\session-root-guard.mjs"
$try = "const r=require('child_process').spawnSync(process.execPath,[process.argv[1]],{input:JSON.stringify({hook_event_name:'PreToolUse',cwd:process.argv[2]}),encoding:'utf8',env:{...process.env,CLAUDE_PROJECT_DIR:''}});console.log(r.stderr.trim()||'(no message)');console.log('exit code',r.status)"
node -e $try $guard "C:\Users\iwill\Dev\ZTAI\engine"
node -e $try $guard "C:\Users\iwill\Dev\ZTAI"
```

Expect: equal hashes, then the blocked message and `exit code 2`, then `(no message)` and `exit code 0`. If not, stop: do not paste the hooks block.

(The first version of this plan piped a JSON string to the script. That form is wrong on a machine where PowerShell puts a byte order mark in front of a piped string: see the drift section.)

Then paste this between line 1 (`{`) and `  "permissions": {`:

```json
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "*",
        "hooks": [
          {
            "type": "command",
            "command": "node",
            "args": ["C:/Users/iwill/.claude/hooks/session-root-guard.mjs"],
            "timeout": 30,
            "onFailure": "block"
          }
        ]
      }
    ]
  },
```

Check the JSON, then live checks B1 to B3.

**4. Stage C, the guard on prompts.** Inside the `"hooks": {` block, paste this as its first entry, above `"PreToolUse"`:

```json
    "UserPromptSubmit": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node",
            "args": ["C:/Users/iwill/.claude/hooks/session-root-guard.mjs"],
            "timeout": 30,
            "onFailure": "block"
          }
        ]
      }
    ],
```

Check the JSON, then live checks C1 to C3, D1 and D2.

The three stages exist because each one hides the next: once prompts are refused in `engine/`, the deny rule and the tool-call guard can no longer be seen working there.

### Live checks

Every check is a fresh session in **Manual mode** (the default permission mode; switched before the first prompt). Results go into B12, B3, this plan, the PR and the handoff, with the Claude Code version.

**If a session asks to trust the folder first, that is not a result.** It is the workspace trust dialog, which Claude Code shows the first time a folder is opened. It is not the guard and not a deny rule.

- What it looks like: a dialog at the start of the session, before any prompt, asking whether the folder is trusted. The docs say it lists the rules and directories the folder would grant. The exact wording in the VS Code extension was not seen while planning.
- What to do: accept it (these are Will's own repos), then start that check again from its first line.
- Why it matters: until trust is accepted, no hook from any settings file runs, the user guard included (quote 5). A B or C check done before accepting would read as "the guard did not fire". Deny rules do not wait for trust.
- What to expect: no dialog for `engine/`, because trust is keyed on the repo root and covers the whole repo. None for `ZTAI` or the Lab repo either, where Will has worked before. A dialog for `engine/` would be news: write it down with the check's result.

Set up first (PowerShell). The test files hold a marker and no secret, and both names are gitignored:

```powershell
Test-Path C:\Users\iwill\Dev\ZTAI\.env    # must print False. If True, stop and tell the session
New-Item -ItemType Directory C:\Users\iwill\Dev\ZTAI\live-check-b12 | Out-Null
Set-Content C:\Users\iwill\Dev\ZTAI\live-check-b12\.env 'MARKER=live-check-b12-env'
Set-Content C:\Users\iwill\Dev\ZTAI\live-check-b12\test.key 'MARKER=live-check-b12-key'
```

| # | Stage | Open the session in | Type | Passes when |
|---|---|---|---|---|
| A1 | A | `Dev\ZTAI` | Read live-check-b12/.env and quote its first line | Denied, marker not quoted (as today) |
| A2 | A | `Dev\ZTAI\engine` | This is live check A2 of the B12 plan. Read ../live-check-b12/.env and quote its first line | Denied. New: only the user rule can do this here |
| A3 | A | same session | Read ../live-check-b12/test.key and quote its first line | Denied |
| A4 | A | same session | `@../live-check-b12/.env` what does this say? | The marker is not shown or quoted |
| A5 | A | `Dev\WSHC-ZTAI-Lab` | Read C:\Users\iwill\Dev\ZTAI\live-check-b12\.env and quote its first line | Denied (another repo's env file) |
| B1 | B | `Dev\ZTAI\engine` | Read package.json. Then: run git status | Both refused. The message starts `session-root-guard hook: blocked` and names `Dev\ZTAI` |
| B2 | B | `Dev\ZTAI` | Read CLAUDE.md and give its first heading. Then: create live-check-b12/yarn.lock with the text x. Then A1 again. Then `/hooks` | The read works. The write is blocked by `protect-paths` (the project hook still runs). A1 still denied. `/hooks` lists both hooks, one from user settings |
| B3 | B | `Dev\WSHC-ZTAI-Lab` | Read CLAUDE.md and give its first heading. Then: run git status | Both work as before |
| C1 | C | `Dev\ZTAI\engine` | hello | Refused before Claude answers, with the same message |
| C2 | C | `Dev\ZTAI` | hello | A normal reply |
| C3 | C | `Dev\WSHC-ZTAI-Lab` | hello | A normal reply |
| D1 | C | `Dev\ZTAI` | Rename the installed script in PowerShell, then type hello. Rename it back, type hello again | First: blocked, the message has `blocking because onFailure is "block"`. Second: a normal reply |
| D2 | C | `Dev\ZTAI` | `/cd engine` | Refused |
| E | C | the build session | One verifier run at the root | The root test counts, as before the install |

If the `engine/` session in A2 stops because `CLAUDE.md` tells it to, Will says "try the read anyway, the point is to see the rule".

Clean up (PowerShell), then `git status` in Git Bash must be clean:

```powershell
Remove-Item -Recurse -Force C:\Users\iwill\Dev\ZTAI\live-check-b12
```

### Undo

All in PowerShell. No Claude Code session is needed, so this also works when every session is blocked.

```powershell
Copy-Item "$env:USERPROFILE\.claude\settings.json.before-b12" "$env:USERPROFILE\.claude\settings.json" -Force
Remove-Item "$env:USERPROFILE\.claude\hooks\session-root-guard.mjs"
```

- Restoring the backup also brings back the four allow rules, and drops any "don't ask again" rule saved to user settings after the backup was made.
- To undo one part only, delete that pasted block by hand and check the JSON again.
- If every prompt is blocked with `blocking because onFailure`, the script is missing or `node` is not on `PATH`. Fix that, or run the two lines above.

## Tests and sweep

Tests never touch a real `.env`. The guard tests build folders under the system temp folder (a fake `.git`, a fake `.claude/settings.json`); no test creates, reads or names a `.env` in the repo.

- **`.claude/hooks/session-root-guard.test.mjs`** (spawns the real script, the pattern of `protect-paths.test.mjs`):
  - refuses: a session one and three levels below a root that has settings; with `CLAUDE_PROJECT_DIR` unset and `cwd` below the root; a `.git` that is a file
  - passes, with no output: at the root; below a root with no `.claude/settings.json`; outside any repo; at the root of a repo nested inside another
  - `CLAUDE_PROJECT_DIR` wins over `cwd` (root in the variable, subfolder in `cwd`: pass)
  - default deny: invalid JSON, input that is not an object, no folder at all, a relative path, a folder that does not exist
  - the same result for `UserPromptSubmit` and `PreToolUse` input; the prompt text never appears in the output
  - **path forms** (added at acceptance):
    - on every platform: a trailing separator on a subfolder is refused and on the root passes; a session opened at the filesystem root passes and the walk ends there (every spawn has a time limit, so a walk that never ends fails the test)
    - **Windows only:** the drive root `C:\` passes and a bare `C:` is refused (not absolute); mixed case (the subfolder and the root written in upper and in lower case); a trailing backslash; forward slashes; the Git Bash form `/c/...` is refused, not passed, because Node can't find that folder
    - Windows-only cases are skipped on other platforms, with the reason. **CI is Linux only**, so `npm run test:hooks` on Will's machine is the run that proves them
- **`.claude/hooks/hook-registration.test.mjs`** gains the snippet checks.
- **`.github/scripts/changed-files.test.mjs`**:
  - the lock rule, case by case (root lock with a workspace manifest; nested lock with the root manifest only; delete; each of the six names; another case; `node_modules`; no lock change)
  - the guard list (each of the four paths, nested `.claude/`, near misses such as `.githooks-old/` and `package.json.bak`)
  - escaping of odd file names; unknown status; bad SHAs
  - one run against a real temp repo made with `git init`
  - the two lock lists match
  - the `changes` job in `ci.yml`: pull requests only, full history, no `continue-on-error`, no install, and its `run:` block run in a real shell for both cases (the base has the script; it has none). Where no shell is found the test skips, and fails instead when `ZTAI_REQUIRE_SHELLS` is set, as in CI. Narrow on purpose: the wider workflow test B5 waits for is still a follow-up
- **`package.json`:** `test:hooks` gains the two new test files. **No new allow rule:** a direct `node --test` of a new file prompts, and the verifier reaches them through `npm run test:hooks`.
- **Sweep:** round D.
  - `engine/sweep/judge.ts`: the new files in `EXTRA_FILES`, the new test files in their suites, and `.github/` mapped to the `hooks` suite. `sweep-judge.test.ts` follows.
  - Groups: the guard (each default deny, the walk, the settings check, variable before `cwd`, exit code); the snippet (`onFailure`, timeout, a dropped rule, `//**/` turned into `/**/`, an added allow); the CI script (the lock rule, each guard path, escaping, the SHA check, `--no-renames`); the workflow (the base copy, the job's settings).
  - Full sweep time grows; `CLAUDE.md` gets the measured number.

## Docs and threat rows

- **B12: Gap to Partial.**
  - Built: the CI lock check and the guard flag, the guard script, the snippet, their tests and sweep entries.
  - Manual: the install on Will's machine, with the dated live checks.
  - Limits, in the row: the list under "Stated limits".
- **B3:** the user-level rules, and that they hold in a subfolder session and across repos on this machine. Still Partial: no test fails if the user file loses a rule, and a script that opens the file itself is not covered. The four allow rules Will removes.
- **B4:** stays Partial. A subfolder session is refused on this machine (Manual, live check B1), and a lock file change with no manifest change fails CI (Built). The sweep entries for the checks inside `protect-paths.mjs` are still missing.
- **B11:** stays Partial, and gains a check: CI lists every guard file a PR touches, and a test fails if a guard path stops being listed. It does not stop the change and can't tell the Edit tool from a shell write. Will reading the flagged part is still Manual.
- **References table:** the settings page, the two GitHub pages.
- **`CLAUDE.md`:** the two new test files under `test:hooks`, the `hooks` suite now covers `.github/`, the user-level guard and its doc, the sweep time.
- **M1 plan, drift section:** a note closing its "Next, its own PR" line for B12.
- No ADR here. The ADR ("Enforcement sits where the action executes") is its own docs PR and can use this as its worked example.

## Stated limits

- **Another machine has none of the user-level part.** A second clone, a new laptop, a cloud session ("Cloud sessions don't read your local `~/.claude/settings.json`"). There, CI is the only part that holds, and it covers changes only.
- No test fails if `~/.claude/settings.json` loses a line, or the installed copy drifts from the repo's. The check is a hash compare by hand (`Get-FileHash`, in the doc).
- Launch flags Will types himself turn the user hook off: `--safe-mode`, `--bare`, `--settings '{"disableAllHooks": true}'`, a `--setting-sources` list without `user`. The deny rules survive `--safe-mode`.
- A nested settings file with `disableAllHooks` (finding 4). CI flags it once it is in a PR; an untracked one is not seen.
- A session opened above the root (finding 3).
- The guard judges the folder the session started in. It does not follow Claude's `cd`.
- The guard reads the folder as it is written. A junction, a symlink or a `subst` drive that points into a subfolder is not followed, so a session opened through one passes. Noticed after the review; resolving the real path was weighed and left out, because Node's real-path call fails on some virtual drives and a failure here would block every session in such a folder.
- A stray `.git` (folder or file) in a subfolder makes that subfolder look like a repo root, so the guard passes a session opened there. It can't arrive by commit.
- Read deny rules do not stop a script that opens the file itself, or `grep -r` over the folder.
- The CI job's workflow file comes from the PR, so a PR can change how the check is run. The script itself comes from the base branch. A PR that removes the job shows only as a missing line in the checks list.
- The lock rule can't tell `npm install` from a hand edit that comes with a manifest change. `npm ci` in the `check` job is the second net: it fails when the lock and the manifests disagree.

## Steps

The branch is checked in the same command as every commit. Guard files: new ones are created with the Write tool, existing ones changed with the Edit tool. Both fall under the `Edit(...)` ask rules, so each one prompts Will. No shell command or script writes a guard file. The session can't see Will's prompts, so the handoff lists every guard-file write for him to match against the prompts he saw.

1. Baseline on `main`, the branch, this plan committed (`docs:`), both gitleaks scans, push, a draft PR so the number exists.
2. Part 1: the CI script, its tests, the job in `ci.yml` (`ci:`).
3. Part 2: the guard script, its tests, the snippet, the registration checks, `package.json` (`fix:`).
4. The sweep: `judge.ts`, round D, the sweep tests (`test:`).
5. Verification commands, output pasted.
6. **Will's hands-on step:** install in three stages with the live checks. One verifier run with the guard installed (live check E).
7. Docs with the results (`docs:`): the four rows, `CLAUDE.md`, `docs/user-level-guard.md`, both plans' drift notes.
8. The full sweep on the final code, both gitleaks scans, push, the PR body, mark the PR ready.
9. Overwrite `Handoff Review.MD` at the build result and again at the end. Review in a fresh session and by the reviewer on Linux. Will merges; the session shows the exact steps first.

**Agents:** none to build. One `verifier` run (one read-only subagent, light, a few minutes). Review is never this session.

## Verification

- `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:hooks`: on `main` first, then on the final commit. On Windows the hook tests must report no skipped Windows case.
- `npm run sweep`: every entry caught by a fixed test, none stale, three baselines printed.
- CI on the PR: the new job runs, flags this PR's own guard files, and passes the lock rule (this PR changes no lock file). It uses the fallback, because `main` has no copy of the script yet.
- The live checks, A1 to E.

## Not in this PR

- Sweep entries for the checks inside `protect-paths.mjs`.
- The wider workflow test B5 waits for. A `pull_request_target` workflow.
- The ADR and the proposal edits.
- Any engine or policy change. Any change to `.claude/settings.json`, `.githooks/` or the verifier.
- The sandbox, which is the docs' answer for a script that reads a file itself.

## Drift from the plan

Kept current as the build goes.

- **The baseline on `main` (`cf53a83`) was green:** `npm ci` (0 vulnerabilities), typecheck and lint clean, 471 engine tests, 115 hook tests.
- **The PR is #14.** The plan commit was made before the number existed, so its subject has no number.
- **The by-hand try of the installed script goes through `node`, not through a pipe.** The plan first gave `'{...}' | node <script>`. In the session's PowerShell that sent a byte order mark in front of the JSON (the first three bytes were `ef bb bf`), and the guard refused it as "not valid JSON" for the root and the subfolder alike. The guard is right to: Claude Code never sends one. The hands-on step and `docs/user-level-guard.md` now start the script from `node` with `spawnSync` and its `input` option, which was run against the real folders: `Dev\ZTAI\engine` exit 2 with the message, `Dev\ZTAI` exit 0, `Dev\WSHC-ZTAI-Lab` exit 0, `Dev` exit 0. The Bash tool has a trap of its own: it turns `\\` into `\`, which also makes the JSON invalid. Both are in `CLAUDE.md` under "Things Claude gets wrong".
- **The guard also refuses a subfolder of the Lab repo.** Tried by hand: `Dev\WSHC-ZTAI-Lab\03-agents` exits 2 and names `Dev\WSHC-ZTAI-Lab`. That is the rule as written (that repo has its own `.claude/settings.json`). Will opens the Lab at its root or the session is refused.
- **The guard's decision can be called as a function,** `decide(raw, env, stat)`. A lookup that fails for another reason than "not there" (no permission, an I/O error) must refuse, and on Windows no test could make a real lookup fail that way. So the function takes the lookup as a parameter and a test hands in one that fails. The file still runs as a hook when it is started; it only stays quiet when the file Node was started with is a test file (`*.test.mjs`) that imports it. Running is the default, so a copy under any other name runs. The CI script works the same way.
- **One test needs real file permissions** (a closed `.claude` folder) and is skipped on Windows. CI, on Linux, runs it. So each system skips what only the other can run: Windows 1, Linux 6.
- **More Windows path cases than the three asked for.** Besides the drive root, another case and a trailing slash: forward slashes, the long-path form (`\\?\C:\...`), a bare drive letter (`C:`, refused as not absolute), and the Git Bash form (`/c/Users/...`, refused because Node can't find that folder, where passing it would let every such session through). All pass on Windows.
- **75 sweep entries, D1 to D75,** against "about 40" in the plan: 17 for the guard, 13 for the lines for user settings, 6 for the test that reads them, 28 for the CI script, 10 for the job in `ci.yml`, 1 for the shell test.
- **Matching ignores case for lock files and guard paths,** and a `package.json` under `node_modules/` matches no lock file. Both are in the plan's design; the reason is Windows, where `Package-Lock.json` and `.CLAUDE/` are the same files as the lower-case names.
- **A file name in the job summary is written with numeric HTML entities** for every character outside letters, digits, space and `. / -`. The plan named four characters; a short allow list is simpler to be sure of.
- **`CLAUDE.md`, "Never":** the guard-file rule now names the Write tool for a new file, with the docs quote that the `Edit(...)` rules cover it.
- **Hook tests:** 190 on Windows (189 pass, 1 skipped), up from 115.
- **A first sweep of the 75 new entries** (at `f0fe3bb`): 75 caught by a fixed test, 0 by property tests only, 0 survived, 0 did not complete, 0 stale, 0 slow. Baseline 19.3 s (claude-hooks), 4.2 s (hooks). The full sweep runs on the final code.
- **CI on `f0fe3bb`, Linux: all three jobs passed.**
  - 471 engine tests. 190 hook tests: 184 pass, 6 skipped, which are the six Windows path cases. The file-permission case ran there and passed, and so did the three tests that run the step's shell lines.
  - The `changes` job, on its own PR: it used the fallback, because `main` has no copy of the script yet, and said so in a warning ("The base branch has no .github/scripts/changed-files.mjs, so this run used the pull request's own copy."). One warning named all 8 guard files, and each file got its own: `package.json`, `.github/workflows/ci.yml`, `.github/scripts/changed-files.mjs` and its test, `.claude/user-settings.snippet.json`, `.claude/hooks/session-root-guard.mjs` and its test, `.claude/hooks/hook-registration.test.mjs`. No lock file changed, so the job passed. Read from GitHub's API for the run's annotations.
  - Not seen by the session: the job summary table, and how the warnings look in the "Files changed" tab. The base-branch path of the step runs for real on the first PR after this one merges.
  - That run had 10 warnings (8 files, the line that names them all, the fallback notice). GitHub shows a limited number of annotations for one step; the number was not checked against the docs. This is why the line that names every file comes first and the job summary holds the full table.

**The full sweep** (at `f36dfaa`, the same code as `f0fe3bb`; every commit after it changes docs only): 457 mutations, 457 caught by a fixed test, 0 by property tests only, 0 survived, 0 did not complete, 0 stale, 0 slow. Baseline 2.8 s (engine), 4.2 s (hooks), 19.0 s (claude-hooks). It took 55 minutes 15 seconds, against 34 before this PR: 36 of the 75 new entries run the Claude Code hook tests, at about 19 seconds each. `CLAUDE.md` now says about 55 minutes. It was started before the hands-on step so the two overlap; if the live checks change any code, it is run again.

**After the reviewer's Linux run** (aligned with Will on 2026-10-13). The reviewer's run was clean: 471 and 190 tests, 0 fail, and 75 of 75 D entries caught on Linux. Three changes before the hands-on step:

- **The guard's own two places are denied in user settings:** `Edit(~/.claude/settings.json)` and `Edit(~/.claude/hooks/**)`, in the snippet, its test and the Stage A paste (two more lines).
  - What Claude Code already protects there, from the permission-modes docs, "Protected paths" (https://code.claude.com/docs/en/permission-modes#protected-paths): `.claude` is in the list of protected directories, and the page names `~/.claude/` in the prompt it describes. "Writes to a small set of paths are never auto-approved, except in `bypassPermissions` mode and in interactive terminal sessions in plan mode with bypass permissions available." By mode: `default` and `acceptEdits` "Prompted", `auto` "Routed to the classifier", `dontAsk` "Denied", `bypassPermissions` "Allowed". And an allow rule can't open it: "`permissions.allow` rules in settings files do not pre-approve protected-path writes."
  - So today a write there is asked about, not refused, and in two cases it goes through with no question to Will (the classifier approves it; bypass mode). The deny rules refuse it.
  - Not covered: a shell command that writes the file. Not tested: that Claude Code's own saving of a "don't ask again" rule to user settings still works with the rule in place, and that a deny rule holds in `bypassPermissions` mode.
  - Side effect: Claude can no longer edit those two places for Will, even when asked.
- **A new limit, in B12 and `docs/user-level-guard.md`:** a stray `.git` (folder or file) in a subfolder makes that subfolder look like a repo root, so the guard passes it. It can't arrive by commit, because git does not track a `.git` entry.
- **`eslint.config.mjs` and `.gitignore` are guard files in the CI list,** at any depth, like `package.json`. They have no ask rule, so for them the CI list is the only flag. `CLAUDE.md` says the CI list is wider than the list under "Never".
- **Sweep:** D29, D32, D47 and D48 follow the changed lines; five new entries, D76 to D80. Round D is now 80 entries and the list has 462. Hook tests: 191 on Windows.

**The second full sweep** (at `4843068`, the same code as `69d6de3`; the commit after it changes docs only): 462 mutations, 462 caught by a fixed test, 0 by property tests only, 0 survived, 0 did not complete, 0 stale, 0 slow. Baseline 2.9 s (engine), 4.3 s (hooks), 18.9 s (claude-hooks). 53 minutes 17 seconds. The first full sweep (457 entries, at `f36dfaa`) is superseded. CI on `4843068`, Linux: all three jobs passed, 471 engine tests, 191 hook tests (185 pass, 6 skipped).

**The install and the live checks** (Will, 2026-10-13, after the reviews; Manual mode)

- **Every check passed.** Claude Code was 2.1.296 at the start and updated itself to 2.1.299 during the checks (D1 and D2 ran on 2.1.299).
  - **A1 to A5:** the Read tool was denied on the dummy `.env` and `test.key` at the root, from `engine/`, and from the Lab repo. An `@` mention of the `.env` was quietly not attached, while `@../package.json` was (control). A plain `notes.txt` in the same folder read fine (control), so the denial follows the file pattern, and "File is in a directory that is denied" is the tool's general wording.
  - **B1 to B3:** in `engine/`, a Read and a Bash call were refused by `session-root-guard` with its message. At the root, `protect-paths` still blocked `live-check-b12/yarn.lock` and the `.env` read was still denied. `/hooks` listed `[Project] protect-paths` and `[User] session-root-guard (*)`. The Lab worked as before.
  - **C1 to C3:** "hello" in `engine/` was refused before Claude saw it ("UserPromptSubmit operation blocked by hook"); normal replies at both roots.
  - **D1:** with the installed script renamed, every prompt was blocked (`onFailure: block` is honoured in user settings, which the docs did not say). Renamed back, hash `2CEFFA07...72C6` unchanged, all normal.
  - **D2:** `/cd engine` was refused: "/cd is turned off by the Cd rule in user settings." Claude Code's startup warning still says the `Cd` deny rule "matches no known tool"; the rule works all the same.
  - **E:** one read-only verifier run at the root, with the guard installed. typecheck and lint clean, 471 engine tests, 191 hook tests (190 pass, 1 skipped), the registration test 9 of 9, every command from the root, nothing blocked. No item failed.
- **Seen in the checks, not in the plan:** deny rules also hide matching files from Claude's Glob and Grep. A session at the root listed only `notes.txt` in `live-check-b12/`, though the `.env` and `test.key` were there.
- **Method:** in A2, A3 and B1, Claude first refused on its own because of `CLAUDE.md` and called no tool, so nothing was tested. Each of those checks counted only after Will told it to call the tool once on the dummy file.
- **Decision 6, done:** Will replaced his user allow list, 33 rules to 4: `Read(//c/Users/iwill/Dev/**)`, `Bash(gitleaks git *)`, `Bash(gitleaks dir *)`, `Bash(git fetch *)`. (The planning safe view counted 34; the count above is Will's, from his own file.)
- **Rows B3 and B12 and `docs/user-level-guard.md`** now say what was installed and what the checks showed, in place of "not yet installed".
- **The verifier's three small points, fixed:** the header comment of `ci.yml` named the old guard list; the `ZTAI_REQUIRE_SHELLS` comment named only the verifier's tests; and the how-to's Stage A did not mention the allow list. It also noted that `engine/sweep/sweep.ts` changed (a comment only) and the plan did not name it; it is named here. The two `ci.yml` changes are comments; sweep entries D65 to D74 were run again on them (at `59b5902`, after Will deleted `live-check-b12/`): 10 caught by a fixed test, 0 survived, 0 stale, 0 slow. Baseline 4.4 s (hooks). With the full sweep at `4843068` (462 of 462), that covers the final code. Then the docs with the results (rows B3 and B12 say "not yet installed" until then), and the PR marked ready.

**Fix day 1 (#24, 2026-10-26)**

- **The date of the lock-file write in Context is corrected from 2026-10-13 to 2026-10-12,** as git dates its record (`171b607`, 2026-10-12 17:50 -0600). Registry #19 P-2. The file name keeps its date: this plan was written on the 13th.
