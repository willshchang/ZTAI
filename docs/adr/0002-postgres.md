# 0002. Postgres for the database

**Status:** Accepted  
**Date:** October 3, 2026  
**Source:** Proposal B2, B3, B6 and B7

## Context

The engine needs a database that can do three things the security model depends on:

- Refuse lifecycle transitions that aren't allowed (B2).
- Keep the decision record append-only, enforced by the database and not only by the app's code (B6).
- Hand approved work to the executor through an outbox table, in the same transaction as the decision (B2).

Every table carries `tenant_id` from day one (B3), and deploy is to Azure (B7).

## Decision

Postgres.

- **Local:** Postgres in Docker while building.
- **Deployed:** an Azure-hosted Postgres. The exact option and cost are picked at M4 (open question B11.2).
- **Append-only record:** the app's database role is granted `INSERT` and `SELECT` on `record_chain`, never `UPDATE` or `DELETE`. Postgres privileges are per role and per table: https://www.postgresql.org/docs/current/ddl-priv.html
- **Changes:** versioned migrations, forward only, run by CI before the app deploys.

## Consequences

- Append-only is a database permission, so a bug in the app can't edit the record. The threat model row E2 is checked by a test that tries an update under the app's role and expects a refusal.
- A database owner or superuser can still rewrite the table. That is why the chain is hash-linked now, and why copying the chain head to immutable storage is planned for later (threat model E3).
- Docker is needed on the build machine from M1.
- The migration tool is not chosen here. It is picked in the M1 plan.
- The network path stays private: the database is reached over Tailscale, never from the public internet (B7).
