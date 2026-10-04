# 0001. One repo, `engine/` and `apps/req/`

**Status:** Accepted  
**Date:** October 3, 2026  
**Source:** Proposal A10 and B7

## Context

The product core is the ZTAI engine: policy, lifecycle, record, executors and the API. ReQ is the first app on top of it. Other clients are planned (hooks, a CLI, an MCP server, an SDK), and they all go through the same API. The boundary between the engine and its clients has to be real from the first commit, or the app will grow shortcuts into the engine.

It is a solo build. Every extra repo means another CI setup, another set of hooks and another place for rules to drift.

## Decision

One private repo with two packages, joined by npm workspaces:

- `engine/`: the ZTAI engine and its API. A TypeScript package of its own.
- `apps/req/`: the Expo app. It is one client of the engine's API and imports no engine code.

The root holds the shared tooling: one `package.json` with the `workspaces` field, one lock file, one TypeScript and ESLint config, the git hooks and CI. Later apps go under `apps/`.

A workspace is npm's way to keep several packages in one repo with a single install and a single lock file: https://docs.npmjs.com/cli/v11/using-npm/workspaces

## Consequences

- One place to build, one CI, one PR can change the API and its client together.
- The engine can be lifted into its own repo or published later, because nothing reaches into it except through the API.
- "The app imports no engine code" is a rule held by review for now. A lint rule can enforce it once the app exists (M3).
- Expo in an npm workspace needs some care with its bundler setup. That is checked against the Expo docs when the app is created in M3, not now.
- Dependabot watches one npm manifest at the repo root.
