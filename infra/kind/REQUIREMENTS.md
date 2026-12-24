# Kind cluster requirements

Component requirements of `infra/kind/`, ID prefix `KND`. **Owns:** the local Kubernetes cluster on a workstation on which the release definition is rehearsed. **Does not own:** anything deployed into it ([release definition](../kubernetes/REQUIREMENTS.md)), the values of its environment (`infra/kubernetes/environments/kind.yaml`, which the release definition owns), or development, which needs no cluster ([local environments](../../docs/system/engineering-environment.md#local-environments)). The source map and operating steps are in the [README](README.md).

## Purpose

Give one workstation a disposable Kubernetes cluster that meets every [cluster requirement](../kubernetes/REQUIREMENTS.md#required-behavior) of the release definition, so the release is rehearsed on a real cluster ([environment parity](../../docs/system/compatibility-and-delivery.md#environment-parity)). Kind is one place to run the release; nothing in the release definition depends on it.

## Required behavior

**The cluster.**

- **KND-1** One Kind configuration file defines the cluster; creating it is Kind's own `create cluster` with that file and deleting it is `delete cluster` with the name the file gives; creation is preceded only by starting the local registry and followed only by pointing the nodes at it (KND-4), as Kind documents for a local registry. (demonstration)
- **KND-2** The node image is pinned by version and digest, and its Kubernetes version is within the range the release definition supports (KUB-6).
- **KND-3** The cluster has a default StorageClass with dynamic provisioning and a network plugin that enforces NetworkPolicy (KUB-7, KUB-11). (demonstration)

**Images.**

- **KND-4** A local image registry on the workstation serves images to the cluster's nodes, which pull from it like any registry (KUB-9); images are never loaded onto nodes directly. (not built)

**Workstation boundary.** Constrained by [local environments](../../docs/system/engineering-environment.md#local-environments).

- **KND-5** The API server, the registry and every port the cluster publishes bind to loopback only.
- **KND-6** The Gateway is reachable from the workstation on one published port, mapped to the Gateway's NodePort named in the Kind environment values (KUB-10).
- **KND-7** The cluster's name and kubeconfig context appear only in this unit and in the Kind environment values; nothing else in `infra/kubernetes/` refers to them.

**Telemetry.**

- **KND-9** The Kind environment exports its telemetry to the release instance of the workstation's [observability group](../platform/observability/dev/REQUIREMENTS.md) (OBG-33), outside the cluster (OBR-3). (not built) (demonstration)

**Deletion.**

- **KND-8** Deleting the cluster deletes every volume and database inside it, and nothing else: other Docker containers, volumes, networks and kubeconfig contexts are unchanged. The registry and its images survive. (demonstration)

## Bounds

- **KND-10** **Objective:** with the full composition running and ordinary local traffic, the cluster's node uses at most 6 GiB of memory, measured as the node container's memory usage, so the workstation keeps headroom for development. (demonstration) (not built: never measured)

## Not required

- More than one node, high availability, or data that survives deleting the cluster. Backups in this environment protect against database failure, not against deleting the cluster.
- Access from another machine.
- A guard script around Kind: Kind refuses to create a cluster that exists, and deletion names the cluster.
- Keeping the kubeconfig's current context when the cluster is created. Kind makes the new cluster current, as it documents; development needs no cluster, and every release command names its context instead of reading the current one (KUB-12, KUB-18).
