// The decision record (proposal B6, ADR 0006, ADR 0011, threat model row E2):
// append an event to a tenant's chain, and check a chain.
//
// Each row stores body, the canonical JSON of exactly six fields, tenant_id,
// seq, event_type, request_id, at and payload, and
//   hash = SHA-256( prev_hash as 32 bytes || UTF-8 bytes of body )
// where prev_hash is the row before's hash, or 64 zeros for seq 1. Changing a
// field name or the formula changes every hash, so it needs a new ADR.
//
// The database holds the same rules (engine/migrations/0002_record_chain.sql):
// it refuses a row that doesn't link (ZT001) and any change to a stored row
// (ZT002). The per-tenant lock here is so that two writers both succeed; the
// database refuses a fork whether or not it was taken.
//
// Default deny: an event field that is missing, of the wrong type, outside its
// rule, or that canonical JSON can't write is refused by name. The event is
// read once into its own copy.

import { createHash } from 'node:crypto';

import { CanonicalError, canonicalize } from '../canonical/canonical.ts';
import type { CanonicalObject, CanonicalValue } from '../canonical/canonical.ts';
import { ID_PATTERN } from '../name-rules/name-rules.ts';

// The one thing the record needs from a transaction. The store's Tx fits it.
export interface Queryable {
  query(text: string, values: readonly unknown[]): Promise<{ readonly rows: readonly unknown[] }>;
}

export class RecordInputError extends Error {
  override readonly name = 'RecordInputError';
}

// A row the database handed back that isn't the shape this file reads.
export class RecordReadError extends Error {
  override readonly name = 'RecordReadError';
}

export const ZERO_HASH = '0'.repeat(64);
export const EVENT_TYPE = /^[a-z][a-z_]*(\.[a-z][a-z_]*)+$/;
export const MAX_EVENT_TYPE_LENGTH = 64;
export const MAX_BODY_BYTES = 65536;
// An ISO time in UTC with milliseconds, the form Date.prototype.toISOString
// writes. It must also read back the same, so 2026-02-30 is refused.
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const HEX64 = /^[0-9a-f]{64}$/;
const SEQ_TEXT = /^[1-9][0-9]{0,15}$/;
// The first number of pg_advisory_xact_lock(int4, int4) for an append. Other
// locks in the engine take other numbers.
export const RECORD_LOCK_CLASS = 1;

const EVENT_FIELDS = ['tenantId', 'eventType', 'requestId', 'at', 'payload'] as const;
const BODY_FIELDS = ['at', 'event_type', 'payload', 'request_id', 'seq', 'tenant_id'] as const;

export interface EventInput {
  readonly tenantId: string;
  readonly eventType: string;
  readonly requestId: string | null;
  readonly at: string;
  readonly payload: CanonicalObject;
}

export interface Appended {
  readonly seq: number;
  readonly hash: string;
}

// One stored row, as checkChain reads it.
export interface ChainRow {
  readonly tenantId: string;
  readonly seq: number;
  readonly eventType: string;
  readonly requestId: string | null;
  readonly body: string;
  readonly prevHash: string;
  readonly hash: string;
}

export type ChainProblem = 'seq' | 'link' | 'hash' | 'body' | 'columns' | 'unreadable';

export type ChainCheck =
  | { readonly ok: true; readonly count: number }
  | { readonly ok: false; readonly seq: number; readonly reason: ChainProblem };

export function chainHash(prevHash: string, body: string): string {
  return createHash('sha256').update(Buffer.from(prevHash, 'hex')).update(body, 'utf8').digest('hex');
}

// The lock's second number, from the tenant id: the first 4 bytes of its
// SHA-256, so the key comes from this code and not from a Postgres function.
export function lockKey(tenantId: string): number {
  return createHash('sha256').update(tenantId, 'utf8').digest().readInt32BE(0);
}

function own(holder: object, name: string): unknown {
  const property = Object.getOwnPropertyDescriptor(holder, name);
  if (property === undefined) throw new RecordInputError(`The event has no ${name}.`);
  if (!('value' in property)) throw new RecordInputError(`The event's ${name} must be a plain value.`);
  return property.value;
}

const NUL = String.fromCharCode(0);

// True when a key or a text anywhere in a parsed JSON value holds U+0000.
function holdsNul(value: unknown): boolean {
  if (typeof value === 'string') return value.includes(NUL);
  if (Array.isArray(value)) return value.some(holdsNul);
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).some(([key, item]) => key.includes(NUL) || holdsNul(item));
  }
  return false;
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

// The event, read once into a frozen copy. The payload is kept as its
// canonical text and parsed back, so nothing of the caller's object is read
// again.
export function readEvent(input: unknown): EventInput & { readonly payloadText: string } {
  if (typeof input !== 'object' || input === null || Object.getPrototypeOf(input) !== Object.prototype) {
    throw new RecordInputError('The event must be a plain object.');
  }
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key !== 'string' || !(EVENT_FIELDS as readonly string[]).includes(key)) {
      throw new RecordInputError('The event has a field the record does not take.');
    }
  }
  const tenantId = own(input, 'tenantId');
  if (!isId(tenantId)) throw new RecordInputError('The tenant id must be 1 to 255 printable ASCII characters with no space.');
  const eventType = own(input, 'eventType');
  if (typeof eventType !== 'string' || eventType.length > MAX_EVENT_TYPE_LENGTH || !EVENT_TYPE.test(eventType)) {
    throw new RecordInputError(`The event type must match ${String(EVENT_TYPE)}, ${MAX_EVENT_TYPE_LENGTH} characters at most.`);
  }
  const requestId = own(input, 'requestId');
  if (requestId !== null && !isId(requestId)) {
    throw new RecordInputError('The request id must be null, or 1 to 255 printable ASCII characters with no space.');
  }
  const at = own(input, 'at');
  if (typeof at !== 'string' || !AT.test(at) || Number.isNaN(Date.parse(at)) || new Date(at).toISOString() !== at) {
    throw new RecordInputError('The time must be an ISO time in UTC with milliseconds, such as 2026-11-05T12:00:00.000Z.');
  }
  const payload = own(input, 'payload');
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new RecordInputError('The payload must be an object.');
  }
  let payloadText: string;
  try {
    payloadText = canonicalize(payload);
  } catch (error) {
    throw new RecordInputError(`The payload can't be written as canonical JSON: ${error instanceof CanonicalError ? error.message : 'it could not be read'}.`);
  }
  const parsed: unknown = JSON.parse(payloadText);
  // Canonical JSON writes U+0000 as an escape, but the database's jsonb
  // refuses it in a string, so the link trigger would refuse the row as
  // ZT001 and an input problem would be logged as record.integrity (review
  // C-4 of #28). https://www.postgresql.org/docs/current/datatype-json.html
  if (holdsNul(parsed)) throw new RecordInputError('The payload holds the character U+0000, which the record can\'t store.');
  return Object.freeze({
    tenantId,
    eventType,
    requestId,
    at,
    payload: parsed as CanonicalObject,
    payloadText,
  });
}

// The canonical body of one row.
export function bodyOf(event: EventInput, seq: number): string {
  return canonicalize({
    tenant_id: event.tenantId,
    seq,
    event_type: event.eventType,
    request_id: event.requestId,
    at: event.at,
    payload: event.payload,
  });
}

function readHead(rows: readonly unknown[]): { readonly seq: number; readonly hash: string } {
  if (rows.length === 0) return { seq: 0, hash: ZERO_HASH };
  const row = rows[0];
  if (rows.length !== 1 || typeof row !== 'object' || row === null) throw new RecordReadError('The last row could not be read.');
  const { seq, hash } = row as { seq?: unknown; hash?: unknown };
  if (typeof seq !== 'string' || !SEQ_TEXT.test(seq) || typeof hash !== 'string' || !HEX64.test(hash)) {
    throw new RecordReadError('The last row could not be read.');
  }
  const number = Number(seq);
  if (!Number.isSafeInteger(number)) throw new RecordReadError('The last row could not be read.');
  return { seq: number, hash };
}

// Appends one event to its tenant's chain, inside the caller's transaction.
export async function appendEvent(tx: Queryable, input: unknown): Promise<Appended> {
  const event = readEvent(input);
  await tx.query('SELECT pg_advisory_xact_lock($1::int4, $2::int4)', [RECORD_LOCK_CLASS, lockKey(event.tenantId)]);
  const last = await tx.query(
    'SELECT seq::text AS seq, hash FROM record_chain WHERE tenant_id = $1 ORDER BY seq DESC LIMIT 1',
    [event.tenantId],
  );
  const head = readHead(last.rows);
  const seq = head.seq + 1;
  if (!Number.isSafeInteger(seq)) throw new RecordInputError('The chain is full: the next seq is not a safe integer.');
  const body = bodyOf(event, seq);
  if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) {
    throw new RecordInputError(`The event is larger than ${MAX_BODY_BYTES} bytes as canonical JSON.`);
  }
  const hash = chainHash(head.hash, body);
  await tx.query(
    `INSERT INTO record_chain (tenant_id, seq, event_type, request_id, body, prev_hash, hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [event.tenantId, seq, event.eventType, event.requestId, body, head.hash, hash],
  );
  return Object.freeze({ seq, hash });
}

function parsedBody(body: string): Record<string, CanonicalValue> | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined;
  // Its text must be the canonical form of what it parses to. That also
  // catches a repeated key, which JSON.parse quietly drops.
  let canonical: string;
  try {
    canonical = canonicalize(parsed);
  } catch {
    return undefined;
  }
  if (canonical !== body) return undefined;
  const keys = Object.keys(parsed).sort();
  if (keys.length !== BODY_FIELDS.length || keys.some((key, index) => key !== BODY_FIELDS[index])) return undefined;
  const payload = (parsed as Record<string, unknown>)['payload'];
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return undefined;
  return parsed as Record<string, CanonicalValue>;
}

// Checks one tenant's rows, in seq order, and reports the first that fails.
export function checkChain(tenantId: string, rows: readonly ChainRow[]): ChainCheck {
  let expected = 1;
  let previous = ZERO_HASH;
  for (const row of rows) {
    if (row.seq !== expected) return Object.freeze({ ok: false, seq: row.seq, reason: 'seq' });
    if (row.prevHash !== previous) return Object.freeze({ ok: false, seq: row.seq, reason: 'link' });
    if (chainHash(row.prevHash, row.body) !== row.hash) return Object.freeze({ ok: false, seq: row.seq, reason: 'hash' });
    const body = parsedBody(row.body);
    if (body === undefined) return Object.freeze({ ok: false, seq: row.seq, reason: 'body' });
    if (
      row.tenantId !== tenantId ||
      body['tenant_id'] !== row.tenantId ||
      body['seq'] !== row.seq ||
      body['event_type'] !== row.eventType ||
      body['request_id'] !== row.requestId
    ) {
      return Object.freeze({ ok: false, seq: row.seq, reason: 'columns' });
    }
    expected += 1;
    previous = row.hash;
  }
  return Object.freeze({ ok: true, count: rows.length });
}

function readRow(raw: unknown): ChainRow | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { tenant_id, seq, event_type, request_id, body, prev_hash, hash } = raw as Record<string, unknown>;
  if (typeof tenant_id !== 'string' || typeof seq !== 'string' || !SEQ_TEXT.test(seq)) return undefined;
  if (typeof event_type !== 'string' || (request_id !== null && typeof request_id !== 'string')) return undefined;
  if (typeof body !== 'string' || typeof prev_hash !== 'string' || typeof hash !== 'string') return undefined;
  const number = Number(seq);
  if (!Number.isSafeInteger(number)) return undefined;
  return Object.freeze({ tenantId: tenant_id, seq: number, eventType: event_type, requestId: request_id, body, prevHash: prev_hash, hash });
}

// Reads a tenant's chain in one statement, each row once, and checks it.
export async function verifyChain(tx: Queryable, tenantId: string): Promise<ChainCheck> {
  if (!isId(tenantId)) throw new RecordInputError('The tenant id must be 1 to 255 printable ASCII characters with no space.');
  const result = await tx.query(
    `SELECT tenant_id, seq::text AS seq, event_type, request_id, body, prev_hash, hash
     FROM record_chain WHERE tenant_id = $1 ORDER BY seq`,
    [tenantId],
  );
  const rows: ChainRow[] = [];
  for (const raw of result.rows) {
    const row = readRow(raw);
    if (row === undefined) return Object.freeze({ ok: false, seq: rows.length + 1, reason: 'unreadable' });
    rows.push(row);
  }
  return checkChain(tenantId, Object.freeze(rows));
}
