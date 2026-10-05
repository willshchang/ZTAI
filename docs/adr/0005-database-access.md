# 0005. Database access: `pg`, two roles, rules held by the database

**Status:** Accepted  
**Date:** October 4, 2026  
**Source:** ADR 0002, proposal B2, B3, B4 and B6, the M1 plan

## Context

ADR 0002 says the database, not only the app's code, must refuse a lifecycle move that isn't allowed and must keep the record append-only. This ADR says how the engine talks to Postgres and which rules the database holds.

The threat is a bug, or an attacker, in the engine's own code. Anything the engine's database login can do, a bug in the engine can do. So the login gets only what the engine needs, and the rules that matter most are written where the engine can't switch them off.

## Decision

**Driver.** `pg` (node-postgres), with no ORM and no query builder. Every query is parameterised: values travel apart from the SQL text, so input can't change the statement. Docs: https://node-postgres.com/ and https://node-postgres.com/features/queries

**Two roles.**

| Role | Used by | May do |
|---|---|---|
| `ztai_owner` | Migrations only | Owns the tables. Creates and changes schema |
| `ztai_app` | The engine at run time | Reads and writes rows as granted below. No schema changes |

A role is a Postgres login or group; privileges are granted per role and per table, and a table gives `PUBLIC` nothing by default: https://www.postgresql.org/docs/current/ddl-priv.html

**What the app role gets.**

| Table | Grant | Why |
|---|---|---|
| `record_chain` | `INSERT`, `SELECT` | Append-only. No `UPDATE`, `DELETE` or `TRUNCATE` |
| `request_transitions` | `SELECT` | The engine can read the allowed moves, never add one |
| `requests` | `INSERT`, `SELECT`, and `UPDATE` on named columns only | See below |
| Other tables | What each needs, stated in its migration | Least privilege |

**Request content is immutable.** After a request is stored, what was asked can't change: type, action, params, requester, on behalf of, reason and the idempotency key. The app role's `UPDATE` grant names only the columns that legitimately change (state, tier, rule, policy version, expiry). Postgres supports `UPDATE` on named columns: https://www.postgresql.org/docs/current/sql-grant.html

Per that page, a role may update a column if it holds the privilege on the column or on the whole table, and revoking one column does not narrow a table-level grant. So the app role is never given table-level `UPDATE` on `requests`, and a test fails if it is.

**Lifecycle by trigger.** A trigger is a function the database runs on its own before a row changes; raising an error in it refuses the change: https://www.postgresql.org/docs/current/plpgsql-trigger.html

- `BEFORE INSERT` on `requests`: refuses a row whose state is not `received`.
- `BEFORE UPDATE` on `requests`: refuses a move from the old state to the new one unless the pair is in `request_transitions`.

The pairs are the B2 diagram, seeded by a migration. The app role does not own the table, so it can't disable or drop a trigger.

**Idempotency.** `UNIQUE (tenant_id, requester, idempotency_key)`. The engine compares the stored content with the repeat: same content returns the first request, different content is refused.

**One transaction per action.** A state change, its decision row and its record entry commit together or not at all.

**The app role is created by a script** (`npm run db:roles`) from env values, the same way locally and in CI. The script never prints a secret value.

## Consequences

- SQL is written by hand and stays visible in review. More typing than an ORM, and no generated types: query results are typed by hand and checked by the database tests.
- Three controls have tests that run under the app role: the record refuses `UPDATE`, `DELETE` and `TRUNCATE`; every pair of states outside B2 is refused, and so is an insert in any state but `received`; an update of each locked column is refused. Each gets a mutation sweep (drop the trigger, widen the grant) and a test must fail.
- A new column on `requests` is locked by default, because the grant names columns. If the engine must update it, the migration says so.
- The database tests need a real Postgres, locally in Docker and in CI as a service container. Unit tests stay database-free.
- The owner role and any superuser can still do anything. That is what the hash chain is for (ADR 0006), and why the owner login is used by migrations only.
- The lifecycle is written twice: in `request_transitions` and in the engine's own state table. A test compares the two.
