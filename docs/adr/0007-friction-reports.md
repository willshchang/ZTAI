# 0007. Friction reports

**Status:** Accepted  
**Date:** October 4, 2026  
**Source:** Proposal A4 (principle 4), A7 and B9, the M1 plan

## Context

An agent, or a part of the engine, sometimes reaches a point where it can't go on correctly: the request type is unknown, a fact it needs is missing, two rules disagree. Without a way to say so, it has two bad choices: guess, or stop silently. A guess in an approval engine can grant the wrong thing. A silent stop breaks "nothing is silent" (A4) and "decline is data" (A7).

The proposal also wants every incident to become a permanent eval (B9). An eval is a saved test case for an AI setup: an input, what should happen, and a check. A report that already has that shape can be turned into one with little work.

## Decision

The engine core has a **friction report**: a structured "I'm stuck" that an agent or the engine itself files instead of guessing. It is recorded like any other event.

**Shape.**

| Field | Holds |
|---|---|
| `reporter` | An agent's id, or `engine:<module>` when the engine files it |
| `stage` | Where it got stuck: intake, policy, lifecycle, record, executor |
| `request_id` | The request it concerns, if there is one |
| `input` | What it was given, as canonical structured data |
| `expected` | What it needed in order to go on |
| `observed` | What it got instead |
| `blocked_on` | One of `missing_fact`, `unknown_type`, `ambiguous_rule`, `conflicting_rules`, `invalid_input`, `other` |
| `tried` | What it already tried, as a short list |
| `outcome_taken` | What it did instead of guessing |

`input`, `expected` and `observed` together are a test case. That is what "eval-shaped" means here.

**Rules.**

1. **Filing never grants.** A friction report can't approve, route or widen anything.
2. **The stricter path.** When the engine files one about a request, that request takes the stricter outcome: Blocked or refused, never Auto-approve.
3. **Recorded.** Each report is stored in `friction_reports` and its event is appended to the record chain in the same transaction.
4. **Text is untrusted.** Free text has a size cap. Policy never reads it and it is never part of a fingerprint (ADR 0006).
5. **Known reporters only.** An agent files under its own identity. An unknown reporter is refused.
6. **A cap per identity** stops a flood of reports.

**Where the engine files one in M1:** an unknown request type, a missing fact (an agent with no owner), a state change the database refused, and a record chain that fails to verify.

## Consequences

- "The engine didn't know what to do" becomes visible and countable, and each case points at a missing rule, fact or request type.
- Reports are raw material for evals and for policy changes, both of which still arrive as PRs reviewed by a person (C2). The engine never changes its own rules from a report.
- A new place for hostile text to land. Rules 4 to 6 and threat model row E11 answer that.
- One more table (`friction_reports`) and one more event type.
- In M1 nobody is notified of a report; it is on the record and can be queried. Alerts come with the app (M3).
- Turning reports into evals automatically is not built in M1. M1 only fixes the shape so that step is cheap later.
