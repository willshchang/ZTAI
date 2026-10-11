// Strictest wins: blocked beats escalation, escalation beats auto_approve.
// This is how "Blocked always wins" holds (proposal B5): one rule that says
// blocked ends it, whatever any other rule says.

import type { Outcome } from './types.ts';

export const RULE_PAUSED = 'escalated_auto_approvals_paused';
export const RULE_NO_OUTCOME = 'blocked_no_outcome';
export const RULE_UNKNOWN_TIER = 'blocked_unknown_tier';

const STRICTNESS: ReadonlyMap<string, number> = new Map([
  ['auto_approve', 0],
  ['escalation', 1],
  ['blocked', 2],
]);

// paused is the kill switch input. Only the exact value false means "not
// paused": a missing or unreadable state fails toward a person. Paused
// turns an auto_approve into an escalation and never touches anything else.
export function combine(outcomes: readonly Outcome[], paused: unknown): Outcome {
  let winner: Outcome | undefined;
  let winnerRank = -1;
  for (const outcome of outcomes) {
    // Each outcome is read once, into a copy; the copy is what is ranked
    // and what is returned.
    const { tier, rule } = outcome;
    const rank = STRICTNESS.get(tier);
    // A tier this code doesn't know can't be ranked, so it is refused.
    if (rank === undefined) return { tier: 'blocked', rule: RULE_UNKNOWN_TIER };
    // On a tie the first outcome keeps the rule name.
    if (rank > winnerRank) {
      winner = { tier, rule };
      winnerRank = rank;
    }
  }
  // Nothing to combine means nothing said yes.
  if (winner === undefined) return { tier: 'blocked', rule: RULE_NO_OUTCOME };
  if (winner.tier === 'auto_approve' && paused !== false) {
    return { tier: 'escalation', rule: RULE_PAUSED };
  }
  return { tier: winner.tier, rule: winner.rule };
}
