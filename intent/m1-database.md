# Intent: M1 database (M1-5 to M1-7)

**Author:** Will Chang  
**Status:** ready  
**Date:** October 31, 2026  
**Plan:** M1-5: `docs/plans/2026-11-01-m1-5-local-postgres.md`; M1-6: `docs/plans/2026-11-05-m1-6-record-chain.md`; M1-7: `docs/plans/2026-11-07-m1-7-lifecycle.md`

---

## Problem

The engine's rules live in code today, and nothing below the code holds them. A bug in the engine could skip a lifecycle state, change what a request asked for after it was stored, or quietly edit the decision record. There is no database yet, so none of what proposal B2, B3 and B6 promise is held by anything but code.

## Proposed outcome

The database holds the rules, so a bug in code can't break them:

- Only the B2 moves are possible, a new request starts as `received`, and what was asked can't change after it is stored.
- The decision record is append-only and hash-chained. The app's role can add to it and read it, nothing else.
- Revoke undoes an auto-approval only, and a failed undo is never shown as done.

We know it works when every scenario below passes as a test run under the app's role, and the mutation sweep shows each control's test fails when the control is broken.

Built as if it ships: local runs mirror production's shape. Environment variables from `.env` locally, with throwaway values; Key Vault or a managed identity in production. A real secret never sits on a developer's machine.

## Affected users and systems

- Engine modules: Store (Postgres), Lifecycle, Decision record.
- Workshop: CI (a database service container, the merged-migration check) and Guards (the ask rule on migrations).
- Will: Docker Desktop and `.env` on his machine.
- Threat rows: E2, B7, and a new row for the lifecycle.
- The proposal: B2 and B3 gain the Revoke states and the execution column (M1-7).

## Decisions (with Will, October 31, 2026)

1. **A Revoke whose undo fails** (registry `#23 P-22`). Two new states: `executed -> revoking`, then `revoking -> reverted` when the opposite action works, or `revoking -> revoke_failed` when its retries are used up. `revoke_failed -> revoking` allows another try, and `revoke_failed` never moves to `reverted` directly. A failed undo files a friction report and raises a security alert: a person revoked because something looked wrong, and the access is still live. It can't flood, because only an entitled person can Revoke.
2. **Where "Revoke is for auto-approvals only" is held** (registry `#23 R1-1`). In the database. A column records how the execution was authorized, `policy` or `person`. The trigger sets it from the move into `executing` (from `auto_approved` it is `policy`, from `approved` it is `person`), the app's role can't write it, and the trigger refuses a move into `revoking` unless it is `policy`.
3. **A re-approved request can't be revoked.** After `reverted -> pending`, a person's approval makes the execution `person`, so decision 2 refuses a second Revoke. It is not a back and forth. Undoing a person's approval is Never mind (Mark 1.1) or a removal request (M2).
4. **Threat row B7 is Manual, not a Gap.** Will checks CI before every merge, a documented human step (proposal B9), under a limit of the free GitHub plan. The row states the limit: nothing stops a merge on red; GitHub Pro rulesets would. Registry triggers written "when B7 closes" become "when a red check blocks a merge".

## Constraints

- Migrations are forward only and never change once merged (ADR 0004).
- Two roles: the owner migrates, and the app runs with only the grants it needs (ADR 0005). No script prints a secret, not a password and not a connection string that holds one.
- `.env` holds throwaway local values only.
- Effort: High to plan and build M1-5; Xhigh to plan M1-6 and M1-7. The grants and triggers of M1-6 and M1-7 get a cold review.
- Every control lands with its sweep entries and its threat row in the same PR.
- Not here: the code that runs a Revoke and files its report and alert comes in M2, with the executor. M1-7 builds the states, the column and the trigger.

## Acceptance scenarios

```gherkin
Feature: M1-5, a local database the engine is tested against

  Scenario: The database answers on this machine only
    Given the database is started with docker compose
    When its port is checked
    Then it listens on 127.0.0.1 and on no other address

  Scenario: Migrations run in order
    Given an empty database
    When npm run db:migrate runs
    Then every migration runs once, in order, each in its own transaction

  Scenario: A merged migration can't change
    Given a migration file that is on main
    When a pull request modifies, deletes or renames it
    Then the CI check fails and names the file

  Scenario: A new migration passes
    Given a pull request that only adds a migration file
    When the CI check runs
    Then it passes

  Scenario: Creating the app role prints no secret
    When npm run db:roles runs
    Then its output holds no password and no connection string that holds one

  Scenario: Database tests can't skip
    Given the database URL is missing
    When npm run test:db runs
    Then it fails and says the URL is missing

  Scenario: An edit to a migration asks Will
    Given a Claude Code session at the repo root
    When Claude edits a file under engine/migrations/
    Then Will is asked before the edit is made
```

```gherkin
Feature: M1-6, the decision record can only grow

  Scenario: The app role can add to the record and read it
    Given the engine connects as the app role
    When it appends an event and reads the chain
    Then both succeed

  Scenario Outline: The app role can't change the record
    Given the engine connects as the app role
    When it runs <statement> on record_chain
    Then the database refuses it

    Examples:
      | statement |
      | UPDATE    |
      | DELETE    |
      | TRUNCATE  |

  Scenario: An edit made as the owner is found
    Given a chain of events
    When the owner role changes one row
    Then verifyChain reports that row as the first that doesn't link

  Scenario: Two writers can't fork the chain
    Given two appends for the same tenant at the same moment
    When both commit
    Then one row follows the other, and no two rows share a previous hash

  Scenario: The first row
    Given an empty chain
    When the first event is appended
    Then its previous hash is the value ADR 0006 defines

  Scenario: The database is down during a write
    Given the database can't be reached
    When the engine tries to record an event
    Then it logs the failure with a reference id, raises the one outage alert, and stores nothing
```

```gherkin
Feature: M1-7, the lifecycle is held by the database

  Scenario: Only the B2 moves are possible
    Given a request in each state
    When every move from every state to every state is tried as the app role
    Then only the moves in the transitions table pass

  Scenario: A new request starts as received
    When the app role inserts a request in any state but received
    Then the database refuses it

  Scenario Outline: What was asked can't change
    Given a stored request
    When the app role updates its <column>
    Then the database refuses it

    # The M1-7 plan lists every locked column; each one is a row here.
    Examples:
      | column                  |
      | tenant_id               |
      | id                      |
      | requester_kind          |
      | requester_id            |
      | type                    |
      | action                  |
      | params                  |
      | on_behalf_of            |
      | reason                  |
      | execution_authorized_by |
      | created_at              |

  Scenario: The app role can't change the transitions table
    When the app role inserts, updates or deletes a row of request_transitions
    Then the database refuses it

  Scenario: Revoke works on an auto-approval
    Given a request executed after auto_approved
    When it moves to revoking
    Then the move passes

  Scenario: Revoke is refused on a person's approval
    Given a request executed after approved
    When it moves to revoking
    Then the database refuses it

  Scenario: The app can't claim an auto-approval
    Given a request executed after approved
    When the app role sets how its execution was authorized to policy
    Then the database refuses it

  Scenario: A failed undo is never shown as done
    Given a request in revoke_failed
    When the app role moves it straight to reverted
    Then the database refuses it
    And a move back to revoking passes

  Scenario: A re-approved request can't be revoked
    Given a request that was revoked, sent to a person, approved and executed again
    When it moves to revoking
    Then the database refuses it

  Scenario: Breaking a control fails a test
    Given the mutation sweep
    When a trigger is dropped, a grant is widened or a transition is added
    Then a test fails
```

## Open questions

1. Where the database outage alert goes when the database itself is down (proposal B4 schedules it with M1-6). Settled in the M1-6 plan.
2. Versions of `pg`, node-pg-migrate and the Postgres image, rechecked against their official pages in the M1-5 plan. The M1 plan picked Postgres 18 on October 4, when 19 was due.
3. CI's database password: a throwaway value in the workflow, never a GitHub secret. The M1-5 plan checks that gitleaks does not flag it.
4. Whether `gitleaks dir .` reads the gitignored `.env`. Tested with a dummy value in the M1-5 build; logged as a Gap for fix day 2.
5. Whether Escalate and Circle back are a `pending -> pending` move in the table or no state change at all. The M1-7 plan picks one, and its test covers it. Answered in the M1-7 plan (decision 2): a `pending -> pending` move.
6. The M1 plan's "13 by 13 state pairs" was written against an older B2. B2 has 11 states today and 13 with decision 1; the M1-7 plan records the drift. Answered in the M1-7 plan (Found 2): 13 states and 17 moves, so 169 pairs.
