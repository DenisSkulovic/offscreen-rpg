#!/usr/bin/env bash
# Internal actions for scripts/dev.sh (not a public entry point; always started through it with a
# scrubbed environment). Role credentials come only from `node infra/development/config.mjs emit <role>`
# and are exported inside the one child that needs them; nothing is sourced, eval'd or placed in argv.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$ROOT"

refuse() { echo "dev: $*" >&2; exit 1; }

# Export one validated role's variables (requires the success sentinel from the config module).
load_role() {
  local entries=() entry
  mapfile -d '' -t entries < <(node "$ROOT/infra/development/config.mjs" emit "$1" 2>/dev/null || true)
  [ "${#entries[@]}" -gt 0 ] && [ "${entries[${#entries[@]}-1]}" = OFFSCREEN_CONFIG_OK ] \
    || refuse "configuration for '$1' is missing or invalid; run: pnpm dev:setup <docker-context> <web-port> <api-port> <postgres-port>"
  unset "entries[${#entries[@]}-1]"
  for entry in "${entries[@]}"; do export "${entry%%=*}=${entry#*=}"; done
}

dk() { docker --context "$DOCKER_CONTEXT" "$@"; }

compose() {
  docker --context "$DOCKER_CONTEXT" compose --project-name "$COMPOSE_PROJECT_NAME" \
    --project-directory "$ROOT" --env-file "$ROOT/.env.compose" -f "$ROOT/compose.yaml" "$@"
}

# Zero or one container ID per line list; anything else is ambiguous.
single_id() {
  local lines
  lines="$(printf '%s\n' "$1" | sed '/^$/d')"
  [ "$(printf '%s' "$lines" | grep -c '')" -le 1 ] || refuse "ambiguous PostgreSQL containers for this checkout"
  [ -z "$lines" ] || printf '%s' "$lines" | grep -Eq '^[0-9a-f]{12,64}$' || refuse "unexpected container identifier"
  printf '%s' "$lines"
}

# Compares one container's (and its volume's) metadata projection with the expected owned resource.
# Receives JSON only through argv; prints "<status> <health>" on success.
VERIFY_JS='
const [root, project, pgPort, containerJson, volumeJson] = process.argv.slice(1);
const fail = (why) => { console.error("dev: PostgreSQL resource is not owned by this checkout (" + why + ")"); process.exit(1); };
const volumeName = project + "_pgdata";
const volume = JSON.parse(volumeJson);
if (volume !== null) {
  const l = volume.labels ?? {};
  if (volume.name !== volumeName || l["com.docker.compose.project"] !== project || l["com.docker.compose.volume"] !== "pgdata") fail("volume labels");
}
const c = JSON.parse(containerJson);
if (c === null) process.exit(0);
if (volume === null) fail("volume missing");
const l = c.labels ?? {};
const want = {
  "com.docker.compose.project": project,
  "com.docker.compose.service": "postgres",
  "com.docker.compose.project.working_dir": root,
  "com.docker.compose.project.config_files": root + "/compose.yaml",
  "com.docker.compose.container-number": "1",
  "com.docker.compose.oneoff": "False",
};
for (const [k, v] of Object.entries(want)) if (l[k] !== v) fail("label " + k);
const ports = c.ports ?? {};
const keys = Object.keys(ports);
const b = ports["5432/tcp"];
if (keys.length !== 1 || !Array.isArray(b) || b.length !== 1 || b[0].HostIp !== "127.0.0.1" || b[0].HostPort !== pgPort) fail("port mapping");
const mounts = c.mounts ?? [];
const data = mounts.filter((m) => m.Type === "volume");
const bind = mounts.filter((m) => m.Type === "bind");
if (mounts.length !== 2 || data.length !== 1 || bind.length !== 1) fail("mounts");
if (data[0].Name !== volumeName || data[0].Destination !== "/var/lib/postgresql") fail("data volume");
if (bind[0].Source !== root + "/infra/development/postgres-init.sh" || bind[0].Destination !== "/docker-entrypoint-initdb.d/10-offscreen-roles.sh" || bind[0].RW !== false) fail("init mount");
console.log(String(c.status) + " " + String(c.health?.Status ?? "none"));
'

# Prints "absent" or "present <status> <health>" for this checkout's owned PostgreSQL; refuses (never
# repairs, adopts or deletes) anything foreign, ambiguous or unreadable. Metadata projections only.
db_state() {
  (
    load_role compose
    local host ids_label ids_name id volumes volume_json='null' container_json='null' result
    host="$(docker context inspect "$DOCKER_CONTEXT" --format '{{.Endpoints.docker.Host}}' 2>/dev/null)" \
      || refuse "Docker context '$DOCKER_CONTEXT' is unreadable"
    [[ "$host" =~ ^unix:///[^[:space:]]+$ ]] || refuse "Docker context must use a local unix socket"
    ids_label="$(dk ps -a --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME" \
      --filter label=com.docker.compose.service=postgres --format '{{.ID}}' 2>/dev/null)" \
      || refuse "Docker is not reachable through the selected context"
    ids_name="$(dk container ls -a --filter "name=^/${COMPOSE_PROJECT_NAME}-postgres-1\$" --format '{{.ID}}' 2>/dev/null)" \
      || refuse "Docker is not reachable through the selected context"
    ids_label="$(single_id "$ids_label")"
    ids_name="$(single_id "$ids_name")"
    [ "$ids_label" = "$ids_name" ] || refuse "conflicting PostgreSQL containers for this checkout"
    id="$ids_label"
    volumes="$(dk volume ls --format '{{.Name}}' 2>/dev/null)" || refuse "Docker volumes are unreadable"
    if printf '%s\n' "$volumes" | grep -Fxq "${COMPOSE_PROJECT_NAME}_pgdata"; then
      volume_json="$(dk volume inspect --format '{"name":{{json .Name}},"labels":{{json .Labels}}}' \
        "${COMPOSE_PROJECT_NAME}_pgdata" 2>/dev/null)" || refuse "PostgreSQL volume is unreadable"
    fi
    if [ -n "$id" ]; then
      container_json="$(dk container inspect --format \
        '{"labels":{{json .Config.Labels}},"ports":{{json .HostConfig.PortBindings}},"mounts":{{json .Mounts}},"status":{{json .State.Status}},"health":{{json .State.Health}}}' \
        "$id" 2>/dev/null)" || refuse "PostgreSQL container is unreadable"
    fi
    result="$(node -e "$VERIFY_JS" "$ROOT" "$COMPOSE_PROJECT_NAME" "$POSTGRES_PORT" "$container_json" "$volume_json")" \
      || exit 1
    if [ -z "$id" ]; then echo absent; else echo "present $result"; fi
  )
}

# This checkout's database must be the one healthy owned container, published on the configured port.
check_db() {
  local state
  state="$(db_state)"
  [ "$state" = "present running healthy" ] || refuse "PostgreSQL is not this checkout's running healthy container; run: pnpm dev:db"
  (
    load_role compose
    [ "$(compose port postgres 5432)" = "127.0.0.1:$POSTGRES_PORT" ] || refuse "PostgreSQL is published on a different port"
  )
}

# Validate one role (and its identity) in a subshell so nothing is exported into the caller.
admit() { ( load_role "$1" ) || exit 1; }

action="${1:-}"
[ "$#" -gt 0 ] && shift
arity() { local want="$1"; shift; [ "$#" -eq "$want" ] || refuse "usage: dev.sh setup <docker-context> <web-port> <api-port> <postgres-port> | host-identity | db | stop | migrate | dev | api | web"; }

case "$action" in
  setup)
    arity 4 "$@"
    exec node "$ROOT/infra/development/config.mjs" setup "$@" ;;
  host-identity)
    arity 0 "$@"
    exec node "$ROOT/infra/development/config.mjs" host-identity ;;
  db)
    arity 0 "$@"
    db_state >/dev/null
    load_role compose
    exec docker --context "$DOCKER_CONTEXT" compose --project-name "$COMPOSE_PROJECT_NAME" \
      --project-directory "$ROOT" --env-file "$ROOT/.env.compose" -f "$ROOT/compose.yaml" up -d --wait postgres ;;
  stop)
    arity 0 "$@"
    state="$(db_state)"
    [ "$state" != absent ] || { echo "dev: no PostgreSQL container for this checkout"; exit 0; }
    load_role compose
    exec docker --context "$DOCKER_CONTEXT" compose --project-name "$COMPOSE_PROJECT_NAME" \
      --project-directory "$ROOT" --env-file "$ROOT/.env.compose" -f "$ROOT/compose.yaml" stop postgres ;;
  migrate)
    arity 0 "$@"
    check_db
    admit migrate
    pnpm --filter @offscreen/db build
    load_role migrate
    exec node "$ROOT/packages/foundation/db/dist/src/migrations/cli.js" ;;
  dev)
    arity 0 "$@"
    check_db
    pnpm exec turbo run build --filter='@offscreen/api^...' --filter='@offscreen/web^...'
    exec pnpm --parallel --filter @offscreen/api --filter @offscreen/web run dev:host ;;
  api)
    arity 0 "$@"
    check_db
    admit api
    cd "$ROOT/apps/api"
    exec pnpm exec tsc-watch -p tsconfig.json --noClear --noEmitOnError --onSuccess 'bash ../../scripts/dev.sh api-start' ;;
  api-start)
    arity 0 "$@"
    check_db
    load_role api
    cd "$ROOT/apps/api"
    exec node dist/src/main.js ;;
  web)
    arity 0 "$@"
    for name in .env .env.local .env.development .env.development.local; do
      if [ -e "$ROOT/apps/web/$name" ] || [ -L "$ROOT/apps/web/$name" ]; then
        refuse "apps/web/$name would be loaded by Next; remove it (checkout configuration is .env.web)"
      fi
    done
    admit web
    node "$ROOT/infra/development/config.mjs" ready >/dev/null || refuse "the host API is not ready; start it first: pnpm --filter @offscreen/api dev"
    load_role web
    cd "$ROOT/apps/web"
    exec pnpm exec next dev --hostname 127.0.0.1 --port "$PORT" ;;
  *)
    refuse "usage: dev.sh setup|host-identity|db|stop|migrate|dev|api|web" ;;
esac
