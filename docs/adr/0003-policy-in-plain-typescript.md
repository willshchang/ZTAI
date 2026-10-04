# 0003. Policy in plain TypeScript

**Status:** Accepted  
**Date:** October 3, 2026  
**Source:** Proposal A4 and B5

## Context

Policy is the decision: it sets the tier and who may approve (A4, principle 1). It has to be reviewed like code, tested like code, and traceable to the exact version that decided.

Mark 1 has two request types (Access and Agent permission) and a short list of rules every type inherits: no self-approval, no approving your own agent, Blocked always wins, unknown requesters are blocked, pending caps apply. A policy language such as OPA (Rego) or Cedar would add a second language, a runtime and its own test tooling for a handful of rules.

## Decision

Policy is plain TypeScript in the repo for Mark 1, one file per request type, inside `engine/`.

- Every policy change is a PR.
- The record stores the git commit of the policy that decided, so an auto-approval reads as `policy:<rule>@<commit>`.
- Each rule ships with tests and a mutation sweep: the rule is broken on purpose and a test must fail.
- A policy is a pure function of the request and the facts it is given. It makes no network calls and never asks a model.

## Consequences

- One language, one test runner, one review flow. Fast to build and easy to read.
- Policy can't be changed without a deploy. For Mark 1 that is wanted: every change goes through a PR.
- Plain code has no built-in way to prove properties of a rule set or to let a non-developer edit rules. When the rules outgrow plain code, OPA and Cedar are evaluated and a new ADR records the choice: https://www.openpolicyagent.org/ and https://www.cedarpolicy.com/
- To keep that move cheap, policies sit behind one small interface (request in, tier and entitled set out), so the engine doesn't care what is behind it.
