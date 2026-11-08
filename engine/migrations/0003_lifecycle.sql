-- The request lifecycle (proposal B2, ADR 0005, ADR 0013, threat model row
-- E18).
--
-- request_transitions holds the moves B2 allows, the same for every tenant.
-- requests holds what was asked, its state, and which path led to its
-- execution (from auto_approved or from approved). The database holds which
-- moves exist, not who chose them: no decision or policy result is checked
-- behind a move into auto_approved or approved (review R1-1 of #29; M1-8 and
-- M1-9). The database, not only the engine, refuses:
-- - a move that isn't in request_transitions (ZT003),
-- - a new request that doesn't start as received, or that names an execution
--   (ZT004),
-- - a change to any column but the state (ZT005),
-- - a Revoke of an execution a person authorized (ZT006),
-- - a request deleted or truncated (ZT007),
-- - any change to request_transitions (ZT008).
-- Each is ZTAI's own code, which the store logs as lifecycle.integrity. The
-- app's grants hold ZT004, ZT005, ZT007 and ZT008 as well, so a widened grant
-- still meets the trigger. ZT003 and ZT006 are the triggers' alone: the app
-- may update the state, so the grant can't tell one move from another. The
-- owner can turn a trigger off; a migration that must change these tables
-- turns it off and on in its own transaction (ADR 0013).
--
-- The app's grants go to the group role ztai_app_group (ADR 0010).
--
-- The column checks mirror the engine's rules where SQL can say them: the id
-- rule (threat model row P12), the name rule and the reason's length
-- (engine/src/request/validate.ts). The validator's hidden-character rule
-- uses Unicode classes that Postgres's regular expressions don't have (the
-- M1-7 spike: '\p{Cc}' is refused as an invalid escape), so intake, the one
-- writer, holds it (registry #29 P-62).

CREATE TABLE request_transitions (
  from_state text NOT NULL CHECK (from_state IN (
    'received', 'pending', 'auto_approved', 'blocked', 'approved', 'declined', 'expired',
    'executing', 'executed', 'failed', 'revoking', 'revoke_failed', 'reverted')),
  to_state   text NOT NULL CHECK (to_state IN (
    'received', 'pending', 'auto_approved', 'blocked', 'approved', 'declined', 'expired',
    'executing', 'executed', 'failed', 'revoking', 'revoke_failed', 'reverted')),
  CONSTRAINT request_transitions_pkey PRIMARY KEY (from_state, to_state)
);

-- The B2 diagram, in the order a request goes through it. Kept equal to
-- TRANSITIONS in engine/src/lifecycle/states.ts by
-- engine/test/db/lifecycle.test.ts.
INSERT INTO request_transitions (from_state, to_state) VALUES
  ('received',      'pending'),        -- needs a person
  ('received',      'auto_approved'),  -- policy auto
  ('received',      'blocked'),        -- policy never
  ('pending',       'pending'),        -- Escalate or Circle back
  ('pending',       'approved'),       -- Approve
  ('pending',       'declined'),       -- Decline
  ('pending',       'expired'),        -- time ran out
  ('approved',      'expired'),        -- approval not used in time
  ('approved',      'executing'),
  ('auto_approved', 'executing'),
  ('executing',     'executed'),
  ('executing',     'failed'),         -- retries used up
  ('executed',      'revoking'),       -- Revoke (auto-approvals only)
  ('revoking',      'reverted'),       -- the opposite action worked
  ('revoking',      'revoke_failed'),  -- its retries used up
  ('revoke_failed', 'revoking'),       -- another try; never straight to reverted
  ('reverted',      'pending');        -- sent to a person

-- True when params repeats no top-level key: json keeps both of two keys
-- with the same name and jsonb keeps one, so two readers could see two
-- values (threat model row E12). A text that isn't a JSON object passes
-- here; requests_params_object refuses it. A CHECK can't hold a subquery,
-- hence a function: IMMUTABLE, with no side effects and its search_path
-- pinned. A CHECK runs it as whoever inserts, so the group may run it (the
-- M1-7 spike: without EXECUTE the app's insert gets 42501); nobody else.
CREATE FUNCTION request_params_keys_once(params text) RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog, public
AS $$
  SELECT CASE
    WHEN pg_input_is_valid(params, 'jsonb') AND jsonb_typeof(params::jsonb) = 'object'
      THEN (SELECT count(*) FROM json_object_keys(params::json)) = (SELECT count(*) FROM jsonb_object_keys(params::jsonb))
    ELSE true
  END
$$;

CREATE TABLE requests (
  tenant_id               text        NOT NULL CHECK (tenant_id ~ '^[!-~]{1,255}$'),
  id                      text        NOT NULL DEFAULT gen_random_uuid()::text CHECK (id ~ '^[!-~]{1,255}$'),
  requester_kind          text        NOT NULL CHECK (requester_kind IN ('person', 'agent')),
  requester_id            text        NOT NULL CHECK (requester_id ~ '^[!-~]{1,255}$'),
  type                    text        NOT NULL CHECK (type ~ '^[a-z][a-z0-9_]{0,63}$'),
  action                  text        NOT NULL CHECK (action ~ '^[a-z][a-z0-9_]{0,63}$'),
  params                  text        NOT NULL,
  on_behalf_of            text                 CHECK (on_behalf_of ~ '^[!-~]{1,255}$'),
  reason                  text        NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 2000 AND reason ~ '[^[:space:]]'),
  state                   text        NOT NULL DEFAULT 'received' CHECK (state IN (
    'received', 'pending', 'auto_approved', 'blocked', 'approved', 'declined', 'expired',
    'executing', 'executed', 'failed', 'revoking', 'revoke_failed', 'reverted')),
  execution_authorized_by text                 CHECK (execution_authorized_by IN ('policy', 'person')),
  created_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT requests_pkey PRIMARY KEY (tenant_id, id),
  -- The engine writes params as its canonical JSON. Kept as text, not jsonb,
  -- so the bytes the fingerprint covers are the bytes stored. 16384 bytes is
  -- a pick, not a measurement (registry #29 P-63).
  CONSTRAINT requests_params_size CHECK (octet_length(params) <= 16384),
  CONSTRAINT requests_params_object CHECK (CASE WHEN pg_input_is_valid(params, 'jsonb') THEN jsonb_typeof(params::jsonb) = 'object' ELSE false END),
  CONSTRAINT requests_params_keys_once CHECK (request_params_keys_once(params))
);

-- A new request starts as received, with no execution.
CREATE FUNCTION requests_start() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.state IS DISTINCT FROM 'received' THEN
    RAISE EXCEPTION 'requests: a new request starts as received' USING ERRCODE = 'ZT004';
  END IF;
  IF NEW.execution_authorized_by IS NOT NULL THEN
    RAISE EXCEPTION 'requests: a new request has no execution' USING ERRCODE = 'ZT004';
  END IF;
  RETURN NEW;
END
$$;

-- Every change to a request is a move in request_transitions, and changes
-- the state only. The execution column is this trigger's alone.
CREATE FUNCTION requests_move() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  rest public.requests;
BEGIN
  -- The new row with the old state put back must equal the old row, in every
  -- column, one added later included.
  rest := NEW;
  rest.state := OLD.state;
  IF rest IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'requests: only the state of a request changes' USING ERRCODE = 'ZT005';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.request_transitions t
     WHERE t.from_state = OLD.state AND t.to_state = NEW.state
  ) THEN
    RAISE EXCEPTION 'requests: the move is not in request_transitions' USING ERRCODE = 'ZT003';
  END IF;
  -- Revoke is for auto-approvals only (intent decisions 2 and 3).
  IF NEW.state = 'revoking' AND OLD.execution_authorized_by IS DISTINCT FROM 'policy' THEN
    RAISE EXCEPTION 'requests: only an execution policy authorized can be revoked' USING ERRCODE = 'ZT006';
  END IF;
  IF NEW.state = 'executing' THEN
    IF OLD.state = 'auto_approved' THEN
      NEW.execution_authorized_by := 'policy';
    ELSIF OLD.state = 'approved' THEN
      NEW.execution_authorized_by := 'person';
    ELSE
      RAISE EXCEPTION 'requests: an execution starts only from an approval' USING ERRCODE = 'ZT003';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION requests_no_delete() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'requests: a request is never removed (%)', TG_OP USING ERRCODE = 'ZT007';
END
$$;

CREATE FUNCTION request_transitions_no_change() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'request_transitions: the moves never change (%)', TG_OP USING ERRCODE = 'ZT008';
END
$$;

-- Postgres gives PUBLIC EXECUTE on a new function. A trigger still fires for
-- a role without it (the M1-6 spike), so nobody needs it on the four trigger
-- functions. The params check is the one the group runs.
REVOKE EXECUTE ON FUNCTION request_params_keys_once(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION requests_start() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION requests_move() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION requests_no_delete() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION request_transitions_no_change() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION request_params_keys_once(text) TO ztai_app_group;

CREATE TRIGGER requests_start BEFORE INSERT ON requests
  FOR EACH ROW EXECUTE FUNCTION requests_start();
CREATE TRIGGER requests_move BEFORE UPDATE ON requests
  FOR EACH ROW EXECUTE FUNCTION requests_move();
CREATE TRIGGER requests_no_delete BEFORE DELETE ON requests
  FOR EACH ROW EXECUTE FUNCTION requests_no_delete();
-- TRUNCATE skips row triggers, so it gets its own (statement triggers only:
-- https://www.postgresql.org/docs/current/sql-createtrigger.html).
CREATE TRIGGER requests_no_truncate BEFORE TRUNCATE ON requests
  FOR EACH STATEMENT EXECUTE FUNCTION requests_no_delete();
-- Made after the seed rows went in.
CREATE TRIGGER request_transitions_no_change BEFORE INSERT OR UPDATE OR DELETE ON request_transitions
  FOR EACH ROW EXECUTE FUNCTION request_transitions_no_change();
CREATE TRIGGER request_transitions_no_truncate BEFORE TRUNCATE ON request_transitions
  FOR EACH STATEMENT EXECUTE FUNCTION request_transitions_no_change();

-- What the app may do: read both tables; add a request naming what was asked
-- only, so the id, the state, the execution and the time are the database's;
-- change the state only. Nothing else: no DELETE, TRUNCATE, REFERENCES,
-- TRIGGER or MAINTAIN, and no write on request_transitions.
-- https://www.postgresql.org/docs/current/ddl-priv.html
GRANT SELECT ON requests TO ztai_app_group;
GRANT INSERT (tenant_id, requester_kind, requester_id, type, action, params, on_behalf_of, reason) ON requests TO ztai_app_group;
GRANT UPDATE (state) ON requests TO ztai_app_group;
GRANT SELECT ON request_transitions TO ztai_app_group;
