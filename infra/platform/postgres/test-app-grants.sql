-- One-time grants for a FRESH dedicated test database `lab` (cluster lab-pg, kind-offscreen-test).
-- Run once by the authorized provisioning identity (`postgres`) against the owned primary, after
-- the native managed roles exist and before any application migration:
--   psql -X --no-password -v ON_ERROR_STOP=1 --username postgres --dbname lab -f test-app-grants.sql
-- It refuses any occupied, previously provisioned, replica or foreign target before changing
-- anything and never repairs or adopts. No tables, ledger, data, secrets, DROP or TRUNCATE.
BEGIN;

DO $guard$
DECLARE
  public_oid oid := 'public'::regnamespace;
BEGIN
  IF current_database() <> 'lab' OR session_user <> 'postgres' OR current_user <> 'postgres' THEN
    RAISE EXCEPTION 'refused: target must be database lab as postgres';
  END IF;
  IF pg_is_in_recovery() THEN
    RAISE EXCEPTION 'refused: not a writable primary';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_database d JOIN pg_roles r ON r.oid = d.datdba
                  WHERE d.datname = 'lab' AND r.rolname = 'lab') THEN
    RAISE EXCEPTION 'refused: database owner is not lab';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_namespace n JOIN pg_roles r ON r.oid = n.nspowner
                  WHERE n.oid = public_oid AND r.rolname = 'pg_database_owner') THEN
    RAISE EXCEPTION 'refused: public schema is not in its initial ownership state';
  END IF;
  IF (SELECT count(*) FROM pg_roles
       WHERE rolname IN ('game_migrate', 'game_runtime') AND rolcanlogin
         AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
         AND NOT rolreplication AND NOT rolbypassrls) <> 2 THEN
    RAISE EXCEPTION 'refused: selected roles are missing or not ordinary login roles';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_auth_members m
              WHERE m.roleid IN (SELECT oid FROM pg_roles WHERE rolname IN ('game_migrate', 'game_runtime'))
                 OR m.member IN (SELECT oid FROM pg_roles WHERE rolname IN ('game_migrate', 'game_runtime'))) THEN
    RAISE EXCEPTION 'refused: selected roles have memberships';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace
              WHERE nspname NOT IN ('public', 'information_schema') AND nspname NOT LIKE 'pg\_%') THEN
    RAISE EXCEPTION 'refused: target already has a non-system schema';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = public_oid) THEN
    RAISE EXCEPTION 'refused: public schema already has relations';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_depend
              WHERE refclassid = 'pg_namespace'::regclass AND refobjid = public_oid) THEN
    RAISE EXCEPTION 'refused: objects already depend on the public schema';
  END IF;
END
$guard$;

REVOKE CONNECT, TEMPORARY ON DATABASE postgres FROM PUBLIC;
REVOKE CONNECT, TEMPORARY ON DATABASE template1 FROM PUBLIC;
REVOKE CONNECT, TEMPORARY ON DATABASE lab FROM PUBLIC;
GRANT CONNECT, CREATE ON DATABASE lab TO game_migrate;
GRANT CONNECT ON DATABASE lab TO game_runtime;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO game_migrate;
GRANT USAGE, CREATE ON SCHEMA public TO game_migrate;
GRANT USAGE ON SCHEMA public TO game_runtime;

ALTER DEFAULT PRIVILEGES FOR ROLE game_migrate IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO game_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE game_migrate IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO game_runtime;

COMMIT;
