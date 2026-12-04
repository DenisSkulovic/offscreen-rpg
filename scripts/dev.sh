#!/usr/bin/env bash
# Host development launcher: one command per action, no hidden state.
#   setup <docker-context> <web-port> <postgres-port>   create this checkout's ignored .env.* files
#   db       start this checkout's PostgreSQL (Docker Compose)      stop    stop it (data is kept)
#   migrate  apply database migrations explicitly (never automatic)
#   dev      build workspace dependencies, then run the API and Web together (Ctrl-C stops both)
#   api|web  run one application (used by `dev`)
# Role credentials come only from `node infra/development/config.mjs emit <role>` and are exported
# inside the child that needs them; nothing is sourced, eval'd or placed in argv.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"

# Re-exec with a minimal host environment so ambient app, cloud, Docker or Compose variables
# cannot leak into a role or override the checkout's configuration.
if [ -z "${OFFSCREEN_DEV_CLEAN:-}" ]; then
  clean=(OFFSCREEN_DEV_CLEAN=1)
  for name in PATH HOME USER LOGNAME LANG LC_ALL TERM TMPDIR PNPM_HOME; do
    if [ -n "${!name:-}" ]; then clean+=("$name=${!name}"); fi
  done
  exec env -i "${clean[@]}" bash "${BASH_SOURCE[0]}" "$@"
fi
cd "$ROOT"

refuse() { echo "dev: $*" >&2; exit 1; }

# Export one validated role's variables (requires the success sentinel from the config module).
load_role() {
  local entries=() entry
  mapfile -d '' -t entries < <(node "$ROOT/infra/development/config.mjs" emit "$1" 2>/dev/null || true)
  [ "${#entries[@]}" -gt 0 ] && [ "${entries[${#entries[@]}-1]}" = OFFSCREEN_CONFIG_OK ] \
    || refuse "configuration for '$1' is missing or invalid; run: pnpm dev:setup <docker-context> <web-port> <postgres-port>"
  unset "entries[${#entries[@]}-1]"
  for entry in "${entries[@]}"; do export "${entry%%=*}=${entry#*=}"; done
}

compose() {
  docker --context "$DOCKER_CONTEXT" compose --project-name "$COMPOSE_PROJECT_NAME" \
    --project-directory "$ROOT" --env-file "$ROOT/.env.compose" -f "$ROOT/compose.yaml" "$@"
}

# This checkout's database must be the one healthy container, published on the configured loopback port.
check_db() {
  (
    load_role compose
    id="$(compose ps -q postgres)"
    [ -n "$id" ] && [ "$(printf '%s\n' "$id" | wc -l)" -eq 1 ] || refuse "no single PostgreSQL container for this checkout; run: pnpm dev:db"
    [ "$(docker --context "$DOCKER_CONTEXT" inspect --format '{{.State.Health.Status}}' "$id")" = healthy ] \
      || refuse "PostgreSQL is not healthy"
    [ "$(compose port postgres 5432)" = "127.0.0.1:$POSTGRES_PORT" ] || refuse "PostgreSQL is published on a different port"
  )
}

action="${1:-}"
[ "$#" -gt 0 ] && shift
case "$action" in
  setup)
    exec node "$ROOT/infra/development/config.mjs" setup "$@" ;;
  db)
    load_role compose
    exec docker --context "$DOCKER_CONTEXT" compose --project-name "$COMPOSE_PROJECT_NAME" \
      --project-directory "$ROOT" --env-file "$ROOT/.env.compose" -f "$ROOT/compose.yaml" up -d --wait postgres ;;
  stop)
    load_role compose
    exec docker --context "$DOCKER_CONTEXT" compose --project-name "$COMPOSE_PROJECT_NAME" \
      --project-directory "$ROOT" --env-file "$ROOT/.env.compose" -f "$ROOT/compose.yaml" stop postgres ;;
  migrate)
    check_db
    pnpm --filter @offscreen/db build
    load_role migrate
    exec node "$ROOT/packages/foundation/db/dist/src/migrations/cli.js" ;;
  dev)
    check_db
    pnpm exec turbo run build --filter='@offscreen/api^...' --filter='@offscreen/web^...'
    exec pnpm --parallel --filter @offscreen/api --filter @offscreen/web run dev:host ;;
  api)
    load_role api
    cd "$ROOT/apps/api"
    exec pnpm run dev ;;
  web)
    load_role web
    cd "$ROOT/apps/web"
    exec pnpm run dev --port "$PORT" ;;
  *)
    refuse "usage: dev.sh setup|db|migrate|dev|api|web|stop" ;;
esac
