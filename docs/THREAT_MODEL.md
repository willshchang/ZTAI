# Threat Model

**Document Type:** Security Reference  
**Author:** Will Chang, Zero Trust AI Engineer  
**Audience:** Security, identity and platform engineers  
**Last Updated:** October 2026  
**Repository:** https://github.com/willshchang/ZTAI  

---

## How to read this

Every row is one threat: where it can hit, the control that answers it,
and **how you can check the control yourself**: a test you can run, a
file you can read, or a check that runs in CI.

This file is written in M0, before any engine or app code, so most rows
are Planned. Each row is updated in the same PR that builds its control,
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

## Approvals and the app

| # | Threat | OWASP | Where | Control | Status | Check it |
|---|---|---|---|---|---|---|
| P1 | **Approver sees or decides requests they shouldn't** | n/a | `GET /inbox`, `POST /requests/{id}/actions` | Policy sets the entitled set. The engine core checks it on every decision, and the API calls the core, so the app can't skip it | Planned (M1 core, M1b API) | Named when built |
| P2 | **Approving your own request, or your own agent's**, or a request that gives you the access | ASI03 | Base policy | Refused by the rules every request type inherits. The people who may decide come from the team that owns the resource, never from the requester's role or team. The requester, the `on_behalf_of` person, the owner of a requesting agent and each subject (a person the request gives something to) are taken off that list, and off the fallback list, and every removal is listed with a reason code for the record. `mayDecide` refuses each of them by name, and refuses every agent. If nobody is left, the request goes to the tenant Owners, and if nobody is left there it is Blocked | Partial. Built: the policy functions (`engine/src/policy/base.ts`). The registry runs them around every request type and hands out no type policy, so going through the registry never skips them. A type policy's answer is checked like any other input, it can't use a base rule's name, and it gets a frozen copy of the request's `params` and its own frozen view of the facts. A type policy that throws, or whose answer throws when it is read, never grants and never escapes: the request is Blocked (`blocked_type_policy_error`) and flagged for a friction report. A fresh instance of a type policy is built for every evaluation and dropped after, so it has no memory between requests. Messages to a decider are fixed text; "not in the directory", "is an agent" and "not entitled" share one message, so an answer doesn't tell a stranger who is in the directory (the code on the record still says which). Limit: a type policy is trusted repo code, reviewed in a PR; state kept outside its instance is caught only by a tripwire (property P8 and a scan for module-level `let` and `var`), and nothing stops code from importing a type policy file and calling it directly (M1, PR 4 adds a check). A directory that fails mid-decision is not a decision: the caller gets one named error with the step that failed, and nothing is granted. Tests fail if any of the four removals is dropped, if a removal is not listed, if a role lets a requester stay on the list, or if `mayDecide` and the entitled set disagree; property tests check the same over generated directories and requests. Planned: the call from the decision path and the record of refused attempts (M1, PR 9); the real request types naming their subjects (M1, PR 4). Until PR 9 nothing calls `mayDecide` | `npm test` (`engine/test/unit/policy/`) |
| P3 | **A request's text misleads the approver**: hidden characters, fake fields, model-written text that says something other than what runs | LLM01, LLM05, ASI09 | Request card | Structured fields and safe rendering. The fingerprint is a SHA-256 over the canonical action, its parameters and the blast radius shown. Model-written text is never inside the fingerprint | Partial. Built: the fingerprint function ([ADR 0006](adr/0006-canonical-json-fingerprint-and-chain-hash.md)). Tests fail if the reason, the requester or any other field enters the hash, if the action, a parameter or a blast radius line leaves it, or if the canonical form drifts from the RFC 8785 samples. The request validator refuses unknown fields. Planned: the check on approve that the fingerprint matches what the approver saw (M1, with E1), and safe rendering of the card (M3) | `npm test` (`engine/test/unit/canonical/`, `engine/test/unit/request/`) |
| P4 | **A lost or stolen phone approves** | n/a | The app | Face ID or fingerprint before Approve. Device list with remote revoke | Planned (M3) | Named when built |
| P5 | **The same, with a cloned app session** | n/a | The app | Approvals signed by a device key kept in the phone's secure storage, checked by the server | Later | n/a |
| P6 | **Lock screen shows request details** | LLM02 | Push notifications | Contentless push ("1 request waiting"). Details load after unlock | Planned (M3) | Named when built |
| P7 | **A fake notification phishes an approver** | n/a | Push notifications | Notifications only open the app, never a sign-in link | Planned (M3) | Named when built |
| P8 | **Push-bombing an approver into a tired "yes"** | LLM10, ASI09 | Intake | Pending cap per identity: over the cap a new request is refused with a clear reason, nothing is held, and an alert for the owner is recorded. Rate limits come with the API | Planned (M1 cap, M1b rate limits, M3 alert delivery) | Named when built |
| P9 | **Approval fatigue in general** | ASI09 | Policy tiers | The routine is auto-approved by rule, so people see fewer, better requests | Planned (M1) | Named when built |
| P10 | **Never mind used to flip access on and off** | n/a | Approved summary | One undo only, short window, note required, both sides notified | Later (Mark 1.1) | n/a |
| P11 | **Forwarding to someone who shouldn't decide** | n/a | Escalate, Someone else | The list shows only entitled people, never the requester | Later (Mark 1.1) | n/a |
| P12 | **An identifier or parameter spoofed with invisible or control characters**: a right-to-left override that flips how a name reads on the card, a zero-width character that makes two different ids look the same, a line break that forges a second line, a blank id | LLM01, ASI09 | Request validator, before anything is stored or shown | `requester.id` and `on_behalf_of` must be 1 to 255 printable ASCII characters with no spaces (the OpenID Connect limit on `sub`). Inside `params`, every key and string value, at any depth, is refused if it holds a control character (Unicode Cc), an invisible formatting character (Cf) or a line or paragraph separator (Zl, Zp: U+2028, U+2029); letters of any language pass. `reason` is held to the same rule, except that a line break, a Windows line break and a tab are allowed, as free text needs them; a carriage return on its own is refused. The keys `__proto__`, `constructor` and `prototype` are refused inside `params`. Error messages name the field or path and the rule, never the value | Built for the two id fields, for `params` keys and values, and for `reason`. Tests cover six sample characters in each `params` position (right-to-left override, zero-width space, line break, tab, line separator, paragraph separator) and eight refused cases for `reason`, and the sweep in the PR 2 plan loosens each rule in turn. Gap: the no-break space and other space characters outside these categories still pass in `params` and `reason`; the id fields are not affected, they are ASCII only. Limit: Cf also holds the joiners and direction marks that Persian, Arabic, Hebrew and several Indic scripts need (U+200C to U+200F), so `params` and `reason` text in those scripts can be refused. Gap: look-alike letters (for example a Cyrillic letter that looks the same as a Latin "a") are not caught by any character rule and belong to safe rendering on the approval card (M3) | `npm test` (`engine/test/unit/request/validate.test.ts`) |

---

## Engine, record and executor

| # | Threat | OWASP | Where | Control | Status | Check it |
|---|---|---|---|---|---|---|
| E1 | **An approval reused for a different action** | ASI03 | `approvals` table | Bound to the exact action by fingerprint, single use, short expiry | Planned (M1) | Named when built |
| E2 | **Someone edits the record after the fact** | n/a | `record_chain` table | Append-only by database permission: the app's role can insert and read, never update or delete. Hash-chained, so an edit or delete breaks the chain | Planned (M1) | Named when built |
| E3 | **The chain itself is rewritten from the database** | n/a | Database | Chain head copied on a schedule to immutable storage | Later | n/a |
| E4 | **An executor with too much reach** | LLM06, ASI02 | Executor to Microsoft Graph | One scoped identity per executor. Group allowlist enforced in code, because Graph group permissions are broad | Planned (M2) | Named when built |
| E5 | **Approved and actual result don't match** | ASI08 | Executor | Read-back after execution, compared with what was approved, any difference flagged | Planned (M2) | Named when built |
| E6 | **Silent auto-approvals** | n/a | Auto-approve tier | Every one is recorded as `policy:<rule>@<commit>` and announced. Revoke has no time window | Planned (M1 record, M3 feed) | Named when built |
| E7 | **Agent impersonation** | ASI03 | `POST /requests` | Each agent signs in with its own Entra app identity. Unknown requesters are blocked: a requester is looked up in the directory under the kind it claims (person or agent) and no other, by exact id with no lowercasing or trimming. An agent with no owner, or with an owner the directory doesn't know, is blocked, and so is an agent asking for a type outside its own allowed list | Partial. Built in the policy core: the unknown requester, no owner and allowed types checks, with tests that fail if any is dropped, if a requester is looked up under the wrong kind, or if ids are compared loosely. Not wired in yet: intake calls policy from M1, PR 8. Planned: sign-in (M1b), the agent's own identity (M2). From M1b the id is the token's `tid` plus `oid` | `npm test` (`engine/test/unit/policy/`, `engine/test/unit/directory/`) |
| E8 | **A model decides** instead of the policy, or free text steers it | LLM01, LLM06, ASI01 | Policy | Policy as code sets the tier and who may approve. A model never approves or routes, and may only make a request stricter or narrower. Policy is a pure function of structured fields and directory facts: the reason and any other free text are left out of its input, and it has no clock, network or model. Outcomes combine by "strictest wins", so Blocked always wins. If the kill switch state is paused, missing or unreadable, nothing is auto-approved | Partial. Built: the policy input is picked field by field with no `reason` (a test fails if the reason, or any extra field, reaches a type policy; a property test changes only the reason and expects the identical outcome). Read once: each field of a request is read a single time into a frozen copy, the type policy is picked from that copy's type, and the rules see only the copy, so the type that picks the policy can't differ from the type the rules check. The same holds for a decider, the engine state, each directory answer and each type policy answer: what was checked is what is used. A getter is refused and never called, no method of the request is called, and `params` is copied through canonical JSON, which refuses what it can't write one way only and converts nothing ([ADR 0006](adr/0006-canonical-json-fingerprint-and-chain-hash.md)). A request whose requester, type, action, `on_behalf_of` or `params` is not the shape the validator produces is Blocked (`blocked_invalid_request`) before any rule or lookup (policy checks the fields it reads; the validator's other rules, such as unknown fields and hidden characters, are the validator's); tests fail if a getter or a `toJSON` method runs, if a `Date`, `undefined`, a float or a non-plain object is let through or converted, or if a request whose type answers differently on a second read gets any outcome but the one for its first answer (the bug the second review of PR 7 found: an agent checked against one type and judged by the policy of another). What the requester is told is a fixed, general notice per rule, never the rule's detail: tests fail if a notice holds an id, a parameter or the reason, or if it tells an unknown requester that it is unknown. A source scan fails on a clock, a random number, a network call, a dynamic import, an outside import or a module-level `let` or `var` under `engine/src/policy` and `engine/src/directory`; the one value import it allows from outside is `canonical/canonical.ts`, which it scans too and which must import nothing. Lint rules scoped to the same two folders (`no-restricted-globals` and friends in `eslint.config.mjs`) fail on the use of `process`, `Date`, `fetch`, timers, `Math.random`, `eval`, a dynamic import, an `async` function, `console`, `Intl`, `Promise`, `.constructor`, `import.meta`, `Temporal` or `AbortSignal`, including through an alias; a test runs them on sample code. The scan and property P8 (the same request gets the same answer after any other requests) are tripwires, not proof. Type policies are trusted, reviewed code. The purity checks catch mistakes, not a determined author. Untrusted type policies would need a sandbox. Limit: the traps of a request built as a Proxy still run when its fields are looked at; they can't change the outcome after the read, because no field of the request is read twice and nothing reads the original `params` once the one copy is made, and a trap that throws is refused like any other bad shape. The engine only ever builds requests with the validator, which returns plain copies. Tests fail if `combine` lets anything beat Blocked or reads a missing paused state as "not paused". Limit: `params` holds strings the requester chose; a type policy may only compare them exactly against an allowlist (M1, PR 4). Planned: nothing in M1 calls a model, so "a model may only make a request stricter" has nothing to test until a model is added | `npm test` (`engine/test/unit/policy/`) |
| E9 | **A spoofed request from another system** | n/a | Inbound webhooks | Signed webhooks with a replay window | Later (with Slack) | n/a |
| E10 | **Misuse of the kill switch**: someone outside Owner and Security flips it; a stolen Owner or Security session resumes auto-approvals in the middle of an incident, or pauses them to flood approvers; an agent flips it; a change goes unnoticed | ASI03 | `POST /admin/kill-switch` and the core function behind it | The role check is in the engine core, default deny: only a person with the Owner or Security role, never an agent. A reason is required. Every change and every refused attempt goes on the record. Pausing is the strict direction: paused, a request the policy would auto-approve goes to a person. A stolen session of an entitled person is not stopped by this row; strong sign-in (B8) and the alert are the answer | Planned (M1 core, M1b route, M3 alert) | Named when built |
| E11 | **Friction reports misused**: flooding the record, or text written to steer a person or a model that reads it later | LLM01, LLM10, ASI06 | Friction reports ([ADR 0007](adr/0007-friction-reports.md)) | Structured fields, a size cap and a cap per identity. Known reporters only. The text is never read by policy and never part of a fingerprint. Filing never grants, and the request takes the stricter outcome. Policy raises a friction flag only for a known requester and only for a fault on the engine's side (an unknown type, a missing fact, no eligible decider, a type policy that threw or gave an answer that can't be read). A request from an unknown requester, or one that is not the validator's shape, is Blocked with no flag, so nobody can fill the record with reports by sending bad requests | Partial. Built: the "no flag" rule in the policy core, with tests that fail if an unknown requester or an invalid request raises a flag. Planned (M1, PR 11): filing, the caps and the known-reporter check | `npm test` (`engine/test/unit/policy/`) |
| E12 | **Two keys with the same name in a request body**: a proxy, a log or a reviewer reads one value and the engine acts on the other. `JSON.parse` keeps the last one without a word, so the engine core never sees the duplicate | n/a | `POST /requests` and every other route that reads a JSON body | The API refuses a body with a duplicate key at any depth, before anything else reads it. It has to be done where the raw text is read; canonical JSON works on values and can't see it | Planned (M1b). A must-have for the M1b plan, see [the M1 plan](plans/2026-10-04-m1-engine-core.md#must-haves-for-the-m1b-plan) | Named when built |
| E13 | **A requester claims to act for someone else**: a person names another person in `on_behalf_of` to borrow their standing or to put their name on the request; an agent names someone other than its owner; an agent leans on its owner's access | ASI03 | Base policy | No delegation in Mark 1. A person's request with `on_behalf_of` set is Blocked, even when it names the requester. An agent may set `on_behalf_of` only to its own owner; anything else is Blocked, and so is a name the directory doesn't know. `on_behalf_of` grants nothing: an agent's allowed types and pending cap come from its own directory entry only. The named person can never decide the request. E7 covers proving who the caller is; this row covers what a proven caller claims about a third party. P12 covers the characters in the field | Partial. Built in the policy core, with tests that fail if a person may set the field, if an agent may name anyone but its owner, or if an owner's standing lifts an agent's limits. Not wired in yet: intake calls policy from M1, PR 8. Delegation for people is a later feature and will need its own design | `npm test` (`engine/test/unit/policy/base.test.ts`) |

---

## Build pipeline

| # | Threat | OWASP | Where | Control | Status | Check it |
|---|---|---|---|---|---|---|
| B1 | **A secret is committed** | LLM02 | Git | `.env*`, keys and `.npmrc` are gitignored. gitleaks runs as a pre-commit hook and as a CI job | Built: `.gitignore`, and the pre-commit hook, with a test that fails if it stops refusing a leak or a missing gitleaks; the test runs in CI. The hook only runs in a clone where `core.hooksPath` is set (Manual). Partial: the CI `secrets` job, which scans the full history on every pull request and push to `main`, with gitleaks pinned by version and SHA-256. No test fails if the job or its hash check is removed; the workflow test that B5 waits for covers it | `node --test .githooks/git-hooks.test.mjs`, and the `secrets` job in `.github/workflows/ci.yml` |
| B2 | **A direct push to `main`**, or a commit made on local `main` by mistake, skips review and CI | n/a | Git | Pre-push hook on the laptop, a matching Claude Code deny rule. A pre-commit check refuses a commit while `HEAD` is on `main`, so a stray commit is stopped before there is anything to push; it refuses too if the branch can't be read, and lets a detached `HEAD` through. The hooks only run in a clone where `core.hooksPath` is set, and the free GitHub plan has no ruleset to back them up | Built: the pre-push hook, with a test that fails if it stops refusing `main`, and the pre-commit branch check, with tests that fail if a commit on `main` is let through, if an unreadable branch is let through, or if a near miss such as `main-backup` is refused. Both are in the mutation sweep (`engine/sweep/mutations.ts`, entries K1 to K6). The tests run in CI. Manual: `git config core.hooksPath .githooks` in each clone, checked with `git config --get core.hooksPath`. The Claude Code deny rules are also in place; they match command text and are not a security boundary | `node --test .githooks/git-hooks.test.mjs` |
| B3 | **Secrets reach Claude's context** | LLM02 | Claude Code | Read and Edit deny rules on `.env*` and key files (`*.pem`, `*.key`, `*.pfx`, `*.p12`). Claude gets safe views instead (names only, redacted values) | Partial: the rules are in place, but no test fails if a Read rule is removed. They cover Claude's file tools and the file commands it recognises in a shell, not a script that opens the file itself | `.claude/settings.json` |
| B4 | **Claude edits a file it must never touch**: `.env*`, lock files, `.git/` | ASI02 | Claude Code | `protect-paths` hook on Edit and Write, default deny on input it can't read, with its own test file. Shell commands are out of its reach, so `npm install` still updates a lock file, which is the intent | Built. A second test fails if the hook stops being registered in `.claude/settings.json`. Both tests run in CI | `node --test .claude/hooks/protect-paths.test.mjs`, `node --test .claude/hooks/hook-registration.test.mjs` |
| B5 | **Supply chain** | LLM03, ASI04 | Dependencies and CI | Lock file and `npm ci`. Actions pinned to commit SHAs, `contents: read` token, no credentials left after checkout, job timeouts. Dependabot weekly | Partial: every control is in place in the workflow and the Dependabot config, and CI installs with `npm ci`. No test fails if an action pin is swapped for a tag, `contents: read` is removed or a timeout is dropped; a workflow test is a follow-up PR. gitleaks in CI is pinned by hand (version and SHA-256), outside Dependabot's reach. Manual: Dependabot alerts and security updates are a repo setting | `.github/workflows/ci.yml`, `.github/dependabot.yml` |
| B6 | **Self-review**: the session that wrote the code approves it | n/a | Review | Review runs in a fresh session or a read-only reviewer subagent that reports only. The owner merges. CI is the non-AI backstop | Manual | [B9](ReQ_Proposal.md#b9-how-we-build-it-ai-native-sdlc-and-cicd) |
| B7 | **A PR is merged while CI is red** | n/a | GitHub | The owner's rule. Rulesets that block it need GitHub Pro, planned once anyone else joins | Gap | n/a |
| B8 | **Owner account takeover** | n/a | GitHub | Passkey or 2FA. Short-lived, narrowly scoped tokens | Manual | GitHub account settings |
| B9 | **A deploy from a branch other than `main`**, or with a stored cloud secret | n/a | GitHub Actions to Azure | OIDC with a federated credential scoped to the `main` branch, so Azure refuses tokens from any other branch. No stored cloud secrets | Planned (M4) | Named when built |
| B10 | **The verifier changes what it checks**: a subagent told to be read-only still inherits the project's allow rules (`git add`, `commit`, `switch`) and has a shell | ASI02, ASI03 | Claude Code | No Edit or Write tool. A `verifier-commands` hook in the agent's own frontmatter, on Bash and PowerShell, default deny: only the test commands and `git status`, `diff` and `log` pass, written plainly (no quotes, pipes, redirects, chaining or variables). Git options that write a file, run a program or read outside the repo are refused, and so are env and key file names | Partial: the hook and its tests are in place. Fired live on Bash on 2026-10-04; PowerShell not yet exercised. A second test fails if the hook stops being registered in the agent's frontmatter. Both tests run in CI | `node --test .claude/hooks/verifier-commands.test.mjs`, `node --test .claude/hooks/hook-registration.test.mjs` |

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
| NIST SP 800-207 Zero Trust Architecture | https://csrc.nist.gov/pubs/sp/800/207/final |
| PostgreSQL: privileges | https://www.postgresql.org/docs/current/ddl-priv.html |
| PostgreSQL: GRANT (column privileges) | https://www.postgresql.org/docs/current/sql-grant.html |
| RFC 8785: JSON Canonicalization Scheme | https://www.rfc-editor.org/rfc/rfc8785 |
| Azure: immutable blob storage | https://learn.microsoft.com/en-us/azure/storage/blobs/immutable-storage-overview |
| Azure: connect GitHub Actions with OpenID Connect | https://learn.microsoft.com/en-us/azure/developer/github/connect-from-azure-openid-connect |
| Expo: sending push notifications | https://docs.expo.dev/push-notifications/sending-notifications/ |
| Expo: local authentication (biometrics) | https://docs.expo.dev/versions/latest/sdk/local-authentication/ |
| GitHub Actions secure use | https://docs.github.com/en/actions/reference/security/secure-use |
| GitHub: about rulesets (plans) | https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets |
| Claude Code: permissions | https://code.claude.com/docs/en/permissions |
| Claude Code: hooks | https://code.claude.com/docs/en/hooks |
| Git hooks | https://git-scm.com/docs/githooks |
| gitleaks | https://github.com/gitleaks/gitleaks |
