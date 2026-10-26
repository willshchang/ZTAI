// The registry: the one way from a request to a decision.
//
// It keeps the type policies where nothing outside can reach them and only
// hands out functions that run the base rules around them. So a request
// type can't be registered without the base rules, and a new type is
// covered by them the day it is added.

import {
  BASE_FRICTION_CODES,
  evaluateWithBase,
  mayDecideWithBase,
  readFrictionFlags,
  toPolicyInput,
} from './base.ts';
import { NAME_PATTERN } from '../name-rules/name-rules.ts';
import type { Facts, MayDecideResult, PolicyResult, TypePolicy } from './types.ts';

export class RegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RegistryError';
  }
}

// Both functions answer for any input. A request that is not the shape the
// validator produces is blocked, and so is one whose type policy throws.
// The only error they let out is PolicyFactsError, when the directory
// itself fails; it names the step and keeps the original error as cause.
export interface Registry {
  // state is the engine state with the kill switch input. A missing or
  // unreadable state is read as paused.
  evaluate(request: unknown, facts: Facts, state: unknown): PolicyResult;
  mayDecide(request: unknown, decider: unknown, facts: Facts): MayDecideResult;
  types(): readonly string[];
}

// Reads one own property without running any code of the caller's: a
// getter, or a value that is only inherited, counts as missing.
function ownValue(holder: unknown, key: string): unknown {
  if (typeof holder !== 'object' || holder === null) return undefined;
  try {
    const property = Object.getOwnPropertyDescriptor(holder, key);
    return property !== undefined && 'value' in property ? property.value : undefined;
  } catch {
    // Only a Proxy can throw here. It counts as missing.
    return undefined;
  }
}

export function createRegistry(policies: readonly TypePolicy[]): Registry {
  const byType = new Map<string, TypePolicy>();
  for (const policy of policies) {
    const { type, fallback, create, friction_flags } = policy;
    if (typeof type !== 'string' || !NAME_PATTERN.test(type)) {
      throw new RegistryError('a request type must be a lowercase name');
    }
    if (byType.has(type)) {
      throw new RegistryError(`the request type ${type} is registered twice`);
    }
    if (fallback !== 'tenant_owner') {
      throw new RegistryError(`the request type ${type} has an unknown fallback`);
    }
    if (typeof create !== 'function') {
      throw new RegistryError(`the request type ${type} has no create function`);
    }
    // The friction flags the type may raise, as a checked and frozen copy.
    // The base rules refuse any flag on an answer that is not in it.
    // Only a list that is left out means "none": null is not a list.
    const declared = readFrictionFlags(friction_flags === undefined ? [] : friction_flags);
    if (declared === undefined) {
      throw new RegistryError(`the request type ${type} declares a friction flag that can't be read`);
    }
    const codes = declared.map((flag) => flag.code);
    if (new Set(codes).size !== codes.length) {
      throw new RegistryError(`the request type ${type} declares a friction code twice`);
    }
    if (codes.some((code) => BASE_FRICTION_CODES.includes(code))) {
      throw new RegistryError(`the request type ${type} declares a friction code of the base rules`);
    }
    // A copy, so changing the object that was passed in changes nothing
    // here. The function is the one registered, still tied to its object.
    // Only create is kept, never a decider: every evaluate and every
    // mayDecide call builds its own and drops it (base.ts), so a type
    // policy has no memory between calls.
    const kept = { type, fallback, friction_flags: declared };
    byType.set(type, Object.freeze({ ...kept, create: create.bind(policy) }));
  }
  const names: readonly string[] = Object.freeze([...byType.keys()]);

  // Read once. The request is read a single time, by toPolicyInput, into a
  // frozen copy. The type policy is picked from that copy's type and the
  // base rules get the same copy, never the request. So the type that picks
  // the policy is the type the rules check, whatever the request would say
  // if it were asked again.
  return Object.freeze({
    evaluate: (request: unknown, facts: Facts, state: unknown) => {
      const input = toPolicyInput(request);
      const policy = input === undefined ? undefined : byType.get(input.type);
      return evaluateWithBase(policy, input, facts, ownValue(state, 'auto_approvals_paused'));
    },
    mayDecide: (request: unknown, decider: unknown, facts: Facts) => {
      const input = toPolicyInput(request);
      const policy = input === undefined ? undefined : byType.get(input.type);
      return mayDecideWithBase(policy, input, decider, facts);
    },
    types: () => names,
  });
}
