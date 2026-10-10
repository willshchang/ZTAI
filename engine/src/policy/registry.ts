// The registry: the one way from a request to a decision.
//
// It keeps the type policies where nothing outside can reach them and only
// hands out functions that run the base rules around them. So a request
// type can't be registered without the base rules, and a new type is
// covered by them the day it is added.

import type { Request } from '../request/types.ts';
import { evaluateWithBase, mayDecideWithBase } from './base.ts';
import { NAME_PATTERN } from './names.ts';
import type {
  Decider,
  Facts,
  MayDecideResult,
  PolicyResult,
  TypePolicy,
} from './types.ts';

export class RegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RegistryError';
  }
}

export interface Registry {
  // state is the engine state with the kill switch input. A missing or
  // unreadable state is read as paused.
  evaluate(request: Request, facts: Facts, state: unknown): PolicyResult;
  mayDecide(request: Request, decider: Decider, facts: Facts): MayDecideResult;
  types(): readonly string[];
}

function pausedOf(state: unknown): unknown {
  if (typeof state !== 'object' || state === null) return undefined;
  if (!Object.hasOwn(state, 'auto_approvals_paused')) return undefined;
  return (state as Record<string, unknown>).auto_approvals_paused;
}

export function createRegistry(policies: readonly TypePolicy[]): Registry {
  const byType = new Map<string, TypePolicy>();
  for (const policy of policies) {
    const { type, fallback, decide } = policy;
    if (typeof type !== 'string' || !NAME_PATTERN.test(type)) {
      throw new RegistryError('a request type must be a lowercase name');
    }
    if (byType.has(type)) {
      throw new RegistryError(`the request type ${type} is registered twice`);
    }
    if (fallback !== 'tenant_owner') {
      throw new RegistryError(`the request type ${type} has an unknown fallback`);
    }
    if (typeof decide !== 'function') {
      throw new RegistryError(`the request type ${type} has no decide function`);
    }
    // A copy, so changing the object that was passed in changes nothing
    // here. The function is the one registered, still tied to its object.
    byType.set(type, Object.freeze({ type, fallback, decide: decide.bind(policy) }));
  }
  const names: readonly string[] = Object.freeze([...byType.keys()]);

  return Object.freeze({
    evaluate: (request: Request, facts: Facts, state: unknown) =>
      evaluateWithBase(byType.get(request.type), request, facts, pausedOf(state)),
    mayDecide: (request: Request, decider: Decider, facts: Facts) =>
      mayDecideWithBase(byType.get(request.type), request, decider, facts),
    types: () => names,
  });
}
