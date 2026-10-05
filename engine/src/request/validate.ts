// Turns untrusted input into the one request shape, or refuses it with a
// list of reasons. Default deny: unknown fields, wrong types and anything
// canonical JSON can't hold are all refused.
//
// Whether a request type is known is not decided here. A well-formed type
// name passes, and policy blocks the ones it doesn't know (M1 plan, base
// rules).

import { CanonicalError, canonicalize } from '../canonical/canonical.ts';
import type { CanonicalObject } from '../canonical/canonical.ts';
import type { Request, Requester, RequesterKind } from './types.ts';

export type NormalizeResult =
  | { readonly ok: true; readonly request: Request }
  | { readonly ok: false; readonly errors: readonly string[] };

const REQUESTER_KINDS: readonly string[] = ['person', 'agent'];
const BODY_FIELDS: readonly string[] = [
  'type',
  'action',
  'params',
  'on_behalf_of',
  'reason',
];
// Lowercase letters, digits and underscores, starting with a letter, 64 at
// most. Plain ASCII, so two names can't look alike and differ.
const NAME = /^[a-z][a-z0-9_]{0,63}$/;
// Lengths are counted in UTF-16 code units, as JavaScript counts them.
const MAX_ID_LENGTH = 200;
const MAX_REASON_LENGTH = 2000;

// The requester is its own argument and is never read from the body, so a
// body can't claim to be someone else.
export function normalizeRequest(
  requester: unknown,
  body: unknown,
): NormalizeResult {
  const errors: string[] = [];
  const who = readRequester(requester, errors);
  const what = readBody(body, errors);
  if (errors.length > 0 || who === undefined || what === undefined) {
    return { ok: false, errors };
  }
  return { ok: true, request: { requester: who, ...what } };
}

// Canonical JSON refuses floats, getters, odd Unicode and the rest. Reading
// the canonical text back gives a fresh, plain copy, so nothing of the
// caller's object is passed through.
function plainCopy(value: unknown, label: string, errors: string[]): unknown {
  try {
    return JSON.parse(canonicalize(value));
  } catch (error) {
    if (!(error instanceof CanonicalError)) throw error;
    errors.push(`${label} is not canonical JSON: ${error.message}`);
    return undefined;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function refuseUnknownFields(
  value: Record<string, unknown>,
  allowed: readonly string[],
  label: string,
  errors: string[],
): void {
  for (const field of Object.keys(value)) {
    if (!allowed.includes(field)) {
      // The name is the sender's text: quoted and cut short before it is
      // put in a message.
      errors.push(`${label} has an unknown field ${JSON.stringify(field).slice(0, 80)}`);
    }
  }
}

function isId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= MAX_ID_LENGTH
  );
}

function readRequester(input: unknown, errors: string[]): Requester | undefined {
  const before = errors.length;
  const copy = plainCopy(input, 'requester', errors);
  if (copy === undefined) return undefined;
  if (!isObject(copy)) {
    errors.push('requester must be an object');
    return undefined;
  }
  refuseUnknownFields(copy, ['kind', 'id'], 'requester', errors);
  const { kind, id } = copy;
  if (typeof kind !== 'string' || !REQUESTER_KINDS.includes(kind)) {
    errors.push('requester.kind must be person or agent');
  }
  if (!isId(id)) {
    errors.push(`requester.id must be a string of 1 to ${MAX_ID_LENGTH} characters`);
  }
  if (errors.length > before) return undefined;
  return { kind: kind as RequesterKind, id: id as string };
}

function readBody(
  input: unknown,
  errors: string[],
): Omit<Request, 'requester'> | undefined {
  const before = errors.length;
  const copy = plainCopy(input, 'body', errors);
  if (copy === undefined) return undefined;
  if (!isObject(copy)) {
    errors.push('body must be an object');
    return undefined;
  }
  refuseUnknownFields(copy, BODY_FIELDS, 'body', errors);
  const { type, action, params, on_behalf_of, reason } = copy;
  if (typeof type !== 'string' || !NAME.test(type)) {
    errors.push('type must be a lowercase name (letters, digits, underscores)');
  }
  if (typeof action !== 'string' || !NAME.test(action)) {
    errors.push('action must be a lowercase name (letters, digits, underscores)');
  }
  if (!isObject(params)) {
    errors.push('params must be an object');
  }
  const hasOnBehalfOf = Object.hasOwn(copy, 'on_behalf_of');
  if (hasOnBehalfOf && !isId(on_behalf_of)) {
    errors.push(`on_behalf_of must be a string of 1 to ${MAX_ID_LENGTH} characters`);
  }
  if (
    typeof reason !== 'string' ||
    reason.trim().length < 1 ||
    reason.length > MAX_REASON_LENGTH
  ) {
    errors.push(`reason must be a string of 1 to ${MAX_REASON_LENGTH} characters`);
  }
  if (errors.length > before) return undefined;
  return {
    type: type as string,
    action: action as string,
    params: params as CanonicalObject,
    ...(hasOnBehalfOf ? { on_behalf_of: on_behalf_of as string } : {}),
    reason: reason as string,
  };
}
