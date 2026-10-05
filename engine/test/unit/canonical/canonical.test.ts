// Canonical JSON against the RFC 8785 sample values, plus one refusal test
// for each kind of value ADR 0006 keeps out.
// https://www.rfc-editor.org/rfc/rfc8785

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CanonicalError, canonicalize } from '../../../src/canonical/canonical.ts';

function refuses(value: unknown): void {
  assert.throws(() => canonicalize(value), CanonicalError);
}

// RFC 8785 section 3.2.3, the input exactly as printed there.
const RFC_SORTING_INPUT = String.raw`{
  "\u20ac": "Euro Sign",
  "\r": "Carriage Return",
  "\ufb33": "Hebrew Letter Dalet With Dagesh",
  "1": "One",
  "\ud83d\ude00": "Emoji: Grinning Face",
  "\u0080": "Control",
  "\u00f6": "Latin Small Letter O With Diaeresis"
}`;

// RFC 8785 section 3.2.2, the input exactly as printed there.
const RFC_SAMPLE_INPUT = String.raw`{
  "numbers": [333333333.33333329, 1E30, 4.50,
              2e-3, 0.000000000000000000000000001],
  "string": "\u20ac$\u000F\u000aA'\u0042\u0022\u005c\\\"\/",
  "literals": [null, true, false]
}`;

test('RFC 3.2.3: keys are sorted by UTF-16 code unit', () => {
  const expected =
    '{"\\r":"Carriage Return",' +
    '"1":"One",' +
    '"\u0080":"Control",' +
    '"\u00f6":"Latin Small Letter O With Diaeresis",' +
    '"\u20ac":"Euro Sign",' +
    '"\ud83d\ude00":"Emoji: Grinning Face",' +
    '"\ufb33":"Hebrew Letter Dalet With Dagesh"}';
  assert.equal(canonicalize(JSON.parse(RFC_SORTING_INPUT)), expected);
});

test('RFC 3.2.2: the string and literals members give the RFC bytes', () => {
  const { string, literals } = JSON.parse(RFC_SAMPLE_INPUT);
  const expected =
    '{"literals":[null,true,false],"string":"\u20ac' +
    String.raw`$\u000f\nA'B\"\\\\\"/"}`;
  assert.equal(canonicalize({ string, literals }), expected);
});

test('RFC 3.2.2: the full sample is refused, because it holds floats', () => {
  refuses(JSON.parse(RFC_SAMPLE_INPUT));
});

test('integers are written as plain digits', () => {
  assert.equal(canonicalize(0), '0');
  assert.equal(canonicalize(-0), '0');
  assert.equal(canonicalize(-42), '-42');
  assert.equal(canonicalize(Number.MAX_SAFE_INTEGER), '9007199254740991');
  assert.equal(canonicalize(Number.MIN_SAFE_INTEGER), '-9007199254740991');
});

test('a number that is not a safe integer is refused', () => {
  refuses(1.5);
  refuses(2 ** 53);
  refuses(-(2 ** 53));
  refuses(NaN);
  refuses(Infinity);
  refuses(-Infinity);
  refuses({ amount: 0.1 });
  refuses([1, 2.5]);
});

test('undefined is refused, not skipped', () => {
  refuses(undefined);
  refuses({ a: undefined });
  refuses([undefined]);
});

test('an object that is not a plain object is refused', () => {
  class Point {
    x = 1;
  }
  refuses(new Date(0));
  refuses(new Map());
  refuses(new Set());
  refuses(new Point());
  refuses(Object.create(null));
  refuses({ when: new Date(0) });
});

test('a bigint, a function and a symbol are refused', () => {
  refuses(1n);
  refuses(() => 1);
  refuses(Symbol('s'));
  refuses({ a: 1n });
});

test('a symbol key is refused', () => {
  refuses({ a: 1, [Symbol('s')]: 2 });
});

test('a getter is refused, and is not run', () => {
  let ran = false;
  const value = Object.defineProperty({}, 'a', {
    enumerable: true,
    get() {
      ran = true;
      return 1;
    },
  });
  refuses(value);
  assert.equal(ran, false);
});

test('a hidden (non-enumerable) property is refused', () => {
  refuses(Object.defineProperty({ a: 1 }, 'b', { value: 2, enumerable: false }));
});

test('an array with a hole is refused', () => {
  const holed = [1, 2, 3];
  delete holed[1];
  refuses(holed);
  refuses(new Array(2));
});

test('an array with an extra property is refused', () => {
  const extra = Object.assign([1, 2], { note: 'x' });
  refuses(extra);
  // A hole and an extra property together must not cancel out.
  const both = Object.assign([1, 2], { note: 'x' });
  delete both[0];
  refuses(both);
});

test('an array that is not a plain array is refused', () => {
  class List extends Array<number> {}
  refuses(List.from([1, 2]));
  refuses({ items: List.from([1]) });
});

test('a string that is not well-formed Unicode is refused', () => {
  refuses('\ud83d');
  refuses('a\udc00b');
  refuses({ a: '\ud83d' });
  refuses(['\ud83d']);
});

test('a key that is not well-formed Unicode is refused', () => {
  refuses({ '\ud83d': 1 });
});

test('nesting is allowed to 32 levels and refused at 33', () => {
  const nest = (levels: number): unknown => {
    let value: unknown = [];
    for (let i = 1; i < levels; i += 1) value = [value];
    return value;
  };
  assert.equal(canonicalize(nest(32)), '['.repeat(32) + ']'.repeat(32));
  refuses(nest(33));
});

test('a value that contains itself is refused cleanly', () => {
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  refuses(loop);
  const ring: unknown[] = [];
  ring.push(ring);
  refuses(ring);
});

test('the same data gives the same string, whatever the key order', () => {
  const one = { b: 2, a: 1, c: { z: [true, null], y: 'x' } };
  const two = { c: { y: 'x', z: [true, null] }, a: 1, b: 2 };
  const expected = '{"a":1,"b":2,"c":{"y":"x","z":[true,null]}}';
  assert.equal(canonicalize(one), expected);
  assert.equal(canonicalize(two), expected);
});

test('array order is kept', () => {
  assert.equal(canonicalize([3, 1, 2]), '[3,1,2]');
  assert.notEqual(canonicalize(['a', 'b']), canonicalize(['b', 'a']));
});

test('there is no whitespace between tokens', () => {
  const text = canonicalize({ a: [1, 2, { b: null }], c: 'd' });
  assert.equal(text, '{"a":[1,2,{"b":null}],"c":"d"}');
  assert.doesNotMatch(text, /\s/);
});

test('empty values', () => {
  assert.equal(canonicalize({}), '{}');
  assert.equal(canonicalize([]), '[]');
  assert.equal(canonicalize(''), '""');
});

test('a __proto__ key from JSON.parse is kept as an ordinary key', () => {
  const parsed = JSON.parse('{"__proto__": {"admin": true}, "a": 1}');
  assert.equal(canonicalize(parsed), '{"__proto__":{"admin":true},"a":1}');
});

test('strings are not normalised: composed and decomposed forms differ', () => {
  assert.notEqual(canonicalize('\u00e9'), canonicalize('e\u0301'));
});
