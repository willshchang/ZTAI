# Plan: M1 engine core (policy, lifecycle, record)

Accepted by Will on 2026-10-04, with changes. The changes are folded in below and listed under "Changes at acceptance".

## Context

M0 is merged: repo, hooks, CI, threat model, ADRs 0001 to 0003. `engine/` holds one constant and one smoke test. M1 builds the engine core from the proposal (B2, B3, B5, B6, with the B8 rows tagged M1 and the B9 build rules).

Decided with Will on 2026-10-04:

- **Core only.** M1 builds typed functions over Postgres, tested directly. The HTTP routes of B4 and Entra token checks get their own plan (M1b) before M2. Role and entitlement checks live in the core, so a route can't skip them later.
- **Migration tool:** node-pg-migrate.
- **Mutation testing:** hand sweeps in each safety PR (as in M0), then StrykerJS with a CI threshold as the last PR.

Three things Will requires in M1 that the proposal did not list, so PR 1 writes them into Part B first ("if Part B doesn't list it, Mark 1 doesn't build it"):

1. Friction reports in the engine core.
2. A threat model row for misuse of the kill switch.
3. The base policy rules (already in B5; M1 builds and tests them).

What "core only" means for trust: every core function takes an `Actor` (`kind`, `id`, `roles`). In M1 the caller supplies it, and tests build it by hand. Proving the actor is real is M1b's job (Entra tokens). Threat rows that depend on the API are marked Built for the core part only.

## Modules, with two lines each to sketch from

All under `engine/src/`. Tests mirror them under `engine/test/unit/` (no database) and `engine/test/db/` (needs Postgres).

| Module | Folder | In two lines |
|---|---|---|
| Canonical JSON | `canonical/` | Turns a value into one exact string: keys sorted, no spaces, so the same data always gives the same bytes. Refuses anything it can't write one way only (floats, duplicate keys, odd Unicode). |
| Fingerprint | `canonical/` | SHA-256 over the canonical action, its parameters and the blast radius list. Free text and model-written text are never passed in, so they can't change it. |
| Request shape | `request/` | The one shape every request is turned into: who asks (person or agent, on behalf of whom), type, action, params, reason. A validator refuses unknown fields and unknown types. |
| Policy interface | `policy/types.ts` | A pure function: request plus facts in, tier plus entitled set plus rule name out. No database, no network, no model (ADR 0003). |
| Base rules | `policy/base.ts` | The five rules every type inherits, run around every type policy by the registry, so a new type can't opt out. Outcomes combine by "strictest wins", which is how Blocked always wins. |
| Type policies | `policy/access.ts`, `policy/agent-permission.ts` | One file per request type: which groups are allowlisted, which tier each gets, which team may decide, and the blast radius list. Plain data plus a small function. |
| Policy version | `policy/version.ts` | Reads the policy's git commit from `ZTAI_POLICY_COMMIT` and refuses to start without a 40-character hash. Gives the `policy:<rule>@<commit>` string for the record. |
| Directory (facts) | `directory/` | Answers "is this requester known, who owns this agent, who is in this team". M1 has a static list for the lab; Entra backs it later behind the same interface. |
| Database access | `db/` | One `pg` pool and a `withTransaction` helper. Every query uses parameters, never string building. |
| Record chain | `record/` | Appends one event: hash = SHA-256 of the previous hash plus this event's canonical text. `verifyChain` walks it and reports the first row that doesn't link. |
| Lifecycle states | `lifecycle/states.ts` and a migration | The B2 state diagram as a table of allowed moves. A database trigger refuses any move not in the table, and any new row that doesn't start as `received`, so a bug in the code can't skip a state. |
| Intake | `lifecycle/submit.ts` | Stores the request as `received`, runs policy, moves it to `auto_approved`, `pending` or `blocked`, and writes the record, all in one transaction. A repeat with the same idempotency key and the same content returns the first request; the same key with different content is refused. |
| Decisions | `lifecycle/decide.ts` | Approve, Decline, Escalate, Circle back. Checks the actor is in the entitled set and passes the base rules, checks the fingerprint the approver saw, then changes state and writes the record together. |
| Approvals | `lifecycle/approvals.ts` | An approval row holds the fingerprint, an expiry and `used_at`. `consumeApproval` is one UPDATE that only succeeds once, for the same fingerprint, before expiry. |
| Expiry | `lifecycle/expire.ts` | Moves `pending` requests past their time to `expired` and records it. Takes a clock as input so tests don't wait. |
| Kill switch | `killswitch/` | One row per tenant: paused or not. Only a person with the Owner or Security role can change it, a reason is required, and every change and every refused attempt is recorded. |
| Friction reports | `friction/` | An "I'm stuck" report: what I was given, what I needed, what I got, what I did instead. Stored and chained like any event, and the engine always takes the stricter path when it files one. |

## Design details

**Base rules (B5) and where each is enforced**

| Rule | Enforced in | How |
|---|---|---|
| Unknown requesters blocked | `evaluate()` | Requester not in the directory, unknown request type, or an agent asking for a type outside its allowed list: Blocked |
| Pending caps | Intake, before a request is stored | The identity's open requests are counted. At or over its cap the new request is refused with a clear reason, no request row is created, and an `alert.raised` event for the owner goes on the record. There is no held state |
| Blocked always wins | `combine()` | Outcomes are ordered blocked > escalation > auto-approve. Any rule that says Blocked ends it, whatever the type policy says |
| No self-approval | `mayDecide()` and the entitled set | The decider can't be the requester or the "on behalf of" person. The requester is also removed from the entitled set |
| No approving your own agent | `mayDecide()` and the entitled set | The decider can't be the owner of the requesting agent |

One test loops over every registered request type and checks the rules, so a new type is covered the day it is added.

**Lifecycle held by the database.** Three controls, each with its own test:

- A `BEFORE UPDATE` trigger on `requests` refuses any state move that is not in `request_transitions`.
- A `BEFORE INSERT` trigger refuses a new row whose state is not `received`.
- Request content is immutable after insert: type, action, params, requester, on behalf of (and the other columns that describe what was asked). The app role gets `UPDATE` on the columns that legitimately change only (state, tier, rule, policy version, expiry and the like), by a column-level grant. A test tries to change each locked column under the app role and expects a refusal for every one.

**Idempotency keys.** Scoped to (`tenant_id`, requester, key), held by a unique constraint. A repeat with the same key and the same canonical content returns the first request and creates nothing. A repeat with the same key and different content is refused. Both cases, and the same key used by two different requesters, have tests.

**Kill switch (M1 scope: pause all auto-approvals).** While paused, a request the policy would auto-approve goes to `pending` for the type's team instead. Pausing is the strict direction; resuming is the risky one, so both need the role and a reason. Agents can never change it (`kind` must be `person`).

**Friction report shape (eval-shaped).** `reporter` (agent id or `engine:<module>`), `stage`, `request_id` (optional), `input` (canonical, structured), `expected`, `observed`, `blocked_on` (`missing_fact`, `unknown_type`, `ambiguous_rule`, `conflicting_rules`, `invalid_input`, `other`), `tried`, `outcome_taken`. Input plus expected plus observed is a test case, so a report can become a permanent eval later (B9). Rules: filing a report never grants anything; free text has a size cap and is never read by policy or put in a fingerprint; a per-identity cap stops flooding. Engine call sites in M1: unknown request type, a missing fact (agent with no owner), a refused state change, a chain that fails to verify. See ADR 0007.

**Record chain.** Columns: `tenant_id`, `seq`, `event_type`, `request_id`, `body` (the canonical text that was hashed), `prev_hash`, `hash`, `created_at`. `UNIQUE (tenant_id, seq)` and `UNIQUE (tenant_id, prev_hash)` make the database refuse a fork. A transaction-level advisory lock per tenant keeps two writers from colliding. The app role gets `INSERT` and `SELECT` only; the test also tries `TRUNCATE`. The first row's `prev_hash` is defined in ADR 0006.

**Two database roles.** `ztai_owner` runs migrations and owns the tables. `ztai_app` is what the engine connects as: no DDL, no write on `request_transitions`, insert and read only on `record_chain`. A small script (`npm run db:roles`) creates the app role from env values, the same way locally and in CI. The script never prints a secret value: not the password, not a connection string that holds one.

**Tables in M1:** `requests`, `decisions`, `approvals`, `agents`, `record_chain` (B3), plus `request_transitions`, `kill_switch`, `friction_reports` (new, added to B3 in PR 1). `executions` comes in M2 and `devices` in M3. Every table has `tenant_id`.

**Migrations never change once merged.** Two parts, both in PR 5:

- An `ask` rule on `Edit(/engine/migrations/**)` in `.claude/settings.json`, so Will sees every migration edit Claude makes. The `protect-paths` hook is not changed.
- A CI check that fails if a PR modifies, deletes or renames a migration file that exists on `main`. Adding a new file passes. The check has its own tests and sweep.

**Policy commit.** Local runs use whatever `ZTAI_POLICY_COMMIT` is set to and tests use a fixed value. CI and deploy set it from the checked-out commit.

**Tests.** `npm test` stays database-free (`engine/test/unit/`). `npm run test:db` runs `engine/test/db/` and fails, not skips, when the database URL is missing. The verifier's hook already allows `npm run test*`.

## Library and config choices, checked

| Choice | Version seen | Why | Source |
|---|---|---|---|
| `pg` (node-postgres), no ORM | 8.23.1, MIT | Docs list Node 24 as supported, ESM imports, pool, parameterised queries. SQL stays visible, which suits a schema where permissions and triggers are the control | https://node-postgres.com/ , https://node-postgres.com/features/queries , https://node-postgres.com/features/transactions |
| `@types/pg` | 8.23.1 | Types for the above | https://www.npmjs.com/package/@types/pg |
| `node-pg-migrate` | 9.0.0, MIT, peer `pg <9` | Each migration runs in a transaction, takes a lock, checks order. `export const down = false` marks a migration as forward only | https://salsita.github.io/node-pg-migrate/getting-started , https://salsita.github.io/node-pg-migrate/cli , https://salsita.github.io/node-pg-migrate/migrations/ |
| Postgres 18 (`postgres:18.6` image) | 18.6 is current, supported to Nov 2030 | Latest supported major. From 18 the volume mounts at `/var/lib/postgresql`, not `/var/lib/postgresql/data` | https://www.postgresql.org/support/versioning/ , https://hub.docker.com/_/postgres |
| `compose.yaml` | n/a | One service, port bound to `127.0.0.1:5432` only, named volume, `pg_isready` healthcheck, password from `.env` | https://docs.docker.com/reference/compose-file/services/ |
| Postgres in CI | n/a | A service container on the `check` job with a health check, then migrate, then `test:db` | https://docs.github.com/en/actions/tutorials/use-containerized-services/create-postgresql-service-containers |
| Env loading | Node 24 | `node --env-file-if-exists=.env`, stable since 24.10. No dotenv package | https://nodejs.org/api/cli.html |
| Canonical JSON: own code, RFC 8785 rules | n/a | About 40 lines, limited to strings, safe integers, booleans, null, arrays and objects, so the hard number rule never applies. No dependency in the fingerprint path. (`canonicalize` 5.1.0 is the library alternative) | https://www.rfc-editor.org/rfc/rfc8785 |
| SHA-256 | Node built in | `node:crypto` `createHash` | https://nodejs.org/api/crypto.html |
| Validation: own code in M1 | n/a | A handful of shapes, default deny on unknown fields. A schema library is weighed in M1b with the HTTP layer | n/a |
| Append-only and column-level grants | n/a | Tables give `PUBLIC` nothing by default; privileges are per role and table; `UPDATE` can be granted on named columns; `TRUNCATE` is its own privilege | https://www.postgresql.org/docs/current/ddl-priv.html , https://www.postgresql.org/docs/current/sql-grant.html |
| Lifecycle triggers | n/a | `BEFORE INSERT` and `BEFORE UPDATE` row triggers read `OLD` and `NEW` and raise an error to refuse | https://www.postgresql.org/docs/current/plpgsql-trigger.html |
| Chain write lock | n/a | `pg_advisory_xact_lock`, released when the transaction ends | https://www.postgresql.org/docs/current/explicit-locking.html |
| Test runner | Node 24 | `node --test` with glob patterns, as in M0 | https://nodejs.org/api/test.html |
| StrykerJS with the TAP runner | 10.0.0, needs Node 22+ | The TAP runner docs name Node's built-in test runner. `thresholds.break` fails the build under the score | https://stryker-mutator.io/docs/stryker-js/tap-runner/ , https://stryker-mutator.io/docs/stryker-js/configuration/ |

Runtime dependencies added to `engine`: `pg` only. Dev: `@types/pg`, `node-pg-migrate`, and Stryker in the last PR. TypeScript stays at `~6.0`.

**Not verified, said plainly**

- The docs were read through a summarising fetch, so PRs will say "per the docs" with the link, not quote.
- node-pg-migrate: how it loads migration files in an ESM package on Node 24, its programmatic runner, and its plain `.sql` file format were not confirmed. PR 5 starts with a short spike. Plan A is `.js` migrations that hold raw SQL through `pgm.sql`. If the tool fights the setup, the fallback is a small runner of our own and ADR 0004 is superseded in the same PR.
- Stryker with Node's type stripping (no `tsx`, no build step) is not confirmed. PR 12 starts with a spike and can be dropped without blocking M1.
- Docker on this machine: the M0 plan found it present. It was not rechecked for this plan, so it is on the by-hand list.
- Whether Dependabot can bump the Postgres image tag in `compose.yaml` and the workflow. Until checked, it is raised by hand like gitleaks.
- Postgres 19 is due around now. The versioning page showed 18 as the newest on 2026-10-04.

## ADRs M1 needs

| # | Decision | Lands in |
|---|---|---|
| 0004 | Migration tool: node-pg-migrate, forward only, merged migrations never change | PR 1 |
| 0005 | Database access: `pg`, no ORM, two roles (owner migrates, app runs), lifecycle and request content held by the database | PR 1 |
| 0006 | Canonical JSON, the fingerprint and the chain hash: RFC 8785 rules on a limited value set, SHA-256, what is and isn't hashed, the first row's `prev_hash` | PR 1 |
| 0007 | Friction reports: shape, who may file, stricter-path rule, how they become evals | PR 1 |
| 0008 | Mutation tooling: StrykerJS, which folders, the threshold | PR 12 |

## PR split and order

Twelve small PRs, each on its own branch off an up-to-date `main`. Pure code first (no Docker needed), then the database, then the features that need both.

| # | Branch | What | Threat rows touched |
|---|---|---|---|
| 1 | `docs/m1-engine-core` | This plan, ADRs 0004 to 0007, proposal edits, new threat rows as Planned | E10, E11 added; P1 and E7 retagged (core in M1, API in M1b) |
| 2 | `feat/canonical-fingerprint` | Canonical JSON, fingerprint, request shape and validator | P3 (fingerprint part) |
| 3 | `feat/policy-base-rules` | Policy interface, base rules, `combine`, registry, policy version, directory interface with the static list | P2, E7 (unknown part), E8 |
| 4 | `feat/policy-request-types` | Access and Agent permission policies, blast radius lists, the all-types test | P9, E6 (rule string) |
| 5 | `chore/local-postgres` | `compose.yaml`, `pg`, node-pg-migrate spike, `db:migrate` and `db:roles` scripts, test harness, CI service container, `CLAUDE.md` commands, the `ask` rule on migrations, the CI check that merged migrations don't change | New build pipeline row for changed migrations |
| 6 | `feat/record-chain` | `record_chain` migration and grants, append, `verifyChain` | E2 |
| 7 | `feat/lifecycle-schema` | `requests`, `decisions`, `approvals`, `agents`, `request_transitions`, both triggers, column-level grants, `states.ts`; tests try every pair of states, a non-`received` insert, and every locked column | Lifecycle (B2) |
| 8 | `feat/intake` | `submitRequest`: idempotency key, pending cap refusal with `alert.raised`, policy, record in one transaction | P8, E6 (record part), E7 |
| 9 | `feat/decisions` | Approve, Decline, Escalate, Circle back, `consumeApproval`, expiry | P1 (core), P2, E1 |
| 10 | `feat/kill-switch` | `kill_switch` migration, `setKillSwitch`, intake honours it | E10 (core) |
| 11 | `feat/friction-reports` | `friction_reports` migration, `fileFriction`, the engine call sites, caps | E11 |
| 12 | `test/stryker-mutation` | Spike, config on `policy/`, `canonical/`, `record/`, CI step with a break threshold, ADR 0008 | B9 rule met |

Every code PR: tests, a hand mutation sweep with the count in the PR body (restored from backup copies, never `git checkout --`), the threat row updated in the same PR, drift notes added to this plan.

**PR 1 edits, listed.** Proposal: friction reports added to Part B (a B2 note and a B3 row), the kill switch misuse row and the friction row added to B8, the three new tables in B3, B4's pending cap wording changed from "held" to "refused", the milestone line gains M1b (API and sign-in), a change log line. `THREAT_MODEL.md`:

- **E10, misuse of the kill switch.** Where: `POST /admin/kill-switch` and the core function behind it. Threat: someone outside Owner and Security flips it; a stolen Owner or Security session resumes auto-approvals mid-incident, or pauses them to flood approvers; an agent flips it; a change goes unnoticed. Control: role check in the core with default deny, person only, reason required, every change and refused attempt on the record, pause is the strict direction. Status: Planned (M1 core, M1b route, M3 alert).
- **E11, friction reports misused**: flooding, or text that tries to steer a person or a model. Control: per-identity cap, size cap, structured fields, text never read by policy or hashed into a fingerprint, filing never grants. Status: Planned (M1).

## What Will installs or runs by hand

| When | Step |
|---|---|
| Before PR 5 | Docker Desktop running: `docker --version` and `docker compose version`. Install guide if needed: https://docs.docker.com/desktop/setup/install/windows-install/ |
| Before PR 5 | Check nothing else uses port 5432 |
| With PR 5 | Create `.env` at the repo root. Claude gives the variable names only (`POSTGRES_PASSWORD`, `ZTAI_APP_PASSWORD`, `DATABASE_URL`, `APP_DATABASE_URL`); Will picks local values. Claude never reads the file |
| With PR 5 | `docker compose up -d`, then `docker compose ps` shows healthy |
| With PR 5, and after each PR that adds a migration | `npm run db:roles` (once), `npm run db:migrate`, `npm run test:db` |
| For a clean database | `docker compose down -v` (wipes the volume), then up, roles, migrate again |
| Each clone | `git config --get core.hooksPath` prints `.githooks` |
| Each PR | Claude runs both gitleaks scans before the push and puts the results in the PR body. Will runs the review in a fresh session. Will merges; Claude shows the exact steps first |

No API keys, no Entra setup and no Azure in M1.

## Agents

None are needed to build this. Per code PR, one `verifier` run (light, read-only, a few minutes) before the PR opens. Reviews run in a fresh session of Will's, or one read-only reviewer subagent per PR if Will says so.

## Verification

- Every PR: `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:hooks`, output pasted. From PR 5 also `npm run db:migrate` and `npm run test:db`, and CI runs the same against its service container.
- PR 2: the RFC 8785 sample values give the expected strings; two requests that differ only in reason text have the same fingerprint; one changed parameter changes it.
- PR 3 and 4: each base rule broken in turn fails a test; the all-types test fails when a type is registered without the base wrapper.
- PR 5: the CI check fails on a branch that modifies, deletes or renames a migration that is on `main`, and passes when one is added. `db:roles` output holds no secret value.
- PR 6: under the app role, `UPDATE`, `DELETE` and `TRUNCATE` on `record_chain` are refused; an edit made as the owner is caught by `verifyChain`; removing a grant line or a unique constraint fails a test.
- PR 7: all 13 by 13 state pairs tried against the database, only the B2 moves pass; an insert in any state but `received` is refused; an update of each locked column under the app role is refused; dropping either trigger or widening the grant fails a test.
- PR 8: same key and same content returns the first request; same key and different content is refused; the same key from another requester is its own request; over the cap the request is refused, nothing is stored in `requests`, and `alert.raised` is on the record.
- PR 9: a second `consumeApproval` fails; a wrong fingerprint fails; an expired approval fails; requester and agent owner are refused as deciders.
- PR 10: a non-Owner, non-Security actor and an agent are refused and the refusal is on the record; while paused, an auto-approve request lands in `pending`.
- PR 11: an unknown request type ends Blocked with a friction report on the chain; the flood cap holds.
- End to end, after PR 11: a script walks Loom beats 1 and 4 without the executor: submit, auto-approve, read the record, verify the chain.

## Not in M1

HTTP routes, Entra sign-in, the outbox and executor (`executions`), Revoke, `devices`, push, alert delivery (M1 only records `alert.raised`), freeze one identity, Manager approval, OpenTelemetry.

## Changes at acceptance

Will accepted the plan on 2026-10-04 with these changes, all folded in above:

- The lifecycle trigger also refuses an insert whose state isn't `received`. Request content is immutable after insert, held by column-level `UPDATE` grants, with a test per locked column.
- Idempotency keys are scoped to (tenant, requester, key). The same key with different content is refused. Both have tests.
- Over the pending cap the request is refused with a clear reason and `alert.raised` is recorded. No held state. B4's wording is updated in PR 1.
- The migrations hook rule is replaced by an `ask` rule on `engine/migrations/**` plus a CI check that fails if a PR modifies, deletes or renames a migration file that exists on `main`.
- The policy commit default stands.
- The first row's `prev_hash` is defined in ADR 0006. `db:roles` never prints secret values.

## Convention added during M1: Lightweight

Decided with Will on 2026-10-10 after the review of PR 7. Also in `CLAUDE.md`.

- Few runtime dependencies. Each new one needs a stated reason in its PR.
- Policy stays in-memory and synchronous: no network or disk inside a decision.
- Safety checks run at test time rather than run time wherever possible.
- Measure before optimizing. Timing arrives with tracing.
- Order of priority: security first, then correctness, then lightweight. Lightweight is a tie-breaker and never removes a security control.

## Must-haves for the M1b plan

M1b has no plan file yet. Anything M1 hands to it is listed here, and the M1b plan must take every entry or say why not.

- **Refuse duplicate keys in a JSON body** (threat model E12). The route layer refuses a request body that has two keys with the same name, at any depth, before anything else reads it. Decided with Will on 2026-10-04 during PR 2: it can't be done in the canonical module, because a JavaScript object never holds a duplicate.
- **The requester id is the token's `tid` plus `oid`, never `upn` or email** (threat model P12, E7). Microsoft's guidance is to use "the immutable claim values `tid` and `oid` as a combined key", and never `email`, `preferred_username`, `unique_name` or `upn` for authorization: they can change or be set by an admin or a user. https://learn.microsoft.com/en-us/entra/identity-platform/claims-validation . `on_behalf_of` uses the same stable id, not a name or an address. The id must fit the validator's rule from PR 2: 1 to 255 printable ASCII characters with no spaces. Decided with Will on 2026-10-04 after the review of PR 6.

- **The outage alert is built in M1b, with the Entra adapter** (proposal B4), for the directory side. The same channel takes database outages, built with the first PR that writes to the database (see the drift notes). When the directory is down the engine can't decide. That is page-now, on its own urgent channel, separate from friction reports. One alert per outage, not one per request; the requester sees only "temporarily unavailable, try again" plus a reference id; intake stores nothing. The engine side is already there: `PolicyFactsError` names the step that failed. Decided with Will on 2026-10-10 after the second review of PR 7.

## Drift from the plan

Recorded here as the build goes, per `docs/plans/README.md`.

- **PR 2, duplicate keys.** The module table says canonical JSON refuses duplicate keys. It doesn't: `JSON.parse` keeps the last of two same-named keys, so only code that reads the raw text can refuse them, and M1 reads none. Moved to M1b as a must-have (above) with threat row E12.
- **PR 2, "unknown types" in the validator.** The request validator refuses unknown fields, wrong value types and an unknown requester kind. It lets an unknown but well-formed request type through, so that policy can block it (PR 3) and file the friction report (PR 11).
- **PR 2 has its own short plan:** `2026-10-04-m1-pr2-canonical-fingerprint.md`.
- **PR 3 has its own plan:** `2026-10-10-m1-pr3-policy-base-rules.md`. It holds seventeen decisions made with Will on 2026-10-10 and ten points raised against this plan, the ADRs and the proposal.
- **PR 3, pending caps.** The base rules table lists five rules. PR 3 builds four. The pending cap is only a fact in the directory (per person and per agent); counting and refusing land in PR 8, as the table already says.
- **PR 3, a fallback decider.** Not in this plan before. If nobody on the owning team may decide, the request escalates to the people who hold the tenant Owner role, with the same people removed; if nobody is left there, it is Blocked. This holds for an auto-approval too. Proposal B5 is updated in PR 3.
- **PR 3, subjects.** A person a request gives something to can't decide it. The base rules remove them like the requester. PR 3 builds the mechanism; the real types name their subjects in PR 4 (below).
- **PR 3, no delegation.** A person's request with `on_behalf_of` set is Blocked, and an agent may name only its own owner. New threat row E13. Loom beats 1 and 2 still work, but only with the person being added in `params` and `on_behalf_of` absent or equal to the agent's owner. A mock ticket script that sets `on_behalf_of` to the employee would be blocked. For PR 4 and M2.
- **PR 3, `combine` takes the kill switch input.** `combine(outcomes, paused)` already turns an auto-approval into an escalation when paused, and reads a missing or unreadable state as paused. PR 10 builds the switch itself and passes the state in.
- **PR 3, the all-types test.** The PR split puts it in PR 4. PR 3 writes it as a helper (`checkBaseRules` in `engine/test/unit/policy/fixtures.ts`) and runs it over a fixture registry, because the real registry is empty until PR 4. PR 4 points the helper at the real registry and adds a test that the real registry is not empty.
- **PR 3, the lab list is example data.** The module table says "M1 has a static list for the lab". The committed list (`engine/src/directory/lab.ts`) holds made-up ids only. The real lab people and agents arrive in M1b from Entra or from config that is not committed.
- **PR 3, more friction call sites.** The design details list four engine call sites. PR 3 raises flags for three more cases: an owning team the directory doesn't know (`missing_fact`), and no eligible decider on the team or on the fallback (`other`, code `no_eligible_decider`). PR 3 only raises the flag in the policy result; PR 11 files the report.
- **For PR 11: ADR 0007 wording.** Rule 2 says a request with a friction report "takes the stricter outcome: Blocked or refused, never Auto-approve". A request that escalates to the fallback gets a report and ends as an escalation, which fits "never Auto-approve" but not "Blocked or refused". The `blocked_on` list also has no value for "no eligible decider" (PR 3 uses `other` with a code). PR 11 fixes the wording and the call site list in the ADR.
- **For PR 9: the entitled set at two points in time.** `mayDecide` reads the facts as they are when a decision is made, so the entitled set can differ from the one at intake. PR 9 records the entitled set at intake and again at decision time, and flags a decider who was not entitled at intake (someone added to the owning team after the request arrived).
- **For PR 4: subjects and P5.** Every real request type lists each person its `params` name as a subject, with a test per type. Property P5 (the requester's role never changes the outcome) runs over the real registry, not only fixtures.
- **For PR 8: the pending cap count runs under a lock.** Two requests from the same identity that arrive together must not both pass the cap. The count runs under a per-identity lock inside the intake transaction (a transaction-level advisory lock keyed on tenant and requester, taken before the count), and has a test that sends two at once.
- **For PR 8 and M1b: when the directory fails.** Policy lets one error out, `PolicyFactsError`, with the step that failed (requester lookup, agent owner lookup, on behalf of lookup, type policy lookup, owning team members, fallback members, decider lookup) and the original error as its cause. What the callers do with it:
  - Every failure is logged with its step and a reference id. The error's `cause` is the directory's own error and may hold an id or a token, so it is not logged as it stands.
  - One cap (failures per time window, or how long the outage has lasted) raises a single friction report and a single alert, not one per request.
  - Optional: a circuit breaker after the cap, so the engine stops calling a directory that is down.
  - The requester sees only "temporarily unavailable, try again" plus the reference id, never the step.
  - Intake stores nothing: no request row, no record of a decision that was never made.
- **The outage alert is its own urgent channel.** "The engine can't decide" is page-now. A friction report is fix-later. They must not share a channel, or the urgent one is lost in the routine one. Decided with Will on 2026-10-10: it is built in M1b with the Entra adapter, and it is a must-have for the M1b plan (above). Proposal B4 says so.
- **A database outage uses the same urgent channel as a directory outage.** Decided with Will on 2026-10-10 after the third review of PR 7. It is scheduled with the first PR that writes to the database (PR 6, the record chain, by the current split): that PR's plan must say how a failed write is logged with a reference id, and that it raises the one outage alert, not a friction report. Proposal B4 names both the directory and the database.
- **A directory that is missing one of its four methods fails every call.** Policy binds the methods once, up front, so a half-built directory fails at the first lookup and not only when the missing method is needed. Will confirmed on 2026-10-10 that this strict behaviour stays. An Entra adapter (M1b) must implement all four.
- **For PR 8: the request is canonicalized once, and that one copy feeds both the fingerprint and policy.** Today policy copies `params` through canonical JSON on its own, and the fingerprint (`canonical/fingerprint.ts`) canonicalizes on its own. Two readers of one request is the read-twice pattern the reviews of PR 7 found. In PR 8 intake canonicalizes the validated request a single time and hands that one frozen copy to both, with a test that a request whose `params` answer differently on a second read gives a fingerprint and a policy outcome for the same content.
- **For PR 8: the registry is reachable only through intake, which validates first.** Policy checks the shape of the fields it reads and does not repeat the validator's other checks (unknown fields, hidden characters and reserved keys inside `params`, the reason). That is safe only while every request reaches the registry through `normalizeRequest`. PR 8 makes intake the one caller of `evaluate`, and adds a test that fails if anything else in `engine/src` calls it.
- **Done: the sweep script is in the repo** (`chore/sweep-script`, plan `2026-10-10-sweep-script-and-purity-follow-up.md`). `npm run sweep` runs every mutation in a copy of the engine under `.sweep/` and never writes to the real tree. From here on, a PR that adds a safety control adds its entries to `engine/sweep/mutations.ts`, and its plan's sweep table is that list. The note below is the decision that led to it.
- **Follow-up PR: the sweep script.** The mutation sweep runs from a script in the session scratchpad, so a reviewer can't rerun it. Decided with Will on 2026-10-10: commit it in a separate small PR after PR 3 (#7) merges, not inside a feature PR.
- **Read once, as a rule for later PRs.** Found in the second review of PR 7: a value that is checked and then read again can say two different things. Policy now reads each field of a request, a decider, the engine state, a directory answer and a type policy answer a single time, and works from that one value or copy. Intake (PR 8) and decisions (PR 9) should do the same with what they read from the database inside one transaction.
- **Ids stay opaque strings in the engine.** The engine compares them exactly and never reads meaning from them. The `tid` plus `oid` format lives only in the Entra adapter (M1b), which is the one place that builds an id from a token.
- **For PR 4: type policies have a new shape.** A type policy is `{ type, fallback, create() }`, and `create()` returns a fresh `{ decide }` for each call. The registry builds one per `evaluate` and one per `mayDecide` and drops it after. A type policy file holds `const` only at module level.
- **For PR 4: only the registry imports a type policy file.** A type policy's `decide` can be called by any code that imports its file, which would skip the base rules. PR 4 adds a test that fails if anything but the registry's wiring imports `policy/access.ts` or `policy/agent-permission.ts`.
- **For PR 4: `params` are still the requester's strings.** Policy never sees the reason, but a type policy does see `params`. It may only compare those strings exactly against an allowlist, never read meaning from them.
- **M1-4 (#9) has its own plan:** `2026-10-11-m1-4-policy-request-types.md`. It holds five decisions and ten points taken with Will on 2026-10-11, and its own drift section. The notes below are what it hands on.
- **M1-4 (#9), the mock ticket script is a channel for people.** `lab-agent-ticket` left the lab list. Loom beat 1 is a person asking for themselves for the standard group. For M1b: the ticket script carries the person's own sign-in (on-behalf-of) and never asserts a person id itself.
- **M1-4 (#9), `remove_group_member` is planned for M2** with its own rules: who may ask to remove whom, never auto when removing someone else from a privileged group, and its own blast radius lines. Access accepts `add_group_member` only.
- **M1-4 (#9), an agent earning auto-approval for others is a later decision.** In Mark 1 asking for someone else is never auto, for persons and agents alike (the JML joiner included).
- **M1-4 (#9), granting an agent group membership is an M2 decision:** sponsor and Security approve, never auto. Today an agent as the subject is Blocked.
- **M1-4 (#9), time-bound sensitive access is M2.** The proposal says elevated access is time-bound. M1 has no clock and no executor, so the blast radius line says "Lasts until someone removes it." A gap against the proposal, recorded as one.
- **M1-4 (#9), how long a request may wait arrives with M1-8** (intake), the first step that uses it.
- **M1-4 (#9), group keys are lab keys.** The allowlist names groups by made-up keys (`lab-group-standard`, `lab-group-finance`). The real Entra group ids are M2 config, never committed, and the executor has its own allowlist (threat row E4).
- **M1-4 (#9), the Agent permission action list is two lab examples** (`disable_user_sign_in`, `revoke_user_sessions`). M2 owns the final list, where the agent is built.
- **M1-4 (#9), for M1b: the protected user rule** (an agent can't target a tenant Owner, threat row E14) is extended to privileged Entra roles and break-glass accounts, and its flag becomes a Security alert once alerts exist.
- **M1-4 (#9), for M1b: one source for who is a tenant Owner.** The protected user check reads the `owner` role on the person and the fallback reads `tenantOwners()`. The static directory derives the second from the first. The Entra adapter must keep the two the same, with a test, or a fallback Owner could be left unprotected.
- **M1-4 (#9), a type declares its friction flags.** A request type may raise a friction flag only on a Blocked answer, and only a flag it declares as an exact pair of `blocked_on` and code (`TypePolicy.friction_flags`). The registry checks the declared list at registration. For PR 11: these flags arrive in the policy result like the base ones; filing is unchanged.
- **M1-4 (#9), for M1-8: the blast radius list on the result is what the fingerprint is taken over.** `PolicyResult.blast_radius` comes from the same evaluation as the tier and the deciders. Intake must fingerprint that list and no other.
- **Backlog, after M1-8: a periodic record reviewer.** A read-only identity runs deterministic pattern rules over the record (counts per requester per time window, repeated blocks, odd hours), writes a daily digest, and raises an alert only when a pattern crosses a threshold. It needs the record (M1-8). Noted by Will on 2026-10-11; the full design is in the proposal backlog PR.
- **M1-4 follow-up (#12): the owner role name is one constant,** `OWNER_ROLE` in `engine/src/policy/names.ts`, read by the static directory and by Agent permission, with a test that everyone `tenantOwners()` lists is a protected user. The note above for M1b still holds: an Entra-backed directory must answer `tenantOwners()` and the `owner` role on a person from the same source.
- **M1-4 follow-up (#12): `npm run demo`** runs six requests through `REQUEST_TYPES` against the lab list and prints each decision (`engine/demo/`). It has its own plan, `2026-10-11-m1-4-follow-up-demo.md`. For M1-8: once intake and the record exist, the demo should go through intake, not call the registry itself.
- **Next, its own PR: the verifier runs the root scripts whatever folder the session is in,** with a sweep suite for its hook. Its plan first checks the hooks docs for whether a hook can rewrite a command without approving it, so the normal permission rules still decide.
- **M1-4 follow-up (#13): done.** The verifier's hook sends the test commands to the repo root with `updatedInput` and no decision, both guard hooks fail closed (`onFailure`), and the sweep has a third suite, `claude-hooks`. Its plan is `2026-10-12-m1-4-follow-up-verifier-root.md`.
- **Next, its own PR, before M1-5 (before Will creates `.env`): close the subfolder gap (threat row B12).** A session opened in a subfolder loads none of `.claude/settings.json`. Two parts. Changes, at the vault: commit and CI checks, for example fail a PR that changes a lock file with no matching `package.json` change, and flag a PR that touches a guard file (this gives B11 a check). Reads, which commit and CI never see: user-level deny rules for `.env` and key files, plus a guard in Will's user settings (`~/.claude/settings.json`) that refuses a session opened below the root of a repo that has its own `.claude/settings.json`. The script and its tests live in the repo, with one install step for Will, and the limit stated: another machine has none. The plan verifies the user-level rule syntax against the docs first.
- **M1-4 follow-up (#14): the B12 fix is built.** Its plan is `2026-10-13-m1-4-follow-up-subfolder-gap.md`. Changes are checked in CI on every PR: a lock file changed with no `package.json` change fails, and every guard file a PR touches is listed (the job stays green, Will's decision). Reads are stopped on Will's machine, in his user settings: deny rules for env and key files in every folder, and a guard that refuses a session opened below the root of a repo that has its own `.claude/settings.json`. The lock rule is in CI only, not at commit, which is a change to what the note above says. Row B12 goes from Gap to Partial; another machine has none of the user-level part. For M1-5: `.env` is created only after this PR is merged and the install in `docs/user-level-guard.md` is done.
- **Next, its own docs PR, after #13: an ADR, "Enforcement sits where the action executes; an agent holds no credentials for the resources it asks about",** with the subfolder gap as the worked example. With it, proposal edits: the NIST Policy Enforcement Point row says which of its items enforce and which guide; step 5 says what "hands the decision back to the source" needs from the source; and the "No secrets in Claude's context" row is qualified (true only for a session opened at the repo root until the B12 fix lands).
- **M1-5 (#26) has its own plan:** `2026-11-01-m1-5-local-postgres.md`, with its intent `intent/m1-database.md` (M1-5 to M1-7). What it changes against this plan:
  - **Migrations are plain `.sql`, under ADR 0009,** not `.js` with `pgm.sql` (Plan A here). The spike ran the `.sql` format on Node 24 and found no reason for the fallback. `db:migrate` calls `runner()`, never the tool's binary, because the binary's default puts every pending migration in one transaction.
  - **`ztai_owner` isn't a superuser** (Will's decision, 2026-11-01). The image's `POSTGRES_USER` is a superuser, so this plan's four variables would have made the owner one. `.env` is now `POSTGRES_PASSWORD`, `ADMIN_DATABASE_URL`, `DATABASE_URL`, `APP_DATABASE_URL`. `ZTAI_APP_PASSWORD` is gone: `db:roles` reads each password from its URL. `db:roles` creates both roles, not only the app role.
  - **`npm test` and the sweep's engine suite are narrowed,** since `test/**` reached `test/db/`. The sweep has a `db` suite, so a full sweep now needs the database running.
  - **The "Not verified" list above, closed:** Postgres is 18.6 (19 was at RC1 on 2026-10-31, and is not used). Docker on this machine is 29.9.2, Compose v5.6.1. The Postgres image is raised by hand, like gitleaks: Dependabot's docs cover Compose, and for Actions only the `uses` syntax, so it can't move both lines together (a reading of the docs).
  - **`pg` is in; the pool and `withTransaction` are not.** M1-6 is their first user. The `db/` row in the module table lands then, under `engine/src/`. M1-5's scripts live in `engine/db/`.
- **For M1-6: the first real migration and the app role's grants go in it.** `engine/migrations/` holds only `.gitkeep` until then. A role name in a migration has to work with the harness's random roles, so M1-6's plan decides how a grant names the app role.
- **M1-6 (#28) has its own plan:** `2026-11-05-m1-6-record-chain.md`, Feature M1-6 of `intent/m1-database.md` (the record; the lifecycle is M1-7). What it changes against this plan:
  - **The store is `engine/src/store/`, not `db/`.** `engine/db/` already holds the scripts, and the module is "Store (Postgres)". The store takes the five checked parts from its caller and reads no URL: the import scan refuses an import that leaves `engine/src`, and reading a URL at run time belongs to whatever starts the engine (M1b).
  - **The app's grants go to a group role, `ztai_app_group`** (ADR 0010), the answer to the note above. `db:roles` makes it and makes the app a member.
  - **The database checks each new row,** not only the engine: a trigger refuses a row that doesn't link (`ZT001`), another refuses any change (`ZT002`), and the app inserts named columns only (ADR 0011). The PR 6 row above named grants and unique constraints only.
  - **The database outage alert** is one alert per outage, a line on stderr until deploy (ADR 0012), the intent's open question 1.
  - **For M1-7, to decide in its plan:** whether `record_chain.request_id` gets a link to `requests` (a new migration), and whether the lifecycle trigger's refusals get `ZT` codes of their own, added to the store's list of integrity codes by name. **For M1-8:** intake defines the event types (Item #28 P-56) and the lock and statement timeouts (P-53), and shows the requester "temporarily unavailable" with the reference id. **For M1-11:** a failed `verifyChain` and a `record.integrity` refusal each file a friction report (P-57).
- **M1-7 (#29) has its own plan:** `2026-11-07-m1-7-lifecycle.md`, Feature M1-7 of `intent/m1-database.md`, with ADR 0013. What it changes against this plan:
  - **PR 7's row is split** (decision 1): M1-7 builds `requests`, `request_transitions` and `lifecycle/states.ts`. `decisions` and `approvals` come with M1-9, `agents` when the directory reads from the database. `requests` holds what was asked, its id, tenant, state, how its execution was authorized and when it was stored; tier, rule, policy version, expiry, idempotency key, fingerprint and blast radius come with intake (M1-8). ADR 0005's changeable list (state, tier, rule, policy version, expiry) is state alone for now: a column added later is locked by the grant and the trigger unless its migration says when it may change. `request_transitions` holds no `tenant_id`, B3's one exception.
  - **"13 by 13"** in the PR 7 verification line above matched neither B2's states nor its moves on October 4 (`bf9710e`: 11 states, 12 moves). With the Revoke states B2 has 13 states and 17 moves, so the test tries 169 pairs, counted from the list.
  - **The lifecycle trigger's refusals have codes of their own,** `ZT003` to `ZT008`, logged as `lifecycle.integrity` (decision 4), and `record_chain (tenant_id, request_id)` references `requests` (decision 3).
  - **Must-have for M1-8 and M1-9 (review R1-1 of #29):** the database holds which moves exist, not who chose them. The app's login can move a request into `auto_approved` or `approved` with no policy result or decision behind it, and `execution_authorized_by` records the path, not who authorized it. Intake (for `auto_approved`) and decisions (for `approved`) must make the database check that evidence, for example a move allowed only with its decision or policy row in the same transaction, with a test as the app. Their plans must take this or say why not. Also for M1-8 (review C-6 of #29): `requests` keeps no history of its moves, nothing makes a move and its record event land in one transaction, and the owner can replace a trigger function without turning a trigger off.
  - **Hand-offs.** M1-8: the new columns, each locked unless its migration says when it may change; intake is the only writer of `requests` (Item #29 P-62); the validator gets `params`' 16,384-byte cap (P-63). M1-9: `decisions` and `approvals`; a cap on Escalate and Circle back (P-67). M1-11: a `lifecycle.integrity` refusal files a friction report (P-68). M2: the code that runs a Revoke, and the friction report and security alert of a failed undo (P-66).
