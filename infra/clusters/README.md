# Clusters

Requirements: the target set is the [Kind cluster](../kind/REQUIREMENTS.md); conformance replaces these definitions with one.

Kind cluster definitions. [`kind.yaml`](kind.yaml) defines the one-node release cluster `offscreen-test` ([deployment view](../../docs/architecture/deployment.md#release)). [`kind/`](kind/) holds the two-node cluster `offscreen-release`, which the installers under [`infra/platform/`](../platform/) target today, and its lifecycle scripts.

| Path | Holds |
| --- | --- |
| [`kind.yaml`](kind.yaml) | The release cluster: one control-plane node, the API server on loopback at a port Kind assigns, no worker, no mounts |
| `kind/release/` | `up.sh`, `destroy.sh` and their shared guards (`lib.sh`) for `offscreen-release` |
| `kind/release/kind.yaml` | `offscreen-release`: one control plane and one worker, the API server on `127.0.0.1:6443` |
| `kind/manager/` | The cluster create logic and host memory probe that `up.sh` calls |
| `kind/common/local-path-storage.yaml` | The pinned local-path provisioner that `up.sh` applies |

## Operating

Every `kubectl` and `helm` command names its context. Never switch the default context. Provisioning the whole release environment is the [create the cluster](../../docs/runbooks/release/create-cluster.md) runbook; this section holds only the cluster steps.

### Create the release cluster

```sh
kind create cluster --name offscreen-test --config infra/clusters/kind.yaml
kubectl --context kind-offscreen-test wait --for=condition=Ready nodes --all --timeout=180s
kubectl --context kind-offscreen-test get storageclass
```

Expected: the cluster is created, its one node is `Ready`, and a default StorageClass is listed. The database requests `1Gi` from that default class. If you run `kind create cluster` again, it refuses because the cluster exists.

### Delete the release cluster

Deleting the cluster deletes its database and every volume on its node. No backup exists.

```sh
kind delete cluster --name offscreen-test
```

Expected: `kind get clusters` no longer lists `offscreen-test`. Docker volumes outside the cluster and other contexts are unchanged.

### Create, check and delete `offscreen-release`

Run these from the repository root.

```sh
infra/clusters/kind/release/up.sh
infra/verification/smoke/release.sh
infra/clusters/kind/release/destroy.sh kind-offscreen-release
```

- `up.sh` takes no arguments. It refuses when the cluster exists, or when `MemAvailable` is below 4 GiB. It creates the cluster, applies the local-path provisioner, and checks that the API server is published on `127.0.0.1` only. It also checks that no Docker volume or foreign context disappeared.
- `release.sh` checks cluster DNS, an HTTP call between two namespaces, and a file that survives a new Pod on the same claim. It removes its probe objects when it exits, including after a failure.
- `destroy.sh` requires the confirmation argument `kind-offscreen-release`. It deletes only that cluster and the volumes attached to its nodes.

If a check reports a lost Docker volume or a lost context, stop. Do not run a broader Docker prune. If `up.sh` reports low memory, stop. Do not raise the WSL memory limit and do not delete volumes to make room.
