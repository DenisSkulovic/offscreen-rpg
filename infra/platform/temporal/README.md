# Temporal platform

One upstream Helm release on the release Kind cluster. The chart is pinned by archive SHA-256 in `chart.pin`; container index digests and shared settings live in `values.yaml`. The release profile selects the existing CloudNativePG writable service. No local chart, embedded database, or Temporal PVC.

## Requirements

### Purpose

Run the durable-execution server on the release environment for application clients and workers, persisted in the dedicated stores that [PostgreSQL](../postgres/README.md#requirements) prepares.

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

Read-only recovery status uses `pnpm infra:status` and offline manifests use `pnpm infra:render`. The generic `pnpm infra:plan` / `pnpm infra:up` route is retired ([planning base](https://github.com/DenisSkulovic/offscreen-rpg/blob/3a23a33037b8d5906a6ca857305ff316bca10c31/docs/runbooks/kubernetes-temporal.md)); direct `node infra/platform/temporal/install.mjs` remains exposed but is not an ordinary operation until its B2 group. See [technical contract](../../../docs/system/platform/temporal-infrastructure.md) and [operator runbook](../../../docs/runbooks/kubernetes/temporal.md).

Installation is fresh-only. An existing release must match the pinned values and pass readiness; partial or foreign state is refused without deletion, adoption, automatic upgrade, rollback or credential rotation. Release uses the `default` namespace (three days when newly created). Release database isolation must be resolved before installation.

Release and fresh-clone cold-cluster proof and workflow smoke remain NOT-RUN. A 2026-11-26 installation on the former development cluster is [historical evidence](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/evidence/runs/2026-11-26-temporal-platform.md), as is its [qualification-namespace procedure](https://github.com/DenisSkulovic/offscreen-rpg/blob/cf06088f5cc434188686e40cf66eed79c130570d/infra/platform/temporal/README.md#strict-qualification-namespace-admission-selected). Historical embedded-database proofs do not certify this architecture.
