# Review findings

**Purpose:** the record of every PR review: what was found, what was decided, and what settled it.  
**Kind:** Record  
**Topic:** the eZTrust Engine (ZTAI)  
**Owner:** the reviewer chat (Claude); Will merges  
**Source or copy:** source in this repo  
**Last Updated:** October 18, 2026  
**Related:** `docs/plans/` (what was planned), `intent/` (why), `docs/THREAT_MODEL.md` (the rows each finding touches)

---

## 1. One file per PR

`PR-<number>.md`, written by the reviewer chat and committed by Claude Code in the PR's fix commit, so the record lands with the code it describes. Will's merge approves both.

## 2. What each file holds

- The PR, its commit range and the commit the review ran on.
- One table, most severe first: **ID, Severity, Finding, Decision, Settled by**.
  - IDs: `R2-3` is review round 2, finding 3. `V-n` is the verifier subagent. `L-n` is a live check. `C-n` is a cold review.
  - Decision: **Fixed**, **Accepted** (with why) or **Deferred** (with where it went).
  - Settled by: a commit hash, a PR or a Roadmap item.
- The verified passes: test counts, sweep caught of total, probes that held, live checks run.

Before a merge, every row has a decision and a "settled by".

## 3. Back-filled files

`PR-9.md` to `PR-14.md` were written on Oct 18, 2026, from the commit history and the project's Completed log. Rounds and severities were not recorded at the time, so the IDs use `R-n` without a round and the severities are the reviewer's reading after the fact.

---

## Change log

- **October 18, 2026:** first version, with the back-fill for PRs #9 to #14.
