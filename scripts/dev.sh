#!/usr/bin/env bash
# Public host development launcher. It always re-executes the internal actions script with a minimal
# host environment, so ambient app, cloud, Docker, Compose or TLS variables can neither leak into a
# role nor override this checkout's configuration. There is no caller-controlled bypass marker.
#   setup <docker-context> <web-port> <api-port> <postgres-port>   create this checkout's configuration and host identity
#   host-identity   renew this checkout's expired API certificate, or create the host identity for a
#                   checkout upgraded by hand to the four-port shape
#   db | stop       start / stop this checkout's PostgreSQL (data is kept)
#   up | stop-all | status   start, stop or show every backing service set up in this checkout
#   migrate         apply database migrations explicitly (never automatic)
#   dev   watch the workspace and run the API and Web (and story Worker and Stripe forwarding when configured)
#   stripe-forward   forward Stripe test events to the API, started by `dev` when a test key is set
#   api-dev          watch and run the API alone
#   api-start        one API process, no watching
#   api-watch | web  one application process, started by `dev`
#   check-db         refuse unless this checkout's PostgreSQL is the healthy one
#   service observability <setup|up|ps|logs|stop|restart|query>   optional local telemetry group; qualification only, native proof NOT RUN
#   service rabbitmq <setup|up|ps|logs|stop|restart>   optional message broker
#   service phoenix <setup|up|ps|logs|stop|restart>   optional authenticated Phoenix trace UI pair; native proof NOT RUN
#   admin setup <email> | admin disable   turn local account administration on or off for the API
#   data query <statement> | data map [port] | data connect   look at the data with a read-only login
#   data statements   list the database statements that took the most time
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"

clean=()
for name in PATH HOME USER LOGNAME LANG LC_ALL TERM TMPDIR PNPM_HOME; do
  if [ -n "${!name:-}" ]; then clean+=("$name=${!name}"); fi
done
exec env -i "${clean[@]}" bash "$ROOT/scripts/dev-actions.sh" "$@"
