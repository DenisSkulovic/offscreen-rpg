#!/usr/bin/env bash
# Apply synthetic Gateway smoke fixtures after platform install.
# Does not write application routes or delete clusters, volumes, or foreign contexts.
#
# Cleanup: `setup.sh --cleanup` is the only documented smoke route cleanup. It holds the shared release
# edge route lock and deletes only resources this script owns in lab-edge. Do not delete shared Gateway API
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

if [[ "$CLEANUP" -eq 1 ]]; then
  "${KUBECTL[@]}" -n lab-edge delete httproute lab-edge-routes --ignore-not-found
  "${KUBECTL[@]}" -n lab-edge delete -f "$GATEWAY_SMOKE_ROOT/backends.yaml" --ignore-not-found
  "${KUBECTL[@]}" -n lab-edge delete configmap synthetic-backend --ignore-not-found
  echo "Owned gateway smoke resources removed. Context: ${CONTEXT_NAME}."
  exit 0
fi

if ! "${KUBECTL[@]}" -n lab-edge get gateway lab-edge >/dev/null 2>&1; then
  echo "Gateway lab-edge is absent. Run infra/platform/gateway/install.sh first." >&2
  exit 1
fi

# Explicit absence (successful empty list) differs from an unreadable or malformed observation.
if ! routes_json="$("${KUBECTL[@]}" get httproute -A --ignore-not-found -o json)"; then
  echo "Refusing setup: HTTPRoute list is unreadable." >&2
  exit 1
fi
if [[ -n "${routes_json//[[:space:]]/}" ]]; then
  if ! printf '%s' "$routes_json" | node -e '
    let raw = "";
    process.stdin.on("data", (c) => (raw += c));
    process.stdin.on("end", () => {
      let doc;
      try { doc = JSON.parse(raw); } catch { console.error("HTTPRoute list is malformed."); process.exit(2); }
      const items = doc && Array.isArray(doc.items) ? doc.items : null;
      if (!items) { console.error("HTTPRoute list has no items array."); process.exit(2); }
      const foreign = [];
      for (const route of items) {
        const ns = route?.metadata?.namespace, name = route?.metadata?.name;
        if (typeof ns !== "string" || typeof name !== "string") { console.error("HTTPRoute without identity."); process.exit(2); }
        const parents = route?.spec?.parentRefs;
        if (!Array.isArray(parents)) { console.error("HTTPRoute " + ns + "/" + name + " has unreadable parentRefs."); process.exit(2); }
        const attached = parents.some((p) => (p?.name === "lab-edge") && ((p?.namespace ?? ns) === "lab-edge") && (p?.kind ?? "Gateway") === "Gateway");
        if (attached && !(ns === "lab-edge" && name === "lab-edge-routes")) foreign.push(ns + "/" + name);
      }
      if (foreign.length) { console.error("Overlapping attached HTTPRoute(s): " + foreign.join(", ")); process.exit(1); }
    });
  '; then
    echo "Refusing setup: an HTTPRoute overlaps the synthetic lab-edge-routes or the route list is not trustworthy. Nothing was deleted." >&2
    exit 1
  fi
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
  --dry-run=client -o yaml | "${KUBECTL[@]}" apply -f -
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