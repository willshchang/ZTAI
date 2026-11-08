# 0011. The decision record in Postgres

**Status:** Accepted  
**Date:** November 5, 2026  
**Source:** ADR 0005, ADR 0006, the M1-6 plan (`docs/plans/2026-11-05-m1-6-record-chain.md`, decision 3 and change 1)

## Context

ADR 0006 defines the chain: each record entry stores `body`, the canonical JSON that was hashed, and `hash = SHA-256( prev_hash bytes || UTF-8 bytes of body )`, with 64 zeros before the first entry. ADR 0005 says the app may insert and read the record and nothing else, and that the rules that matter most are held by the database, not only by the engine's code.

Grants alone would let a bug in the engine store a row that doesn't link. `verifyChain` would find it later, but the row would be there.

## Decision

**The body.** The canonical JSON of exactly six fields: `tenant_id`, `seq`, `event_type`, `request_id` (text or null), `at` (an ISO time in UTC with milliseconds) and `payload` (an object). Changing a field name changes every hash, so it needs a new ADR.

**What the database checks when a row is added** (`engine/migrations/0002_record_chain.sql`):

- A `BEFORE INSERT` trigger refuses a row whose `seq` isn't the tenant's last plus one, whose `prev_hash` isn't the last row's `hash` (64 zeros for the first), whose `hash` isn't SHA-256 of the previous hash's bytes and the body's UTF-8, computed by Postgres's own `sha256`, whose body isn't JSON or isn't a JSON object, doesn't hold exactly the six fields, repeats a key (`json` keeps both, `jsonb` one), has a `payload` that isn't an object or an `at` that isn't an ISO time in UTC with milliseconds, or whose `tenant_id`, `seq`, `event_type` or `request_id` differ from the body's. Each refusal raises `ZT001`. The database checks the body's fields; its exact canonical spelling (key order, no spaces) is checked by `verifyChain` (review R1-1 of #28).
- A second trigger refuses UPDATE, DELETE and TRUNCATE from anyone, the owner included, while it is on. It raises `ZT002`.
- `PRIMARY KEY (tenant_id, seq)` and `UNIQUE (tenant_id, prev_hash)` (ADR 0006), and a check that the first row, and only the first, follows the zero hash. Checks on each column mirror the engine's rules.
- The app may insert named columns only, so `created_at` is the database's. It isn't hashed.
- EXECUTE on the two trigger functions is taken from PUBLIC. A trigger still fires for a role without it (the M1-6 spike).

**ZTAI's own codes.** `ZT001` and `ZT002` are SQLSTATE codes of our own (PL/pgSQL takes a code of five digits or upper-case letters). The store logs a refusal with either code as `record.integrity`, and any other refusal as `store.refused`. No alert yet: a friction report picks it up in M1-11 (registry #28 P-57). Since M1-7, `ZT003` to `ZT008` are the lifecycle's, logged as `lifecycle.integrity` (ADR 0013).

**The lock is in the engine.** `appendEvent` takes a transaction-level advisory lock for the tenant, `pg_advisory_xact_lock(1, key)`, with the key from the first 4 bytes of SHA-256 of the tenant id, before it reads the last row. That makes two writers both succeed, one after the other. It needs Read Committed, where each statement sees what was committed before it began, so the second writer reads the first's row once it has the lock; the store starts every transaction at that level, whatever the role's default (review C-6 of #28, https://www.postgresql.org/docs/current/transaction-iso.html). The database refuses a fork whether or not the lock was taken: without it the second writer is refused (`23505`).

## Consequences

- A bug in the engine can't store a row that breaks the chain, and a grant widened by mistake still can't change a row.
- The owner can turn a trigger off and edit. The chain then shows the edit, it doesn't stop it (ADR 0005). Removing the last rows leaves a chain that still verifies, until the head is copied elsewhere (threat row E3).
- The hash is written twice, in TypeScript and in SQL. Every append checks that the two agree, and a test covers text outside ASCII.
- `pg_input_is_valid` needs Postgres 16 or later, as ADR 0010's membership options do.
