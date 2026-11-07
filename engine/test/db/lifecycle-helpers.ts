// What the two lifecycle test files share: a request added as the app, the
// paths that walk it to each state, and a way to read a refusal's code.
// Not a test file. Feature M1-7 (intent/m1-database.md), ADR 0013.

import assert from 'node:assert/strict';

import type pg from 'pg';

import type { State } from '../../src/lifecycle/states.ts';

export const TENANT = 'tenant-life';

// What was asked, as the app adds it: the columns of its INSERT grant.
export const INSERT_REQUEST = `INSERT INTO requests (tenant_id, requester_kind, requester_id, type, action, params, on_behalf_of, reason)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`;

export interface Asked {
  readonly tenantId: string;
  readonly requesterKind: string;
  readonly requesterId: string;
  readonly type: string;
  readonly action: string;
  readonly params: string;
  readonly onBehalfOf: string | null;
  readonly reason: string;
}

export const ASKED: Asked = Object.freeze({
  tenantId: TENANT,
  requesterKind: 'person',
  requesterId: 'person-1',
  type: 'access',
  action: 'add_group_member',
  params: '{"group":"lab-group-standard","member":"person-1"}',
  onBehalfOf: null,
  reason: 'I need the standard group',
});

export function askedValues(asked: Asked): unknown[] {
  return [asked.tenantId, asked.requesterKind, asked.requesterId, asked.type, asked.action, asked.params, asked.onBehalfOf, asked.reason];
}

export async function addRequest(client: pg.Client, changes: Partial<Asked> = {}): Promise<string> {
  const result = await client.query(INSERT_REQUEST, askedValues({ ...ASKED, ...changes }));
  const id: unknown = result.rows[0]?.id;
  assert.equal(typeof id, 'string');
  return id as string;
}

// The moves after received that bring a request to each state. Executions
// come from an auto-approval, the policy path, except where a test says
// otherwise.
export const PATH: Readonly<Record<State, readonly State[]>> = Object.freeze({
  received: [],
  pending: ['pending'],
  auto_approved: ['auto_approved'],
  blocked: ['blocked'],
  approved: ['pending', 'approved'],
  declined: ['pending', 'declined'],
  expired: ['pending', 'expired'],
  executing: ['auto_approved', 'executing'],
  executed: ['auto_approved', 'executing', 'executed'],
  failed: ['auto_approved', 'executing', 'failed'],
  revoking: ['auto_approved', 'executing', 'executed', 'revoking'],
  revoke_failed: ['auto_approved', 'executing', 'executed', 'revoking', 'revoke_failed'],
  reverted: ['auto_approved', 'executing', 'executed', 'revoking', 'reverted'],
});

// To executed after a person's approval.
export const PERSON_PATH: readonly State[] = Object.freeze(['pending', 'approved', 'executing', 'executed']);

export function moveTo(client: pg.Client, id: string, state: string): Promise<pg.QueryResult> {
  return client.query('UPDATE requests SET state = $1 WHERE tenant_id = $2 AND id = $3', [state, TENANT, id]);
}

// Each step must pass and change exactly one row.
export async function walk(client: pg.Client, id: string, states: readonly string[]): Promise<void> {
  for (const state of states) {
    const result = await moveTo(client, id, state);
    assert.equal(result.rowCount, 1, `the move to ${state}`);
  }
}

export async function readRequest(client: pg.Client, id: string): Promise<{ state: string; execution_authorized_by: string | null }> {
  const result = await client.query('SELECT state, execution_authorized_by FROM requests WHERE tenant_id = $1 AND id = $2', [TENANT, id]);
  return result.rows[0] as { state: string; execution_authorized_by: string | null };
}

// 'ok', or the code the database answered with, and the constraint or the
// message when there is one.
export interface Outcome {
  readonly code: string;
  readonly constraint?: string;
  readonly message?: string;
}

export async function outcome(work: Promise<unknown>): Promise<Outcome> {
  try {
    await work;
    return { code: 'ok' };
  } catch (error) {
    const { code, constraint, message } = error as { code?: unknown; constraint?: unknown; message?: unknown };
    return {
      code: typeof code === 'string' ? code : 'no code',
      ...(typeof constraint === 'string' ? { constraint } : {}),
      ...(typeof message === 'string' ? { message } : {}),
    };
  }
}

export async function codeOf(work: Promise<unknown>): Promise<string> {
  return (await outcome(work)).code;
}
