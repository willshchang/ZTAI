// The policy interface (ADR 0003): request plus facts in; tier, entitled set
// and rule name out. Types only.

import type { CanonicalObject } from '../canonical/canonical.ts';
import type { Directory } from '../directory/types.ts';
import type { Requester, RequesterKind } from '../request/types.ts';

// The Mark 1 tiers. Manager approval is not built: a request a manager
// would decide goes to the resource's owning team through escalation.
export type Tier = 'auto_approve' | 'escalation' | 'blocked';

// What policy is allowed to see of a request. There is no reason field and
// no other free text, so no rule can read one (threat model E8). params is
// structured, but its strings are still chosen by the requester: a type
// policy may only compare them exactly against an allowlist.
export interface PolicyInput {
  readonly requester: Requester;
  readonly type: string;
  readonly action: string;
  readonly params: CanonicalObject;
  readonly on_behalf_of?: string;
}

// Everything policy knows beyond the request. Anything time-based would
// arrive here as a fact; policy has no clock of its own.
export interface Facts {
  readonly directory: Directory;
}

// The kill switch input (PR 10 builds the switch). Only the exact value
// false means "not paused". Anything else, a missing value included, is
// read as paused.
export interface EngineState {
  readonly auto_approvals_paused: unknown;
}

export interface Outcome {
  readonly tier: Tier;
  readonly rule: string;
}

// What a type policy answers.
export interface TypeOutcome extends Outcome {
  // The team that owns the resource. Its members are the only candidates to
  // decide. Needed unless the tier is blocked.
  readonly team?: string;
  // The people the request gives something to (for example the person being
  // added to a group). They are removed from the entitled set like the
  // requester.
  readonly subjects?: readonly string[];
  // What the request gives, how long it lasts and whether it can be undone:
  // one to three lines of fixed text, in the order they are shown. Needed
  // unless the tier is blocked.
  readonly blast_radius?: readonly string[];
  // Flags for a friction report. Only on a blocked answer, and only flags
  // the type declares (TypePolicy.friction_flags).
  readonly friction?: readonly FrictionFlag[];
}

// Who decides when nobody on the owning team can. Mark 1 has one value: the
// people who hold the tenant Owner role.
export type Fallback = 'tenant_owner';

// One use of a type policy: it judges one request and is thrown away.
export interface TypeDecider {
  decide(input: PolicyInput, facts: Facts): TypeOutcome;
}

// A request type. It hands out a fresh decider for every evaluation, so
// nothing a decider keeps can carry over from one request to the next.
export interface TypePolicy {
  readonly type: string;
  readonly fallback: Fallback;
  // The friction flags this type may raise, each as an exact pair of
  // blocked_on and code. Left out, the type may raise none.
  readonly friction_flags?: readonly FrictionFlag[];
  create(): TypeDecider;
}

// Where a directory lookup was being made when it failed.
export type FactsStep =
  | 'requester_lookup'
  | 'agent_owner_lookup'
  | 'on_behalf_of_lookup'
  | 'type_policy_lookup'
  | 'owning_team_members'
  | 'fallback_members'
  | 'decider_lookup';

export type Route = 'team' | 'fallback' | 'none';

export type RemovalReason =
  | 'requester_cannot_decide_own_request'
  | 'on_behalf_of_cannot_decide'
  | 'agent_owner_cannot_decide_own_agent'
  | 'subject_cannot_decide'
  | 'member_unknown'
  | 'member_is_agent';

// One id taken out of a candidate list, with why. Removals are never
// silent: they go on the record.
export interface Removal {
  readonly id: string;
  readonly from: 'team' | 'fallback';
  readonly reason: RemovalReason;
}

// A note for PR 11 to file a friction report (ADR 0007). Nothing is filed
// by policy itself.
export type BlockedOn = 'missing_fact' | 'unknown_type' | 'other';

export interface FrictionFlag {
  readonly blocked_on: BlockedOn;
  readonly code: string;
}

export interface PolicyResult {
  readonly tier: Tier;
  // The rule that set the tier. For the record, not for the requester.
  readonly rule: string;
  // What the requester is told: fixed, general text that never carries an
  // id or anything the caller sent, and never helps someone map the system.
  readonly notice: string;
  // Every rule that fired, in the order it fired.
  readonly fired: readonly string[];
  readonly route: Route;
  // The owning team the type policy named, or null when it never ran.
  readonly team: string | null;
  // The ids that may decide, sorted. Empty when blocked.
  readonly entitled: readonly string[];
  // What the approver is shown, as the type policy gave it, in order. Empty
  // when blocked.
  readonly blast_radius: readonly string[];
  readonly removals: readonly Removal[];
  readonly friction: readonly FrictionFlag[];
}

export interface Decider {
  readonly kind: RequesterKind;
  readonly id: string;
}

export type MayDecideCode =
  | 'decider_is_agent'
  | 'decider_unknown'
  | 'is_requester'
  | 'is_on_behalf_of'
  | 'is_agent_owner'
  | 'is_subject'
  | 'not_entitled';

export type MayDecideResult =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly code: MayDecideCode;
      readonly message: string;
    };
