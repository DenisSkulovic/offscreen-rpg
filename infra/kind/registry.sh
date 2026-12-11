#!/usr/bin/env bash
# The local image registry of the Kind cluster (KND-4), as Kind documents it:
# https://kind.sigs.k8s.io/docs/user/local-registry/
#   registry.sh start     start the registry on 127.0.0.1:5001 (before creating the cluster)
#   registry.sh connect   point the cluster's nodes at it (after creating the cluster)
# Images are pushed to localhost:5001/<name>; the registry and its images outlive the cluster.
set -euo pipefail

name=kind-registry
port=5001
cluster=$(sed -n 's/^name: //p' "$(dirname "$0")/cluster.yaml")

case "${1:-}" in
  start)
    if [ "$(docker inspect -f '{{.State.Running}}' "$name" 2>/dev/null)" != true ]; then
      docker run -d --restart=always -p "127.0.0.1:${port}:5000" --network bridge \
        --name "$name" registry:3@sha256:66d78699d82f4e3d727920a71d4eea2fca96629a9179a92e3e5374c93283fdf5
    fi
    ;;
  connect)
    for node in $(kind get nodes --name "$cluster"); do
      docker exec "$node" mkdir -p "/etc/containerd/certs.d/localhost:${port}"
      printf '[host."http://%s:5000"]\n' "$name" |
        docker exec -i "$node" cp /dev/stdin "/etc/containerd/certs.d/localhost:${port}/hosts.toml"
    done
    if [ "$(docker inspect -f '{{json .NetworkSettings.Networks.kind}}' "$name")" = null ]; then
      docker network connect kind "$name"
    fi
    # Advertise the registry to tools that read it (KEP-1755).
    kubectl --context "kind-${cluster}" apply -f - <<YAML
apiVersion: v1
kind: ConfigMap
metadata:
  name: local-registry-hosting
  namespace: kube-public
data:
  localRegistryHosting.v1: |
    host: "localhost:${port}"
    help: "https://kind.sigs.k8s.io/docs/user/local-registry/"
YAML
    ;;
  *)
    echo "usage: $0 start|connect" >&2
    exit 2
    ;;
esac
