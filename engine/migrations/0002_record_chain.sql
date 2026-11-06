-- The decision record (proposal B6, ADR 0006, ADR 0011, threat model row E2).
--
-- One row per event, chained per tenant: each row's hash is SHA-256 of the
-- previous row's hash (as 32 bytes) followed by the UTF-8 bytes of its body,
-- and the first row's previous hash is 64 zeros (ADR 0006). The engine
-- appends (engine/src/record/record.ts); the database refuses a row that
-- doesn't link, and any change to a row once it is stored.
--
-- The app may add rows and read them, nothing else. Its grants go to the
-- group role ztai_app_group, which db:roles creates and makes the app login a
-- member of (ADR 0010).
--
-- Each check below mirrors a rule in engine/src/record/record.ts:
-- tenant_id and request_id: the id rule (1 to 255 printable ASCII
-- characters, no space; threat model row P12). seq: a safe integer, which is
-- all canonical JSON holds. The body: the canonical JSON that was hashed,
-- 65536 bytes at most.

CREATE TABLE record_chain (
  tenant_id  text        NOT NULL CHECK (tenant_id ~ '^[!-~]{1,255}$'),
  seq        bigint      NOT NULL CHECK (seq BETWEEN 1 AND 9007199254740991),
  event_type text        NOT NULL CHECK (length(event_type) <= 64 AND event_type ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'),
  request_id text                 CHECK (request_id ~ '^[!-~]{1,255}$'),
  body       text        NOT NULL CHECK (octet_length(body) <= 65536),
  prev_hash  text        NOT NULL CHECK (prev_hash ~ '^[0-9a-f]{64}$'),
  hash       text        NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT record_chain_pkey PRIMARY KEY (tenant_id, seq),
  -- Two rows can't follow the same one, so the chain can't fork, and a tenant
  -- has one first row (ADR 0006).
  CONSTRAINT record_chain_no_fork UNIQUE (tenant_id, prev_hash),
  -- The first row, and only the first, has the zero hash before it.
  CONSTRAINT record_chain_first_row CHECK ((seq = 1) = (prev_hash = repeat('0', 64)))
);

-- A new row must link to the tenant's last one, and its columns must say what
-- its body says. Each refusal raises ZT001, ZTAI's own code, which the store
-- logs as record.integrity (ADR 0011). It runs with the rights of whoever
-- inserts, and the app may read the table.
CREATE FUNCTION record_chain_link() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  last_seq  bigint;
  last_hash text;
  b         jsonb;
BEGIN
  SELECT r.seq, r.hash INTO last_seq, last_hash
    FROM public.record_chain r
   WHERE r.tenant_id = NEW.tenant_id
   ORDER BY r.seq DESC
   LIMIT 1;
  IF NEW.seq IS DISTINCT FROM coalesce(last_seq, 0) + 1 THEN
    RAISE EXCEPTION 'record_chain: seq does not follow the last row' USING ERRCODE = 'ZT001';
  END IF;
  IF NEW.prev_hash IS DISTINCT FROM coalesce(last_hash, repeat('0', 64)) THEN
    RAISE EXCEPTION 'record_chain: prev_hash is not the last row''s hash' USING ERRCODE = 'ZT001';
  END IF;
  IF NEW.hash IS DISTINCT FROM encode(sha256(decode(NEW.prev_hash, 'hex') || convert_to(NEW.body, 'UTF8')), 'hex') THEN
    RAISE EXCEPTION 'record_chain: hash is not SHA-256 of prev_hash and body' USING ERRCODE = 'ZT001';
  END IF;
  IF NOT pg_input_is_valid(NEW.body, 'jsonb') THEN
    RAISE EXCEPTION 'record_chain: body is not JSON' USING ERRCODE = 'ZT001';
  END IF;
  b := NEW.body::jsonb;
  IF jsonb_typeof(b) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'record_chain: body is not a JSON object' USING ERRCODE = 'ZT001';
  END IF;
  -- The body's own fields, the six of ADR 0011 and no other. Its exact
  -- canonical spelling is verifyChain's to check (review R1-1 of #28).
  IF ARRAY(SELECT k FROM jsonb_object_keys(b) k ORDER BY k)
     IS DISTINCT FROM ARRAY['at', 'event_type', 'payload', 'request_id', 'seq', 'tenant_id'] THEN
    RAISE EXCEPTION 'record_chain: body fields are not the six' USING ERRCODE = 'ZT001';
  END IF;
  -- jsonb keeps one of two keys with the same name, json keeps both.
  IF (SELECT count(*) FROM json_object_keys(NEW.body::json)) <> (SELECT count(*) FROM jsonb_object_keys(b)) THEN
    RAISE EXCEPTION 'record_chain: body repeats a key' USING ERRCODE = 'ZT001';
  END IF;
  IF jsonb_typeof(b -> 'payload') IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'record_chain: payload is not a JSON object' USING ERRCODE = 'ZT001';
  END IF;
  IF jsonb_typeof(b -> 'at') IS DISTINCT FROM 'string'
     OR NOT (b ->> 'at') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$' THEN
    RAISE EXCEPTION 'record_chain: at is not an ISO time in UTC with milliseconds' USING ERRCODE = 'ZT001';
  END IF;
  IF b -> 'tenant_id' IS DISTINCT FROM to_jsonb(NEW.tenant_id) THEN
    RAISE EXCEPTION 'record_chain: tenant_id differs from the body' USING ERRCODE = 'ZT001';
  END IF;
  IF b -> 'seq' IS DISTINCT FROM to_jsonb(NEW.seq) THEN
    RAISE EXCEPTION 'record_chain: seq differs from the body' USING ERRCODE = 'ZT001';
  END IF;
  IF b -> 'event_type' IS DISTINCT FROM to_jsonb(NEW.event_type) THEN
    RAISE EXCEPTION 'record_chain: event_type differs from the body' USING ERRCODE = 'ZT001';
  END IF;
  IF b -> 'request_id' IS DISTINCT FROM coalesce(to_jsonb(NEW.request_id), 'null'::jsonb) THEN
    RAISE EXCEPTION 'record_chain: request_id differs from the body' USING ERRCODE = 'ZT001';
  END IF;
  RETURN NEW;
END
$$;

-- No row is changed or removed, by anyone, the owner included, while this is
-- on. The owner can turn it off; the chain then shows the edit, it doesn't
-- stop it (ADR 0005, ADR 0006). Raises ZT002.
CREATE FUNCTION record_chain_no_change() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'record_chain: rows are never changed or removed (%)', TG_OP USING ERRCODE = 'ZT002';
END
$$;

-- Postgres gives PUBLIC EXECUTE on a new function. A trigger still fires for a
-- role without it (seen in the M1-6 spike), so nobody needs it.
REVOKE EXECUTE ON FUNCTION record_chain_link() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION record_chain_no_change() FROM PUBLIC;

CREATE TRIGGER record_chain_link BEFORE INSERT ON record_chain
  FOR EACH ROW EXECUTE FUNCTION record_chain_link();
CREATE TRIGGER record_chain_no_change BEFORE UPDATE OR DELETE ON record_chain
  FOR EACH ROW EXECUTE FUNCTION record_chain_no_change();
-- TRUNCATE skips row triggers, so it gets its own (TRUNCATE triggers are
-- statement triggers only: https://www.postgresql.org/docs/current/sql-createtrigger.html).
CREATE TRIGGER record_chain_no_truncate BEFORE TRUNCATE ON record_chain
  FOR EACH STATEMENT EXECUTE FUNCTION record_chain_no_change();

-- What the app may do: read, and add a row naming these columns only, so
-- created_at is the database's. Nothing else: no UPDATE, DELETE, TRUNCATE,
-- REFERENCES, TRIGGER or MAINTAIN.
-- https://www.postgresql.org/docs/current/ddl-priv.html
GRANT SELECT ON record_chain TO ztai_app_group;
GRANT INSERT (tenant_id, seq, event_type, request_id, body, prev_hash, hash) ON record_chain TO ztai_app_group;
