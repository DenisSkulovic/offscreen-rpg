#!/usr/bin/env bash
# Internal actions for scripts/dev.sh (not a public entry point; always started through it with a
# scrubbed environment). Role credentials come only from `node infra/development/config.ts emit <role>`
# and are exported inside the one child that needs them; nothing is sourced, eval'd or placed in argv.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$ROOT"

refuse() { echo "dev: $*" >&2; exit 1; }

# The launcher's own programs keep what Node compiled for them (DEV-61). Set for each of them and never
# exported, so that no application gets it.
COMPILE_CACHE="$ROOT/node_modules/.cache/offscreen-dev"
own_node() { NODE_COMPILE_CACHE="$COMPILE_CACHE" node "$@"; }

# The base configuration where check_db has read it (DEV-60): a shell variable, which a subshell
# inherits and no program gets.
COMPOSE_ENTRIES=()
read_compose() {
  mapfile -d '' -t COMPOSE_ENTRIES < <(own_node "$ROOT/infra/development/config.ts" emit compose 2>/dev/null || true)
}

# Create the development bucket only when `s3.bucket.list` does not already name it.
ensure_object_storage_bucket() {
  local objects_id="$1" bucket="$2" listing create_out
  listing="$(echo 's3.bucket.list' | dk exec -i "$objects_id" weed shell 2>&1)" \
    || refuse "object storage bucket list failed"
  export OFFSCREEN_WEED_BUCKET_LIST="$listing" OFFSCREEN_WEED_BUCKET_NAME="$bucket"
  if own_node --input-type=module -e "
    import { bucketListed } from '$ROOT/infra/development/object-storage-bucket.ts';
    process.exit(bucketListed(process.env.OFFSCREEN_WEED_BUCKET_LIST ?? '', process.env.OFFSCREEN_WEED_BUCKET_NAME ?? '') ? 0 : 1);
  "; then
    unset OFFSCREEN_WEED_BUCKET_LIST OFFSCREEN_WEED_BUCKET_NAME
    return 0
  fi
  unset OFFSCREEN_WEED_BUCKET_LIST OFFSCREEN_WEED_BUCKET_NAME
  create_out="$(echo "s3.bucket.create -name $bucket" | dk exec -i "$objects_id" weed shell 2>&1)" && return 0
  printf '%s\n' "$create_out" >&2
  refuse "object storage bucket create failed"
}

# What durable execution stores in that bucket expires (DEV-89, DEV-90). Where the bucket is not there yet,
# nothing is done.
keep_payload_expiry() {
  local bucket
  bucket="$(own_node --input-type=module -e "import { OBJECTS_BUCKET } from '$ROOT/infra/development/object-storage-bucket.ts'; console.log(OBJECTS_BUCKET)")"
  compose_file objects exec -T objects sh -s -- "$bucket" <"$ROOT/infra/development/object-storage-expiry.sh" \
    || refuse "object storage did not take the expiry rule"
}

# Why the configuration module refuses, from its own error lines alone: what it prints on success
# holds secrets and goes nowhere here.
config_reason() {
  { own_node "$ROOT/infra/development/config.ts" emit "$@" 2>&1 >/dev/null || true; } \
    | sed -n 's/^dev config: //p'
}

# Whether setup never ran here, the only case in which it can run at all.
nothing_set_up() {
  local name
  for name in .env.compose .env.postgres .env.api .env.migrate .env.web .offscreen-dev-runtime/host-tls; do
    [ ! -e "$ROOT/$name" ] && [ ! -L "$ROOT/$name" ] || return 1
  done
}

refuse_configuration() {
  ! nothing_set_up \
    || refuse "this checkout is not set up (.env.compose is missing); run: pnpm dev:setup <docker-context> <web-port> <api-port> <postgres-port>"
  local role="$1"
  refuse "configuration for '$role' is not in order: $(config_reason "$@")"
}

# Export one validated role (requires the success sentinel from the config module). An optional second
# argument "admit" asks the module for its start-time collision checks.
load_role() {
  local entries=() entry emit_args=("$1")
  [ "${2:-}" != admit ] || emit_args+=(admit)
  if [ "$1" = compose ] && [ "${#COMPOSE_ENTRIES[@]}" -gt 0 ]; then
    entries=("${COMPOSE_ENTRIES[@]}")
  else
    mapfile -d '' -t entries < <(own_node "$ROOT/infra/development/config.ts" emit "${emit_args[@]}" 2>/dev/null || true)
  fi
  if [ "${#entries[@]}" -eq 0 ] || [ "${entries[${#entries[@]}-1]}" != OFFSCREEN_CONFIG_OK ]; then
    refuse_configuration "${emit_args[@]}"
  fi
  unset "entries[${#entries[@]}-1]"
  for entry in "${entries[@]}"; do export "${entry%%=*}=${entry#*=}"; done
}

# Drop every exported variable but the named ones. Done here and not by `env -i NAME=...`, which would
# show the values in the process list.
keep_only() {
  local name
  for name in $(compgen -e); do
    case " $* " in *" $name "*) ;; *) unset "$name" ;; esac
  done
}

dk() { docker --context "$DOCKER_CONTEXT" "$@"; }

compose() {
  docker --context "$DOCKER_CONTEXT" compose --project-name "$COMPOSE_PROJECT_NAME" \
    --project-directory "$ROOT" --env-file "$ROOT/.env.compose" -f "$ROOT/compose.yaml" "$@"
}

# Optional services (redis, rabbitmq, temporal, objects): each has its own Compose file and ports
# metadata, one service, no passthrough arguments.
compose_file() {
  local service="$1"
  shift
  docker --context "$DOCKER_CONTEXT" compose --project-name "$COMPOSE_PROJECT_NAME" \
    --project-directory "$ROOT" --env-file "$ROOT/.env.$service.ports" -f "$ROOT/compose.$service.yaml" "$@"
}

compose_service() {
  local service="$1"
  shift
  local members=("$service")
  # The relay in front of Temporal's web page is a second container of the same service.
  [ "$service" != temporal ] || members+=(temporal-relay)
  compose_file "$service" "$@" "${members[@]}"
}

# When this checkout's container of that service last started, in nanoseconds.
started_at() {
  local at
  at="$(dk container inspect --format '{{.State.StartedAt}}' "${COMPOSE_PROJECT_NAME}-$1-1" 2>/dev/null)" \
    || refuse "Temporal container is unreadable"
  date -u -d "$at" +%s%N
}

# Whether the relay, in the given state, serves the server that runs now: it shares the network of
# the server's container, which a later start of that container replaces.
relay_ready() {
  [ "$1" = "present running healthy" ] && [ "$(started_at temporal-relay)" -gt "$(started_at temporal)" ]
}

# The server first, then the relay, made anew where it does not serve that server.
temporal_up() {
  local relay anew=()
  compose_file temporal up -d --wait temporal
  relay="$(resource_state temporal-relay '')" || exit 1
  relay_ready "$relay" || anew=(--no-deps --force-recreate)
  compose_file temporal up -d --wait "${anew[@]}" temporal-relay
}

# Zero or one container ID per line list; anything else is ambiguous.
single_id() {
  local lines
  lines="$(printf '%s\n' "$1" | sed '/^$/d')"
  [ "$(printf '%s' "$lines" | grep -c '')" -le 1 ] || refuse "ambiguous $2 containers for this checkout"
  [ -z "$lines" ] || printf '%s' "$lines" | grep -Eq '^[0-9a-f]{12,64}$' || refuse "unexpected container identifier"
  printf '%s' "$lines"
}

# Compares one container's (and its volume's or network's) metadata projection with the expected owned
# resource of one service. Receives JSON only through argv; prints "<status> <health>" on success.
VERIFY_JS='
const [root, project, service, hostPort, containerJson, volumeJson, networkJson] = process.argv.slice(1);
const SPECS = {
  postgres: {
    what: "PostgreSQL", containerPorts: ["5432/tcp"], volume: "pgdata", network: null,
    mounts: [
      { Type: "volume", Name: project + "_pgdata", Destination: "/var/lib/postgresql" },
      { Type: "bind", Source: root + "/infra/development/postgres-init.sh", Destination: "/docker-entrypoint-initdb.d/10-offscreen-roles.sh", RW: false },
    ],
  },
  redis: {
    what: "Redis", containerPorts: ["6379/tcp"], volume: null, network: "cache",
    mounts: [
      { Type: "bind", Source: root + "/infra/development/redis.conf", Destination: "/usr/local/etc/redis/redis.conf", RW: false },
      { Type: "bind", Source: root + "/.offscreen-dev-runtime/redis/users.acl", Destination: "/etc/offscreen/users.acl", RW: false },
      { Type: "tmpfs", Destination: "/data" },
    ],
  },
  objects: {
    what: "Object storage", containerPorts: ["8333/tcp"], volume: "objects-data", network: "objects",
    mounts: [
      { Type: "volume", Name: project + "_objects-data", Destination: "/data" },
      { Type: "bind", Source: root + "/.offscreen-dev-runtime/objects/s3.json", Destination: "/etc/offscreen/s3.json", RW: false },
    ],
  },
  rabbitmq: {
    what: "RabbitMQ", containerPorts: ["5672/tcp", "15672/tcp"], volume: "rabbitmq-data", network: "broker",
    mounts: [
      { Type: "volume", Name: project + "_rabbitmq-data", Destination: "/var/lib/rabbitmq" },
      { Type: "bind", Source: root + "/infra/development/rabbitmq.conf", Destination: "/etc/rabbitmq/conf.d/20-definitions.conf", RW: false },
      { Type: "bind", Source: root + "/.offscreen-dev-runtime/rabbitmq/users.json", Destination: "/etc/rabbitmq/definitions/10-users.json", RW: false },
      { Type: "bind", Source: root + "/infra/kubernetes/platform/rabbitmq/chart/definitions/topology.json", Destination: "/etc/rabbitmq/definitions/20-topology.json", RW: false },
    ],
  },
  temporal: {
    what: "Temporal", containerPorts: ["7233/tcp", "8233/tcp"], volume: "temporal-data", network: "temporal",
    mounts: [
      { Type: "volume", Name: project + "_temporal-data", Destination: "/home/temporal" },
    ],
  },
  "temporal-relay": {
    what: "Temporal", containerPorts: [], volume: null, network: null, file: "temporal",
    mounts: [
      { Type: "bind", Source: root + "/infra/development/temporal-relay.cfg", Destination: "/usr/local/etc/haproxy/haproxy.cfg", RW: false },
    ],
  },
};
const { realIo, sameBindSource, verifyBindMounts } = require(root + "/infra/development/docker-identity.ts");
const io = realIo();
const spec = SPECS[service];
const fail = (why) => { console.error("dev: " + spec.what + " resource is not owned by this checkout (" + why + ")"); process.exit(1); };
const sub = (kind, short, json) => {
  const r = JSON.parse(json);
  if (r === null) return null;
  const l = r.labels ?? {};
  if (r.name !== project + "_" + short || l["com.docker.compose.project"] !== project || l["com.docker.compose." + kind] !== short) fail(kind + " labels");
  return r;
};
const volume = spec.volume ? sub("volume", spec.volume, volumeJson) : null;
const network = spec.network ? sub("network", spec.network, networkJson) : null;
const c = JSON.parse(containerJson);
if (c === null) process.exit(0);
if (spec.volume && volume === null) fail("volume missing");
if (spec.network) {
  if (network === null) fail("network missing");
  const names = Object.keys(c.networks ?? {});
  if (names.length !== 1 || names[0] !== project + "_" + spec.network) fail("networks");
}
const l = c.labels ?? {};
const want = {
  "com.docker.compose.project": project,
  "com.docker.compose.service": service,
  "com.docker.compose.project.working_dir": root,
  "com.docker.compose.project.config_files": root + (service === "postgres" ? "/compose.yaml" : "/compose." + (spec.file ?? service) + ".yaml"),
  "com.docker.compose.container-number": "1",
  "com.docker.compose.oneoff": "False",
};
// Labels: exact, or the UNC spelling of the same path; never the opaque form.
for (const [k, v] of Object.entries(want)) {
  const got = l[k];
  const path = k.endsWith("working_dir") || k.endsWith("config_files");
  if (got !== v && !(path && typeof got === "string" && got.startsWith("\\\\") && sameBindSource(got, v, io).ok)) fail("label " + k);
}
const ports = c.ports ?? {};
const keys = Object.keys(ports);
const hostPorts = hostPort ? hostPort.split(",") : [];
if (keys.length !== spec.containerPorts.length || hostPorts.length !== keys.length) fail("port mapping");
spec.containerPorts.forEach((containerPort, i) => {
  const b = ports[containerPort];
  if (!Array.isArray(b) || b.length !== 1 || b[0].HostIp !== "127.0.0.1" || b[0].HostPort !== hostPorts[i]) fail("port mapping");
});
// Some engines list a tmpfs only under HostConfig.Tmpfs.
const mounts = [...(c.mounts ?? [])];
for (const destination of Object.keys(c.tmpfs ?? {})) {
  if (!mounts.some((m) => m.Destination === destination)) mounts.push({ Type: "tmpfs", Destination: destination });
}
if (mounts.length !== spec.mounts.length) fail("mounts");
const reported = [];
const intended = [];
for (const exp of spec.mounts) {
  const found = mounts.filter((m) => m.Destination === exp.Destination);
  const isBind = exp.Type === "bind";
  if (found.length !== 1 || Object.entries(exp).some(([k, v]) => !(isBind && k === "Source") && found[0][k] !== v)) fail("mount " + exp.Destination);
  if (isBind) {
    reported.push(found[0].Source);
    intended.push(exp.Source.slice(root.length + 1));
  }
}
if (intended.length > 0 && !verifyBindMounts(reported, intended.map((rel) => root + "/" + rel), io).ok) fail("mount source");
console.log(String(c.status) + " " + String(c.health?.Status ?? "none"));
'

refuse_silent_docker() {
  refuse "Docker does not answer. Start Docker Desktop (on Linux: sudo systemctl start docker), wait until 'docker ps' works, then run the command again."
}

# Prints "absent" or "present <status> <health>" for this checkout's owned service ("postgres" or
# an optional one); refuses (never repairs, adopts or deletes) anything foreign, ambiguous or unreadable.
# Needs DOCKER_CONTEXT and COMPOSE_PROJECT_NAME; metadata projections only.
# Refuses when the selected Docker context is not a verified local engine socket.
verify_local_docker_context() {
  local ctx_out host skip_tls answer
  command -v docker >/dev/null \
    || refuse "the docker command was not found. Start Docker Desktop, or install Docker, then run the command again."
  # Under WSL a stopped Docker Desktop can leave a command of that name that only says it is missing.
  timeout --kill-after=5 15 docker --version >/dev/null 2>&1 || refuse_silent_docker
  ctx_out="$(timeout --kill-after=5 15 docker context inspect "$DOCKER_CONTEXT" \
    --format '{{.Endpoints.docker.Host}}|{{.Endpoints.docker.SkipTLSVerify}}' 2>/dev/null)" \
    || refuse "Docker has no readable context under the name in DOCKER_CONTEXT of .env.compose; list them with: docker context ls"
  host="${ctx_out%|*}"
  skip_tls="${ctx_out##*|}"
  if ! [[ "$host" =~ ^unix:///[^[:space:]]+$ ]]; then
    answer="$(own_node "$ROOT/infra/development/docker-engine.ts" engine "$DOCKER_CONTEXT" "$host" "$skip_tls" 2>&1 >/dev/null)" || {
      [[ "$answer" != *"refuse engine-silent"* ]] || refuse_silent_docker
      refuse "DOCKER_CONTEXT in .env.compose names an engine that is not this computer's; use a local unix socket, or Docker Desktop's desktop-linux"
    }
  fi
}

resource_state() {
  local service="$1" host_port="$2" what volume='' network=''
  case "$service" in
    postgres) what=PostgreSQL; volume=pgdata ;;
    redis) what=Redis; network=cache ;;
    rabbitmq) what=RabbitMQ; volume=rabbitmq-data; network=broker ;;
    temporal) what=Temporal; volume=temporal-data; network=temporal ;;
    temporal-relay) what=Temporal ;;
    objects) what='Object storage'; volume=objects-data; network=objects ;;
    *) refuse "unknown service" ;;
  esac
  local ids_label ids_name id listing volume_json='null' network_json='null' container_json='null' result
  verify_local_docker_context
  ids_label="$(dk ps -a --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME" \
    --filter "label=com.docker.compose.service=$service" --format '{{.ID}}' 2>/dev/null)" \
    || refuse_silent_docker
  ids_name="$(dk container ls -a --filter "name=^/${COMPOSE_PROJECT_NAME}-${service}-1\$" --format '{{.ID}}' 2>/dev/null)" \
    || refuse_silent_docker
  ids_label="$(single_id "$ids_label" "$what")"
  ids_name="$(single_id "$ids_name" "$what")"
  [ "$ids_label" = "$ids_name" ] || refuse "conflicting $what containers for this checkout"
  id="$ids_label"
  # A here-string, not a pipe: grep -q stops at its match, and with pipefail the writer it cuts off
  # would read as "not found".
  if [ -n "$volume" ]; then
    listing="$(dk volume ls --format '{{.Name}}' 2>/dev/null)" || refuse "Docker volumes are unreadable"
    if grep -Fxq "${COMPOSE_PROJECT_NAME}_${volume}" <<<"$listing"; then
      volume_json="$(dk volume inspect --format '{"name":{{json .Name}},"labels":{{json .Labels}}}' \
        "${COMPOSE_PROJECT_NAME}_${volume}" 2>/dev/null)" || refuse "$what volume is unreadable"
    fi
  fi
  if [ -n "$network" ]; then
    listing="$(dk network ls --format '{{.Name}}' 2>/dev/null)" || refuse "Docker networks are unreadable"
    if grep -Fxq "${COMPOSE_PROJECT_NAME}_${network}" <<<"$listing"; then
      network_json="$(dk network inspect --format '{"name":{{json .Name}},"labels":{{json .Labels}}}' \
        "${COMPOSE_PROJECT_NAME}_${network}" 2>/dev/null)" || refuse "$what network is unreadable"
    fi
  fi
  if [ -n "$id" ]; then
    container_json="$(dk container inspect --format \
      '{"labels":{{json .Config.Labels}},"ports":{{json .HostConfig.PortBindings}},"mounts":{{json .Mounts}},"tmpfs":{{json .HostConfig.Tmpfs}},"networks":{{json .NetworkSettings.Networks}},"status":{{json .State.Status}},"health":{{json .State.Health}}}' \
      "$id" 2>/dev/null)" || refuse "$what container is unreadable"
  fi
  result="$(own_node -e "$VERIFY_JS" "$ROOT" "$COMPOSE_PROJECT_NAME" "$service" "$host_port" "$container_json" "$volume_json" "$network_json")" \
    || exit 1
  if [ -z "$id" ]; then echo absent; else echo "present $result"; fi
}

# This checkout's PostgreSQL state (see resource_state).
db_state() {
  (
    load_role compose
    resource_state postgres "$POSTGRES_PORT"
  )
}

# This checkout's optional service state; the optional configuration must already exist (setup is explicit).
service_state() {
  (
    service_roles "$1" "${2:-}"
    case "$1" in
      redis) resource_state redis "$REDIS_PORT" ;;
      rabbitmq) resource_state rabbitmq "$RABBITMQ_PORT,$RABBITMQ_MANAGEMENT_PORT" ;;
      temporal) temporal_state ;;
      objects) resource_state objects "$OBJECT_STORAGE_PORT" ;;
    esac
  )
}

# One state for the server and its relay: healthy only where both serve, absent only without both.
temporal_state() {
  local relay server
  relay="$(resource_state temporal-relay '')" || exit 1
  server="$(resource_state temporal "$TEMPORAL_PORT,$TEMPORAL_UI_PORT")" || exit 1
  if [ "$server" = absent ] && [ "$relay" != absent ]; then
    echo 'present exited none'
  elif [ "$server" = "present running healthy" ] && ! relay_ready "$relay"; then
    echo 'present running unhealthy'
  else
    echo "$server"
  fi
}

# Base and optional-service roles in the current shell; absent metadata is a setup instruction, never
# auto-creation.
service_roles() {
  local service="$1" role setup_args
  local what="${service^}"
  case "$service" in
    redis) role=redisPorts; setup_args='<port>' ;;
    rabbitmq) role=rabbitmqPorts; setup_args='<port> <management-port>'; what=RabbitMQ ;;
    temporal) role=temporalPorts; setup_args='<port> <ui-port>' ;;
    objects) role=objectsPorts; setup_args='<port>' ;;
  esac
  load_role compose
  [ -e "$ROOT/.env.$service.ports" ] || [ -L "$ROOT/.env.$service.ports" ] \
    || refuse "$what is not configured for this checkout; run: pnpm dev:service $service setup $setup_args"
  load_role "$role" "${2:-}"
}

# The optional Phoenix service (infra/platform/observability/phoenix/REQUIREMENTS.md): Phoenix and its
# relay in the Compose project `<project>-phoenix`. compose-members.ts decides ownership; phoenix.ts
# readiness and whether Phoenix accepts the Worker's ingest key.
PHOENIX_HELPER="$ROOT/infra/development/phoenix.ts"

phoenix_roles() {
  load_role compose
  [ -e "$ROOT/.env.phoenix.ports" ] || [ -L "$ROOT/.env.phoenix.ports" ] \
    || refuse "Phoenix is not configured for this checkout; run: pnpm dev:service phoenix setup <port>"
  load_role phoenixPorts "${1:-}"
  verify_local_docker_context
}

phoenix_compose() {
  timeout --kill-after=10 180 docker --context "$DOCKER_CONTEXT" compose --project-name "${COMPOSE_PROJECT_NAME}-phoenix" \
    --project-directory "$ROOT" --env-file "$ROOT/.env.phoenix.ports" -f "$ROOT/compose.phoenix.yaml" "$@"
}

# Asked only after the members could not be read: a unix socket's context reads without its engine.
refuse_unconfirmed() {
  dk version >/dev/null 2>&1 || refuse_silent_docker
  refuse "$1 was not confirmed as this checkout's"
}

# One `<member> <status> <health>` line per member; refuses a service created from another directory.
phoenix_members() {
  NODE_COMPILE_CACHE="$COMPILE_CACHE" timeout --kill-after=5 60 node "$ROOT/infra/development/compose-members.ts" "$ROOT" "$DOCKER_CONTEXT" \
    "${COMPOSE_PROJECT_NAME}-phoenix" phoenix haproxy \
    || refuse_unconfirmed "Phoenix service"
}

phoenix_ready() {
  own_node "$PHOENIX_HELPER" ready "$PHOENIX_PORT" >/dev/null \
    || refuse "Phoenix did not answer on 127.0.0.1:$PHOENIX_PORT; inspect with: pnpm dev:service phoenix logs"
}

phoenix_action() {
  local action="$1" members
  case "$action" in
    up) phoenix_roles admit ;;
    *) phoenix_roles ;;
  esac
  members="$(phoenix_members)" || exit 1
  case "$action" in
    ps)
      printf '%s\n' "$members"
      echo "Phoenix http://127.0.0.1:$PHOENIX_PORT" ;;
    logs) phoenix_compose logs --no-color --tail 200 ;;
    stop)
      phoenix_compose stop || refuse "Phoenix stop did not complete"
      echo "dev: Phoenix stopped; traces and API keys are kept" ;;
    restart)
      phoenix_compose restart || refuse "Phoenix restart did not complete"
      phoenix_ready
      echo "dev: Phoenix restarted; http://127.0.0.1:$PHOENIX_PORT" ;;
    up)
      phoenix_compose up --detach --pull never \
        || refuse "Phoenix up did not complete; resources are left in place"
      phoenix_ready
      echo "dev: Phoenix ready; http://127.0.0.1:$PHOENIX_PORT" ;;
    *) refuse "unknown phoenix action" ;;
  esac
}

# This checkout's database must be the one healthy owned container, published on the configured port.
check_db() {
  local state
  read_compose
  state="$(db_state)"
  [ "$state" = "present running healthy" ] || refuse "PostgreSQL is not this checkout's running healthy container; run: pnpm dev:up"
  (
    load_role compose
    [ "$(compose port postgres 5432)" = "127.0.0.1:$POSTGRES_PORT" ] || refuse "PostgreSQL is published on a different port"
  )
}

# Every backing service at once (DEV-26, DEV-27, DEV-49), each through its own action and at the same time.
OPTIONAL_SERVICES=(redis rabbitmq temporal objects observability phoenix)

is_set_up() { [ "$1" = postgres ] || [ -e "$ROOT/.env.$1.ports" ] || [ -L "$ROOT/.env.$1.ports" ]; }

service_line() { printf '%-13s  %s\n' "$1" "$2"; }

# all_services <up|stop> <word for success> <service>...
all_services() {
  local verb="$1" done_word="$2" service failed=0 answers
  shift 2
  answers="$(mktemp -d)"
  for service in "$@"; do
    is_set_up "$service" || continue
    if [ "$service" = postgres ]; then
      if [ "$verb" = up ]; then set -- db; else set -- stop; fi
    else
      set -- service "$service" "$verb"
    fi
    { bash "$ROOT/scripts/dev-actions.sh" "$@" >"$answers/$service.log" 2>&1 && touch "$answers/$service.ok"; } &
  done
  wait || true
  for service in postgres "${OPTIONAL_SERVICES[@]}"; do
    [ -e "$answers/$service.log" ] || continue
    if [ -e "$answers/$service.ok" ]; then
      service_line "$service" "$done_word"
    else
      failed=1
      service_line "$service" failed
      tail -n 5 "$answers/$service.log" >&2
    fi
  done
  rm -rf "$answers"
  return "$failed"
}

# One word on a service, from the lines or words the service's own state query prints.
state_word() {
  local state
  case "$1" in
    postgres) state="$(db_state)" ;;
    observability) state="$(observability_roles; observability_members)" ;;
    phoenix) state="$(phoenix_roles; phoenix_members)" ;;
    *) state="$(service_state "$1")" ;;
  esac || { echo unknown; return; }
  if [ -z "$state" ] || grep -qv ' running ' <<<"$state"; then
    echo stopped
  elif grep -qE ' (starting|unhealthy)$' <<<"$state"; then
    echo 'not healthy'
  else
    echo up
  fi
}

services_status() {
  local service reasons
  reasons="$(mktemp)"
  for service in postgres "${OPTIONAL_SERVICES[@]}"; do
    if is_set_up "$service"; then service_line "$service" "$(state_word "$service" 2>>"$reasons")"; else service_line "$service" 'not set up'; fi
  done
  # Why any of them is unknown, each reason once (DEV-49).
  { grep '^dev: ' "$reasons" || true; } | sort -u >&2
  rm -f "$reasons"
}

# Looking at the data (DEV-22 to DEV-25, DEV-38): the login game_viewer can change nothing. Its password goes to the
# database and to the map's reader on stdin, never in argv.
DATA_DIR="$ROOT/.offscreen-dev-runtime/data"
TBLS_IMAGE='ghcr.io/k1low/tbls:v1.97.0@sha256:4d602901a7f47821735d4cf75faf528ee300c40a4ed56dcd88c4cabf8403d1c3'

data_password() {
  local file="$DATA_DIR/viewer-password"
  if [ ! -s "$file" ]; then
    mkdir -p "$DATA_DIR"
    (umask 077; node -p 'crypto.randomBytes(16).toString("hex")' >"$file")
  fi
  cat "$file"
}

data_renew_login() {
  local password
  password="$(data_password)" || refuse "the viewer password cannot be read"
  { cat "$ROOT/infra/development/data-viewer.sql"
    printf "ALTER ROLE game_viewer PASSWORD '%s';\n" "$password"
  } | compose exec -T postgres psql -X -q -1 -o /dev/null -v ON_ERROR_STOP=1 -U postgres -d game \
    || refuse "the read-only login could not be set up"
}

data_ensure_login() {
  local found
  found="$(compose exec -T postgres psql -X -At -U postgres -d game \
    -c "SELECT 1 FROM pg_roles WHERE rolname = 'game_viewer'")" || refuse "PostgreSQL did not answer"
  [ "$found" = 1 ] || data_renew_login
}

# As nobody inside the container: psql's own commands cannot touch the database's files.
data_query() {
  data_ensure_login
  compose exec -T --user nobody postgres psql -X -v ON_ERROR_STOP=1 -P pager=off -U game_viewer -d game -c "$1"
}

# Renewing the login also adds what the list needs, so a database from before gets it here.
data_statements() {
  data_renew_login
  data_query "$(cat "$ROOT/infra/development/statements.sql")"
}

data_connect() {
  data_renew_login
  printf '%s\n' "host      127.0.0.1" "port      $POSTGRES_PORT" "database  game" "user      game_viewer" \
    "password  in $DATA_DIR/viewer-password"
}

data_map() {
  local tables
  data_renew_login
  # tbls takes its whole configuration on stdin, and prints its errors where its answer goes.
  tables="$(printf '%s\n' "dsn: postgres://game_viewer:$(data_password)@127.0.0.1:5432/game?sslmode=disable" \
    "exclude: ['drizzle.*', 'usage_archive.*', 'statements.*']" \
    | dk run --rm -i --network "container:$COMPOSE_PROJECT_NAME-postgres-1" --memory 256m "$TBLS_IMAGE" \
      out -c /dev/stdin -t json)" || refuse "the tables could not be read: ${tables:0:300}"
  exec node "$ROOT/infra/development/data-map.ts" "$1" <<<"$tables"
}

# The optional observability group (infra/platform/observability/dev/REQUIREMENTS.md): five members in
# this checkout's Compose project. compose-members.ts decides ownership, observability-group.ts readiness.
OBS_GROUP="$ROOT/infra/development/observability-group.ts"
OBS_MEMBERS=(collector prometheus loki tempo grafana)

observability_roles() {
  load_role compose
  [ -e "$ROOT/.env.observability.ports" ] || [ -L "$ROOT/.env.observability.ports" ] \
    || refuse "Observability is not configured for this checkout; run: pnpm dev:service observability setup <otlp-port> <grafana-port>"
  load_role observabilityPorts
  verify_local_docker_context
}

# One `<member> <status> <health>` line per member; refuses a group created from another directory.
observability_members() {
  NODE_COMPILE_CACHE="$COMPILE_CACHE" timeout --kill-after=5 60 node "$ROOT/infra/development/compose-members.ts" "$ROOT" "$DOCKER_CONTEXT" \
    "$COMPOSE_PROJECT_NAME" "${OBS_MEMBERS[@]}" \
    || refuse_unconfirmed "observability group"
}

observability_compose() {
  timeout --kill-after=10 180 docker --context "$DOCKER_CONTEXT" compose --project-name "$COMPOSE_PROJECT_NAME" \
    --project-directory "$ROOT" --env-file "$ROOT/.env.observability.ports" -f "$ROOT/compose.observability.yaml" "$@"
}

observability_ready() {
  local answer
  answer="$(own_node "$OBS_GROUP" ready "$GRAFANA_PORT" "$ROOT/.env.observability.grafana")" \
    || refuse "the observability group is $answer; inspect with: pnpm dev:service observability logs"
}

# OBG-38: a read from inside the group. A malformed query is refused before any Docker call.
observability_query() {
  local url members
  url="$(own_node "$ROOT/infra/development/observability-query.ts" url "$@")" || exit 1
  observability_roles
  members="$(observability_members)" || exit 1
  # Read one byte past the bound, so an answer over it is refused rather than cut.
  local answer limit=2000000 failure
  failure="$(mktemp)"
  answer="$(observability_compose exec -T prometheus wget -qO- "$url" 2>"$failure" | head -c $((limit + 1)))" || {
    if grep -q '400 Bad Request' "$failure"; then
      rm -f "$failure"
      refuse "the backend refused the query as malformed (HTTP 400); check the expression"
    fi
    rm -f "$failure"
    refuse "the observability query failed; check: pnpm dev:service observability ps"
  }
  rm -f "$failure"
  [ "${#answer}" -le "$limit" ] || refuse "the answer is over 2 MB; narrow the query"
  printf '%s\n' "$answer"
}

observability_action() {
  local action="$1" members
  observability_roles
  members="$(observability_members)" || exit 1
  case "$action" in
    ps)
      printf '%s\n' "$members"
      echo "OTLP 127.0.0.1:$OTLP_PORT  Grafana http://127.0.0.1:$GRAFANA_PORT" ;;
    logs) observability_compose logs --no-color --tail 200 ;;
    stop)
      observability_compose stop --timeout 30 || refuse "observability stop did not complete"
      echo "dev: observability group stopped; data is kept" ;;
    restart)
      observability_compose restart || refuse "observability restart did not complete"
      observability_ready
      echo "dev: observability group restarted; Grafana http://127.0.0.1:$GRAFANA_PORT" ;;
    up)
      # Stopped containers only (DEV-59): one that runs stays, and so does every volume.
      observability_compose rm --force "${OBS_MEMBERS[@]}" \
        || refuse "the stopped members of the observability group could not be made anew"
      observability_compose up --detach --pull never \
        || refuse "observability up did not complete; resources are left in place"
      observability_ready
      echo "dev: observability group ready; Grafana http://127.0.0.1:$GRAFANA_PORT" ;;
  esac
}

# Application telemetry: export goes to this checkout's group only while its Collector is running.
# Every failure leaves export off and never stops the application.
OBS_PROJECTION=()

observability_projection() {
  [ -e "$ROOT/.env.observability.ports" ] || return 0
  local port members
  if port="$(load_role observabilityPorts && printf '%s' "$OTLP_PORT")" 2>/dev/null \
    && members="$( (load_role compose && verify_local_docker_context && observability_members) 2>/dev/null)" \
    && [[ "$members" == *$'collector running '* ]]; then
    OBS_PROJECTION=(OTEL_SDK_DISABLED=false "OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:$port" DEPLOYMENT_ENVIRONMENT=development)
  else
    echo "dev: observability export is off (the observability group is not running); starting without it" >&2
  fi
}

# Only immediately before the final exec of an application.
observability_export() {
  local entry
  for entry in "${OBS_PROJECTION[@]}"; do export "${entry%%=*}=${entry#*=}"; done
}

# Agent metadata tracing for the story Worker: only with an ingest key that this checkout's running
# Phoenix accepts. Every failure leaves tracing off, says why and never stops the Worker.
AGENT_TRACING_PROJECTION=()

agent_tracing_projection() {
  [ -e "$ROOT/.env.phoenix.ingest" ] || [ -L "$ROOT/.env.phoenix.ingest" ] || return 0
  local state port entries=() answer reason=''
  state="$( (phoenix_roles >/dev/null && printf '%s\n' "$PHOENIX_PORT" && phoenix_members) 2>/dev/null)" || state=''
  port="${state%%$'\n'*}"
  if [[ "$state" != *$'\nphoenix running '* || "$state" != *$'\nhaproxy running '* ]]; then
    reason='Phoenix is not running'
  else
    mapfile -d '' -t entries < <(own_node "$ROOT/infra/development/config.ts" emit agentTracingClient 2>/dev/null)
    if [ "${#entries[@]}" -ne 3 ] || [ "${entries[2]}" != OFFSCREEN_CONFIG_OK ]; then
      reason=".env.phoenix.ingest is invalid: $(config_reason agentTracingClient)"
    elif ! answer="$(PHOENIX_API_KEY="${entries[1]#*=}" own_node "$PHOENIX_HELPER" accepts "$port" 2>/dev/null)"; then
      case "$answer" in
        refused) reason='Phoenix refused the key in .env.phoenix.ingest; save a current system key there' ;;
        *) reason='Phoenix did not answer' ;;
      esac
    else
      AGENT_TRACING_PROJECTION=("${entries[0]}" "${entries[1]}")
    fi
  fi
  [ -z "$reason" ] || echo "dev: agent tracing is off ($reason); starting without it" >&2
}

agent_tracing_export() {
  local entry
  for entry in "${AGENT_TRACING_PROJECTION[@]}"; do export "${entry%%=*}=${entry#*=}"; done
}

# Validate one role (and its identity) in a subshell so nothing is exported into the caller.
admit() { ( load_role "$1" ) || exit 1; }

action="${1:-}"
[ "$#" -gt 0 ] && shift
arity() { local want="$1"; shift; [ "$#" -eq "$want" ] || refuse "usage: dev.sh setup <docker-context> <web-port> <api-port> <postgres-port> | host-identity | db | stop | migrate | dev | stripe-forward | api-dev | api-start | api-watch | check-db | web | play <prepare|provision-scripted|provision-live|worker> | admin <setup|disable> | data <query|map|connect|statements> | up | stop-all | status | service <redis|rabbitmq|temporal|objects|observability|phoenix> <setup|up|ps|logs|stop|restart> | service observability query <kind> <expression>"; }

check_play_services() {
  local service state
  for service in redis temporal objects; do
    state="$(service_state "$service")"
    [ "$state" = "present running healthy" ] || refuse "$service is not running healthy; run: pnpm dev:up"
  done
}

# `turbo watch` owns the loop: it rebuilds edited packages in dependency order and stops everything on
# Ctrl-C. The API restarts itself (`node --watch`) and Web hot-reloads (`next dev`). A failed build
# writes nothing, and `--continue=always` still starts the apps on the last good output. The Worker is
# not restarted on edits.
# Cache off while watching: with it on, `turbo watch` 2.10.13 exits after a few edits.
# Run Turbo's own binary: `pnpm exec` forwards a second Ctrl-C, which Turbo reads as "force kill".
watch_apps() {
  TURBO_CACHE=local:,remote: exec "$ROOT/node_modules/.bin/turbo" watch serve --continue=always "$@"
}

NOT_FORWARDED="Stripe events are not forwarded"

# Stripe cannot reach a workstation, so its CLI fetches the test account's events and posts them to the
# API. The CLI prints the webhook secret when it starts; that and the key are masked here.
forward_stripe_events() {
  local issued
  load_role api
  export STRIPE_API_KEY="$STRIPE_SECRET_KEY"
  local expected="$STRIPE_WEBHOOK_SECRET" port="$API_PORT"
  keep_only PATH HOME STRIPE_API_KEY
  issued="$(stripe listen --print-secret --skip-update 2>/dev/null)" \
    || refuse "$NOT_FORWARDED: the account did not answer the Stripe CLI; check the key in .env.api and the network, then restart pnpm dev"
  [ "$issued" = "$expected" ] \
    || refuse "$NOT_FORWARDED: STRIPE_WEBHOOK_SECRET in .env.api is not the secret of this key; see packages/commerce/billing/README.md"
  # --skip-verify: the API has this checkout's own certificate (DEV-13).
  stripe listen --all-snapshot --skip-verify --skip-update --color off \
    --forward-to "https://127.0.0.1:$port/api/billing/webhook" 2>&1 \
    | sed -u -E 's/(whsec|[sr]k_test)_[A-Za-z0-9_]*/\1_…/g' || true
  refuse "$NOT_FORWARDED any more: the Stripe CLI ended; restart pnpm dev"
}

# Where payment is tried with a test key, its events go over the message broker to the Worker of
# story writing (DEV-85). The API's role names the broker only where it is set up.
check_payment_setup() {
  (
    load_role api
    [[ "${STRIPE_SECRET_KEY:-}" == [sr]k_test_* ]] || exit 0
    [ -n "${RABBITMQ_URL:-}" ] \
      || refuse "payment is set up with a test key and the message broker is not; run: pnpm dev:service rabbitmq setup <port> <management-port>, then pnpm dev:up"
    [ -e "$ROOT/.env.play" ] \
      || refuse "payment is set up with a test key and story writing, whose Worker takes its events, is not; run: pnpm dev:play prepare <worker-health-port>"
    state="$(service_state rabbitmq)" || exit 1
    [ "$state" = "present running healthy" ] || refuse "rabbitmq is not running healthy; run: pnpm dev:up"
  ) || exit 1
}

run_dev_apps() {
  local apps=(--filter=@offscreen/api --filter=@offscreen/web)
  # Every role an application will read, before any of them starts (DEV-12).
  admit api
  admit web
  check_payment_setup
  if [ -e "$ROOT/.env.admin" ] || [ -L "$ROOT/.env.admin" ]; then admit admin; fi
  if [ -e "$ROOT/.env.play" ]; then
    check_play_services
    admit worker
    apps+=(--filter=@offscreen/worker)
  fi
  if ( load_role api; [[ "${STRIPE_SECRET_KEY:-}" == [sr]k_test_* ]] ); then
    if command -v stripe >/dev/null; then
      apps+=(--filter=@offscreen/infra-development)
    else
      echo "dev: $NOT_FORWARDED: the Stripe CLI is not installed" >&2
    fi
  fi
  watch_apps "${apps[@]}"
}

run_worker() {
  local temporal_id
  observability_projection
  # The Worker runs with preview off: none of these may come from the caller's shell.
  unset DEV_INSPECTORS PREVIEW_REDIS_URL PREVIEW_SUBSCRIBER_REDIS_URL
  agent_tracing_projection
  load_role worker
  temporal_id="$(dk ps -q --filter "name=^/${COMPOSE_PROJECT_NAME}-temporal-1\$")"
  # Pinned versioning: new Runs need a current deployment version, which exists only once the
  # Worker's pollers have registered.
  (
    for _ in $(seq 1 60); do
      sleep 1
      dk exec "$temporal_id" temporal worker deployment set-current-version \
        --address 127.0.0.1:7233 --namespace "$TEMPORAL_NAMESPACE" \
        --deployment-name "$WORKER_DEPLOYMENT_NAME" --build-id "$WORKER_BUILD_ID" --yes >/dev/null 2>&1 && exit 0
    done
    echo "dev: could not set the current Worker deployment version" >&2
  ) &
  cd "$ROOT/apps/worker"
  observability_export
  agent_tracing_export
  exec node dist/main.js
}

case "$action" in
  setup)
    arity 4 "$@"
    exec node "$ROOT/infra/development/config.ts" setup "$@" ;;
  host-identity)
    arity 0 "$@"
    exec node "$ROOT/infra/development/config.ts" host-identity ;;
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
  up)
    arity 0 "$@"
    all_services up up postgres redis rabbitmq temporal objects observability || exit 1 ;;
  stop-all)
    arity 0 "$@"
    all_services stop stopped postgres "${OPTIONAL_SERVICES[@]}" || exit 1 ;;
  status)
    arity 0 "$@"
    services_status | own_node "$ROOT/infra/development/status-report.ts" ;;
  service)
    service="${1:-}"
    case "$service" in
      redis) setup_usage='setup <port>' ;;
      rabbitmq) setup_usage='setup <port> <management-port>' ;;
      temporal) setup_usage='setup <port> <ui-port>' ;;
      objects) setup_usage='setup <port>' ;;
      observability) setup_usage='setup <otlp-port> <grafana-port>' ;;
      phoenix) setup_usage='setup <port>' ;;
      *) refuse "usage: dev.sh service <redis|rabbitmq|temporal|objects|observability|phoenix> <setup|up|ps|logs|stop|restart>" ;;
    esac
    shift
    action="${1:-}"
    [ "$#" -gt 0 ] && shift
    case "$action" in
      query)
        [ "$service" = observability ] && [ "$#" -eq 2 ] \
          || refuse "usage: dev.sh service observability query <logs|traces|trace|metrics> <expression>"
        observability_query "$@" ;;
      setup)
        want=1
        case "$service" in rabbitmq|temporal|observability) want=2 ;; esac
        [ "$#" -eq "$want" ] || refuse "usage: dev.sh service $service $setup_usage"
        exec node "$ROOT/infra/development/config.ts" setup-service "$service" "$@" ;;
      up|ps|logs|stop|restart)
        [ "$#" -eq 0 ] || refuse "usage: dev.sh service $service $action"
        [ "$service" != observability ] || { observability_action "$action"; exit 0; }
        [ "$service" != phoenix ] || { phoenix_action "$action"; exit 0; }
        # Port-collision admission is a start-time check only.
        admit_arg=""
        [ "$action" != up ] || admit_arg=admit
        state="$(service_state "$service" "$admit_arg")"
        service_roles "$service" "$admit_arg"
        case "$action" in
          up)
            if [ "$service" = temporal ]; then temporal_up; else compose_service "$service" up -d --wait; fi
            [ "$service" != objects ] || keep_payload_expiry
            exit 0 ;;
          ps|logs) compose_service "$service" "$action"; exit 0 ;;
          stop)
            [ "$state" != absent ] || { echo "dev: no $service container for this checkout"; exit 0; }
            compose_service "$service" stop; exit 0 ;;
          restart)
            [ "$state" != absent ] || refuse "no $service container for this checkout; run: pnpm dev:service $service up"
            compose_service "$service" restart
            for _ in $(seq 1 30); do
              state="$(service_state "$service")" || exit 1
              [ "$state" != "present running healthy" ] || exit 0
              sleep 1
            done
            refuse "$service did not become healthy after restart" ;;
        esac ;;
      *) refuse "usage: dev.sh service $service <$setup_usage|up|ps|logs|stop|restart>" ;;
    esac ;;
  migrate)
    arity 0 "$@"
    check_db
    admit migrate
    pnpm --filter @offscreen/db build
    load_role migrate
    exec node "$ROOT/packages/foundation/db/dist/src/migrations/migrate.entry.js" \
      "$ROOT/tools/db-migrations/migrations" ;;
  dev)
    arity 0 "$@"
    check_db
    run_dev_apps ;;
  play)
    sub="${1:-}"
    [ "$#" -gt 0 ] && shift
    check_db
    check_play_services
    load_role compose
    case "$sub" in
      prepare)
        [ "$#" -eq 1 ] || refuse "usage: dev.sh play prepare <worker-health-port>"
        node "$ROOT/infra/development/config.ts" setup-play "$1"
        pnpm exec turbo run build --filter='@offscreen/storyteller-publish' --filter='@offscreen/usage' --filter='@offscreen/worker'
        objects_ids="$(dk ps -q --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME" --filter "label=com.docker.compose.service=objects")"
        objects_id="$(single_id "$objects_ids" 'Object storage')"
        dev_object_bucket="$(node --input-type=module -e "import { OBJECTS_BUCKET } from '$ROOT/infra/development/object-storage-bucket.ts'; console.log(OBJECTS_BUCKET)")"
        ensure_object_storage_bucket "$objects_id" "$dev_object_bucket"
        keep_payload_expiry
        (
          unset DEV_INSPECTORS PREVIEW_SUBSCRIBER_REDIS_URL
          load_role api
          # Only the database address: the API's other secrets are not the tool's (DEV-42).
          keep_only PATH HOME DATABASE_URL
          exec node "$ROOT/tools/storyteller-publish/dist/src/cli.js" publish "$ROOT/content/storyteller" --operator local-development
        ) ;;
      provision-scripted)
        [ "$#" -eq 0 ] || refuse "usage: dev.sh play provision-scripted"
        [ -e "$ROOT/.env.play" ] || refuse "run first: pnpm dev:play prepare <worker-health-port>"
        pnpm exec turbo run build --filter='@offscreen/usage' --filter='@offscreen/authn'
        load_role migrate
        exec node "$ROOT/infra/development/provision-scripted.ts" ;;
      provision-live)
        [ "$#" -ge 1 ] && [ "$#" -le 2 ] || refuse "usage: dev.sh play provision-live <email> [usd]"
        [ -e "$ROOT/.env.play" ] || refuse "run first: pnpm dev:play prepare <worker-health-port>"
        pnpm exec turbo run build --filter='@offscreen/usage' --filter='@offscreen/authn'
        load_role migrate
        exec node "$ROOT/infra/development/provision-live.ts" "$@" ;;
      worker)
        [ "$#" -eq 0 ] || refuse "usage: dev.sh play worker"
        run_worker ;;
      *) refuse "usage: dev.sh play <prepare <worker-health-port>|provision-scripted|provision-live <email> [usd]|worker>" ;;
    esac ;;
  admin)
    sub="${1:-}"
    [ "$#" -gt 0 ] && shift
    case "$sub" in
      setup)
        [ "$#" -eq 1 ] || refuse "usage: dev.sh admin setup <email>"
        check_db
        pnpm exec turbo run build --filter='@offscreen/db' --filter='@offscreen/authn' --filter='@offscreen/admin...'
        exec node "$ROOT/infra/development/admin-setup.ts" setup "$1" ;;
      disable)
        [ "$#" -eq 0 ] || refuse "usage: dev.sh admin disable"
        exec node "$ROOT/infra/development/admin-setup.ts" disable ;;
      *) refuse "usage: dev.sh admin <setup <email>|disable>" ;;
    esac ;;
  data)
    usage='usage: dev.sh data <query <statement>|map [port]|connect|statements>'
    sub="${1:-}"
    [ "$#" -gt 0 ] && shift
    case "$sub" in
      query) [ "$#" -eq 1 ] || refuse "$usage" ;;
      connect|statements) [ "$#" -eq 0 ] || refuse "$usage" ;;
      map) [ "$#" -le 1 ] && [[ "${1:-8791}" =~ ^[1-9][0-9]{3,4}$ ]] || refuse "$usage" ;;
      *) refuse "$usage" ;;
    esac
    check_db
    load_role compose
    case "$sub" in
      query) data_query "$1" ;;
      connect) data_connect ;;
      statements) data_statements ;;
      map) data_map "${1:-8791}" ;;
    esac ;;
  check-db)
    arity 0 "$@"
    check_db ;;
  api-start|api-watch)
    # `api-watch` is the development process: Node restarts it when a compiled file it loaded changes.
    arity 0 "$@"
    check_db
    observability_projection
    # Who may inspect comes only from .env.api, never from the caller's shell.
    unset DEV_INSPECTORS PREVIEW_SUBSCRIBER_REDIS_URL
    load_role api
    # Local Admin is opt-in: only this child gets the Admin database password. -L also catches a
    # dangling link, which load_role then refuses. The cookie prefix is the checkout's project name.
    # The local entry has the inspection routes; the release entry (main.js) is for the image only.
    entry=(dist/src/dev-main.js)
    if [ -e "$ROOT/.env.admin" ] || [ -L "$ROOT/.env.admin" ]; then
      load_role admin
      export NODE_ENV=development
      entry=(dist/src/admin-dev-main.js --environment "$BETTER_AUTH_COOKIE_PREFIX" --profile "$ROOT/.env.admin")
    fi
    [ "$action" != api-watch ] \
      || entry=(--watch --watch-preserve-output --import "$ROOT/infra/development/check-db-before-start.ts" "${entry[@]}")
    cd "$ROOT/apps/api"
    observability_export
    exec node "${entry[@]}" ;;
  stripe-forward)
    arity 0 "$@"
    forward_stripe_events ;;
  api-dev)
    # The API alone, with its workspace dependencies rebuilt on edit.
    arity 0 "$@"
    check_db
    admit api
    watch_apps --filter=@offscreen/api ;;
  web)
    arity 0 "$@"
    for name in .env .env.local .env.development .env.development.local; do
      if [ -e "$ROOT/apps/web/$name" ] || [ -L "$ROOT/apps/web/$name" ]; then
        refuse "apps/web/$name would be loaded by Next; remove it (checkout configuration is .env.web)"
      fi
    done
    admit web
    node "$ROOT/infra/development/config.ts" ready >/dev/null || refuse "the host API is not ready; start it first: pnpm --filter @offscreen/api dev"
    observability_projection
    # The developer panels are turned on only by .env.web, never by the caller's shell.
    unset OFFSCREEN_DEV_WORKBENCH
    load_role web
    cd "$ROOT/apps/web"
    observability_export
    exec pnpm exec next dev --hostname 127.0.0.1 --port "$PORT" ;;
  *)
    refuse "usage: dev.sh setup|host-identity|db|stop|migrate|dev|stripe-forward|api-dev|api-start|api-watch|check-db|web|service|play|admin|data|up|stop-all|status" ;;
esac
