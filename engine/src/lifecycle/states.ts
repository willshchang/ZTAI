// The request lifecycle (proposal B2): the states and the moves between them.
//
// This is the engine's copy. The database holds the same moves in
// request_transitions (engine/migrations/0003_lifecycle.sql) and refuses any
// other (ADR 0005, ADR 0013); engine/test/db/lifecycle.test.ts keeps the two
// equal, and engine/test/unit/lifecycle/states.test.ts keeps this copy equal
// to B2.
//
// Pure: no imports, no clock, nothing that changes after load.

export const STATES = Object.freeze([
  'received',
  'pending',
  'auto_approved',
  'blocked',
  'approved',
  'declined',
  'expired',
  'executing',
  'executed',
  'failed',
  'revoking',
  'revoke_failed',
  'reverted',
] as const);

export type State = (typeof STATES)[number];

export type Move = readonly [from: State, to: State];

function move(from: State, to: State): Move {
  return Object.freeze([from, to] as const);
}

// In the order a request goes through them, as B2 draws them.
export const TRANSITIONS: readonly Move[] = Object.freeze([
  move('received', 'pending'),
  move('received', 'auto_approved'),
  move('received', 'blocked'),
  move('pending', 'pending'),
  move('pending', 'approved'),
  move('pending', 'declined'),
  move('pending', 'expired'),
  move('approved', 'expired'),
  move('approved', 'executing'),
  move('auto_approved', 'executing'),
  move('executing', 'executed'),
  move('executing', 'failed'),
  move('executed', 'revoking'),
  move('revoking', 'reverted'),
  move('revoking', 'revoke_failed'),
  move('revoke_failed', 'revoking'),
  move('reverted', 'pending'),
]);

// True only for a listed move. Compared strictly, so a value that isn't one
// of the listed strings, such as an array or an object that turns into one,
// is no move.
export function isMove(from: unknown, to: unknown): boolean {
  return TRANSITIONS.some(([a, b]) => a === from && b === to);
}
