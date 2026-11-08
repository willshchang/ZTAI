-- A record event names a stored request of its own tenant, or none
-- (ADR 0013, threat model rows E2 and E18; the M1-7 plan's decision 3).
--
-- The key is the pair (tenant_id, request_id), so an event can't name
-- another tenant's request. With Postgres's default match, a row whose
-- request_id is null is not checked: some events have no stored request,
-- such as a pending cap refusal. No ON DELETE action: a request is never
-- removed (0003's requests_no_delete).
--
-- Each append takes a key-share lock on the request it names. That lock
-- conflicts only with FOR UPDATE, and a state change, which changes no key,
-- takes FOR NO KEY UPDATE, so an open append doesn't hold up a move of the
-- request it names: https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS
-- engine/test/db/lifecycle.test.ts fails if it does ("an open append that
-- names a request doesn't hold up a move of it").

ALTER TABLE record_chain
  ADD CONSTRAINT record_chain_request FOREIGN KEY (tenant_id, request_id) REFERENCES requests (tenant_id, id);
