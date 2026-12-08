#!/usr/bin/env bash
# Internal actions for scripts/dev.sh (not a public entry point; always started through it with a
# scrubbed environment). Role credentials come only from `node infra/development/config.mjs emit <role>`
# and are exported inside the one child that needs them; nothing is sourced, eval'd or placed in argv.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$ROOT"

refuse() { echo "dev: $*" >&2; exit 1; }

# Export one validated role (requires the success sentinel from the config module). An optional second
# argument "admit" asks the module for its start-time collision checks.
load_role() {
  local entries=() entry emit_args=("$1")
  [ "${2:-}" != admit ] || emit_args+=(admit)
  mapfile -d '' -t entries < <(node "$ROOT/infra/development/config.mjs" emit "${emit_args[@]}" 2>/dev/null || true)
  if [ "${#entries[@]}" -eq 0 ] || [ "${entries[${#entries[@]}-1]}" != OFFSCREEN_CONFIG_OK ]; then
    case "$1" in
      redis*) refuse "Redis configuration is invalid or inconsistent; see infra/development/README.md" ;;
      temporal*) refuse "Temporal configuration is invalid or inconsistent; see infra/development/README.md" ;;
      observability*) refuse "Observability configuration is invalid or inconsistent; see infra/development/README.md" ;;
      *) refuse "configuration for '$1' is missing or invalid; run: pnpm dev:setup <docker-context> <web-port> <api-port> <postgres-port>" ;;
    esac
  fi
  unset "entries[${#entries[@]}-1]"
  for entry in "${entries[@]}"; do export "${entry%%=*}=${entry#*=}"; done
}

dk() { docker --context "$DOCKER_CONTEXT" "$@"; }

compose() {
  docker --context "$DOCKER_CONTEXT" compose --project-name "$COMPOSE_PROJECT_NAME" \
    --project-directory "$ROOT" --env-file "$ROOT/.env.compose" -f "$ROOT/compose.yaml" "$@"
}

# Optional services (redis, temporal): each has its own Compose file and ports metadata, one service,
# no passthrough arguments.
compose_service() {
  local service="$1"
  shift
  docker --context "$DOCKER_CONTEXT" compose --project-name "$COMPOSE_PROJECT_NAME" \
    --project-directory "$ROOT" --env-file "$ROOT/.env.$service.ports" -f "$ROOT/compose.$service.yaml" "$@" "$service"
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
  temporal: {
    what: "Temporal", containerPorts: ["7233/tcp", "8233/tcp"], volume: "temporal-data", network: "temporal",
    mounts: [
      { Type: "volume", Name: project + "_temporal-data", Destination: "/home/temporal" },
    ],
  },
};
const { realIo, sameBindSource, verifyBindMounts } = require(root + "/infra/development/docker-identity.mjs");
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
  "com.docker.compose.project.config_files": root + (service === "postgres" ? "/compose.yaml" : "/compose." + service + ".yaml"),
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
const hostPorts = hostPort.split(",");
if (keys.length !== spec.containerPorts.length || hostPorts.length !== keys.length) fail("port mapping");
spec.containerPorts.forEach((containerPort, i) => {
  const b = ports[containerPort];
  if (!Array.isArray(b) || b.length !== 1 || b[0].HostIp !== "127.0.0.1" || b[0].HostPort !== hostPorts[i]) fail("port mapping");
});
const mounts = c.mounts ?? [];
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

# Prints "absent" or "present <status> <health>" for this checkout's owned service ("postgres" or
# "redis" or "temporal"); refuses (never repairs, adopts or deletes) anything foreign, ambiguous or unreadable.
# Needs DOCKER_CONTEXT and COMPOSE_PROJECT_NAME; metadata projections only.
resource_state() {
  local service="$1" host_port="$2" what volume='' network=''
  case "$service" in
    postgres) what=PostgreSQL; volume=pgdata ;;
    redis) what=Redis; network=cache ;;
    temporal) what=Temporal; volume=temporal-data; network=temporal ;;
    *) refuse "unknown service" ;;
  esac
  local ctx_out host skip_tls ids_label ids_name id listing volume_json='null' network_json='null' container_json='null' result
  ctx_out="$(docker context inspect "$DOCKER_CONTEXT" \
    --format '{{.Endpoints.docker.Host}}|{{.Endpoints.docker.SkipTLSVerify}}' 2>/dev/null)" \
    || refuse "Docker context '$DOCKER_CONTEXT' is unreadable"
  host="${ctx_out%|*}"
  skip_tls="${ctx_out##*|}"
  if ! [[ "$host" =~ ^unix:///[^[:space:]]+$ ]]; then
    node "$ROOT/infra/development/docker-identity.mjs" engine "$DOCKER_CONTEXT" "$host" "$skip_tls" >/dev/null 2>&1 \
      || refuse "Docker context must use a local unix socket"
  fi
  ids_label="$(dk ps -a --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME" \
    --filter "label=com.docker.compose.service=$service" --format '{{.ID}}' 2>/dev/null)" \
    || refuse "Docker is not reachable through the selected context"
  ids_name="$(dk container ls -a --filter "name=^/${COMPOSE_PROJECT_NAME}-${service}-1\$" --format '{{.ID}}' 2>/dev/null)" \
    || refuse "Docker is not reachable through the selected context"
  ids_label="$(single_id "$ids_label" "$what")"
  ids_name="$(single_id "$ids_name" "$what")"
  [ "$ids_label" = "$ids_name" ] || refuse "conflicting $what containers for this checkout"
  id="$ids_label"
  if [ -n "$volume" ]; then
    listing="$(dk volume ls --format '{{.Name}}' 2>/dev/null)" || refuse "Docker volumes are unreadable"
    if printf '%s\n' "$listing" | grep -Fxq "${COMPOSE_PROJECT_NAME}_${volume}"; then
      volume_json="$(dk volume inspect --format '{"name":{{json .Name}},"labels":{{json .Labels}}}' \
        "${COMPOSE_PROJECT_NAME}_${volume}" 2>/dev/null)" || refuse "$what volume is unreadable"
    fi
  fi
  if [ -n "$network" ]; then
    listing="$(dk network ls --format '{{.Name}}' 2>/dev/null)" || refuse "Docker networks are unreadable"
    if printf '%s\n' "$listing" | grep -Fxq "${COMPOSE_PROJECT_NAME}_${network}"; then
      network_json="$(dk network inspect --format '{"name":{{json .Name}},"labels":{{json .Labels}}}' \
        "${COMPOSE_PROJECT_NAME}_${network}" 2>/dev/null)" || refuse "$what network is unreadable"
    fi
  fi
  if [ -n "$id" ]; then
    container_json="$(dk container inspect --format \
      '{"labels":{{json .Config.Labels}},"ports":{{json .HostConfig.PortBindings}},"mounts":{{json .Mounts}},"networks":{{json .NetworkSettings.Networks}},"status":{{json .State.Status}},"health":{{json .State.Health}}}' \
      "$id" 2>/dev/null)" || refuse "$what container is unreadable"
  fi
  result="$(node -e "$VERIFY_JS" "$ROOT" "$COMPOSE_PROJECT_NAME" "$service" "$host_port" "$container_json" "$volume_json" "$network_json")" \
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
      temporal) resource_state temporal "$TEMPORAL_PORT,$TEMPORAL_UI_PORT" ;;
    esac
  )
}

# Base and optional-service roles in the current shell; absent metadata is a setup instruction, never
# auto-creation.
service_roles() {
  local service="$1" role setup_args
  case "$service" in
    redis) role=redisPorts; setup_args='<port>' ;;
    temporal) role=temporalPorts; setup_args='<port> <ui-port>' ;;
  esac
  load_role compose
  [ -e "$ROOT/.env.$service.ports" ] || [ -L "$ROOT/.env.$service.ports" ] \
    || refuse "${service^} is not configured for this checkout; run: pnpm dev:service $service setup $setup_args"
  load_role "$role" "${2:-}"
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

# The optional observability group: five fixed members, custody decided only by observability-custody.mjs.
# ps/logs/stop use structural custody and never load the Compose model or activation material.
OBS_SERVICES=(collector prometheus loki tempo grafana)
OBS_IDS=()
OBS_STATUSES=()
OBS_HEALTH=()

observability_roles() {
  load_role compose
  [ -e "$ROOT/.env.observability.ports" ] || [ -L "$ROOT/.env.observability.ports" ] \
    || refuse "Observability is not configured for this checkout; run: pnpm dev:service observability setup <otlp-port> <grafana-port>"
  load_role observabilityPorts
}

# Held on fd 9 (inherited by Docker children) until the action and its re-verification have settled.
observability_lock() {
  local lock="$ROOT/.offscreen-dev-runtime/observability/lock" held named
  exec 9<"$lock" || refuse "observability lock is unreadable"
  flock -n 9 || refuse "another observability action is in progress"
  held="$(stat -L -c '%d:%i' /proc/self/fd/9)" && named="$(stat -c '%d:%i' "$lock")" \
    && [ "$held" = "$named" ] || refuse "observability lock changed while it was being taken"
}

# $1 = inspect | activate. Accepts only the complete exact answer and fills the OBS_* arrays.
observability_custody() {
  local out lines=() i line
  out="$(node "$ROOT/infra/development/observability-custody.mjs" "$1" "$ROOT" "$DOCKER_CONTEXT" \
    "$COMPOSE_PROJECT_NAME" "$OTLP_PORT" "$GRAFANA_PORT" && printf .)" \
    || refuse "observability custody was not confirmed"
  [[ "$out" == *$'\nok\n.' ]] || refuse "observability custody answer is incomplete"
  mapfile -t lines < <(printf '%s' "${out%.}")
  [ "${#lines[@]}" -eq 6 ] && [ "${lines[5]}" = ok ] || refuse "observability custody answer is incomplete"
  for i in "${!OBS_SERVICES[@]}"; do
    line="${lines[$i]}"
    [[ "$line" =~ ^${OBS_SERVICES[$i]}\ (-\ absent\ none|[0-9a-f]{64}\ (created|running|restarting|paused|exited)\ [a-z]{1,16})$ ]] \
      || refuse "observability custody answer is malformed"
    read -r _ "OBS_IDS[$i]" "OBS_STATUSES[$i]" "OBS_HEALTH[$i]" <<<"$line"
  done
}

observability_compose() {
  # Windows docker.exe sees only the variables WSLENV names: bridge the two numeric identities, nothing else.
  WSLENV=OBS_UID/w:OBS_GID/w timeout --kill-after=10 180 docker --context "$DOCKER_CONTEXT" compose --project-name "$COMPOSE_PROJECT_NAME" \
    --project-directory "$ROOT" --env-file "$ROOT/.env.observability.ports" -f "$ROOT/compose.observability.yaml" "$@" \
    "${OBS_SERVICES[@]}"
}

observability_require_running() {
  local i
  for i in "${!OBS_SERVICES[@]}"; do
    [ "${OBS_STATUSES[$i]}" = running ] || refuse "${OBS_SERVICES[$i]} is not running"
  done
}

observability_action() {
  local action="$1" i id line port present=0 running=() before=() verified=() ready
  observability_roles
  case "$action" in
    up|restart|stop) observability_lock ;;
  esac
  case "$action" in
    up|restart)
      load_role observabilityActivation
      observability_custody activate ;;
    *) observability_custody inspect ;;
  esac
  for id in "${OBS_IDS[@]}"; do [ "$id" = - ] || present=$((present + 1)); done
  case "$action" in
    ps)
      for i in "${!OBS_SERVICES[@]}"; do
        line="${OBS_SERVICES[$i]} ${OBS_IDS[$i]} ${OBS_STATUSES[$i]} ${OBS_HEALTH[$i]}"
        # Only these two publish a port; custody has validated the mapping of every present member.
        case "${OBS_SERVICES[$i]}" in
          collector) port="$OTLP_PORT" ;;
          grafana) port="$GRAFANA_PORT" ;;
          *) port='' ;;
        esac
        if [ -n "$port" ]; then
          case "${OBS_STATUSES[$i]}" in
            running) line+=" port=127.0.0.1:$port" ;;
            *) line+=" configured-port=127.0.0.1:$port" ;;
          esac
        fi
        echo "$line"
      done
      return 0 ;;
    logs)
      [ "$present" -gt 0 ] || echo "dev: no observability containers for this checkout"
      for i in "${!OBS_SERVICES[@]}"; do
        [ "${OBS_IDS[$i]}" != - ] || continue
        echo "== ${OBS_SERVICES[$i]}"
        timeout --kill-after=5 30 docker --context "$DOCKER_CONTEXT" logs --tail 200 "${OBS_IDS[$i]}" \
          || refuse "logs for ${OBS_SERVICES[$i]} are unreadable"
      done
      return 0 ;;
    stop)
      [ "$present" -gt 0 ] || { echo "dev: no observability containers for this checkout"; return 0; }
      for i in "${!OBS_SERVICES[@]}"; do
        case "${OBS_STATUSES[$i]}" in running|restarting|paused) running+=("${OBS_IDS[$i]}") ;; esac
      done
      before=("${OBS_IDS[@]}")
      if [ "${#running[@]}" -gt 0 ]; then
        timeout --kill-after=10 180 docker --context "$DOCKER_CONTEXT" container stop --time 30 "${running[@]}" \
          || refuse "observability stop did not complete; inspect with: pnpm dev:service observability ps"
        observability_custody inspect
      fi
      [ "${OBS_IDS[*]}" = "${before[*]}" ] || refuse "observability containers changed during stop"
      for i in "${!OBS_SERVICES[@]}"; do
        case "${OBS_STATUSES[$i]}" in
          running|restarting|paused) refuse "${OBS_SERVICES[$i]} is still running after stop" ;;
        esac
      done
      echo "dev: observability group stopped; data is kept"
      return 0 ;;
  esac
  before=("${OBS_IDS[@]}")
  if [ "$action" = restart ]; then
    [ "$present" -eq 5 ] || refuse "the observability group is incomplete; run: pnpm dev:service observability up"
    observability_compose restart \
      || refuse "observability restart did not complete; resources are left in place"
  else
    observability_compose up -d --wait --wait-timeout 60 --pull never \
      || refuse "observability up did not complete; resources are left in place"
  fi
  observability_custody activate
  observability_require_running
  # `up` may create or recreate owned members; `restart` must keep all five.
  [ "$action" != restart ] || [ "${OBS_IDS[*]}" = "${before[*]}" ] \
    || refuse "observability containers changed during restart"
  verified=("${OBS_IDS[@]}")
  ready="$(node "$ROOT/infra/development/observability-custody.mjs" health "$GRAFANA_PORT")" && [ "$ready" = ok ] \
    || refuse "Grafana did not become ready"
  # The health answer counts only if the same five members are still verified and running.
  observability_custody activate
  observability_require_running
  [ "${OBS_IDS[*]}" = "${verified[*]}" ] || refuse "observability containers changed during the readiness check"
  echo "group started; Grafana ready"
}

# Optional application telemetry. A credential-clean child of the public launcher decides it; this
# shell accepts only the complete expected projection, before any application secret is loaded. Every
# failure leaves export off and never stops the application.
OBS_PROJECTION=()
OBS_SCRATCH=''
OBS_CAPTURE_REASON=''

observability_scratch_remove() {
  [ -n "$OBS_SCRATCH" ] || return 0
  rm -f -- "$OBS_SCRATCH/projection"
  rmdir -- "$OBS_SCRATCH" 2>/dev/null || true
  OBS_SCRATCH=''
}

# Runs in a condition context (no errexit): every step returns explicitly.
observability_capture_fail() {
  OBS_CAPTURE_REASON="$1"
  return 1
}

# Runs in a condition context (no errexit): every step returns explicitly.
observability_capture() {
  local file port dir entries=() want found entry expected=() capture_status=0
  OBS_CAPTURE_REASON=''
  OBS_SCRATCH="$(mktemp -d 2>/dev/null)" || return 1
  file="$OBS_SCRATCH/projection"
  (umask 077; : >"$file") || return 1
  # dev.sh re-scrubs the environment. The child writes to a file capped at 16 KiB, never to a pipe.
  set +e
  (
    umask 077
    ulimit -f 16
    exec timeout --signal=TERM --kill-after=1s 9s bash "$ROOT/scripts/dev.sh" observability-client
  ) </dev/null >"$file" 2>/dev/null
  capture_status=$?
  set -e
  if [ "$capture_status" -ne 0 ]; then
    case "$capture_status" in
      124|143) observability_capture_fail 'projection timed out' && return 1 ;;
      137) observability_capture_fail 'projection force-terminated' && return 1 ;;
      *) observability_capture_fail 'projection child failed' && return 1 ;;
    esac
  fi
  port="$(load_role observabilityPorts && printf '%s' "$OTLP_PORT")" 2>/dev/null \
    || { observability_capture_fail 'invalid projection'; return 1; }
  dir="$ROOT/.offscreen-dev-runtime/observability"
  expected=(
    OTEL_SDK_DISABLED=false
    "OTEL_EXPORTER_OTLP_ENDPOINT=https://127.0.0.1:$port"
    DEPLOYMENT_ENVIRONMENT=development
    "OTEL_EXPORTER_OTLP_CERTIFICATE=$dir/ca.crt"
    "OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE=$dir/client.crt"
    "OTEL_EXPORTER_OTLP_CLIENT_KEY=$dir/client.key"
  )
  mapfile -d '' -t entries <"$file" || {
    observability_capture_fail 'invalid projection'
    return 1
  }
  [ "${#entries[@]}" -eq 7 ] && [ "${entries[6]}" = OFFSCREEN_CONFIG_OK ] || {
    observability_capture_fail 'invalid projection'
    return 1
  }
  # Byte equality rejects an unterminated last field.
  printf '%s\0' "${entries[@]}" | cmp -s - "$file" || {
    observability_capture_fail 'invalid projection'
    return 1
  }
  unset 'entries[6]'
  # Six entries containing each of six distinct literals once: nothing extra, duplicate or altered.
  for want in "${expected[@]}"; do
    found=0
    for entry in "${entries[@]}"; do [ "$entry" != "$want" ] || found=$((found + 1)); done
    [ "$found" -eq 1 ] || {
      observability_capture_fail 'invalid projection'
      return 1
    }
  done
  OBS_PROJECTION=("${entries[@]}")
}

# Fills OBS_PROJECTION or leaves it empty. Without any observability configuration nothing runs.
observability_projection() {
  local path selected=0
  for path in .env.observability.ports .env.observability.grafana .offscreen-dev-runtime/observability; do
    if [ -e "$ROOT/$path" ] || [ -L "$ROOT/$path" ]; then selected=1; fi
  done
  [ "$selected" -eq 1 ] || return 0
  trap observability_scratch_remove EXIT
  observability_capture || {
    if [ -n "$OBS_CAPTURE_REASON" ]; then
      echo "dev: observability export is off (optional telemetry was not admitted: $OBS_CAPTURE_REASON); starting without it" >&2
    else
      echo "dev: observability export is off (optional telemetry was not admitted); starting without it" >&2
    fi
  }
  # Removed here: the final exec would never run the trap.
  observability_scratch_remove
  trap - EXIT
}

# Only immediately before the final exec of an application.
observability_export() {
  local entry
  for entry in "${OBS_PROJECTION[@]}"; do export "${entry%%=*}=${entry#*=}"; done
}

# Validate one role (and its identity) in a subshell so nothing is exported into the caller.
admit() { ( load_role "$1" ) || exit 1; }

action="${1:-}"
[ "$#" -gt 0 ] && shift
arity() { local want="$1"; shift; [ "$#" -eq "$want" ] || refuse "usage: dev.sh setup <docker-context> <web-port> <api-port> <postgres-port> | host-identity | db | stop | migrate | dev | api | web | service <redis|temporal|observability> <setup|up|ps|logs|stop|restart>"; }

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
  service)
    service="${1:-}"
    case "$service" in
      redis) setup_usage='setup <port>' ;;
      temporal) setup_usage='setup <port> <ui-port>' ;;
      observability) setup_usage='setup <otlp-port> <grafana-port>' ;;
      *) refuse "usage: dev.sh service <redis|temporal|observability> <setup|up|ps|logs|stop|restart>" ;;
    esac
    shift
    action="${1:-}"
    [ "$#" -gt 0 ] && shift
    case "$action" in
      setup)
        want=1
        [ "$service" = redis ] || want=2
        [ "$#" -eq "$want" ] || refuse "usage: dev.sh service $service $setup_usage"
        exec node "$ROOT/infra/development/config.mjs" setup-service "$service" "$@" ;;
      up|ps|logs|stop|restart)
        [ "$#" -eq 0 ] || refuse "usage: dev.sh service $service $action"
        [ "$service" != observability ] || { observability_action "$action"; exit 0; }
        # Port-collision admission is a start-time check only.
        admit_arg=""
        [ "$action" != up ] || admit_arg=admit
        state="$(service_state "$service" "$admit_arg")"
        service_roles "$service" "$admit_arg"
        case "$action" in
          up) compose_service "$service" up -d --wait; exit 0 ;;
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
    observability_projection
    load_role api
    cd "$ROOT/apps/api"
    observability_export
    exec node dist/src/main.js ;;
  observability-client)
    # Private child of observability_projection: stdout carries only the final projection.
    arity 0 "$@"
    observability_roles
    load_role observabilityActivation
    observability_custody activate
    [ "${OBS_STATUSES[0]}" = running ] || refuse "the observability collector is not running"
    exec node "$ROOT/infra/development/config.mjs" emit observabilityClient ;;
  web)
    arity 0 "$@"
    for name in .env .env.local .env.development .env.development.local; do
      if [ -e "$ROOT/apps/web/$name" ] || [ -L "$ROOT/apps/web/$name" ]; then
        refuse "apps/web/$name would be loaded by Next; remove it (checkout configuration is .env.web)"
      fi
    done
    admit web
    node "$ROOT/infra/development/config.mjs" ready >/dev/null || refuse "the host API is not ready; start it first: pnpm --filter @offscreen/api dev"
    observability_projection
    load_role web
    cd "$ROOT/apps/web"
    observability_export
    exec pnpm exec next dev --hostname 127.0.0.1 --port "$PORT" ;;
  *)
    refuse "usage: dev.sh setup|host-identity|db|stop|migrate|dev|api|web|service" ;;
esac
