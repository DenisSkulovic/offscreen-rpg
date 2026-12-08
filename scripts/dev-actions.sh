#!/usr/bin/env bash
# Internal actions for scripts/dev.sh (not a public entry point; always started through it with a
# scrubbed environment). Role credentials come only from `node infra/development/config.mjs emit <role>`
# and are exported inside the one child that needs them; nothing is sourced, eval'd or placed in argv.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$ROOT"

refuse() { echo "dev: $*" >&2; exit 1; }

# Create the development bucket only when `s3.bucket.list` does not already name it.
ensure_object_storage_bucket() {
  local objects_id="$1" bucket="$2" listing create_out
  listing="$(echo 's3.bucket.list' | dk exec -i "$objects_id" weed shell 2>&1)" \
    || refuse "object storage bucket list failed"
  export OFFSCREEN_WEED_BUCKET_LIST="$listing" OFFSCREEN_WEED_BUCKET_NAME="$bucket"
  if node --input-type=module -e "
    import { bucketListed } from '$ROOT/infra/development/object-storage-bucket.mjs';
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
      phoenix*) refuse "Phoenix configuration is invalid or inconsistent; see infra/development/README.md" ;;
      admin) refuse "local Admin profile .env.admin is invalid or inconsistent; see infra/development/README.md" ;;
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
  objects: {
    what: "Object storage", containerPorts: ["8333/tcp"], volume: "objects-data", network: "objects",
    mounts: [
      { Type: "volume", Name: project + "_objects-data", Destination: "/data" },
      { Type: "bind", Source: root + "/.offscreen-dev-runtime/objects/s3.json", Destination: "/etc/offscreen/s3.json", RW: false },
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

# Prints "absent" or "present <status> <health>" for this checkout's owned service ("postgres" or
# "redis" or "temporal"); refuses (never repairs, adopts or deletes) anything foreign, ambiguous or unreadable.
# Needs DOCKER_CONTEXT and COMPOSE_PROJECT_NAME; metadata projections only.
resource_state() {
  local service="$1" host_port="$2" what volume='' network=''
  case "$service" in
    postgres) what=PostgreSQL; volume=pgdata ;;
    redis) what=Redis; network=cache ;;
    temporal) what=Temporal; volume=temporal-data; network=temporal ;;
    objects) what='Object storage'; volume=objects-data; network=objects ;;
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
      '{"labels":{{json .Config.Labels}},"ports":{{json .HostConfig.PortBindings}},"mounts":{{json .Mounts}},"tmpfs":{{json .HostConfig.Tmpfs}},"networks":{{json .NetworkSettings.Networks}},"status":{{json .State.Status}},"health":{{json .State.Health}}}' \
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
      objects) resource_state objects "$OBJECT_STORAGE_PORT" ;;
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
    objects) role=objectsPorts; setup_args='<port>' ;;
  esac
  load_role compose
  [ -e "$ROOT/.env.$service.ports" ] || [ -L "$ROOT/.env.$service.ports" ] \
    || refuse "${service^} is not configured for this checkout; run: pnpm dev:service $service setup $setup_args"
  load_role "$role" "${2:-}"
}

# Optional Phoenix pair (application container + loopback relay): separate Compose project, ownership
# checked in PHOENIX_VERIFY_JS. Session SQLite lives in tmpfs; stop and restart discard it.
PHOENIX_VERIFY_JS='
const [root, project, hostPort, phoenixJson, haproxyJson, backendJson, ingressJson] =
  process.argv.slice(1);
const PHOENIX_IMAGE =
  "docker.io/arizephoenix/phoenix@sha256:c72f6ca6d61b19d1f037c4e0830d030ef219d6ef31076a7d2b8b0adc191dcccd";
const HAPROXY_IMAGE =
  "docker.io/library/haproxy@sha256:12f5bd5226e570b7f600a3569406c1a53b000e2359d163d5960b357b92918e82";
const { realIo, sameBindSource, verifyBindMounts } = require(root + "/infra/development/docker-identity.mjs");
const io = realIo();
const fail = (why) => {
  console.error("dev: Phoenix resource is not owned by this checkout (" + why + ")");
  process.exit(1);
};
const phoenix = phoenixJson === "null" ? null : JSON.parse(phoenixJson);
const haproxy = haproxyJson === "null" ? null : JSON.parse(haproxyJson);
if ((phoenix === null) !== (haproxy === null)) fail("incomplete phoenix group");
const subNet = (short, json) => {
  const r = json === "null" ? null : JSON.parse(json);
  if (r === null) return null;
  const l = r.labels ?? {};
  if (r.name !== project + "_" + short || l["com.docker.compose.project"] !== project ||
      l["com.docker.compose.network"] !== short) fail("network " + short);
  return r;
};
const backend = subNet("phoenix-backend", backendJson);
const ingress = subNet("phoenix-ingress", ingressJson);
const labelsOk = (c, service) => {
  const l = c.labels ?? {};
  const want = {
    "com.docker.compose.project": project,
    "com.docker.compose.service": service,
    "com.docker.compose.project.working_dir": root,
    "com.docker.compose.project.config_files": root + "/compose.phoenix.yaml",
    "com.docker.compose.container-number": "1",
    "com.docker.compose.oneoff": "False",
  };
  for (const [k, v] of Object.entries(want)) {
    const got = l[k];
    const path = k.endsWith("working_dir") || k.endsWith("config_files");
    if (got !== v && !(path && typeof got === "string" && got.startsWith("\\\\") && sameBindSource(got, v, io).ok))
      fail("label " + k);
  }
};
const hardeningOk = (c) => {
  if (c.privileged) fail("privileged");
  const cap = c.capDrop ?? [];
  if (!Array.isArray(cap) || cap.length !== 1 || cap[0] !== "ALL") fail("capabilities");
  const fwd = (c.sysctls ?? {})["net.ipv4.ip_forward"];
  if (fwd !== "0" && fwd !== 0) fail("ip_forward");
};
const mountsWithTmpfs = (c) => {
  const mounts = [...(c.mounts ?? [])];
  for (const destination of Object.keys(c.tmpfs ?? {})) {
    if (!mounts.some((m) => m.Destination === destination)) mounts.push({ Type: "tmpfs", Destination: destination });
  }
  return mounts;
};
const bindCfg = root + "/infra/development/phoenix-haproxy.cfg";
if (phoenix === null) {
  if (backend !== null || ingress !== null) fail("networks without containers");
  process.exit(0);
}
if (backend === null || ingress === null) fail("network missing");
if (backend.internal !== true) fail("backend internal");
const gw = (backend.options ?? {})["com.docker.network.bridge.gateway_mode_ipv4"];
if (gw !== "isolated") fail("backend gateway");
if (ingress.internal === true) fail("ingress internal");
labelsOk(phoenix, "phoenix");
labelsOk(haproxy, "haproxy");
if (phoenix.image !== PHOENIX_IMAGE) fail("phoenix image");
if (haproxy.image !== HAPROXY_IMAGE) fail("haproxy image");
hardeningOk(phoenix);
hardeningOk(haproxy);
const pNames = Object.keys(phoenix.networks ?? {});
if (pNames.length !== 1 || pNames[0] !== project + "_phoenix-backend") fail("phoenix networks");
const hNames = Object.keys(haproxy.networks ?? {}).sort();
const wantNets = [project + "_phoenix-backend", project + "_phoenix-ingress"].sort();
if (hNames.length !== 2 || hNames[0] !== wantNets[0] || hNames[1] !== wantNets[1]) fail("haproxy networks");
const pPorts = phoenix.ports ?? {};
if (Object.keys(pPorts).length !== 0) fail("phoenix published ports");
const hp = haproxy.ports ?? {};
if (Object.keys(hp).length !== 1 || !Array.isArray(hp["6006/tcp"]) || hp["6006/tcp"].length !== 1 ||
    hp["6006/tcp"][0].HostIp !== "127.0.0.1" || hp["6006/tcp"][0].HostPort !== hostPort) fail("haproxy port");
const pMounts = mountsWithTmpfs(phoenix);
if (pMounts.length !== 2 || !pMounts.every((m) => m.Type === "tmpfs") ||
    !pMounts.some((m) => m.Destination === "/data") || !pMounts.some((m) => m.Destination === "/tmp"))
  fail("phoenix mounts");
const hMounts = haproxy.mounts ?? [];
if (hMounts.length !== 1 || hMounts[0].Type !== "bind" || hMounts[0].Destination !== "/usr/local/etc/haproxy/haproxy.cfg" ||
    hMounts[0].RW !== false) fail("haproxy mount");
if (!verifyBindMounts([hMounts[0].Source], [bindCfg], io).ok) fail("haproxy bind source");
console.log(String(phoenix.status) + " " + String(phoenix.health?.Status ?? "none") + " " +
  String(haproxy.status) + " " + String(haproxy.health?.Status ?? "none"));
'

phoenix_roles() {
  load_role compose
  [ -e "$ROOT/.env.phoenix.ports" ] || [ -L "$ROOT/.env.phoenix.ports" ] \
    || refuse "Phoenix is not configured for this checkout; run: pnpm dev:service phoenix setup <port>"
  load_role phoenixPorts "${1:-}"
}

phoenix_compose() {
  docker --context "$DOCKER_CONTEXT" compose --project-name "${COMPOSE_PROJECT_NAME}-phoenix" \
    --project-directory "$ROOT" --env-file "$ROOT/.env.phoenix.ports" \
    -f "$ROOT/compose.phoenix.yaml" "$@"
}

# Prints "absent" or "present <phoenixStatus> <phoenixHealth> <haproxyStatus> <haproxyHealth>".
phoenix_state() {
  local project host_port what_p='Phoenix app' what_h='Phoenix relay'
  local ctx_out host skip_tls ids_label ids_name id_p='' id_h='' listing backend_json='null' ingress_json='null'
  local phoenix_json='null' haproxy_json='null' result
  phoenix_roles
  project="${COMPOSE_PROJECT_NAME}-phoenix"
  host_port="$PHOENIX_PORT"
  ctx_out="$(docker context inspect "$DOCKER_CONTEXT" \
    --format '{{.Endpoints.docker.Host}}|{{.Endpoints.docker.SkipTLSVerify}}' 2>/dev/null)" \
    || refuse "Docker context '$DOCKER_CONTEXT' is unreadable"
  host="${ctx_out%|*}"
  skip_tls="${ctx_out##*|}"
  if ! [[ "$host" =~ ^unix:///[^[:space:]]+$ ]]; then
    node "$ROOT/infra/development/docker-identity.mjs" engine "$DOCKER_CONTEXT" "$host" "$skip_tls" >/dev/null 2>&1 \
      || refuse "Docker context must use a local unix socket"
  fi
  for service in phoenix haproxy; do
    local what="$what_p" ids_label ids_name id
    [ "$service" = haproxy ] && what="$what_h"
    ids_label="$(dk ps -a --filter "label=com.docker.compose.project=$project" \
      --filter "label=com.docker.compose.service=$service" --format '{{.ID}}' 2>/dev/null)" \
      || refuse "Docker is not reachable through the selected context"
    ids_name="$(dk container ls -a --filter "name=^/${project}-${service}-1\$" --format '{{.ID}}' 2>/dev/null)" \
      || refuse "Docker is not reachable through the selected context"
    ids_label="$(single_id "$ids_label" "$what")"
    ids_name="$(single_id "$ids_name" "$what")"
    [ "$ids_label" = "$ids_name" ] || refuse "conflicting $what containers for this checkout"
    if [ "$service" = phoenix ]; then id_p="$ids_label"; else id_h="$ids_label"; fi
  done
  [ -n "$id_p" ] || [ -z "$id_h" ] || refuse "incomplete phoenix group for this checkout"
  [ -n "$id_h" ] || [ -z "$id_p" ] || refuse "incomplete phoenix group for this checkout"
  listing="$(dk network ls --format '{{.Name}}' 2>/dev/null)" || refuse "Docker networks are unreadable"
  if printf '%s\n' "$listing" | grep -Fxq "${project}_phoenix-backend"; then
    backend_json="$(dk network inspect --format \
      '{"name":{{json .Name}},"labels":{{json .Labels}},"internal":{{json .Internal}},"options":{{json .Options}}}' \
      "${project}_phoenix-backend" 2>/dev/null)" || refuse "Phoenix backend network is unreadable"
  fi
  if printf '%s\n' "$listing" | grep -Fxq "${project}_phoenix-ingress"; then
    ingress_json="$(dk network inspect --format \
      '{"name":{{json .Name}},"labels":{{json .Labels}},"internal":{{json .Internal}},"options":{{json .Options}}}' \
      "${project}_phoenix-ingress" 2>/dev/null)" || refuse "Phoenix ingress network is unreadable"
  fi
  local inspect_fmt='{"labels":{{json .Config.Labels}},"image":{{json .Config.Image}},"ports":{{json .HostConfig.PortBindings}},"mounts":{{json .Mounts}},"tmpfs":{{json .HostConfig.Tmpfs}},"networks":{{json .NetworkSettings.Networks}},"privileged":{{json .HostConfig.Privileged}},"capDrop":{{json .HostConfig.CapDrop}},"sysctls":{{json .HostConfig.Sysctls}},"status":{{json .State.Status}},"health":{{json .State.Health}}}'
  if [ -n "$id_p" ]; then
    phoenix_json="$(dk container inspect --format "$inspect_fmt" "$id_p" 2>/dev/null)" \
      || refuse "Phoenix application container is unreadable"
    haproxy_json="$(dk container inspect --format "$inspect_fmt" "$id_h" 2>/dev/null)" \
      || refuse "Phoenix relay container is unreadable"
  fi
  result="$(node -e "$PHOENIX_VERIFY_JS" "$ROOT" "$project" "$host_port" "$phoenix_json" "$haproxy_json" \
    "$backend_json" "$ingress_json")" || exit 1
  if [ -z "$id_p" ]; then echo absent; else echo "present $result"; fi
}

phoenix_wait_version() {
  local port="$1"
  node -e "
    const http = require('node:http');
    const port = Number(process.argv[1]);
    const deadline = Date.now() + 60000;
    const once = () => new Promise((resolve) => {
      const req = http.get({ host: '127.0.0.1', port, path: '/arize_phoenix_version' }, (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => resolve(res.statusCode === 200 && body.trim() === '22.1.0'));
      });
      req.on('error', () => resolve(false));
      req.setTimeout(5000, () => { req.destroy(); resolve(false); });
    });
    (async () => {
      while (Date.now() < deadline) {
        if (await once()) process.exit(0);
        await new Promise((r) => setTimeout(r, 1000));
      }
      process.exit(1);
    })();
  " "$port" || refuse "Phoenix did not report version 22.1.0 on the loopback port; inspect with: pnpm dev:service phoenix logs"
}

phoenix_loss_warning() {
  echo "dev: Phoenix stop and restart discard stored traces and native API keys in this checkout's session store" >&2
}

phoenix_verify_stopped() {
  local state
  state="$(phoenix_state)"
  case "$state" in
    absent) return 0 ;;
    present\ exited\ *|present\ created\ *) return 0 ;;
    *) refuse "Phoenix stop did not complete; inspect with: pnpm dev:service phoenix ps" ;;
  esac
}

phoenix_action() {
  local action="$1" state
  case "$action" in
    up) phoenix_roles admit ;;
    *) phoenix_roles ;;
  esac
  state="$(phoenix_state)"
  case "$action" in
    ps)
      case "$state" in
        absent) echo "dev: no Phoenix containers for this checkout"; return 0 ;;
        present\ *)
          read -r _present p_status p_health h_status h_health <<<"$state"
          printf 'phoenix - %s %s configured-port=127.0.0.1:%s\nhaproxy - %s %s port=127.0.0.1:%s\n' \
            "$p_status" "$p_health" "$PHOENIX_PORT" "$h_status" "$h_health" "$PHOENIX_PORT"
          return 0 ;;
      esac ;;
    logs)
      [ "$state" != absent ] || { echo "dev: no Phoenix containers for this checkout"; return 0; }
      phoenix_compose logs --tail 200 phoenix haproxy
      return 0 ;;
    stop)
      [ "$state" != absent ] || { echo "dev: no Phoenix containers for this checkout"; return 0; }
      phoenix_loss_warning
      phoenix_compose stop phoenix haproxy || refuse "Phoenix stop did not complete; inspect with: pnpm dev:service phoenix ps"
      phoenix_verify_stopped
      return 0 ;;
    restart)
      [ "$state" != absent ] || refuse "no Phoenix containers for this checkout; run: pnpm dev:service phoenix up"
      phoenix_loss_warning
      phoenix_compose restart phoenix haproxy \
        || refuse "Phoenix restart did not complete; resources are left in place"
      phoenix_wait_version "$PHOENIX_PORT"
      case "$(phoenix_state)" in
        present\ running\ *) return 0 ;;
        *) refuse "Phoenix restart did not leave both members running; inspect with: pnpm dev:service phoenix ps" ;;
      esac ;;
    up)
      phoenix_compose up -d --wait phoenix haproxy \
        || refuse "Phoenix up did not complete; resources are left in place"
      phoenix_wait_version "$PHOENIX_PORT"
      case "$(phoenix_state)" in
        present\ running\ *) return 0 ;;
        *) refuse "Phoenix up did not leave both members running; inspect with: pnpm dev:service phoenix ps" ;;
      esac ;;
    *) refuse "unknown phoenix action" ;;
  esac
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
observability_capture() {
  local file port dir entries=() want found entry expected=() capture_status=0
  OBS_CAPTURE_REASON=''
  OBS_SCRATCH="$(mktemp -d 2>/dev/null)" || return 1
  file="$OBS_SCRATCH/projection"
  (umask 077; : >"$file") || return 1
  # dev.sh re-scrubs the environment. The child writes to a file capped at 16 KiB, never to a pipe.
  exec 3>&2
  exec 2>/dev/null
  capture_status=0
  (
    umask 077
    ulimit -f 16
    exec timeout --signal=TERM --kill-after=1s 9s bash "$ROOT/scripts/dev.sh" observability-client
  ) </dev/null >"$file" 2>/dev/null || capture_status=$?
  exec 2>&3
  exec 3>&-
  if [ "$capture_status" -ne 0 ]; then
    case "$capture_status" in
      124) OBS_CAPTURE_REASON='projection timed out' ;;
      137) OBS_CAPTURE_REASON='projection force-terminated' ;;
      143) OBS_CAPTURE_REASON='projection terminated' ;;
      *) OBS_CAPTURE_REASON='projection child failed' ;;
    esac
    return 1
  fi
  port="$(load_role observabilityPorts && printf '%s' "$OTLP_PORT")" 2>/dev/null \
    || { OBS_CAPTURE_REASON='invalid projection'; return 1; }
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
    OBS_CAPTURE_REASON='invalid projection'
    return 1
  }
  [ "${#entries[@]}" -eq 7 ] && [ "${entries[6]}" = OFFSCREEN_CONFIG_OK ] || {
    OBS_CAPTURE_REASON='invalid projection'
    return 1
  }
  # Byte equality rejects an unterminated last field.
  printf '%s\0' "${entries[@]}" | cmp -s - "$file" || {
    OBS_CAPTURE_REASON='invalid projection'
    return 1
  }
  unset 'entries[6]'
  # Six entries containing each of six distinct literals once: nothing extra, duplicate or altered.
  for want in "${expected[@]}"; do
    found=0
    for entry in "${entries[@]}"; do [ "$entry" != "$want" ] || found=$((found + 1)); done
    [ "$found" -eq 1 ] || {
      OBS_CAPTURE_REASON='invalid projection'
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
arity() { local want="$1"; shift; [ "$#" -eq "$want" ] || refuse "usage: dev.sh setup <docker-context> <web-port> <api-port> <postgres-port> | host-identity | db | stop | migrate | dev | dev-scripted | api-dev | api-start | api-watch | check-db | web | play <prepare|fund|provision-live|activate-live-lane|grant-mission-permission|mission-digest|worker> | admin <setup|disable> | service <redis|temporal|objects|observability|phoenix> <setup|up|ps|logs|stop|restart>"; }

check_play_services() {
  local service state
  for service in redis temporal objects; do
    state="$(service_state "$service")"
    [ "$state" = "present running healthy" ] || refuse "$service is not running healthy; run: pnpm dev:service $service up"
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

run_dev_apps() {
  local apps=(--filter=@offscreen/api --filter=@offscreen/web)
  if [ -e "$ROOT/.env.play" ]; then
    check_play_services
    apps+=(--filter=@offscreen/worker)
  fi
  watch_apps "${apps[@]}"
}

run_worker() {
  local temporal_id
  observability_projection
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
  exec node dist/main.js
}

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
      objects) setup_usage='setup <port>' ;;
      observability) setup_usage='setup <otlp-port> <grafana-port>' ;;
      phoenix) setup_usage='setup <port>' ;;
      *) refuse "usage: dev.sh service <redis|temporal|objects|observability|phoenix> <setup|up|ps|logs|stop|restart>" ;;
    esac
    shift
    action="${1:-}"
    [ "$#" -gt 0 ] && shift
    case "$action" in
      setup)
        want=1
        case "$service" in temporal|observability) want=2 ;; esac
        [ "$#" -eq "$want" ] || refuse "usage: dev.sh service $service $setup_usage"
        exec node "$ROOT/infra/development/config.mjs" setup-service "$service" "$@" ;;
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
    if [ -e "$ROOT/.env.play" ]; then
      node "$ROOT/infra/development/config.mjs" assert-play-mode live \
        || refuse "configured story play mode is not live; use pnpm dev:scripted for scripted transport"
    fi
    run_dev_apps ;;
  dev-scripted)
    arity 0 "$@"
    check_db
    [ -e "$ROOT/.env.play" ] || refuse "story play is not configured; run: pnpm dev:play prepare <worker-health-port> <scripted>"
    node "$ROOT/infra/development/config.mjs" assert-play-mode scripted \
      || refuse "configured story play mode is not scripted; use pnpm dev for live transport"
    run_dev_apps ;;
  play)
    sub="${1:-}"
    [ "$#" -gt 0 ] && shift
    check_db
    check_play_services
    load_role compose
    case "$sub" in
      prepare)
        [ "$#" -eq 2 ] || refuse "usage: dev.sh play prepare <worker-health-port> <live|scripted>"
        node "$ROOT/infra/development/config.mjs" setup-play "$1" "$2"
        pnpm exec turbo run build --filter='@offscreen/storyteller-publish' --filter='@offscreen/usage' --filter='@offscreen/worker'
        # Development-local only: the shipped role and migration contract does not grant these.
        sed 's/__ROLE__/game_runtime/g' "$ROOT/infra/development/usage-custody-grants.sql" \
          | compose exec -T postgres psql -X -q --set=ON_ERROR_STOP=1 -U postgres -d game
        objects_ids="$(dk ps -q --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME" --filter "label=com.docker.compose.service=objects")"
        objects_id="$(single_id "$objects_ids" 'Object storage')"
        dev_object_bucket="$(node --input-type=module -e "import { OBJECTS_BUCKET } from '$ROOT/infra/development/object-storage-bucket.mjs'; console.log(OBJECTS_BUCKET)")"
        ensure_object_storage_bucket "$objects_id" "$dev_object_bucket"
        (
          load_role api
          node "$ROOT/tools/storyteller-publish/dist/src/cli.js" publish "$ROOT/content/storyteller" --operator local-development
        ) ;;
      fund)
        [ "$#" -eq 1 ] || refuse "usage: dev.sh play fund <email>"
        [ -e "$ROOT/.env.play" ] || refuse "run first: pnpm dev:play prepare <worker-health-port> <scripted>"
        node "$ROOT/infra/development/config.mjs" assert-play-mode scripted \
          || refuse "synthetic funding is not available in live mode"
        pnpm exec turbo run build --filter='@offscreen/usage'
        load_role migrate
        exec node "$ROOT/infra/development/fund.mjs" "$1" ;;
      provision-live)
        [ "$#" -eq 1 ] || refuse "usage: dev.sh play provision-live <email>"
        [ -e "$ROOT/.env.play" ] || refuse "run first: pnpm dev:play prepare <worker-health-port> live"
        node "$ROOT/infra/development/config.mjs" assert-play-mode live \
          || refuse "live provisioning requires live transport"
        pnpm exec turbo run build --filter='@offscreen/usage' --filter='@offscreen/story-play'
        load_role migrate
        exec node "$ROOT/infra/development/provision-live.mjs" "$1" ;;
      activate-live-lane)
        [ "$#" -eq 0 ] || refuse "usage: dev.sh play activate-live-lane"
        [ -e "$ROOT/.env.play" ] || refuse "run first: pnpm dev:play prepare <worker-health-port> live"
        node "$ROOT/infra/development/config.mjs" assert-play-mode live \
          || refuse "live lane activation requires live transport"
        pnpm exec turbo run build --filter='@offscreen/usage' --filter='@offscreen/story-play'
        load_role migrate
        exec node "$ROOT/infra/development/activate-live-lane.mjs" ;;
      reconcile-held-openrouter-generation)
        [ "$#" -ge 1 ] || refuse "usage: dev.sh play reconcile-held-openrouter-generation --generation-id <id> [--confirm] [--command-id <uuid>]"
        [ -e "$ROOT/.env.play" ] || refuse "run first: pnpm dev:play prepare <worker-health-port> live"
        node "$ROOT/infra/development/config.mjs" assert-play-mode live \
          || refuse "held-generation reconciliation requires live transport"
        pnpm exec turbo run build --filter='@offscreen/models' --filter='@offscreen/usage'
        load_role migrate
        exec node "$ROOT/infra/development/reconcile-held-openrouter-generation.mjs" "$@" ;;
      grant-mission-permission)
        [ "$#" -ge 1 ] || refuse "usage: dev.sh play grant-mission-permission <begin|diagnostic|continuation> ... [--expires <iso>]"
        [ -e "$ROOT/.env.play" ] || refuse "run first: pnpm dev:play prepare <worker-health-port> live"
        node "$ROOT/infra/development/config.mjs" assert-play-mode live \
          || refuse "spending permission requires live transport"
        pnpm exec turbo run build --filter='@offscreen/story-play'
        exec node "$ROOT/infra/development/grant-mission-permission.mjs" "$@" ;;
      mission-digest)
        [ "$#" -ge 1 ] || refuse "usage: dev.sh play mission-digest <begin|diagnostic|continuation> ..."
        pnpm exec turbo run build --filter='@offscreen/story-play' >/dev/null
        exec node "$ROOT/infra/development/mission-selection-digest.mjs" "$@" ;;
      worker)
        [ "$#" -eq 0 ] || refuse "usage: dev.sh play worker"
        run_worker ;;
      *) refuse "usage: dev.sh play <prepare <worker-health-port> <live|scripted>|fund <email>|provision-live <email>|activate-live-lane|reconcile-held-openrouter-generation ...|grant-mission-permission ...|mission-digest ...|worker>" ;;
    esac ;;
  admin)
    sub="${1:-}"
    [ "$#" -gt 0 ] && shift
    case "$sub" in
      setup)
        [ "$#" -eq 1 ] || refuse "usage: dev.sh admin setup <email>"
        check_db
        pnpm exec turbo run build --filter='@offscreen/db' --filter='@offscreen/authn' --filter='@offscreen/admin...'
        exec node "$ROOT/infra/development/admin-setup.mjs" setup "$1" ;;
      disable)
        [ "$#" -eq 0 ] || refuse "usage: dev.sh admin disable"
        exec node "$ROOT/infra/development/admin-setup.mjs" disable ;;
      *) refuse "usage: dev.sh admin <setup <email>|disable>" ;;
    esac ;;
  check-db)
    arity 0 "$@"
    check_db ;;
  api-start|api-watch)
    # `api-watch` is the development process: Node restarts it when a compiled file it loaded changes.
    arity 0 "$@"
    check_db
    observability_projection
    load_role api
    # Local Admin is opt-in: only this child gets the Admin database password. -L also catches a
    # dangling link, which load_role then refuses. The cookie prefix is the checkout's project name.
    entry=(dist/src/main.js)
    if [ -e "$ROOT/.env.admin" ] || [ -L "$ROOT/.env.admin" ]; then
      load_role admin
      export NODE_ENV=development
      entry=(dist/src/admin-dev-main.js --environment "$BETTER_AUTH_COOKIE_PREFIX" --profile "$ROOT/.env.admin")
    fi
    [ "$action" != api-watch ] \
      || entry=(--watch --watch-preserve-output --import "$ROOT/infra/development/check-db-before-start.mjs" "${entry[@]}")
    cd "$ROOT/apps/api"
    observability_export
    exec node "${entry[@]}" ;;
  api-dev)
    # The API alone, with its workspace dependencies rebuilt on edit.
    arity 0 "$@"
    check_db
    admit api
    watch_apps --filter=@offscreen/api ;;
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
    refuse "usage: dev.sh setup|host-identity|db|stop|migrate|dev|dev-scripted|api-dev|api-start|api-watch|check-db|web|service|play|admin" ;;
esac
