#!/bin/sh
# Runs a command with the disposable test services, for the integration tests of every unit:
#
#   scripts/with-test-services.sh turbo run test:integration
#
# Starts a set of its own (test-services.sh) and removes it when the command ends or is interrupted.
# Starts nothing when the services are already named, as in CI, or when a filter chooses the units.
set -eu
filtered=
for word in "$@"; do
  case $word in -F* | --filter | --filter=*) filtered=yes ;; esac
done
if [ -n "${DB_TEST_ADMIN_URL:-}" ] || [ -n "$filtered" ]; then exec "$@"; fi

services=$(dirname "$0")/test-services.sh
# A second run would replace the services under the first. The system frees the lock with this process.
# The command does not inherit it (9<&-): a process it leaves behind would keep the lock.
exec 9<"$0"
flock -n 9 || {
  echo 'Another run with its own test services is open in this checkout. Wait for it, or use another worktree.' >&2
  exit 1
}
docker info >/dev/null 2>&1 9<&- || {
  echo 'The integration tests need Docker, and it does not answer. Start Docker and run this again.' >&2
  exit 1
}
# Start and removal each run in a session of their own (setsid), which the terminal's signals do not
# reach: Docker's client, ended in the middle, leaves containers. So Ctrl-C waits for a start to end.
remove() {
  trap '' INT HUP TERM
  setsid -w "$services" stop integration >/dev/null 2>&1
}
trap remove EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
variables=$(setsid -w "$services" start integration 9<&-)
eval "$variables"
"$@" 9<&-
