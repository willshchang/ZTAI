# Plan: Workshop, intents and review records (docs only)

Accepted by Will on 2026-10-18, after the reviewer's read, with option A for both decisions. A Workshop change, outside the milestone plans. The brief came from the reviewer chat (`Dev\Kickoff 2026-10-18\Claude_Code_Brief.md`, outside the repo).

- PR title: `Workshop: intents and review records`.
- Branch: `docs/intents-and-review-records`, off `main` at `67cf8a1` (the merge of #14).
- Intent: none. This is not a milestone, and `intent/` has no intent yet (this PR creates the folder).

## Context

The roadmap's next items include "intent.md before each milestone" and "Review findings committed". Today a milestone's why lives in chat and in the proposal, and review findings live in the handoff and the reviewer chat, so neither is in the repo. This PR adds the two folders and their back-filled records, so both are written down next to the code. The proposal already plans an `intent/` folder (`docs/ReQ_Proposal.md`, the artifact chain).

## Found while planning

- The nine drafts are LF and pure ASCII. `.gitattributes` sets `* text=auto eol=lf`, so git stores them byte for byte.
- All 22 commit hashes the review records cite exist in this repo (`git cat-file -t` prints `commit` for each).
- The docs layout in `CLAUDE.md` is the table at the top (Part, Folder, What it is).
- The root `README.md` has a "Where things are" table that lists `docs/plans/` and the ADRs. It was not in the brief (decision 2).
- ADR 0001 is about the packages and workspaces, not every folder. No change.

## Changes

1. **Copy nine files exactly** from the drafts, with `cp` in Git Bash. None is a guard file, so a shell copy is allowed, and it avoids any rewrite by a file tool. Then compare SHA-256 of each source and target.
   - `intent/README.md`, `intent/TEMPLATE.md`
   - `docs/reviews/README.md`, `docs/reviews/PR-9.md` to `PR-14.md`
2. **`CLAUDE.md`**, two rows added to the layout table:
   - `Intents | intent/ | One intent per milestone, written before its plan`
   - `Reviews | docs/reviews/ | One review record per PR (PR-<number>.md), written by the reviewer chat and committed by Claude Code in the PR's fix commit`
   - The brief says "committed by you". `CLAUDE.md` says "Claude Code" so it reads the same to any reader.
3. **`docs/plans/README.md`**, one bullet at the end: a plan names its intent at the top once `intent/` has one for that milestone.
4. **The root `README.md`**, two rows in "Where things are" (decision 2): intents, one per milestone, in `intent/`; review records, one per PR, in `docs/reviews/`.
5. **This plan**, with a drift section.

No code, test, hook, CI, settings or lock file changes. No guard file touched.

## Decisions taken

| # | Decision | Taken | Not taken |
|---|---|---|---|
| 1 | PR title and commit names (the naming rule covers plan steps and follow-ups, not a Workshop PR) | **`Workshop: intents and review records`**, commits `docs: Workshop (#N) ...` | `Roadmap: ...` |
| 2 | The root `README.md` "Where things are" table | **Add the two rows.** It is the map a new reader opens first, and it already lists plans and ADRs | Leave it, as the brief scoped |

## Steps

The branch is checked in the same command as every commit.

1. The branch, off an up-to-date `main`.
2. This plan committed (`docs:`). Both gitleaks scans, push, a draft PR so the number exists.
3. The nine files copied and their hashes checked, then the `CLAUDE.md`, `docs/plans/README.md` and `README.md` edits (`docs:`).
4. The checks below, results in the drift section and the handoff.
5. Both gitleaks scans, push, the PR body, the PR marked ready.
6. `Handoff Review.MD` overwritten with the build result.

After: the reviewer writes `Review PR-<N>.md` into `Dev\`, Claude Code copies it to `docs/reviews/PR-<N>.md` in a fix commit, Will runs the guard-file check and merges.

**Agents:** none. No verifier run: a docs-only change with nothing to test beyond the commands below. Review is never the building session.

## Verification

- Hashes: SHA-256 of each source and each repo copy, all nine equal. After the commit, `git diff --no-index` of each pair prints nothing.
- Guard files: `git diff --stat main -- :/.claude :/.githooks :/.github :/package.json :/eslint.config.mjs :/.gitignore` prints nothing.
- Whole diff: `git diff --stat main` lists only the expected files.
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:hooks`: the same counts as `main` after #14 (471 engine; 191 hook tests on Windows, 190 pass, 1 skipped).
- Not run: `npm ci` (no dependency change) and `npm run sweep` (no safety control changed). CI on the PR runs `npm ci` and the rest on Linux.

## Drift from the plan

Kept current as the build goes.

- **The reviewer re-saved two drafts after the plan was written,** before the build. The copy check uses the new hashes:
  - `intent/README.md`: `37ae542f2dc5bffc2ab2ddf89ca1470faf230c40bd2742b483aeb25440f2c3fa`. It now says Mark 1's intent is the proposal, and that intents start with the next milestone or feature.
  - `docs/reviews/PR-14.md`: `62604241f3b36bbf28481901890f48a67403e734b5bfa85b14d965df47044422`. Its Linux line now gives 191 hook tests (184 pass, 7 skipped, one because the reviewer ran as root) next to CI's 185 pass and 6 skipped.
  - The other seven are unchanged. A first try at the build stopped because the files on disk did not yet match these hashes; the reviewer saved them again and all nine then matched.
- **The PR is #17.** The plan commit (`6165aeb`) was made before the number existed, so its subject has no number.
- **The build result** (Windows 11, Node 24.21.0, at `de0ca9f`):
  - Copy check: 9 of 9 SHA-256 equal, source against the working file and against the committed blob. `git diff --no-index` of each pair prints nothing.
  - Guard files: the `git diff --stat main -- :/.claude :/.githooks :/.github :/package.json :/eslint.config.mjs :/.gitignore` check prints nothing.
  - Whole diff against `main`: 13 files, 404 lines added, none removed: the nine copies, this plan, `CLAUDE.md` (+2), `README.md` (+2), `docs/plans/README.md` (+1).
  - `npm run typecheck` and `npm run lint` clean. `npm test`: 471 pass, 0 fail. `npm run test:hooks`: 191 tests, 190 pass, 0 fail, 1 skipped (the file-permission case). The same counts as after #14.
- **A wording gap, settled by the review (R1-1):** the new `intent/README.md` says "one per milestone or feature", while the `CLAUDE.md` row, the `README.md` row and the `docs/plans/README.md` line said "milestone", as the brief worded them. All three say "milestone or feature" since `af7125c`. The finding and its decision are in `docs/reviews/PR-17.md`.
