# Review: PR #9, M1-4: the Access and Agent permission types

**Purpose:** the review record for PR #9.  
**Kind:** Record  
**Topic:** the eZTrust Engine (ZTAI)  
**Owner:** the reviewer chat (Claude); Will merges  
**Source or copy:** source in this repo  
**Last Updated:** October 18, 2026  
**Related:** `docs/reviews/README.md` (the format), `docs/plans/` (this PR's plan)

---

## 1. Scope

Branch `feat/policy-request-types`, commits `2953a9a` to `4f6629c`.  
Merged as `180ee5c`.

## 2. Findings

| ID | Severity | Finding | Decision | Settled by |
|---|---|---|---|---|
| V-1 | Medium | The same friction flag could be raised twice on one answer. | Fixed | `4f6629c` |
| V-2 | Medium | Ten sweep entries were missing or didn't break what they named. | Fixed | `4f6629c` |

## 3. Verified passes

- Linux: 455 tests pass.  
- Sweep: 297 of 297 caught.  
- The reviewer ran the attack story and 12 edge cases against the real registry; all held.

---

## Change log

- **October 18, 2026:** back-filled from the commit history and the Completed log; rounds and severities not recorded at the time.
