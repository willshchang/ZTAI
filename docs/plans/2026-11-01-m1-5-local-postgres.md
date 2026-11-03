# Plan: M1-5 (#26), local Postgres

Accepted by Will on 2026-11-01, with options 1A, 2A, 3A and 4A and the changes listed under "Changes at acceptance". The review chat read it first.

- PR title: `M1-5 (#26): local Postgres` (if GitHub gives another number, the title and this plan follow it; commits keep theirs)
- Branch: `chore/local-postgres`, off `main` at `aca402f`.
- Intent: `intent/m1-database.md`, Feature M1-5 only. Nothing from M1-6 or M1-7: no tables, no `withTransaction`, no lifecycle, no record.
- Modules: Store (Postgres); Intent and plans; Guards; CI; Mutation sweep; Repo layout and ADRs.
- Effort: High (the intent's constraint).

## Context

The engine has no database. M1-6 and M1-7 put the record and the lifecycle rules in Postgres, and every one of their scenarios runs as a test against a real database under the app role. M1-5 builds the ground for that: a local Postgres on this machine only, migrations that run in order and never change once merged, two database roles created without printing a secret, database tests that can't skip, and the same database in CI.

## Found while planning

Things the brief, the M1 plan or the ADRs don't say. Each has a source.

1. **`npm test` would run the database tests.** `engine/package.json` runs `test/**/*.test.ts`, which reaches `engine/test/db/`. So does the sweep's engine suite (`engine/sweep/judge.ts`, `testArgs`). Unless both are narrowed, `npm test` needs a database, and with no database the sweep stops with "Nothing was swept". The M1 plan says `npm test` stays database-free, but nothing made that true.
2. **The tool's command line does the opposite of ADR 0004.** In 9.0.0 the `node-pg-migrate` binary sets `single-transaction` to `default: true` ("Combines all pending migrations into a single database transaction", `bin/node-pg-migrate.js` lines 174 to 178). The intent and the ADR both want one transaction per migration. The `runner()` function only joins them when `options.singleTransaction` is truthy (`dist/legacy/runner.js` line 152). So `db:migrate` calls `runner()` with `singleTransaction: false` written out, with a test and a sweep entry.
3. **The tool's docs site now describes 10.0.0-alpha.7, not 9.0.0.** The 9.0.0 package source, read through unpkg, is the source for the facts above. Read, not run; the spike runs them.
4. **The plain `.sql` format is there in 9.0.0.** `dist/legacy/sqlMigration.js`: with no `-- Down Migration` section, `down` is `false`. ADR 0004 listed this as not verified.
5. **The image makes the owner a superuser if we do what the M1 plan says.** The image docs: "The default superuser is defined by the `POSTGRES_USER` environment variable." The M1 plan's four variables have no owner password, so `ztai_owner` would have to be that user. The Postgres docs: "A database superuser bypasses all permission checks".
6. **The new CI rule can't run on this PR.** The `changes` job runs the base branch's copy of `changed-files.mjs`, so this PR is judged by the old copy. The rule first runs on the next PR. Proof in this PR is the test file running the real script against real repos, and a live check after the merge (L-3).
7. **`gitleaks dir .` will become a way to read `.env`.** `POSTGRES_PASSWORD=` with a hex value, sent through `gitleaks stdin` on 8.30.1, was flagged. So once `.env` holds such a value, the routine scan can go red, and without `--redact` gitleaks prints the value it found, into Claude's context. The source of `gitleaks dir` (`sources/files.go`, v8.30.1) has no gitignore handling; the dummy test settles whether it reads the file.
8. **gitleaks doesn't flag a password inside a Postgres URL.** On 8.30.1: `DATABASE_URL=postgres://ztai_owner:<32 hex>@127.0.0.1:5432/ztai` gave "no leaks found", and the v8.30.1 config has no Postgres rule. So a real connection string committed by mistake passes the pre-commit hook and the CI job (P-36).
9. **Docker prints passwords.** `docker compose config` "resolves variables in the Compose file" (Docker docs), so it prints the value from `.env`. `docker inspect` and `docker exec ... env` show the container's environment (reasoned, not run). Bash can run all of them with no deny rule. B3 names them, and `CLAUDE.md` gets a rule (P-37).
10. **`Edit(/package.json)` doesn't cover `engine/package.json`.** The permissions docs: a `/path` rule is relative to the settings source and matches only at its anchored location. This PR changes `engine/package.json`, and it decides what `npm test` and `test:db` run. The Edit tool is used as the rule says, but no prompt appears for that file (reasoned from the docs, not tested). Will reads it in the diff, and CI lists it (P-34).
11. **A `compose.override.yaml` would change the port binding quietly.** Docker docs: with no `-f`, "Compose searches the working directory and its parent directories for a `compose.yaml` and a `compose.override.yaml` file." A test fails if one is in the repo. It can't see one in a parent folder.
12. **The intent's constraint is wider than the brief's threat list.** "Every control lands with its sweep entries and its threat row in the same PR." The loopback binding, the no-secret output and the can't-skip guard are controls too (decision 3).
13. **Docker Desktop was not running** on 2026-10-31 and 2026-11-01. Installed: Docker 29.8.2, Compose v5.5.1. Nothing listens on port 5432 (`netstat`).

## Decisions taken

| # | Question | Will's answer |
|---|---|---|
| 1 | Is `ztai_owner` a superuser? | **A. No.** The image's `postgres` superuser is used by `db:roles` and the test harness only, and the engine never connects with it. `db:roles` creates `ztai_owner` and `ztai_app`, neither a superuser, and makes `ztai_owner` the database's owner. A test fails if either gains `SUPERUSER`, `CREATEDB`, `CREATEROLE` or `BYPASSRLS` |
| 2 | Migration file format? | **A. Plain `.sql`**, named `0001_name.sql`, with no Down section. A short ADR 0009; ADR 0004's status becomes "Superseded in part by 0009" |
| 3 | Threat rows beyond the brief's list? | **A. Add them.** New row B16, and one line each in B13, B1 and B5 |
| 4 | What counts as a clean `gitleaks dir .` in this PR's push, if it reads `.env`? | **A.** The same two scans, with `--redact` added. A finding whose file is `.env` is reported in the PR body by path and rule only, and doesn't stop the push. Any other finding stops it. Fix day 2 changes the routine |

## Changes at acceptance

1. Items are numbered from P-33; `#24 P-32` already exists. The Docker Item Will called P-36 in his message is P-37 here.
2. Each script reads only the variable it needs. A unit test fails if `db:migrate` reads `ADMIN_DATABASE_URL`; only `db:roles` and the test harness may.
3. The dummy gitleaks test runs right after the spike, before Will creates `.env`.
4. The spike's container and scratch files are removed, and the handoff says so.
5. Docker commands that print values stay a `CLAUDE.md` rule for now (P-37).
6. Every handoff starts with "In plain words": a few lines on what changed, what it protects, and what Will needs to do or decide.

## Versions, checked against official pages on 2026-10-31

| Thing | Choice | What the page says | Source |
|---|---|---|---|
| `pg` | `^8.23.1`, dependency of `engine` | npm: 8.23.1, MIT, `node >= 16`. `escapeLiteral` is in its utilities docs. Reason for a runtime dependency: ADR 0005 | https://www.npmjs.com/package/pg , https://node-postgres.com/apis/utilities |
| `@types/pg` | `^8.23.1`, dev | npm: 8.23.1, MIT | https://www.npmjs.com/package/@types/pg |
| `node-pg-migrate` | `^9.0.0`, dev | npm: 9.0.0, MIT, ESM (`"type": "module"`), `node >=20.11.0`, peers `pg >=4.3.0 <9.0.0` and `@types/pg >=6.0.0 <9.0.0`. Pulls in `glob`, `jiti` and `yargs` | https://www.npmjs.com/package/node-pg-migrate |
| Postgres image | `postgres:18.6@sha256:3a4264520e121176619f54ff867d12774bc81e95e7b84db58d63bccdb6144b81` | Versioning page: 18 is the newest listed, current minor 18.6, supported to November 14, 2030. Docker Hub: tag 18.6 has this digest, updated 2026-10-31. Volume at `/var/lib/postgresql` from 18 | https://www.postgresql.org/support/versioning/ , https://hub.docker.com/_/postgres |
| Postgres 19 | Not used | Front page: "PostgreSQL 19 RC 1 Released!" (October 15, 2026). Docker Hub has `19rc1` and no `19`. The roadmap lists the next minor release as November 12, 2026 | https://www.postgresql.org/ , https://www.postgresql.org/developer/roadmap/ |
| `--env-file-if-exists` | Used | Node docs: "v24.10.0, v22.21.0: The `--env-file-if-exists` flag is no longer experimental", and "an error is not thrown if the file does not exist". Environment beats file. "Any text after a `#` is treated as a comment" | https://nodejs.org/api/cli.html |

The pin by digest matches B5's pinning of actions. The digest moves when the image is rebuilt, so it is rechecked at the build. The image stays raised by hand, like gitleaks, because the two lines must move together (P-38).

**Not verified when this was accepted, said plainly:**

- Anything about `node-pg-migrate` beyond reading its source. The spike runs it.
- Whether `gitleaks dir .` reads a gitignored file. The dummy test settles it.
- Whether a service container's `ports` takes `127.0.0.1:5432:5432`. GitHub's example uses another form. The first CI run shows it.
- How Dependabot treats a tag with a digest. The docs say it "supports Docker Compose in a similar way to Docker", and for Actions "only supports updates to GitHub Actions using the GitHub repository syntax", so it wouldn't touch a service image in the workflow (a reading of the docs).
- Whether Node treats a variable set to empty in the environment as "set" and leaves `.env` out. The can't-skip test depends on it. The spike checks it.
- `log_statement` and `log_min_error_statement`: from memory. The logging docs weren't readable through the fetch.
- That Azure's managed Postgres gives customers no superuser: from memory when accepted. **Checked in review round 1 (R1-4), against Microsoft Learn:** the admin role "doesn't have full superuser permissions", and the superuser "belongs to the managed service. You don't have access to this role" ([server concepts](https://learn.microsoft.com/azure/postgresql/configure-maintain/concepts-servers#manage-your-server)); "Don't use the administrator role for the application" ([access management](https://learn.microsoft.com/azure/postgresql/security/security-access-control)); and on flexible server, attributes such as `NOSUPERUSER` and `NOBYPASSRLS` can be set only by superusers ([the restore guide](https://learn.microsoft.com/azure/backup/restore-azure-database-postgresql-flex)). So `db:roles`, which sets them, changes at deploy (P-41).

## The spike (first code step, nothing committed)

In the scratchpad, against a throwaway container on another port (`docker run` with a spike-only password, `127.0.0.1:55432`). It needs Docker running and no `.env`. It stops at the first failure, and the result is reported. The container and the scratch files are removed afterwards, and the handoff says so.

| # | Checks | Passes when |
|---|---|---|
| 1 | `import { runner } from 'node-pg-migrate'` from an ESM `.ts` file on Node 24, type stripping | It loads and runs |
| 2 | A `.sql` file with several statements and a `$$` function body | The function body reaches Postgres unchanged |
| 3 | No Down section | `direction: 'down'` is refused |
| 4 | `singleTransaction: false`, the second of three fails | The first stays, the second and third left nothing |
| 5 | Run twice | Each migration ran once |
| 6 | A new file numbered below one already applied | Refused by `checkOrder` |
| 7 | A folder holding only `.gitkeep` | It runs with nothing to do, and `.gitkeep` isn't read as a migration |
| 8 | Wrong password, malformed URL | Nothing printed through `logger` or the thrown error holds the password |
| 9 | A variable set to empty in the environment, and `--env-file-if-exists` | The file does not fill it in |
| 10 | After install | No install scripts in the lock file (`hasInstallScript`), `npm audit` output recorded |

**Fallback, in order.** If only the `.sql` format fails (2, 3): `.js` files with `pgm.sql` and `export const down = false`, the M1 plan's Plan A, which then needs no ADR. If the runner itself fails (1, 4, 5, 6, 8): a small runner of our own, about 80 lines, and a new ADR supersedes ADR 0004 in this PR (the M1 plan's fallback). Either way the build stops and Will is told.

## The dummy gitleaks test

Right after the spike, before Will creates `.env`, in the scratchpad, not in the repo. A new git repo with `.gitignore` naming `ignored-dummy.txt`, and two files holding the same made-up value: one ignored, one not. `gitleaks dir . --redact --no-banner --verbose`, then `git status` to show the ignored file is ignored. Reported as P-35 with the output. The file isn't named `.env`, because creating one with a shell command would step around the deny rule, even for a dummy. The v8.30.1 config's global path allowlist has no `.env` pattern (read, not run), so the name shouldn't matter.

## What gets built

**`compose.yaml`** (repo root). One service, `db`: the image above, `POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD in .env}` (the Compose docs: "otherwise exit with error"), `POSTGRES_DB: ztai`, port `"127.0.0.1:5432:5432"`, named volume at `/var/lib/postgresql`, a `pg_isready` healthcheck. `POSTGRES_USER` stays unset, so it is `postgres`.

**`engine/db/env.ts`.** Reads and checks one URL at a time, by the name the caller gives, into a frozen copy. Refuses with a named reason that holds no value: a missing or empty variable, a URL that can't be parsed, a host other than `127.0.0.1` or `localhost`, a user that isn't `ztai_` plus lower-case letters, digits and `_` (or `postgres` for the admin URL), a database name outside the same rule. The host check is there because the harness creates and drops databases. This file names no variable itself.

**`engine/db/roles.ts`** (`npm run db:roles`). The one script that reads `ADMIN_DATABASE_URL`, with `DATABASE_URL` and `APP_DATABASE_URL`. Role names and passwords come from the two URLs, so each password is written once. Creates each role if it's missing, and always sets `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION` and the password. Makes the owner the database's owner. `REVOKE ALL ON DATABASE ... FROM PUBLIC`, `GRANT CONNECT` to both. The password can't be a query parameter in `CREATE ROLE`, so it goes through `pg.escapeLiteral`. The CREATE ROLE docs warn it "might also be logged in the client's command history or the server log", so the session first sets `log_statement` to `none` and `log_min_error_statement` to `panic` (no test covers this, P-41). Prints fixed lines and role names only. An error prints a fixed line plus Postgres's `code`, with any password in the text replaced.

**`engine/db/migrate.ts`** (`npm run db:migrate`). Reads `DATABASE_URL` and nothing else. Calls `runner()` with `dir` set to `engine/migrations`, `direction: 'up'`, `checkOrder: true`, `singleTransaction: false`, `migrationsTable: 'pgmigrations'`, and a logger that prints migration names and passes other text through the same password filter. It exports a function that takes `dir`, so tests can point it at a temp folder. The real folder holds only `engine/migrations/.gitkeep` until M1-6.

**`engine/test/db/harness.ts`.** Requires `ADMIN_DATABASE_URL` at load, and throws "ADMIN_DATABASE_URL is missing" if it isn't there. Makes a random database and random `ztai_test_*` roles per test file by running the real `db:roles` script, and drops them after. Tests never touch `ztai_owner`, `ztai_app` or the database `ztai`, so a mutated script run by the sweep can't leave the real roles changed.

**Scripts.** Engine: `test` becomes `node --test "test/unit/**/*.test.ts" test/smoke.test.ts`; `test:db`, `db:roles` and `db:migrate` load `--env-file-if-exists=../.env`; `sweep` loads it too, so the `db` suite can reach the database. Root: `db:roles`, `db:migrate` and `test:db` call the workspace, and `test:hooks` adds the new test file.

**`.github/scripts/changed-files.mjs`.** A new rule: any change under `engine/migrations/` (case ignored) with a status other than `A` fails the job with `::error file=<path>,title=Merged migration changed::`, naming the file. It reads the diff from the merge base with `--no-renames`, so a rename arrives as a delete and an add, and the delete fails. A file on the merge base is a file on `main`, so a file added earlier on the same branch shows as `A` and can still change, as ADR 0004 says. New files are listed in the job summary. `engine/migrations/` and `compose.yaml` join the guard list.

**`.github/workflows/ci.yml`**, the `check` job. A `postgres` service with the same image, `POSTGRES_PASSWORD`, `POSTGRES_DB: ztai`, the port, and health options. Job-level `env` for the three URLs. After `npm test`: `npm run db:roles`, `npm run db:migrate`, `npm run test:db`.

**`.claude/settings.json`.** `Edit(/engine/migrations/**)` in `ask`. The docs: "`Edit` rules apply to all built-in tools that edit files". `protect-paths` is not changed.

**Sweep.** A fourth suite, `db`: `testArgs` runs `test/db/**/*.test.ts` and `test/unit/db/**/*.test.ts`; `suiteOf` gives it `engine/db/`. The engine suite narrows the same way as `npm test`. `EXTRA_FILES` gains `compose.yaml` and the new test file. `source-ascii.test.ts` adds the `db` folder. Entries use the new letter G.

## `.env`

Will creates it at the repo root; Claude never reads it. Names and URL shape:

```
POSTGRES_PASSWORD=<value A>
ADMIN_DATABASE_URL=postgres://postgres:<value A>@127.0.0.1:5432/ztai
DATABASE_URL=postgres://ztai_owner:<value B>@127.0.0.1:5432/ztai
APP_DATABASE_URL=postgres://ztai_app:<value C>@127.0.0.1:5432/ztai
```

Three different values, Will's own, letters and digits only: a URL breaks on `@`, `/` and `:`, Node's reader cuts at `#`, and Compose reads `$`.

There's no `.env.example`: `.gitignore` ignores `.env.*`, and the deny rules cover it. The README lists the names.

## CI's database

A throwaway password written in the workflow, **never a GitHub secret**. There's nothing to protect: the database lives for one job on one runner and holds test data. A secret would suggest otherwise, and a PR from a fork wouldn't get it. Values, each run through `gitleaks stdin --redact` on 8.30.1 (the version CI pins) on 2026-10-31:

| Line | Result |
|---|---|
| `POSTGRES_PASSWORD: ci_only_throwaway` | no leaks found |
| `ADMIN_DATABASE_URL: postgres://postgres:ci_only_throwaway@127.0.0.1:5432/ztai` | no leaks found |
| `DATABASE_URL: postgres://ztai_owner:ci_only_owner_throwaway@127.0.0.1:5432/ztai` | no leaks found |
| `APP_DATABASE_URL: postgres://ztai_app:ci_only_app_throwaway@127.0.0.1:5432/ztai` | no leaks found |
| Control: a random-looking 16-character value on the `POSTGRES_PASSWORD:` line | **flagged**, `generic-api-key`, entropy 4.0, so the scanner was working |

Why it passes: `generic-api-key` has an allowlist `^[a-zA-Z_.-]+$`, so letters and underscores never count. No `#gitleaks:allow` and no `.gitleaksignore` is needed. A test holds the values to that shape and fails on `secrets.` in the job. The `secrets` job then scans the real commit on the PR.

## One row per M1-5 scenario

Entry ids are G numbers, in `engine/sweep/mutations.ts`. Each mutation counts only if a fixed test catches it. The final numbering and the catching tests are in the sweep's table in the PR.

| Scenario | The test or check that proves it | Sweep entries |
|---|---|---|
| **The database answers on this machine only** | `engine/test/unit/db/compose.test.ts`: exactly one port line, exactly `127.0.0.1:5432:5432`; password required; no `POSTGRES_HOST_AUTH_METHOD`; image pinned with a digest and equal to `ci.yml`'s; no `compose.override.*` in the repo. **Live L-1** (a text test can't see what Docker does) | Drop `127.0.0.1`; `0.0.0.0`; a second port line; a default password in place of `:?`; add `trust`; drop the digest |
| **Migrations run in order** | `engine/test/db/migrate.test.ts`, on an empty test database with fixture files in a temp folder: all run, in number order; a second run changes nothing; the second of three fails, the first stays and the rest left nothing (own transaction); a file numbered below an applied one is refused; `db:migrate` as the app role is refused. `engine/test/unit/db/migrations-folder.test.ts`: every file in `engine/migrations/` is `.gitkeep` or `NNNN_name.sql`, none has a Down section | `singleTransaction: true`; `checkOrder: false`; `count: 1`; Down section allowed; name rule loosened |
| **A merged migration can't change** | `.github/scripts/changed-files.test.mjs`: as functions (modified, deleted, type changed, another case, each fails and names the file; `engine/migrations-old/x` and `docs/engine/migrations/x` don't count), and the real script run the way CI runs it on real repos, one per case including a rename. **Live L-3** after the merge | D passes; M passes; T passes; folder match in one case only; near-miss folder counts; the rule doesn't fail the job; the message doesn't name the file |
| **A new migration passes** | The same file: a PR that only adds a file exits 0, as function and on a real repo; a file added and then changed on the same branch exits 0 | An added file fails |
| **Creating the app role prints no secret** | `engine/test/db/roles.test.ts`: the real script as a child process with random passwords. Output holds neither the password, its URL-encoded form nor any URL, on success and on a second run; a failure message never echoes the output back. The roles get the attributes above; the app can't create a table or a temp table. `engine/test/unit/db/env.test.ts`, no database: a malformed URL holding a marker password, a missing variable, a refused connection on port 1, a remote host: each names its reason, none prints the marker. `db:migrate` reads only `DATABASE_URL`: a recording test on the environment it is given, and a scan that only `roles.ts` names `ADMIN_DATABASE_URL` under `engine/db` and `engine/src` | Print the URL on success; print the raw error; owner `SUPERUSER`; app `CREATEDB`; `GRANT ALL` for `GRANT CONNECT`; drop the `REVOKE`; no `escapeLiteral`; remote host accepted; role name rule dropped; reason prints the value; `db:migrate` prints the URL; `db:migrate` reads the admin URL |
| **Database tests can't skip** | `engine/test/unit/db/test-db-guard.test.ts`, in `npm test`: runs `npm run test:db` with `ADMIN_DATABASE_URL` set to empty (so `.env` can't fill it in, per spike 9). Exit is not 0, the output names the variable, and no test reports as skipped. Also checks `npm test`'s glob doesn't reach `test/db`. `.github/scripts/ci-database.test.mjs`: the `check` job runs `db:roles`, `db:migrate` and `test:db` after `npm test`, no `continue-on-error`, `if:` or `\|\| true`, values in the allowed shape, no `secrets.` | Harness exits 0 when missing; harness skips; `test:db` glob matches nothing; `npm test` back to `test/**`; the sweep's engine suite back to `test/**`; no `test:db` step; no `db:migrate` step; `continue-on-error`; a `secrets.` value; image differs from `compose.yaml` |
| **An edit to a migration asks Will** | `.claude/hooks/hook-registration.test.mjs`: the exact rule is in `ask`, not in `allow`. `changed-files.test.mjs`: `engine/migrations/` is on the guard list. **Live L-2**, in the default permission mode | Ask rule removed; rule narrowed to one file type; migrations off the guard list; `compose.yaml` off the guard list |

The ask rule covers Claude's file tools only. A shell write skips it; the CI list and the merged-migrations rule stand behind it.

## Threat model edits in this PR

- **B7, index and entry: status `Manual`.** Control: Will checks CI before every merge, a documented human step (proposal B9, "only the owner merges, only when CI is green"). Limit: nothing stops a merge on red, and GitHub Pro rulesets would. GitHub: rulesets are available "in public and private repositories with GitHub Pro", and in public ones only on Free; this repo is private. Check it: the PR's checks list.
- **B3.** Added to the status: since M1-5 a real `.env` exists at the repo root, and a Bash or PowerShell command can still read it, for example `cat`, `node -e`, `docker compose config`, `docker inspect`, or a gitleaks report without `--redact`. **Gap, scheduled before M1b.** The row stays Partial; the sentence says which part is the Gap.
- **B15, new: a merged migration is changed.** Control: the CI rule and the ask rule. Status Partial. Limits: a red check doesn't block a merge (B7); the workflow comes from the PR (B11); the rule first runs on the PR after this one; the ask rule covers Claude's file tools only.
- **B14.** "left for when B7 closes" becomes "left for when a red check blocks a merge" (decision 4 of the intent). The registry's triggers are the reviewer's to change.
- **B16, new: the local database and its passwords.** Loopback binding, no secret in output, each script reads only the variable it needs, throwaway values, the owner not a superuser. Partial: Docker's own behaviour rests on L-1, and the server log limit is P-41.
- **B13** gains the can't-skip guard. **B1** gains Found 8. **B5** gains the image pin, raised by hand.

## Setup docs

There is no setup doc in the repo. A new `## Local database` section in `README.md`, under "How it's built", opens with the line: **`.env` holds throwaway local values only. A real secret never sits on a developer's machine; production uses Key Vault or a managed identity.** Then the variable names, start, roles, migrate, test, and the wipe command. The README's status line ("No database, API or app code yet") changes too.

`CLAUDE.md` gets the commands, the guard list gains `engine/migrations/` under "Never", and a rule that Claude doesn't run `docker compose config`, `docker inspect` or `docker exec ... env`, and always runs gitleaks with `--redact` here.

## Guard files touched

All through the Edit tool, or Write for a new file. The lock file changes only through `npm install`, after the Edit of the manifest.

| File | Why | Prompt? |
|---|---|---|
| `.claude/settings.json` | The ask rule | Yes |
| `.claude/hooks/hook-registration.test.mjs` | Its test | Yes |
| `.github/workflows/ci.yml` | The service, the steps | Yes |
| `.github/scripts/changed-files.mjs` | The rule, the guard list | Yes |
| `.github/scripts/changed-files.test.mjs` | Its tests | Yes |
| `.github/scripts/ci-database.test.mjs` | New (Write) | Yes |
| `package.json` | Scripts, `test:hooks` | Yes |
| `engine/package.json` | Dependencies, scripts | **No, see P-34** |

Not touched: `.githooks/`, `.gitignore`, `eslint.config.mjs`, `.github/dependabot.yml`, `.claude/agents/`, the hooks themselves.

## Build order

1. Branch, first commit (hash checks), plan commit.
2. **Will:** start Docker Desktop.
3. Spike. If it fails, stop. Remove its container and scratch files.
4. Dummy gitleaks test.
5. Manifest Edit, `npm install`, `git status`.
6. **Will:** create `.env`, then `docker compose up -d` and `docker compose ps`. L-1.
7. `engine/db/`, harness, tests.
8. CI rule and tests, workflow and tests, ask rule and test.
9. Sweep suite and entries; run the G entries, the J and L entries, and a sample of each old suite, because the globs changed. Baseline counts before and after, so nothing drops out of `npm test`.
10. Docs: threat model, README, `CLAUDE.md`, ADR 0009, drift notes.
11. Every check in Verification. One `verifier` run (light, read-only, a few minutes; its `db:*` commands will be NOT RUN, because its hook allows only `npm run test*`).
12. **Will:** switch to the default permission mode for L-2.
13. Both gitleaks scans, push, PR with results. The handoff. Then the review.

## Verification

`npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:hooks`, `npm run db:roles`, `npm run db:migrate`, `npm run test:db`, `npm run sweep -- <the ids> --markdown`, output pasted. CI's `check`, `secrets` and `changes` jobs green. `npm test` passes with Docker stopped. Live checks L-1, L-2 and L-3.

## Drift from the plan

Recorded here as the build goes.

- **Docker was updated during the build.** Will moved Docker Desktop from 4.94 to 4.97 on 2026-11-01, before the spike. Everything from the spike on ran on Docker 29.9.2 and Compose v5.6.1 (this plan's Found 13 has the versions from before the update).
- **The spike passed all ten checks, 15 lines, 0 failed,** on Node 24.21.0 and `PostgreSQL 18.6 (Debian 18.6-1.pgdg13+2)`, with the pinned image, whose digest was unchanged on 2026-11-01. So plain `.sql` stays, with no fallback. Three things it added:
  - With `singleTransaction` left out, the runner already keeps each migration in its own transaction. With `true`, the first of three rolled back. So a test can tell the two apart. The plan still writes `false` out.
  - A file that isn't a migration in the folder stops the run: a `README.md` gave "Unknown file extension". `.gitkeep` is ignored.
  - The runner leaves a `jiti/` folder under `node_modules/.cache`. It is ignored by git.
- **`npm audit`:** 13 moderate findings, none in `pg`. See P-44.
- **`compose.yaml` is written in step 5, not named in the build order.** Will's step 6 needs it to exist.
- **L-1 needed more than the plan's two commands.** `docker compose port db 5432` printed `127.0.0.1:5432`, but Windows lists no listener for the port (`Get-NetTCPConnection`, `netstat`), so the listing proves nothing here. The check became: connect to `127.0.0.1:5432` (opened) and to this machine's three other IPv4 addresses (none opened), with a short-lived server of the probe's own on all addresses as the control, which answered on all three. Recorded in B16. A first control, the `wg-easy` container's port, was refused on every address, so it proved nothing and was dropped. Will has since shut `wg-easy` off.
- **The migration logger's filter got its own test,** which the plan didn't list: a failed statement holding the password, to show the filter fires on what the tool really logs.
- **The sweep has 80 G entries,** more than the plan's list: each role attribute, each rule in `env.ts` and each CI step has its own. The numbers in the threat rows are the final ones. The plan's entry "harness skips" became G43, "uses a default": a harness that skips and exits 0 is G42's catch.
- **`env.ts` has more rules than the plan lists:** a protocol that isn't Postgres, no password, a part that can't be decoded. `roles.ts` refuses one role for both URLs and URLs naming different databases. Each has a test and an entry.
- **Real repos cover modified, deleted, renamed, added, and added then changed.** The plan's "one per case" also named type changed and another case; those are covered as functions only.
- **Guard files beyond the plan's table:** `compose.yaml` and `engine/migrations/.gitkeep`, both new, both on the guard lists this PR creates. A Write made both.
- **After the verifier's run, all fixed in this PR:**
  - **A URL's host check could be got round.** The driver reads `?host=`, `?port=`, `?user=` and `?password=` from the query (`pg-connection-string`), so a URL naming `127.0.0.1` with `?host=` elsewhere passed the check. The verifier read this in the code; it wasn't run. A URL with a query or a fragment is now refused, with a test and G77.
  - **The can't-skip test ran the engine's script, not the root's.** A root `test:db` that did nothing would have passed. The test now runs from the repo root, as CI does, and a test holds the three root scripts exactly (G79, G80). So the sweep's copy needs the root `package.json`: it joins `EXTRA_FILES`, and the sample list of files an entry may not touch in `sweep-judge.test.ts` loses it. That is one change to a test's sample, because the file is now a named extra; the rule stands.
  - **A failure path didn't look for the superuser's password,** and two checks could have printed the output they read. Fixed, with G78. No entry covers the test's own new check: nothing prints that password today, so breaking the check fails no test.
  - **Claims stronger than their proof.** "The right to connect and nothing else" now names the default USAGE on `public`. "Reads only the variable it needs" now says "takes", and states the limit (P-45). The sweep ranges in B13, B15 and B16 are corrected, and G7 to G9, G48 and G49 have a row.
  - `CLAUDE.md`'s count and CI line, the "Check it" lines of B5 and B13, the README's bold.
- **`db:migrate`'s process still holds all of `.env`.** Node loads the whole file. Change 2's test proves what `migrateConfig` reads. See P-45.
- **The PR is #26, not the #25 this plan first guessed.** Dependabot's open `typescript-eslint` bump took #25. The plan, the threat model, `CLAUDE.md` and the Item ids follow GitHub's number. The branch's earlier commit messages still say #25: they aren't rewritten, because the sweep table and this plan's notes name those commits by hash.
- **L-2 ran in a different mode from the one this plan names.** The plan and `CLAUDE.md` say the default permission mode, and that run couldn't test the ask rule. Will agreed to the change on 2026-11-01. All on Claude Code 2.1.304, on `518f72a`:
  - **Manual mode, the default.** A Write to a new file under `engine/migrations/` prompted, Will declined, and no file was written. But `.claude/settings.json` has no `allow` rule for edits, and the permission modes docs say Manual mode "stops and asks you before most actions that edit files". So any file would have prompted, and the run shows only that a decline writes nothing.
  - **A false start in "Edit automatically"** (the app's name for `acceptEdits`). I sent a shell command beside the control write. Will was prompted and declined, and neither ran. The shell command needed its own prompt in that mode, so this says nothing about the rule.
  - **"Edit automatically", the run that counts.** A Write of `.sweep/l2-control.txt`, gitignored with no ask rule, went through. A Write to the same new file under `engine/migrations/` prompted, Will declined, and no file was written. The docs: `acceptEdits` "lets Claude create and edit files in your working directory without prompting", and no mode auto-approves "Tools matched by an explicit ask rule". I removed the control file, and `git status` stayed clean.
  - **The same two writes again, on `db4924a`.** Will hadn't said outright that the control had no prompt, so he ran it again, and confirmed: "Step 1 no prompt, step 2 prmpted, I said no." The control file is removed, the folder holds only `.gitkeep`, and `git status` is clean.
  - **What a prompt looks like in VS Code, corrected.** An earlier version of this note said a VS Code diff is the editor's view and "not a permission prompt". That was wrong. In the VS Code extension the permission prompt for an edit is the side-by-side diff, with accept and reject in it: the docs show "a diff of Claude's proposed changes with a permission prompt asking whether to make the edit" (https://code.claude.com/docs/en/vs-code). Step 2's prompt was that diff, with a check mark and a return arrow, and Will rejected it there. I hadn't told him what to expect on screen.
  - **Claude Code's session log agrees, so the result doesn't rest on memory alone.** For each Write, the log's time from call to result and its `permissionDecision` field: the control took 0.9 s both times and records `{"decision":"accept","source":"config","reasonType":"mode"}`, so the mode let it through and nobody clicked; the write under `engine/migrations/` took 10.5 s and 41.1 s, ended in a rejection, and records no accept. `permissionDecision` is not in the docs I read, so its meaning is read from its wording.
  - **Limits.** Two runs, with a Write and not an Edit (the docs say `Edit` rules apply to all built-in tools that edit files). No test repeats it. Nobody ran it with the rule removed, so that the rule caused the prompt is inferred from the control and the docs, not shown directly; the control file was also in another folder, and gitignored. Will and I agreed not to remove a guard rule just to run a test. Recorded in B15. See P-46.
- **The first CI run settled two things this plan left open,** on `db4924a`, run 41382327893. The service's `ports` form works: the log shows `5432/tcp -> 127.0.0.1:5432`. Node's empty-variable behaviour holds on Linux: the can't-skip test is in `npm test`, which passed there.
- **Review round 1 (R1-1, High): one reader for the database URL.** The reviewer found that `URL` drops a leading space (and tabs and line breaks anywhere) and the driver's reader (`pg-connection-string`) doesn't, so `" postgres://...@127.0.0.1/ztai"` passed the check and the driver looked up a host named `base` (`ENOTFOUND base`, from both scripts, on `db4924a`). B16's "refuse a URL that isn't for this machine" was wrong for that input. Will decided on 2026-11-02 to fix both parts here:
  - **Refuse, don't convert.** `readDbUrl` refuses text with any character outside `/^[\x21-\x7E]+$/` before `new URL`, with one reason that names the variable and the rule and holds no value. Tested: a leading, a trailing and an inner space, a tab, a newline, a carriage return, a control character, DEL, a letter outside ASCII, and spaces only; and the reviewer's case end to end through both scripts.
  - **One reader.** `readDbUrl` returns the checked parts and no longer keeps the text (`url` is gone from `DbUrl`, so nothing can pass it on). `clientConfig` builds `pg`'s config from them, frozen. `roles.ts`, `migrate.ts` (`runner()` takes `databaseUrl: string | ClientConfig`) and the harness use it; the harness's `withClient` reads its URL through `readDbUrl` first, with its own user rule for the superuser and the tests' roles.
  - **The port rule.** `URL` already refuses a port that isn't digits or is above 65535, and gives `''` when there is none. On top of that: 0 is refused, and no port means 5432. Tested at 0, 1, 65535, 55432, none, and four that `URL` refuses.
  - **Proof of the one reader.** With the printable rule in place no known text makes the readers disagree, so the brief asked for a structural test. One replaces `pg.Client` with a class that records what it is handed and never connects, then runs `applyRoles` and `runMigrations`: it fails if `pg` gets a text, a `connectionString`, or anything but the checked parts. node-pg-migrate 9.0.0 makes its client with the same `pg.Client` (`dist/bundle/index.js`, `new pg.Client(connection)`), so it covers `runner()`. The harness needs a database URL to load, so that test can't load it; a text scan fails if `engine/db` or `engine/test/db` names `connectionString`.
  - **Which mutations only those tests catch.** The sweep on `0708bd1`: H9 (runner() handed a URL rebuilt from the parts) is caught by the recording test alone, 1 failing test; H10 (the harness hands `pg` the text) by the scan alone, 1; H8 (`db:roles` hands a connection string) by 2, and H7 (a connection string rides along in the config) by 3. For H7 and H8 the sweep names the first failing test and a count: the recording test, the scan and the client config test are the ones that can see a `connectionString`, which is reasoned, not listed by the sweep. No test of where a script connects catches any of the four. H1 to H6 and H11 are caught by tests of what the reader refuses and returns, and H11 by the database tests too. G11, G23 and G28 named the removed `url` field and now print or freeze the parts; all three are still caught.
  - **Found while fixing it:** `pg` fills settings the config leaves out from `PG*` environment variables (`PGOPTIONS`, `PGSSLMODE` and others, `lib/connection-parameters.js`), which `readDbUrl` doesn't see. P-47.
  - **The full sweep** (at `9df34d2`, the code of `0708bd1` plus docs): 608 mutations, 608 caught by a fixed test, 0 by property tests only, 0 survived, 0 did not complete, 0 stale, 0 slow. Baseline 3.4 s (engine), 5.0 s (hooks), 18.7 s (claude-hooks), 3.3 s (db). The entries' times add up to 74.5 minutes. `CLAUDE.md` now says about 75 minutes for the whole list. It is the first whole run since #14's 462.

## Items

| ID | Kind | Grade | Area | Module | Impact | Issue | Suggested decision and why | When |
|---|---|---|---|---|---|---|---|---|
| #26 P-33 | Gap | Low | Workshop | Mutation sweep | Workshop | After this PR a full `npm run sweep` needs Docker and `.env`, or it stops with "Nothing was swept" | Accept: it fails closed. Documented in `CLAUDE.md` | This PR |
| #26 P-34 | Gap | Low | Workshop | Guards | Workshop | The ask rule `Edit(/package.json)` is anchored to the root, so `engine/package.json`, which decides what `npm test` and `test:db` run, gets no prompt (reasoned from the permissions docs, not tested). CI lists it | Add `Edit(/**/package.json)`. Not here: this PR has enough guard changes | Fix day 2 |
| #26 P-35 | Gap | Low | Workshop | Guards; CI | Workshop | `gitleaks dir .` reads a gitignored file. Dummy test on 8.30.1, 2026-11-01: `git status` showed `!! ignored-dummy.txt`, and gitleaks reported it, alone once the tracked copy was removed, with exit 1. So it will read `.env`, and a value it flags makes the routine scan go red and, without `--redact`, prints into Claude's context. The test used another file name, so `.env` itself has not been scanned | Decision 4 A covers this PR. Fix day 2 changes the routine (`--redact`, and scan what git tracks or exclude `.env`) | Fix day 2 |
| #26 P-36 | Gap | Low | Workshop | Guards; CI | Workshop | gitleaks 8.30.1 finds nothing in `DATABASE_URL=postgres://user:<32 hex>@host/db` (stdin run), and its config has no Postgres rule. A real connection string committed by mistake passes the hook and the CI job | A `.gitleaks.toml` rule for a password in a Postgres URL, allowing `ci_only_*`. It needs its own tests. No real secret exists until M4 | Fix day 2, before M4 at the latest |
| #26 P-37 | Gap | Low | Workshop | Guards | Workshop | Bash can read `.env`, and Docker commands print its values (`docker compose config` per its docs; `docker inspect` and `docker exec env` reasoned, not run). The deny rules cover Claude's file tools. `CLAUDE.md`'s rule is an instruction | Stays a `CLAUDE.md` rule for now (Will, at acceptance). B3's Gap. A fix is a design of its own, since a command rule matches text only and `gitleaks` itself reads the file | Before M1b |
| #26 P-38 | Hardening | Low | Workshop | CI | Workshop | The Postgres image lives in two lines, with no bot to raise them together. The next minor is due November 12, 2026, and 19 is at RC1 | Raise by hand like gitleaks; a test keeps the two equal, and the digest is rechecked at each raise. Move to 19 after its first minor | Fix day 2 for the next minor |
| #26 P-39 | Gap | Low | Workshop | CI | Workshop | The merged-migrations rule first runs on the PR after this one, because CI takes the base branch's copy | By design (B12). L-3 proves it after the merge | After merge |
| #26 P-40 | Gap | Low | Engine | Store (Postgres); CI | Workshop | A new migration numbered below a merged one passes CI: CI's database is always empty, so `checkOrder` has nothing to compare (reasoned from the source, not tested) | Fail it in `changed-files.mjs` with the base branch's file list. Add it with M1-6's first real migration, when it starts to matter | M1-6 or fix day 2 |
| #26 P-41 | Gap | Low | Engine | Store (Postgres) | Workshop | `db:roles` sets its session so a failed `CREATE ROLE` shouldn't reach the server log (the CREATE ROLE docs warn it may). No test covers those settings. Passwords are throwaway | Accept for local and CI, named in B16. Revisit how roles are made at deploy | M4 |
| #26 P-42 | Docs | Nit | Docs | Repo layout and ADRs | Docs | ADR 0004 links the tool's docs site, which now shows 10.0.0-alpha.7, not the 9.0.0 we pin. The binary's `single-transaction` default disagrees with the ADR's "One transaction each" | ADR 0009 says the facts come from the 9.0.0 package and that `db:migrate` uses `runner()` | This PR |
| #26 P-43 | Docs | Nit | Docs | Intent and plans | Docs | `intent/m1-database.md` has `Plan: docs/plans/<file>`, and copying by hash means Claude Code can't fill it in. Also `Status: Ready` where the template has lower case | Whoever edits the intent next fills it in, with a new hash | M1-6 |
| #26 P-44 | Hardening | Low | Workshop | CI | Workshop | `npm audit` on this branch: 13 moderate, 0 high, none in `pg`. This PR adds 2 by the list: `node-pg-migrate` through `glob` 13 (GHSA-3g3m-2fjr-6pw4). The other 11 are `minimatch` 10.2.6 (GHSA-g3hv-75wg-m249) and the eslint tree; `minimatch` is the same version in `main`'s lock file, and `npm audit` itself was not run on `main`. All are dev dependencies. `npm audit fix --force` would move `node-pg-migrate` back to 7.6.1, a breaking downgrade. Reach not tested; `dir` is a fixed path in `db:migrate` | Don't force it. Raise when the tools release fixed versions; Dependabot opens those. Nothing in CI runs `npm audit` | Fix day 2 |
| #26 P-45 | Gap | Low | Engine | Store (Postgres) | Workshop | Each script takes only the variable it needs, but Node's `--env-file-if-exists` loads the whole `.env`, so the `db:migrate` process, with the migration tool and its dependencies inside it, holds `ADMIN_DATABASE_URL` in `process.env`. The test covers `migrateConfig`, not the whole process (found by the verifier, by reading; not run). Values are throwaway | Accept for local. At deploy the migration step gets only its own secret, which closes it. If wanted sooner: one env file per script | M4 |
| #26 P-46 | Docs | Low | Workshop | Guards | Workshop | `Dev/CLAUDE.md` says to switch to the default mode before a live check of a guard. That can't test an ask rule, because Manual mode prompts for file edits anyway. L-2's Manual run showed this, and the rule then prompted in `acceptEdits`. Any earlier ask rule checked only in Manual mode has the same gap (not looked into) | Add to the rule: an ask rule's check runs in `acceptEdits`, with a control file that has no ask rule. Will owns that file | Fix day 2 |
| #26 P-47 | Gap | Low | Engine | Store (Postgres) | Workshop | After R1-1 `pg` gets the checked host, port, user, password and database, but it still fills the settings the config leaves out from `PG*` environment variables: `PGOPTIONS` (server settings at connect), `PGSSLMODE`, `PGREPLICATION`, `PGAPPNAME` and others (`pg` 8.23.1, `lib/connection-parameters.js`). Each script loads all of `.env`, so a line there reaches `pg` unchecked. Read in the source, not tested. `db:roles` sets its two log settings after connecting, so `PGOPTIONS` shouldn't undo those (reasoned) | Refuse to start when any `PG*` variable is set, or set the ones that matter in `clientConfig`, with a test each. Before any shared or deployed database | M1-6 or fix day 2 |
