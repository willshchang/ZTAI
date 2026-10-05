// Canonical JSON: one exact string for a value, so the same data always gives
// the same bytes to hash. These are the RFC 8785 rules on the limited value
// set in ADR 0006: strings, safe integers, booleans, null, arrays and plain
// objects. Anything else is refused, never converted (default deny).
// https://www.rfc-editor.org/rfc/rfc8785
// docs/adr/0006-canonical-json-fingerprint-and-chain-hash.md
//
// Duplicate keys can't be seen here: a JavaScript object never holds two keys
// with the same name. Refusing them is the job of whatever reads the raw JSON
// text (M1b, threat model E12).

export type CanonicalValue =
  | string
  | number
  | boolean
  | null
  | readonly CanonicalValue[]
  | CanonicalObject;

export interface CanonicalObject {
  readonly [key: string]: CanonicalValue;
}

export class CanonicalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CanonicalError';
  }
}

// How many arrays and objects may sit inside each other. A value that
// contains itself would go on forever, so the cap refuses that too.
const MAX_DEPTH = 32;

export function canonicalize(value: unknown): string {
  return write(value, 1);
}

function write(value: unknown, depth: number): string {
  if (value === null) return 'null';
  if (value === true) return 'true';
  if (value === false) return 'false';
  if (typeof value === 'string') return writeString(value);
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new CanonicalError('a number must be a safe integer');
    }
    // Plain digits. -0 comes out as "0", as the RFC says.
    return String(value);
  }
  if (typeof value !== 'object') {
    throw new CanonicalError(`a value of type ${typeof value} is not allowed`);
  }
  if (depth > MAX_DEPTH) {
    throw new CanonicalError(`nested deeper than ${MAX_DEPTH} levels`);
  }
  if (Array.isArray(value)) return writeArray(value, depth);
  return writeObject(value, depth);
}

// JSON.stringify escapes a string exactly as the RFC asks (the RFC points at
// the ECMAScript rule). It would also quietly escape half of a surrogate
// pair, which the RFC says is an error, so that is checked first.
function writeString(value: string): string {
  if (!value.isWellFormed()) {
    throw new CanonicalError('a string must be well-formed Unicode');
  }
  return JSON.stringify(value);
}

function writeArray(value: readonly unknown[], depth: number): string {
  if (Object.getPrototypeOf(value) !== Array.prototype) {
    throw new CanonicalError('an array must be a plain array');
  }
  const items: string[] = [];
  for (let i = 0; i < value.length; i += 1) {
    items.push(write(ownData(value, String(i)), depth + 1));
  }
  // The indexes plus `length`. Anything more is an extra property.
  if (Reflect.ownKeys(value).length !== value.length + 1) {
    throw new CanonicalError('an array must hold its items and nothing else');
  }
  return `[${items.join(',')}]`;
}

function writeObject(value: object, depth: number): string {
  if (Object.getPrototypeOf(value) !== Object.prototype) {
    throw new CanonicalError('an object must be a plain object');
  }
  const names: string[] = [];
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') {
      throw new CanonicalError('an object key must be a string');
    }
    names.push(key);
  }
  // With no compare function, sort orders strings by UTF-16 code unit, which
  // is the order the RFC asks for.
  names.sort();
  const members = names.map(
    (name) => `${writeString(name)}:${write(ownData(value, name), depth + 1)}`,
  );
  return `{${members.join(',')}}`;
}

// Reads one own property without running any code: a getter is refused, and
// so is a missing index (a hole in an array) or a hidden property.
function ownData(holder: object, key: string): unknown {
  const property = Object.getOwnPropertyDescriptor(holder, key);
  if (property === undefined) {
    throw new CanonicalError('an array must not have holes');
  }
  if (!('value' in property) || property.enumerable !== true) {
    throw new CanonicalError('a property must be a plain, visible value');
  }
  return property.value;
}
