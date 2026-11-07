-- Only the database owner creates objects in the public schema.
--
-- Postgres 15 and later already give PUBLIC no CREATE on this schema. Earlier
-- versions, and a database upgraded from one, do, and the docs say to
-- "remove the public CREATE privilege from the public schema (issue REVOKE
-- CREATE ON SCHEMA public FROM PUBLIC)":
-- https://www.postgresql.org/docs/current/ddl-schemas.html
--
-- Written out here so the rule holds on any version, not by a default
-- (registry #26 R1-3). engine/test/db/schema.test.ts puts the old default
-- back before the migrations run, so it fails without this line.

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
