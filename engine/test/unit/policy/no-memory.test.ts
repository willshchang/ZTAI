// No memory between calls. The registry builds a fresh decider for every
// evaluate and every mayDecide call and drops it after, so nothing a type
// policy keeps on its decider can carry over from one request to the next.
//
// checkNoMemory (P8) is the tripwire for state kept anywhere else: it asks
// about a request, asks about others, then asks about the first again, and
// both answers must be identical. A tripwire, not proof: it only sees state
// that changes an answer within those calls.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createRegistry } from '../../../src/policy/registry.ts';
import type { TypeOutcome } from '../../../src/policy/types.ts';
import {
  LINES,
  COUNTS_ON_ITS_DECIDER,
  FIXTURE_POLICIES,
  NOT_PAUSED,
  REGISTRY,
  checkNoMemory,
  countsAcrossCalls,
  facts,
  request,
} from './fixtures.ts';

const DECIDERS = ['p-fin-1', 'p-fin-2', 'p-intern', 'p-owner'];

test('every call gets its own decider', () => {
  let built = 0;
  const registry = createRegistry([
    {
      type: 'counted',
      fallback: 'tenant_owner',
      create: () => {
        built += 1;
        return {
          decide: (): TypeOutcome => ({ tier: 'escalation', rule: 'counted_rule', team: 'finance', blast_radius: LINES }),
        };
      },
    },
  ]);
  const asked = request({ type: 'counted' });
  registry.evaluate(asked, facts(), NOT_PAUSED);
  assert.equal(built, 1);
  registry.evaluate(asked, facts(), NOT_PAUSED);
  assert.equal(built, 2);
  registry.mayDecide(asked, { kind: 'person', id: 'p-fin-1' }, facts());
  assert.equal(built, 3);
  registry.mayDecide(asked, { kind: 'person', id: 'p-fin-1' }, facts());
  assert.equal(built, 4);
  // Nothing is built when a base check has already blocked the request.
  registry.evaluate(request({ type: 'counted', on_behalf_of: 'p-fin-1' }), facts(), NOT_PAUSED);
  assert.equal(built, 4);
});

test('state a policy keeps on its decider never carries over', () => {
  const registry = createRegistry([COUNTS_ON_ITS_DECIDER]);
  const asked = request({ type: 'counts_on_its_decider' });
  // On a reused decider the second call would be blocked.
  for (let call = 0; call < 5; call += 1) {
    const result = registry.evaluate(asked, facts(), NOT_PAUSED);
    assert.equal(result.rule, 'first_call');
    assert.deepEqual(result.entitled, ['p-fin-1', 'p-fin-2']);
    assert.deepEqual(registry.mayDecide(asked, { kind: 'person', id: 'p-fin-1' }, facts()), {
      allowed: true,
    });
  }
  checkNoMemory(registry, facts(), asked, [request(), asked, asked], DECIDERS);
});

test('the check catches a policy that keeps state outside its decider', () => {
  const registry = createRegistry([countsAcrossCalls()]);
  const asked = request({ type: 'counts_across_calls' });
  assert.throws(
    () => checkNoMemory(registry, facts(), asked, [asked], DECIDERS),
    assert.AssertionError,
  );
  // Seen directly: the same request, two different answers.
  const again = createRegistry([countsAcrossCalls()]);
  const first = again.evaluate(asked, facts(), NOT_PAUSED);
  const second = again.evaluate(asked, facts(), NOT_PAUSED);
  assert.equal(first.rule, 'first_call');
  assert.equal(second.rule, 'later_call');
  // And in mayDecide: allowed once, then refused, for the same question.
  const third = createRegistry([countsAcrossCalls()]);
  const decider = { kind: 'person', id: 'p-fin-1' } as const;
  assert.equal(third.mayDecide(asked, decider, facts()).allowed, true);
  assert.equal(third.mayDecide(asked, decider, facts()).allowed, false);
  assert.throws(
    () => checkNoMemory(createRegistry([countsAcrossCalls()]), facts(), asked, [], ['p-fin-1', 'p-fin-1']),
    assert.AssertionError,
  );
});

test('the check catches state that only shows up in mayDecide', () => {
  // A registry whose evaluate is fine and whose mayDecide remembers.
  const real = createRegistry([COUNTS_ON_ITS_DECIDER]);
  let asked = 0;
  const forgetful = {
    types: real.types,
    evaluate: real.evaluate,
    mayDecide: (...args: Parameters<typeof real.mayDecide>) => {
      asked += 1;
      return asked === 1
        ? real.mayDecide(...args)
        : { allowed: false as const, code: 'not_entitled' as const, message: 'no' };
    },
  };
  assert.throws(
    () => checkNoMemory(forgetful, facts(), request({ type: 'counts_on_its_decider' }), [], ['p-fin-1']),
    assert.AssertionError,
  );
});

test('the fixture types pass the check', () => {
  for (const policy of FIXTURE_POLICIES) {
    const asked = request({ type: policy.type });
    const others = FIXTURE_POLICIES.map((other) => request({ type: other.type, reason: 'another' }));
    checkNoMemory(REGISTRY, facts(), asked, others, DECIDERS);
  }
});
