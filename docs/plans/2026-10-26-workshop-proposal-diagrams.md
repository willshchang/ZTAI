# Plan: Workshop (#23), the proposal's A5 and B2 diagrams, and the Dependabot records

Accepted by Will on 2026-10-26, with the verifier skipped and Items P-23 and P-24 fixed in this PR (decisions below). A Workshop change, outside the milestone plans. The brief came from the reviewer chat (`Dev\pr-in-progress\ZTAI diagrams brief.md`, outside the repo, SHA-256 `90715247e3ea874dcb75622dfd1dc080b11bfb5d2e708eb809ff4150a20f2108`). Docs only: no engine code, no guard file.

- PR title: `Workshop (#23): the proposal's A5 and B2 diagrams, and the Dependabot records`
- Branch: `docs/proposal-diagrams`, off `main` at `017e73e` (the merge of #21).
- Intent: none. This is not a milestone or a feature.
- Modules: Repo layout and ADRs (the proposal); Review and registry.
- Registry rows settled: none.

## Context

The A5 request-flow diagram and the B2 lifecycle diagram in `docs/ReQ_Proposal.md` say less than the text, or something different:
- A5 draws record writes as solid lines, has no line for the answer going back to the source, and puts Revoke on the "announced" line instead of sending the request back to a person.
- B2 ends a request at `reverted`, though the Revoke bullet says it goes back to a person. It has no move for an approval that expires unused.

Will decided both B2 moves on Oct 26. The reviewer wrote the new blocks, which go in as given. The two Dependabot review records (#20, #21) come in by hash.

The rules for diagrams on GitHub (Will agreed them on Oct 26): GitHub's default look, no `classDef`, `linkStyle` or `style` lines; solid lines move forward; dotted lines are written to the record or a log, or a reply; a path that only runs sometimes is solid with the condition in its label; one line under the title says what dotted means and what the diagram leaves out.

## Found while planning

- **The brief's sources check out.** A6 ("Revoke and send to a person"), A7 ("a decline, block or timeout goes back to the agent as a clear answer") and B4 (`GET /requests/{id}`, agents poll for their answer).
- **The records' facts match git.** #20: `320583d` by `dependabot[bot]`, merged as `f4aec4b`, 2 files, 66 lines added and 66 removed. #21: `60855ca` by `dependabot[bot]`, merged as `017e73e` after `f4aec4b`, 5 and 5.
- **Nothing else names `reverted` or `executing`** outside the proposal and two historical plans, which keep their text (the M1 plan's lifecycle table follows B2 when M1-5 builds it). B3's `request_transitions` table points at B2, so it needs no change.
- **The brief's A5 lede left out paths the text has** (P-23, P-24). Will's lede below names them.
- **"Never mind" (A6, Mark 1.1) is a second kind of reversal.** It is outside Mark 1, so B2 needs no move for it now.
- **The render can't be checked from Claude Code's session** (no browser tool). Claude Code confirms the pushed blocks are byte for byte the brief's; Will checks the render on GitHub, in light and dark, before the merge.
- **The PR number.** #22 was the last, so this one should be #23. Dependabot could take it first, as it did with #22 (`#22 P-16`). If it does, the title and this plan follow the real number and the commits keep theirs.

## Decisions taken

1. **Verifier:** skipped (Will). The checks below cover a docs-only change.
2. **P-23 and P-24: fixed in this PR (Will).** The brief's A5 lede is replaced with Will's text, wrapped like the prose around it, words unchanged:

   > How one request is approved. Dotted lines are a write to the decision record, or the answer going back to the source. Only some are drawn: every step lands on the record (step 6), and a decline, block or timeout also goes back to the source as its answer (A7). A Revoke's opposite action runs through the executor (B2), which isn't drawn either. The engine's other parts (the hook gate, Canonical, Fingerprint and Directory) and the kill switch are left out; B7 and the M1 plan in docs/plans/ cover them.

   The two Mermaid blocks stay byte for byte the brief's.

## Changes

**Commit 1 (`docs:`): A5 and B2** in `docs/ReQ_Proposal.md`.

| Where | Change |
|---|---|
| Header | **Last Updated:** October 26, 2026 |
| A5 | Will's lede (decision 2) under `## A5. How it works`, above the block |
| A5 block | Replaced with the brief's block, exactly |
| A5 step 4 | Ends with "A Revoke sends the request back to a person." Step 5 unchanged |
| B2 block | Replaced with the brief's block, exactly: `reverted --> pending: sent to a person` and `approved --> expired: approval not used in time` are the two new moves, and `reverted` is no longer an end state |
| B2 Expiry bullet | Ends with "An approval not used before it expires moves the request from `approved` to `expired`." |
| B2 Revoke bullet | "...sends the request back to a person (`reverted`, then `pending`): the same request, not a new one." |
| Change log | New top entry: "**October 26, 2026:** A5 and B2 diagrams fact-checked against the text. A5: record writes and the answer to the source are dotted, Revoke goes back to a person, a line names what is left out. B2: `reverted` goes back to `pending`; `approved` can expire." |

**Commit 2 (`docs:`): the Dependabot records,** copied byte for byte from `Dev\pr-in-progress\`, each checked by SHA-256 three times: the source before the copy, the working file after, and the committed blob.

| Source | To | SHA-256 |
|---|---|---|
| `PR-20.md` | `docs/reviews/PR-20.md` | `9939fbb697a2e85d6cfc65b96da60c35c8c8cb57fe546a21168ad2fc9db02cb7` |
| `PR-21.md` | `docs/reviews/PR-21.md` | `3de2aa505995e395ddfb66a0703e67311524ba3e589e984bb771a22703aa7db0` |

## Steps

1. Commit this plan (`docs:`).
2. Commit 1: the proposal edits.
3. Commit 2: copy and hash the two records.
4. Run the checks below, then write the handoff.
5. `gitleaks git` and `gitleaks dir .`, then `git push -u origin docs/proposal-diagrams` and `gh pr create`. Will merges.

## Verification

- From the repo root: `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:hooks`. Docs only, so the counts match `017e73e`.
- The two Mermaid blocks in the proposal are compared byte for byte with the brief's, on the working file and on the branch's file after the push.
- The acceptance scenarios: the only move out of `reverted` is to `pending`; `approved --> expired` is a move; every dotted A5 line ends at the decision record or the source.
- `git diff --name-only main` lists only `docs/ReQ_Proposal.md`, `docs/reviews/PR-20.md`, `docs/reviews/PR-21.md` and this plan.
- Will checks both diagrams render on GitHub, in light and dark, before the merge.

## Drift from the plan

- **Round 1 (`adc81a0`) replaced the B2 block with the reviewer's reordered one** (R1-3): the same 19 moves, written in the order a request goes through them, so only `reverted --> pending` runs back up the diagram. Checked on fix day 1: the moves at `ba57ae5` and at `adc81a0` are the same set.
- **Round 1 also copied `docs/reviews/issue-registry.md` and `docs/reviews/PR-23.md` from the reviewer by hash.**
- Added on fix day 1 (#24), registry #23 P-25.

## Items

| ID | Kind | Grade | Area | Module | Impact | Issue | Decision | When |
|---|---|---|---|---|---|---|---|---|
| P-22 | Gap | Low | Engine | Lifecycle; Executor (Graph) | Product | If the opposite action of a Revoke fails, B2 has no move for it (`executed --> reverted` assumes it worked) | Open. Will settles it in M1-5's `intent.md` | M1-5 intent |
| P-23 | Docs | Low | Docs | Repo layout and ADRs | Docs | The brief's A5 lede named the engine parts it leaves out, but not paths the text has: a decline, block or timeout also goes back to the source (A7), yet the only answer line starts at the executor; and Revoke's opposite action runs through the executor (B2), which isn't drawn | Fixed in this PR: Will's lede names them (decision 2) | This PR |
| P-24 | Docs | Nit | Docs | Repo layout and ADRs | Docs | Step 6 says every step lands in the decision record, and the Auto-approve box says "rule and version recorded", but no dotted line runs from it (or from Intake or Policy) to the record, and the lede didn't say only some writes are drawn | Fixed in this PR: Will's lede says only some are drawn (decision 2) | This PR |
