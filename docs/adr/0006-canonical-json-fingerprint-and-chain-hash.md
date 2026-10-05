# 0006. Canonical JSON, the fingerprint and the chain hash

**Status:** Accepted  
**Date:** October 4, 2026  
**Source:** Proposal B4 and B6, threat model P3, E1 and E2, the M1 plan

## Context

Two things in the engine are hashes over data:

- **The fingerprint** proves that what the approver saw is what runs (B4).
- **The chain hash** links each record entry to the one before it, so an edit or a delete shows (B6).

A hash is only useful if the same data always gives the same bytes. JSON does not promise that: `{"a":1,"b":2}` and `{"b":2,"a":1}` are the same data and different bytes. So both hashes need one fixed way to write a value down. That is canonical JSON.

RFC 8785 (JSON Canonicalization Scheme, JCS) is the standard for it: keys sorted, no whitespace, fixed string escaping, fixed number format. https://www.rfc-editor.org/rfc/rfc8785

## Decision

**Canonical JSON: the RFC 8785 rules on a limited set of values, in our own code.**

Allowed values: strings, integers in JavaScript's safe range, booleans, null, arrays, and objects with string keys. Anything else is refused, not converted: floats, `NaN`, infinities, `undefined`, dates, big integers, functions, strings that are not well-formed Unicode, and objects with a prototype other than a plain object's.

- Keys are sorted by UTF-16 code unit, as the RFC says.
- No whitespace between tokens.
- Strings are escaped as the RFC says.
- With integers only, the RFC's number rule (ECMAScript number formatting) gives plain digits, so the hard part of the standard never applies.

It is about 40 lines with no dependency, checked against the RFC's own sample values. The `canonicalize` npm package implements the full standard and is the fallback if we ever need floats.

**Hash: SHA-256**, from Node's built-in `node:crypto`. https://nodejs.org/api/crypto.html

**The fingerprint** is the SHA-256 of the canonical JSON of exactly three things: the action, its parameters, and the blast radius list shown to the approver.

Never inside the fingerprint: the reason, any note, any summary, any model-written text, the requester's display name. They are shown to the approver but can't change what is approved.

**The chain hash.** Each record entry stores `body`, the canonical JSON of the entry (tenant, sequence number, event type, request id, time, payload), exactly as it was hashed.

    hash = SHA-256( prev_hash bytes || UTF-8 bytes of body )

- `prev_hash` is the `hash` of the entry before it in the same tenant.
- **The first entry.** For sequence number 1 in a tenant, `prev_hash` is 32 zero bytes (64 zeros in hex). It is a fixed, public value, not a secret.
- `UNIQUE (tenant_id, seq)` and `UNIQUE (tenant_id, prev_hash)` mean two entries can't follow the same one. So a chain can't fork, and a tenant can have only one first entry.
- `verifyChain` reads the entries in order, recomputes each hash from the stored `body` and `prev_hash`, and reports the first entry that does not match or does not link.

## Consequences

- The fingerprint and the record can be checked by anyone with the data and this page, in any language.
- Values the canonical form can't hold must be turned into strings or integers at intake: a date becomes an ISO 8601 string, money becomes minor units as an integer. Input that can't be written one way only is refused (default deny).
- Storing `body` as text means verification never depends on how Postgres prints JSON.
- The chain shows tampering, it does not prevent it: someone who can rewrite the whole table can rewrite every hash after the edit. Copying the chain head to immutable storage answers that later (threat model E3).
- Own code in the fingerprint path gets tests, a mutation sweep, and the RFC's samples as fixed cases.
- A change to any rule here changes every hash. That needs a new ADR and a version marker in the record, not an edit to this file.
