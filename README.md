# ZTAI

**ZTAI** is a Zero Trust engine for the AI era: every action, by a person or an agent, gets a verified identity, a policy decision and a record. **ReQ** is the first app built on it: the place a person decides when the policy says "this needs a person".

Status: Mark 1, milestone M1 (engine core) in progress. Built so far: canonical JSON, the fingerprint, the request validator, the base policy rules and the two request types of Mark 1 (Access and Agent permission) with their blast radius lists. Policy is not called by anything yet. A local Postgres, its roles and the migration runner are in place, with the first table: the decision record, which the app can add to and read and nothing else, hash-chained and checked by the database itself, and the request lifecycle: the requests table, whose moves, starting state and locked columns the database holds (proposal B2, ADR 0013). Nothing calls the record or the lifecycle yet. No API or app code yet.

To see policy decide, run `npm run demo` from the repo root (after `npm ci`). It sends six requests through the policy registry against the lab list, two ordinary ones and an attack story by an agent, and prints each decision in plain words. Lab data only; nothing is executed.

## Where things are

| What | Where |
|---|---|
| Product proposal and Mark 1 build spec | [docs/ReQ_Proposal.md](docs/ReQ_Proposal.md) |
| Threat model | [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) |
| Decisions (ADRs) | [docs/adr/](docs/adr/) |
| Plans, one per milestone or feature | [docs/plans/](docs/plans/) |
| Intents, one per milestone or feature, written before its plan | [intent/](intent/) |
| Review records, one per PR, and the issue registry | [docs/reviews/](docs/reviews/) |

## How it's built

Every change goes through a branch and a pull request. A plan is accepted before any code, and nothing is pushed to `main` directly. See proposal B9.

## Local database

**`.env` holds throwaway local values only. A real secret never sits on a developer's machine; production uses Key Vault or a managed identity.**

Docker Desktop must be running. Create `.env` at the repo root with these four lines, and three values of your own, letters and digits only. Value A is used twice. Never commit it, and never paste it into a chat. There's no `.env.example`, because `.gitignore` ignores `.env.*`.

```
POSTGRES_PASSWORD=<value A>
ADMIN_DATABASE_URL=postgres://postgres:<value A>@127.0.0.1:5432/ztai
DATABASE_URL=postgres://ztai_owner:<value B>@127.0.0.1:5432/ztai
APP_DATABASE_URL=postgres://ztai_app:<value C>@127.0.0.1:5432/ztai
```

From the repo root:

| Command | What it does |
|---|---|
| `docker compose up -d`, then `docker compose ps` | Starts the database, on this machine only. Wait for `healthy` |
| `npm run db:roles` | Creates `ztai_owner`, `ztai_app` and the group `ztai_app_group` that the migrations grant the app's rights to. Safe to run again. Run it before `db:migrate`, and again after pulling a change to it |
| `npm run db:migrate` | Runs the migrations in `engine/migrations/`, in order. Run it again after pulling a new migration |
| `npm run test:db` | Runs the database tests. Each test file makes its own database and removes it |
| `docker compose down -v` | Stops it and **wipes the database**. Needed if you change value A: Postgres takes it only the first time |

`npm test` needs none of this. `npm run test:db` fails, and doesn't skip, when the URL is missing.
