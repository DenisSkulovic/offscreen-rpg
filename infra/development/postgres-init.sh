#!/usr/bin/env bash
# Runs once, on first-empty initialization of the official postgres image, as the bootstrap
# superuser. Creates the two application login roles, then the grants of the selected DB contract.
# Passwords arrive only through the container environment and stdin; never echoed or in argv.
# On any failure the volume may hold a partial initialization: do not retry or repair it here.
set -euo pipefail

for name in POSTGRES_PASSWORD GAME_MIGRATE_PASSWORD GAME_RUNTIME_PASSWORD; do
  [ -n "${!name:-}" ] || { echo "postgres-init: $name is required" >&2; exit 1; }
done
if [ "$POSTGRES_PASSWORD" = "$GAME_MIGRATE_PASSWORD" ] \
  || [ "$POSTGRES_PASSWORD" = "$GAME_RUNTIME_PASSWORD" ] \
  || [ "$GAME_MIGRATE_PASSWORD" = "$GAME_RUNTIME_PASSWORD" ]; then
  echo "postgres-init: the three passwords must be distinct" >&2
  exit 1
fi

psql_game() { psql -X --no-password --set=ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname game "$@"; }

# 1. Roles (NOLOGIN until their passwords are set) and grants, in one transaction.
psql_game <<'SQL'
BEGIN;
CREATE ROLE game_migrate NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
CREATE ROLE game_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 8;

-- This instance is dedicated and disposable, so PUBLIC is closed on every database.
REVOKE CONNECT, TEMPORARY ON DATABASE game FROM PUBLIC;
REVOKE CONNECT, TEMPORARY ON DATABASE postgres FROM PUBLIC;
REVOKE CONNECT, TEMPORARY ON DATABASE template1 FROM PUBLIC;
GRANT CONNECT, CREATE ON DATABASE game TO game_migrate;
GRANT CONNECT ON DATABASE game TO game_runtime;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
-- The database owner stays the bootstrap role; the migrator owns `public`, every application
-- relation and the (initially absent) private `drizzle` ledger schema.
ALTER SCHEMA public OWNER TO game_migrate;
GRANT USAGE, CREATE ON SCHEMA public TO game_migrate;
GRANT USAGE ON SCHEMA public TO game_runtime;

ALTER DEFAULT PRIVILEGES FOR ROLE game_migrate IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO game_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE game_migrate IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO game_runtime;
COMMIT;
SQL

# 2. Passwords through psql's native \password (hashes client-side), from stdin only.
printf '%s\n%s\n' "$GAME_MIGRATE_PASSWORD" "$GAME_MIGRATE_PASSWORD" | psql_game -c '\password game_migrate'
printf '%s\n%s\n' "$GAME_RUNTIME_PASSWORD" "$GAME_RUNTIME_PASSWORD" | psql_game -c '\password game_runtime'

# 3. Enable login only after both passwords were set.
psql_game <<'SQL'
BEGIN;
ALTER ROLE game_migrate LOGIN;
ALTER ROLE game_runtime LOGIN;
COMMIT;
SQL
