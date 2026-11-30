#!/usr/bin/env bash
# Apply synthetic Gateway smoke fixtures after platform install.
# Does not write application routes or delete clusters, volumes, or foreign contexts.
#
# Cleanup: `setup.sh --cleanup` is the only documented smoke route cleanup. It holds the shared release
# edge route lock and deletes only the explicitly named, ownership-verified
# resources this script owns in lab-edge (never via manifest or namespace deletion). Do not delete shared Gateway API
# CRDs, gateway-system/lab-gateway-traefik, or lab-edge Gateway lab-edge. Raw kubectl/kind is not an admitted
# route writer during an edge transition.

set -euo pipefail

CLEANUP=0
if [[ $# -eq 1 && "$1" == "--cleanup" ]]; then
  CLEANUP=1
elif [[ $# -ne 0 ]]; then
  echo "setup.sh takes no arguments except --cleanup." >&2
  exit 2
fi

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../../../clusters/kind/release/lib.sh"
GATEWAY_SMOKE_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$GATEWAY_SMOKE_ROOT/../../../environments/release/edge-route-lock.sh"

# Lock before the first cluster observation; held on FD 9 until exit.
acquire_release_edge_lock || exit 1

if ! kind_clusters="$(kind get clusters 2>/dev/null)"; then
  echo "Refusing: kind cluster list is unreadable." >&2
  exit 1
fi
if ! printf '%s\n' "$kind_clusters" | grep -qx "$CLUSTER_NAME"; then
  if [[ "$CLEANUP" -eq 1 ]]; then
    echo "Cluster ${CLUSTER_NAME} is absent; no owned smoke resources to clean."
    exit 0
  fi
  echo "Cluster ${CLUSTER_NAME} is not running. Run up.sh first." >&2
  exit 1
fi

if ! kubectl config get-contexts -o name 2>/dev/null | grep -qx "$CONTEXT_NAME"; then
  echo "Refusing setup: kubectl context ${CONTEXT_NAME} is unreadable or absent." >&2
  exit 1
fi

if [[ "$CLEANUP" -eq 0 ]] && ! "${KUBECTL[@]}" -n lab-edge get gateway lab-edge >/dev/null 2>&1; then
  echo "Gateway lab-edge is absent. Run infra/platform/gateway/install.sh first." >&2
  exit 1
fi

# Authoritative inventory: a successful, valid list with an items array. Blank, malformed or unreadable
# output is never an empty inventory. Validation precedes every setup and cleanup effect.
if ! routes_json="$("${KUBECTL[@]}" get httproute -A -o json)"; then
  echo "Refusing: HTTPRoute list is unreadable. Nothing was deleted." >&2
  exit 1
fi

OBS_DIR="$(mktemp -d)"
trap 'rm -rf "$OBS_DIR"' EXIT
printf '%s' "$routes_json" > "$OBS_DIR/routes.json"

# Present named objects only (explicit names, namespace lab-edge). A read failure is a refusal.
OWNED_OBJECTS=(
  "httproute lab-edge-routes"
  "deployment synthetic-web"
  "deployment synthetic-api"
  "service synthetic-web"
  "service synthetic-api"
  "service absent-backend"
  "configmap synthetic-backend"
)
for entry in "${OWNED_OBJECTS[@]}"; do
  read -r okind oname <<<"$entry"
  if ! obj_json="$("${KUBECTL[@]}" -n lab-edge get "$okind" "$oname" --ignore-not-found -o json)"; then
    echo "Refusing: ${okind}/${oname} is unreadable. Nothing was deleted." >&2
    exit 1
  fi
  printf '%s' "$obj_json" > "$OBS_DIR/${okind}.${oname}.json"
done

if ! present="$(node -e '
  const fs = require("fs");
  const dir = process.argv[1];
  const fail = (m, code = 1) => { console.error(m); process.exit(code); };
  let doc;
  try { doc = JSON.parse(fs.readFileSync(dir + "/routes.json", "utf8")); } catch { fail("HTTPRoute list is malformed.", 2); }
  const items = doc && Array.isArray(doc.items) ? doc.items : null;
  if (!items) fail("HTTPRoute list has no items array.", 2);
  const foreign = [];
  for (const route of items) {
    const ns = route?.metadata?.namespace, name = route?.metadata?.name;
    if (typeof ns !== "string" || typeof name !== "string") fail("HTTPRoute without identity.", 2);
    const parents = route?.spec?.parentRefs;
    if (!Array.isArray(parents)) fail("HTTPRoute " + ns + "/" + name + " has unreadable parentRefs.", 2);
    const attached = parents.some((p) => (p?.name === "lab-edge") && ((p?.namespace ?? ns) === "lab-edge") && (p?.kind ?? "Gateway") === "Gateway");
    if (attached && !(ns === "lab-edge" && name === "lab-edge-routes")) foreign.push(ns + "/" + name);
  }
  if (foreign.length) fail("Overlapping attached HTTPRoute(s): " + foreign.join(", "));

  const DIGEST = "python:3.12-alpine@sha256:c5ba3deef00c7758561a0f03c26f44f10589263d40e732b8748e0d1f38f6dd89";
  const BACKENDS = new Set(["absent-backend", "synthetic-api", "synthetic-web"]);
  const specs = [
    ["httproute", "lab-edge-routes"], ["deployment", "synthetic-web"], ["deployment", "synthetic-api"],
    ["service", "synthetic-web"], ["service", "synthetic-api"], ["service", "absent-backend"],
    ["configmap", "synthetic-backend"],
  ];
  const projection = {
    httproute: (o) => Array.isArray(o.spec?.parentRefs) && o.spec.parentRefs.length > 0
      && o.spec.parentRefs.every((p) => p?.name === "lab-edge" && (p?.namespace ?? "lab-edge") === "lab-edge")
      && Array.isArray(o.spec?.rules)
      && o.spec.rules.every((r) => Array.isArray(r?.backendRefs) && r.backendRefs.every((b) => BACKENDS.has(b?.name))),
    deployment: (o, name) => {
      const role = name === "synthetic-web" ? "web" : "api";
      const cs = o.spec?.template?.spec?.containers;
      return o.spec?.selector?.matchLabels?.app === name && o.spec?.template?.metadata?.labels?.app === name
        && Array.isArray(cs) && cs.length === 1 && cs[0]?.name === role && cs[0]?.image === DIGEST
        && Array.isArray(cs[0]?.env) && cs[0].env.some((e) => e?.name === "ROLE" && e?.value === role);
    },
    service: (o, name) => o.spec?.selector?.app === name && Array.isArray(o.spec?.ports)
      && o.spec.ports.length === 1 && o.spec.ports[0]?.port === 8080,
    configmap: (o) => !!o.data && typeof o.data === "object" && Object.keys(o.data).length === 1 && "server.py" in o.data,
  };
  const present = [], bad = [];
  for (const [kind, name] of specs) {
    const raw = fs.readFileSync(dir + "/" + kind + "." + name + ".json", "utf8");
    if (!raw.trim()) continue;
    let o;
    try { o = JSON.parse(raw); } catch { fail("Object " + kind + "/" + name + " is malformed. Nothing was deleted.", 2); }
    const m = o?.metadata;
    const owned = m && m.name === name && m.namespace === "lab-edge" && m.labels?.["offscreen.rpg/lab"] === "disposable"
      && (!Array.isArray(m.ownerReferences) || m.ownerReferences.length === 0) && !m.deletionTimestamp
      && projection[kind](o, name);
    if (owned) present.push(kind + " " + name); else bad.push(kind + "/" + name);
  }
  if (bad.length) fail("Unverified ownership for: " + bad.join(", "));
  console.log(present.join("\n"));
' "$OBS_DIR")"; then
  echo "Refusing: an HTTPRoute overlaps the synthetic lab-edge-routes, an object has unverified ownership, or an observation is not trustworthy. Nothing was deleted." >&2
  exit 1
fi

if [[ "$CLEANUP" -eq 1 ]]; then
  # Explicit named deletion of verified-present objects only. No manifest, namespace, Gateway or CRD deletion.
  while read -r okind oname; do
    [[ -n "${okind:-}" ]] || continue
    "${KUBECTL[@]}" -n lab-edge delete "$okind" "$oname" --ignore-not-found
  done <<<"$present"
  echo "Owned gateway smoke resources removed. Context: ${CONTEXT_NAME}."
  exit 0
fi

PYTHON_IMAGE="python:3.12-alpine"
PYTHON_DIGEST="sha256:c5ba3deef00c7758561a0f03c26f44f10589263d40e732b8748e0d1f38f6dd89"

require_digest() {
  local image="$1"
  local digest="$2"
  local actual
  actual="$(docker image inspect "$image" --format '{{range .RepoDigests}}{{.}}{{"\n"}}{{end}}')"
  if ! printf '%s\n' "$actual" | grep -q "$digest"; then
    echo "Refusing to install: ${image} is not ${digest}." >&2
    printf '%s\n' "$actual" >&2
    exit 1
  fi
}

echo "Synthetic backend: ${PYTHON_IMAGE} ${PYTHON_DIGEST}"
require_digest "$PYTHON_IMAGE" "$PYTHON_DIGEST"

"${KUBECTL[@]}" -n lab-edge create configmap synthetic-backend \
  --from-file=server.py="$GATEWAY_SMOKE_ROOT/backend.py" \
  --dry-run=client -o yaml \
  | "${KUBECTL[@]}" label --local -f - offscreen.rpg/lab=disposable -o yaml \
  | "${KUBECTL[@]}" apply -f -
"${KUBECTL[@]}" apply -f "$GATEWAY_SMOKE_ROOT/backends.yaml"
"${KUBECTL[@]}" apply -f "$GATEWAY_SMOKE_ROOT/routes.yaml"

"${KUBECTL[@]}" -n lab-edge wait --for=condition=Available deployment/synthetic-web --timeout=240s
"${KUBECTL[@]}" -n lab-edge wait --for=condition=Available deployment/synthetic-api --timeout=240s

accepted=""
for _ in $(seq 1 30); do
  accepted="$("${KUBECTL[@]}" -n lab-edge get httproute lab-edge-routes -o jsonpath='{.status.parents[0].conditions[?(@.type=="Accepted")].status}' 2>/dev/null || true)"
  if [[ "$accepted" == "True" ]]; then
    break
  fi
  sleep 2
done
echo "HTTPRoute Accepted=${accepted:-absent}"
if [[ "$accepted" != "True" ]]; then
  "${KUBECTL[@]}" -n lab-edge describe httproute lab-edge-routes || true
  "${KUBECTL[@]}" -n gateway-system logs deployment/lab-gateway-traefik --tail=120 || true
  exit 1
fi

echo "Gateway smoke fixtures are ready. Context: ${CONTEXT_NAME}."