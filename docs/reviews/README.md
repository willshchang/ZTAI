# Review records and the issue registry

**Purpose:** the record of every PR review (what was found, what was decided, what settled it), the issue registry that tracks every issue until it is closed, and the rules for both.  
**Kind:** Record  
**Topic:** the eZTrust Engine (ZTAI)  
**Owner:** the reviewer chat (Claude); Will merges  
**Source or copy:** source in this repo  
**Last Updated:** November 10, 2026  
**Related:** `docs/reviews/issue-registry.md`, `docs/plans/` (what was planned), `intent/` (why), `docs/THREAT_MODEL.md` (the rows each issue touches)

---

## 1. One file per PR

`PR-<number>.md`, written by the reviewer chat and committed by Claude Code in the PR's fix commit, so the record lands with the code it describes. Will's merge approves both. A dependency update is recorded, not reviewed, and its record is committed with the next PR.

**Copied by hash.** The reviewer writes each record (and each registry update) outside the repo. Claude Code copies it with `cp` and checks its SHA-256 three times: the source before the copy, the working file after it, and the committed blob (`git show HEAD:<path> | sha256sum`). On any mismatch it writes nothing more, stops, and puts the expected and actual hashes in the handoff. This check caught two stale drafts in #17.

## 2. What each record holds

- The PR, its commit range and the commit the review ran on.
- One table, most serious first: **ID, Grade, Issue, Decision, Settled by**.
  - IDs: `R2-3` is review round 2, issue 3. `V-n` is the verifier subagent, `L-n` a live check, `C-n` a cold review. `F-n` is a follow-up logged from the review's notes rather than its table. `P-n` is an Item Claude Code raised in its plan or handoff.
  - Grade: **High**, **Low** or **Nit** (section 3). Records before the issue registry used Severity (High, Medium, Low, Nit, with Important for High); in the registry, Medium counts as High.
  - Decision: **Fixed**, **Parked** (with when, and why then), or **Closed by design** (with why).
  - Settled by: a commit hash, a PR, or for a parked issue its registry row.
- The verified passes: test counts, sweep caught of total, probes that held, live checks run.
- A Coverage section: each source and how much of it was read.
- When a later PR moves a threat row's live-check story out of `docs/THREAT_MODEL.md`, the record of the PR the story came from gets a last section before its change log, "Stories moved from the threat model", with one part per row (`### Row B4`). The row's History links to that part. Nothing else in the record changes.

Before a merge, every row has a decision, and every parked issue is in the registry.

## 3. How issues are settled

The grade decides when an issue is fixed, never whether. Every issue is closed in the end.

| Grade | Means | When |
|---|---|---|
| **High** | It has a concrete exploit path, breaks behaviour, or makes a security claim wrong (a threat row, a control's limit) | Fixed inside the PR |
| **Low** | A real issue with none of the above | The next fix day, or an earlier trigger named in the registry |
| **Nit** | Wording, style, a count | The next fix day |

Each parked issue carries one or two lines on why it waits, and its trigger or fix day. Reviews stop at two rounds; a third only for a High issue.

## 4. The issue registry

`docs/reviews/issue-registry.md` holds every issue from every review and every follow-up, open and closed. Its fields: ID (`#<PR> <record ID>`), kind, grade, area, module (the module or Workshop part the issue sits in, one of the values below), impact, the issue, the decision and why, when, status, and settled by.

| Kind | What it covers |
|---|---|
| **Defect** | A bug or a security issue in code, tests, hooks or CI |
| **Gap** | A known limit, chosen for now and written down |
| **Hardening** | A Workshop improvement that isn't a defect |
| **Architecture** | Design work: deeper modules, simpler interfaces |
| **Docs** | Wording that is wrong or stale |

Area is Engine, Workshop, Lab or Docs. Impact is Product (the engine's decision path), Workshop or Docs.

Module is one of the values below. An issue in two modules lists both, separated by "; ".

- **Engine:** People and tickets; ReQ app; API and sign-in; Hook gate; CLI, MCP, SDK; Intake; Canonical; Fingerprint; Name rules; Policy; Directory; Lifecycle; Friction reports; Executor (Graph); Decision record; Store (Postgres); Outage alert and push; Demo.
- **Workshop:** Intent and plans; Guards; Policy skills; CI; Mutation sweep; Cleaner and QA checks; Verifier agent; Review and registry; Handoff and relay; Clean room; Repo layout and ADRs (also the threat model and the proposal); Control Panel and docs.

Claude Code ends every plan and every handoff with an **Items** section in these fields: each issue it found, with its suggested grade and when. Will and the reviewer decide, and the registry is updated in the same PR.

## 5. Fix days

Every 4th PR is a fix day (dependency updates don't count). It works through the open issues, oldest first, and can be split into a Harden PR and an Architecture PR when the list is mixed. The registry's header says which PR is next.

## 6. Back-filled files

`PR-9.md` to `PR-14.md` were written on Oct 18, 2026, from the commit history and the project's Completed log. Rounds and severities were not recorded at the time, so the IDs use `R-n` without a round and the severities are the reviewer's reading after the fact.

---

## Change log

- **October 18, 2026:** first version, with the back-fill for PRs #9 to #14.
- **October 21, 2026:** the copy-by-hash rule; grades (High, Low, Nit) and how issues are settled; the issue registry, its kinds and Code's Items section; fix days every 4th PR.
- **October 21, 2026 (later):** `P-n` IDs for Code's Items.
- **November 10, 2026:** section 2 names the last section a record can hold, "Stories moved from the threat model" (Workshop (#32), Item P-79).
