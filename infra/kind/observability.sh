#!/usr/bin/env bash
# The release instance of the observability group (OBG-33): outside the cluster, so it outlives it.
#   observability.sh start    start it (the cluster must have existed once: it uses Kind's Docker network)
#   observability.sh stop     stop it; its data stays
# Grafana answers at http://127.0.0.1:3310, with the login in .env.observability.release, which
# the first start makes.
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
port=3310
settings="$root/.env.observability.release"

compose() {
  docker compose --project-name storyhand-release-observability --project-directory "$root" \
    --env-file "$settings" \
    -f "$root/compose.observability.yaml" -f "$root/compose.observability.release.yaml" "$@"
}

case "${1:-}" in
  start)
    if [ ! -e "$settings" ]; then
      password=$(openssl rand -hex 24)
      # The base file asks for OTLP_PORT; this instance publishes no such port (OBG-35).
      (
        umask 077
        printf '%s\n' "GRAFANA_PORT=$port" OTLP_PORT=0 GF_SECURITY_ADMIN_USER=admin \
          "GF_SECURITY_ADMIN_PASSWORD=$password" >"$settings"
      )
    fi
    # Anew, so that each member reads the files that are now in the checkout (OBG-44).
    compose up --detach --force-recreate
    node "$root/infra/development/observability-group.ts" ready "$port" "$settings"
    ;;
  stop) compose stop ;;
  *)
    echo "usage: $0 start|stop" >&2
    exit 2
    ;;
esac
