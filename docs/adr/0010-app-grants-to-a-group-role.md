# 0010. The app's grants go to a group role

**Status:** Accepted  
**Date:** November 5, 2026  
**Source:** ADR 0005, the M1-6 plan (`docs/plans/2026-11-05-m1-6-record-chain.md`, decision 1)

## Context

ADR 0005 says each migration grants the app role what it needs. A migration is plain SQL (ADR 0009), so it has to name the role it grants to. Two facts get in the way:

- Roles belong to the whole Postgres server, not to one database.
- The test harness makes its own app login for each test database (`ztai_test_app_<tag>`), so tests never touch the real `ztai_app` (threat row B16).

So a migration can't name the app's login: in a test database the login has another name.

## Decision

The migrations grant the app's rights to one group role, `ztai_app_group`, by that name. `db:roles` makes it, and makes the app's login a member.

- **The group can't log in, holds no attribute and owns nothing:** `NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION`. `db:roles` puts the attributes back on every run, and alters the group only when one is wrong.
- **Membership is `WITH INHERIT TRUE, SET FALSE`.** The app uses the group's grants without switching to it, and can't switch to it: "The SET option ... allows the member to change to the granted role using the SET ROLE command" (https://www.postgresql.org/docs/current/sql-grant.html). No ADMIN option.
- **Attributes are never inherited:** "The role attributes LOGIN, SUPERUSER, CREATEDB, and CREATEROLE ... are never inherited as ordinary privileges on database objects are" (https://www.postgresql.org/docs/current/role-membership.html).
- **Only the group gets grants.** A scan of the migrations' text fails if a grant goes to any other role, a list included (`engine/test/db/record-grants.test.ts`; a grant built in a `DO` block would get past it). Another test holds to an exact list what the app's login, the group and PUBLIC are granted on the tables, columns and functions in `public`, on the `public` schema and on the database, and a third holds the app's memberships to the group alone, and the group's to none.
- **Making the group allows for a parallel run.** The test files run `db:roles` at the same moment, so "already there" is accepted: `42710` when the group was there before the statement, `23505` when another run made it at the same moment (both seen in the M1-6 spike). Nothing else is accepted.
- A login named like the group is refused.

## Consequences

- Run `db:roles` before `db:migrate`. A migration that grants to the group fails, in its own transaction, if the group isn't there.
- This is how it ships: at deploy, the app's identity joins the group, and the migrations don't change.
- On one server the group is shared by every database: locally by the real `ztai` and every test database. Grants live inside each database, and a test login can connect only to its own, so a test's grants reach no other database. A mutated `db:roles` in the sweep can change the group's attributes until the next run puts them back (registry #27 P-54).
- The membership options need Postgres 16 or later. A test fails below 16.
