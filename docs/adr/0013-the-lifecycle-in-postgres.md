# 0013. The request lifecycle in Postgres

**Status:** Accepted  
**Date:** November 7, 2026  
**Source:** ADR 0005, ADR 0011, `intent/m1-database.md` (decisions 1 to 3 of October 31), the M1-7 plan (`docs/plans/2026-11-07-m1-7-lifecycle.md`, decisions 1 to 4 and change 1). Refines ADR 0005's list of the columns the app may change

## Context

ADR 0005 says the database refuses a lifecycle move that isn't allowed, a new request that doesn't start as `received`, and a change to what was asked. Proposal B2 had no move for a Revoke whose undo fails (registry #23 P-22), and nothing in B2 told an auto-approval from a request a person approved after a revert (#23 R1-1). M1-6's review found that a database check covering only part of the engine's rules let through rows the engine refuses (#28 R1-1), so this ADR holds every rule, not a subset.

## Decision

**States and moves.** 13 states, 17 moves, in `request_transitions` (`engine/migrations/0003_lifecycle.sql`) and in the engine's copy, `engine/src/lifecycle/states.ts`. A Revoke is `executed -> revoking`, then `revoking -> reverted` when the opposite action works, or `revoking -> revoke_failed` when its retries are used up; `revoke_failed -> revoking` is another try, and nothing moves from `revoke_failed` straight to `reverted`. Escalate and Circle back are `pending -> pending`. The table holds no `tenant_id`: B2 is the same for every tenant.

**Which path led to the execution.** `requests.execution_authorized_by` is set by the trigger on each move into `executing`: `policy` from `auto_approved`, `person` from `approved`. A move into `revoking` is refused unless it is `policy`, so a request that went through `approved`, including one approved again after a revert, can't be revoked. The app can't write the column. It records the path the request took, not who authorized it: the database checks which moves exist, not who chose them, so the app's login can move a request into `auto_approved` or `approved` with no policy result or decision behind it (review R1-1 of #29). Checking that evidence is a must-have for M1-8 and M1-9.

**What the database checks**, each rule from anyone while its trigger is on, the owner included. Four rules are also held by the app's grants; two are the triggers' alone, because the app may update the state and a grant can't tell one move from another (the M1-7 verifier's finding):

| Code | Refuses | Also held by the grants? |
|---|---|---|
| `ZT003` | A move that isn't in `request_transitions`, the same-state ones included; a move into `executing` from anything but an approval, even if the table held it | No: UPDATE on `state` lets the app write any state |
| `ZT004` | A new request that doesn't start as `received`, or that sets the execution column | INSERT on what was asked only |
| `ZT005` | A change to any column but `state`: the new row with the old state put back must equal the old row, so a column added later is locked the day it is added | UPDATE on `state` only |
| `ZT006` | A move into `revoking` when the execution wasn't `policy` | No: the app may write `revoking`; it can't write the execution column, so it can't make a person's execution look like policy's |
| `ZT007` | A request deleted or truncated | No DELETE or TRUNCATE |
| `ZT008` | Any change to `request_transitions` | SELECT only |

The column checks mirror the validator where SQL can say it: the id rule, the name rule, the reason's length, `params` a JSON object of at most 16,384 bytes that repeats no top-level key (`json` keeps both of two keys with the same name, `jsonb` one; threat row E12). That last check is a function a CHECK calls as whoever inserts, so the group may run it; it is immutable, with its `search_path` pinned. The validator's Unicode rules stay the validator's (registry #29 P-62).

**The store's codes.** `ZT003` to `ZT008` are logged as `lifecycle.integrity`, `ZT001` and `ZT002` stay `record.integrity` (ADR 0011), exactly those codes; each is thrown as `StoreRefused` with `integrity: true`, with no alert. One code per rule, because a log line holds the code and never the message.

**The record's link.** `record_chain (tenant_id, request_id)` references `requests (tenant_id, id)` (`0004`), so an event names a stored request of its own tenant, or none.

**One move wins.** At Read Committed, which the store pins (ADR 0011), the second of two moves on one request waits for the first, then works on the row as the first left it, so its trigger checks the first's result: two transactions can't both move a request out of `pending`, or both into `executing` (https://www.postgresql.org/docs/current/transaction-iso.html).

## Consequences

- A bug in the engine can't skip a state, rewrite a request, revoke a request that went through `approved`, or show a failed undo as done, and a grant widened by mistake still can't. With the trigger off, the moves and the Revoke rule have no second layer.
- A later migration that changes `requests` or `request_transitions` turns the trigger off and on in its own transaction. A new column is locked unless that migration replaces `requests_move()` to let it change, and says at which move.
- The owner and any superuser can turn the triggers off; the record's events are the evidence (ADR 0005, registry #29 P-64).
- The lifecycle is written twice, in the table and in `states.ts`; `engine/test/db/lifecycle.test.ts` compares the two.
- `TRUNCATE requests` alone is refused by the record's link (`0A000`) before the trigger.
