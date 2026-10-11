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
export const NAME = /^[a-z][a-z0-9_]{0,63}$/;
// An id (requester.id, on_behalf_of) is 1 to 255 printable ASCII characters
// with no spaces. OpenID Connect Core says the sub claim "MUST NOT exceed 255
// ASCII characters", so an Entra oid, an Okta id or a Google sub all fit:
// https://openid.net/specs/openid-connect-core-1_0.html
// Nothing invisible can sit in an id: no line break, no blank id, no
// right-to-left override that flips how a name reads on an approval card
// (threat model P12).
export const ID = /^[\x21-\x7E]{1,255}$/;
const ID_RULE = 'must be 1 to 255 printable ASCII characters with no spaces';
// Counted in UTF-16 code units, as JavaScript counts them.
const MAX_REASON_LENGTH = 2000;
// Keys that can reach an object's prototype if a later step copies params
// carelessly. Refused anywhere inside params.
const FORBIDDEN_KEYS: readonly string[] = ['__proto__', 'constructor', 'prototype'];
// Control characters (Unicode category Cc: line breaks, tabs and the like),
// invisible formatting characters (Cf: zero-width characters, the
// right-to-left override, tag characters) and the line and paragraph
// separators (Zl, Zp: U+2028, U+2029). Letters of any language pass. Known
// limits, in threat model P12: Cf also holds the joiners and direction
// marks that Persian, Arabic, Hebrew and several Indic scripts use, so
// those are refused; and the no-break space passes.
// https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Regular_expressions/Unicode_character_class_escape
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const HIDDEN_RULE = 'a control or invisible character';
// What free text needs and the reason may keep: a line break, a Windows
// line break and a tab. A carriage return on its own is not one of them.
const REASON_BREAKS = /\r\n|\n|\t/g;
// A name the sender wrote is only put in a message when it is short,
// printable ASCII. Otherwise the message would carry the very characters
// the checks refuse.
const SHOWABLE = /^[\x20-\x7E]{1,64}$/;
// A params key goes into a path unquoted, so the rule is tighter: no
// spaces, dots or brackets, or a key could be written to read like a
// message or like the "(key)" placeholder.
const PATH_KEY = /^[A-Za-z0-9_-]{1,64}$/;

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
      errors.push(
        SHOWABLE.test(field)
          ? `${label} has an unknown field ${JSON.stringify(field)}`
          : `${label} has an unknown field`,
      );
    }
  }
}

// Walks params through every object and array. Messages name the path and
// the rule, never a value.
function checkParams(value: unknown, path: string, errors: string[]): void {
  if (typeof value === 'string') {
    if (HIDDEN.test(value)) errors.push(`${path} holds ${HIDDEN_RULE}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => checkParams(item, `${path}[${index}]`, errors));
    return;
  }
  if (!isObject(value)) return;
  for (const key of Object.keys(value)) {
    const here = PATH_KEY.test(key) ? `${path}.${key}` : `${path}.(key)`;
    if (FORBIDDEN_KEYS.includes(key)) {
      errors.push(`${here} is a key that is not allowed`);
    }
    if (HIDDEN.test(key)) {
      errors.push(`${path} has a key that holds ${HIDDEN_RULE}`);
    }
    checkParams(value[key], here, errors);
  }
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && ID.test(value);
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
    errors.push(`requester.id ${ID_RULE}`);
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
  } else {
    checkParams(params, 'params', errors);
  }
  const hasOnBehalfOf = Object.hasOwn(copy, 'on_behalf_of');
  if (hasOnBehalfOf && !isId(on_behalf_of)) {
    errors.push(`on_behalf_of ${ID_RULE}`);
  }
  if (
    typeof reason !== 'string' ||
    reason.trim().length < 1 ||
    reason.length > MAX_REASON_LENGTH
  ) {
    errors.push(`reason must be a string of 1 to ${MAX_REASON_LENGTH} characters`);
  } else if (HIDDEN.test(reason.replace(REASON_BREAKS, ''))) {
    errors.push(`reason holds ${HIDDEN_RULE} (line breaks and tabs are allowed)`);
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
