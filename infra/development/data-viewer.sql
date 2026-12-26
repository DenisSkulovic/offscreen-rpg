-- The read-only login of `pnpm dev:data` (DEV-23, DEV-38, DEV-39). The launcher runs this as the bootstrap role, then sets the
-- password, in one transaction; the lock keeps two commands at once from colliding. Running it again renews
-- the rights.
SELECT pg_advisory_xact_lock(hashtext('offscreen game_viewer'));
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'game_viewer') THEN
    CREATE ROLE game_viewer;
  END IF;
END $$;
ALTER ROLE game_viewer LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 6;
ALTER ROLE game_viewer SET default_transaction_read_only = on;
ALTER ROLE game_viewer SET statement_timeout = '30s';

DO $$
DECLARE
  name text;
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO game_viewer', current_database());
  FOR name IN SELECT nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema' LOOP
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO game_viewer', name);
    EXECUTE format('GRANT SELECT ON ALL TABLES IN SCHEMA %I TO game_viewer', name);
  END LOOP;
  -- Tables a later migration adds. One that will hold credentials belongs in the list below.
  EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE game_migrate GRANT SELECT ON TABLES TO game_viewer';
  -- Rows that are live credentials: sign-in tokens, sessions and verification codes.
  FOREACH name IN ARRAY ARRAY['account', 'session', 'verification'] LOOP
    IF to_regclass('public.' || name) IS NOT NULL THEN
      EXECUTE format('REVOKE SELECT ON public.%I FROM game_viewer', name);
    END IF;
  END LOOP;
END $$;
