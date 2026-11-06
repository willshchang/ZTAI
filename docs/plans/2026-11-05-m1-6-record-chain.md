# Plan: M1-6 (#28), the decision record

Accepted by Will on 2026-11-05, with decisions 1A, 2A, 3A and 4A and the changes under "Changes at acceptance". The review chat read it first.

- PR title: `M1-6 (#28): the decision record` (if GitHub gives another number, the title and this plan follow it; commits keep theirs)
- Branch: `feat/record-chain` (the M1 plan's name), off an up-to-date `main` (`a427407` today)
- Intent: `intent/m1-database.md`, Feature M1-6 only. Will, 2026-11-05: follow the intent, so M1-6 is the record and M1-7 the lifecycle
- Modules: Decision record; Store (Postgres); Outage alert and push; CI; Mutation sweep; Repo layout and ADRs; Intent and plans
- Effort: Xhigh to plan, High to build. A cold review of the grants and triggers after the PR opens (Roadmap)

## Context

The decision record answers "who approved this, and why?" (proposal B6). Nothing holds it today. M1-6 builds the first real migrations: `record_chain`, which the app can add to and read and nothing else, hash-chained as ADR 0006 defines. It also builds the engine code that appends and verifies, the engine's first database access (the store), and the database side of the outage alert, which proposal B4 schedules with "the first PR that writes to the database" and the intent's open question 1 leaves to this plan. It takes the six registry rows that trigger on M1-6.

Not here: `requests`, `request_transitions`, the lifecycle triggers and the Revoke states (M1-7); intake and the event list (M1-8); friction reports, including the one a failed chain check files (M1-11, ADR 0007); the API (M1b); paging (M4).

## Found while planning

Each with its source.

1. **The brief and the Roadmap's Next called M1-6 the lifecycle;** the intent and the M1 plan's PR split call it the record. Will chose the intent. The Roadmap line is fixed in the next doc batch (P-49).
2. **A migration can't name the app role as things stand.** Roles belong to the whole server, not one database, and the harness makes random roles per test database (`ztai_test_app_<tag>`). The M1 plan's drift note left this to M1-6. Decision 1.
3. **Engine code can't use `engine/db/env.ts`.** The import scan refuses an import that leaves `engine/src` (`module-imports.test.ts`, "import leaves engine/src"). So the store takes the five checked parts from its caller, and reading a URL at run time belongs to whatever starts the engine (M1b).
4. **A connection that dies mid-transaction could crash the process.** pg-pool 3.14.0 removes its own error listener while a client is checked out (`node_modules/pg-pool/index.js`, line 344, `client.removeListener('error', idleListener)`). The pool docs: with no listener, "node will emit an uncaught error and potentially crash your node process" (said of the pool; the same for a held client is reasoned). The store listens on each client while it holds one. Spike 4 shows what happens.
5. **Setting config fields can't close P-47.** pg 8.23.1 uses a field only when it is truthy (`if (config[key]) return config[key]`, `lib/connection-parameters.js`), and otherwise reads `PG` plus the field's name. So `options: ''` still lets `PGOPTIONS` in. This version also reads `PGSSLNEGOTIATION`, which the round 2 list didn't name. Decision 4.
6. **The pool waits forever to connect by default:** "By default this is 0 which means no timeout" (pool docs). A database that drops packets would hang a write instead of failing it. The store sets a connect timeout.
7. **The sweep's own test pins each entry to its file's suite** (`sweep-entries.test.ts`: `suite ?? 'engine'` must equal `suiteOf(file)`). Migrations and the new store and record files must map to the `db` suite, and that suite must also run their unit tests. Otherwise a mutation that only a database test catches reads as SURVIVED.
8. **Two M1-5 tests hold output that changes.** `migrate.test.ts` expects `No migrations to run!` from the real folder, and `roles.test.ts` expects db:roles' exact line. Both expectations move; neither check gets weaker (no secret, exit code, a second migrate run still prints the old line).
9. **Postgres gives PUBLIC EXECUTE on a new function by default** (ddl-priv). The two trigger functions take it away. The CREATE TRIGGER page says EXECUTE is needed to create a trigger; whether it is checked when the trigger fires is not on the page. Spike 9.
10. **The registry update the Chat Briefing names rides with this PR:** #26 P-39 closes (L-3 passed Nov 4), `Dev\pr-in-progress\PR-25.md` is committed, and a new row from lab #28. The reviewer writes them; I copy them by hash.
11. **A log alert can't say the engine itself is down.** Azure's docs: log search alerts "work best when you're trying to detect specific data in the logs, as opposed to when you're trying to detect a lack of data", and point to metric alerts for that (https://learn.microsoft.com/azure/azure-monitor/alerts/alerts-types#log-search-alerts). A heartbeat is M4's (P-51).

## Decisions taken

| # | Question | Will's answer |
|---|---|---|
| 1 | How a migration names the app | **A.** The group role `ztai_app_group` |
| 2 | Where the database outage alert goes | **A.** One alert per outage, a JSON line on stderr until M4's alert rule |
| 3 | What the database checks when a row is added | **A.** The link check, the no-change trigger, the column grant |
| 4 | P-47 | **A.** Refuse to start when any `PG` variable is set |

## Changes at acceptance

1. **The two record triggers raise their own SQLSTATE,** and the store logs that refusal as `record.integrity`: `ZT001` from `record_chain_link()` (a row that doesn't link) and `ZT002` from `record_chain_no_change()` (an UPDATE, DELETE or TRUNCATE). Exactly those two codes count; any other refusal stays `store.refused`. No alert in this PR; P-57's friction report picks it up at M1-11. The error thrown is still `StoreRefused`, with `integrity: true`. A test for each code, and a sweep entry that turns it back into a plain refusal. The PL/pgSQL docs allow a custom code of five digits or upper-case letters (spike 11 checks that `pg` reports it as given).
2. **F-1 closes in this PR,** by CI's run on the official 18.6 image, which the version test prints. The reviewer also tries PostgreSQL's own 18.6 packages at review.
3. **R1-5 is fixed here:** in the M1 plan's drift list, the M1-5 bullet and the "For M1-6" bullet move after the older "Next, its own docs PR, after #13" bullet, and the M1-6 bullet goes last.
4. **The first commit copies two reviewer files by hash,** each checked before and after the copy and in the commit: `C:\Users\iwill\Dev\pr-in-progress\PR-25.md` to `docs/reviews/PR-25.md` (`98052de110e1aeae143ecd6043d2b9d498424f7704cc6e802bfb13f88ac163e5`), and `C:\Users\iwill\Dev\pr-in-progress\PR-27 registry (pre-build).md` to `docs/reviews/issue-registry.md` (`ebbc3d3623da0d5f619e17b163ed8992427fc78a69531005bc8526c9ba352a92`). Both sources matched those hashes on 2026-11-05, before acceptance. The registry update closes #26 P-39 and P-48, adds Lab #28 R1-1, and counts M1-6 as 2 toward fix day 2 (it names M1-6 "#28", the number this plan first guessed; the PR is #28).
5. Build at High effort, and stop at the first spike failure.

## The options as they were put to Will

**1. How a migration names the app (Found 2).**

- **A. A group role, `ztai_app_group`. (Recommended.)** No login, no attribute, owns nothing. Migrations grant to it by name, in plain SQL. db:roles creates it if missing (an "already there" from a parallel run is accepted: codes 42710 and 23505), puts its attributes back each run, and makes the app login a member `WITH INHERIT TRUE, SET FALSE`: the app uses the group's grants and can't switch to it (sql-grant: "The SET option ... allows the member to change to the granted role using the SET ROLE command"). It is how it ships: at deploy the app's identity joins the group. Cost: in the local server the group is shared by the real `ztai` database and every test database. Grants live inside each database, a test login can connect only to its own, and attributes are "never inherited" through membership (role-membership). A sweep mutation of db:roles can change the group's attributes until the next run puts them back.
- **B. A database setting.** db:roles sets `ztai.app_role` on each database to its app login, and each grant reads it inside a `DO` block (`EXECUTE format('GRANT ... TO %I', current_setting('ztai.app_role'))`). Nothing is shared between databases. Cost: every grant is dynamic SQL, and a grant's target isn't in the text a reviewer reads.

**2. Where the database outage alert goes (the intent's open question 1).**

- **A. One alert per outage, written as one line to the engine's log until deploy. (Recommended.)** A small `outage` module raises at most one alert per outage, per engine process, through a function the engine is given, with the reference id and no error text. Until deploy that function writes one JSON line to stderr, apart from the failure log. At deploy (M4) an Azure Monitor log search alert rule pages on that line (Container Apps alerts: https://learn.microsoft.com/azure/container-apps/alerts ; simple log search alerts can "fire on every occurrence of a specific error message"). The directory side joins the same module in M1b. No dependency, no secret, no network in a failure path. Limits: nobody is paged before M4 (P-50); several engine processes raise one each, and an engine that is down raises nothing (P-51).
- **B. A file on disk for a later sender.** Puts disk in the failure path, and one more file to secure.
- **C. A chat or webhook channel now.** Needs a webhook secret on this machine, which "built as if it ships" rules out, and a retry design.

**3. What the database checks when a row is added.**

- **A. The database holds the chain, not only the code. (Recommended.)** A `BEFORE INSERT` trigger refuses a row whose `seq` isn't the tenant's last plus one, whose `prev_hash` isn't the last row's `hash` (64 zeros for the first), whose `hash` isn't SHA-256 of the previous hash's bytes followed by the body's UTF-8 bytes (Postgres's own `sha256`), or whose `tenant_id`, `seq`, `event_type` or `request_id` differ from the body's. A second trigger refuses UPDATE, DELETE and TRUNCATE from anyone, the owner included, until the owner turns it off. The app may insert named columns only, so `created_at` is the database's. A bug in the engine then can't store a row that breaks the chain, and a grant widened by mistake still can't change a row. About 40 lines of PL/pgSQL, each rule with a test.
- **B. The M1 plan's design:** the grants and the two unique constraints only. A row that doesn't link is stored, and `verifyChain` finds it later.

**4. P-47, the `PG*` variables (Will's two options in the registry).**

- **A. Refuse to start when any variable whose name starts with `PG` is set, case ignored, naming the variable and never its value. (Recommended.)** In `readDbUrl` (both scripts and the harness) and in the store. Default deny, and it covers a variable a later pg version adds. Cost: a `PG` variable the CI runner or this machine already sets would stop the scripts. Not known; the first runs show it, and the refusal names it.
- **B. Set the fields that matter in the config.** Can't block `PGOPTIONS` (Found 5), and drifts with each pg version.

## The registry rows that trigger on M1-6

| Row | What this PR does | Closes here? |
|---|---|---|
| #26 R1-3 | `0001_public_schema.sql` is `REVOKE CREATE ON SCHEMA public FROM PUBLIC`. The test first grants CREATE back to PUBLIC as the superuser (the default before 15), checks the app can create a table, runs the migrations, and checks it can't. So the test fails without the revoke on any version, 18 included. Spike 1 checks that the owner, not a superuser, can revoke what the superuser granted (sql-grant: a member of the owning role "can grant privileges", recorded as the owner's) | Yes |
| #26 P-40 | `changed-files.mjs` fails a PR that adds a migration numbered at or below the highest number on the base commit, two added files with one number, or an added name whose number can't be read, and names the file. The base list comes from `git ls-tree` on `BASE_SHA`, not the merge base, so a migration merged to `main` after the branch point counts. `migrations-folder.test.ts` also refuses a repeated number. Like P-39, the rule first runs on the PR after this one | Yes; live check L-1 after the merge |
| #26 P-47 | Decision 4 | Yes, with A |
| #26 R2-1 | The recording test in `env.test.ts` also loads the harness, with `ADMIN_DATABASE_URL` set before the import, and fails if `withClient` hands `pg` anything but the five checked parts. A second recording test covers the store's `pg.Pool`. The `connectionString` scan widens to `engine/src` | Yes |
| #26 F-1 | (1) CI runs the official 18.6 image, and a new test prints `server_version` in the test log, so each run says which Postgres ran. (2) The tests avoid version-specific behaviour: R1-3's test sets the old default itself; the grant tests compare the full privilege list rather than asking about privileges by name (`MAINTAIN` exists from 17, so asking on 16 is an error); the membership options need 16 or later, and the version test fails below 16. (3) The reviewer also tries PostgreSQL's own 18.6 packages (https://www.postgresql.org/download/linux/ubuntu/), which are official, not third-party | Yes, by CI's official 18.6 run (Will) |
| #26 P-43 | I edit two lines of the intent: `Plan:` names the M1-5 and M1-6 plan files, and `Status: ready` in lower case. The handoff gives the new SHA-256, so the reviewer re-syncs its copy | Yes |

Also in this PR, copied by hash from the reviewer (Found 10; change 4): `docs/reviews/PR-25.md` and the registry update. **#26 R1-5** (a Nit in the M1 plan's drift list) is fixed here (change 3).

## What gets built

### Migrations (`engine/migrations/`)

**`0001_public_schema.sql`:** the R1-3 revoke, with a comment citing the ddl-schemas page ("In prior versions ... issue REVOKE CREATE ON SCHEMA public FROM PUBLIC").

**`0002_record_chain.sql`:**

| Column | Type | Rule |
|---|---|---|
| `tenant_id` | text | The id rule: `^[!-~]{1,255}$`, as `ID_PATTERN` (threat row P12) |
| `seq` | bigint | 1 to 9007199254740991: canonical JSON holds safe integers only |
| `event_type` | text | `^[a-z][a-z_]*(\.[a-z][a-z_]*)+$`, 64 at most |
| `request_id` | text, may be null | The id rule. Some events have no stored request (M1 plan: a pending cap refusal) |
| `body` | text | The canonical JSON that was hashed. 65,536 bytes at most |
| `prev_hash`, `hash` | text | 64 lowercase hex characters |
| `created_at` | timestamptz | `DEFAULT now()`. The app can't set it (column grant) |

`PRIMARY KEY (tenant_id, seq)`, `UNIQUE (tenant_id, prev_hash)` (ADR 0006), and `CHECK ((seq = 1) = (prev_hash = repeat('0', 64)))`: the first row, and only the first, has the zero hash.

With decision 3 A: `record_chain_link()` and `record_chain_no_change()`, both `SET search_path = pg_catalog, public`, both with EXECUTE revoked from PUBLIC; a `BEFORE INSERT` row trigger, a `BEFORE UPDATE OR DELETE` row trigger and a `BEFORE TRUNCATE` statement trigger (sql-createtrigger: TRUNCATE "only FOR EACH STATEMENT"). Each refusal raises our own SQLSTATE with a fixed message: `ZT001` for a row that doesn't link, `ZT002` for a change (change 1).

Grants, with decision 1 A: `GRANT SELECT ON record_chain TO ztai_app_group;` and `GRANT INSERT (tenant_id, seq, event_type, request_id, body, prev_hash, hash) ON record_chain TO ztai_app_group;`. Nothing else. ddl-priv: "only those columns may be assigned to in the INSERT command (other columns will therefore receive default values)".

### `db:roles` (`engine/db/roles.ts`), with decision 1 A

Creates `ztai_app_group` (`NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION`) if missing, accepting 42710 or 23505 from a parallel run and nothing else; alters it only if an attribute is wrong (two runs altering one role at once can collide); then `GRANT ztai_app_group TO <app> WITH INHERIT TRUE, SET FALSE`. `rolesConfig` refuses a login named like the group. It prints `Roles ready: <owner>, <app> (member of ztai_app_group).` Run it before `db:migrate`: `0002` fails, in its own transaction, if the group is missing.

### `engine/src/store/` (Store (Postgres))

- `createStore(parts, { log, outage, connectionTimeoutMillis = 5000, env = process.env })`. `log` and `outage` are required, so nothing goes unheard by default. Refuses an `env` with a `PG` variable (decision 4). Builds `pg.Pool` from the five parts, copied one by one (a `connectionString` or anything else on `parts` never reaches `pg`), plus the timeout and `max: 10`. Listens on the pool's `error` (an idle client's failure is logged, no alert: the next write finds out).
- `withTransaction(fn)`: takes a client, listens on it while held (Found 4), `BEGIN`, runs `fn(tx)`, `COMMIT`. On failure: `ROLLBACK` if the connection still works, then the client is destroyed, not returned (`release(true)`, pool docs). `tx.query` takes parameters only and marks its own failures as the database's.
- **Outage or refusal.** A failure from the database (connecting, a statement, `COMMIT`) is an outage unless Postgres answered with a SQLSTATE outside classes 08 (connection), 53 (resources), 57P (shutdown), 58 (system) and XX (internal) (errcodes appendix). So a refused, dropped or timed-out connection, an unreadable error and `57P01` are outages; a constraint, a trigger or a permission refusal is not. An outage throws `StoreUnavailable` with a reference id (16 hex characters), logs `{ event: 'store.unavailable', ref, code }` and tells the outage watch. A refusal throws `StoreRefused` and logs `store.refused`, with no alert. A refusal with `ZT001` or `ZT002`, exactly, is logged as `record.integrity` and thrown as `StoreRefused` with `integrity: true`, also with no alert (change 1). An error thrown by `fn` itself, not by a statement, goes back unchanged after the rollback. A successful `COMMIT` tells the watch the database is back.
- Log lines hold the reference id and the code only, never the message (a Postgres message can quote row values) and never a setting.
- `pgVariables(env)`: the `PG` rule, here so the store and `engine/db/env.ts` share one copy (`engine/db` may import from `engine/src`; the reverse is refused).

### `engine/src/outage/` (Outage alert and push)

`createOutageWatch(raise, log)` gives `failed(component, ref)` and `recovered(component)`. One alert per component until it recovers. If `raise` throws, that is logged with the reference id and the latch stays open, so the next failure tries again. Two small writers for stderr. The components are `database` now and `directory` from M1b.

### `engine/src/record/` (Decision record)

- `appendEvent(tx, input)`: checks and copies the input once (tenant and request ids by `ID_PATTERN`, the event type rule, `at` an ISO time in UTC with milliseconds that reads back the same through `Date`, `payload` a plain object canonical JSON can write, the body at most 64 KiB; each refusal named). Takes a transaction-level advisory lock for the tenant (`pg_advisory_xact_lock(class, key)`, the key from the first 4 bytes of SHA-256 of the tenant id, our code rather than an internal Postgres hash function). Reads the tenant's last row. Builds `body = canonicalize({ tenant_id, seq, event_type, request_id, at, payload })`, the six fields ADR 0006 lists. Hashes, inserts with parameters, returns a frozen `{ seq, hash }`.
- `checkChain(rows)`, pure: `seq` from 1 with no gap, each `prev_hash` the row before's `hash`, each `hash` recomputed, each body canonical (its text equals the canonical form of what it parses to, which also catches a repeated key), each body's fields equal to the row's columns. Returns `{ ok: true, count }` or the first row that fails, with the reason.
- `verifyChain(tx, tenant)`: one statement, rows read once into frozen copies, then `checkChain`.
- It defines its own one-method query interface, so it imports nothing from the store.
- The lock is in the engine so that two writers both succeed. The database's checks and unique constraints refuse a fork whether or not the lock was taken.

### Import scan

`ALLOWED` gains `outage: []`, `store: ['outage']` and `record: ['canonical', 'name-rules']`.

### `engine/db/env.ts` and the harness

`readDbUrl` refuses an environment with a `PG` variable (decision 4). The harness gains `migratedDatabase()`: a new database, its roles, and the real migrations run in-process.

### `.github/scripts/changed-files.mjs` (P-40)

`run(env, readDiff, readBaseMigrations)`; the base list from `git ls-tree -r -z --name-only <BASE_SHA> -- engine/migrations/`, read under the same default-deny rules as the diff. A new `::error` title, `Migration out of order`, that names the file and the highest number on the base. The job summary's Migrations table says why.

### Sweep (`engine/sweep/`)

`suiteOf` maps `engine/migrations/`, `engine/src/store/` and `engine/src/record/` to `db`; `testArgs('db')` adds `test/unit/store/` and `test/unit/record/` (Found 7). New entries use the letter N, about 60.

## One row per scenario

| Scenario or row | Test | Sweep entries (N) |
|---|---|---|
| **The app role can add to the record and read it** | `test/db/record.test.ts`: the app appends three events and `verifyChain` reads them back, ok | SELECT grant dropped; INSERT grant dropped; app not made a member; INHERIT FALSE |
| **The app role can't change the record** (UPDATE, DELETE, TRUNCATE) | `test/db/record-grants.test.ts`: each refused with 42501 as the app; the app's privileges in the whole database equal an exact list (tables, columns, functions); the app can't SET ROLE to the group, alter the table, or turn a trigger off | UPDATE, DELETE or TRUNCATE added to the grant; `GRANT ALL`; INSERT on the whole table; grant to PUBLIC; EXECUTE left to PUBLIC; SET TRUE |
| **An edit made as the owner is found** | `test/db/record.test.ts`: the owner's UPDATE is refused by the trigger; the owner turns it off and edits row 2's body: `verifyChain` reports seq 2 (hash); edits and rehashes row 2: reports seq 3 (link); deletes row 2: reports seq 3 (gap). `test/unit/record/check-chain.test.ts`, each reason, and that the first bad row is the one reported | No-change triggers dropped; each `checkChain` rule dropped; last bad row reported instead of first |
| **Two writers can't fork the chain** | `test/db/record-concurrency.test.ts`: A appends and holds its transaction open; B's append is seen waiting on a lock (`pg_stat_activity`); A commits; B commits; two rows, linked. Without the engine's lock B fails, so the test fails. Raw inserts of one `seq` by two writers: the second refused. With the link trigger off, a repeated `prev_hash`: refused by the unique constraint | Lock removed; primary key dropped; unique `prev_hash` dropped |
| **The first row** | First append: `seq` 1, `prev_hash` 64 zeros. With the trigger off, `seq` 1 with another hash, or `seq` 2 with zeros: refused by the check | Zero hash changed; first-row check dropped |
| **The link check at insert** (decision 3 A) | The app inserts a skipped `seq`, a wrong `prev_hash`, a wrong `hash`, and a body that differs from each column: each refused with `ZT001`. A body with non-ASCII text hashes the same in Postgres and Node | Each rule in `record_chain_link()` dropped; trigger not created |
| **An integrity refusal is logged as one** (change 1) | `test/db/store.test.ts`: a row that doesn't link, through the store, logs `record.integrity` with `ZT001` and the reference id; the owner's UPDATE through the store logs `record.integrity` with `ZT002`; a check violation (23514) logs `store.refused`; none raises an alert | The store reads `ZT001` and `ZT002` as a plain refusal; each trigger raises the default `P0001` instead of its own code |
| **The database is down during a write** | `test/unit/store/`: port 1 (refused) and a local server that never answers (timeout): `StoreUnavailable`, one log line, one alert with the same reference id; a second failure logs again with no second alert; the stderr writers run in a child process. `test/unit/outage/`: the latch, `recovered`, a `raise` that throws. `test/db/store.test.ts`: the connection is ended (`pg_terminate_backend`) after the INSERT and before `COMMIT`: unavailable, alerted, the process lives, and nothing is stored; a refusal (a check violation) logs with no alert; a store that works and one that doesn't share a watch, so a recovery between two failures gives two alerts; an error thrown by `fn` comes back unchanged and nothing is stored | Client listener removed; connect timeout removed; an 08 code read as a refusal; a refusal read as an outage; latch removed; `recovered` never called; the message logged; `fn`'s error wrapped; `COMMIT` after a failure |
| **Input the record refuses** | `test/unit/record/append-input.test.ts`, one case per rule | Each input rule dropped or loosened |
| R1-3 | `test/db/schema.test.ts` | Revoke dropped |
| P-40 | `changed-files.test.mjs`: as functions (below, equal, a repeated number, a name it can't read, `.gitkeep` ignored, an empty base) and on real repos (a branch that adds a migration below one merged to `main` after the branch point). `migrations-folder.test.ts`: a repeated number | Rule off; `<=` to `<`; repeats allowed; unreadable name passes; base read from the merge base |
| P-47 | `env.test.ts` (`PGOPTIONS`, `pgsslmode` in lower case, `PG` alone, and `NOT_PG` and `npm_config_pg` let through) and both scripts end to end with `PGSSLMODE=no-verify` (exit 1, named, no value); `test/unit/store/` for the store | Each check removed; case no longer ignored |
| R2-1 | `env.test.ts`, the recording tests | (H10 is now caught by the recording test as well as the scan) |
| F-1 | `test/db/server-version.test.ts` | none (reports, and holds 16 or later) |
| db:roles and the group (decision 1 A) | `roles.test.ts`: the group's attributes; membership options from `pg_auth_members`; a second run accepts the group; a login named like the group refused; an attribute given by hand (CREATEDB) put back | Group LOGIN; "already there" not accepted; name clash accepted; attribute not put back |

## Threat model edits

- **E2, Planned to Partial.** Built: the grants, the no-change trigger, the link check at insert, the unique constraints and `verifyChain`, each with tests (sweep entries named). Missing, so not Built: the owner and any superuser can turn the trigger off and edit, which the chain shows and doesn't stop (ADR 0005, 0006); deleting the last rows leaves a chain that still verifies until the head is copied elsewhere (E3, Later); nothing runs `verifyChain` on a schedule (P-57). `created_at` is not hashed.
- **E15, new: a database failure during a write goes unseen.** Control: one transaction per action, nothing stored on failure, a log line with a reference id, one outage alert per outage. Partial: built and tested in the engine; nobody is paged before M4; one alert per process; an engine that is down raises nothing.
- **B15:** the number rule (P-40) and its limits.
- **B16:** P-47, R2-1, the store among the "one reader" users, and the group role, with its shared-server limit (P-54).

## Docs

- **ADR 0010:** how a migration names the app (decision 1). **ADR 0011:** the record in Postgres: the body's six fields, what the database checks at insert, the no-change trigger, the column grant, the lock in the engine (decision 3). **ADR 0012:** the database outage alert (decision 2). The ADR index gains three rows.
- **README,** "Local database": run `npm run db:roles` again before `npm run db:migrate` after pulling this; the status line (a record table, no API or app yet).
- **`CLAUDE.md`:** db:roles also makes the group; the sweep's `db` suite now covers `engine/migrations/` and `engine/src/store/` and `record/`; the entry count.
- **M1 plan, drift:** M1-6 has its own plan; the store is `engine/src/store/`, not `db/` (`engine/db/` already holds the scripts, and the module is "Store (Postgres)"); hand-offs to M1-7, M1-8 and M1-11.
- **Intent:** the two lines of P-43.

## Guard files touched

All through the Edit tool, or Write for a new file.

| File | Why | Prompt? |
|---|---|---|
| `engine/migrations/0001_public_schema.sql` | New (R1-3) | Yes, the ask rule |
| `engine/migrations/0002_record_chain.sql` | New | Yes |
| `.github/scripts/changed-files.mjs` | P-40 | Yes |
| `.github/scripts/changed-files.test.mjs` | Its tests | Yes |

Not touched: `.claude/`, `.githooks/`, `ci.yml`, either `package.json`, the lock file, `compose.yaml`, `eslint.config.mjs`, `.gitignore`. No new dependency.

## The spike (first code step, nothing committed)

In the scratchpad, against a throwaway `postgres:18.6` container on `127.0.0.1:55432` with a spike-only password. No `.env`. Stops at the first failure and reports. The container and scratch files are removed afterwards, and the handoff says so.

| # | Checks | Passes when |
|---|---|---|
| 1 | The database owner, not a superuser, runs `REVOKE CREATE ON SCHEMA public FROM PUBLIC` after the superuser granted it | A third role can no longer create a table |
| 2 | `GRANT group TO login WITH INHERIT TRUE, SET FALSE` | The login uses the group's table grants; `SET ROLE` to the group is refused |
| 3 | `CREATE ROLE` of a role that exists, alone and from two sessions at once | The codes are seen (42710, 23505) |
| 4 | A held pool client's backend ended while idle in a transaction, with and without a client listener | With one, the process lives and `COMMIT` rejects (code recorded); without, what happens is recorded |
| 5 | `connectionTimeoutMillis` against a local server that never answers | Rejects within the limit (message and code recorded) |
| 6 | Postgres `encode(sha256(decode(p, 'hex') \|\| convert_to(b, 'UTF8')), 'hex')` against Node's `createHash` | Equal, for an ASCII body and one with non-ASCII characters (built with `String.fromCharCode`) |
| 7 | A column INSERT grant | An insert that leaves `created_at` out works; one that names it gets 42501 |
| 8 | A `BEFORE TRUNCATE` trigger, as the table owner | Refused; the owner can disable its own trigger and then truncate |
| 9 | EXECUTE revoked from PUBLIC on a trigger function | The app's INSERT still fires the trigger |
| 10 | `pg_stat_activity` | A session waiting on `pg_advisory_xact_lock` shows `Lock` / `advisory`; one waiting on another's uncommitted row shows `Lock` / `transactionid` |
| 11 | `RAISE EXCEPTION ... USING ERRCODE = 'ZT001'` in a trigger | `pg` reports the error's `code` as `ZT001` |

Any failure stops the build, and Will is told (change 5). The fallbacks Will would be offered: if 1 fails, the revoke moves to db:roles (the superuser) and R1-3's wording changes; if 2 fails, decision 1 goes to B; if 9 fails, EXECUTE is granted to the group alone; if 11 fails, a code in a class Postgres defines (with a fixed message the store matches) replaces it.

## Build order

1. Branch off an up-to-date `main`. First commit: the two reviewer files, copied by hash (change 4), each hash checked on the source before, the working file after, and the committed blob. On any mismatch nothing more is written and Will is asked. Then the plan commit (this file, as `docs/plans/2026-11-05-m1-6-record-chain.md`).
2. **Will:** start Docker Desktop and `docker compose up -d` (the tests need the local database; the spike uses its own container).
3. Spike. If it fails, stop. Remove its container and scratch files.
4. Migrations, db:roles' group, the harness helper, and their tests.
5. `outage`, `store`, `record`, their unit and database tests, the import list.
6. P-47, R2-1, P-40 (the two guard files through Edit).
7. Sweep: the `judge.ts` changes and the N entries.
8. Docs.
9. Every check under Verification, including `npm run db:roles` and `npm run db:migrate` on the local `ztai` database (both print no secret). One `verifier` run: light, read-only, a few minutes; its `db:*` commands will show as NOT RUN, because its hook allows only `npm run test*`.
10. Both gitleaks scans with `--redact`, push, the PR with the results, the handoff. Then the reviewer and the cold review.
11. After the merge, optional: L-1, a throwaway PR that adds a migration numbered below a merged one, to see CI fail it by name.

No other agents.

## Verification

`npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:hooks`, `npm run db:roles`, `npm run db:migrate` (twice: the second prints `No migrations to run!`), `npm run test:db`, output pasted. The sweep: the N entries, every G and H entry (the `db` suite runs more tests now, and `env.ts` and the harness change), J and L (`judge.ts` changes), the `changed-files` entries of the `hooks` suite, and a sample of the engine suite, with `--markdown` for the PR. The `claude-hooks` suite is untouched, so the full 80-minute run isn't needed; Will can ask for it. CI's `check`, `secrets` and `changes` jobs green, the `changes` job listing the two migrations and the two scripts. `npm test` passes with Docker stopped.

## Not verified, said plainly

- The ten spike checks.
- Whether the CI runner or this machine sets a `PG` variable (decision 4 A). The first runs show it.
- The 23505 path for a parallel group creation: a race can't be forced, so no fixed test covers it.
- Whether advisory locks are shared across databases: not on the explicit-locking page. Nothing here relies on it.
- The 64 KiB body cap and the 5-second connect timeout are picks, not measurements.
- The Azure alert wiring is M4's, read in Microsoft Learn, not tried.
- The Postgres and node-postgres pages were read through a fetch tool, with quotes; the pg and pg-pool facts come from the installed source.
- A fixed 64-hex hash in a test might trip gitleaks' generic rule. The scans run before the push; names avoid the rule's keywords.

## Items

| ID | Kind | Grade | Area | Module | Impact | Issue | Suggested decision and why | When |
|---|---|---|---|---|---|---|---|---|
| #28 P-49 | Docs | Nit | Docs | Intent and plans | Docs | The Roadmap's Next (Nov 4) calls M1-6 the lifecycle; the intent calls it the record | Fix the line; Will chose the intent | The next doc batch |
| #28 P-50 | Gap | Low | Engine | Outage alert and push | Product | Until deploy the outage alert is a line on stderr; nobody is paged | Accept; M4 points an Azure Monitor log search alert at it | M4 |
| #28 P-51 | Gap | Low | Engine | Outage alert and push | Product | One alert per engine process, not per outage; an engine that is down itself raises nothing (log alerts can't see absence) | M4: a heartbeat or metric alert, and one alert across instances | M4 |
| #28 P-52 | Gap | Low | Engine | Store (Postgres) | Product | The store connects without TLS. A deployed database needs certificate-checked TLS | Add it with the deploy's connection settings | M4 |
| #28 P-53 | Gap | Low | Engine | Decision record | Product | A transaction that holds a tenant's lock stops that tenant's appends until it ends. Since review round 1 the store's query timeout (10 s) ends a waiting append as an outage, so a stuck lock pages as a database outage (reasoned for a lock wait); a lock timeout of its own would name it | Set a lock timeout, and how long a transaction may stay open, when intake, the first caller, is built | M1-8 |
| #28 P-54 | Gap | Low | Engine | Store (Postgres) | Workshop | (Decision 1 A) In the local server, `ztai_app_group` is shared by the real database and every test database; a sweep mutation of db:roles can change it until the next run | Accept, named in B16: attributes aren't inherited, SET is off, db:roles puts them back | This PR |
| #28 P-55 | Gap | Low | Workshop | CI | Workshop | P-40's rule compares with the base commit the event names, so a migration merged after that isn't seen until the branch is updated; and it first runs on the PR after this one | Accept; update the branch before merging. L-1 after the merge | After the merge |
| #28 P-56 | Hardening | Low | Engine | Decision record | Product | Event types follow a pattern, with no list | Intake defines the list | M1-8 |
| #28 P-57 | Gap | Low | Engine | Decision record; Friction reports | Product | `verifyChain` runs only when called, and a failed check, or a `record.integrity` refusal, files a friction report only from M1-11 (ADR 0007) | Wire the call and both reports there; a schedule with the record reviewer (backlog) | M1-11 |
| #28 P-58 | Gap | Nit | Engine | Store (Postgres) | Product | The pool's listener for an idle client's error (`store.idle_client_error`) has no test; without it Node would end the process (pool docs) | A test that ends an idle client's backend and sees the process live and the line logged, with a sweep entry | Fix day 2 |
| #28 P-59 | Gap | Low | Workshop | Verifier agent | Workshop | In auto mode the verifier can run no test command: its hook rewrites the command to start at the repo root, auto mode gives no verdict on a call a hook changed, and the rewritten text then fails the hook's own character rule (the quotes). Seen in M1-6's verifier run, 2026-11-05 | Read the auto mode docs on hooks that change input, then decide: let the hook accept its own rewrite, or run the verifier outside auto mode. The hook is a guard, so turning it off is not the fix | Guard hardening PR |
| #28 P-60 | Gap | Low | Engine | Store (Postgres); Outage alert and push | Product | A bug in the engine that Postgres answers with a class 08 code, such as `08P01` for a wrong number of parameters, is read as an outage and pages (reasoned, not tested) | Class `08P01` as a refusal, with a test, once intake gives the store real callers | M1-8 |
| #28 P-61 | Gap | Low | Engine | Store (Postgres) | Product | Found in round 3, not in the review. The work can send transaction control through `tx.query` (`COMMIT`, `ROLLBACK`, `BEGIN`), or several statements in one text (with no parameters pg uses the simple protocol, which takes more than one). Rows written after the work's own COMMIT are stored even if `withTransaction` then fails, so "all or nothing" no longer holds (reasoned, not tested) | Refuse transaction control in `tx.query`, or always send statements the extended way (one statement each), with a test, when intake gives the store real callers | M1-8 |

## Drift from the plan

Recorded here as the build goes.

- **Build step 2 wasn't needed:** Docker Desktop (29.9.2) was running and the local database was up and healthy.
- **The spike passed all eleven checks** on 2026-11-05, Node 24.21.0, `PostgreSQL 18.6 (Debian 18.6-1.pgdg13+2)`, the pinned image on `127.0.0.1:55432`. What it showed:
  - Check 3: `CREATE ROLE` of a role that exists gives `42710`; two sessions at the same moment give `23505` to the second.
  - Check 4: with no listener on the held client, the process ended (`Unhandled 'error' event`). With one it lived; the failed `COMMIT` had no code ("Client has encountered a connection error and is not queryable"), and `57P01` came only on the client's error event. So the store logs the event's code when the statement has none.
  - Check 5: a pool connect against a server that never answers failed in 315 ms with no code ("Connection terminated due to connection timeout"), which the plan's rule reads as an outage.
  - The container, its anonymous data volume (created 41 seconds before, so the spike's own) and the scratch files were removed.
- **`classify` asks whether Postgres answered** (`pg.DatabaseError`) before it reads a code as a SQLSTATE. A Node code such as `EPIPE` is five capital letters, the same shape.
- **The table's constraints are named** (`record_chain_pkey`, `record_chain_no_fork`, `record_chain_first_row`), so a test can tell which one refused a row. The column checks keep Postgres's default names.
- **`GRANT ... WITH INHERIT TRUE, SET FALSE` run again puts back a SET option given by hand,** seen in `roles.test.ts`; `db:roles` needs no REVOKE first.
- **The CI order rule reads the base list only when the PR adds a migration,** so a PR that adds none never runs `git ls-tree`.
- **A test file name:** the record's input rules and the append are in `engine/test/unit/record/append.test.ts`, not `append-input.test.ts`.
- **113 sweep entries, N1 to N113,** more than the plan's "about 60": each column check, each trigger rule, each grant, each `checkChain` rule, each input rule of the record and the store, and each of the group's attributes has its own. N93 to N113 came after the verifier's run (below). G28, G30 to G34, G58 and H10 follow the code they mutate; G30 to G34 now name the login roles' whole attribute list, since the group's list holds the same words.
- **Two tests changed while writing the entries,** so each catches by name: the never-answering server test races its own 5-second limit (with no connect timeout it would only have hung), and the other-tenant case in `check-chain.test.ts` uses a chain that is right for the other tenant (the old case also broke the body, so dropping the tenant check passed).
- **Three code commits, not one per step:** the engine (`0103567`), the CI rule (`c122f80`) and the sweep (`5180069`). The first two leave `sweep-entries.test.ts` red on eight find texts; the third puts it right.
- **Not covered by a test:** the pool's listener for an idle client's error (E15 says so).
- **Threat row B15** now records L-3 as passed (2026-11-04), from the registry update copied in this PR. The threat model's "Last Updated" moves to November 2026.
- **The sweep, two runs, Windows, Node 24.21.0, Postgres 18.6:**
  - At `5180069`, N1 to N92: 90 caught by a fixed test, 2 survived (N36, N81), 0 did not complete, 0 stale, 0 slow. Baselines: db 4.3 s, engine 3.7 s, hooks 6.1 s. Both survivors were gaps in the tests, not in the controls. N36 (the group can log in): the group already existed in the local server, so no run created it, and the put-back test checked one attribute; it now checks all of them. N81 (a body with other fields than the six): the case put a key out of order, so the canonical check caught it first; the cases now stay canonical. Fixed in `1a9b821`.
  - At `44b4020`: N36, N81, N85 to N92, every G and H entry (the `db` suite runs more tests, and `env.ts`, `roles.ts` and the harness changed), J1 to J9 and L1 to L5 (`judge.ts` changed), every entry on `changed-files.mjs` (D37 to D64, D78 to D80, G50 to G62), and S1, S3, X1, A1, F1 from the engine suite: 151 of 151 caught by a fixed test, 0 slow. Baselines: engine 3.9 s, hooks 6.0 s, db 4.2 s, claude-hooks 18.8 s. H10 is now caught by the harness's recording test as well as the scan (#26 R2-1).
  - Between the first two runs the put-back test only gained assertions, but one body case in `check-chain.test.ts` was replaced by two. So the check-chain entries ran again on the new tests, at `dbdedec`: N77 to N84, 8 of 8 caught by a fixed test, 0 slow (db baseline 4.6 s). The whole list was not run; the `claude-hooks` suite is untouched by this PR.
- **The verifier's run, at `8236c49`, read only.** It ran no test command: in auto mode its hook rewrites each test command to start at the repo root, auto mode gives no verdict on a call a hook changed, and the rewritten text then fails the hook's own character rule (Item #28 P-59). Every result below is from its reading. What it found, and what this PR did:
  - **A bug: a failed statement the work caught was reported as a success.** Postgres answers COMMIT on a transaction with a failed statement with a ROLLBACK and no error. The store now keeps the first failed statement and fails the transaction with it, even when the work caught it. Test, N110.
  - **A failure to connect with a code (`28P01`, `28000`, `3D000`) was a refusal,** so a wrong password or a missing database would page nobody. A failure to connect is now an outage whatever its code. This goes beyond decision 2 as written; ADR 0012 and E15 say so. Test (a wrong password gives `28P01`, logged, one alert), N111. Its other half, a class 08 answer to an engine bug (`08P01`) paging as an outage, is Item #28 P-60.
  - **Claims stronger than their tests.** E2 and ADR 0010 said "any privilege in the database" and "an exact list"; the test covered grants on what `public` holds, the schema and the database, for the app, its group and PUBLIC, and the grant scan read only the first name after `TO`. Added: a test that the app is a member of its group alone and the group of nothing (a predefined role such as `pg_read_all_data` shows in no table's list), and a scan that reads every name in a list. E2 and ADR 0010 now say what is covered. N97, N98.
  - **Rules with no entry, or no test that fails alone:** `checkChain`'s body tenant and seq checks (new cases that keep the body canonical), its request id and payload rules, the record's plain-object, getter, payload and canonical rules, the group's other four attributes, and the store's checks on its parts. N93 to N96, N99 to N109.
  - **Nits fixed:** a base list holding a file whose number can't be read is now refused, not skipped (N113); a `tx` kept after its transaction ended is refused (`TransactionEnded`, N112); B15's wording on what the real repos cover.
  - **Differences from the plan the earlier notes missed:** `test/db/store.test.ts` tested a refusal with `SELECT 1 / 0` (22012), where the plan named a check violation; a 23514 case through the store is added (a linking row over the body cap). `checkChain` takes the tenant: `checkChain(tenantId, rows)`, with the reasons `columns` and `unreadable`, and `RecordReadError` for a last row it can't read. One stderr writer, `stderrLine`, serves the alert and the log line, where the plan said two. The link trigger also refuses a body that isn't JSON and one that isn't an object (ADR 0011 names them now). `createStore` refuses a timeout outside 1 to 60000 ms, with `StoreConfigError`. The harness gained `testStore()` and `partsOf()`. The case for a login named like the group is in `env.test.ts`, not `roles.test.ts`. The idle-client log line is `store.idle_client_error`. E2 names P-53.
  - **Not changed:** the M1 plan's module table still says `db/` for database access, and its drift note says why the store is `engine/src/store/`.
  - **The fixes after the verifier's run had no second read by it;** the review reads them.
- **The sweep's third run, at `4a7d775`:** the store's entries (N47 to N62), the CI order rule's (N85 to N92), the new N93 to N113, the grant and group entries (N28 to N37) and G58: 56 of 56 caught by a fixed test, 0 slow (baselines: hooks 6.2 s, db 4.1 s). Each new entry was caught by its own test. So every N entry, N1 to N113, has been caught by a fixed test on the code it mutates now.
- **The shared group after a sweep.** The third run ended with N37 (the group can create databases) as its last database entry, so the local server's `ztai_app_group` could have kept `CREATEDB`. An unmutated `npm run db:roles` put it back, and the group test passed after it. Item #28 P-54 is this; it argues for ending a sweep with an unmutated `db:roles`, or running the database suite last.
- **The PR is #28, not the #27 this plan first guessed.** #27 was the throwaway PR of live check L-3 (Nov 4). The plan, the threat model, the ADRs, `CLAUDE.md`, the code comments and the Item ids follow GitHub's number. The commit messages say #27: they aren't rewritten (no force push), as in M1-5. The registry update copied by hash in `f5110f3` names M1-6 "#27" in its fix-day line; that is the reviewer's to correct, in the record's registry update.
- **Review round 1 (Will: fix R1-1 to R1-3 and R1-5 to R1-10 here; Open item 2 is A, a failure to connect stays an outage):**
  - **R1-1 (High): the link trigger took bodies `verifyChain` refuses,** as the app: a repeated top-level key, extra fields, a `payload` that isn't an object, a bad `at`. `record_chain_link()` now refuses each with `ZT001`: the top-level keys are exactly the six; no repeated key (the key counts of `body::json` and `body::jsonb` differ); `payload` is an object; `at` matches the time pattern. Tested as the app (N114 to N117). A body missing a field now meets the six-fields rule first, so that case's expected message moved. ADR 0011 and E2 now say the database checks the body's fields, and `verifyChain` its exact canonical spelling.
  - **R1-2 (High): no query timeout.** A backend that stops answering after connect held a write with no log or alert (the reviewer saw a statement held 20 s). `createStore` sets pg's `query_timeout` (`queryTimeoutMillis`, 10 s by default, 1 to 600000); a statement past it is an outage. Tested with `pg_sleep(5)` against a 300 ms timeout: `StoreUnavailable`, one alert, the write ends early (N118, and N125 for the bound). E15 no longer says a write "can't hang". P-53 now notes that a stuck lock wait ends at the query timeout and pages as an outage (reasoned for a lock wait).
  - **R1-3: a statement that failed wins over an error the caller's code throws after it,** so an outage still alerts. Tested both ways, a refusal and a dropped connection (N119). ADR 0012 updated.
  - **R1-5:** a log that throws still gives `StoreUnavailable` and one alert (N120). **R1-6:** `verifyChain`'s unreadable result and its tenant-id refusal (N121, N122). **R1-7:** a body under the cap in characters and over it in bytes, in `append.test.ts`, `record.test.ts` and `test/db/store.test.ts` (N123, N124). **R1-8:** N100 now reads the getter. **R1-9:** the privilege test leaves out only `pg_catalog` and `information_schema`, schemas included, and names objects with their schema. **R1-10:** the script-running helpers in `env.test.ts` and `harness.ts` drop every `PG` name from the copied environment; the tests that set one still do.
  - **Parked, no change:** R1-11 (parallel test files share the group), R1-12 (the 300 ms sleep behind N55), R1-13 (Nits).
  - **The sweep's fifth run, at `6606ade`: every N entry, N1 to N125,** since the migration, the store, the harness and several tests changed: 125 of 125 caught by a fixed test, 0 slow (baselines: db 4.6 s, engine 3.9 s, hooks 6.0 s). Each round 1 entry was caught by its own test. An unmutated `npm run db:roles` afterwards put the shared group back, and the group test passed.
- **Review round 3, from the cold review (Will: fix C-1, C-4 and C-6 here; Gap rows for C-10 and C-8; no other changes):**
  - **C-1 (High): a statement the work started and didn't wait for could fail after the store's check,** so COMMIT rolled back with no error and `withTransaction` returned success with nothing stored (the reviewer reproduced it). The store now looks for a failed statement after COMMIT, and fails unless COMMIT's answer (`result.command`) is `COMMIT`. pg sends a client's statements one after another, so the un-awaited statement's answer is in before COMMIT's. Tested with an un-awaited failing statement (`StoreRefused`, its own code `22012`, nothing stored), and with COMMIT answered by ROLLBACK and no failed statement: the test makes pg's `Client` send ROLLBACK in COMMIT's place, so the answer is the database's own (N126).
  - **Drift from the reviewer's wording on C-1:** the reviewer asked to check again after COMMIT. The check before COMMIT is gone, not kept: the one after COMMIT sees everything it saw, with the same result, so no test could fail without it and its sweep entry would survive. N110 now points at the check after COMMIT, and is caught by the test for a caught statement and by the new one. N112's find text follows its new indent.
  - **A choice the review didn't make:** a COMMIT answered with anything but COMMIT, with no failed statement to explain it, is an outage (`NOT_COMMITTED`, logged as `store.unavailable`, one alert), as an error the store can't read is. Will can make it a plain refusal instead.
  - **C-6 (Low): the isolation level is pinned.** `BEGIN ISOLATION LEVEL READ COMMITTED`. Tested with the app role's default set to repeatable read in the test database: a new session of the app's shows `repeatable read`, a store transaction shows `read committed`, and two appends at once both commit (N127). The two-writer steps moved into a helper that both concurrency tests use.
  - **C-4 (Low): `readEvent` refuses a payload that holds U+0000,** in a text or a key, at any depth, with `RecordInputError`; a backslash followed by `u0000` as text is still taken. Through the store it is now an input error with nothing logged, where the database refused it as `ZT001` and the store logged `record.integrity` (N128).
  - **C-10 and C-8 are Gap rows:** E16 (the database draws no line between tenants; row-level security later, M1b or M4) and E17 (the app can create large objects). For E17 a probe outside the repo, on 2026-11-06, created and read back a one-byte large object as the app on Postgres 18.6, matching the reviewer. It is not a test in the repo.
  - **Docs that follow the code:** E2, E15, and one sentence each in ADR 0011 (the lock needs Read Committed) and ADR 0012 (COMMIT's answer).
  - **The sweep's sixth run, at `ed2a522`: every N entry, N1 to N128,** since the store, the record and the shared concurrency test changed: 128 of 128 caught by a fixed test, 0 slow (baselines: db 4.4 s, engine 3.6 s, hooks 6.3 s). Each round 3 entry was caught by its own test. An unmutated `npm run db:roles` afterwards put the shared group back.
