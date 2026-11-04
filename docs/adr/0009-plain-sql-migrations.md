# 0009. Plain `.sql` migrations, run through `runner()`

**Status:** Accepted  
**Date:** November 1, 2026  
**Source:** ADR 0004, the M1-5 plan (`docs/plans/2026-11-01-m1-5-local-postgres.md`)

## Context

ADR 0004 chose node-pg-migrate and said every migration sets `export const down = false`. That makes each migration a code file. It also listed the tool's plain `.sql` format and how it runs on Node 24 as not verified.

The M1-5 spike ran node-pg-migrate 9.0.0 on Node 24.21.0 against Postgres 18.6, in an ESM `.ts` file with type stripping. It passed all its checks. The facts here come from that run and from the 9.0.0 package. The tool's docs site shows 10.0.0-alpha.7, so it is not the source for them.

Two things it showed:

- A `.sql` file with no `-- Down Migration` section has `down` set to `false`, and running it backwards is refused ("User has disabled down migration on file").
- The tool's command line turns `single-transaction` on by default, so one failure rolls back every pending migration. `runner()` keeps each migration in its own transaction unless `singleTransaction` is true.

## Decision

This replaces the "Forward only" line of ADR 0004, and adds to its "One transaction each" line. The rest of ADR 0004 stands.

- **Migrations are plain `.sql` files**, named `0001_name.sql`, in `engine/migrations/`. What is reviewed is exactly what Postgres runs, and no JavaScript runs at migration time.
- **Forward only:** a file has no Down section. A test refuses a file with one, and any file name outside that form (`engine/test/unit/db/migrations-folder.test.ts`).
- **`npm run db:migrate` calls `runner()`, never the tool's command line,** with `singleTransaction: false` written out. A test fails if a failed migration takes an earlier one with it (`engine/test/db/migrate.test.ts`).

Docs: https://salsita.github.io/node-pg-migrate/api

## Consequences

- A SQL file can't hold logic, such as reading a value before writing. A migration that needs it would need a new decision.
- `engine/migrations/` holds only migrations and `.gitkeep`. The tool stops on any other file ("Unknown file extension").
- Someone who runs the tool's binary by hand gets its other default. Nothing stops that; `CLAUDE.md` gives only `npm run db:migrate`.
