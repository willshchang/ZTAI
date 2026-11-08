# Architecture decision records

One short file per big decision, in Michael Nygard's format: Title, Status, Context, Decision, Consequences. See https://adr.github.io/.

- Numbered in order, never renumbered.
- A decision that changes gets a new ADR; the old one's status becomes "Superseded by NNNN".

| # | Decision | Status |
|---|---|---|
| [0001](0001-repo-layout.md) | One repo, `engine/` and `apps/req/` | Accepted |
| [0002](0002-postgres.md) | Postgres for the database | Accepted |
| [0003](0003-policy-in-plain-typescript.md) | Policy in plain TypeScript | Accepted |
| [0004](0004-migration-tool.md) | node-pg-migrate for migrations, forward only | Superseded in part by 0009 |
| [0005](0005-database-access.md) | Database access: `pg`, two roles, rules held by the database | Accepted |
| [0006](0006-canonical-json-fingerprint-and-chain-hash.md) | Canonical JSON, the fingerprint and the chain hash | Accepted |
| [0007](0007-friction-reports.md) | Friction reports | Accepted |
| [0008](0008-enforcement-where-the-action-executes.md) | Enforcement sits where the action executes | Accepted |
| [0009](0009-plain-sql-migrations.md) | Plain `.sql` migrations, run through `runner()` | Accepted |
| [0010](0010-app-grants-to-a-group-role.md) | The app's grants go to a group role | Accepted |
| [0011](0011-the-record-in-postgres.md) | The decision record in Postgres | Accepted |
| [0012](0012-database-outage-alert.md) | The database outage alert | Accepted |
| [0013](0013-the-lifecycle-in-postgres.md) | The request lifecycle in Postgres | Accepted |
