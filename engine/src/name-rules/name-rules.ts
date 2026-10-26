// The two text rules and the role name that policy and the directory share.
// The two rules are the same ones the request validator uses
// (request/validate.ts), copied so policy imports no value from the
// validator; a test fails if the copies drift (name-rules.test.ts). They
// live in their own module, which imports nothing, so policy and the
// directory never import a value from each other (registry M-3).

// A request type, a rule, a team or a role: lowercase letters, digits and
// underscores, starting with a letter, 64 at most. Plain ASCII, so two names
// can't look alike and differ.
export const NAME_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;

// An id: 1 to 255 printable ASCII characters with no spaces (threat model
// P12). Ids are compared as exact strings and never changed first: no
// lowercasing, no trimming. To the engine an id is an opaque string: it
// never reads meaning from one. What an id is built from (from M1b, the
// token's tid plus oid) is known only to the Entra adapter.
export const ID_PATTERN = /^[\x21-\x7E]{1,255}$/;

// The role that makes a person a tenant Owner. One name for two readers:
// the directory lists who holds it (the fallback deciders), and Agent
// permission refuses an agent that aims at someone who holds it.
export const OWNER_ROLE = 'owner';
