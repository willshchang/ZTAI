# ZTAI Engine and ReQ: Product Proposal

**Document Type:** Product Proposal (living document)  
**Author:** Will Chang, Zero Trust AI Engineer  
**Audience:** Will (owner), future collaborators  
**Last Updated:** November 7, 2026  
**Status:** **Mark 1.** Scope agreed for the first build. Earlier drafts (v0.1 to v0.3, renamed from iApprove) are Mark 0. Build method follows Anthropic's AI-native SDLC playbook (B9). Since Oct 3 the product core is the **ZTAI engine**; ReQ is its first app (A1, A10).

**How to read this:** Part A is the product: the ZTAI engine, and what ReQ is and how it should feel. Part B is the Mark 1 build spec: exactly what gets built first, and how. Part C is everything designed for later. If Part B doesn't list it, Mark 1 doesn't build it.

---

# Part A: The product

## A1. Summary

**ZTAI: a Zero Trust engine for the AI era.** Every action, by a person or an
agent, gets a verified identity, a policy decision, and a record. That is the
core: an AI-native Zero Trust engine any business can run its actions
through. **ReQ is the first app built on it**, the proof that it works: the
place a person decides when the policy says "this needs a person". Companies
can call the engine directly or adopt ReQ as it is (A10).

**ReQ: approve anything, anywhere, for anyone, securely.**

**The approval layer for an AI-native SDLC.** In an AI-native software
lifecycle, agents do the work and people stay accountable for the judgment
calls. Anthropic's playbook puts it as "the agent may act up to the production
gate and cannot pass it." ReQ is where a person decides at that gate: routed by
policy, decided from a phone, bound to the exact action, and kept on one
record. The same engine serves every other approval a company has (A9).

ReQ is an approval engine with a very simple app on top. Any system or
agent sends it a request. A policy decides who may approve it and how. The
right approver decides from their phone in seconds. Every decision, human or
automatic, lands in one tamper-evident record that answers the question every
company eventually asks: *"Who approved this, and why?"*

It is built AI and agent native from day one: agents are first-class
requesters with their own identity, and they ask for permission the same way
people do. People are needed only for human decisions; agents run the
repetitive process.

## A2. The problem

Approvals are the checkpoint where work stops moving.

| What goes wrong | What it costs |
|---|---|
| The request is buried in a ticket queue or an inbox | Work waits days for a decision that takes seconds |
| It goes to the wrong person, or to someone with too much reach | Wrong approvals, or one person seeing requests they shouldn't |
| The approver is away from their laptop | The decision waits for a desk |
| Each system has its own approval screen | Approvers juggle five inboxes; nobody sees the whole picture |
| There is no single record | After an incident, "who approved this?" takes days to answer |
| Agents now act on their own | They need permission too, and often today that means a terminal prompt or nothing |

Large companies patch this inside each system. Startups usually have nothing:
approvals happen in Slack threads and DMs, and the record is whatever someone
remembers.

## A3. Who it's for

| Person or system | What they need |
|---|---|
| **Requester (person)** | Ask once, from wherever they work, and know where it stands |
| **Requester (agent)** | Ask for permission for one specific action, wait, and get a clear answer it can act on |
| **Approver** | See only the requests they are entitled to decide, with enough context to decide fast, from their phone |
| **Escalation teams** (GRC, IT, Security, Finance) | Receive the hard cases with full history attached |
| **Auditor** | Find any decision and see who decided, under which rule, based on what |
| **Admin** | Define request types, policies and approver groups as code, reviewed like code |

## A4. Principles

1. **The decision is the policy, not a model's opinion.** Policy, written as
   code, sets the tier and who may approve. An auto-approval is the policy's
   decision and is recorded as the rule and its version. A model may read
   messy text, write summaries and suggest, but it never approves, never
   routes, and may only make a request stricter or narrower.
2. **Least privilege for approvers.** A finance manager sees finance requests
   and nothing else. Nobody approves their own request, and an agent's owner
   can't approve that agent's request.
3. **Agents are first-class requesters.** Each agent has its own identity, asks
   for one specific action, and its approval is bound to that exact action.
4. **Nothing is silent.** Every decision is recorded, including automatic ones,
   and every auto-approval is visible to a person who can overrule it.
5. **Humans for human decisions only.** Judgment calls, exceptions, escalations
   and policy changes stay human. Agents gather context, chase reminders and
   carry out what was approved.
6. **Works with whatever you have.** Entra ID, Okta or Google Workspace for
   sign-in, or built-in accounts for a team with no identity provider.
   (Mark 1: Entra only.)
7. **Standards over invention.** OpenID Connect for sign-in, CIBA (Client
   Initiated Backchannel Authentication) for agent approval flows, SCIM for
   users and groups, OpenTelemetry for traces. (Mark 1: OpenID Connect and
   OpenTelemetry.)
8. **Simple app, smart core.** One screen, one job. The intelligence lives in
   the engine.

## A5. How it works

How one request is approved. Dotted lines are a write to the decision record,
or the answer going back to the source. Only some are drawn: every step lands
on the record (step 6), and a decline, block or timeout also goes back to the
source as its answer (A7). A Revoke's opposite action runs through the executor
(B2), which isn't drawn either. The engine's other parts (the hook gate,
Canonical, Fingerprint and Directory) and the kill switch are left out; B7 and
the M1 plan in `docs/plans/` cover them.

```mermaid
%%{init: {"flowchart": {"htmlLabels": false}}}%%
flowchart LR
    src["Source<br/>person, ticket<br/>or an agent"]
    intake["Intake<br/>one request shape"]
    policy{"Policy<br/>sets the tier"}
    auto["Auto-approve<br/>rule and version<br/>recorded"]
    human["Manager approval<br/>or Escalation"]
    blocked["Blocked<br/>Security alerted"]
    app(("Approver<br/>on the app"))
    exec["Executor<br/>scoped identity"]
    record[("Decision record<br/>hash-chained")]

    src --> intake
    intake --> policy
    policy -->|"auto"| auto
    policy -->|"needs a person"| human
    policy -->|"never"| blocked
    human --> app
    auto -->|"announced"| app
    auto --> exec
    app -->|"approve"| exec
    app -->|"Revoke: back to a person"| human
    exec -.->|"the answer"| src
    exec -.->|"result"| record
    blocked -.->|"recorded"| record
    app -.->|"every action"| record
```

1. **Source.** A person, a ticket system or an agent sends a request.
2. **Intake.** The request is turned into one shape: who is asking (person or
   agent, and on behalf of whom), the action, its exact parameters, and why.
3. **Policy.** Code sets the tier and the people entitled to decide.
4. **Decide.** Auto-approvals run at once and are announced. Everything else
   goes only to the entitled approvers, who act in the app (A6). A Revoke
   sends the request back to a person.
5. **Execute.** The engine's executor, with its own scoped identity, makes the
   change (for example adding a user to a group) or hands the decision back to
   the source. The agent that asked never holds credentials for the resource
   (ADR 0008).
6. **Record.** Every step lands in the decision record.

### Tiers (canonical names)

| Tier | What happens |
|---|---|
| **Auto-approve** | The policy approves by rule. The executor carries it out. Announced, and a person can Revoke it at any time |
| **Manager approval** | Routed to the requester's manager |
| **Escalation** | Routed to an owning team (IT, Security, GRC, Finance, the app owner). Elevated access is time-bound |
| **Blocked** | The policy says never. Nothing is granted and Security is alerted. For requests that look like abuse or a breach |

**Kill switch** is separate from the tiers: it is a person acting in an
emergency. Security (or the owner) can pause all auto-approvals, or freeze one
identity, person or agent, which stops everything it has waiting. Like a remote
lock in MDM, for approvals.

## A6. The app

One job: decide quickly and correctly, from anywhere. **One view shows
everything needed, and the approver can act at once.**

**The request card** fits above the action bar on the smallest supported
phone, with no scrolling. In priority order:

1. The action in one line: verb, target, resource ("Add Maya Chen to HubSpot Users")
2. Who is asking: the person, or the agent and its owner; on behalf of whom
3. Blast radius: up to 3 bullets on what it gives, how long it lasts, whether it can be undone
4. Tier and the rule that set it
5. Reason, shortened
6. Risk flags
7. Time left before it expires

History, peer access, the agent's run and the full summary sit one tap away
under **Details**.

**Action bar**, always visible at the bottom, four actions, one tap each.
Approve and Decline are the larger buttons.

| Action | What it does |
|---|---|
| **Approve** | Face ID or fingerprint, then grants exactly what was shown. The record stores a fingerprint of it |
| **Decline** | Denies, with an optional note back to the requester |
| **Circle back** | Parks it with a reminder. Stays visible as waiting, never lost |
| **Escalate** | A short list set by policy: the teams that may take this type, with the most likely one first. *Someone else* (pick a person from the directory, only people the policy entitles) arrives in Mark 1.1 |

**Approved summary** (Mark 1.1). After a decision the request shows what was
approved and what it actually gave, plus **Never mind**:

- Either end can use it: the approver (changed their mind) or the requester
  (doesn't need it anymore).
- A window per request type, 24 or 48 hours; then the button disappears and
  reversing it is a new request through policy.
- One undo only, a short note required, both sides notified, recorded.
- Not shown for actions that can't be reversed (an email sent, an expense
  paid); the card says so before approval.

**Auto-approved feed.** Every auto-approval is announced: what, for whom, under
which rule. Each has **Revoke and send to a person**, with no time window,
because a person must always be able to overrule the policy. Only people
entitled to decide that type can use it.

**Notifications** carry no details ("1 request waiting") so nothing shows on a
lock screen, and they open the app, never a sign-in link.

## A7. Agents as requesters

- **Identity:** every agent has its own identity and a named human owner.
- **One action per request:** one specific action with exact parameters, not
  a broad permission.
- **Approval is bound to the action:** it covers exactly what was shown,
  expires quickly, and can be used once.
- **Decline is data:** a decline, block or timeout goes back to the agent as
  a clear answer it can report, never a silent stop.
- **Standards:** the agent approval flow is the same pattern Auth0 uses for AI
  agents (CIBA), so ReQ can sit beside an identity provider rather than
  replace it (Part C).

The lab's agents are ReQ's first agent customers: their terminal `y/N` prompt
becomes a request on the phone.

## A8. How we'll know it works

| Measure | Why it matters |
|---|---|
| Median time from request to decision | The core promise: things stop waiting |
| Share of requests auto-approved | Fewer, better requests reach people |
| Share of auto-approvals revoked | If high, the policy is too loose |
| Requests waiting more than a day | Nothing gets buried |
| Time to answer "who approved this?" | Seconds, not days |
| Approver load per person | Least privilege keeps it fair |
| Wait time per approval gate | The playbook's own measure for gates (A9); the number ReQ exists to shrink |

## A9. The approval layer for an AI-native SDLC

Anthropic's AI-native SDLC playbook turns the lifecycle into a loop: agents
plan, build, test, review and watch production, and every stage commits an
artifact the next one reads. People stay "accountable for every decision that
requires judgment." Many of those decisions already live in Git: accepting an
`intent.md` or `spec.md` is a merge, and approving a PR is branch protection.
ReQ does not replace those. It serves the gates that sit outside Git or need
a named person wherever they are:

| Playbook gate | How the playbook shows it | What ReQ adds |
|---|---|---|
| Release authorization and other approval hooks (Deploy) | A hook runs before the agent acts and returns allow, ask or block; the example production gate checks for a release authorization before a deploy | The hook asks ReQ. Policy picks the named approver, they decide on their phone, the approval is bound to that exact command and used once, and the decision is on the record |
| Environment tiers (Deploy) | Dev: the agent deploys freely. Production: the agent prepares, a release manager authorizes | Tiers become policy: dev auto-approves, production goes to the release manager, a frozen service is Blocked |
| Acting on production signals (Maintain) | At 3 sigma the agent may act only through pre-approved routes, such as a rollback runbook | A pre-approved runbook is an Auto-approve rule: it runs, it's announced, a person can Revoke it. Anything outside the rule goes to a person |
| Triage of agent findings (Maintain) | The service owner or on-call triages: fix now, schedule, or dismiss, routing product-facing findings to the product owner | The four actions map one to one: fix now is Approve, schedule is Circle back, dismiss is Decline, route to the product owner is Escalate |
| Higher-risk plans (Build) | Routine plans approved by the engineer; riskier ones go to a tech lead or architect | Risk class in policy routes the plan approval to the right person |
| Separation of duties (Deploy) | "The agent that wrote the code has no way to approve it" | A base rule in every ReQ policy: no self-approval, and an agent's owner can't approve that agent's request |
| Audit (all stages) | The committed artifacts and PR history are the audit trail | One record for the decisions made outside Git, linked to the commit or PR they cover |

Where the playbook leaves the approver at the terminal or checking a
variable, ReQ adds routing, a phone, and one record across every gate and
every system. First step: an SDLC gate request type driven by a Claude Code
hook, dogfooded on ReQ's own repo (C1, C3).

## A10. The ZTAI engine and ReQ

The ZTAI engine is the Zero Trust core; ReQ is one app on top of it. The split
follows the Zero Trust standard itself. NIST SP 800-207 describes three
logical parts, and ours map onto them:

| NIST SP 800-207 part | NIST's definition | In ZTAI |
|---|---|---|
| Policy Engine | "responsible for the ultimate decision to grant access to a resource for a given subject" | The engine's policy as code: tier, who may approve, Blocked |
| Policy Administrator | "responsible for establishing and/or shutting down the communication path between a subject and a resource" | The engine's lifecycle: approvals, expiry, Revoke, the kill switch |
| Policy Enforcement Point | "responsible for enabling, monitoring, and eventually terminating connections between a subject and an enterprise resource" | The engine's scoped executors, the only holders of credentials for the resource (ADR 0008). An agent's own hooks and tool allowlists are a second layer, not the enforcement point |

The subject can be a person or an agent, and every request is checked on its
own, which is NIST's per-session tenet applied to each action.

**How a business would use the engine:**

| Way in | What it is | When |
|---|---|---|
| ZTAI API | The engine's REST API: send a request, get a decision | Mark 1 |
| ReQ app | The ready-made approval app on top of the API | Mark 1 |
| Hooks | A Claude Code hook (or any agent's pre-action check) asks the engine before acting | Mark 1.3 |
| CLI | A `ztai` command-line tool for developers and coding agents that have a shell | Later |
| MCP server | Agents without a shell reach the engine as a tool ("request approval") | Later |
| SDK | A small client library wrapping the API | Later |
| Self-hosted | Run the engine in the customer's own cloud | Later |

Both the CLI and the MCP server sit on top of the API, which comes first. Coding
agents with a shell do better with a CLI (almost no context cost); agents
without one need MCP (see the AI and Agents KB, MCP vs CLI).

Mark 1's scope doesn't change: the engine is simply named and kept separate
from the app from day one (B7).

---

# Part B: Mark 1 build spec

## B1. Scope

**Goal:** a working slice, demoable in a few nights, built to the same
standard as production.

| In Mark 1 | Not in Mark 1 |
|---|---|
| Request types: **Access** (2 to 3 allowlisted Entra groups in the lab tenant, one standard, one sensitive) and **Agent permission** (the JML agent) | Entra admin roles, other apps, other request types |
| Tiers: Auto-approve, Escalation, Blocked. Kill switch: pause all auto-approvals | Manager approval (needs manager data), freeze one identity |
| The app: request card, all four actions (Escalate to policy teams), auto-approved feed with Revoke, Face ID before Approve | Never mind, Someone else, device-key signing |
| Blast radius before (code-built list) and after (group membership read back) | Read-back beyond group membership |
| Inbound: the ReQ API, called by the JML agent and a mock ticket script | Slack, ServiceNow, Jira, webhooks from third parties |
| Sign-in: Entra (OpenID Connect) for people; each agent its own Entra app identity | Okta, Google, built-in accounts, CIBA |
| Executor: Microsoft Graph, add or remove a member, allowlisted groups only | Any other executor |
| Decision record with hash chain, append-only by database permission | Anchoring the chain outside the database |
| CI with tests, mutation sweeps and secret scanning; deploy to Azure from main | Multi-tenant, public release |

**The Loom (3 minutes, 4 beats):**
1. A request comes in from the mock ticket and is auto-approved; it shows up
   in the feed.
2. The JML agent asks to add someone to the sensitive group; the phone gets
   it, Face ID, Approve; Graph runs it; the card shows what it actually gave.
3. Revoke on the earlier auto-approval sends it back to a person.
4. "Who approved this?" answered from the record in seconds.

**Milestones:** M0 repo, CI and threat model; M1 engine core: policy,
lifecycle and record; M1b the API and sign-in (B4); M2 executor and agent;
M3 app; M4 deploy to Azure and the Loom. If M4 slips, the demo runs over the
tailnet (B7) and deploy follows.

## B2. Request lifecycle

The database only allows these transitions; anything else is refused.

```mermaid
stateDiagram-v2
    [*] --> received
    received --> pending: needs a person
    received --> auto_approved: policy auto
    received --> blocked: policy never
    pending --> pending: Escalate or Circle back
    pending --> approved: Approve
    pending --> declined: Decline
    pending --> expired: time ran out
    approved --> expired: approval not used in time
    approved --> executing
    auto_approved --> executing
    executing --> executed
    executing --> failed: retries used up
    executed --> revoking: Revoke (auto-approvals)
    revoking --> reverted: undone
    revoking --> revoke_failed: retries used up
    revoke_failed --> revoking: try again
    reverted --> pending: sent to a person
    blocked --> [*]
    declined --> [*]
    expired --> [*]
    failed --> [*]
```

- **Expiry:** each request type sets how long a request may wait; agent
  approvals expire within minutes of being granted if not used. An approval
  not used before it expires moves the request from `approved` to `expired`.
- **Execution:** an outbox table hands approved work to the executor. Every
  execution is idempotent (safe to repeat), retried a few times with backoff,
  and lands as `executed` or a visible `failed` with the reason. Failed is
  never silent; it notifies the approver.
- **Revoke** (auto-approvals only in Mark 1) runs the opposite action
  (remove the member) through the same executor and sends the request back
  to a person (`revoking`, `reverted`, then `pending`): the same request, not
  a new one. If the opposite action's retries are used up, the request is
  `revoke_failed`, never shown as `reverted`; another try goes back to
  `revoking`, and a failed undo files a friction report and raises a security
  alert (M2). The database holds "auto-approvals only" by path: the move
  into `executing` records whether it came from `auto_approved` or
  `approved`, and a move into `revoking` is refused unless it came from
  `auto_approved`, so a request that went through `approved`, even after a
  revert, can't be revoked (ADR 0013). That a decision or a policy result
  stands behind those moves is checked from intake (M1-8) and decisions
  (M1-9).
- **New requests** always start as `received`; the database refuses any
  other starting state. What was asked (type, action, parameters, requester,
  on behalf of) can't be changed after it is stored.
- **Friction reports.** When an agent or the engine itself can't go on
  correctly (an unknown request type, a missing fact, rules that disagree),
  it files a structured "I'm stuck" report instead of guessing: what it was
  given, what it needed, what it got, and what it did instead. The report is
  recorded like any other event, filing one never grants anything, and the
  request takes the stricter outcome. The shape is close to an eval case, so
  a report can become a permanent eval later (B9, ADR 0007).

## B3. Data model

Every table carries `tenant_id` from day one, even though Mark 1 is
single-tenant. The one exception is `request_transitions`: it holds B2,
which is the same for every tenant.

| Table | Holds |
|---|---|
| `requests` | Type, action, canonical parameters, requester, on behalf of, reason, state, which path led to its execution (policy or person), tier, rule and policy version, expiry |
| `decisions` | Each human or policy action: who, which action (approve, decline, escalate, circle back, revoke), note, time |
| `approvals` | Fingerprint of what was approved, expires at, used at (single use) |
| `executions` | The outbox: what to run, attempts, result, read-back after |
| `record_chain` | The append-only, hash-chained decision record (B6) |
| `agents` | Agent identity, owner, allowed request types, pending cap |
| `devices` | Registered phones per approver, push token, last seen, revoked |
| `request_transitions` | The allowed lifecycle moves (B2). The engine can read it, never change it |
| `kill_switch` | Whether auto-approvals are paused, who changed it last, when and why |
| `friction_reports` | Each "I'm stuck" report from an agent or the engine (B2) |

## B4. API contract

| Call | Who | Notes |
|---|---|---|
| `POST /requests` | People (via the mock ticket script) and agents | Canonical JSON: type, action, params, on behalf of, reason. `Idempotency-Key` header required, so a retry never creates a second request. A key belongs to its requester; the same key with different content is refused. Returns the id and state |
| `GET /requests/{id}` | The requester | Agents poll for their answer in Mark 1 |
| `GET /inbox` | Approvers | Only requests this person is entitled to decide |
| `POST /requests/{id}/actions` | Approvers | Approve, Decline, Circle back, Escalate, Revoke. Approve carries the fingerprint the app showed; the server checks it matches |
| `POST /admin/kill-switch` | Owner and Security | Pauses or resumes all auto-approvals |

- **Authentication:** people with Entra (OpenID Connect); each agent with its
  own Entra app identity. No shared keys, no API keys in the app.
- **The fingerprint** is a SHA-256 over the canonical action, its parameters
  and the blast radius shown. It never covers model-written text, so a
  prompt injection can't change what gets approved.
- **Limits:** a pending cap per identity, as a starting guideline: each agent
  1 pending request at a time, a person a few, admins more. Over the cap, the
  request is refused with a clear reason and the owner alerted. Nothing is
  held or queued.
- **Outage alert.** When the engine can't decide at all because the
  directory or the database is down, someone is paged now. This is its own
  urgent channel, separate from friction reports, which are "fix later".
  One alert per outage, not one per request. The requester sees only
  "temporarily unavailable, try again" and a reference id, and nothing is
  stored. One channel for both: the directory side is built in M1b with the
  Entra adapter, the database side with the first PR that writes to the
  database.

## B5. Policy

- Plain TypeScript in the repo for Mark 1, one file per request type. A
  policy language (OPA or Cedar) is evaluated once the rules outgrow plain
  code.
- Every policy change is a PR. The record stores the git commit of the policy
  that decided, so an auto-approval reads as `policy:<rule>@<commit>`.
- Rules every type inherits: no self-approval, no approving your own agent,
  Blocked always wins, unknown requesters are blocked, pending caps apply.
- Who may decide comes from the team that owns the resource, never from the
  requester's role or team. The requester, the "on behalf of" person, the
  owner of a requesting agent and the person a request gives access to are
  taken off that list, and each removal is recorded with its reason.
- If nobody on the owning team is left, the request escalates to the type's
  fallback decider (Mark 1: the people who hold the tenant Owner role), with
  the same people taken off. If nobody is left there either, it is Blocked.
  This holds for an auto-approval too, so there is always a person who can
  revoke it.
- No delegation in Mark 1. A person can't send a request on behalf of
  someone else. An agent may name only its own owner, and that grants
  nothing: an agent's allowed types and pending cap are its own.
- Asking for someone else is never auto-approved in Mark 1, for a person
  or an agent. An Access request where the person being added is not the
  requester goes to the group's owning team, even for a standard group.
- An Agent permission request is decided by the Security team and is
  never auto-approved in Mark 1. An agent can't target a person who holds
  the tenant Owner role: that request is Blocked and flagged.
- The blast radius list comes from policy, with the decision: one to
  three fixed lines (what it gives, how long it lasts, whether it can be
  undone). The caller never writes it.
- A request type may raise a friction flag only on a Blocked answer, and
  only a flag it declares. A person's bad input never raises one.
- Only the registry imports a request type's file, so no code reaches a
  type without the inherited rules around it.
- Each rule ships with tests and a mutation sweep.

## B6. Decision record

| Field | Why |
|---|---|
| Request (type, action, parameters, source, requester and whether person or agent) | What was asked |
| Policy rule and commit that set the tier | Why it went where it went |
| Who was entitled to decide | Proves least privilege |
| Decision, decider (person, or the policy rule for auto), time, note | Who decided what |
| Fingerprint of exactly what the decider saw, including the blast radius before | What the decision was based on |
| Execution result and blast radius after (read back), with any difference flagged | What actually changed |
| Revokes, escalations and circle backs, each with who, when and the note | The full story, not just the first answer |

Records are append-only and **hash-chained**: each record includes a
fingerprint of the previous one, so a quietly edited or deleted record breaks
the chain. The app's database role can only insert and read the record table,
never update or delete. Exportable for audits.

## B7. Architecture

| Part | Mark 1 choice | Why |
|---|---|---|
| Mobile app | Expo (React Native), development build via EAS | One codebase for iOS and Android; push notifications |
| ZTAI engine and API | TypeScript service in its own package; the ReQ app is just one client of its API | Reuses the lab's agent engine patterns; keeps the engine reusable by other apps and agents |
| Repo layout | One private repo, ZTAI: `engine/` (policy, lifecycle, record, executors, API) and `apps/req/` (the Expo app) | One place to build, two clear boundaries |
| Database | Postgres: local in Docker while building, Azure-hosted at deploy (option and cost picked then) | Proven, and append-only is enforced by its permissions |
| Hosting | Azure, deployed from main only | Big-3 cloud; same tenant as the lab |
| Service identity | Entra managed identity, secrets in Key Vault; local `.env` (gitignored) while building | No secrets in code or config |
| Network | The API is the only public surface (HTTPS). The database and admin access stay private, reached over Tailscale | Zero Trust: identity and reachability both checked |
| Sign-in | Entra, OpenID Connect | The lab tenant |
| Executor | Microsoft Graph with its own app identity; group allowlist enforced in code | Graph group permissions are broad, so the allowlist is the real limit |
| Push | Expo push service; contentless payloads; stale tokens pruned | Nothing leaks on a lock screen |
| Observability | OpenTelemetry traces, identity on every span, same as the lab's agents | Follow any request end to end |

## B8. Security model

The full threat model (`THREAT_MODEL.md`, same format as the lab) is written in
M0, before code, and updated with every feature.

| Threat | Control | When |
|---|---|---|
| Approver sees or decides requests they shouldn't | Policy sets the entitled set; the API enforces it, not the app | Mark 1 |
| Approving your own request, or your own agent's | Refused by the base policy, always | Mark 1 |
| A request's text misleads the approver (hidden characters, fake fields) | Structured fields, safe rendering, fingerprint of what was shown, model text outside the fingerprint | Mark 1 |
| An approval reused for a different action | Bound to the exact action, single use, short expiry | Mark 1 |
| A lost or stolen phone approves | Face ID or fingerprint before Approve; device list with remote revoke | Mark 1 |
| The same, with a cloned app session | Approvals signed by a device key kept in the phone's secure storage, checked by the server | Later |
| Lock screen shows request details | Contentless push; details load after unlock | Mark 1 |
| A fake notification phishes an approver | Notifications only open the app | Mark 1 |
| Push-bombing an approver into a tired "yes" | Pending cap per identity, rate limits, alerts | Mark 1 |
| Approval fatigue in general | Auto-approve the routine so people see fewer, better requests | Mark 1 |
| Someone edits the record after the fact | Append-only by database permission, hash-chained | Mark 1 |
| The chain itself is rewritten from the database | Chain head copied on a schedule to immutable storage | Later |
| An executor with too much reach | One scoped identity per executor; group allowlist in code | Mark 1 |
| Approved and actual result don't match | Read-back after execution, compared with what was approved, flagged | Mark 1 |
| Silent auto-approvals | Every one announced; Revoke with no time window | Mark 1 |
| Agent impersonation | Each agent signs in with its own identity; unknown agents blocked | Mark 1 |
| A requester claims to act for someone else | No delegation: a person's request with "on behalf of" set is Blocked; an agent may name only its own owner, and that grants nothing | Mark 1 |
| Misuse of the kill switch (the wrong person, a stolen session or an agent flips it, or a change goes unnoticed) | `/admin/kill-switch` is for Owner and Security only, people only, with a reason; every change and every refused attempt is recorded | Mark 1 |
| Friction reports misused (flooding, or text meant to steer a person or a model) | Structured fields, size and per-identity caps; the text is never read by policy or part of a fingerprint; filing never grants | Mark 1 |
| A spoofed request from another system | Signed webhooks with a replay window | Later, with Slack |
| Never mind used to flip access on and off | One undo only, short window, note required, both sides notified | Mark 1.1 |
| Forwarding to someone who shouldn't decide | Someone else lists only entitled people, never the requester | Mark 1.1 |

## B9. How we build it (AI-native SDLC and CI/CD)

ReQ is built the way it is meant to be used: with Anthropic's AI-native SDLC
playbook as the main reference. Every stage commits an artifact the next
stage reads, so the repo itself is the audit trail. The playbook is written
for teams with separate roles (product owner, tech lead, release manager);
solo, those roles are one person, so the separation that remains comes from
deterministic checks: CI, hooks, and Claude never pushing to main.

**The artifact chain**

| Stage | Artifact | Who accepts it |
|---|---|---|
| Plan and design | This proposal, which serves as the `intent.md` and `spec.md` for Mark 1. Later features get their own short `intent.md` (problem, proposed outcome, affected users and systems, constraints, open questions) in an `intent/` folder | Owner |
| Build | One plan per milestone or feature, saved as `docs/plans/<date>-<name>.md`, written in Claude Code plan mode before any code: files that change, order of work, risks, proof. Committed before the code; updated in the same commit if the build drifts | Owner, before Claude may edit files |
| Test | Tests plus the output of the verification commands, attached to the PR | CI |
| Review | The PR: diff, AI review findings, fixes | Owner merges |
| Deploy | The deployed commit, from main only | CI with OIDC; later a ReQ gate |

**Working with Claude Code**

| Practice | How |
|---|---|
| `CLAUDE.md` | Under one page: commands, conventions, architecture, and "Things Claude gets wrong". When Claude makes the same mistake twice, the fix goes in, in the same PR. Reviewed like code |
| Verification is part of done | Single commands that fail loudly: `npm run build`, `npm test`, `npm run lint`, `npm run typecheck`. `CLAUDE.md` says to run them before reporting a task done, paste the output, and "fix the code, not the test" |
| Bug fixes, test first | Claude writes the failing test, it's committed, then test files are locked by a hook while Claude fixes the code |
| Skills for policy | ReQ's own standards as skills, for example an API security skill: every state-changing endpoint writes a record entry, request bodies validated against the schema, no personal data in logs |
| Hooks for what must always hold | Block edits to `.env*`, lock files and `.git/`; format and lint after each edit; no push to main. Fast and limited to changed files; the full suite runs in CI. Migrations are guarded differently: Claude asks before editing one, and CI refuses a PR that changes one already on main (ADR 0004) |
| Permissions | Deny reading `.env*` and secrets; pre-allow the safe build, test and git commands so prompts stay rare |
| Review | Never by the session that wrote the code: review runs in a fresh session or a read-only reviewer subagent that reports only; the writer fixes, the owner merges. Run `/code-review` that way, locally, before pushing. It reads `CLAUDE.md` but not `REVIEW.md`, so the review rules live in a short Review section of `CLAUDE.md`: three passes (bugs, security, matches the plan), grades (High, Low, Nit; `docs/reviews/README.md`), every nit reported. A full `REVIEW.md` comes with managed Code Review. AI findings never approve; the owner merges |
| Verifier subagent | `.claude/agents/verifier.md`: runs the app, checks the change against its plan in `docs/plans/`, reports only, fixes nothing |
| Parallel work | Later: 2 or 3 sessions on separate worktrees, never on the same files. The limit is how much one person can review well |
| Evals for the Claude setup | Later, once there is history: real past tasks rerun whenever `CLAUDE.md`, skills or hooks change, and every incident becomes a permanent eval |
| Claude in CI | Later: read-only `claude -p` jobs first (triage a failed build, draft a changelog), then write steps that still arrive as PRs |

Managed Code Review is for Team and Enterprise plans and is billed on token
usage (about $15 to $25 per review on average), so Mark 1 uses local
`/code-review`. `claude-code-action` in GitHub Actions is
an option later, with tight permissions, `--max-turns`, timeouts and
concurrency limits.

**Phases**

| Phase | Output |
|---|---|
| **0. Scoping** | This document (Mark 1) |
| **1. Design** | Request schema, record schema, lifecycle, design decision records (ADRs) for the big choices |
| **2. Threat model** | `THREAT_MODEL.md` before code |
| **3. Build** | Milestones M1 to M3 (B1), each starting from its plan in `docs/plans/` |
| **4. Test** | Unit tests, mutation sweeps on every safety control, an end-to-end demo script |
| **5. Deploy** | M4: Azure from main, app builds with EAS |
| **6. Operate** | Traces, alerts, runbooks, cost watch |
| **7. Iterate** | Mark 1.1 onward (Part C) |

**Rules.** Private repo on the free GitHub plan, so some rules are enforced by
tools and some by the owner. Upgrade to GitHub Pro once anyone else joins: it
adds rulesets that block direct pushes to main and merges while checks are red.

| Rule | How it's enforced |
|---|---|
| A PR for every change; only the owner merges, only when CI is green | Owner (GitHub Pro later) |
| No code before an accepted plan in `docs/plans/` | Plan mode; the PR links its plan |
| No direct push to main | Pre-push hook on the laptop; a matching Claude Code rule |
| No secrets in git | gitleaks as a pre-commit hook and as a CI check; `.env` gitignored; Claude denied from reading it |
| Tests and mutation sweeps on policy, approval and executor code | CI (typecheck, tests, mutation score threshold) |
| No self-review | The writing session never reviews its own code; a fresh session or read-only reviewer subagent reports, CI is the non-AI backstop |
| No secrets in Claude's context | Claude denied from reading `.env*`, state and secret files; it gets safe views instead (plans with redacted values, names only); the same rule the engine applies to agents (ADR 0008) |
| Supply chain | Actions pinned to commit SHAs; `GITHUB_TOKEN` read-only by default; Dependabot security updates |
| Deploys only from main, no stored cloud secrets | GitHub Actions OIDC to Azure, federated credential scoped to the `main` branch, so Azure refuses tokens from any other branch |
| Database changes | Versioned migrations, forward only, run by CI before the app deploys. CI fails a PR that modifies, deletes or renames a migration already on main |
| App releases | EAS preview and production channels; production gets only what was tested in preview |
| Big decisions written down | ADRs in the repo |
| Strong owner sign-in | GitHub passkey or 2FA; short-lived, narrowly scoped tokens |

**Build measures** (from the playbook): share of changes merged from the first
pass, how often the merged diff still matches its plan, first-pass CI success,
and how often Claude repeats a mistake `CLAUDE.md` should have caught.

## B10. Risks

| Risk | Mitigation |
|---|---|
| Scope grows faster than the build | Part B is the scope; anything else is Part C. Request types are plugins added one at a time |
| A bug grants the wrong thing | Policy as code with tests and mutation sweeps; executor allowlist; read-back; Revoke |
| Push notifications are unreliable | The inbox is the source of truth; reminders and expiry |
| Rules only the owner enforces get skipped on a tired night | Hooks and CI catch most of it; GitHub Pro once not solo |
| Integrations are endless | Mark 1 has one inbound API and one executor |
| The name | Check "ReQ" in the app stores, domains and trademarks before anything public |

## B11. Open questions

1. Names, decided last, once there is something finished to show: check "ReQ" and "ZTAI" before anything public.
2. Hosted Postgres option and cost on Azure (decided at M4).
3. Retention and personal data in the exportable record.
4. Built-in accounts for teams with no identity provider: how far to take them.
5. Licensing, and whether any part becomes open source.

---

# Part C: Later

## C1. Roadmap

| Mark | Adds |
|---|---|
| **1.1** | Never mind (both ends, window per type, one undo); Someone else on Escalate |
| **1.2** | Context packets; Slack as an inbound source (signed requests) |
| **1.3** | SDLC gate request type: a Claude Code hook asks ReQ before a gated action (production deploy first), dogfooded on ReQ's own repo (A9) |
| **Then** | The rest of the AI-native core (C2), Manager approval, device-key signing, chain anchoring, more sign-in options (C4), the engine as an MCP server and an SDK (A10) |

## C2. AI-native core (to design)

**Rule: a person is needed only for a human decision.** Each idea follows the
guardrails in A4: own identity, one job, structured and checked output, policy
decides, everything recorded, and agents may only make a request narrower.

| Idea | What it does | Why it matters |
|---|---|---|
| **Context packets** | Before a person sees a request, an agent gathers what they'd look up: the requester's current access, what peers in the same team have, similar past requests and how they ended, the linked ticket, and for agents the run that asked. Shown under Details | Decide from one screen instead of five tabs |
| **Blast radius, full** | Mark 1 builds the list before and reads back group membership after. Later: read-back for every executor, and what a grant reaches across apps, roles and data, from the directory and the IaC | People approve what a request does, not what it says |
| **Narrower requests** | When a request is broader than the task needs (admin when read is enough, permanent when a day is enough), an agent offers the requester a narrower version. If accepted, policy evaluates the new request from scratch | Least privilege by default, fewer requests reach a person |
| **Approval receipts** | Mark 1 binds each approval to its fingerprint, single use, short expiry. Later: a signed receipt the executor or agent must present, linked into the hash chain | An approval can't be reused, stretched or forged |
| **Policy that learns, via PRs only** | Reads the decision record (which types are always approved, which are always revoked, where approvals wait) and suggests policy changes as pull requests a person reviews. Example: "managers approve this type 100% of the time; make it auto-approve?" | Better over time, and the system never changes its own rules |

## C3. More request types

Each type is a small plugin: its fields, its policy and optionally its
executor.

| Request type | Example |
|---|---|
| **Expense** | "Conference ticket, $650" |
| **Asset** | "New laptop for a joiner" |
| **GTM** | "Discount above 20% for an enterprise deal" |
| **SDLC gate** | "Claude Code asks to deploy ReQ to production" (from a hook; see below) |
| **Change** | "Deploy to production outside the window" |
| **Access, wider** | Entra admin roles (time-bound), Slack, HubSpot, Tableau, Elastic, Tailscale |

**SDLC gate, to design.** A Claude Code `PreToolUse` hook matches a gated
command (for example a production deploy). It sends the exact command to ReQ
under an agent identity registered for the hook, then blocks with the request
id, so Claude reports "waiting on approval, REQ-123" instead of guessing. Once
the approver says yes on their phone, a retry of the same command finds a
single-use approval bound to it, and the hook returns an explicit allow
decision (a plain exit 0 only means "no objection"; deny rules still apply).
The retry depends on Claude or the person running it again. A decline comes
back to Claude as a clear answer. The details get checked against the Claude
Code hooks docs before building.

## C4. Works with nothing

Most startups have no Okta and no SAP. ReQ should be useful on day one with
what they have:

- **Sign-in:** Google Workspace or Microsoft accounts, or built-in accounts.
- **Requests:** a Slack shortcut or a simple web form.
- **Approver groups:** defined in ReQ itself until a directory can be synced.
- **Grows up later:** an identity provider, SCIM and ticket systems, without
  changing how approvers use the app.
- **CIBA:** agent approvals through the standard flow, so ReQ can sit beside
  Auth0 or Okta.

## C5. Landscape

Approval tools exist, but each covers one slice.

| Who | What they do | The gap ReQ fills |
|---|---|---|
| ServiceNow, SAP | Approvals inside their own platform, including mobile | Only that platform's approvals; enterprise price and setup |
| Auth0 for AI Agents (CIBA), Okta (CIBA) | The plumbing for an app or agent to ask a person for consent | Needs their identity platform; not an approval inbox or a policy and record layer |
| Access governance tools (for example Lumos, ConductorOne) | Focused on access requests and reviews | Built around access rather than every kind of approval |
| Microsoft Entra: access packages for agent identities | Agents request access packages through Microsoft Graph (or a sponsor or admin requests for them), up to 3 approval stages, time-bound. API permissions marked preview; licensing not stated on the page | The closest match to ReQ's agent permission type, but only for access Entra governs, inside a Microsoft tenant |
| Claude Code hooks (approval gates) | Deterministic scripts that allow, ask or block before an agent acts; the playbook's production gate checks for a release authorization | The gate itself, not the approval: no routing to a named approver, no phone, and only an allow/block log rather than one decision record across gates and systems. ReQ is built to sit behind the hook |
| Slack threads and DMs | Where startups approve today | No policy, no least privilege, no record |

**Our place:** ZTAI is the Zero Trust engine for AI-era actions, and ReQ is
its approval app: the approval layer for an AI-native SDLC, and for every other
approval: cross-system, agent native, policy routed, one tamper-evident
record, and usable by a company that has nothing. For a Microsoft shop, ReQ
sits beside Entra rather than competing: Entra keeps its access packages, and
ReQ is the one inbox and one record across access, expenses, assets and agent
actions.

## C6. Entra Suite trial

Available, not started. 25 licenses for 90 days (as shown in the admin
center). Covers ID Governance (entitlement management with access packages,
access reviews, PIM, lifecycle workflows), ID Protection, Private Access,
Internet Access and Verified ID. Microsoft lists Entra ID P1 as a
prerequisite, so the P1 trial starts first, timed so it doesn't run out while
the Suite trial is in use. Start both only when ReQ is ready to build against
them. Uses: compare ReQ with Entra's agent access packages hands-on, and test
ReQ as the inbox in front of them.

---

## Official references

| Topic | URL |
|---|---|
| Auth0 for AI Agents: Asynchronous Authorization (CIBA) | https://auth0.com/ai/docs/intro/asynchronous-authorization |
| Okta: transactional verification using CIBA | https://developer.okta.com/docs/guides/configure-ciba/main/ |
| OpenID Connect CIBA specification | https://openid.net/specs/openid-client-initiated-backchannel-authentication-core-1_0.html |
| Microsoft Entra: access packages for agent identities | https://learn.microsoft.com/en-us/entra/agent-id/agent-access-packages |
| Microsoft Entra Suite trial | https://learn.microsoft.com/en-us/entra/fundamentals/try-microsoft-entra-suite |
| GitHub: about rulesets (plans) | https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets |
| GitHub: deployments and environments (plans) | https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments |
| GitHub Actions: secure use (SHA pinning, token permissions) | https://docs.github.com/en/actions/reference/security/secure-use |
| GitHub: Dependabot security updates | https://docs.github.com/en/code-security/concepts/supply-chain-security/dependabot-security-updates |
| Azure: connect GitHub Actions with OpenID Connect | https://learn.microsoft.com/en-us/azure/developer/github/connect-from-azure-openid-connect |
| Entra: federated credentials (branch, environment, PR, tag) | https://learn.microsoft.com/en-us/entra/workload-id/workload-identity-federation-create-trust |
| Azure: immutable blob storage | https://learn.microsoft.com/en-us/azure/storage/blobs/immutable-storage-overview |
| PostgreSQL: privileges | https://www.postgresql.org/docs/current/ddl-priv.html |
| Expo: sending push notifications | https://docs.expo.dev/push-notifications/sending-notifications/ |
| Expo: local authentication (biometrics) | https://docs.expo.dev/versions/latest/sdk/local-authentication/ |
| Expo: EAS Update deployment (channels) | https://docs.expo.dev/eas-update/deployment/ |
| Expo: eas.json build profiles | https://docs.expo.dev/build/eas-json/ |
| Open Policy Agent | https://www.openpolicyagent.org/ |
| Cedar policy language | https://www.cedarpolicy.com/ |
| OpenTelemetry | https://opentelemetry.io/ |
| NIST SP 800-207: Zero Trust Architecture | https://nvlpubs.nist.gov/nistpubs/specialpublications/NIST.SP.800-207.pdf |
| Anthropic: the AI-native SDLC playbook (blog) | https://claude.com/blog/the-ai-native-sdlc-playbook |
| Claude Academy: the AI-native SDLC playbook (course) | https://academy.claude.com/courses/ai-native-sdlc-playbook/introduction |
| Playbook: capture as intent.md | https://academy.claude.com/courses/ai-native-sdlc-playbook/capture-intent |
| Playbook: plan mode | https://academy.claude.com/courses/ai-native-sdlc-playbook/plan-mode |
| Playbook: the CLAUDE.md | https://academy.claude.com/courses/ai-native-sdlc-playbook/claude-md |
| Playbook: give Claude a feedback loop | https://academy.claude.com/courses/ai-native-sdlc-playbook/give-claude-a-feedback-loop |
| Playbook: AI in the PR review loop | https://academy.claude.com/courses/ai-native-sdlc-playbook/ai-in-the-pr-review-loop |
| Playbook: hooks as approval gates | https://academy.claude.com/courses/ai-native-sdlc-playbook/hooks-as-approval-gates |
| Playbook: CI/CD integration and deployment | https://academy.claude.com/courses/ai-native-sdlc-playbook/ci-cd-integration-and-deployment |
| Playbook: closing the loop on metrics | https://academy.claude.com/courses/ai-native-sdlc-playbook/closing-the-loop-on-metrics |
| Claude Code: Code Review | https://code.claude.com/docs/en/code-review |
| Claude Code: GitHub Actions | https://code.claude.com/docs/en/github-actions |
| Claude Code: hooks guide | https://code.claude.com/docs/en/hooks-guide |
| ServiceNow Approvals Hub (community article) | https://www.servicenow.com/community/employee-center-articles/approvals-hub/ta-p/2642822 |
| SAP mobile approvals in S/4HANA Cloud (community blog) | https://community.sap.com/t5/enterprise-resource-planning-blog-posts-by-sap/fixing-mobile-approvals-in-sap-s-4hana-cloud-why-open-task-needs-to-go/ba-p/14384546 |

## Change log

- **November 7, 2026: the lifecycle held by the database (M1-7, #29).** B2:
  a Revoke is `revoking`, then `reverted` or `revoke_failed`, and a failed
  undo is never shown as done; "auto-approvals only" is held by the database
  through the path to the execution, so a re-approved request can't be
  revoked. B3: `requests` records which path led to its execution, and
  `request_transitions` holds no `tenant_id`.
- **October 26, 2026 (fix day 1):** B1's milestones in plain ASCII;
  `docs/plans/` formatted in the A5 lede.
- **October 26, 2026:** A5 and B2 diagrams fact-checked against the text. A5:
  record writes and the answer to the source are dotted, Revoke goes back to a
  person, a line names what is left out. B2: `reverted` goes back to
  `pending`; `approved` can expire.
- **October 21, 2026: ADR 0008, enforcement where the action executes
  (Workshop (#19)).** A10: the enforcement point is the engine's scoped
  executors, the only holders of credentials for the resource; an agent's own
  hooks and tool allowlists are a second layer. A5 step 5: the engine's
  executor (it said ReQ's), and the agent that asked never holds credentials
  for the resource. B9: the "No secrets in Claude's context" rule is the same
  rule the engine applies to agents, and the Review row names the grades
  (High, Low, Nit) and every nit reported, in place of "Important" and a cap
  on nits.
- **October 11, 2026: the two request types (M1-4, #9).** B5 now says:
  asking for someone else is never auto-approved; Agent permission is
  decided by Security, is never auto-approved, and can't target a tenant
  Owner; the blast radius list comes from policy; a request type may raise
  a friction flag only on a Blocked answer and only one it declares; only
  the registry imports a request type's file. Three gaps against this
  proposal are recorded in the M1 plan and not built yet: sensitive access
  is not time-bound (M2), `remove_group_member` is not accepted (M2), and
  the Agent permission action list is two lab examples (M2 owns the final
  list).
- **October 10, 2026: base policy rules (M1 PR 3).** B5 now says where the
  list of deciders comes from (the team that owns the resource, never the
  requester's role), who is taken off it (the requester, the "on behalf of"
  person, an agent's owner and the person who receives the access), what
  happens when nobody is left (the tenant Owner as fallback, then Blocked),
  and that Mark 1 has no delegation. One row added to B8: a requester who
  claims to act for someone else. After the reviews of PR 7: an outage alert,
  its own urgent channel and separate from friction reports, is added to B4.
  It covers the directory (built in M1b with the Entra adapter) and the
  database (built with the first PR that writes to it).
- **October 4, 2026: M1 plan accepted.** M1 is the engine core (policy,
  lifecycle, record); the API and sign-in become M1b (B1). Friction reports
  added to the engine core (B2, B3, ADR 0007). Three tables added to B3.
  Over the pending cap a request is refused, not held, and idempotency keys
  belong to their requester (B4). Two rows added to B8: misuse of the kill
  switch, and misuse of friction reports. Migrations are guarded by an ask
  rule and a CI check instead of a hook (B9, ADR 0004). ADRs 0004 to 0007.
- **October 3, 2026 (night): repo created.** The private repo is ZTAI.
- **October 3, 2026: plans folder.** Plans live in
  `docs/plans/<date>-<name>.md`, one per milestone or feature, instead of a
  single `plan.md` at the repo root (B9). Old plans stay in the repo as part
  of the audit trail.
- **October 3, 2026: Mark 1, ZTAI engine.** The product core is named: the
  ZTAI engine, an AI-native Zero Trust engine for every action by a person or
  an agent. ReQ is its first app and the proof it works (A1, A10). Engine parts
  mapped to NIST SP 800-207 (policy engine, administrator, enforcement point).
  Ways in listed (API and app in Mark 1; hooks in 1.3; MCP server, SDK and
  self-hosting later). Repo split into `engine/` and `apps/req/` (B7). Mark 1
  scope unchanged.
- **October 2, 2026: Mark 1, playbook update.** Positioning locked: ReQ is the
  approval layer for an AI-native SDLC (A1, A9). B9 rebuilt on Anthropic's
  AI-native SDLC playbook (artifact chain, plan mode, `CLAUDE.md`, hooks,
  skills, review rules, verifier subagent; evals and CI jobs later). Mark 1.3
  becomes the SDLC gate request type via a Claude Code hook. Gate wait time
  added as a measure. Claude Code hooks added to the landscape.
- **October 2, 2026: Mark 1.** Independent review, then rescoped into three
  parts (product, Mark 1 build spec, later). MVP cut to one working slice
  with a 4-beat Loom. Auto-approval recorded as the policy rule and commit,
  never an "approver agent". Canonical tier names; Blocked (policy) and kill
  switch (a person) separated. Added the lifecycle, data model, API contract,
  one-view card rule, Face ID, contentless push, device list, agent owner
  self-approval rule, executor allowlist, pending caps per identity, and the
  SDLC and CI/CD rules for a free private repo. Escalate targets come from
  policy. Never mind and Someone else moved to Mark 1.1.
- **October 2, 2026: v0.3.** Never mind (both ends), blast radius before and
  after, Escalate with Someone else, Revoke with no time window.
- **October 1, 2026: v0.2.** Renamed from iApprove to ReQ; AI-native core;
  Entra Suite trial note; Entra agent access packages in the landscape.
- **October 1, 2026: v0.1.** First draft.
