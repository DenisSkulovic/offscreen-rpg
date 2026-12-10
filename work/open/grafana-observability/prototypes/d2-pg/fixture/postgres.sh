#!/bin/sh
# One disposable PostgreSQL that logs every statement, one database per variant.
set -eu
name=pg-instrumentation-specimen
docker rm -f "$name" >/dev/null 2>&1 || true
docker run -d --name "$name" -p 127.0.0.1:55439:5432 -e POSTGRES_PASSWORD=throwaway \
  postgres:18.7-trixie -c log_statement=all -c "log_line_prefix=%d|" >/dev/null
until docker exec "$name" pg_isready -h 127.0.0.1 -q; do sleep 1; done
sql() { docker exec "$name" psql -U postgres -h 127.0.0.1 -qv ON_ERROR_STOP=1 "$@"; }
sql -c "CREATE ROLE canaryuser LOGIN PASSWORD 'canarypassword'" -c "GRANT pg_signal_backend TO canaryuser"
for variant in off raw admission recommended worker worker_raw; do
  sql -c "CREATE DATABASE canarydb_$variant OWNER canaryuser"
  # Set up as the application role without logging, so the log holds only the fixture's SQL.
  docker exec -e PGOPTIONS="-c log_statement=none" "$name" psql -U postgres -h 127.0.0.1 -qv ON_ERROR_STOP=1 \
    -d "canarydb_$variant" -c "SET ROLE canaryuser" -c "CREATE TABLE t(id int PRIMARY KEY)" \
    -c "INSERT INTO t VALUES (1)" \
    -c "CREATE TABLE d(id int REFERENCES t(id) DEFERRABLE INITIALLY DEFERRED)"
done
