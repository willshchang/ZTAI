// The one shape every request is turned into (proposal A5 step 2, B4).
// Field names are snake_case: the same names in the request body, the
// canonical JSON and the database columns.

import type { CanonicalObject } from '../canonical/canonical.ts';

export type RequesterKind = 'person' | 'agent';

// Who is asking. Never read from the request body: the caller supplies it
// (from M1b, out of the verified token).
export interface Requester {
  readonly kind: RequesterKind;
  readonly id: string;
}

// What the requester sends.
export interface RequestBody {
  readonly type: string;
  readonly action: string;
  readonly params: CanonicalObject;
  readonly on_behalf_of?: string;
  readonly reason: string;
}

export interface Request extends RequestBody {
  readonly requester: Requester;
}
