# Threat Model

**Document Type:** Security Reference  
**Author:** Will Chang, Zero Trust AI Engineer  
**Audience:** Security, identity and platform engineers  
**Last Updated:** November 2026  
**Repository:** https://github.com/willshchang/ZTAI  

---

## How to read this

Every row is one threat: where it can hit, the control that answers it,
and **how you can check the control yourself**: a test you can run, a
file you can read, or a check that runs in CI.

Each section opens with an index of its threats (number, threat, OWASP
and status). The full entry for each threat follows the index, always in
this shape and this order:

- **Threat:** one line.
- **OWASP** and **Where:** the mapping, and where it can hit.
- **Control:** what holds.
- **Status:** one word from the table below, then three bullets:
  - **Built:** each control in place, with the test that fails if it breaks.
  - **Missing:** what is not built or not tested yet, with its registry row or milestone where it has one.
  - **Limits:** what is accepted, and why.
- **Check it:** the commands and files.
- **History:** links to the sections of the review records (`docs/reviews/`) that hold the row's live-check stories, or None.

A bullet with nothing to say says None. A row's status word is the first
word of its line in the index; the index may add the milestone in
parentheses.

**Stories go to History.** A date in running text marks a story: what
was seen, run or installed on a day. It lives in the review record of
the PR it came from, and the row's History links there. A date inside
parentheses cites when one fact was measured, and stays with that fact.
`engine/test/unit/threat-model-format.test.ts` fails, naming the row,
when a row breaks any of this. It can't see a story written inside
parentheses, or one with no date; review reads for those.

This file was first written in M0, before any engine or app code. Each
row is updated in the same PR that builds its control,
and a row only becomes Built when a test or check fails if the control
breaks. Threats and controls come from the proposal
([B8](ReQ_Proposal.md#b8-security-model) and
[B9](ReQ_Proposal.md#b9-how-we-build-it-ai-native-sdlc-and-cicd)).

The status is deliberately plain:

| Status | Meaning |
|---|---|
| **Built** | In code, and a test or policy check fails if it breaks |
| **Partial** | Mostly in code, with a stated gap |
| **Manual** | Needs a human step outside code (documented) |
| **Gap** | Known and not solved yet. Listed so nobody assumes it is |
| **Planned (M0 to M4)** | In Mark 1 scope, not built yet. The milestone says when. M1 is the engine core; M1b is the API and sign-in |
| **Later** | Designed for after Mark 1 (Mark 1.1 or beyond). Not protected today |

From strongest to weakest: Built, Partial, Manual, Planned, Later, Gap.
The NIST table below gives each tenet the weakest word of the rows it
rests on, in this order.

Where a threat matches one, it is mapped to the
[OWASP Top 10 for LLM Applications (2025)](https://genai.owasp.org/initiatives/top-10-for-llm-and-genai/)
(`LLM01` to `LLM10`) and the
[OWASP Top 10 for Agentic Applications](https://genai.owasp.org/2025/12/09/owasp-top-10-for-agentic-applications-the-benchmark-for-agentic-security-in-the-age-of-autonomous-ai/)
(`ASI01` to `ASI10`). Rows with no match say n/a. Every safety control
gets a mutation sweep when it is built: break it on purpose and confirm
a test fails.

The parts and trust boundaries are described in the proposal
([A5](ReQ_Proposal.md#a5-how-it-works),
[A10](ReQ_Proposal.md#a10-the-ztai-engine-and-req),
[B7](ReQ_Proposal.md#b7-architecture)).

---

## What we protect

| Asset | Why it matters |
|---|---|
| The decision | An approval grants real access. A wrong or forged one is a breach |
| The decision record | It answers "who approved this, and why?". It is only worth something if nobody can quietly change it |
| Approver attention | An approval is only a control if the person sees the truth and isn't worn down |
| Approver devices and sessions | The phone is where a decision is made |
| Executor identity | The Graph app identity can change group membership in the tenant |
| Agent identities | Each agent asks under its own identity. A borrowed one hides who asked |
| Policy code | Whoever changes policy changes who may approve what |
| The repo and pipeline | Code reaches Azure from `main` only, so `main` and CI are part of the trust chain |

---

## NIST agent identity tenets

On October 27, 2026, NIST published ten
[design tenets for agent identity management systems](https://www.nist.gov/blogs/cybersecurity-insights/design-tenets-agent-identity-management-systems).
Each tenet below has its exact name from that page, the threat rows it
rests on, and the engine's status: the weakest status of those rows, in
the order under "How to read this". The table adds no threat row.

| Tenet | Status | Rows |
|---|---|---|
| 01 Distinct Agent Identification | Partial | [E7](#e7-agent-impersonation) |
| 02 Agent Linking, Delegation & Attenuation | Partial | [E7](#e7-agent-impersonation), [E13](#e13-a-requester-claims-to-act-for-someone-else) |
| 03 Least & Zero Standing Privilege | Planned | [P2](#p2-approving-your-own-request-or-your-own-agents), [E4](#e4-an-executor-with-too-much-reach) |
| 04 Short-Lived, Dynamic & Revocable Authorization | Planned | [E1](#e1-an-approval-reused-for-a-different-action), [E6](#e6-silent-auto-approvals), [E10](#e10-misuse-of-the-kill-switch) |
| 05 Human-in-the-Loop Triggers | Planned | [P1](#p1-approver-sees-or-decides-requests-they-shouldnt), [P3](#p3-a-requests-text-misleads-the-approver), [P8](#p8-push-bombing-an-approver-into-a-tired-yes), [P9](#p9-approval-fatigue-in-general) |
| 06 Mandates and Constraints | Partial | [P3](#p3-a-requests-text-misleads-the-approver), [E7](#e7-agent-impersonation) |
| 07 Architectural Separation of Policy from Reasoning | Partial | [E8](#e8-a-model-decides) |
| 08 Deterministic Access Decisions | Partial | [E8](#e8-a-model-decides) |
| 09 Continuous Monitoring | Planned | [P8](#p8-push-bombing-an-approver-into-a-tired-yes), [E11](#e11-friction-reports-misused), [E14](#e14-a-known-agent-is-turned-against-a-tenant-owner) |
| 10 Immutable Evidence | Later | [E2](#e2-someone-edits-the-record-after-the-fact), [E3](#e3-the-chain-itself-is-rewritten-from-the-database) |

No row covers two parts of these tenets yet: the signed mandates of
tenet 06 (nothing in the engine signs a request or a request type), and
the detection of unusual behaviour in tenet 09.

---

## Approvals and the app

| # | Threat | OWASP | Status |
|---|---|---|---|
| [P1](#p1-approver-sees-or-decides-requests-they-shouldnt) | Approver sees or decides requests they shouldn't | n/a | Planned (M1 core, M1b API) |
| [P2](#p2-approving-your-own-request-or-your-own-agents) | Approving your own request, or your own agent's | ASI03 | Partial |
| [P3](#p3-a-requests-text-misleads-the-approver) | A request's text misleads the approver | LLM01, LLM05, ASI09 | Partial |
| [P4](#p4-a-lost-or-stolen-phone-approves) | A lost or stolen phone approves | n/a | Planned (M3) |
| [P5](#p5-the-same-with-a-cloned-app-session) | The same, with a cloned app session | n/a | Later |
| [P6](#p6-lock-screen-shows-request-details) | Lock screen shows request details | LLM02 | Planned (M3) |
| [P7](#p7-a-fake-notification-phishes-an-approver) | A fake notification phishes an approver | n/a | Planned (M3) |
| [P8](#p8-push-bombing-an-approver-into-a-tired-yes) | Push-bombing an approver into a tired "yes" | LLM10, ASI09 | Planned (M1 cap, M1b rate limits, M3 alert delivery) |
| [P9](#p9-approval-fatigue-in-general) | Approval fatigue in general | ASI09 | Partial |
| [P10](#p10-never-mind-used-to-flip-access-on-and-off) | Never mind used to flip access on and off | n/a | Later (Mark 1.1) |
| [P11](#p11-forwarding-to-someone-who-shouldnt-decide) | Forwarding to someone who shouldn't decide | n/a | Later (Mark 1.1) |
| [P12](#p12-an-identifier-or-parameter-spoofed-with-invisible-or-control-characters) | An identifier or parameter spoofed with invisible or control characters | LLM01, ASI09 | Built |

### P1: Approver sees or decides requests they shouldn't

- **Threat:** Approver sees or decides requests they shouldn't
- **OWASP:** n/a
- **Where:** `GET /inbox`, `POST /requests/{id}/actions`
- **Control:** Policy sets the entitled set. The engine core checks it on every decision, and the API calls the core, so the app can't skip it
- **Status:** Planned
  - **Built:** None
  - **Missing:** Planned (M1 core, M1b API)
  - **Limits:** None
- **Check it:** Named when built
- **History:** None

### P2: Approving your own request, or your own agent's

- **Threat:** Approving your own request, or your own agent's, or a request that gives you the access
- **OWASP:** ASI03
- **Where:** Base policy
- **Control:** Refused by the rules every request type inherits. The people who may decide come from the team that owns the resource, never from the requester's role or team. The requester, the `on_behalf_of` person, the owner of a requesting agent and each subject (a person the request gives something to) are taken off that list, and off the fallback list, and every removal is listed with a reason code for the record. `mayDecide` refuses each of them by name, and refuses every agent. If nobody is left, the request goes to the tenant Owners, and if nobody is left there it is Blocked
- **Status:** Partial
  - **Built:** the policy functions (`engine/src/policy/base.ts`). The registry runs them around every request type and hands out no type policy, so going through the registry never skips them. A type policy's answer is checked like any other input, it can't use a base rule's name, and it gets a frozen copy of the request's `params` and its own frozen view of the facts. A type policy that throws, or whose answer throws when it is read, never grants and never escapes: the request is Blocked (`blocked_type_policy_error`) and flagged for a friction report. A fresh instance of a type policy is built for every evaluation and dropped after, so it has no memory between requests. Messages to a decider are fixed text; "not in the directory", "is an agent" and "not entitled" share one message, so an answer doesn't tell a stranger who is in the directory (the code on the record still says which). Only the registry's wiring (`engine/src/policy/request-types.ts`) imports a type policy file, and it exports only the registry: a text scan (`type-imports.test.ts`) and a lint rule (`no-restricted-imports`) both fail on any other importer, so no code reaches a type policy without the base rules around it (M1-4 (#9)). A directory that fails mid-decision is not a decision: the caller gets one named error with the step that failed, and nothing is granted. Tests fail if any of the four removals is dropped, if a removal is not listed, if a role lets a requester stay on the list, or if `mayDecide` and the entitled set disagree; property tests check the same over generated directories and requests. Built in M1-4 (#9): both real request types (Access, Agent permission) name the person in `params.user` as the subject, with a test per type that the subject is taken off the list and refused by `mayDecide` as `is_subject` (`access.test.ts`, `agent-permission.test.ts`), and properties P1 and P2 over the real registry.
  - **Missing:** Planned: the call from the decision path and the record of refused attempts (M1, PR 9). Until PR 9 nothing calls `mayDecide`
  - **Limits:** a type policy is trusted repo code, reviewed in a PR; state kept outside its instance is caught only by a tripwire (property P8 and a scan for module-level `let` and `var`).
- **Check it:** `npm test` (`engine/test/unit/policy/`)
- **History:** None

### P3: A request's text misleads the approver

- **Threat:** A request's text misleads the approver: hidden characters, fake fields, model-written text that says something other than what runs
- **OWASP:** LLM01, LLM05, ASI09
- **Where:** Request card
- **Control:** Structured fields and safe rendering. The fingerprint is a SHA-256 over the canonical action, its parameters and the blast radius shown. Model-written text is never inside the fingerprint
- **Status:** Partial
  - **Built:** the fingerprint function ([ADR 0006](adr/0006-canonical-json-fingerprint-and-chain-hash.md)). Tests fail if the reason, the requester or any other field enters the hash, if the action, a parameter or a blast radius line leaves it, or if the canonical form drifts from the RFC 8785 samples. The request validator refuses unknown fields. Built in M1-4 (#9): the blast radius list is written by policy, not by the caller. The type policy returns it with its answer, so the tier, the deciders and the list come from one reading of the request, and the base rules check it like the rest of the answer (one to three lines, each 1 to 400 printable ASCII characters; a result that is Blocked carries none). The lines are fixed text plus the group key and the user id, both checked first. Tests fail if the check is skipped, if a fourth line, an empty line or a control character is accepted, if the list is left off the result, or if a line is dropped or moved (`blast-radius.test.ts`, `access.test.ts`).
  - **Missing:** Planned: the check on approve that the fingerprint matches what the approver saw (M1, with E1), and safe rendering of the card with display names (M3)
  - **Limits:** Ids are shown as ids for now.
- **Check it:** `npm test` (`engine/test/unit/canonical/`, `engine/test/unit/fingerprint/`, `engine/test/unit/request/`, `engine/test/unit/policy/blast-radius.test.ts`)
- **History:** None

### P4: A lost or stolen phone approves

- **Threat:** A lost or stolen phone approves
- **OWASP:** n/a
- **Where:** The app
- **Control:** Face ID or fingerprint before Approve. Device list with remote revoke
- **Status:** Planned
  - **Built:** None
  - **Missing:** Planned (M3)
  - **Limits:** None
- **Check it:** Named when built
- **History:** None

### P5: The same, with a cloned app session

- **Threat:** The same, with a cloned app session
- **OWASP:** n/a
- **Where:** The app
- **Control:** Approvals signed by a device key kept in the phone's secure storage, checked by the server
- **Status:** Later
  - **Built:** None
  - **Missing:** Later
  - **Limits:** None
- **Check it:** n/a
- **History:** None

### P6: Lock screen shows request details

- **Threat:** Lock screen shows request details
- **OWASP:** LLM02
- **Where:** Push notifications
- **Control:** Contentless push ("1 request waiting"). Details load after unlock
- **Status:** Planned
  - **Built:** None
  - **Missing:** Planned (M3)
  - **Limits:** None
- **Check it:** Named when built
- **History:** None

### P7: A fake notification phishes an approver

- **Threat:** A fake notification phishes an approver
- **OWASP:** n/a
- **Where:** Push notifications
- **Control:** Notifications only open the app, never a sign-in link
- **Status:** Planned
  - **Built:** None
  - **Missing:** Planned (M3)
  - **Limits:** None
- **Check it:** Named when built
- **History:** None

### P8: Push-bombing an approver into a tired "yes"

- **Threat:** Push-bombing an approver into a tired "yes"
- **OWASP:** LLM10, ASI09
- **Where:** Intake
- **Control:** Pending cap per identity: over the cap a new request is refused with a clear reason, nothing is held, and an alert for the owner is recorded. Rate limits come with the API
- **Status:** Planned
  - **Built:** None
  - **Missing:** Planned (M1 cap, M1b rate limits, M3 alert delivery)
  - **Limits:** None
- **Check it:** Named when built
- **History:** None

### P9: Approval fatigue in general

- **Threat:** Approval fatigue in general
- **OWASP:** ASI09
- **Where:** Policy tiers
- **Control:** The routine is auto-approved by rule, so people see fewer, better requests
- **Status:** Partial
  - **Built:** Built in the policy core (M1-4 (#9)): one rule, `access_standard_group_self`, approves the routine case (a person adding themselves to the standard group). Everything else goes to a person or is Blocked: asking for someone else, the sensitive group, every request from an agent, and every Agent permission request. Tests fail if anything else is ever approved by rule (`access.test.ts`, `agent-permission.test.ts`, `request-types.test.ts`), and properties P9 and P10 check the same over generated directories and requests.
  - **Missing:** Not wired in yet: intake calls policy from M1-8
  - **Limits:** None
- **Check it:** `npm test` (`engine/test/unit/policy/`)
- **History:** None

### P10: Never mind used to flip access on and off

- **Threat:** Never mind used to flip access on and off
- **OWASP:** n/a
- **Where:** Approved summary
- **Control:** One undo only, short window, note required, both sides notified
- **Status:** Later
  - **Built:** None
  - **Missing:** Later (Mark 1.1)
  - **Limits:** None
- **Check it:** n/a
- **History:** None

### P11: Forwarding to someone who shouldn't decide

- **Threat:** Forwarding to someone who shouldn't decide
- **OWASP:** n/a
- **Where:** Escalate, Someone else
- **Control:** The list shows only entitled people, never the requester
- **Status:** Later
  - **Built:** None
  - **Missing:** Later (Mark 1.1)
  - **Limits:** None
- **Check it:** n/a
- **History:** None

### P12: An identifier or parameter spoofed with invisible or control characters

- **Threat:** An identifier or parameter spoofed with invisible or control characters: a right-to-left override that flips how a name reads on the card, a zero-width character that makes two different ids look the same, a line break that forges a second line, a blank id
- **OWASP:** LLM01, ASI09
- **Where:** Request validator, before anything is stored or shown
- **Control:** `requester.id` and `on_behalf_of` must be 1 to 255 printable ASCII characters with no spaces (the OpenID Connect limit on `sub`). Inside `params`, every key and string value, at any depth, is refused if it holds a control character (Unicode Cc), an invisible formatting character (Cf) or a line or paragraph separator (Zl, Zp: U+2028, U+2029); letters of any language pass. `reason` is held to the same rule, except that a line break, a Windows line break and a tab are allowed, as free text needs them; a carriage return on its own is refused. The keys `__proto__`, `constructor` and `prototype` are refused inside `params`. Error messages name the field or path and the rule, never the value
- **Status:** Built
  - **Built:** Built for the two id fields, for `params` keys and values, and for `reason`. Tests cover six sample characters in each `params` position (right-to-left override, zero-width space, line break, tab, line separator, paragraph separator) and eight refused cases for `reason`, and the sweep in the PR 2 plan loosens each rule in turn.
  - **Missing:** Gap: the no-break space and other space characters outside these categories still pass in `params` and `reason`; the id fields are not affected, they are ASCII only. Gap: look-alike letters (for example a Cyrillic letter that looks the same as a Latin "a") are not caught by any character rule and belong to safe rendering on the approval card (M3)
  - **Limits:** Cf also holds the joiners and direction marks that Persian, Arabic, Hebrew and several Indic scripts need (U+200C to U+200F), so `params` and `reason` text in those scripts can be refused.
- **Check it:** `npm test` (`engine/test/unit/request/validate.test.ts`, `engine/test/unit/name-rules/name-rules.test.ts`)
- **History:** None

---

## Engine, record and executor

| # | Threat | OWASP | Status |
|---|---|---|---|
| [E1](#e1-an-approval-reused-for-a-different-action) | An approval reused for a different action | ASI03 | Planned (M1) |
| [E2](#e2-someone-edits-the-record-after-the-fact) | Someone edits the record after the fact | n/a | Partial |
| [E3](#e3-the-chain-itself-is-rewritten-from-the-database) | The chain itself is rewritten from the database | n/a | Later |
| [E4](#e4-an-executor-with-too-much-reach) | An executor with too much reach | LLM06, ASI02 | Planned (M2) |
| [E5](#e5-approved-and-actual-result-dont-match) | Approved and actual result don't match | ASI08 | Planned (M2) |
| [E6](#e6-silent-auto-approvals) | Silent auto-approvals | n/a | Partial |
| [E7](#e7-agent-impersonation) | Agent impersonation | ASI03 | Partial |
| [E8](#e8-a-model-decides) | A model decides | LLM01, LLM06, ASI01 | Partial |
| [E9](#e9-a-spoofed-request-from-another-system) | A spoofed request from another system | n/a | Later (with Slack) |
| [E10](#e10-misuse-of-the-kill-switch) | Misuse of the kill switch | ASI03 | Planned (M1 core, M1b route, M3 alert) |
| [E11](#e11-friction-reports-misused) | Friction reports misused | LLM01, LLM10, ASI06 | Partial |
| [E12](#e12-two-keys-with-the-same-name-in-a-request-body) | Two keys with the same name in a request body | n/a | Planned (M1b) |
| [E13](#e13-a-requester-claims-to-act-for-someone-else) | A requester claims to act for someone else | ASI03 | Partial |
| [E14](#e14-a-known-agent-is-turned-against-a-tenant-owner) | A known agent is turned against a tenant Owner | ASI01, ASI02, ASI09 | Partial |
| [E15](#e15-a-database-failure-during-a-write-goes-unseen) | A database failure during a write goes unseen | n/a | Partial |
| [E16](#e16-one-tenants-record-is-read-or-written-through-anothers-request) | One tenant's record is read or written through another's request | n/a | Gap |
| [E17](#e17-the-app-stores-data-outside-its-grants-through-large-objects) | The app stores data outside its grants, through large objects | n/a | Gap |
| [E18](#e18-a-request-skips-a-state-changes-what-it-asked-or-is-revoked-after-a-person-approved-it) | A request skips a state, changes what it asked, or is revoked after a person approved it | ASI03 | Partial |

### E1: An approval reused for a different action

- **Threat:** An approval reused for a different action
- **OWASP:** ASI03
- **Where:** `approvals` table
- **Control:** Bound to the exact action by fingerprint, single use, short expiry
- **Status:** Planned
  - **Built:** None
  - **Missing:** Planned (M1)
  - **Limits:** None
- **Check it:** Named when built
- **History:** None

### E2: Someone edits the record after the fact

- **Threat:** Someone edits the record after the fact
- **OWASP:** n/a
- **Where:** `record_chain` table (`engine/migrations/0002_record_chain.sql`), `engine/src/record/`
- **Control:** Append-only by database permission: the app can read the record and insert seven named columns, never update, delete or truncate, through its group role `ztai_app_group` ([ADR 0010](adr/0010-app-grants-to-a-group-role.md)). Held by the database as well as the engine ([ADR 0011](adr/0011-the-record-in-postgres.md)): a trigger refuses any UPDATE, DELETE or TRUNCATE, from anyone, while it is on (`ZT002`), and another refuses a new row that doesn't link to the tenant's last one, whose body doesn't hold exactly the six fields once each, with an object for `payload` and an ISO time for `at`, or whose columns differ from its body (`ZT001`), so a bug in the engine can't store a broken chain. The database checks the body's fields; its exact canonical spelling is checked by `verifyChain`. `PRIMARY KEY (tenant_id, seq)` and `UNIQUE (tenant_id, prev_hash)` refuse a fork. Hash-chained ([ADR 0006](adr/0006-canonical-json-fingerprint-and-chain-hash.md)): `verifyChain` reports the first row that fails, and why. The store logs a `ZT001` or `ZT002` refusal as `record.integrity`. Since M1-7 (#29), an event names a stored request of its own tenant, or none: `(tenant_id, request_id)` references `requests` (`engine/migrations/0004_record_request_link.sql`, [ADR 0013](adr/0013-the-lifecycle-in-postgres.md)); a test fails if an event for an unknown request or another tenant's request is stored (sweep entry T99)
- **Status:** Partial
  - **Built:** Built in M1-7 (#29): the record's link to requests (T99). Built in M1-6 (#28): tests, as the app, fail if UPDATE, DELETE or TRUNCATE gets through; if the app's login, its group or PUBLIC holds any grant on a table, column or function in `public`, on the `public` schema or on the database, beyond reading the record, inserting its seven columns, connecting and the default USAGE on `public`; if the app is a member of any role but its group, or the group of any role (a predefined role such as `pg_read_all_data` would show in no table's list); if a migration's text grants to anyone but the group, a list included; if the app can switch to its group, set `created_at` or touch a trigger; if a trigger or any rule in one is dropped, or raises another code; if a constraint goes; if two writers at once fork the chain, or don't both commit; if an owner's edit, edit and rehash, or removal isn't reported at the right row; if `checkChain` misses a body that differs from its columns; if the database takes a body with another set of fields, a repeated key, a `payload` that isn't an object or an `at` that isn't an ISO time, as the app; if either body cap counts characters rather than bytes; and if `verifyChain` skips a row it can't read or reads a tenant id outside the rule; if the store takes the role's default isolation level, so that under Repeatable Read the second of two writers is refused (review C-6 of #28); and if a payload holding U+0000, which the database's `jsonb` refuses, reaches the database and is logged as `record.integrity` instead of being refused as input (review C-4 of #28) (sweep entries N2 to N43, N66 to N84, N93 to N102, N114 to N117, N121 to N124, N127, N128).
  - **Missing:** Missing, so not Built: the owner and any superuser can turn the triggers off and edit; the chain shows that, it doesn't stop it ([ADR 0005](adr/0005-database-access.md)). Removing the last rows leaves a chain that still verifies, until the head is copied elsewhere (E3, Later). Nothing runs `verifyChain` on a schedule, and a failed check or a `record.integrity` refusal files a friction report only from M1-11 (Item #28 P-57). `created_at` is not hashed.
  - **Limits:** A transaction that holds a tenant's lock stops that tenant's appends until it ends; the store's query timeout ends a waiting append after 10 seconds, as an outage, so a stuck lock pages as a database outage (Item #28 P-53; tested for a statement that runs long, reasoned for a lock wait)
- **Check it:** `npm run test:db` (`engine/test/db/record.test.ts`, `record-grants.test.ts`, `record-concurrency.test.ts`, `store.test.ts`, and `lifecycle.test.ts` for the link), `npm test` (`engine/test/unit/record/`), `engine/migrations/0002_record_chain.sql`, `0004_record_request_link.sql`
- **History:** None

### E3: The chain itself is rewritten from the database

- **Threat:** The chain itself is rewritten from the database
- **OWASP:** n/a
- **Where:** Database
- **Control:** Chain head copied on a schedule to immutable storage
- **Status:** Later
  - **Built:** None
  - **Missing:** Later
  - **Limits:** None
- **Check it:** n/a
- **History:** None

### E4: An executor with too much reach

- **Threat:** An executor with too much reach
- **OWASP:** LLM06, ASI02
- **Where:** Executor to Microsoft Graph
- **Control:** One scoped identity per executor. Group allowlist enforced in code, because Graph group permissions are broad
- **Status:** Planned
  - **Built:** None
  - **Missing:** Planned (M2)
  - **Limits:** None
- **Check it:** Named when built
- **History:** None

### E5: Approved and actual result don't match

- **Threat:** Approved and actual result don't match
- **OWASP:** ASI08
- **Where:** Executor
- **Control:** Read-back after execution, compared with what was approved, any difference flagged
- **Status:** Planned
  - **Built:** None
  - **Missing:** Planned (M2)
  - **Limits:** None
- **Check it:** Named when built
- **History:** None

### E6: Silent auto-approvals

- **Threat:** Silent auto-approvals
- **OWASP:** n/a
- **Where:** Auto-approve tier
- **Control:** Every one is recorded as `policy:<rule>@<commit>` and announced. Revoke has no time window
- **Status:** Partial
  - **Built:** every auto-approval comes from one named rule, which `policyVersion` turns into `policy:<rule>@<commit>` (`engine/src/policy/version.ts`), and an auto-approval always has at least one person other than the requester who may revoke it, or it goes to a person instead (M1-4 (#9), Loom beat 1 in `request-types.test.ts`). Built in M1-7 (#29): the database refuses a Revoke unless the request reached `executing` through `auto_approved` (E18).
  - **Missing:** It checks the path, not that policy decided it: the app's login can move a request into `auto_approved` with no policy result behind it, which M1-8 must close (review R1-1 of #29). Planned: the record (M1-8), the feed (M3), and the code that runs a Revoke (M2)
  - **Limits:** None
- **Check it:** `npm test` (`engine/test/unit/policy/version.test.ts`, `engine/test/unit/policy/request-types.test.ts`)
- **History:** None

### E7: Agent impersonation

- **Threat:** Agent impersonation
- **OWASP:** ASI03
- **Where:** `POST /requests`
- **Control:** Each agent signs in with its own Entra app identity. Unknown requesters are blocked: a requester is looked up in the directory under the kind it claims (person or agent) and no other, by exact id with no lowercasing or trimming. An agent with no owner, or with an owner the directory doesn't know, is blocked, and so is an agent asking for a type outside its own allowed list
- **Status:** Partial
  - **Built:** Built in the policy core: the unknown requester, no owner and allowed types checks, with tests that fail if any is dropped, if a requester is looked up under the wrong kind, or if ids are compared loosely.
  - **Missing:** Not wired in yet: intake calls policy from M1, PR 8. Planned: sign-in (M1b), the agent's own identity (M2). From M1b the id is the token's `tid` plus `oid`
  - **Limits:** None
- **Check it:** `npm test` (`engine/test/unit/policy/`, `engine/test/unit/directory/`)
- **History:** None

### E8: A model decides

- **Threat:** A model decides instead of the policy, or free text steers it
- **OWASP:** LLM01, LLM06, ASI01
- **Where:** Policy
- **Control:** Policy as code sets the tier and who may approve. A model never approves or routes, and may only make a request stricter or narrower. Policy is a pure function of structured fields and directory facts: the reason and any other free text are left out of its input, and it has no clock, network or model. Outcomes combine by "strictest wins", so Blocked always wins. If the kill switch state is paused, missing or unreadable, nothing is auto-approved
- **Status:** Partial
  - **Built:** the policy input is picked field by field with no `reason` (a test fails if the reason, or any extra field, reaches a type policy; a property test changes only the reason and expects the identical outcome). Read once: each field of a request is read a single time into a frozen copy, the type policy is picked from that copy's type, and the rules see only the copy, so the type that picks the policy can't differ from the type the rules check. The same holds for a decider, the engine state, each directory answer and each type policy answer: what was checked is what is used. A getter is refused and never called, no method of the request is called, and `params` is copied through canonical JSON, which refuses what it can't write one way only and converts nothing ([ADR 0006](adr/0006-canonical-json-fingerprint-and-chain-hash.md)). A request whose requester, type, action, `on_behalf_of` or `params` is not the shape the validator produces is Blocked (`blocked_invalid_request`) before any rule or lookup (policy checks the fields it reads; the validator's other rules, such as unknown fields and hidden characters, are the validator's); tests fail if a getter or a `toJSON` method runs, if a `Date`, `undefined`, a float or a non-plain object is let through or converted, or if a request whose type answers differently on a second read gets any outcome but the one for its first answer (the bug the second review of PR 7 found: an agent checked against one type and judged by the policy of another). What the requester is told is a fixed, general notice per rule, never the rule's detail: tests fail if a notice holds an id, a parameter or the reason, or if it tells an unknown requester that it is unknown. A source scan fails on a clock, a random number, a network call, a dynamic import, an outside import or a module-level `let` or `var` under `engine/src/policy` and `engine/src/directory`; the two value imports it allows from outside are `canonical/canonical.ts` and `name-rules/name-rules.ts`, which it scans too and which must import nothing. Lint rules scoped to the same two folders and those two files (`no-restricted-globals` and friends in `eslint.config.mjs`) fail on the use of `process`, `Date`, `fetch`, timers, `Math.random`, `eval`, a dynamic import, an `async` function, `console`, `Intl`, `Promise`, `.constructor`, `import.meta`, `Temporal` or `AbortSignal`, including through an alias; a test runs them on sample code. Tests fail if `combine` lets anything beat Blocked or reads a missing paused state as "not paused".
  - **Missing:** Planned: nothing in M1 calls a model, so "a model may only make a request stricter" has nothing to test until a model is added
  - **Limits:** The scan and property P8 (the same request gets the same answer after any other requests) are tripwires, not proof. Type policies are trusted, reviewed code. The purity checks catch mistakes, not a determined author. Untrusted type policies would need a sandbox. Limit: the traps of a request built as a Proxy still run when its fields are looked at; they can't change the outcome after the read, because no field of the request is read twice and nothing reads the original `params` once the one copy is made, and a trap that throws is refused like any other bad shape. The engine only ever builds requests with the validator, which returns plain copies. Limit: `params` holds strings the requester chose; a type policy may only compare them exactly against an allowlist (M1, PR 4).
- **Check it:** `npm test` (`engine/test/unit/policy/`)
- **History:** None

### E9: A spoofed request from another system

- **Threat:** A spoofed request from another system
- **OWASP:** n/a
- **Where:** Inbound webhooks
- **Control:** Signed webhooks with a replay window
- **Status:** Later
  - **Built:** None
  - **Missing:** Later (with Slack)
  - **Limits:** None
- **Check it:** n/a
- **History:** None

### E10: Misuse of the kill switch

- **Threat:** Misuse of the kill switch: someone outside Owner and Security flips it; a stolen Owner or Security session resumes auto-approvals in the middle of an incident, or pauses them to flood approvers; an agent flips it; a change goes unnoticed
- **OWASP:** ASI03
- **Where:** `POST /admin/kill-switch` and the core function behind it
- **Control:** The role check is in the engine core, default deny: only a person with the Owner or Security role, never an agent. A reason is required. Every change and every refused attempt goes on the record. Pausing is the strict direction: paused, a request the policy would auto-approve goes to a person. A stolen session of an entitled person is not stopped by this row; strong sign-in (B8) and the alert are the answer
- **Status:** Planned
  - **Built:** None
  - **Missing:** Planned (M1 core, M1b route, M3 alert)
  - **Limits:** None
- **Check it:** Named when built
- **History:** None

### E11: Friction reports misused

- **Threat:** Friction reports misused: flooding the record, or text written to steer a person or a model that reads it later
- **OWASP:** LLM01, LLM10, ASI06
- **Where:** Friction reports ([ADR 0007](adr/0007-friction-reports.md))
- **Control:** Structured fields, a size cap and a cap per identity. Known reporters only. The text is never read by policy and never part of a fingerprint. Filing never grants, and the request takes the stricter outcome. Policy raises a friction flag only for a known requester and only for a fault on the engine's side (an unknown type, a missing fact, no eligible decider, a type policy that threw or gave an answer that can't be read). A request from an unknown requester, or one that is not the validator's shape, is Blocked with no flag, so nobody can fill the record with reports by sending bad requests. A request type may raise a flag too, within limits (M1-4 (#9)): only on an answer that is Blocked, only a flag the type declares as an exact pair of `blocked_on` and code, never a code of the base rules, and never the same flag twice on one answer. Anything else makes the whole answer `blocked_invalid_type_outcome`. The two real types declare two cases: an agent names a subject that is not a known person (`subject_unknown`), and an agent aims at a protected user (`protected_user_target`, Agent permission only). A person's bad input never raises one
- **Status:** Partial
  - **Built:** the "no flag" rule in the policy core, with tests that fail if an unknown requester or an invalid request raises a flag. Built in M1-4 (#9): the limits on a type's flags, with tests that fail if a flag is accepted on an answer that is not Blocked, if an undeclared flag or a declared code under another `blocked_on` is accepted, if a type may declare a base code, or if a person's unknown subject raises a flag (`blast-radius.test.ts`, `access.test.ts`, `agent-permission.test.ts`).
  - **Missing:** Planned (M1, PR 11): filing, the caps and the known-reporter check
  - **Limits:** None
- **Check it:** `npm test` (`engine/test/unit/policy/`)
- **History:** None

### E12: Two keys with the same name in a request body

- **Threat:** Two keys with the same name in a request body: a proxy, a log or a reviewer reads one value and the engine acts on the other. `JSON.parse` keeps the last one without a word, so the engine core never sees the duplicate
- **OWASP:** n/a
- **Where:** `POST /requests` and every other route that reads a JSON body
- **Control:** The API refuses a body with a duplicate key at any depth, before anything else reads it. It has to be done where the raw text is read; canonical JSON works on values and can't see it
- **Status:** Planned
  - **Built:** Built in M1-7 (#29), for one field: the database refuses a request whose `params` repeats a top-level key, by comparing the key counts under `json` (which keeps both) and `jsonb` (which keeps one); a test fails if it is stored, as the app (sweep entries T96, T97).
  - **Missing:** Planned (M1b). A must-have for the M1b plan, see [the M1 plan](plans/2026-10-04-m1-engine-core.md#must-haves-for-the-m1b-plan).
  - **Limits:** A repeated key below the top level is not the database's to see
- **Check it:** `npm run test:db` (`engine/test/db/lifecycle-columns.test.ts`) for the `params` check; the rest named when built
- **History:** None

### E13: A requester claims to act for someone else

- **Threat:** A requester claims to act for someone else: a person names another person in `on_behalf_of` to borrow their standing or to put their name on the request; an agent names someone other than its owner; an agent leans on its owner's access
- **OWASP:** ASI03
- **Where:** Base policy
- **Control:** No delegation in Mark 1. A person's request with `on_behalf_of` set is Blocked, even when it names the requester. An agent may set `on_behalf_of` only to its own owner; anything else is Blocked, and so is a name the directory doesn't know. `on_behalf_of` grants nothing: an agent's allowed types and pending cap come from its own directory entry only. The named person can never decide the request. E7 covers proving who the caller is; this row covers what a proven caller claims about a third party. P12 covers the characters in the field
- **Status:** Partial
  - **Built:** Built in the policy core, with tests that fail if a person may set the field, if an agent may name anyone but its owner, or if an owner's standing lifts an agent's limits.
  - **Missing:** Not wired in yet: intake calls policy from M1, PR 8.
  - **Limits:** Delegation for people is a later feature and will need its own design
- **Check it:** `npm test` (`engine/test/unit/policy/base.test.ts`)
- **History:** None

### E14: A known agent is turned against a tenant Owner

- **Threat:** A known agent is turned against a tenant Owner: by a mistake in what feeds it or by an attacker, an agent asks to disable an Owner's sign-in or sign them out everywhere, and a tired approver lets it through. Losing the Owner is losing the fallback decider and the kill switch
- **OWASP:** ASI01, ASI02, ASI09
- **Where:** Agent permission policy
- **Control:** Blocked by rule, not sent to a person: an Agent permission request whose target holds the `owner` role ends as `agent_permission_protected_user`, with a friction flag (`protected_user_target`) so someone looks at the agent. The role makes the request stricter, never looser. The requester is told only that the request isn't allowed, so the answer doesn't say who is an Owner
- **Status:** Partial
  - **Built:** Built in the policy core (M1-4 (#9)), with tests that fail if the check is dropped, if another role is protected in its place, if a person with two roles is not protected, or if the flag is dropped, and property P12.
  - **Missing:** Not wired in yet: intake calls policy from M1-8. Planned (M1b): the same for privileged Entra roles and break-glass accounts, and the flag becomes a Security alert once alerts exist
  - **Limits:** None
- **Check it:** `npm test` (`engine/test/unit/policy/agent-permission.test.ts`)
- **History:** None

### E15: A database failure during a write goes unseen

- **Threat:** A database failure during a write goes unseen
- **OWASP:** n/a
- **Where:** `engine/src/store/`, `engine/src/outage/`
- **Control:** One transaction per action, at Read Committed whatever the role's default, so a failure stores nothing. A statement that failed fails the transaction even when the caller's code caught it or didn't wait for it (Postgres answers COMMIT on such a transaction with a ROLLBACK and no error): the store looks for one after COMMIT, and fails a COMMIT answered with anything but COMMIT as an outage (review C-1 of #28). Each failure gets a reference id and is logged with its code, never its message. A failure to connect, whatever its code (a wrong password or a missing database included), and a statement the database didn't answer or answered with a code of class 08, 53, 57P, 58 or XX, are outages, and the outage watch raises one alert per outage: a JSON line on stderr until deploy, where an Azure Monitor log search alert rule pages on it ([ADR 0012](adr/0012-database-outage-alert.md), proposal B4). Any other answer is a refusal, logged as `store.refused`, or `record.integrity` for `ZT001` and `ZT002` (E2), or `lifecycle.integrity` for `ZT003` to `ZT008` (E18, since M1-7), with no alert; an integrity code the store has no event for throws rather than being logged as `undefined` (review C-10 of #29). The store listens on each client it holds, so a connection dropped mid-transaction can't end the process (seen in the M1-6 spike without it), and it has two timeouts: 5 seconds to connect, and 10 seconds for a statement (pg's `query_timeout`, review R1-2 of #28). A database that never answers a connect, or a statement that never ends, fails at its timeout as an outage, logged and alerted, instead of holding the write. A statement that failed wins over an error the caller's code throws after it, so an outage still alerts
- **Status:** Partial
  - **Built:** Built in M1-6 (#28): tests fail if a refused, timed-out or dropped connection, or a login the database refuses (`28P01`), isn't an outage; if a second failure in the same outage alerts again; if a recovery doesn't open the latch; if an alert that failed closes it; if a refusal alerts; if anything is stored after a failure, a connection ended between the INSERT and COMMIT included; if the work catches a failed statement, or starts one without waiting and it fails after the work returned, and the store reports success; if a COMMIT answered with ROLLBACK is taken as a success; if the process ends when a connection drops; if a log line holds a message or a password; if the caller's own error comes back changed; if a `tx` still runs after its transaction ended; if a statement past the query timeout doesn't end the write as an outage; if the caller's own error hides a statement that failed first; if a log that throws changes what the caller gets (sweep entries N47 to N65, N107 to N112, N118 to N120, N125, N126).
  - **Missing:** nobody is paged before M4 (Item #28 P-50). One alert per engine process, and an engine that is down raises nothing (Item #28 P-51). What the requester sees, "temporarily unavailable" and the reference id, comes with intake (M1-8) and the API (M1b). The pool's listener for an idle client's error has no test (Item #28 P-58).
  - **Limits:** A bug in the engine that Postgres answers with a class 08 code, such as `08P01` for a wrong number of parameters, pages as an outage (Item #28 P-60; reasoned, not tested)
- **Check it:** `npm test` (`engine/test/unit/store/`, `engine/test/unit/outage/`), `npm run test:db` (`engine/test/db/store.test.ts`)
- **History:** None

### E16: One tenant's record is read or written through another's request

- **Threat:** One tenant's record is read or written through another's request
- **OWASP:** n/a
- **Where:** `record_chain`, `engine/src/record/`, `requests` (since M1-7, #29), the app's login. The record's link keeps an event with its own tenant's request (E2); nothing else draws the line (Item #29 P-69)
- **Control:** Almost none in the database yet. One app login reads and appends every tenant's chain, and reads and moves every tenant's requests, and the tenant id comes only from the caller, so a bug or a forged tenant id in a request reaches another tenant's record. The one line the database draws: since M1-7 (#29) an event can name only a request of its own tenant (E2)
- **Status:** Gap
  - **Built:** None
  - **Missing:** Gap (review C-10 of #28). Later fix: row-level security keyed on the tenant, so a session can see and append only its own tenant's rows, in M1b or M4 (https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
  - **Limits:** None
- **Check it:** nothing yet
- **History:** None

### E17: The app stores data outside its grants, through large objects

- **Threat:** The app stores data outside its grants, through large objects
- **OWASP:** n/a
- **Where:** the app's login, the database's large objects
- **Control:** None yet. The grants test covers tables, columns, functions, the `public` schema and the database. Large objects sit outside all of those (https://www.postgresql.org/docs/current/lo-funcs.html): the app login can create one with `lo_from_bytea` and read it back. So it can store any bytes it likes outside the record, which also opens a way to fill the disk
- **Status:** Gap
  - **Built:** None
  - **Missing:** Gap (review C-8 of #28). No test in the repo covers it. The functions are in `pg_catalog`, which the owner can't change, so a fix belongs in `db:roles` (the superuser) or at deploy, with a test that tries `lo_from_bytea` as the app
  - **Limits:** None
- **Check it:** nothing yet
- **History:** [PR-28: the probe of 2026-11-06](reviews/PR-28.md#row-e17)

### E18: A request skips a state, changes what it asked, or is revoked after a person approved it

- **Threat:** A request skips a state, changes what it asked, or is revoked after a person approved it: a bug in the engine, or the engine's login used by someone else, moves a request past a decision, rewrites what was asked after it was stored, removes it, revokes a person's approval, or shows a failed undo as done
- **OWASP:** ASI03
- **Where:** `requests` and `request_transitions` (`engine/migrations/0003_lifecycle.sql`), `engine/src/lifecycle/states.ts`
- **Control:** Held by the database, from anyone while its triggers are on, the owner included ([ADR 0013](adr/0013-the-lifecycle-in-postgres.md), [ADR 0005](adr/0005-database-access.md)). Every UPDATE of a request must be a move in `request_transitions`, the B2 moves (`ZT003`); a new request starts as `received` with no execution (`ZT004`); every column but the state is locked, one added later included (`ZT005`); the move into `executing` records which path the request took to it, `policy` from `auto_approved` or `person` from `approved`, and a move into `revoking` is refused unless it was the `auto_approved` path (`ZT006`), so a request that went through `approved`, even after a revert, can't be revoked. The database holds which moves exist, not who chose them: it checks no decision or policy result behind `auto_approved` or `approved` (review R1-1 of #29, below); a request is never deleted or truncated (`ZT007`); `request_transitions` never changes (`ZT008`). A Revoke whose undo fails is `revoke_failed`, which never moves straight to `reverted`. The app may insert what was asked, update the state and read both tables, nothing else, so the grants also hold the start, the locked columns, the removal and the table; the moves and the Revoke rule are the triggers' alone, since the app may write any state. At Read Committed the second of two moves on one request is checked against the first's result. The store logs each code as `lifecycle.integrity`
- **Status:** Partial
  - **Built:** Built in M1-7 (#29): tests fail if any of the 169 pairs of the 13 states gives another answer than the 17 moves allow, as the app; if the table's moves differ from the engine's copy, or the engine's copy from B2; if the app can name a state at insert, or the owner insert one in any state but `received`, or with an execution; if any column but the state can be changed, by the app (42501) or the owner (`ZT005`), a column added later included; if the app or the owner can change `request_transitions`, or delete or truncate a request; if a Revoke passes after a person's approval or a re-approval, or fails after an auto-approval; if the app can set the execution column; if `revoke_failed` can move to `reverted`; if a move into `executing` from another state passes even when the table holds it; if the second of two moves at once isn't refused with `ZT003`, also with the role's default at Repeatable Read; if a column check is dropped or loosened, the `params` repeated-key check (E12) included; if a code is logged as anything but `lifecycle.integrity`; if any grant is widened or dropped, a function's EXECUTE left to PUBLIC, or a function's `search_path` dropped, or a function made to run as its owner (sweep entries T1 to T136); if an allowed move doesn't land on one row in its target state, or a table gains a trigger the migrations didn't make (reviews R1-2 and C-4 of #29).
  - **Missing:** Missing, so not Built: **the database holds which moves exist, not who chose them** (review R1-1 of #29, with the cold review's C-1): the app's login can move a request into `auto_approved` or `approved` with no decision and no policy result behind it, and `execution_authorized_by` then reads `policy` or `person` all the same (seen: `received -> auto_approved -> executing` gave `policy`). It records which path the request took, not who authorized it. Checking the decision or policy evidence behind each of those moves is a must-have for intake (M1-8) and decisions (M1-9); nothing in the engine moves a request yet (intake M1-8, decisions M1-9, the executor and the code that runs a Revoke M2); the owner and any superuser can turn the triggers off, and the record's events are the evidence (Item #29 P-64); a request in `revoke_failed` raises nothing until M2 (Item #29 P-66); nothing limits `pending -> pending` (Item #29 P-67); one login reaches every tenant's requests (E16); with the triggers off, nothing else refuses a bad move or a Revoke of a person's approval (reasoned, not tested); the database takes some text the validator refuses: hidden characters, a `params` text that isn't canonical, a repeated key below the top level of `params` (Item #29 P-62; review C-8 of #29); `requests` keeps no history of its moves, nothing makes a move and its record event land in one transaction, and the owner can replace a trigger function (CREATE OR REPLACE) without turning a trigger off (review C-6 of #29; designed at M1-8); a lifecycle refusal raises no alert and files no report yet, and a cross-tenant link refusal (`record_chain_request`, `23503`) is logged as `store.refused` like any refusal (review C-2 of #29; routing is Item #29 P-68, at M1-11)
  - **Limits:** None
- **Check it:** `npm run test:db` (`engine/test/db/lifecycle.test.ts`, `lifecycle-columns.test.ts`, `record-grants.test.ts`), `npm test` (`engine/test/unit/lifecycle/`), `engine/migrations/0003_lifecycle.sql`
- **History:** None

---

## Build pipeline

| # | Threat | OWASP | Status |
|---|---|---|---|
| [B1](#b1-a-secret-is-committed) | A secret is committed | LLM02 | Built |
| [B2](#b2-a-direct-push-to-main) | A direct push to `main` | n/a | Built |
| [B3](#b3-secrets-reach-claudes-context) | Secrets reach Claude's context | LLM02 | Partial |
| [B4](#b4-claude-edits-a-file-it-must-never-touch) | Claude edits a file it must never touch | ASI02 | Partial |
| [B5](#b5-supply-chain) | Supply chain | LLM03, ASI04 | Partial |
| [B6](#b6-self-review) | Self-review | n/a | Manual |
| [B7](#b7-a-pr-is-merged-while-ci-is-red) | A PR is merged while CI is red | n/a | Manual |
| [B8](#b8-owner-account-takeover) | Owner account takeover | n/a | Manual |
| [B9](#b9-a-deploy-from-a-branch-other-than-main) | A deploy from a branch other than `main` | n/a | Planned (M4) |
| [B10](#b10-the-verifier-changes-what-it-checks) | The verifier changes what it checks | ASI02, ASI03 | Built |
| [B11](#b11-claude-changes-its-own-guard-files) | Claude changes its own guard files | ASI02 | Partial |
| [B12](#b12-a-session-opened-in-a-subfolder-loses-the-projects-guards) | A session opened in a subfolder loses the project's guards | ASI02 | Partial |
| [B13](#b13-a-safety-controls-test-passes-while-the-control-is-broken) | A safety control's test passes while the control is broken | n/a | Partial |
| [B14](#b14-a-project-skill-grants-itself-tools-or-adds-hooks) | A project skill grants itself tools or adds hooks. | ASI02 | Partial |
| [B15](#b15-a-merged-migration-is-changed) | A merged migration is changed | n/a | Partial |
| [B16](#b16-the-local-database-or-its-passwords-reach-further-than-this-machine) | The local database or its passwords reach further than this machine | LLM02 | Partial |

### B1: A secret is committed

- **Threat:** A secret is committed
- **OWASP:** LLM02
- **Where:** Git
- **Control:** `.env*`, keys and `.npmrc` are gitignored. gitleaks runs as a pre-commit hook and as a CI job
- **Status:** Built
  - **Built:** `.gitignore`, and the pre-commit hook, with a test that fails if it stops refusing a leak or a missing gitleaks; the test runs in CI. Partial: the CI `secrets` job, which scans the full history on every pull request and push to `main`, with gitleaks pinned by version and SHA-256.
  - **Missing:** No test fails if the job or its hash check is removed; the workflow test that B5 waits for covers it.
  - **Limits:** The hook only runs in a clone where `core.hooksPath` is set (Manual). Limit: gitleaks 8.30.1 finds nothing in `DATABASE_URL=postgres://user:<32 hex>@host/db` (run through `gitleaks stdin`, 2026-10-31), and its config has no Postgres rule, and a password of letters and underscores passes its generic rule. So a real connection string committed by mistake passes both the hook and the job (Item #26 P-36). No real secret exists until M4
- **Check it:** `node --test .githooks/git-hooks.test.mjs`, and the `secrets` job in `.github/workflows/ci.yml`
- **History:** None

### B2: A direct push to `main`

- **Threat:** A direct push to `main`, or a commit made on local `main` by mistake, skips review and CI
- **OWASP:** n/a
- **Where:** Git
- **Control:** Pre-push hook on the laptop, a matching Claude Code deny rule. A pre-commit check refuses a commit while `HEAD` is on `main`, so a stray commit is stopped before there is anything to push; it refuses too if the branch can't be read, and lets a detached `HEAD` through. The hooks only run in a clone where `core.hooksPath` is set, and the free GitHub plan has no ruleset to back them up
- **Status:** Built
  - **Built:** the pre-push hook, with a test that fails if it stops refusing `main`, and the pre-commit branch check, with tests that fail if a commit on `main` is let through, if an unreadable branch is let through, or if a near miss such as `main-backup` is refused. Both are in the mutation sweep (`engine/sweep/mutations.ts`, entries K1 to K6). The tests run in CI.
  - **Missing:** None
  - **Limits:** Manual: `git config core.hooksPath .githooks` in each clone, checked with `git config --get core.hooksPath`. The Claude Code deny rules are also in place; they match command text and are not a security boundary
- **Check it:** `node --test .githooks/git-hooks.test.mjs`
- **History:** None

### B3: Secrets reach Claude's context

- **Threat:** Secrets reach Claude's context
- **OWASP:** LLM02
- **Where:** Claude Code
- **Control:** Read and Edit deny rules on `.env*` and key files (`*.pem`, `*.key`, `*.pfx`, `*.p12`), in two places. In the project's settings, where they hold in a session opened at the repo root. And in the owner's user settings, written with `//**/` so they hold in every folder on every drive, whatever folder a session starts in. Claude gets safe views instead (names only, redacted values)
- **Status:** Partial
  - **Built:** The user-level rules are the same twelve, with two more on the guard's own places (B12), pasted by hand from `.claude/user-settings.snippet.json` (M1-4 follow-up (#14)). Why user level: a session opened in a subfolder loads no project rule (B12), and the owner's user settings list `Dev` as an additional directory, so any session on the machine could read another repo's env file with no prompt (reasoned from the docs, not tested). Tests fail if the snippet stops matching the project's rules, drops one, writes one with a single slash (in user settings that starts at `~/.claude`, not in a project) or with none (that misses an env file in a parent folder), or gains an allow list (sweep entries D25 to D35).
  - **Missing:** The project rules are in place, and no test fails if one is removed. **Gap, scheduled before M1b:** since M1-5 a real `.env` exists at the repo root, and a Bash or PowerShell command can still read it: `cat`, `node -e`, `docker compose config` (per its docs it resolves the variables, so it prints the value), `docker inspect` and `docker exec ... env` (reasoned, not run), and a gitleaks report without `--redact`. `gitleaks dir .` reads a file git ignores (M1-5 test with a dummy file, 2026-11-01), so it can print a value it flags. For now these are a rule in `CLAUDE.md`, which is an instruction, not a control. The values are throwaway (B16), which limits the harm and does not close the Gap
  - **Limits:** No test can read the owner's own settings file, so the rules being there is Manual. Limits: the rules cover Claude's file tools, `@` mentions and the file open in the editor (best effort, per the docs), and the file commands Claude Code recognises in a shell. They do not cover a script that opens the file itself, or `grep -r` over the folder. The owner's user settings pre-approved one-line scripts (`Bash(node -e ' *)`, `Bash(python -)`), which put that limit within reach with no prompt. At the install Will replaced his user allow list, from 33 rules to 4: `Read(//c/Users/iwill/Dev/**)`, `Bash(gitleaks git *)`, `Bash(gitleaks dir *)`, `Bash(git fetch *)`. The one-line script rules, `Bash(gh pr *)` and `Bash(git merge *)` are gone. Nothing at commit or in CI backs these rules up: gitleaks catches a secret that is committed, and reading `.env` into Claude's context is not a commit, so no commit or CI check sees it. Another machine has none of the user-level part.
- **Check it:** `.claude/settings.json`, `.claude/user-settings.snippet.json`, `node --test .claude/hooks/hook-registration.test.mjs`, [the user-level guard](user-level-guard.md)
- **History:** [PR-14: the install and live checks A1 to A5, 2026-10-13](reviews/PR-14.md#row-b3)

### B4: Claude edits a file it must never touch

- **Threat:** Claude edits a file it must never touch: `.env*`, lock files, `.git/`
- **OWASP:** ASI02
- **Where:** Claude Code
- **Control:** `protect-paths` hook on Edit and Write, default deny on input it can't read, with its own test file. The hook fails closed (`"onFailure": "block"`, Claude Code 2.1.295 or later): if it can't start, crashes, times out or prints output Claude Code can't read, the edit is blocked. So a timeout (30 seconds), or `node` missing from `PATH`, now blocks every edit until it is fixed. Older versions don't support `onFailure` (requires v2.1.295 or later). Shell commands are out of its reach, so `npm install` still updates a lock file, which is the intent
- **Status:** Partial
  - **Built:** built and tested for a session opened at the repo root; a session opened in a subfolder has no hook (B12). A second test fails if the hook stops being registered in `.claude/settings.json`, or if the registration loses `onFailure: block` or its 30 second timeout; those are in the mutation sweep (`engine/sweep/mutations.ts`, entries C27 to C29 and C33 to C35). Both tests run in CI.
  - **Missing:** **Not covered: a session opened in a subfolder (B12).** Since M1-4 follow-up (#14) two things stand behind that gap, both in row B12: at the vault, a lock file changed with no `package.json` change fails CI (Built), and on the owner's machine a session opened in a subfolder is refused by the user-level guard (Manual). The checks inside `protect-paths.mjs` have no sweep entries yet.
  - **Limits:** None
- **Check it:** `node --test .claude/hooks/protect-paths.test.mjs`, `node --test .claude/hooks/hook-registration.test.mjs`
- **History:** [PR-13: the live check of 2026-10-12](reviews/PR-13.md#row-b4)

### B5: Supply chain

- **Threat:** Supply chain
- **OWASP:** LLM03, ASI04
- **Where:** Dependencies and CI
- **Control:** Lock file and `npm ci`. Actions pinned to commit SHAs, `contents: read` token, no credentials left after checkout, job timeouts. Dependabot weekly
- **Status:** Partial
  - **Built:** every control is in place in the workflow and the Dependabot config, and CI installs with `npm ci`. The Postgres image is pinned by tag and digest, in `compose.yaml` and in the `check` job, and raised by hand: Dependabot's docs say it updates Actions "using the GitHub repository syntax", so (a reading of the docs) it can't raise the workflow's line, and the two must move together. Tests fail if the two differ or if either loses its digest (sweep entries G6 and G72).
  - **Missing:** No test fails if an action pin is swapped for a tag, `contents: read` is removed or a timeout is dropped; a workflow test is a follow-up PR. gitleaks in CI is pinned by hand (version and SHA-256), outside Dependabot's reach.
  - **Limits:** Manual: Dependabot alerts and security updates are a repo setting
- **Check it:** `.github/workflows/ci.yml`, `.github/dependabot.yml`, `compose.yaml`, `npm test` (`engine/test/unit/db/compose.test.ts`), `node --test .github/scripts/ci-database.test.mjs`
- **History:** None

### B6: Self-review

- **Threat:** Self-review: the session that wrote the code approves it
- **OWASP:** n/a
- **Where:** Review
- **Control:** Review runs in a fresh session or a read-only reviewer subagent that reports only. The owner merges. CI is the non-AI backstop
- **Status:** Manual
  - **Built:** None
  - **Missing:** None
  - **Limits:** None
- **Check it:** [B9](ReQ_Proposal.md#b9-how-we-build-it-ai-native-sdlc-and-cicd)
- **History:** None

### B7: A PR is merged while CI is red

- **Threat:** A PR is merged while CI is red
- **OWASP:** n/a
- **Where:** GitHub
- **Control:** The owner checks CI before every merge, a documented human step ([proposal B9](ReQ_Proposal.md#b9-how-we-build-it-ai-native-sdlc-and-cicd): "only the owner merges, only when CI is green")
- **Status:** Manual
  - **Built:** None
  - **Missing:** None
  - **Limits:** Limit, from the free GitHub plan: nothing stops a merge on red. GitHub Pro rulesets would (rulesets are available "in public and private repositories with GitHub Pro", and in public ones only on Free; this repo is private), planned once anyone else joins
- **Check it:** The checks list on the PR, before merging
- **History:** None

### B8: Owner account takeover

- **Threat:** Owner account takeover
- **OWASP:** n/a
- **Where:** GitHub
- **Control:** Passkey or 2FA. Short-lived, narrowly scoped tokens
- **Status:** Manual
  - **Built:** None
  - **Missing:** None
  - **Limits:** None
- **Check it:** GitHub account settings
- **History:** None

### B9: A deploy from a branch other than `main`

- **Threat:** A deploy from a branch other than `main`, or with a stored cloud secret
- **OWASP:** n/a
- **Where:** GitHub Actions to Azure
- **Control:** OIDC with a federated credential scoped to the `main` branch, so Azure refuses tokens from any other branch. No stored cloud secrets
- **Status:** Planned
  - **Built:** None
  - **Missing:** Planned (M4)
  - **Limits:** None
- **Check it:** Named when built
- **History:** None

### B10: The verifier changes what it checks

- **Threat:** The verifier changes what it checks: a subagent told to be read-only still inherits the project's allow rules (`git add`, `commit`, `switch`) and has a shell
- **OWASP:** ASI02, ASI03
- **Where:** Claude Code
- **Control:** No Edit or Write tool. A `verifier-commands` hook in the agent's own frontmatter, on Bash and PowerShell, default deny: only the test commands and `git status`, `diff` and `log` pass, written plainly (no quotes, pipes, redirects, chaining or variables). Git options that write a file, run a program or read outside the repo are refused, and so are env and key file names. **The hook rewrites, it never approves.** A test command that has passed every check is sent to the repo root (`cd '<root>' && ...` in Bash, `Set-Location -LiteralPath '<root>' -ErrorAction Stop; ...` in PowerShell), so the verifier runs the root scripts whatever folder the session is in. The hook returns `updatedInput` with no `permissionDecision`, so the permission rules still decide the rewritten command. The root is the folder that holds the hook file, never the input or the environment, and it must be made of ASCII letters, digits, space and `_ . - / :` or the command is blocked. Git commands are not rewritten. **The hook fails closed** (`"onFailure": "block"`, timeout 30 seconds, Claude Code 2.1.295 or later): if it can't start, crashes, times out or prints output Claude Code can't read, the command is blocked. Older versions don't support `onFailure` (requires v2.1.295 or later). Limits: whether `-ErrorAction Stop` stops the rest of a PowerShell line depends on the context it runs in ([about_Error_Handling](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_error_handling): "The scope of the escalated error depends on context"); the test proves it for `powershell -Command` only, and if it ever failed inside Claude Code's tool the line would run where the shell is, which is the behaviour before this change. The rewrite does not move the verifier's shell: in the live run the shell was back in the session's folder for the next command. Git commands are not rewritten, so from a subfolder a path given to git is read from that folder, and `git diff main...HEAD -- docs/x.md` prints nothing with no error. From `engine/`, `git diff HEAD package.json` quietly means `engine/package.json`. **So the hook checks git paths:** after `--` every path must start with `:/` (the repo root from any folder), and before `--` an argument that names an existing file or folder in the session's folder is refused, with a message that shows the `:/` form. The session's folder (the `cwd` in the hook input) is used only to refuse, never to allow; a name that does not exist there is let through, and git itself fails loudly on it. If the input has no `cwd`, or one that is not text, nothing can be looked up, so every argument before `--` that is not an option is refused, a revision too (default deny)
- **Status:** Built
  - **Built:** the hook, the rewrite and their tests. Tests fail if a rewrite comes with a decision, if a blocked command prints anything, if the root is taken from the input or the environment, if a root with a quote or a non-ASCII character passes, if a missing root does not stop the line (run in real Bash and PowerShell where they are found; in CI a missing shell fails the test, it does not skip), if a git path after `--` passes without `:/`, or if a name that exists in the session's folder passes before `--`. A second test fails if the hook stops being registered in the agent's frontmatter or loses `onFailure: block` or its timeout. All of it is in the mutation sweep (`engine/sweep/mutations.ts`, entries C1 to C73, the `claude-hooks` suite). The tests run in CI.
  - **Missing:** No test fails if `ZTAI_REQUIRE_SHELLS` is removed from the workflow; the workflow test that B5 waits for would cover it.
  - **Limits:** The PowerShell form prompts (`Set-Location -LiteralPath '<root>' -ErrorAction Stop; npm run typecheck` was shown to Will for approval) and the Bash form does not; no allow rule was added, and Will decided to accept the prompt, so a verifier run that uses PowerShell waits for a person.
- **Check it:** `node --test .claude/hooks/verifier-commands.test.mjs`, `node --test .claude/hooks/hook-registration.test.mjs`
- **History:** [PR-13: the live checks of 2026-10-12](reviews/PR-13.md#row-b10)

### B11: Claude changes its own guard files

- **Threat:** Claude changes its own guard files: `.claude/` (hooks, settings, the verifier), `.githooks/`, `.github/` and `package.json`. The ask rules on these paths cover the Edit tool only, and a shell command or a script can write any file without a prompt. It happened in the build of #13: edits to files under `.claude/` were made with a script run through the shell
- **OWASP:** ASI02
- **Where:** Claude Code
- **Control:** Will reads the guard-file part of every PR diff before merging, walked through by the reviewer. A rule in `CLAUDE.md`: guard files are changed only through the Edit tool, so the ask rule prompts. `protect-paths` does not list these paths, and it covers Edit and Write only. Since M1-4 follow-up (#14), CI lists every guard file a pull request touches: the `changes` job prints one warning that names them all, a warning per file, and a table in the job summary. A guard path there is anything with a `.claude` segment (so a nested one too), `.githooks/`, `.github/`, `engine/migrations/`, and every `package.json`, `eslint.config.mjs`, `.gitignore` and `compose.yaml`. The last three have no ask rule in `.claude/settings.json`, and neither does a `package.json` below the root (Item #26 P-34, reasoned from the permissions docs, not tested), so for them the CI list is the only flag. The job stays green on purpose: guard files change in many honest PRs, and a check that is red by design teaches merging on red
- **Status:** Partial
  - **Built:** the list. Tests fail if a guard path stops being listed, if a nested `.claude` folder or a workspace `package.json` is missed, if a guard file renamed away is not shown as deleted, if a path in another case is missed, or if a file name is printed without escaping, so that it could start a workflow command or break the table (`engine/sweep/mutations.ts`, entries D44 to D55, D62, D78 to D80, G61 and G62). The list tells Will which files to read.
  - **Missing:** None
  - **Limits:** It does not stop a change, and it can't tell the Edit tool from a shell write, so the review step is still Manual and the Edit-tool rule is still an instruction. Nothing stops a shell write at run time. Limits: the workflow file comes from the pull request, so a PR can change how the check runs, or remove the job, which shows only as a missing line in the checks list. The script itself is taken from the base branch (B12)
- **Check it:** `node --test .github/scripts/changed-files.test.mjs`, the `changes` job in `.github/workflows/ci.yml`, `CLAUDE.md` ("Never"), the ask rules in `.claude/settings.json`
- **History:** None

### B12: A session opened in a subfolder loses the project's guards

- **Threat:** A session opened in a subfolder loses the project's guards: the hooks, the deny rules and the ask rules in `.claude/settings.json`. Claude Code's permissions docs: "Hooks and other `.claude/settings.json` keys load from the current working directory's `.claude/` folder with no parent-directory fallback". `CLAUDE.md` and the verifier are still found from a subfolder; the verifier's own hook then fails to start and blocks (B10)
- **OWASP:** ASI02
- **Where:** Claude Code
- **Control:** Two parts, because the two kinds of harm land in different places (M1-4 follow-up (#14)). **Changes, at the vault.** A change ends up in the repo, so CI checks it on every pull request: the `changes` job fails when a lock file is added, changed or deleted with no changed `package.json` in its own folder or below it, and lists every guard file the PR touches (B11). It reads `git diff --no-renames` from the merge base, installs nothing, and fails on input it can't read: a commit id that is not 40 hex characters, a git error, a status it does not know, a path with a control character. The script is taken from the base branch, so a PR cannot edit the script that judges it; where the base has no copy, the PR's own runs and the run says so. The rule lives in CI only, not in the pre-commit hook: it is about a PR as a whole, and a hard stop at commit would leave no honest way through for a lock-only update. **Reads, on the owner's machine.** A read never reaches the repo, so nothing at commit or in CI can see it. User settings load in every session whatever folder it starts in, so they hold deny rules for env and key files (B3), deny rules on the guard's own two places (`Edit(~/.claude/settings.json)`, which registers it, and `Edit(~/.claude/hooks/**)`, which holds the copy that runs), `Cd` to turn off `/cd` (a second way into a subfolder), and a guard, `session-root-guard`, on `UserPromptSubmit` and on `PreToolUse` for every tool. The guard walks up from the folder the session started in (`CLAUDE_PROJECT_DIR`, and the hook input's `cwd` only if that is missing) to the first folder that holds `.git`. If that is a folder above the session's and it has `.claude/settings.json`, the prompt and every tool call are refused, with a message that names the root to open. It fails closed (`"onFailure": "block"`, timeout 30 seconds) and refuses what it can't check: input that is not a JSON object, no folder, a path that is not absolute, a folder that does not exist, a lookup that fails for another reason than "not there". `SessionStart` is not used: it cannot refuse. What runs is a copy of the script in `~/.claude/hooks/`, so a branch cannot change it. And the instructions stay, in `CLAUDE.md`: open Claude Code at the repo root, and a session whose folder is not the repo root stops and tells Will
- **Status:** Partial
  - **Built:** the CI check, the guard script, and the lines for user settings (`.claude/user-settings.snippet.json`), each with tests, all in the mutation sweep (`engine/sweep/mutations.ts`, entries D1 to D80). Tests fail if a lock file changed alone passes, if any `package.json` in the repo matches a nested lock, if the diff is taken from the base branch's tip, if the PR's own copy of the script always runs, if a failing script does not fail the step; if the guard lets through a subfolder session, input it can't read or a folder it can't check, if it judges the `cwd` before the folder the session started in, if the walk stops early or misses a worktree root, if a refusal exits 1 or is printed on stdout; if either registration loses `onFailure: block`, its timeout or its match on every tool. On the guard's own two places: Claude Code already treats `.claude`, the one in the home folder included, as a protected path, so a write there is prompted in the default and `acceptEdits` modes, goes to the classifier in auto mode, and is allowed in `bypassPermissions` mode (the permission-modes docs, "Protected paths"). The two deny rules refuse it instead of asking. They cover Claude's file tools, not a shell command that writes the file, and not Claude Code's own saving of a "don't ask again" rule.
  - **Missing:** None
  - **Limits:** The Windows path forms (the drive root, another case, a trailing slash, forward slashes, the long-path form, the Git Bash form) are proven by `npm run test:hooks` on Windows only: CI is Linux and reports them as skipped. Manual: the install in the owner's own settings file, which no test can read. Limits: another machine, a second clone or a cloud session has none of the user-level part, and there only the CI check holds, for changes only. No test fails if the owner's file loses a line or the installed copy drifts; the check is a hash compare by hand. Launch flags turn the user hook off (`--safe-mode`, `--bare`, `--settings` with `disableAllHooks`, `--setting-sources` without `user`). A settings file in a subfolder with `disableAllHooks` switches the guard off for a session opened there; CI lists it once it is in a PR. A session opened above the root (in the folder that holds the repos) is not below any root and passes; the deny rules still hold there. The guard reads the folder as it is written and does not follow Claude's `cd`, a junction, a symlink or a `subst` drive. A stray `.git` in a subfolder, a folder or a file, makes that subfolder look like a repo root, so the guard passes a session opened there; git does not track a `.git` entry, so one can't arrive by commit or through a pull request, only by something written on the machine. The workflow file comes from the pull request, so a PR can change how the check runs; `pull_request_target` would close that and is left for a later PR. The lock rule can't tell `npm install` from a hand edit that comes with a `package.json` change; `npm ci` in the `check` job fails when the two disagree. A lock-only update (`npm update`, a Dependabot bump of an indirect dependency) fails the check with no exemption: the PR says so and Will decides
- **Check it:** `node --test .github/scripts/changed-files.test.mjs`, `node --test .claude/hooks/session-root-guard.test.mjs`, `node --test .claude/hooks/hook-registration.test.mjs`, the `changes` job in `.github/workflows/ci.yml`, [the user-level guard](user-level-guard.md), `CLAUDE.md`; https://code.claude.com/docs/en/permissions
- **History:** [PR-13: seen on 2026-10-12](reviews/PR-13.md#row-b12); [PR-14: the install and every live check, 2026-10-13](reviews/PR-14.md#row-b12)

### B13: A safety control's test passes while the control is broken

- **Threat:** A safety control's test passes while the control is broken: a test that can't fail, one that fails for the wrong reason (a time limit, a crash elsewhere, a word that happens to be in the output), or one whose generated inputs never reach the rule it claims to cover. Seen in #7 (95.5% of generated requests ended Blocked, so the properties about who may decide ran on about 22 useful cases of 500), #8 (sweep entry J1 caught only by the time limit) and #13 (a test matched "allow" anywhere in output that held the repo's path); and Workshop (#18), a live check of a skill loading on its own that the session could read in advance, because its prompt was in the handoff (finding L-2 in `docs/reviews/PR-18.md`)
- **OWASP:** n/a
- **Where:** Tests of every safety control
- **Control:** The mutation sweep (`npm run sweep`, `engine/sweep/`): each control is broken on purpose in a copy and a test must fail; only a catch by a fixed test counts, a run with no summary is DID NOT COMPLETE, and an entry that takes more than 3 times the baseline is marked SLOW. Two coverage tests in `engine/test/unit/policy/properties.test.ts`, "the generators reach every tier, both routes and each rule, often enough to count" (each tier, route and rule in at least 0.5% of 4,000 runs, fewer than 70% Blocked, more than 15% reaching a team) and "the generators reach every rule of the real types, often enough to count" (the same 0.5%, fewer than 80% Blocked, more than 20% reaching a team). The `test-proves-control` project skill (Workshop (#18)), which Claude loads while writing a test. Not seen loading on its own in live checks L-2 and L-2b (`docs/reviews/PR-18.md`). The skill stays advisory
- **Status:** Partial
  - **Built:** the sweep's verdicts, with tests of their own (`engine/test/unit/sweep-judge.test.ts`, entries J1 to J9 and L1 to L5), and the two coverage tests. Built in M1-5 (#26): database tests can't skip. `npm test` runs `npm run test:db` from the repo root, as CI does, with the URL set to empty, and a test fails if the run passes, doesn't name the missing URL or reports a skip; another fails if `npm test` reaches `test/db`; the `check` job's three database steps and its health check are held by a test on `ci.yml` (`test-db-guard.test.ts`, `ci-database.test.mjs`; sweep entries G42 to G47, G63 to G69, G74, G79 and G80).
  - **Missing:** nothing measures coverage for generated inputs outside those two tests (the property in `engine/test/unit/policy/notice.test.ts` draws 500 requests with no share measured); the sweep runs by hand, not in CI; a run stopped at the time limit still counts as caught, and SLOW is reported, not a failure; nothing checks that a new control adds its sweep entries (a convention in `CLAUDE.md`, read in review); whether a check matches exactly what it means to match is read in review only. The skill is advisory. A behaviour check is blind only through settings outside the repo (the clean room, run with `--settings`); nothing in the repo enforces it.
  - **Limits:** That the empty value stays empty against `.env` was seen on Windows and Node 24.21.0. Limit: the workflow comes from the PR (B11)
- **Check it:** `npm run sweep`, `npm test` (`engine/test/unit/policy/properties.test.ts`, `engine/test/unit/sweep-judge.test.ts`, `engine/test/unit/db/test-db-guard.test.ts`), `node --test .github/scripts/ci-database.test.mjs`, `.claude/skills/test-proves-control/SKILL.md`
- **History:** [PR-26: found on 2026-11-02, in the M1-5 build session](reviews/PR-26.md#row-b13)

### B14: A project skill grants itself tools or adds hooks.

- **Threat:** A project skill grants itself tools or adds hooks. A skill's `allowed-tools` pre-approves tools for the turn that loads it, and the skills docs say "Workspace trust doesn't gate this field ... even in a `-p` run in a folder you've never trusted"; `hooks` registers hooks for the rest of the session. Three more ways to the same end: a line in the skill's text that starts with `!` and a backtick, or a block opened with three backticks and `!`, runs a shell command when the skill loads, with no prompt, if the allow rules match it (ours allow `git add *`, `git commit *`, `git switch *` and `npm run test*`); a `.claude-plugin/plugin.json` in a skill folder makes it a plugin that can bundle hooks; a `.claude/skills/` folder in a subfolder and a `.claude/commands/` file take the same frontmatter. And a skill's name alone, with a clean frontmatter: a project skill named like a bundled skill or a built-in command replaces it ("A project `code-review` skill replaces `/code-review`"), and one named `verify` or `simplify` is run before each commit ("Claude Code's commit instructions tell Claude to run it right before each commit"), skills docs
- **OWASP:** ASI02
- **Where:** `.claude/skills/`, and skill or command folders anywhere in the repo
- **Control:** **Commit time:** a guard test, `.claude/hooks/project-skills.test.mjs`, in `npm run test:hooks` and so in CI, default deny. A skill's frontmatter may hold `name` and `description` and nothing else; a frontmatter line it can't read, a repeated key, or a value that starts with a YAML sign or holds `:` or `#` fails; `name` must be the folder's name. A plain value that YAML reads as `true`, `null`, a number or a date still passes; only `name` and `description` can be set, so it can't add a key. A shell line or block that runs at load fails: the test matches the forms the docs name (`!` and a backtick; three backticks and `!`) and also three tildes and `!`, which the docs don't name and which is refused to be safe; any other spelling (a space before the `!`, in a fence or inline) relies on the setting below. Any character outside printable ASCII and newline fails. `.claude/skills/` itself must be a real folder, and each entry in it a real folder (not a file or a link), named in lower case words joined by `-`, holding one real file, `SKILL.md`. Only the skills on the test's list (`ALLOWED_SKILLS`) may be there, and all of them must be, so a skill named `verify` or like a bundled skill fails, and adding a skill means changing the test, a guard file. A `.claude/skills/` folder anywhere but the root, a `.claude/commands/` folder anywhere, or a `.claude` that is a link fails (the walk skips `node_modules` at any depth, and `.git` and `.sweep` at the root only). **Run time:** `"disableSkillShellExecution": true` in `.claude/settings.json`: Claude Code "replaces each command with `[shell command execution disabled by policy]` instead of running it", for skills and commands from user, project, plugin and additional-directory sources (settings reference). CI's `changes` job lists every `.claude/` file a PR touches (B11), and Will reads them before merging
- **Status:** Partial
  - **Built:** the guard test, with tests that fail on each case above in sample folders, and the setting, with a test that fails if it is missing or not `true` (`hook-registration.test.mjs`). All in the mutation sweep (`engine/sweep/mutations.ts`, entries E1 to E35).
  - **Missing:** Not tested live: that the setting stops a shell line in a real session
  - **Limits:** Not covered: a skill is live in a local session as soon as its file exists ("Claude Code picks up the change within the current session, without a restart"), before any test runs; for `allowed-tools` and `hooks` nothing acts at run time. A red CI does not block a merge (B7), and the workflow comes from the PR, so a PR can drop the step (B11). The setting holds in a session opened at the repo root only (B12), and the docs say only a managed `true` "can't be overridden by `false` elsewhere", so a `false` in `.claude/settings.local.json` (gitignored, Will's machine) would turn it back on, and so would `--settings` with `false`, for one session (settings docs, "Settings precedence": managed, command line, local, project, user); neither is tested. The walk skips `node_modules/` and the root `.sweep/`. Both are gitignored, but `git add -f` can still commit a file there; CI's guard-file list still flags any path with a `.claude` segment (B11), and no test fails on it. An installed package that ships a `.claude/skills/` folder is checked by nothing; by the docs' rule for nested skills, Claude Code loads it the first time Claude reads a file in that folder (not tested). A failing check for both is left for when a red check blocks a merge (review of #18, R1-2). Personal, plugin and managed skills are outside the repo. Agent files in `.claude/agents/` are checked only for the verifier's registration (B10). Will's read is Manual.
- **Check it:** `node --test .claude/hooks/project-skills.test.mjs`, `node --test .claude/hooks/hook-registration.test.mjs`, `.claude/settings.json`; https://code.claude.com/docs/en/skills, https://code.claude.com/docs/en/settings-reference#disableskillshellexecution
- **History:** None

### B15: A merged migration is changed

- **Threat:** A merged migration is changed: the schema holds the record's and the lifecycle's rules (ADR 0005), so a migration edited after it ran gives two databases different rules while their history says they are the same
- **OWASP:** n/a
- **Where:** `engine/migrations/`, Claude Code and CI
- **Control:** Two guards ([ADR 0004](adr/0004-migration-tool.md)). **In CI:** the `changes` job fails when a file under `engine/migrations/` is modified, deleted, renamed or changes type, and names it. It reads the diff from the merge base with no renames, so a rename is a delete, and a file on the merge base is on `main`. A file only added passes, and so does one added and then changed on the same branch. Every migration is also on the guard list (B11). **In Claude Code:** an ask rule, `Edit(/engine/migrations/**)`, so Will sees every migration edit Claude's file tools make. `db:migrate` also refuses a new file numbered below one already applied
- **Status:** Partial
  - **Built:** the CI rule, with tests that fail if each kind of change passes, if an added file fails, if the folder is matched in one case only or at another depth, if the job stays green or if the error doesn't name the file, on functions (each case) and on real repos with the script run the way CI runs it (modified, deleted, renamed, added, and added then changed); and that the ask rule is in `.claude/settings.json`, exact (sweep entries G50 to G60, G75, G76). Also built, for how a migration runs: each runs once, in order, in its own transaction, a file below an applied one is refused, and the folder takes only numbered `.sql` files with no Down section (G7 to G9, G48, G49). Built in M1-6 (#28): an added migration must come after every migration on the base commit; one numbered at or below the highest there, two added with one number, or one whose number can't be read fails the job and is named, and so does a base list holding a file whose number can't be read (`changed-files.test.mjs`, as functions; and on a real repo, a branch that adds a number below one `main` merged after the branch was cut; sweep entries N85 to N92 and N113; Item #26 P-40).
  - **Missing:** None
  - **Limits:** a red check doesn't block a merge (B7). The workflow comes from the PR, and a PR can change how the check runs (B11). The ask rule covers Claude's file tools only: a shell write skips it, and the CI rule stands behind it. CI's database is always empty, so the migration tool's own order check has nothing to compare there. Limits: the rule compares with the base commit the event names, so a migration merged after that is seen only once the branch is updated (Item #28 P-55), and it first runs on the PR after M1-6, because CI takes the base branch's copy of the script.
- **Check it:** `node --test .github/scripts/changed-files.test.mjs`, `node --test .claude/hooks/hook-registration.test.mjs`, the `changes` job in `.github/workflows/ci.yml`
- **History:** [PR-26: live checks L-2, 2026-11-01, and L-3, 2026-11-04](reviews/PR-26.md#row-b15)

### B16: The local database or its passwords reach further than this machine

- **Threat:** The local database or its passwords reach further than this machine: a port open to the network, a script that prints a password or a connection string, a script that holds more access than it needs, or a test run that creates and drops databases somewhere it shouldn't
- **OWASP:** LLM02
- **Where:** `compose.yaml`, `engine/db/`, `.env`, the `check` job
- **Control:** `.env` holds throwaway local values only; a real secret never sits on a developer's machine. The port is published on `127.0.0.1` only, the server asks for a password, and with no `.env` Compose refuses to start. The image's superuser is used by `db:roles` and the test harness only. `ztai_owner` and `ztai_app` are not superusers, can't create databases or roles, and bypass nothing. The app starts with the right to connect and what every role holds by default on the `public` schema (USAGE), and it can't create a table or a temp table, on any Postgres version: migration 0001 takes CREATE on `public` away from PUBLIC (Item #26 R1-3). Since M1-6 the app also holds what the migrations grant its group role, `ztai_app_group`, which can't log in, holds no attribute and owns nothing; the app is a member with INHERIT and without SET ([ADR 0010](adr/0010-app-grants-to-a-group-role.md)). No `PG` variable: pg fills every setting its config leaves out, or leaves empty, from a variable named `PG` plus the setting, so `readDbUrl` and the engine's store refuse to start when any variable whose name starts with `PG` is set, in any case, naming it and never its value (Item #26 P-47). Each script takes only the variable it needs: `db:migrate` takes `DATABASE_URL`. `db:roles` and `db:migrate` print no password and no connection string, on success or failure, and refuse a URL that isn't for this machine, or that has a query, because the driver reads settings such as `?host=` from it. One reader: `readDbUrl` refuses text with any character outside printable ASCII with no space (a space, a tab, a line break, a control character), before reading it, and returns the checked parts (host, port 1 to 65535 or 5432 when left out, user, password, database). `pg` and `runner()` get those parts as a client config (`clientConfig`), never the text, so the driver's own reader never runs; the test harness connects the same way, and so does the engine's store, which copies the five parts one by one into its pool's config. Review R1-1 of #26 found the driver read a leading space differently from the check, as a host named `base`. CI's passwords are throwaway values in the workflow, never GitHub secrets
- **Status:** Partial
  - **Built:** tests fail if the port line changes or a second is added, if the password gets a default, if the server is set to trust, if a script prints a password or a URL (on success, on a wrong password, with no database to reach, with a URL it can't read), if a URL with a query or another host is accepted, if text with a space, a tab, a line break, a control character or non-ASCII is read (with the R1-1 case run end to end through both scripts), if a port outside 1 to 65535 is accepted, if `pg` or `runner()` is handed anything but the checked parts (a test replaces `pg.Client` with one that records what it is handed, for `db:roles` and `db:migrate`, and a scan fails if `engine/db` or `engine/test/db` names `connectionString`), if a role gains a power, if the app can create a table or a temp table, if a role granted nothing can connect, if `db:migrate` reads `ADMIN_DATABASE_URL` (a recording test on `migrateConfig`, and a scan of `engine/db` and `engine/src`, which a name built at run time gets past), or if a CI password becomes a secret or changes shape (sweep entries G1 to G5, G10 to G41, G70, G71, G73, G77, G78, and H1 to H11). H7 to H10 hand `pg` the same settings in another form, so no test of where a script connects catches them; only the tests of what `pg` is handed do. Since M1-6 (#28) the recording tests cover the two scripts, the harness (loaded with a URL set first, Item #26 R2-1) and the engine's store (its `pg.Pool`), and the scan for `connectionString` covers `engine/src` too. Built in M1-6: tests fail if the app can create a table after the migrations in a database where CREATE on `public` was given back to PUBLIC, as before Postgres 15 (sweep entry N1); if an environment with a `PG` variable (in any case) is let through by `readDbUrl`, either script or the store, or if a refusal prints a value (sweep entries N44 to N47; pg 8.23.1's `connection-parameters.js` uses a field only when it is truthy, so an empty field can't stop one); and if the group can log in, gains a power that isn't put back, or the app can switch to it, or is given any other role (N36 to N43, N97, N103 to N106). Why R1-1 mattered even on this machine (reasoned from the source, not tested): before the fix, a URL with a leading space sent `pg` to a host named `base`, because `pg-connection-string` 2.14.1 reads text it can't parse relative to `postgres://base`. Windows can resolve a single-label name like that through LLMNR or NetBIOS, which any machine on the same network can answer (MITRE ATT&CK T1557.001, https://attack.mitre.org/techniques/T1557/001/), and `pg` 8.23.1 sends the password in plain text when a server asks for it that way (`lib/client.js`, `authenticationCleartextPassword`). So on a shared network a rogue machine could have collected the password.
  - **Missing:** The settings that keep a failed `CREATE ROLE` out of the server log have no test (Item #26 P-41). Reading `.env` is B3's Gap.
  - **Limits:** the store checks the environment when it is made, so a `PG` variable the engine's own code sets later is not seen (reasoned). The group is shared by every database on the server, locally the real `ztai` and every test database: a mutated `db:roles` in the sweep can change its attributes until the next run puts them back; a member never inherits them, and the app can't switch to it (Item #28 P-54). Limit on "takes only the variable it needs": Node loads the whole `.env`, so the `db:migrate` process, with the migration tool inside it, holds `ADMIN_DATABASE_URL` in its environment (Item #26 P-45). The test covers what `migrateConfig` reads, not everything in that process. With no `.env`, `docker compose ps` refused with "required variable POSTGRES_PASSWORD is missing a value" (seen 2026-11-01); `docker compose up` wasn't run that way. Limits: a text test can't see what Docker does, so the binding rests on that live run. `compose.override.yaml` in a parent folder would change the port, and the test only reads the repo's root folder. The owner and any superuser can still do anything (ADR 0005)
- **Check it:** `npm test` (`engine/test/unit/db/`, `engine/test/unit/store/`), `npm run test:db` (`engine/test/db/`), `node --test .github/scripts/ci-database.test.mjs`, `compose.yaml`
- **History:** [PR-26: live check L-1, 2026-11-01](reviews/PR-26.md#row-b16)

---

## Terms used here

| Term | Meaning in this repo |
|---|---|
| **Fingerprint** | A SHA-256 over the canonical action, its parameters and the blast radius shown. It proves what the approver saw is what runs |
| **Blast radius** | What a request gives if approved: what it reaches, how long it lasts, whether it can be undone. Shown before, read back after |
| **Entitled set** | The people the policy says may decide a request. Nobody outside it sees or decides it |
| **Subject** | A person a request gives something to, for example the person being added to a group. Never allowed to decide that request |
| **Fallback decider** | Who decides when nobody on the owning team may. Mark 1: the people who hold the tenant Owner role |
| **Hash chain** | Each record holds a fingerprint of the one before it, so a quiet edit or delete is visible |
| **Non-human identity (NHI)** | An identity used by software, not a person: each agent's Entra app identity, the executor's. Each has one job and a named human owner |
| **Excessive agency** | Software able to do more than its task needs. The answer is least agency: a scoped identity and an allowlist |
| **Confused deputy** | A trusted part tricked into using its access for someone else's goal. Binding an approval to one exact action stops it |
| **Policy as code** | Rules written, reviewed and tested like code. Every change is a PR, and the record stores the commit that decided |
| **Kill switch** | A person pausing all auto-approvals in an emergency. Separate from the tiers |
| **Friction report** | A structured "I'm stuck" filed by an agent or the engine instead of guessing: what it was given, what it needed, what it got. Recorded like any other event |

---

## Official References

| Topic | URL |
|---|---|
| OWASP Top 10 for LLM Applications (2025) | https://genai.owasp.org/initiatives/top-10-for-llm-and-genai/ |
| OWASP Top 10 for Agentic Applications | https://genai.owasp.org/2025/12/09/owasp-top-10-for-agentic-applications-the-benchmark-for-agentic-security-in-the-age-of-autonomous-ai/ |
| OWASP Top 10 for Agentic Applications 2026, the document (PDF download) | https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/ |
| NIST SP 800-207 Zero Trust Architecture | https://csrc.nist.gov/pubs/sp/800/207/final |
| NIST: Design Tenets for Agent Identity Management Systems (October 27, 2026) | https://www.nist.gov/blogs/cybersecurity-insights/design-tenets-agent-identity-management-systems |
| PostgreSQL: privileges | https://www.postgresql.org/docs/current/ddl-priv.html |
| PostgreSQL: GRANT (column privileges) | https://www.postgresql.org/docs/current/sql-grant.html |
| PostgreSQL: role attributes (superuser status) | https://www.postgresql.org/docs/current/role-attributes.html |
| PostgreSQL: CREATE ROLE (a password in the server log) | https://www.postgresql.org/docs/current/sql-createrole.html |
| Docker Compose: required variables | https://docs.docker.com/reference/compose-file/interpolation/ |
| Docker Compose: `docker compose config` | https://docs.docker.com/reference/cli/docker/compose/config/ |
| Docker Compose: override files | https://docs.docker.com/compose/how-tos/multiple-compose-files/merge/ |
| RFC 8785: JSON Canonicalization Scheme | https://www.rfc-editor.org/rfc/rfc8785 |
| Azure: immutable blob storage | https://learn.microsoft.com/en-us/azure/storage/blobs/immutable-storage-overview |
| Azure: connect GitHub Actions with OpenID Connect | https://learn.microsoft.com/en-us/azure/developer/github/connect-from-azure-openid-connect |
| Expo: sending push notifications | https://docs.expo.dev/push-notifications/sending-notifications/ |
| Expo: local authentication (biometrics) | https://docs.expo.dev/versions/latest/sdk/local-authentication/ |
| GitHub Actions secure use | https://docs.github.com/en/actions/reference/security/secure-use |
| GitHub Actions: workflow commands (warnings, the job summary) | https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands |
| GitHub Actions: what a `pull_request` run checks out, and `pull_request_target` | https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request |
| GitHub: about rulesets (plans) | https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets |
| Claude Code: permissions | https://code.claude.com/docs/en/permissions |
| Claude Code: settings files and who they affect | https://code.claude.com/docs/en/settings |
| Claude Code: hooks | https://code.claude.com/docs/en/hooks |
| Claude Code: skills (`allowed-tools`, `hooks`, shell lines at load, where skills live) | https://code.claude.com/docs/en/skills |
| Claude Code: `disableSkillShellExecution` | https://code.claude.com/docs/en/settings-reference#disableskillshellexecution |
| Claude Code: which hook events can block | https://code.claude.com/docs/en/hooks#exit-code-2-behavior-per-event |
| Claude Code: block the action when a hook fails (`onFailure`) | https://code.claude.com/docs/en/hooks#block-the-action-when-a-hook-fails |
| Claude Agent SDK: hooks (`updatedInput` with no decision) | https://code.claude.com/docs/en/agent-sdk/hooks |
| PowerShell: about_Quoting_Rules | https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_quoting_rules |
| PowerShell: about_Error_Handling | https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_error_handling |
| Git hooks | https://git-scm.com/docs/githooks |
| gitleaks | https://github.com/gitleaks/gitleaks |
