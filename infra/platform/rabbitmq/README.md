# RabbitMQ platform (native v1)

Optional singleton broker on the owned **release** cluster (`kind-offscreen-release`). This is not the game, not Compose, and not activated by default warm release ensure.

Canonical contract: [rabbitmq-native-infrastructure](../../../docs/technical/platform/rabbitmq-native-infrastructure.md). **Runtime NOT RUN** for fresh install, migration, and fault scenarios until separately authorized live acceptance.

## Layout

- `chart/` — render-only Helm chart: **Namespace** + **RabbitmqCluster** only (`namespace` and `broker` sections; no definitions, topology operator, or external secret).
- `install.mjs` — `plan|ensure|status` for release with explicit context and authorization (`OFFSCREEN_RABBITMQ_ENSURE=authorized` on ensure).
- `install.sh` — no-arg release wrapper: `node install.mjs ensure release kind-offscreen-release` (does not set authorization itself).
- `vendor/` — pinned cert-manager and cluster-operator manifests (transformed at apply time).
- `tests/` — chart render, inventory, readiness, lifecycle, and install source tests (see `pnpm infra:verify --suite source`).

Namespace `offscreen-rabbitmq`. Broker name `rabbitmq`. Legacy namespace `messaging` / `lab-broker` is read-only **legacy occupied**; no automatic repair.

## Operator entry

```bash
node infra/platform/rabbitmq/install.mjs plan release kind-offscreen-release
OFFSCREEN_RABBITMQ_ENSURE=authorized node infra/platform/rabbitmq/install.mjs ensure release kind-offscreen-release
node infra/platform/rabbitmq/install.mjs status release kind-offscreen-release
```
