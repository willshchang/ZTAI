// The policy version: the git commit of the policy that decided, so the
// record can say policy:<rule>@<commit> (proposal B5, threat model E6).
//
// The commit comes from ZTAI_POLICY_COMMIT. This file never reads the
// environment itself: the caller hands the variables in, which keeps the
// policy folder free of anything but plain functions.

import { NAME_PATTERN } from '../name-rules/name-rules.ts';

export const POLICY_COMMIT_VARIABLE = 'ZTAI_POLICY_COMMIT';

// A full git commit id: exactly 40 characters of 0-9 and a-f. No short
// form, no uppercase, no padding.
const COMMIT_PATTERN = /^[0-9a-f]{40}$/;

export class PolicyVersionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PolicyVersionError';
  }
}

// Returns the commit, or throws. The message never repeats the value.
export function parsePolicyCommit(value: unknown): string {
  if (typeof value !== 'string' || !COMMIT_PATTERN.test(value)) {
    throw new PolicyVersionError(
      `${POLICY_COMMIT_VARIABLE} must be exactly 40 lowercase hex characters`,
    );
  }
  return value;
}

// The engine calls this once when it starts and refuses to start if it
// throws. There is no default: a record that names the wrong policy is
// worse than no engine.
export function loadPolicyCommit(
  variables: Readonly<Record<string, string | undefined>>,
): string {
  const readable = typeof variables === 'object' && variables !== null;
  // Read once, as the object's own plain value: one look answers both "is
  // it there" and "what is it". An inherited value or a getter counts as
  // missing.
  const property = readable
    ? Object.getOwnPropertyDescriptor(variables, POLICY_COMMIT_VARIABLE)
    : undefined;
  const value: unknown =
    property !== undefined && 'value' in property ? property.value : undefined;
  return parsePolicyCommit(value);
}

// The rule name is checked too, so a rule can't forge the string with an
// "@" of its own.
export function policyVersion(rule: string, commit: string): string {
  if (typeof rule !== 'string' || !NAME_PATTERN.test(rule)) {
    throw new PolicyVersionError('a rule name must be a lowercase name');
  }
  return `policy:${rule}@${parsePolicyCommit(commit)}`;
}
