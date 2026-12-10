# Temporal platform

One upstream Helm release on the toolkit Kind cluster `offscreen-release`. The chart is pinned by archive SHA-256 in `chart.pin`; container index digests and shared settings live in `values.yaml`. The `release` profile selects the existing CloudNativePG writable service. No local chart, embedded database, or Temporal PVC.

## Requirements

### Purpose

Run the durable-execution server on Kubernetes for application clients and workers, persisted in the dedicated stores that [PostgreSQL](../postgres/README.md#requirements) prepares.

### Required behavior

- **Verified fresh install.** The pinned chart archive is verified before any durable write. Install proceeds only with the release and its namespace absent: it prepares persistence, projects the store credential, installs and then checks readiness. Installation and refusal follow the [infrastructure lifecycle](../../../docs/system/observability-and-operability.md#infrastructure-lifecycle) rule; the rules for an existing release are stated below the requirements.
- **Core readiness** requires the owned namespace and release resources, current ready deployments running the pinned images, and a serving frontend RPC health check. Interface readiness is reported separately and does not show that a browser session or the frontend RPC works.
- **Application namespaces** are registered explicitly and within bounds. An existing namespace is never changed silently.
- **Vendor schema initialization** is part of installation, not an application migration. Readiness does not query the schema version. Partial schema writes are not rolled back, adopted or retried automatically.

### Invariants

- The history shard count of an initialized store never changes.
- The store credential never appears in source, tracked values, command arguments or logs ([security boundaries](../../../docs/system/security-boundaries.md#secrets-and-credentials)).

### Not required

- High availability, failover, generic repository-controlled upgrades or a hosted deployment.
- A backup: deleting the namespace or the cluster is not one ([durability and recovery](../../../docs/system/durability-and-recovery.md#invariants)).

| File | Responsibility |
| --- | --- |
| `install.mjs` | Verified chart acquisition, fresh-only install, exact-match no-op, host/context admission and shared lock |
| `readiness.mjs` | Read-only release, deployment, image, frontend and RPC checks |
| `namespaces.mjs` | Bounded namespace observation and registration |
| `../postgres/temporal-persistence/` | CNPG-owned role, two databases and credential preparation |

## Operating

The installer targets `offscreen-release`, namespace `lab-temporal`. It needs a healthy `lab-pg` there ([PostgreSQL](../postgres/README.md#install-on-offscreen-release)). Run these commands from the repository root, and name the context in every command.

### Install

```bash
node infra/platform/temporal/install.mjs plan release
OFFSCREEN_TEMPORAL_ENSURE=authorized node infra/platform/temporal/install.mjs ensure release kind-offscreen-release
```

`plan` is read-only and prints the context, namespace and release. `ensure` verifies the pinned chart, prepares the two databases and the role in CloudNativePG, projects the credential, and installs the Helm release under a per-context lock. It is fresh-only. An existing release with different values or chart refuses. The installer never upgrades, never replays a schema, and never deletes partial state. The registered namespace is `default`, with three days of retention when it is created. Release database isolation must be resolved before installation: the installer refuses while other databases are open to every role, and those grants must not be changed to get past it.

`pnpm infra:render temporal release` renders the manifests offline, without contacting the cluster.

### Inspect

```bash
helm --kube-context kind-offscreen-release -n lab-temporal list --all
kubectl --context kind-offscreen-release -n lab-temporal get deploy,pod,svc,job,pvc
kubectl --context kind-offscreen-release -n lab-postgres get databaserole temporal
kubectl --context kind-offscreen-release -n lab-postgres get database temporal temporal-visibility
kubectl --context kind-offscreen-release -n lab-temporal exec deploy/temporal-admintools -- temporal operator cluster health
kubectl --context kind-offscreen-release -n lab-temporal exec deploy/temporal-admintools -- temporal operator namespace list
```

Expected: the chart is deployed, its Deployments are ready, no Temporal PVC exists, both databases and the role are applied, and health is `SERVING`. Helm may already have deleted a successful hook Job.

### Open the web interface

```bash
kubectl --context kind-offscreen-release -n lab-temporal port-forward svc/temporal-web 8233:8080 --address 127.0.0.1
```

Then open `http://localhost:8233`. Restart the port-forward after the web Pod is replaced.

### When install refuses or fails

Inspect the Helm release, the Deployment and Pod events, and the CloudNativePG resources. For a failed schema hook, read its Job and Pod logs, and redact credentials from anything you record. Never print Secret values. CloudNativePG can report a forbidden Secret for a short time before its own permissions converge; the installer waits for that. Do not patch the operator's permissions. Do not run the installer again, adopt, delete or rotate anything until the partial state is understood. No upgrade or rollback procedure exists.

### Tests

```bash
node --test infra/platform/temporal/tests/*.test.mjs infra/platform/postgres/tests/temporal-persistence.test.mjs
```
