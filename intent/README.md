# Intents

**Purpose:** why each milestone exists, in the problem owner's words, written before its plan.  
**Kind:** Plan  
**Topic:** the eZTrust Engine (ZTAI)  
**Owner:** the reviewer chat (Claude); Will merges  
**Source or copy:** source in this repo  
**Last Updated:** October 18, 2026  
**Related:** `docs/plans/` (each plan links back to its intent), `docs/reviews/` (each review checks the PR against both)

---

## 1. What an intent is

A short file that says what problem a milestone solves, before anyone plans how. It comes from the alignment talk between Will and the reviewer chat, in Will's words. Adapted from Stage 1 of Anthropic's AI-native SDLC playbook ("Capture as intent.md").

## 2. When to write one

- Mark 1 already has its intent: the proposal serves as the `intent.md` and `spec.md` for Mark 1 (`docs/ReQ_Proposal.md`, "The artifact chain"). Intents here start with the next milestone or feature and narrow it down.
- One per milestone or feature, before its first plan in `docs/plans/`.
- A new idea that comes up mid-build gets its own intent with **Status: draft**, instead of changing the milestone in flight.
- Half a page. If an intent takes longer to write than the conversation took, it's too heavy.

## 3. How it is used

1. Copy `TEMPLATE.md` to `intent/<milestone>.md` (for example `intent/m1-5.md`).
2. Will reads it and sets **Status: ready**. The merge that adds it is the acceptance.
3. The milestone's plan names its intent at the top.
4. Each review asks whether the PR still solves the stated problem. Changes to an intent after its plan exists are a signal worth noting in the drift section.

---

## Glossary

| Term | Meaning |
|---|---|
| Drift | The gap between what was planned or stated and what was built. |
| Intent | The problem a piece of work solves and what better looks like, written before the plan. |

## References

| Source | Link |
|---|---|
| Anthropic Academy: Capture as intent.md | https://academy.claude.com/courses/ai-native-sdlc-playbook/capture-intent |

## Change log

- **October 18, 2026:** first version; links Mark 1's intent to the proposal.
