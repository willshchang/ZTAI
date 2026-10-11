// The notice: what the requester is told. Fixed, general text per rule. The
// detailed rule stays on the record; the notice must not help anyone map
// the system, and never carries an id or anything the caller sent.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import fc from 'fast-check';

import { NOTICES, RULES, TIER_NOTICES } from '../../../src/policy/base.ts';
import { RULE_NO_OUTCOME, RULE_PAUSED, RULE_UNKNOWN_TIER } from '../../../src/policy/combine.ts';
import { createRegistry } from '../../../src/policy/registry.ts';
import type { PolicyResult } from '../../../src/policy/types.ts';
import type { Request } from '../../../src/request/types.ts';
import { BASE_DATA, NOT_PAUSED, PAUSED, REGISTRY, evaluate, facts, request, typePolicy } from './fixtures.ts';

const NOT_COMPLETED = "This request can't be completed.";
const NOT_AVAILABLE = "This request type isn't available.";
const NO_ON_BEHALF_OF = "On behalf of isn't allowed for this request.";
const TECHNICAL =
  "This request couldn't be completed because of a technical issue. It has been reported.";
const WAITING = 'This request is waiting for a decision.';

test('every rule code has a notice in the table', () => {
  const rules = [...Object.values(RULES), RULE_NO_OUTCOME, RULE_PAUSED, RULE_UNKNOWN_TIER];
  assert.ok(rules.length >= 16);
  for (const rule of rules) {
    assert.ok(Object.hasOwn(NOTICES, rule), `no notice for ${rule}`);
    const notice = NOTICES[rule];
    assert.equal(typeof notice, 'string', rule);
    assert.ok((notice ?? '').length > 10, rule);
  }
  // And nothing in the table is for a rule that does not exist.
  assert.deepEqual(Object.keys(NOTICES).sort(), [...new Set(rules)].sort());
  assert.deepEqual(Object.keys(TIER_NOTICES).sort(), ['auto_approve', 'blocked', 'escalation']);
  assert.ok(Object.isFrozen(NOTICES));
  assert.ok(Object.isFrozen(TIER_NOTICES));
});

test('the table holds exactly the approved texts', () => {
  assert.deepEqual(NOTICES, {
    blocked_invalid_request: "This request isn't in a format the engine accepts.",
    blocked_unknown_requester: NOT_COMPLETED,
    blocked_agent_no_owner: NOT_COMPLETED,
    blocked_unknown_type: NOT_AVAILABLE,
    blocked_type_not_allowed_for_agent: NOT_AVAILABLE,
    blocked_person_on_behalf_of: NO_ON_BEHALF_OF,
    blocked_agent_on_behalf_of_not_owner: NO_ON_BEHALF_OF,
    blocked_unknown_on_behalf_of: NO_ON_BEHALF_OF,
    blocked_type_policy_error: TECHNICAL,
    blocked_invalid_type_outcome: TECHNICAL,
    blocked_unknown_team: TECHNICAL,
    blocked_no_outcome: TECHNICAL,
    blocked_unknown_tier: TECHNICAL,
    blocked_no_eligible_decider: "This request can't be decided. It has been reported.",
    escalated_fallback_no_eligible_decider: WAITING,
    escalated_auto_approvals_paused: WAITING,
  });
  assert.deepEqual(TIER_NOTICES, {
    blocked: "This request isn't allowed by policy.",
    escalation: WAITING,
    auto_approve: 'This request was approved by policy.',
  });
});

test('each result carries the notice for the rule that set its tier', () => {
  const cases: readonly (readonly [Partial<Request>, string, string])[] = [
    [{ requester: { kind: 'person', id: 'p-stranger' } }, 'blocked_unknown_requester', NOT_COMPLETED],
    [{ requester: { kind: 'agent', id: 'a-orphan' } }, 'blocked_agent_no_owner', NOT_COMPLETED],
    [{ type: 'made_up' }, 'blocked_unknown_type', NOT_AVAILABLE],
    [{ requester: { kind: 'agent', id: 'a-narrow' } }, 'blocked_type_not_allowed_for_agent', NOT_AVAILABLE],
    [{ on_behalf_of: 'p-fin-1' }, 'blocked_person_on_behalf_of', NO_ON_BEHALF_OF],
    [
      { requester: { kind: 'agent', id: 'a-jml' }, on_behalf_of: 'p-admin' },
      'blocked_agent_on_behalf_of_not_owner',
      NO_ON_BEHALF_OF,
    ],
    [{ type: 'any_team', params: { team: 'nowhere' } }, 'blocked_unknown_team', TECHNICAL],
    [{ type: 'always_blocked' }, 'never_allowed', "This request isn't allowed by policy."],
    [{}, 'finance_group_needs_finance', WAITING],
    [{ type: 'any_team', params: { team: 'empty' } }, 'escalated_fallback_no_eligible_decider', WAITING],
    [{ type: 'standard_access' }, 'standard_group_auto', 'This request was approved by policy.'],
  ];
  for (const [changes, rule, notice] of cases) {
    const result = evaluate(changes);
    assert.equal(result.rule, rule);
    assert.equal(result.notice, notice, rule);
  }
  assert.equal(evaluate({ type: 'standard_access' }, BASE_DATA, PAUSED).notice, WAITING);
});

test('an unknown requester is not told it is unknown', () => {
  const stranger = evaluate({ requester: { kind: 'person', id: 'p-stranger' } });
  assert.equal(stranger.notice, NOT_COMPLETED);
  assert.doesNotMatch(stranger.notice, /directory|unknown|not found|exist|known/i);
  // An unknown requester gets the same notice whatever else is wrong, so
  // the answer can't be used to find out which types or people exist.
  for (const changes of [{ type: 'made_up' }, { on_behalf_of: 'p-fin-1' }, { on_behalf_of: 'p-ghost' }]) {
    const result = evaluate({ ...changes, requester: { kind: 'person', id: 'p-stranger' } });
    assert.equal(result.notice, NOT_COMPLETED);
  }
});

test('notices that could map the system read the same', () => {
  // A type that does not exist, and one this agent may not ask for.
  const missing = evaluate({ requester: { kind: 'agent', id: 'a-jml' }, type: 'made_up' });
  const notMine = evaluate({ requester: { kind: 'agent', id: 'a-narrow' } });
  assert.notEqual(missing.rule, notMine.rule);
  assert.equal(missing.notice, notMine.notice);
  // An on_behalf_of that is known, and one that is not.
  const known = evaluate({ on_behalf_of: 'p-fin-1' });
  const ghost = evaluate({ on_behalf_of: 'p-ghost' });
  assert.equal(known.notice, ghost.notice);
  const agentKnown = evaluate({ requester: { kind: 'agent', id: 'a-jml' }, on_behalf_of: 'p-admin' });
  const agentGhost = evaluate({ requester: { kind: 'agent', id: 'a-jml' }, on_behalf_of: 'p-ghost' });
  assert.equal(agentKnown.notice, agentGhost.notice);
  assert.equal(agentKnown.notice, known.notice);
});

test('a type policy can not write a notice of its own', () => {
  const registry = createRegistry([
    typePolicy('chatty', () => ({
      tier: 'blocked' as const,
      rule: 'chatty_rule',
      notice: 'Ask p-owner to add you to the finance team',
    })),
  ]);
  const result = registry.evaluate(request({ type: 'chatty' }), facts(), NOT_PAUSED);
  assert.equal(result.notice, "This request isn't allowed by policy.");
});

// Everything the caller sent that could end up in a notice.
function sentBy(asked: Request): string[] {
  const sent = [asked.requester.id, asked.type, asked.action, asked.reason];
  if (asked.on_behalf_of !== undefined) sent.push(asked.on_behalf_of);
  const walk = (value: unknown): void => {
    if (typeof value === 'string') sent.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (typeof value === 'object' && value !== null) {
      for (const [key, inner] of Object.entries(value)) {
        sent.push(key);
        walk(inner);
      }
    }
  };
  walk(asked.params);
  return sent;
}

function known(notice: string): boolean {
  return Object.values(NOTICES).includes(notice) || Object.values(TIER_NOTICES).includes(notice);
}

test("a notice never contains the request's ids, params or reason", () => {
  // Marked values, so a match can only mean the value was copied in.
  const mark = (name: string): string => `zq-${name}-7741`;
  const requesters = [
    { kind: 'person' as const, id: 'p-intern' },
    { kind: 'person' as const, id: mark('requester') },
    { kind: 'agent' as const, id: 'a-jml' },
    { kind: 'agent' as const, id: mark('agent') },
  ];
  const types = ['finance_access', 'standard_access', 'any_team', 'always_blocked', 'zq_type_7741'];
  const others = [undefined, 'p-it-1', mark('other')];
  const results: PolicyResult[] = [];
  for (const requester of requesters) {
    for (const type of types) {
      for (const on_behalf_of of others) {
        const asked: Request = {
          requester,
          type,
          action: 'zq_action_7741',
          params: { team: mark('team'), user: mark('user'), [mark('key')]: [mark('listed')] },
          ...(on_behalf_of === undefined ? {} : { on_behalf_of }),
          reason: mark('reason'),
        };
        const result = REGISTRY.evaluate(asked, facts(), NOT_PAUSED);
        results.push(result);
        assert.ok(known(result.notice), result.notice);
        for (const text of sentBy(asked)) {
          assert.equal(result.notice.includes(text), false, `${result.rule} holds ${text}`);
        }
      }
    }
  }
  assert.ok(results.some((result) => result.tier === 'blocked'));
  assert.ok(results.some((result) => result.tier === 'escalation'));
  assert.doesNotMatch(Object.values(NOTICES).join(' '), /zq|7741|\bp-|\ba-/);
});

test('property: a notice is always one of the fixed texts, whatever is sent', () => {
  const id = fc.constantFrom('p-intern', 'p-fin-1', 'a-jml', 'a-narrow', 'p-owner', 'zq-nobody-7741');
  fc.assert(
    fc.property(
      fc.record({
        kind: fc.constantFrom('person' as const, 'agent' as const),
        id,
        type: fc.constantFrom('finance_access', 'standard_access', 'any_team', 'always_blocked', 'made_up'),
        user: id,
        team: fc.constantFrom('finance', 'it', 'empty', 'nowhere'),
        on_behalf_of: fc.option(id, { nil: undefined }),
        reason: fc.string({ minLength: 1, maxLength: 60 }),
        value: fc.oneof(fc.string(), fc.double(), fc.constant(undefined), fc.integer()),
      }),
      (drawn) => {
        const asked = {
          requester: { kind: drawn.kind, id: drawn.id },
          type: drawn.type,
          action: 'add_group_member',
          params: { user: drawn.user, team: drawn.team, value: drawn.value },
          ...(drawn.on_behalf_of === undefined ? {} : { on_behalf_of: drawn.on_behalf_of }),
          reason: drawn.reason,
        };
        const result = REGISTRY.evaluate(asked, facts(), NOT_PAUSED);
        assert.ok(known(result.notice), result.notice);
      },
    ),
    { numRuns: 500 },
  );
});
