// The fingerprint of a request: the action and the parameters it asks for,
// with the blast radius list shown to the approver (ADR 0006, threat model
// P3). The hash itself lives in fingerprint/fingerprint.ts.

import { fingerprint } from '../fingerprint/fingerprint.ts';
import type { Request } from './types.ts';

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
