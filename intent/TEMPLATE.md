# Intent: <milestone or idea>

**Author:** Will Chang  
**Status:** draft | ready  
**Date:** <Month D, YYYY>  
**Plan:** `docs/plans/<file>` (added once the plan exists)

---

## Problem

What can't be done today, who it affects, and what goes wrong because of it. In plain words.

## Proposed outcome

What better looks like when this is done. How we'll know.

## Affected users and systems

People, agents, request types, services and repo areas this touches.

## Constraints

What must stay true: security rules, threat rows, budget, time, things not to change.

## Acceptance scenarios

What must be true when this is done, as Gherkin scenarios (Feature, Scenario, Given, When, Then): https://cucumber.io/docs/gherkin/reference/ . One Feature per PR when the intent covers more than one. Will reviews these, and each one becomes a test. Unit tests stay with the builder, and the mutation sweep proves them.

```gherkin
Feature: <what this PR makes true>

  Scenario: <one behaviour>
    Given <the starting state>
    When <the action>
    Then <the result that proves it>
```

## Open questions

What we don't know yet. Each one gets answered in the plan or stays here as a known unknown.
