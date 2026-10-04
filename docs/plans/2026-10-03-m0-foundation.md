# Plan: M0 foundation (repo, Claude Code setup, tooling, CI)

## Context

The proposal (B1) makes M0 "repo, CI and threat model". B9 says the threat model and the plan come before code, and that the rules (no push to main, no secrets in git, pinned actions) are enforced by tools because the repo is private on the free GitHub plan. M0 builds that foundation only. No engine or app code.

Today the repo holds `README.md` (one line) and an untracked `docs/ReQ_Proposal.md`. Nothing else exists. The source to adapt from is `WSHC-ZTAI-Lab` (hook, hook test, settings, threat model format, workflow style, Dependabot block).

Found on this machine: Node v24.21.0 (the current 24 LTS), npm 11.19.0, git 2.53, `gh` and Docker present, **gitleaks not installed**, `core.hooksPath` not set, `core.autocrlf=true`.

## PR split and order

Four small PRs, merged in this order. Each has its own branch off an up-to-date `main`.

| # | Branch | What | Why this position |
|---|---|---|---|
| **1 (first)** | `docs/m0-foundation` | Docs, plus `.gitignore` and `.gitattributes` | B9: the plan and threat model land before anything else. The two git files go here so no later file is committed with CRLF or by accident |
| 2 | `chore/claude-code-setup` | `CLAUDE.md`, `.claude/` | Guard rails in place before Claude writes tooling |
| 3 | `chore/tooling-skeleton` | Workspaces, skeleton, ESLint, git hooks, Node pin | CI needs these scripts to exist |
| 4 | `ci/checks-and-dependabot` | Workflow and Dependabot | Runs everything PRs 2 and 3 added |

PRs 1 to 3 have no CI yet. Each PR body carries the pasted output of its checks instead. PR 4 is the first with green checks.

Change from your grouping: `.gitignore` and `.gitattributes` move from tooling (3) to PR 1. Say if you want them back in PR 3.

## PR 1: docs

| File | Content |
|---|---|
| `.gitattributes` | `* text=auto eol=lf`, plus `binary` for images. First commit on the branch |
| `.gitignore` | `node_modules/`, `.env`, `.env.*`, key and cert files, `*.log`, `.npmrc`, Expo and build output, `.claude/settings.local.json`. No Terraform block |
| `docs/ReQ_Proposal.md` | Committed as is, with one edit: B9 says `plan.md`; change those mentions to `docs/plans/<date>-<name>.md` and add a change log line. Needed so the proposal and the repo agree |
| `docs/plans/2026-10-03-m0-foundation.md` | This plan |
| `docs/plans/README.md` | Three lines: naming rule, one plan per milestone or feature, committed before the code |
| `docs/THREAT_MODEL.md` | See below |
| `docs/adr/0001-repo-layout.md` | One private repo, npm workspaces, `engine/` and `apps/req/` (B7) |
| `docs/adr/0002-postgres.md` | Postgres, Docker locally, Azure-hosted later; append-only by database permission (B6, B7) |
| `docs/adr/0003-policy-in-plain-typescript.md` | Plain TypeScript, one file per request type; OPA or Cedar reviewed when rules outgrow it (B5) |
| `README.md` | Short: what ZTAI and ReQ are, links to the proposal, threat model, ADRs and plans |

**ADR format:** Michael Nygard's: Title, Status, Context, Decision, Consequences. Not a vendor standard; the reference is the ADR community site.

**Threat model:** same layout as the lab's file: header block, "How to read this", status key, "What we protect", threat tables with `# | Threat | OWASP | Where | Control | Status | Check it`, terms, official references. Three tables:
- **Approvals and the app**: the Mark 1 rows from B8.
- **Engine, record and executor**: the Mark 1 rows from B8.
- **Build pipeline**: the B9 rules (secrets in git, push to main, supply chain, Claude reading secrets, self-review).

The lab's status key has no word for "not built yet", so I add two: **Planned (M1, M2 or M3)** and **Later** (B8's Later and Mark 1.1 rows). Nothing is marked Built in PR 1. PRs 2 to 4 each flip their own build pipeline rows to Built with the check to run.

## PR 2: Claude Code setup

**`CLAUDE.md`** (under one page): what the repo is, commands, "verifying your work", conventions, workflow (plan in `docs/plans/`), never list, review rules (three passes, strict "Important", nit cap), things Claude gets wrong (seeded with the lab's Mermaid and `\u` heredoc entries, plus the TypeScript version note below).

**`.claude/settings.json`**, same shape as the lab's. Every command rule is written twice, once as `Bash(...)` and once as `PowerShell(...)`.

| List | Rules |
|---|---|
| deny | `Read` and `Edit` on `/**/.env` and `/**/.env.*`; `git push --force *`, `git push -f *`, `git push * main`, `gh pr merge *`, `git commit * --no-verify*`, `git push * --no-verify*`, `git config *core.hooksPath*` |
| ask | `git push *`; `Edit` on `/package.json`, `/.githooks/**`, `/.github/**`, `/.claude/**` |
| allow | `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test*`, `git status *`, `git diff *`, `git log *`, `git add *`, `git commit *`, `git switch *`, `gh pr create *`, `gh pr view *`, `gh pr checks *` |

Hooks block: `PreToolUse`, matcher `Edit|Write`, exec form (`"command": "node"`, `"args": ["${CLAUDE_PROJECT_DIR}/.claude/hooks/protect-paths.mjs"]`), timeout 10. No `PostToolUse` Terraform hook.

Two honest limits, both stated in the docs and noted in `CLAUDE.md`: command rules match the text Claude writes and are not a security boundary (`git -C . push` slips past), so the git pre-push hook is the real guard. Lock files are protected from `Edit` and `Write` only; `npm install` still updates them, which is the intent.

**`.claude/hooks/protect-paths.mjs`**, adapted from the lab. Kept as is: `normalise()`, `isAbsolute()`, `oddSegment()`, fail-closed input handling, exit 2 with the `protect-paths hook:` prefix. Changed:
- `protectedName()`: `.env`, `.env.*`, and lock files (`package-lock.json`, `npm-shrinkwrap.json`, `yarn.lock`, `pnpm-lock.yaml`, `bun.lock`, `bun.lockb`). Terraform names removed.
- New segment check: any path with a `.git` folder segment is blocked, in or out of the repo. `.gitignore`, `.gitattributes`, `.github/` and `.githooks/` stay allowed.
- `protectedInRepo()`: emptied of the lab's `data`, traces and tenant rules. Kept as the place for "applied migrations" in M1.

**`.claude/hooks/protect-paths.test.mjs`**, adapted. Same harness (spawns the real hook with stdin JSON). Groups rewritten for the new rules, keeping every Windows path form the lab tests (backslashes, drive paths, mixed case, `\\?\`, trailing dot and space, NTFS streams, 8.3 names, dot segments, Git Bash `/c/`, POSIX root, fail-closed input). New near-miss cases: `.gitignore`, `.github/workflows/ci.yml`, `.githooks/pre-push`, `package.json`, `lockfile.md`, `.envrc`.

**`.claude/agents/verifier.md`**: frontmatter `name`, `description`, `tools: Read, Grep, Glob, Bash, PowerShell`. Body: run the verification commands, compare the change with its plan in `docs/plans/`, report pass or fail per item with output, fix nothing. Read-only here means no `Edit` or `Write` tool; it needs a shell to run the checks, as B9 describes.

## PR 3: tooling skeleton

| File | Content |
|---|---|
| `package.json` (root) | `private`, `"type": "module"`, `workspaces: ["engine", "apps/*"]`, `devEngines.runtime` = node `>=24.21.0 <25` with `onFail: "error"`, scripts `typecheck`, `lint`, `test`, `test:hooks`. Dev dependencies: `typescript`, `eslint`, `@eslint/js`, `typescript-eslint`, `@types/node` `^24` |
| `package-lock.json` | Generated by `npm install` |
| `tsconfig.json` | The lab's options (`nodenext`, `strict`, `noUncheckedIndexedAccess`, `noEmit`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `allowImportingTsExtensions`) |
| `eslint.config.mjs` | Flat config from the typescript-eslint quickstart: `defineConfig`, `js.configs.recommended`, `tseslint.configs.recommended`. Not type-aware yet |
| `engine/package.json`, `engine/src/index.ts`, `engine/test/smoke.test.ts` | One exported constant and one `node:test` case that imports it. Proves type stripping, imports, the runner and typecheck work end to end |
| `apps/req/package.json`, `apps/req/README.md` | Placeholder only. Expo is created in M3 |
| `.githooks/pre-push` | POSIX `sh`. Reads the stdin lines git sends and exits 1 if any remote ref is `refs/heads/main` |
| `.githooks/pre-commit` | POSIX `sh`. Runs `gitleaks git --pre-commit --redact --staged --verbose`. It looks for `gitleaks` on `PATH` first, then at exactly `$LOCALAPPDATA/Microsoft/WinGet/Links/gitleaks.exe` (where winget puts it). If neither exists it fails with the install command, it does not skip |
| `.githooks/git-hooks.test.mjs` | A `node:test` file that runs both git hooks through `sh` and checks their exit codes. Part of `npm run test:hooks`, with its own mutation sweep |

**Node pin:** one source of truth, `devEngines.runtime` in the root `package.json`, as the range `>=24.21.0 <25`: any Node 24 from the version this was built on, never Node 25. npm checks it before `install`, `ci` and `run` and stops on a mismatch; CI reads the same field through `node-version-file: package.json`. No `.nvmrc` to drift.

**TypeScript version:** `typescript-eslint` 8.71 supports TypeScript `>=4.8.4 <6.1.0`. TypeScript 7 (what the lab uses) is outside that, so M0 pins `typescript` to `~6.0`. Open point for you: Dependabot will offer the TypeScript 7 major and `npm ci` will fail on it. I can add a second `ignore` for it next to `@types/node`, or leave the red PR as the signal. Default: leave it out, since you asked for one ignore. **Settled in PR 4:** majors and minors are ignored, see the drift notes.

Both git hooks get the executable bit in the index (`git update-index --chmod=+x`) so they also run on Linux and macOS.

## PR 4: CI and Dependabot

**`.github/workflows/ci.yml`**: triggers `pull_request` and `push` to `main`. Top-level `permissions: contents: read`. `concurrency` cancels older runs. Two jobs, each `ubuntu-latest` with `timeout-minutes`.

| Job | Steps |
|---|---|
| `check` (10 min) | checkout (`persist-credentials: false`), setup-node with `node-version-file: package.json` and `cache: npm`, `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:hooks` |
| `secrets` (5 min) | checkout with `fetch-depth: 0` and `persist-credentials: false`, download gitleaks 8.30.1 `linux_x64`, check its SHA-256 against a hash written in the workflow, run `gitleaks git --redact --no-banner` |

`npm run test:hooks` is one step that runs all four hook test files: `protect-paths`, `verifier-commands`, `hook-registration` and `.githooks/git-hooks.test.mjs`. CI and the laptop run the same script, so the two can't drift apart.

The gitleaks hash is written into the workflow, not downloaded at run time. A hash fetched from the same place as the binary proves nothing if that place is changed. The value comes from the release's own checksum file, read once when the version is set.

Pins, checked on 2026-10-03 and again on 2026-10-04 with `gh api` against each action's own repo:
- `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1` (v7.0.1)
- `actions/setup-node@820762786026740c76f36085b0efc47a31fe5020` (v7.0.0)

**`.claude/hooks/hook-registration.test.mjs`** (new in PR 4): a `node:test` file that reads the two places the hooks are wired and fails if either registration is missing. It checks that `.claude/settings.json` has a `PreToolUse` entry with matcher `Edit|Write` that runs `protect-paths.mjs`, and that the frontmatter of `.claude/agents/verifier.md` has a `PreToolUse` entry with matcher `Bash|PowerShell` that runs `verifier-commands.mjs`. For each it checks the type (`command`), the command (`node`) and the exact script path, and that the script file exists. A file it can't read or parse is a failure, not a skip. Reason: the hook tests spawn the hooks directly, so they stay green if a registration is deleted and the hook never runs.

The frontmatter is read by a small strict line reader in the test, with no YAML package. Frontmatter that is valid YAML but laid out differently fails the test. That is the safe direction: the test is then updated on purpose, with the layout change in the same PR.

**The verifier's allowed list** (Will's note, 2026-10-04): add `node --test .claude/hooks/hook-registration.test.mjs` to the verifier's allowed list as an exact command, the same way the two existing hook test commands are allowed. That takes five edits:
- `verifier-commands.mjs`: an exact-line check for the command, and an entry in the `ALLOWED` message list.
- `verifier-commands.test.mjs`: the exact command passes; near misses (an extra argument, a `./` prefix, a second file, another file name) are blocked.
- `.claude/settings.json`: matching `Bash` and `PowerShell` allow rules.
- `.claude/agents/verifier.md`: the command is added to the list of checks it runs and to the list its Rules section names.
- `CLAUDE.md` and the `test:hooks` script: the command is listed and run with the other hook tests.

**gitleaks in CI is the release binary, not `gitleaks-action`.** The action is under a proprietary licence since v2 and needs `GITHUB_TOKEN`; the binary is MIT, needs no token, and is pinned by version and checksum. Cost: Dependabot can't bump it, so the version is raised by hand (noted in a comment).

**`.github/dependabot.yml`**: `github-actions` at `/` weekly; `npm` at `/` weekly (root covers workspaces) with two ignores, each with a comment that says why and when to lift it:
- `@types/node`: majors ignored, since it tracks the Node major we run (24). Minor and patch still come.
- `typescript`: majors and minors ignored, patch still comes. `typescript-eslint` 8.71 supports TypeScript `>=4.8.4 <6.1.0`, so both 7.x and 6.1 are outside it. Lifted by hand when `typescript-eslint` widens its range.

## What you install or run by hand

| When | Step |
|---|---|
| Before PR 1 | `winget install Gitleaks.Gitleaks` (8.30.1 is in winget), then open a new terminal and run `gitleaks version` |
| Before PR 1 is pushed | `gitleaks dir docs/` once, since the pre-commit hook does not exist until PR 3 |
| After PR 3 merges | `git config core.hooksPath .githooks` in this clone. It is local config, so it is needed again in every new clone. Claude is denied from running it |
| After PR 3 merges | Check it took: `git config --get core.hooksPath` prints `.githooks` |
| After PR 4 merges | GitHub repo Settings: confirm Dependabot alerts and security updates are on; Insights, Dependency graph, Dependabot shows no config error |
| Each PR | You merge. I show the exact steps and commands first |

No API keys or `.env` are needed in M0.

## Verification

- **PR 1:** render the Mermaid-free docs in preview; every link resolves; `gitleaks dir docs/` clean.
- **PR 2:** `node --test .claude/hooks/protect-paths.test.mjs` all green, output pasted. A mutation sweep on the hook: break each rule in turn (env, each lock file, `.git/`, odd segments, fail-closed) and confirm a test fails, restoring from backup copies, not `git checkout`. Live check: ask Claude to edit `.env` and `package-lock.json` and confirm both are blocked.
- **PR 3:** `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:hooks` all pass, output pasted. A mutation sweep on both git hooks: break each rule in turn and confirm a test in `git-hooks.test.mjs` fails, restoring from backup copies. Pre-push: pipe a `refs/heads/main` line into `.githooks/pre-push` and get exit 1; a feature branch line gets exit 0. Pre-commit: stage a file with a fake key pattern and confirm the commit is refused, then remove it.
- **PR 4:** the PR's own run is green on both jobs. Confirm the `secrets` job fails when the expected checksum is changed (tested on the branch, then reverted). Mutation sweep on the registration test: remove each hook registration in turn (the `settings.json` entry, the `verifier.md` frontmatter entry), change each matcher and each script path, and confirm the test fails each time, restoring from backup copies. Mutation sweep on the new allowed command in `verifier-commands.mjs`: remove the line, and loosen it to a prefix match, and confirm a test fails each time.
- **Review:** not by this session. You run the review in a fresh session, or I use a read-only reviewer subagent if you say so (one agent, one light run per PR). I fix what it reports.

## Not in M0

Format and lint after each edit hook, the test-file lock hook, the applied-migrations rule, skills, `REVIEW.md`, mutation tooling in CI, Docker and Postgres setup, Expo, any engine code. All arrive with the milestone that needs them.

## Official docs checked

| Config | Source |
|---|---|
| Hook entry shape (`command`, `args`, `timeout`), PreToolUse input, exit 2 | https://code.claude.com/docs/en/hooks |
| Permission rules: deny, ask, allow order; `Bash` and `PowerShell` rules; `/path` anchor; `Edit` covers `Write` | https://code.claude.com/docs/en/permissions |
| Subagent frontmatter (`name`, `description`, `tools`) | https://code.claude.com/docs/en/sub-agents |
| Workflow `permissions`, `concurrency`, triggers | https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax |
| SHA pinning, read-only token | https://docs.github.com/en/actions/reference/security/secure-use |
| `node-version-file` (reads `devEngines`) | https://github.com/actions/setup-node |
| Dependabot `ignore`, `update-types`, workspaces at `/` | https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference |
| `devEngines`, `workspaces`, `private` | https://docs.npmjs.com/cli/v11/configuring-npm/package-json and https://docs.npmjs.com/cli/v11/using-npm/workspaces |
| Type stripping and the tsconfig options | https://nodejs.org/api/typescript.html |
| `node --test` by path, exit code | https://nodejs.org/api/test.html |
| ESLint flat config with TypeScript | https://typescript-eslint.io/getting-started/ |
| pre-push stdin format, pre-commit, hooks directory | https://git-scm.com/docs/githooks |
| `core.hooksPath` | https://git-scm.com/docs/git-config |
| `text=auto eol=lf`, `binary` | https://git-scm.com/docs/gitattributes |
| gitleaks commands and flags | https://github.com/gitleaks/gitleaks |
| ADR format | https://adr.github.io/ |

**Not verified, said plainly:**
- The docs pages were read through a summarising fetch, so wording in PRs will say "per the docs" with the link, not quote.
- The workflow syntax fetch did not return the `timeout-minutes` section. The key is in use in the lab's workflow; I will confirm it on the docs page before PR 4. **Settled in PR 4:** confirmed, see the drift notes.
- `--pre-commit` and `--staged` come from gitleaks' own `.pre-commit-hooks.yaml`, not its README. I will confirm with `gitleaks git --help` once it is installed.
- Whether a subagent's `tools` list accepts `PowerShell` by that name: the hooks docs use it as a tool name, the subagent page does not list tool names. Checked in PR 2 by running the verifier once.
- Per the lab's earlier finding, `update-types` in a Dependabot `ignore` affects version updates only, so a security update could still open an `@types/node` major PR.

## Drift from the plan

Recorded here as the build goes, per `docs/plans/README.md`.

- **PR 1:** added `docs/adr/README.md` (format and index of the ADRs). Added threat model row E8 ("a model decides instead of the policy"), taken from proposal A4 principle 1; it is not a row in B8.
- **PR 2:** deny rules. The plan's `git commit * --no-verify*` and `git push * --no-verify*` do not match the flag when it comes first (`git commit --no-verify`), because the space before the flag is part of the rule. Added `git commit --no-verify*`, `git push --no-verify*` and `git commit -n *` (the short flag). Added `git push *:main`, since `git push * main` does not match `git push origin HEAD:main`.
- **PR 2:** the hook blocks any path with a `.git` segment, including a file named `.git` (the pointer file a worktree or submodule uses), not only a folder.
- **PR 2:** `protectedInRepo()` is kept as a loop over an empty `IN_REPO` list, so the M1 migrations rule is one line to add.
- **PR 2:** the hook's block message now says what to do per kind (env file: ask for a safe view; lock file: use the package manager; `.git`: use git commands).
- **PR 2:** threat model rows. B4 is Built. B3 is Partial, not Built: no test fails if a Read deny rule is removed. B2 is Partial until the pre-push hook lands in PR 3.
- **PR 2:** the open point on `PowerShell` in a subagent's `tools` list is settled by the docs: the sub-agents page lists it as a tool name. The verifier run itself needs a new session, because Claude Code only watches an `agents` folder that existed when the session started.
- **PR 2, after review:** the plan called the verifier read-only because it has no `Edit` or `Write` tool. The review found that it still inherits the project's allow rules (`git add`, `commit`, `switch`), so read-only was only an instruction. Added `.claude/hooks/verifier-commands.mjs`, a default-deny `PreToolUse` hook on `Bash|PowerShell` set in the frontmatter of `verifier.md`, with `verifier-commands.test.mjs`, a mutation sweep and threat model row B10. It allows `node --test .claude/hooks/protect-paths.test.mjs`, `node --test .claude/hooks/verifier-commands.test.mjs` (added on Will's call after the fix, so the verifier can run the test for its own guard), `npm test`, `npm run typecheck`, `npm run lint`, `npm run test*`, `git status`, `git diff` and `git log`. Beyond the review's list, it also refuses git arguments that write a file (`--output`), run a program (`--ext-diff`, `--textconv`), read outside the repo (`--no-index`, absolute, drive, `~` and `..` paths) or name an env or key file, because `git diff` with a path outside the repo reads plain files. PR 4's `check` job runs the new test file too.
- **PR 2, after review:** added `Read` and `Edit` deny rules for `*.pem`, `*.key`, `*.pfx` and `*.p12`, to match `.gitignore`. Added allow rules for the two hook test commands.
- **PR 2:** `CLAUDE.md` "Things Claude gets wrong" has two entries beyond the three the plan seeds it with: restoring files with `git checkout --` during a mutation sweep wipes uncommitted work, and the space before a flag is part of a Bash rule. Both came out of building this PR.
- **PR 2, after the verifier run (2026-10-04):** the verifier ran in a fresh session and found no failures. Its `verifier-commands` hook fired live on the Bash tool and blocked `git add .`; the PowerShell tool was not exercised live, so B10 stays Partial. The run also showed that no test fails if a hook registration is removed (the `PreToolUse` entry in `.claude/settings.json` for `protect-paths`, or the frontmatter entry in `verifier.md` for `verifier-commands`), since the hook tests spawn the hooks directly. Added to PR 4: `.claude/hooks/hook-registration.test.mjs`, run in the `check` job, with its own mutation sweep.
- **PR 3, agreed before the build (2026-10-04):** `devEngines.runtime` is the range `>=24.21.0 <25`, not the exact `24.21.0`, so a Node 24 patch update does not stop npm. The npm `package.json` page lists the `version` field but does not say it takes a range. Two other sources do: the devEngines proposal says the syntax matches `engines.node`, and npm's own check (`npm-install-checks`, `lib/dev-engines.js`) uses semver `satisfies` when the value is a valid range. Tested on npm 11.19.0: a range that matches runs, a range that does not match stops with `EBADDEVENGINES`.
- **PR 3, agreed before the build:** the pre-commit hook has a fallback. It uses `gitleaks` from `PATH` first, then exactly `$LOCALAPPDATA/Microsoft/WinGet/Links/gitleaks.exe`, and fails if neither exists. Reason: winget's Links folder has not always been on the `PATH` a Claude Code session sees, and a hook that can't find gitleaks would refuse every commit.
- **PR 3, agreed before the build:** added `.githooks/git-hooks.test.mjs`, wired into `test:hooks`, with a mutation sweep. The plan checked the two git hooks by hand only, so no test failed if one broke, and B1 and B2 could not move to Built. How the test reaches `sh`: on this machine `sh` is not on the `PATH` that `node` gets from PowerShell (spawn fails with `ENOENT`), only inside Git Bash. So on Windows the test asks git where it lives (`git --exec-path`) and runs the `usr/bin/sh.exe` that ships with Git for Windows, the same shell git uses for hooks. Elsewhere it runs `/bin/sh`.
- **PR 3, agreed before the build:** Will's note for PR 4 (the verifier may run the registration test as an exact command) is written into the PR 4 section.
- **PR 3:** one more dev dependency, `globals`. ESLint's flat config lints the `.mjs` hook files too (dot folders are not skipped), and without Node's globals every `process` and `URL` in them is a `no-undef` error. The config sets `globals.node` for `**/*.mjs` only, as the ESLint docs describe.
- **PR 3:** lint found two `no-useless-escape` errors in `verifier-commands.mjs` (`\/` inside a character class). Changed to `/` in both regular expressions. The meaning is the same and the hook's 29 tests still pass.
- **PR 3:** the pre-push hook also refuses a ref line with fewer than four fields (default deny), and handles a last line with no newline. The plan only said "exits 1 if any remote ref is `refs/heads/main`".
- **PR 3:** `git-hooks.test.mjs` also checks that both hooks are mode `100755` in the git index and have no carriage returns, since git skips a hook that is not executable on Linux and macOS, and a CRLF first line breaks `sh`. The pre-commit cases use a stand-in gitleaks in a temp folder, so they run without gitleaks installed (CI's `check` job has none).
- **PR 3:** mutation sweep on the git hooks: 21 changes, 20 caught. The one that survives: removing the "is `LOCALAPPDATA` set" guard in pre-commit. Without the guard an unset variable makes the hook look at `/Microsoft/WinGet/Links/gitleaks.exe` at the drive root, and a test can't put a file there. The guard stays; it is not covered by a test.
- **PR 3:** the open point on gitleaks flags is settled. `gitleaks git --help` (8.30.1) lists `--pre-commit` and `--staged`. Checked for real in a throwaway repo: a staged fake token is refused from `PATH` and from the winget path, a clean file passes, and a missing gitleaks is refused.
- **PR 3:** `typescript-eslint` 8.71.0 still declares `typescript >=4.8.4 <6.1.0` (checked with `npm view`), so `typescript` stays at `~6.0`. Installed: `eslint` 10, `@eslint/js` 10, `@types/node` 24.
- **PR 3:** threat model rows. B2 is Built for the pre-push hook, with the `core.hooksPath` step Manual. B1 stays Partial until the CI secrets job lands in PR 4.
- **PR 4, agreed before the build (2026-10-04):** the `check` job runs the hook tests as one `npm run test:hooks` step, not as separate `node --test` lines. Will's call. The PR 4 section is updated to match.
- **PR 4, agreed before the build:** the TypeScript open point from the PR 3 section is settled. Dependabot ignores `typescript` majors and minors, and patch updates still come. Will's call. The plan's default was no ignore, and the first proposal was majors only; minors are added because `typescript-eslint` stops at `<6.1.0` and the `~6.0` pin does not stop Dependabot from offering 6.1.
- **PR 4, agreed before the build:** the verifier's allowed list takes five edits, not four. `.claude/agents/verifier.md` names its allowed commands in two places, and both need the new command.
- **PR 4, agreed before the build:** threat model row B5 moves to Partial, not Built. No test fails if an action pin is swapped for a tag or `contents: read` is removed. A workflow test is a follow-up PR, after M0's four.
- **PR 4:** the open points under "Not verified" are settled. `timeout-minutes` on a job is on the workflow syntax page (default 360), read from the docs source because the page is too long for the fetch. `node-version-file` reads `devEngines.runtime` from `package.json` and accepts a range: checked by Will against the setup-node advanced usage docs. Both action SHAs match their tags and are still the latest releases. The gitleaks 8.30.1 `linux_x64` hash is taken from the release's checksum file.
- **PR 4:** the registration test also fails if `disableAllHooks` is on in `.claude/settings.json`, since that setting turns the hook off with the registration still in place. It also has two tests of its own reader: the frontmatter reader refuses lines it does not know, and the registration check fails on a missing or changed entry.
- **PR 4:** mutation sweep, 43 changes, 43 caught. 17 on the `settings.json` registration, 17 on the `verifier.md` frontmatter, 4 with a file missing (each hook file, `settings.json`, `verifier.md`), 5 on the new allowed command in `verifier-commands.mjs` (removed, and loosened to a prefix, suffix, name and folder match). Files were restored from backup copies and compared byte for byte.
- **PR 4:** the `secrets` job keeps the gitleaks version and hash in two `env` values at the top of the job, so a version bump is two lines in one place.
- **PR 4:** threat model rows. B1 is Built for the pre-commit hook and Partial for the CI `secrets` job, which has no test of its own; the PR 3 note said B1 would be Built once the job landed, but that would hold it to a looser rule than B5. Found by the verifier run. B2, B4 and B10 now say their tests run in CI; B4 and B10 name the registration test. B10 stays Partial (PowerShell not exercised live). B5 is Partial, as agreed.
- **PR 4, after the first runs (2026-10-04):** the first run was green on both jobs. On Linux it resolved `>=24.21.0 <25` to Node 24.21.0 and passed all 91 hook tests, the first time `git-hooks.test.mjs` ran outside Windows. The wrong-hash check is done: with one character of the gitleaks hash changed, the `secrets` job failed at the checksum step (`sha256sum: WARNING: 1 computed checksum did NOT match`) and gitleaks never ran. The change was reverted with a revert commit, so both commits stay in the branch history.
