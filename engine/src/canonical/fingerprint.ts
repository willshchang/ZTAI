// The fingerprint: a SHA-256 over the canonical JSON of exactly three things,
// the action, its parameters and the blast radius list shown to the approver
// (ADR 0006). It proves that what the approver saw is what runs.
//
// The reason, notes, summaries, model-written text and who is asking are
// never inside it, so none of them can change what is approved (threat
// model P3).
// https://nodejs.org/api/crypto.html

import { createHash } from 'node:crypto';

import type { Request } from '../request/types.ts';
import { CanonicalError, canonicalize } from './canonical.ts';
import type { CanonicalObject } from './canonical.ts';

export interface FingerprintInput {
  readonly action: string;
  readonly params: CanonicalObject;
  readonly blast_radius: readonly string[];
}

// Returns 64 lowercase hex characters. Throws CanonicalError on anything
// canonical JSON refuses.
export function fingerprint(input: FingerprintInput): string {
  const { action, params, blast_radius } = input;
  if (typeof action !== 'string') {
    throw new CanonicalError('the action must be a string');
  }
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    throw new CanonicalError('the parameters must be an object');
  }
  if (
    !Array.isArray(blast_radius) ||
    !blast_radius.every((line) => typeof line === 'string')
  ) {
    throw new CanonicalError('the blast radius must be a list of strings');
  }
  // Built key by key, so nothing else on the input can reach the hash. The
  // blast radius keeps its order: it is the order the approver saw.
  const hashed = { action, params, blast_radius };
  return createHash('sha256').update(canonicalize(hashed), 'utf8').digest('hex');
}

// Takes the action and the parameters from a request and nothing else.
export function fingerprintRequest(
  request: Request,
  blast_radius: readonly string[],
): string {
  return fingerprint({
    action: request.action,
    params: request.params,
    blast_radius,
  });
}
