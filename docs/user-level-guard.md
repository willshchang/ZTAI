# The user-level guard

**Document Type:** How-to  
**Audience:** The owner of a machine that works on this repo  
**Threat rows:** [B12, B3](THREAT_MODEL.md#build-pipeline)  
**Plan:** [2026-10-13, close the subfolder gap](plans/2026-10-13-m1-4-follow-up-subfolder-gap.md)

---

## What it is, in plain words

Claude Code reads a repo's `.claude/settings.json` only from the folder a session starts in. Open a session in `engine/` and none of this repo's hooks, deny rules or ask rules load. The permissions docs say so: "Hooks and other `.claude/settings.json` keys load from the current working directory's `.claude/` folder with no parent-directory fallback" (https://code.claude.com/docs/en/permissions).

Your own settings file, `~/.claude/settings.json`, loads in every session whatever folder it starts in. So two things go there:

1. **Deny rules** for env and key files, written so they hold in every folder on every drive.
2. **A guard** that refuses a session opened below the root of a repo that has its own `.claude/settings.json`. It is one script, registered on two events: `UserPromptSubmit` (your prompt is refused before Claude sees it, and you are told why) and `PreToolUse` (every tool call is refused).

A third thing goes with them: **two deny rules on the guard's own places**, `Edit(~/.claude/settings.json)` (the file that registers it) and `Edit(~/.claude/hooks/**)` (the copy that runs).

- What Claude Code already does there: `.claude`, the one in your home folder included, is a protected path. A write to it is prompted in the default and `acceptEdits` modes, goes to the classifier in auto mode, and is allowed in `bypassPermissions` mode (https://code.claude.com/docs/en/permission-modes#protected-paths).
- What the two rules add: the write is refused, not asked about.
- What they don't cover: a shell command that writes the file. And Claude Code saving a "don't ask again" rule to your settings is not an edit by Claude, so it is not refused (not tested).
- Side effect: you edit these two places yourself, by hand. Claude can't do it for you, even when you ask.

The script is `.claude/hooks/session-root-guard.mjs`. The lines to paste are in `.claude/user-settings.snippet.json`. Both are tested in this repo (`npm run test:hooks`). What runs on your machine is a **copy** of the script in `~/.claude/hooks/`, so a branch that edits the repo's file can't change the guard under you.

On Windows, `~/.claude` is `%USERPROFILE%\.claude`.

**On Will's machine it is installed** (2026-10-13), and every live check in the plan passed, on Claude Code 2.1.296 and 2.1.299. What to expect from it:

- In a session opened in a subfolder, a prompt is refused before Claude sees it ("UserPromptSubmit operation blocked by hook"), and a tool call is refused with the guard's message, which names the root to open.
- A read of an env or key file is denied with "File is in a directory that is denied". That is the tool's general wording: the rule follows the file pattern, and a plain file in the same folder reads fine.
- Matching files are also hidden from Claude's Glob and Grep, and an `@` mention of one is quietly not attached.
- `/cd` answers "/cd is turned off by the Cd rule in user settings". Claude Code's startup warning still says the `Cd` deny rule "matches no known tool". The rule works all the same.
- In a subfolder session, Claude may refuse on its own before calling any tool, because `CLAUDE.md` tells it to stop. That is not the guard. To see the guard work, tell Claude to call one tool.

## What it does not do

- **Another machine has none of this.** A second clone, a new laptop, a cloud session. There, only the CI check holds, and it covers changes, not reads.
- No test can read your own settings file. If a line goes missing, or the installed copy drifts from the repo's, nothing fails. Use "Check it is still in place" below.
- Launch flags you type yourself turn the hook off: `--safe-mode`, `--bare`, `--settings '{"disableAllHooks": true}'`, a `--setting-sources` list without `user`. The deny rules survive `--safe-mode`.
- A session opened **above** a repo root (in `Dev\`, say) is not below any root, so the guard passes it. The deny rules still hold there.
- A settings file in a subfolder (`engine/.claude/settings.json`) with `"disableAllHooks": true` switches the guard off for a session opened there. CI lists such a file once it is in a pull request.
- The guard judges the folder the session started in, as it is written. It does not follow Claude's `cd`, and it does not follow a junction, a symlink or a `subst` drive that points into a subfolder.
- **A stray `.git` in a subfolder makes that subfolder look like a repo root.** A folder or a file named `.git` in `engine/` and the guard passes a session opened there, though none of the repo's settings load. Git does not track a `.git` entry, so one can't arrive by commit or through a pull request. It can only be written on the machine.
- The deny rules cover Claude's file tools, `@` mentions and the file open in the editor. They do not stop a script that opens the file itself, or `grep -r` over the folder.
- The deny rules apply in every project on the machine. Any `.env.*` (so `.env.example` too), `*.pem`, `*.key`, `*.pfx` and `*.p12` becomes unreadable to Claude's file tools everywhere, and there is no way to carve one out.
- `"Cd"` in the deny list turns the `/cd` command off everywhere. `/cd engine` from a root session is a second way into a subfolder, and a hook can't see it.

## Install

Everything here is PowerShell or an editor, by hand. Claude never writes these files.

The install is in three stages, each followed by its checks, because each stage hides the next: once prompts are refused in a subfolder, you can no longer see the deny rule or the tool-call guard work there. The checks for each stage are in the plan, under "Live checks".

**0. Close every Claude Code session.** Settings reload while a session runs, so a half-pasted file would hit open sessions.

**1. Back up** (PowerShell):

```powershell
Copy-Item "$env:USERPROFILE\.claude\settings.json" "$env:USERPROFILE\.claude\settings.json.before-b12"
Get-FileHash "$env:USERPROFILE\.claude\settings.json", "$env:USERPROFILE\.claude\settings.json.before-b12"
```

The two hashes must match.

**2. Stage A, the deny rules.** Open `%USERPROFILE%\.claude\settings.json` in an editor. Paste the whole `"deny": [ ... ],` block from `.claude/user-settings.snippet.json` as the first entry inside `"permissions": {`. It ends with a comma because `"allow"` follows it.

After every change to the file, check it is still valid JSON (PowerShell):

```powershell
node -e "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')); console.log('valid JSON')" "$env:USERPROFILE\.claude\settings.json"
```

A settings file is strict JSON. A missing or extra comma makes Claude Code report a Settings Error at the next start.

In the same stage, go through the `"allow"` list in that file. An allow rule that runs any script (`Bash(node -e ' *)`, `Bash(python -)`) lets a script read an env file with no prompt, which no deny rule stops, and one such as `Bash(gh pr *)` pre-approves `gh pr merge` wherever the project's deny rule is not loaded. On Will's machine the list went from 33 rules to 4 (decision 6 in the plan).

**3. Stage B, the guard on tool calls.** Copy the script, and try it by hand before it is wired in (PowerShell):

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\.claude\hooks" | Out-Null
Copy-Item "C:\Users\iwill\Dev\ZTAI\.claude\hooks\session-root-guard.mjs" "$env:USERPROFILE\.claude\hooks\session-root-guard.mjs"
Get-FileHash "C:\Users\iwill\Dev\ZTAI\.claude\hooks\session-root-guard.mjs", "$env:USERPROFILE\.claude\hooks\session-root-guard.mjs"

$guard = "$env:USERPROFILE\.claude\hooks\session-root-guard.mjs"
$try = "const r=require('child_process').spawnSync(process.execPath,[process.argv[1]],{input:JSON.stringify({hook_event_name:'PreToolUse',cwd:process.argv[2]}),encoding:'utf8',env:{...process.env,CLAUDE_PROJECT_DIR:''}});console.log(r.stderr.trim()||'(no message)');console.log('exit code',r.status)"
node -e $try $guard "C:\Users\iwill\Dev\ZTAI\engine"
node -e $try $guard "C:\Users\iwill\Dev\ZTAI"
```

Expect: two equal hashes. Then, for `engine`, a line that starts `session-root-guard hook: blocked.` and `exit code 2`. Then, for the root, `(no message)` and `exit code 0`. **If you see anything else, stop: do not paste the hooks block.** A guard that can't run, once registered, blocks every session on the machine.

Why the by-hand try goes through `node` and not through a pipe: PowerShell can put a byte order mark in front of a string it pipes to a program. The guard reads that as input that is not valid JSON and refuses it, which is right, and tells you nothing about the folder. Claude Code itself never sends one.

Then paste the `"hooks": { ... }` block from the snippet as the first entry of the file, above `"permissions"`, **with only its `"PreToolUse"` part**. Add a comma after its closing brace. Check the JSON.

**4. Stage C, the guard on prompts.** Add the `"UserPromptSubmit"` part of the snippet's `"hooks"` block, above `"PreToolUse"`. Check the JSON. The `"hooks"` and `"deny"` parts of your file now match the snippet.

## Check it is still in place

- The installed copy is the repo's (PowerShell). The two hashes must match:

  ```powershell
  Get-FileHash "C:\Users\iwill\Dev\ZTAI\.claude\hooks\session-root-guard.mjs", "$env:USERPROFILE\.claude\hooks\session-root-guard.mjs"
  ```

- In a Claude Code session: `/hooks` lists the guard twice, from user settings. `/status` names "User settings" among the setting sources. `/permissions` shows the deny rules and where each comes from.
- The by-hand try from step 3 still gives `exit code 2` for a subfolder and `exit code 0` for the root.

After a pull request changes `session-root-guard.mjs`, copy it again (the `Copy-Item` line) and compare the hashes. After one changes the snippet, bring your settings file in line by hand.

## Undo

All in PowerShell. No Claude Code session is needed, so this works even when every session is blocked.

```powershell
Copy-Item "$env:USERPROFILE\.claude\settings.json.before-b12" "$env:USERPROFILE\.claude\settings.json" -Force
Remove-Item "$env:USERPROFILE\.claude\hooks\session-root-guard.mjs"
```

- Restoring the backup also brings back anything removed from the file since the backup, and drops any "don't ask again" rule saved to user settings after it.
- To undo one part only, delete that block by hand and check the JSON.
- **If every prompt is blocked** with `blocking because onFailure is "block"`: the installed script is missing, or `node` is not on `PATH`. Put the script back, fix `PATH`, or run the two lines above. Do not remove `onFailure`: a guard that fails open is no guard.

## A new machine

Nothing carries over. Clone the repo, set `git config core.hooksPath .githooks`, then follow "Install" from step 1. The path in the snippet names this machine's user folder (`C:/Users/iwill/...`): change it in your own settings file to the new user folder, with forward slashes. The path must be written out in full. There is no `~` and no variable in it, because Claude Code starts the hook without a shell.

## Official references

| Topic | URL |
|---|---|
| Claude Code: settings files and who they affect | https://code.claude.com/docs/en/settings |
| Claude Code: Read and Edit rules, and where a path starts | https://code.claude.com/docs/en/permissions#read-and-edit |
| Claude Code: which hook events can block | https://code.claude.com/docs/en/hooks#exit-code-2-behavior-per-event |
| Claude Code: block the action when a hook fails (`onFailure`) | https://code.claude.com/docs/en/hooks#block-the-action-when-a-hook-fails |
| Claude Code: workspace trust and hooks | https://code.claude.com/docs/en/hooks#workspace-trust |
