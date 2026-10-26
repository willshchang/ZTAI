# Plan: Workshop (#22), the threat model layout, the Fingerprint module and the name-rules module

Accepted by Will on 2026-10-25, with option A for both decisions (decision 2 widened, below) and Items P-11, P-13 and P-14 settled. A Workshop change, outside the milestone plans. The brief came from the reviewer chat (`Dev\pr-in-progress\PR-20 brief.md`, outside the repo, SHA-256 `46e7bce453df62fbd2dd696e84fd65b35c043d670cfea8c4a48cad98bbb3df69`).

- PR title: `Workshop (#22): threat model layout, the Fingerprint and name-rules modules`. The brief, the commits, the branch and this file's name say #20 (see "Drift from the plan").
- Branch: `workshop/pr20-threat-model-and-modules`, off `main` at `d101ec0` (the merge of #19).
- Intent: none. This is not a milestone or a feature.
- Registry rows settled: M-2 and M-3 (logged by the reviewer in this PR's registry update).

## Context

Two import cycles sit in the engine's foundation, and the threat model is hard to read as one wide table per section.

1. **Canonical and Intake import each other (M-2).** `engine/src/canonical/fingerprint.ts` imports the type `Request` from `engine/src/request/types.ts`, which imports `CanonicalObject` from `engine/src/canonical/canonical.ts`. Only `fingerprintRequest` needs `Request`.
2. **Policy and Directory import each other (M-3).** `engine/src/directory/static.ts` imports `ID_PATTERN`, `NAME_PATTERN` and `OWNER_ROLE` from `engine/src/policy/names.ts`, while policy imports `engine/src/directory/types.ts`.
3. **The threat model layout.** The reviewer rebuilt each section as an index table followed by one entry per threat, with every row's text unchanged.

Behaviour does not change. Only file paths, imports, scans and docs change.

## Found while planning

- `engine/sweep/mutations.ts` has no entry for the fingerprint. PR 6 swept it by hand, before the list existed (`2026-10-04-m1-pr2-canonical-fingerprint.md`, "Mutation sweep"). Threat row P3 says Built for the fingerprint, and no entry can run that sweep again (Item P-12).
- ADR 0006 and the comment in `canonical.ts` name no file path, so the brief's request to update them needs no change (Item P-14).
- The purity scan treats `policy/` and `directory/` as one zone. It does not see which way an import between them goes, and it scans only `canonical.ts` in `canonical/`.
- `type-imports.test.ts` scans all of `engine/src/` for importers of the two type policy files, so it covers the moved files with no change.

## Decisions taken

1. **The fingerprint's sweep entries (A).** Added in this PR under the letter F, each caught by a fixed test.
2. **An import scan (A, widened by Will).** `engine/test/unit/module-imports.test.ts` holds an allowlist for every entry in `engine/src/`, default deny, so a new folder or file fails until it is listed:

   | Entry | May import from the engine |
   |---|---|
   | `canonical/` | nothing |
   | `fingerprint/` | `canonical/` |
   | `request/` | `canonical/`, `fingerprint/` |
   | `name-rules/` | nothing |
   | `directory/` | `name-rules/` |
   | `policy/` | `canonical/`, `name-rules/`, `directory/`, `request/` |
   | `index.ts` | nothing |

   Type-only imports count. No package is added.
3. **P-11 (yes).** In "How to read this", "This file is written in M0, before any engine or app code, so most rows are Planned." becomes "This file was first written in M0, before any engine or app code." Its module is Repo layout and ADRs.
4. **P-13.** The Module Map stays private and is not committed. Section 4 of `docs/reviews/README.md` lists the allowed Module values instead, exactly as Will gave them, and says that an issue in two modules lists both, separated by "; ".
5. **P-14.** Closed as no change.

## Changes

**Commit 1: the threat model layout (`docs:`).** `docs/THREAT_MODEL.md` is replaced with the reviewer's file, copied byte for byte and checked by SHA-256 three times: the source before the copy, the working file after, and the committed blob. A script outside the repo rebuilds the old tables from the new entries and compares them with the file at `d101ec0`. The file is not edited in this commit.

**Commit 2: the Fingerprint module (`chore:`), settles M-2.**

| What | From | To |
|---|---|---|
| `fingerprint()`, `FingerprintInput` | `engine/src/canonical/fingerprint.ts` | `engine/src/fingerprint/fingerprint.ts`, importing only Canonical and `node:crypto` |
| `fingerprintRequest()` | the same file | `engine/src/request/fingerprint.ts` |
| the tests | `engine/test/unit/canonical/fingerprint.test.ts` | `engine/test/unit/fingerprint/fingerprint.test.ts`, every case kept, only the imports changed |

- Imports updated in `request-types.test.ts`, and the sample path in `lint-rules.test.ts`.
- Threat row P3, Check it: `engine/test/unit/canonical/`, `engine/test/unit/fingerprint/`, `engine/test/unit/request/`, `engine/test/unit/policy/blast-radius.test.ts`.
- The F entries for the fingerprint, and the import scan with its F entries.

**Commit 3: the name-rules module (`chore:`), settles M-3.**
- `engine/src/policy/names.ts` moves to `engine/src/name-rules/name-rules.ts`, which imports nothing. Its header comment says why it has its own module.
- The six importers point at it: `policy/access.ts`, `agent-permission.ts`, `base.ts`, `registry.ts`, `version.ts` and `directory/static.ts`.
- `names.test.ts` moves to `engine/test/unit/name-rules/name-rules.test.ts`.
- Guard file `eslint.config.mjs`: `engine/src/name-rules/name-rules.ts` joins the files held to the purity rules, and the comment above them names both files.
- `purity.test.ts`: `PURE_FILES` holds both files. Without the exceptions, the scan reports exactly the imports of those two files. The sample tree gains a `name-rules/name-rules.ts` that imports.
- `lint-rules.test.ts`: the banned samples also run against `engine/src/name-rules/name-rules.ts`, and the real file is linted.
- Sweep: S21b, R35, R36 and B1 move to the new path. Two F entries drop the new file from the lint rules and from the scan.
- Threat row E8, Status: it names both files that policy may import a value from, and says the lint rules cover the two folders and those two files.
- The import scan gains the `name-rules/`, `directory/` and `policy/` lines.

**Commit 4: the registry field and the stale line (`docs:`).**
- `docs/reviews/README.md`, section 4: Module joins the fields, with the allowed values.
- `docs/THREAT_MODEL.md`: the P-11 sentence.
- The registry itself arrives from the reviewer by hash in round 1.

**Allowed Module values**, for section 4:

- Engine: People and tickets; ReQ app; API and sign-in; Hook gate; CLI, MCP, SDK; Intake; Canonical; Fingerprint; Name rules; Policy; Directory; Lifecycle; Friction reports; Executor (Graph); Decision record; Store (Postgres); Outage alert and push; Demo.
- Workshop: Intent and plans; Guards; Policy skills; CI; Mutation sweep; Cleaner and QA checks; Verifier agent; Review and registry; Handoff and relay; Clean room; Repo layout and ADRs (also the threat model and the proposal); Control Panel and docs.

## Steps

1. Commit this plan (`docs:`).
2. Commit 1: copy, hash three times, run the rebuild check.
3. Commit 2: move the code and tests, add the import scan and the F entries, update P3.
4. Commit 3: move `names.ts` to `name-rules/`, update the scans, lint config, sweep entries and E8.
5. Commit 4: section 4 and the P-11 sentence.
6. Run the checks below, then the `verifier` subagent, then write the handoff.
7. `git push -u origin workshop/pr20-threat-model-and-modules`, then `gh pr create`. Will merges.

## Verification

- From the repo root: `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:hooks`.
- `npm run sweep -- <ids>` on a clean tree: every F entry, and S21b, R35, R36, B1, R31 to R34, Z13, S21d to S21i.
- `git diff --name-only main`: `eslint.config.mjs` is expected to be the only guard file.
- A grep for `canonical/fingerprint` and `policy/names` outside `docs/plans/` and `docs/reviews/` returns nothing.

## Drift from the plan

- **The module is named `name-rules`, not `names`.** Will changed the name during the build, before commit 3: `engine/src/name-rules/name-rules.ts`, the tests in `engine/test/unit/name-rules/`, and the same name in the importers, `eslint.config.mjs`, `purity.test.ts`, `lint-rules.test.ts`, the import scan, the sweep entries and threat row E8. The Module value is "Name rules". This plan was updated to match.
- **The import scan's directory and policy lines in commit 2.** Every entry in `engine/src` must be listed and every allowance used, so commit 2 lists what the code imported then: `directory/` may import `policy/`, and `policy/` may import `canonical/`, `directory/` and `request/`. Commit 3 changes both lines to the table above. The change between the two commits is the M-3 fix.
- **The scan checks that every allowance is used.** Without that, widening a line (for example letting the directory import policy again) would fail no test. Sweep entry F16 is that case.
- **`purity.test.ts` names two type policy files from parts.** Written out as quoted paths, they trip the scan in `type-imports.test.ts`, as that file explains. Seen on the first test run of commit 3.
- **The PR is #22, not #20.** The brief named it #20, but two Dependabot PRs opened first and took #20 and #21, so GitHub numbered this one #22. The title and this plan say #22. The commits, the branch and this file's name keep #20, because renaming pushed commits needs a force push, which is not allowed (registry `#22 P-16`).
- **Three changes the Changes section leaves out** (registry `#22 P-19`):
  - `engine/test/unit/policy/agent-permission.test.ts`: its `OWNER_ROLE` import and one comment point at `name-rules.ts` (commit 3).
  - `engine/test/unit/name-rules/name-rules.test.ts`: its header comment was rewritten for the new path (commit 3).
  - S21c was run in the sweep as well as the list under Verification, because its replace text changed (it now imports `../name-rules/name-rules.ts`). 34 entries ran, all caught.
- **Round 1 fix commit.** It brings the reviewer's registry and the review record `docs/reviews/PR-22.md`, copied by hash, and four small edits:
  - section 4 of `docs/reviews/README.md` no longer points at the private Module Map (`#22 P-15`)
  - threat row P12's Check it names `engine/test/unit/name-rules/name-rules.test.ts` (`#22 P-18`)
  - the sample in `purity.test.ts` names `../policy/combine.ts`, so no old path is left outside `docs/plans/` and `docs/reviews/` (`#22 P-20`)
  - the PR number fix in this plan (`#22 P-16`)

## Items

| ID | Kind | Grade | Area | Module | Impact | Issue | Decision | When |
|---|---|---|---|---|---|---|---|---|
| P-11 | Docs | Nit | Docs | Repo layout and ADRs | Docs | "How to read this" in the threat model says most rows are Planned, which is no longer true | Fixed in this PR with the wording above (Will) | This PR |
| P-12 | Gap | Low | Engine | Fingerprint; Mutation sweep | Product | P3 is Built for the fingerprint, but the sweep list had no fingerprint entry | Fixed in this PR: the F entries (decision 1) | This PR |
| P-13 | Docs | Nit | Docs | Review and registry | Docs | The brief and the Module field point at a Module Map that is not in the repo | The map stays private; section 4 lists the allowed values (Will) | This PR |
| P-14 | Docs | Nit | Docs | Fingerprint | Docs | ADR 0006 and the `canonical.ts` comment name no path, so the brief's update needs no change | Closed as no change (Will) | This PR |
| P-10 | Docs | Nit | Workshop | Handoff and relay | Workshop | The two memory note edits (the questions' copy in plan mode, the five-part layout) | Shown in the plan handoff for the reviewer to close | This PR's review |
