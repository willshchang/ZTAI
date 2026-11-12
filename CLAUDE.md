# ZTAI

ZTAI is a Zero Trust engine: every action, by a person or an agent, gets a verified identity, a policy decision and a record. ReQ is the first app built on it. Private repo, Mark 1, built milestone by milestone (M0 to M4).

| Part | Folder | What it is |
|---|---|---|
| Engine | `engine/` | TypeScript on Node 24, run directly (type stripping). Policy, record, executor. From M1 |
| App | `apps/req/` | ReQ, the Expo app. From M3 |
| Docs | `docs/` | Proposal (`ReQ_Proposal.md`), `THREAT_MODEL.md`, ADRs in `adr/`, plans in `plans/` |
| Intents | `intent/` | One intent per milestone or feature, written before its plan |
| Reviews | `docs/reviews/` | One review record per PR (`PR-<number>.md`), written by the reviewer chat and committed by Claude Code in the PR's fix commit, and `issue-registry.md`, every issue until it is closed |

## Commands

From the repo root:
- `node --test .claude/hooks/protect-paths.test.mjs`: checks for the path hook
- `node --test .claude/hooks/verifier-commands.test.mjs`: checks for the verifier's command hook
- `node --test .claude/hooks/hook-registration.test.mjs`: checks that both hooks are still registered (in `.claude/settings.json` and the verifier's frontmatter), and that `disableSkillShellExecution` is `true` in `.claude/settings.json`
- `npm run test:hooks`: the three hook tests above, plus five more files. CI runs this as one step
  - `.claude/hooks/session-root-guard.test.mjs`: the user-level guard that refuses a session opened below the repo root
  - `.claude/hooks/project-skills.test.mjs`: the project skills (only the four listed, frontmatter `name` and `description` only, no shell lines that run at load, `SKILL.md` alone in each skill folder, no skills or command files elsewhere in the repo)
  - `.githooks/git-hooks.test.mjs`: the git hooks (pre-push refuses a push to `main`; pre-commit refuses a commit on `main` and scans for secrets)
  - `.github/scripts/changed-files.test.mjs`: the CI check on the files a PR changes
  - `.github/scripts/ci-database.test.mjs`: the database in CI's `check` job
  - Some cases run on one system only and are reported as skipped on the other: on Windows 1 (file permissions), on Linux 6 (Windows path forms). CI is Linux, so the Windows path forms are proven only by running this on Windows
- `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`: install from the lock file, type check, lint, and the workspace tests. `npm test` needs no database
- `npm run db:roles`, `npm run db:migrate`, `npm run test:db`: create the two database roles and the group role the migrations grant the app's rights to (`ztai_app_group`, ADR 0010), run the migrations, and run the database tests. Run `db:roles` before `db:migrate`. They need the database running (`docker compose up -d`, Will's step) and `.env`. `test:db` fails, not skips, with no URL. Setup is in the README, "Local database"
- `npm run sweep`: the mutation sweep. It breaks one safety control at a time in a copy under `.sweep/` (gitignored) and checks that a test fails. Four suites: the engine, the git hooks together with the CI checks (`.githooks/` and `.github/`), the Claude Code hooks (`.claude/`), and the database (`engine/db/`, `engine/migrations/`, `engine/src/store/` and `engine/src/record/`, with their unit tests). The `db` suite needs the database running: without it the baseline fails and nothing is swept, so a full run needs it too. 901 entries since Workshop (#32), which added Q1 to Q29 (M1-7 (#29) added T1 to T136). The whole list last ran in M1-5 (#26) review round 1, at 608 entries and about 75 minutes on this machine (the Claude Code hook entries take 15 to 19 seconds each, and there are 158 of them, about 49 minutes of the total). It needs a clean working tree and prints the commit it swept and a time per entry; an entry that takes more than 3 times the baseline run is marked SLOW (reported, not a failure, and usually a catch for the wrong reason). Add ids to run a few (`-- X1 X2`) or `-- --markdown` for a PR table. One sweep at a time per repo. Not part of CI

## Verifying your work
- Run every command above that exists before saying a task is done, and paste the output.
- If a test fails, fix the code, not the test.
- For a larger change, run the `verifier` subagent. It checks the change against its plan and reports only. A hook limits its shell to the test commands and `git status`, `diff` and `log`, and sends the test commands to the repo root, so the verifier runs the root scripts whatever folder the session is in. Git commands are not sent to the root, so the hook makes the verifier write git paths from the root as `:/path`. The hook rewrites the command and approves nothing; the permission rules still decide.

## Conventions
- **Default deny.** Input that can't be read or checked is refused.
- **Mutation testing is the standard.** Every safety control gets a sweep: break it on purpose and confirm a test fails. The sweep is a list, `engine/sweep/mutations.ts`, for the engine and for both kinds of hooks: a new control adds its entries there in the same PR, and only a mutation caught by a fixed test counts (one that only a property test catches needs a fixed test).
- **Lightweight.** Few runtime dependencies, and each new one needs a stated reason in its PR. Policy stays in-memory and synchronous: no network or disk inside a decision. Safety checks run at test time rather than run time wherever possible. Measure before optimizing (timing arrives with tracing). Order of priority: security first, then correctness, then lightweight. Lightweight is a tie-breaker and never removes a security control.
- **A threat model row is Built only when a test fails if the control breaks.** Update the row in the PR that builds the control.
- **Every threat model row keeps one shape** ("How to read this" in `docs/THREAT_MODEL.md`). A live-check story goes to the review record of its PR, and the row's History links there. `engine/test/unit/threat-model-format.test.ts` checks it; a History link to a record not yet in `EXTRA_FILES` (`engine/sweep/judge.ts`) needs that file added, or the sweep's baseline fails.
- **Big decisions get an ADR** in `docs/adr/`.
- **Project skills** in `.claude/skills/` hold the rules that came back across reviews: `read-once`, `refuse-unreadable`, `test-proves-control`, `claims-match-proof`. They are advisory; each names its backstop. `.claude/hooks/project-skills.test.mjs` allows only these four, so adding a skill means changing the test. The bundled `/verify` and `/run-skill-generator` write a project skill into `.claude/skills/`, which the test refuses: don't run them in this repo.
- **Commit messages:** `feat:`, `fix:`, `docs:`, `chore:`, `test:`, `ci:`.
- **Naming.** Write a plan step and its GitHub number together: M1-4 (#9). A follow-up outside the plan is M1-3 follow-up (#8). PR titles start with the step (`M1-4: ...`). Use it in the handoff, PR titles, commit messages and plan files. Merged PRs and past commits keep the names they have.

## Workflow
- Start non-trivial work in plan mode. The accepted plan is committed as `docs/plans/<date>-<name>.md` before the code. If the build drifts, update the plan in the same PR.
- Small PRs, one change each, on a branch off an up-to-date `main`. Will merges.
- End every plan and every handoff with an Items section: each issue found, in the registry's fields, with a suggested grade and when (`docs/reviews/README.md`, section 4).

## Never
- Change a guard file (`.claude/`, `.githooks/`, `.github/`, `engine/migrations/`, `package.json`) with anything but the Edit tool, or the Write tool for a new file. The ask rules cover Claude's file tools only (the permissions docs: "`Edit` rules apply to all built-in tools that edit files"), so a shell command or a script that writes one of these files skips Will's prompt. `engine/package.json` has no ask rule, and it follows the same rule.
- Read or edit `.env`, `.env.*` or key files (`*.pem`, `*.key`, `*.pfx`, `*.p12`). Ask Will for a safe view instead (names only, values redacted).
- Run a command that prints `.env`'s values: `docker compose config`, `docker inspect`, `docker exec ... env`. Run gitleaks without `--redact`: `gitleaks dir .` reads `.env`, and a value it flags would print into this session. This is an instruction, not a control (threat row B3, Item #26 P-37).
- Change a migration that is on `main`. A mistake is fixed by a new migration (ADR 0004). The CI check fails on it.
- Edit lock files by hand (they change through `npm`), or anything inside `.git/`.
- Push to `main`, force push, merge a PR, skip git hooks with `--no-verify`, or change `core.hooksPath`.
- Commit secrets, keys, tokens or webhook URLs.
- Write a behaviour check's prompt or expected result into any file: the handoff, a plan, a review record or memory. A behaviour check (does Claude do something on its own, such as load a skill) only counts when the session can't read it in advance. A handoff says only "live checks pending".

The permission rules in `.claude/settings.json` match the command text and are not a security boundary (`git -C . push` slips past them). The git hooks in `.githooks/` are the real guard, and they only run in a clone where Will has set `core.hooksPath` to `.githooks`. The path hook covers Edit and Write only.

Both Claude Code hooks (`protect-paths` and the verifier's) are set to fail closed with `"onFailure": "block"` and a 30 second timeout: a hook that can't start, crashes, times out or prints output Claude Code can't read blocks the tool call. Older versions don't support it (requires v2.1.295 or later). If every Edit is blocked with "blocking because onFailure", the hook itself is broken (a moved file, or `node` missing from `PATH`): fix that, don't remove the setting.

Open Claude Code at the repo root, never in a subfolder such as `engine/`. If your session's folder is not the repo root, stop and tell Will. A session opened in a subfolder does not load `.claude/settings.json`, so the path hook, the deny rules and the ask rules are absent there (the permissions docs: "no parent-directory fallback"; seen on 2026-10-12, when a lock file was written with no block). The verifier fails closed in such a session; nothing else in the repo does. Threat row B12.

Two things stand behind that rule since M1-4 follow-up (#14). Neither replaces it.
- **On Will's machine,** his user settings refuse a session opened below the root of a repo that has its own `.claude/settings.json`, and deny reads and edits of env and key files in every folder. The script and the lines to paste live here (`.claude/hooks/session-root-guard.mjs`, `.claude/user-settings.snippet.json`); what runs is a copy in `~/.claude/hooks/`. Install, check and undo: `docs/user-level-guard.md`. Another machine has none of it.
- **In CI,** the `changes` job runs on every PR. A lock file changed with no `package.json` change in its own folder or below it fails the job, and so does a merged migration modified, deleted or renamed. Every guard file the PR touches is listed, in a warning per file and in the job summary, and the job stays green for that: the list says which files to read, not how they were changed. The CI list is wider than the list under "Never": `.claude/` at any depth, every `package.json`, and also `eslint.config.mjs`, `.gitignore` and `compose.yaml`, which have no ask rule.

## Review rules
- Never review code this session wrote. Review runs in a fresh session or a read-only reviewer subagent that reports only.
- Three passes, each finding tagged with its pass: **Bugs** (logic, edge cases, regressions), **Security** (secrets, injection, missing checks, least privilege), **Plan** (does the change match its plan in `docs/plans/`).
- Grade each issue **High** (a concrete exploit path, breaks behaviour, or makes a security claim wrong; fixed in the PR), **Low** or **Nit** (to the next fix day). The grade decides when, never whether.
- Report every nit; the registry holds them.
- Skip generated files and anything CI already checks.

## Things Claude gets wrong
- Restoring files with `git checkout --` during a mutation sweep wipes uncommitted work. Restore from the sweep's own backup copies.
- `graph` is a reserved word in Mermaid; never use it as a node id. Render every diagram before the PR.
- Writing `\u` escapes with any tool that writes files (Write, Edit, a bash heredoc) can turn them into the real characters, some of them hidden. Build such characters in code (`String.fromCharCode`), or write the file from code, and check the result. `engine/test/unit/source-ascii.test.ts` fails on any non-ASCII or control character in the engine's `.ts` files.
- TypeScript is pinned to `~6.0` because `typescript-eslint` does not support TypeScript 7 yet. Don't bump it, and don't copy TypeScript 7 settings from the lab repo.
- Committing without checking the branch. The working tree is shared with Will's own terminal, and it can be switched under a running session (it happened right after a merge: two commits landed on local `main`). Check `git branch --show-current` in the same command as every commit. The pre-commit hook now refuses a commit on `main`, but only in a clone where the hooks path is set, and it does not catch a commit on the wrong feature branch.
- A Bash rule such as `git commit * --no-verify*` does not match `git commit --no-verify`: the space before the flag is part of the rule. Check a new rule against the wildcard table in the permissions docs.
- Feeding a hook by hand through a pipe. PowerShell can put a byte order mark in front of a string it pipes to a program, and the Bash tool turns `\\` into `\`. Either way a hook that reads JSON from stdin gets input that is not valid JSON and refuses it, which says nothing about the case being tried. Start the hook from `node` with `spawnSync` and its `input` option (the lines are in `docs/user-level-guard.md`), or write the paths with forward slashes.
