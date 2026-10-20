---
name: refuse-unreadable
description: Use when writing code that takes input it did not create, such as hook input, a request, a lookup answer, a parsed file or a git ref line. Input that is missing, the wrong type or shape, cannot be parsed, throws when read, or whose lookup fails is refused with a named reason. It is never passed through, never converted, and never let out as a raw error.
---

# Refuse what can't be read

**The rule.** Input that is missing, the wrong type or shape, can't be parsed, throws when read, or whose lookup fails is refused with a named reason. It is never passed through, never converted into something readable, and never let out as a raw error.

This is "Default deny" from `CLAUDE.md`, applied while the code is written.

## While writing

- List what the input must be before reading it: type, shape, length, characters. Anything else is refused.
- A missing field is refused, not defaulted. If nothing can be looked up, refuse; do not let the case through because no lookup said no.
- Never convert: no `String(x)`, no `JSON.stringify` of an unknown value, no trimming or lowercasing an id to make it match. A `Date` is not a string and a float is not an id.
- Wrap every read of untrusted data in the guard, the answer of a call included. A getter that throws while the answer is read must land inside the guard, not after it.
- Give each refusal a name the caller can act on (a rule code, a message that names the field and the rule). Never echo the value itself.
- A lookup that fails for any reason other than "not there" (no permission, an I/O error) refuses too.
- Test each refusal with a sample: missing, wrong type, throws on read, unparseable, the lookup fails. Add a sweep entry for each.

## Examples from this repo

1. **A short ref line (#3).** The pre-push hook refuses a ref line with fewer than four fields, and handles a last line with no newline. The plan only said "exits 1 if any remote ref is `refs/heads/main`". Plan `docs/plans/2026-10-03-m0-foundation.md`, "Drift from the plan", PR 3; `470183f`.
2. **Answers that throw, and shapes that are wrong (#7).** A type policy's answer with a throwing getter escaped as a raw error, because the answer was read after the guard had closed. Fixed: reading the answer is inside the guard. In the same round, a Proxy that throws, a directory answer that throws when looked at, and a decider id that is not the shape of an id are each refused (`decider_unknown`, a failed lookup with its step) and never sent on. Plan `docs/plans/2026-10-10-m1-pr3-policy-base-rules.md`, "After the verifier run on the review fixes"; `7314a83`.
3. **A missing `cwd` let a name through (#13).** With `cwd` missing or not text, the verifier hook looked nothing up and so refused nothing before `--`. Now every argument that needs a lookup is refused when there is nothing to look in. Plan `docs/plans/2026-10-12-m1-4-follow-up-verifier-root.md`, "After the reviewer's read of `ad7ccf0`"; `c7bbed1`.

Also #14, plan `docs/plans/2026-10-13-m1-4-follow-up-subfolder-gap.md`, "Drift from the plan": a lookup that fails for another reason than "not there" refuses, tested through a lookup passed in as a parameter (`216d3c7`). And input with a byte order mark, found by hand in the #14 build, is refused as not valid JSON by the guard's existing check (Claude Code never sends one); no commit of its own.

## Backstop, and what it does not cover

- **Backstop:** each control's own refusal tests (the validator, the policy shape checks, the hooks, the CI script), each with sweep entries in `engine/sweep/mutations.ts`.
- **Not covered:** a new input path with no refusal test. Nothing finds an input that nobody wrote a test for.
- This skill is advisory. A refusal is proven only by a test that fails when the refusal is removed.
