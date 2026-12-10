#!/bin/sh
# What the server received per variant, in order, without the database name and process ids.
set -eu
docker logs pg-instrumentation-specimen > server.log 2>&1
mkdir -p evidence
for variant in off raw admission recommended worker worker_raw; do
  # A statement with newlines continues on lines that start with a tab.
  awk -v prefix="canarydb_$variant|" '
    index($0, prefix) == 1 { take = ($0 ~ /LOG:  (statement|execute)/); if (take) print substr($0, length(prefix) + 1); next }
    /^\t/ { if (take) print; next }
    { take = 0 }
  ' server.log | sed -E 's/pid [0-9]+//' > "evidence/sql-$variant.log"
  echo "$variant $(grep -c LOG "evidence/sql-$variant.log") statements $(sha256sum < "evidence/sql-$variant.log" | cut -c1-12)"
done
