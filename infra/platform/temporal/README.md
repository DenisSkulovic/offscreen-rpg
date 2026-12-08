# Temporal platform

One upstream Helm release on the release Kind cluster. The chart is pinned by archive SHA-256 in `chart.pin`; container index digests and shared settings live in `values.yaml`. The release profile selects the existing CloudNativePG writable service. No local chart, embedded database, or Temporal PVC.

| File | Responsibility |
| --- | --- |
| `install.mjs` | Verified chart acquisition, fresh-only install, exact-match no-op, host/context admission and shared lock |
| `readiness.mjs` | Read-only release, deployment, image, frontend and RPC checks |
| `namespaces.mjs` | Bounded namespace observation and registration |
| `../postgres/temporal-persistence/` | CNPG-owned role, two databases and credential preparation |

Read-only recovery status uses `pnpm infra:status` and offline manifests use `pnpm infra:render`. The generic `pnpm infra:plan` / `pnpm infra:up` route is retired ([planning base](https://github.com/DenisSkulovic/offscreen-rpg/blob/3a23a33037b8d5906a6ca857305ff316bca10c31/docs/runbooks/kubernetes-temporal.md)); direct `node infra/platform/temporal/install.mjs` remains exposed but is not an ordinary operation until its B2 group. See [technical contract](../../../docs/technical/platform/temporal-infrastructure.md) and [operator runbook](../../../docs/runbooks/kubernetes-temporal.md).

Installation is fresh-only. An existing release must match the pinned values and pass readiness; partial or foreign state is refused without deletion, adoption, automatic upgrade, rollback or credential rotation. Release uses the `default` namespace (three days when newly created). Release database isolation must be resolved before installation.

Release and fresh-clone cold-cluster proof and workflow smoke remain NOT-RUN. A 2026-11-26 installation on the former development cluster is [historical evidence](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/evidence/runs/2026-11-26-temporal-platform.md), as is its [qualification-namespace procedure](https://github.com/DenisSkulovic/offscreen-rpg/blob/cf06088f5cc434188686e40cf66eed79c130570d/infra/platform/temporal/README.md#strict-qualification-namespace-admission-selected). Historical embedded-database proofs do not certify this architecture.
