# Plan: M1 PR 2, `feat/canonical-fingerprint`

Accepted by Will on 2026-10-04. A PR-level plan under [the M1 plan](2026-10-04-m1-engine-core.md).

## Context

PR 1 (#5) merged the M1 plan and ADRs 0004 to 0007. This is the first code PR of M1, row 2 of the split in `docs/plans/2026-10-04-m1-engine-core.md`: canonical JSON, the fingerprint, and the request shape with its validator. All pure code, no database, no new dependency. It builds the fingerprint part of threat row P3.

Decided with Will on 2026-10-04 while planning this PR:

- **Duplicate keys are deferred to M1b.** A JavaScript object can't hold two keys with the same name (`JSON.parse` keeps the last), so only code that reads raw JSON text can refuse them. Nothing in M1 reads JSON text. It is recorded as a must-have for the M1b plan with its own threat row, not only a note.
- **Field names are snake_case** (`on_behalf_of`, `blast_radius`): the same names in the request body, the canonical JSON and the Postgres columns.

## Files

New code, under `engine/src/`:

| File | What it holds |
|---|---|
| `canonical/canonical.ts` | `canonicalize(value: unknown): string` and `CanonicalError`. Allowed: string, safe integer, boolean, null, array, plain object. Everything else throws. Keys sorted by UTF-16 code unit (the default `Array.prototype.sort`), no whitespace, strings written with `JSON.stringify` (the RFC defines its string rule as the ECMAScript one) |
| `canonical/fingerprint.ts` | `fingerprint({ action, params, blast_radius })`: SHA-256 (`node:crypto`) of the canonical JSON of exactly those three keys, as 64 lowercase hex characters. `fingerprintRequest(request, blast_radius)` picks `action` and `params` from a request and nothing else |
| `request/types.ts` | Types only: `Requester` (`kind`: `person` or `agent`, `id`), `RequestBody` (`type`, `action`, `params`, `on_behalf_of?`, `reason`), `Request` (body plus `requester`) |
| `request/validate.ts` | `normalizeRequest(requester, body: unknown)` returns `{ ok: true, request }` or `{ ok: false, errors }`. Builds a fresh object field by field; never passes the input through |

Tests, under `engine/test/unit/`: `canonical/canonical.test.ts`, `canonical/fingerprint.test.ts`, `request/validate.test.ts`. The existing `engine/test/smoke.test.ts` and the `node --test` script stay as they are (PR 5 splits unit and db).

Docs: this plan as `docs/plans/2026-10-04-m1-pr2-canonical-fingerprint.md` (first commit, before code), `docs/THREAT_MODEL.md`, and the drift section of the M1 plan.

## Design choices (confirmed at approval)

- **Refused by `canonicalize`, beyond the ADR 0006 list:** array holes, symbol keys, getter properties, and nesting deeper than 32 levels (this also stops a cycle from crashing the process). Plain object means prototype is `Object.prototype` exactly; a null-prototype object is refused.
- **`-0` is written as `0`**, as the RFC says. No Unicode normalisation, as the RFC says: composed and decomposed "é" give different bytes.
- **The requester is never read from the body.** It is a separate argument (in M1b it comes from the token). A `requester` field in the body is an unknown field and is refused.
- **Unknown request types pass the validator.** It checks `type` is a well-formed name only. Whether the type is known is policy's job (PR 3 blocks it, PR 11 files the friction report). "Unknown types" in the validator means an unknown requester `kind` and wrong value types.
- **Limits:** `type` and `action` match `^[a-z][a-z0-9_]{0,63}$`; ids are 1 to 200 characters; `reason` is required, 1 to 2000 characters; `params` must be a plain object that `canonicalize` accepts. `on_behalf_of` is optional for both kinds.
- **Blast radius order matters** (it is the order shown), so the list is hashed as given, not sorted.

## Test cases

**Canonical JSON**

1. RFC 8785 section 3.2.3 sorting sample: the seven keys (`€`, `\r`, `דּ`, `1`, the emoji, `\u0080`, `ö`) come out in the RFC's order.
2. RFC 8785 section 3.2.2 sample, the `string` and `literals` members: expected `"€$\u000f\nA'B\"\\\\\"/"` bytes and `[null,true,false]`.
3. The same sample with its `numbers` member (floats) is refused.
4. Integers: `0`, `-0` gives `0`, both safe-integer bounds pass; `2^53`, `1.5`, `NaN`, `Infinity` are refused.
5. Refusals, one test each: `undefined` (top level, in an object, in an array), `Date`, `Map`, class instance, null-prototype object, bigint, function, symbol value, symbol key, getter, array hole, lone surrogate in a value, lone surrogate in a key, depth 33, a cycle.
6. Same data with keys in a different insertion order gives the same string; nested objects are sorted too; no whitespace anywhere; a `__proto__` key from `JSON.parse` is kept as an ordinary key.

The sample values are copied from the RFC page at build time, not from memory, and written with the Write tool. The test files are then scanned for raw control characters (the `\u` heredoc trap in `CLAUDE.md`).

**Fingerprint**

7. Known answer: a fixed input whose canonical string is written out by hand in the test, with the expected hash computed by a different tool (PowerShell `Get-FileHash`), not by the code under test.
8. Same request with a different `reason` gives the same fingerprint. Same for a different `requester`, `on_behalf_of` and `type`.
9. One changed parameter changes it. So does a changed `action`, an added parameter, a changed blast radius line, and a reordered blast radius.
10. Output is 64 lowercase hex characters. A float in `params` throws.

**Validator**

11. A valid person request and a valid agent request pass, and the result is a new object (not the input).
12. Refused: an unknown top-level field, `requester` in the body, a missing field (each in turn), a wrong type for each field, requester kind `service`, bad `type` or `action` names, empty and over-long `reason`, `params` that is an array, `params` holding a float, a body that is not an object (`null`, string, array).
13. An unknown but well-formed `type` passes.
14. Several faults give several errors, and `ok` is false.

## Mutation sweep

By hand, one at a time. Each file is copied to the scratchpad first and restored from that copy, never with `git checkout --`. The PR body lists each mutation and the test that failed. A mutation that survives means a missing test, which I add.

| # | File | Mutation |
|---|---|---|
| 1 | canonical | Remove the key sort |
| 2 | canonical | Sort with `localeCompare` |
| 3 | canonical | `isSafeInteger` to `isFinite` (floats pass) |
| 4 | canonical | `isSafeInteger` to `isInteger` (2^53 passes) |
| 5 | canonical | Drop the well-formed check on values |
| 6 | canonical | Drop the well-formed check on keys |
| 7 | canonical | Drop the prototype check |
| 8 | canonical | Skip `undefined` instead of throwing |
| 9 | canonical | Drop the hole check |
| 10 | canonical | Drop the symbol key and getter checks |
| 11 | canonical | Drop the depth cap |
| 12 | canonical | Add a space after `:` or `,` |
| 13 | fingerprint | Add `reason` to the hashed object |
| 14 | fingerprint | Drop `action`, then `params`, then `blast_radius` (three runs) |
| 15 | fingerprint | Sort the blast radius before hashing |
| 16 | fingerprint | SHA-256 to SHA-1, and hex to base64 |
| 17 | validate | Drop the unknown-field check |
| 18 | validate | Read `requester` from the body |
| 19 | validate | Drop the requester kind check |
| 20 | validate | Drop the `reason` cap |
| 21 | validate | Drop the `params` canonical check |
| 22 | validate | Drop the name pattern check |
| 23 | validate | Return `ok: true` when errors exist |

## Docs changes

- **P3** in `docs/THREAT_MODEL.md`: status becomes "Partial", with the fingerprint function Built (named tests fail if reason or other free text enters the hash, or if action, parameters or blast radius leave it), and still Planned: the check on approve (PR 9, row E1) and safe rendering (M3). "Check it" names the test command.
- **New row E12, Planned (M1b):** two keys with the same name in a request body, so a proxy, log or reviewer reads one value and the engine acts on the other. Control: the API refuses a body with a duplicate key before anything else reads it.
- **M1 plan:** a drift note (duplicate keys moved out of the canonical module), and a new section "Must-haves for the M1b plan" with the duplicate-key refusal as its first entry, pointing at E12. There is no M1b plan file yet, so this is where it is held until that plan is written.
- ADR 0006 is not edited.

## Steps

1. `git switch -c feat/canonical-fingerprint` from the up-to-date `main`.
2. Commit this plan to `docs/plans/` (`docs:`).
3. Write code and tests (`feat:`), then run the sweep and add any missing tests (`test:`).
4. Docs changes (`docs:`).
5. Verification below, output pasted.
6. One `verifier` subagent run against this plan: read-only, light, a few minutes. This is the per-PR run the M1 plan already names. No other agents.
7. `gitleaks git` and `gitleaks dir .` (full path if not on PATH). Push only if both are clean.
8. `git push -u origin feat/canonical-fingerprint`, then `gh pr create` with the plan link, the sweep table, the test output and both scan results.
9. Give Will the plain-English walkthrough of each new file, and the exact merge steps. Review runs in a fresh session of Will's. Will merges.

## Verification

- `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:hooks`, all output pasted.
- `npm test` shows the three new test files running (the test count rises from 1).
- Every mutation in the table fails at least one test; the count goes in the PR body.
- No raw control characters in the new files.

## Drift from the plan

- **More refusals in `canonicalize`:** a hidden (non-enumerable) property and an array with an extra property are refused too, next to holes, symbol keys and getters.
- **A blank reason is refused.** The reason must hold at least one character that is not whitespace.
- **The requester is checked as well as the body.** `normalizeRequest` takes both as unknown input: the requester must be exactly `kind` and `id`.
- **An array must be a plain array.** A subclass of `Array` is refused, like any other object that isn't plain. Found by the verifier.
- **`fingerprint` checks its own input:** the action must be a string, the parameters an object and the blast radius a list of strings. The parameters check was found by the verifier.
- **The validator copies through canonical JSON, not field by field.** The requester and the body each go through `canonicalize` and are read back, which gives the fresh copy and the canonical check in one step. Two effects: a body that canonical JSON refuses gives one error and its other faults are not listed, and `params` sits one level down, so it may nest 31 levels, not 32.
- **Lengths are counted in UTF-16 code units,** where the plan says characters.
- **Known answer tool.** The expected hash came from .NET's SHA256 class in PowerShell, not `Get-FileHash`, which only hashes files.
- **Refusal tests are grouped,** not one test per value: Date, Map, Set, a class instance and a null-prototype object share a test, as do bigint, function and symbol.
- **No separate `test:` commit.** The first sweep found no missing test. The tests for the two verifier findings are in a `fix:` commit with the code.
- **The sweep grew from 23 to 52 mutations.** 50 fail a test. The two that don't are the two layers behind "return ok only when there are no errors": removing one alone changes nothing, removing both fails 11 tests. The plan said a survivor means a missing test; these two are kept as they are because no input can tell them apart.
- **The `\u` trap, again.** Printable `\u` escapes in the RFC sample were turned into real characters when the test file was written. They were put back from code, and every new `.ts` file was checked for characters outside printable ASCII. This plan file itself holds a few visible non-ASCII letters in the test case list.

### After the fresh-session review of PR 6

- **Ids are stricter than planned.** The plan said 1 to 200 characters. `requester.id` and `on_behalf_of` must now be 1 to 255 printable ASCII characters with no spaces, the OpenID Connect limit on the `sub` claim. Before, a line break, a blank id or a right-to-left override passed.
- **`params` is walked at every depth.** The keys `__proto__`, `constructor` and `prototype` are refused, and so is any key or string value with a control (Cc) or invisible formatting (Cf) character. Letters of any language pass. `canonicalize` is unchanged. Two known limits, both in threat row P12: invisible characters outside those two categories (U+2028, U+2029, the no-break space) still pass, and the joiners and direction marks some scripts need (U+200C to U+200F) are refused.
- **Messages don't carry the sender's text.** An unknown field name is shown, quoted, only when it is printable ASCII of at most 64 characters. A `params` key is shown in a path only when it is letters, digits, `_` and `-`, at most 64 characters; otherwise the path says `(key)`. Values are never shown. There is no cap yet on how many errors one request can produce; body size limits come with the API in M1b.
- **Sweep after the review fixes: 81 mutations, 79 fail a test.** This replaces the count of 52 above. The two that don't are the same two layers as before. The sweep found one missing test, an id with a DEL character (0x7F), which was added.
- **Second verifier run.** It found that a `params` key could be written to read like part of an error message (keys were put in paths unquoted), and that three doc claims said more than the code does. Both fixed.
- **A non-ASCII guard test** (`engine/test/unit/source-ascii.test.ts`) fails if a `.ts` file under `engine/src` or `engine/test` holds anything but printable ASCII, newline and tab.
- **New threat row P12,** and a second M1b must-have in the M1 plan (the requester id is `tid` plus `oid`).

### After the reviewer chat's check of the review fixes

- **Line and paragraph separators are refused in `params`.** The hidden-character rule now covers Zl and Zp (U+2028, U+2029) as well as Cc and Cf. This closes the first limit noted above; the no-break space still passes.
- **`reason` is held to the same rule,** except that a line break, a Windows line break and a tab are allowed. A carriage return on its own is refused. The reason is still never in the fingerprint.
- **Sweep: 90 mutations, 88 fail a test.** This replaces the count of 81 above. The two that don't are the same two layers as before.

## Not in this PR

Duplicate-key refusal (M1b), hidden or look-alike characters in free text (M3 rendering), building the blast radius list (PR 4), checking the fingerprint on approve (PR 9), anything with a database.

One thing to know, no change proposed: the fingerprint identifies the action, not the request. Two requests for the same action, parameters and blast radius share a fingerprint by design (ADR 0006). Tying an approval to one request is the `approvals` row's job in PR 9.
