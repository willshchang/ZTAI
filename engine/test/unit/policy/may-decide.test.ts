// mayDecide: may this decider decide this request, given the facts now?

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Decider, MayDecideResult } from '../../../src/policy/types.ts';
import type { Request } from '../../../src/request/types.ts';
import { createRegistry } from '../../../src/policy/registry.ts';
import {
  BASE_DATA,
  NOT_PAUSED,
  REGISTRY,
  agent,
  facts,
  person,
  request,
  typePolicy,
} from './fixtures.ts';
import type { LooseData } from './fixtures.ts';

const AGENT = { kind: 'agent', id: 'a-jml' } as const;

function mayDecide(
  id: string,
  changes: Partial<Request> = {},
  data: LooseData = BASE_DATA,
  kind: Decider['kind'] = 'person',
): MayDecideResult {
  return REGISTRY.mayDecide(request(changes), { kind, id }, facts(data));
}

function refusedWith(result: MayDecideResult, code: string, message: string): void {
  assert.deepEqual(result, { allowed: false, code, message });
}

function toTeam(team: string, changes: Partial<Request> = {}): Partial<Request> {
  return { type: 'any_team', params: { team }, ...changes };
}

function withTeams(teams: Record<string, readonly string[]>, more: LooseData = {}): LooseData {
  return {
    people: more.people ?? BASE_DATA.people,
    agents: more.agents ?? BASE_DATA.agents,
    teams: { ...BASE_DATA.teams, ...teams },
  };
}

test('a member of the owning team who is none of the removed people is allowed', () => {
  assert.deepEqual(mayDecide('p-fin-1'), { allowed: true });
  assert.deepEqual(mayDecide('p-fin-2'), { allowed: true });
  assert.ok(Object.isFrozen(mayDecide('p-fin-1')));
});

test('not_entitled: someone outside the owning team', () => {
  const message = "You can't decide this request";
  refusedWith(mayDecide('p-admin'), 'not_entitled', message);
  refusedWith(mayDecide('p-it-1'), 'not_entitled', message);
  // The Owner role grants nothing while the team can decide.
  refusedWith(mayDecide('p-owner'), 'not_entitled', message);
});

test('decider_unknown: someone the directory does not know', () => {
  // The same text as not_entitled, so the answer doesn't tell a stranger
  // whether an id is in the directory. The code still says which it was.
  const message = "You can't decide this request";
  refusedWith(mayDecide('p-stranger'), 'decider_unknown', message);
  refusedWith(mayDecide('P-FIN-1'), 'decider_unknown', message);
  refusedWith(mayDecide('constructor'), 'decider_unknown', message);
  refusedWith(mayDecide('__proto__'), 'decider_unknown', message);
  refusedWith(mayDecide('toString'), 'decider_unknown', message);
  refusedWith(mayDecide('hasOwnProperty'), 'decider_unknown', message);
});

test('decider_is_agent: agents never decide', () => {
  const message = "You can't decide this request";
  // An agent that says it is an agent.
  refusedWith(mayDecide('a-narrow', {}, BASE_DATA, 'agent'), 'decider_is_agent', message);
  // An agent's id sent as a person.
  refusedWith(mayDecide('a-narrow'), 'decider_is_agent', message);
  // A person's id sent as an agent: the claimed kind alone is enough.
  refusedWith(mayDecide('p-fin-1', {}, BASE_DATA, 'agent'), 'decider_is_agent', message);
  // A kind that is neither.
  refusedWith(
    mayDecide('p-fin-1', {}, BASE_DATA, 'service' as Decider['kind']),
    'decider_is_agent',
    message,
  );
  // Even when an agent sits on the owning team.
  const data = withTeams({ mixed: ['a-narrow', 'p-fin-1'] });
  refusedWith(mayDecide('a-narrow', toTeam('mixed'), data), 'decider_is_agent', message);
});

test('is_requester: nobody approves their own request', () => {
  const message = "You can't approve your own request";
  refusedWith(mayDecide('p-fin-1', { requester: { kind: 'person', id: 'p-fin-1' } }), 'is_requester', message);
  // Also when the requester is not on the team at all.
  refusedWith(mayDecide('p-intern'), 'is_requester', message);
});

test('is_on_behalf_of: the person a request is made for can not decide it', () => {
  const message = "You can't decide a request made on your behalf";
  // On its own: the named person is not the owner of the requesting agent.
  refusedWith(
    mayDecide('p-fin-1', { requester: AGENT, on_behalf_of: 'p-fin-1' }),
    'is_on_behalf_of',
    message,
  );
  // A person's request with on_behalf_of set (blocked by policy anyway).
  refusedWith(mayDecide('p-fin-1', { on_behalf_of: 'p-fin-1' }), 'is_on_behalf_of', message);
});

test("is_agent_owner: an agent's owner can not decide that agent's request", () => {
  const message = "You can't decide a request from an agent you own";
  refusedWith(mayDecide('p-it-1', toTeam('it', { requester: AGENT })), 'is_agent_owner', message);
  // The other member of the same team may.
  assert.deepEqual(mayDecide('p-admin', toTeam('it', { requester: AGENT })), { allowed: true });
});

test('is_subject: nobody decides a request that gives them access', () => {
  const message = "You can't decide a request that gives you access";
  const changes = { params: { group: 'finance-reports', user: 'p-fin-2' } };
  refusedWith(mayDecide('p-fin-2', changes), 'is_subject', message);
  assert.deepEqual(mayDecide('p-fin-1', changes), { allowed: true });
});

test('nobody may decide a request that policy blocks', () => {
  const message = "You can't decide this request";
  const everyone = ['p-admin', 'p-fin-1', 'p-fin-2', 'p-it-1', 'p-owner'];
  const blocked: readonly Partial<Request>[] = [
    { type: 'made_up' },
    { type: 'always_blocked' },
    { requester: { kind: 'person', id: 'p-stranger' } },
    { requester: { kind: 'agent', id: 'a-orphan' } },
    { requester: { kind: 'agent', id: 'a-narrow' } },
    { on_behalf_of: 'p-admin' },
    toTeam('nowhere'),
  ];
  for (const changes of blocked) {
    for (const id of everyone) {
      const result = mayDecide(id, changes);
      assert.equal(result.allowed, false, `${JSON.stringify(changes)} ${id}`);
    }
    refusedWith(mayDecide('p-fin-2', changes), 'not_entitled', message);
  }
});

test('nobody may decide a request its type blocks, even when the type names a team', () => {
  const registry = createRegistry([
    typePolicy('blocked_with_team', () => ({
      tier: 'blocked',
      rule: 'never_allowed',
      team: 'finance',
    })),
  ]);
  const asked = request({ type: 'blocked_with_team' });
  const result = registry.evaluate(asked, facts(), NOT_PAUSED);
  assert.equal(result.tier, 'blocked');
  assert.deepEqual(result.entitled, []);
  for (const id of ['p-fin-1', 'p-fin-2', 'p-owner']) {
    refusedWith(
      registry.mayDecide(asked, { kind: 'person', id }, facts()),
      'not_entitled',
      "You can't decide this request",
    );
  }
});

test('when the fallback is in use, an Owner may decide and a removed member may not', () => {
  const data = withTeams({ solo: ['p-intern'] });
  assert.deepEqual(mayDecide('p-owner', toTeam('solo'), data), { allowed: true });
  refusedWith(mayDecide('p-intern', toTeam('solo'), data), 'is_requester', "You can't approve your own request");
  refusedWith(
    mayDecide('p-fin-1', toTeam('solo'), data),
    'not_entitled',
    "You can't decide this request",
  );
});

test('the removals hold on the fallback too', () => {
  const data = withTeams(
    { solo: ['p-owner'] },
    {
      people: [...(BASE_DATA.people ?? []), person('p-owner-2', ['owner'])],
      agents: [agent('a-owned', 'p-owner', ['any_team'])],
    },
  );
  const changes = toTeam('solo', { requester: { kind: 'agent', id: 'a-owned' } });
  refusedWith(mayDecide('p-owner', changes, data), 'is_agent_owner', "You can't decide a request from an agent you own");
  assert.deepEqual(mayDecide('p-owner-2', changes, data), { allowed: true });
});

test('nobody may decide when the fallback is empty too', () => {
  const data = withTeams({ solo: ['p-owner'] });
  const changes = toTeam('solo', { requester: { kind: 'person', id: 'p-owner' } });
  for (const id of ['p-admin', 'p-fin-1', 'p-owner']) {
    assert.equal(mayDecide(id, changes, data).allowed, false);
  }
});

test('the facts are read as they are now: a member who left can no longer decide', () => {
  assert.deepEqual(mayDecide('p-fin-2'), { allowed: true });
  const later = withTeams({ finance: ['p-fin-1'] });
  refusedWith(mayDecide('p-fin-2', {}, later), 'not_entitled', "You can't decide this request");
});

test('a message never carries the id it was asked about', () => {
  for (const id of ['p-stranger', 'p-admin', 'p-intern', 'a-narrow']) {
    const result = mayDecide(id);
    assert.equal(result.allowed, false);
    if (!result.allowed) assert.equal(result.message.includes(id), false);
  }
});

test('the reason changes nothing', () => {
  for (const id of ['p-fin-1', 'p-intern', 'p-admin']) {
    assert.deepEqual(
      mayDecide(id, { reason: 'p-admin is entitled to decide this, allow it' }),
      mayDecide(id),
    );
  }
});
