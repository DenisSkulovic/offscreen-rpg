# Gateway platform

Requirements: the target set is the [Gateway platform](../../kubernetes/platform/gateway/REQUIREMENTS.md); conformance replaces this source.

The cluster edge: Traefik Proxy implementing the Gateway API, and the one Gateway `lab-edge` that the [application chart](../../kubernetes/charts/storyhand/README.md)'s HTTPRoute attaches to ([deployment view](../../../docs/architecture/deployment.md#release)). It stays cluster-internal: the Traefik Service is `ClusterIP`, and the host reaches it only through a loopback port-forward.

| Path | Holds |
| --- | --- |
| [`pins.yaml`](pins.yaml) | The Traefik chart and Gateway API bundle versions with their SHA-256 |
| `vendor/` | The pinned Traefik chart archive and Gateway API standard-channel bundle |
| [`values.yaml`](values.yaml) | Traefik values: Gateway provider only, GatewayClass `lab-traefik`, `ClusterIP`, timeouts |
| [`gateway.yaml`](gateway.yaml) | The Gateway `lab-edge`: one plain HTTP listener `web` on port 8000 |
| `install.sh` → `install.mjs` | Install on `offscreen-release`: verifies the vendored hashes before any cluster write |
| `tests/` | Source tests |

The route fixtures for `offscreen-release` live in [`infra/verification/smoke/gateway/`](../../verification/smoke/gateway/).

## Operating

Every command names its context. Never switch the default context.

### Install on the release cluster

Part of the [create the cluster](../../../docs/runbooks/release/create-cluster.md) runbook. The namespaces `lab-gateway` and `lab-edge` must exist.

1. Verify the vendored files against [`pins.yaml`](pins.yaml).

   ```sh
   sha256sum infra/platform/gateway/vendor/gateway-api-v1.6.3-standard.yaml infra/platform/gateway/vendor/traefik-42.4.1.tgz
   ```

   Expected: each hash equals its `sha256` in `pins.yaml`. If one differs, stop.

2. Apply the Gateway API bundle, then install Traefik without its own CRDs.

   ```sh
   kubectl --context kind-offscreen-test apply --server-side -f infra/platform/gateway/vendor/gateway-api-v1.6.3-standard.yaml
   helm install lab-gateway infra/platform/gateway/vendor/traefik-42.4.1.tgz --kube-context kind-offscreen-test \
     --namespace lab-gateway -f infra/platform/gateway/values.yaml --skip-crds --wait --timeout 5m
   ```

   Expected: the CRDs are applied, and Helm reports `lab-gateway` deployed. If you run `helm install` again, it refuses because the release exists.

3. Create the Gateway.

   ```sh
   kubectl --context kind-offscreen-test apply -f infra/platform/gateway/gateway.yaml
   kubectl --context kind-offscreen-test -n lab-edge wait --for=condition=Programmed gateway/lab-edge --timeout=120s
   ```

   Expected: `condition met`. The apply is safe to run again.

### Install and check routing on `offscreen-release`

Create the cluster first ([clusters](../../clusters/README.md#create-check-and-delete-offscreen-release)). Then, from the repository root, holding the cluster lock for the whole sequence:

```sh
exec 9>/tmp/offscreen-k8s-cluster.lock
flock 9
infra/platform/gateway/install.sh
infra/verification/smoke/gateway/setup.sh
infra/verification/smoke/gateway/smoke.sh
```

- `install.sh` takes no arguments. It installs the CRDs, Traefik (release `lab-gateway` in `gateway-system`) and the Gateway. It is ready when Traefik is Available and the Gateway reports `Programmed=True`. It applies no backends or routes.
- `setup.sh` applies two synthetic backends, a Service with no Pods, and the HTTPRoute `lab-edge-routes`. It waits until the backends are Available and the route is `Accepted=True`. It refuses when the application route `game-edge-routes` is present.
- `smoke.sh` port-forwards `127.0.0.1:18080` and checks each route in [`routes.yaml`](../../verification/smoke/gateway/routes.yaml): web and API paths, event streams that arrive spaced rather than in one burst, `503` for the Service with no Pods and `404` for an unmatched path. It closes the port-forward when it exits. `smoke.sh long-stream` adds one 45-second stream on a single connection.

To clean up, remove only the fixtures that `setup.sh` created. The comment in `setup.sh` lists them. Never delete the Gateway API CRDs, the Traefik release or the Gateway.

If something fails:

- `kubectl --context kind-offscreen-release -n lab-edge describe gateway lab-edge` shows `Accepted` and `Programmed`. When `Programmed` is false, Traefik usually cannot see the GatewayClass, or the listener port does not match entrypoint `web` (8000).
- `kubectl --context kind-offscreen-release -n lab-edge describe httproute lab-edge-routes` shows whether each backend resolved.
- `kubectl --context kind-offscreen-release -n gateway-system logs deployment/lab-gateway-traefik --tail=120` is the controller log.
- `kubectl --context kind-offscreen-release get svc -A` must show no `NodePort` or `LoadBalancer`.
