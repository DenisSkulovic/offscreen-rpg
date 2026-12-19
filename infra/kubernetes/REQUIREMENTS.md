# Release definition requirements

Component requirements of `infra/kubernetes/`, ID prefix `KUB`. **Owns:** what the Kubernetes release definition guarantees as a whole: that it deploys to any conforming cluster, what it requires of that cluster, how it is applied, upgraded and torn down, and the baseline every workload in it meets. **Does not own:** the application workloads ([charts/storyhand](charts/storyhand/REQUIREMENTS.md)); what each platform service provides (its own set under [`platform/`](platform/)); the local cluster ([infra/kind](../kind/REQUIREMENTS.md)); the images ([infra/images](../images/REQUIREMENTS.md)); the lifecycle rule for all infrastructure ([infrastructure lifecycle](../../docs/system/observability-and-operability.md#infrastructure-lifecycle)); schema migration order and artifact identity ([compatibility and delivery](../../docs/system/compatibility-and-delivery.md)). The source map and known gaps are in the [README](README.md).

## Purpose

Describe the release environment once, as Kubernetes desired state that any conforming cluster can run (a local [Kind cluster](../kind/REQUIREMENTS.md), a hosted service such as EKS, or another distribution), so the same definition is rehearsed locally and deployed elsewhere with only per-environment values changed ([environment parity](../../docs/system/compatibility-and-delivery.md#environment-parity)). Its consumers are the operator who applies it and the release runbooks.

## Required behavior

**Portability.**

- **KUB-1** No chart, template or shared values file names a cluster, kubeconfig context, node, host address, cloud provider or a mechanism that only one kind of cluster has; such facts appear only in one environment's values file.
- **KUB-2** Each environment is described by one values file under `environments/`; adding an environment adds a file and changes no chart or template. (inspection)
- **KUB-3** Each platform service is enabled or disabled per environment, independently of the others; a disabled service renders no resources.
- **KUB-4** Each backing service (PostgreSQL, Redis, RabbitMQ, object storage, Temporal, telemetry export) is either deployed in the cluster or attached as an external endpoint, chosen per environment. The applications receive the same Secret and configuration keys in both cases.
- **KUB-5** If an enabled application needs a backing service that the environment neither deploys nor attaches, rendering fails with a message naming the service, and nothing is applied.

**Cluster requirements.** What a cluster must provide to run the definition.

- **KUB-6** Every chart declares the Kubernetes versions it supports; applying to a cluster outside that range is refused before any change.
- **KUB-7** Persistent volumes are requested from the StorageClass named in the environment's values, or from the cluster's default StorageClass when none is named; the cluster provides dynamic provisioning for that class.
- **KUB-8** The Gateway API CRDs, at the version the definition pins, are installed by the definition unless the environment's values declare that the cluster provides them.
- **KUB-9** Every image is referenced by registry, repository and digest taken from values; no workload uses a mutable tag alone or depends on images placed on nodes by hand ([artifacts are identified by content](../../docs/system/compatibility-and-delivery.md#rollout)).
- **KUB-10** How the Gateway is exposed (ClusterIP, NodePort or LoadBalancer) is a value; no environment needs a cloud load balancer.
- **KUB-11** The cluster's network plugin enforces NetworkPolicy. (inspection)

**Applying.** Constrained by the [infrastructure lifecycle](../../docs/system/observability-and-operability.md#infrastructure-lifecycle).

- **KUB-12** One command applies one environment's selected composition to the Kubernetes context named in that environment, in dependency order: CRDs and operators, platform services, the migration Job, then the applications. (demonstration)
- **KUB-13** One command shows what an apply would change, without changing the cluster. (demonstration)
- **KUB-14** Applying an unchanged definition changes no resource; applying a changed one, including a version upgrade, converges the cluster to it. (demonstration)
- **KUB-15** Apply waits for each release to become ready within that release's timeout; if a release is not ready in time, apply reports that release as failed and applies no release that depends on it. (demonstration)
- **KUB-16** If a resource the definition would create already exists and was not created by it, apply refuses that release and leaves the resource unchanged. (demonstration)
- **KUB-17** If the migration Job fails, the applications are not upgraded and the running version keeps serving ([schema changes](../../docs/system/compatibility-and-delivery.md#schema-changes)). (demonstration)
- **KUB-18** No command reads or changes the kubeconfig's current context. (inspection)
- **KUB-19** After apply, one end-to-end smoke check confirms that the route reaches Web, that the API reports ready, and that the database schema is at the expected migration; each platform release also carries its own `helm test` check, named in its set. (demonstration)
- **KUB-29** An environment is accepted only on a demonstrated participant journey through its route, never on health or smoke results alone: a participant signs in, starts a story, acts, continues, reads it back and forks it; a staff member reads `/control`; another participant is refused that story (401 or 403); and after the API Pod is replaced, the story continues. (not built) (demonstration)

**Data.** Constrained by [durability and recovery](../../docs/system/durability-and-recovery.md#required-behavior).

- **KUB-20** Every persistent volume claim and database cluster the definition creates is kept when its release is removed or upgraded.
- **KUB-21** Teardown of an environment is a separate command that requires the environment and context to be confirmed by name; only it deletes persistent data. (demonstration)

**Workload baseline.** Every workload in the definition, application or platform. A platform workload that its upstream chart cannot bring into line is listed in that service's set with the reason.

- **KUB-22** Every namespace the definition creates enforces the Pod Security Standard `restricted`.
- **KUB-23** Every container declares CPU and memory requests and a memory limit.
- **KUB-24** Every container that receives traffic through a Service has a readiness probe, so the Service sends traffic only to ready Pods.
- **KUB-25** Every namespace denies ingress by default; NetworkPolicies allow only the flows the composition needs, named in the set of the service that receives them.
- **KUB-26** Every workload with more than one replica has a PodDisruptionBudget.

**Secrets.** Constrained by [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials).

- **KUB-27** No secret value appears in the repository, a values file or a command argument; workloads reference Kubernetes Secrets by name. (inspection)
- **KUB-28** Each environment's README section lists the Secrets it needs before apply; when one is missing, the workload that references it does not start, and apply reports that release as not ready (KUB-15). (demonstration)

## Bounds

- **Policy:** the per-release readiness timeouts are set in the definition beside each release.

## Not required

- An in-cluster GitOps controller (Argo CD, Flux). It can be added later over the same charts and values.
- Managed secret storage or DNS management: each environment creates its Secrets and records ([security boundaries](../../docs/system/security-boundaries.md#not-required)).
- Multi-cluster, multi-region or autoscaling of the cluster.
- A status or diagnostic tool of its own: `helmfile`, `helm` and `kubectl` report status ([operator control](../../docs/system/observability-and-operability.md#operator-control)).
