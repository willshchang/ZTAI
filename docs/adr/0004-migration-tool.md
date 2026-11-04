# 0004. node-pg-migrate for migrations, forward only

**Status:** Superseded in part by [0009](0009-plain-sql-migrations.md) (the file format, and how the tool is called)  
**Date:** October 4, 2026  
**Source:** ADR 0002, proposal B9, the M1 plan

## Context

ADR 0002 chose Postgres and left the migration tool to the M1 plan. The proposal (B9) asks for versioned migrations, forward only, run by CI before the app deploys.

A migration is a numbered file that changes the database schema. A tool runs the files in order and keeps a table of the ones already applied, so every database ends up with the same schema.

In ZTAI the schema is part of the security model: the grants, the triggers and the unique constraints are the controls (ADR 0005). So a migration is reviewed like policy code, and a migration that has been applied must never change afterwards.

Three options were weighed:

- **node-pg-migrate.** An npm package that uses the same `pg` driver as the engine.
- **A small runner of our own.** About 80 lines. No dependency, but we would own its bugs and its tests.
- **dbmate or Flyway.** A separate binary outside npm, pinned by hand like gitleaks.

## Decision

node-pg-migrate, as a dev dependency of `engine/`. Migrations live in `engine/migrations/`.

- **Forward only.** Every migration sets `export const down = false`, which the tool's docs give as the way to say a down migration is not possible. A mistake is fixed by a new migration.
- **Raw SQL.** Migrations hold plain SQL, so a grant or a trigger reads exactly as Postgres runs it.
- **One transaction each.** Per the docs, migrations run in a transaction by default, so a failed migration leaves nothing half done.
- **Run as the owner role**, never as the app role (ADR 0005).
- **Merged migrations never change.** Two guards: an `ask` rule in `.claude/settings.json` on `engine/migrations/**`, so Will sees every migration edit Claude makes; and a CI check that fails if a PR modifies, deletes or renames a migration file that exists on `main`. Adding a file passes.

Docs: https://salsita.github.io/node-pg-migrate/getting-started , https://salsita.github.io/node-pg-migrate/cli and https://salsita.github.io/node-pg-migrate/migrations/

## Consequences

- One more dev dependency, watched by Dependabot. No second language and no binary to pin by hand.
- The tool keeps its history in its own table (`pgmigrations` by default), which the app role does not need to write.
- There is no rollback. That is wanted: the record and the lifecycle must not be quietly undone.
- **Not verified when this was written:** how the tool loads migration files in an ESM package on Node 24 with type stripping, and its plain `.sql` file format. The first database PR of M1 starts with a short spike. If the tool does not fit, a small runner of our own replaces it and a new ADR supersedes this one.
- "Applied" is read as "merged to `main`", because that is what CI can check. A migration can still be changed on its own branch before it merges.
