# RabbitMQ platform (native v1)

Optional singleton broker on the owned **release** cluster (`kind-offscreen-release`). This is not the product, not Compose, and not activated by default warm release ensure.

Canonical contract: [rabbitmq-native-infrastructure](../../../docs/system/platform/rabbitmq-native-infrastructure.md). **Runtime NOT RUN** for fresh install, migration, and fault scenarios until separately authorized live acceptance.

## Requirements

### Purpose

An optional single-instance message broker on the release environment, installed only when explicitly selected. No application consumes it today.

### Required behavior

- **Explicit lifecycle.** Plan and status are read-only and never provision. Ensure runs only with the operator's explicit opt-in, repeats its census under the context lock and follows the [infrastructure lifecycle](../../../docs/system/observability-and-operability.md#infrastructure-lifecycle) rule.
- **Fresh or observe, otherwise refuse.** A fresh install happens only when every relevant identity, including its dependencies, the broker, legacy broker identities and their volume claims, is confirmed absent. A complete existing installation is observed without any write. A partial, foreign or legacy-occupied state refuses, even when it is owned.
- **Confirmed absence.** Absence of a dependent resource kind is concluded only from consistent confirmed discovery; any inconsistency, permission error, timeout or malformed answer is unknown and refuses.
- **Typed outcome.** Ensure reports a single bounded result naming its phase, state, reason and mutation: `none` before any create was dispatched, `confirmed` when every create was acknowledged, `possible` after any ambiguous dispatch or timeout, or when the worker's outcome is missing or malformed after launch. A missing outcome is never read as a safe refusal. A legacy refusal is never counted as successful provisioning or readiness.
- **Named readiness predicate.** Readiness checks a named set of properties: the pinned image, one replica, an internal-only service with the expected ports and a ready endpoint, bound storage of the expected class and size, and the broker's credential and service references. It is not full specification equality or drift detection.
- **Exact bindings.** The broker's service, endpoint and credential references must match its own Service, its current ready Pod and its own Secret exactly. A missing namespace or guessed credential key refuses.

### Invariants

- No output mode carries credential values.
- The broker is reachable only inside the cluster over plaintext. It is not a security boundary between mutually untrusted tenants.
- Only the operator and verification use the administrative credential; no application receives it.
- Shared dependencies that already exist in the cluster are never adopted or upgraded.

### Bounds

- **Limit:** ensure, including its lock wait, finishes within one overall deadline and starts no new command after it. The value is policy in [`install.mjs`](install.mjs).

### Not required

- An application consumer, migration or adoption of existing brokers, repair, high availability, TLS, backup and restore, hosted deployment, capacity or availability promises, or full drift attestation.
- Protection against cluster actors that do not cooperate with the lock.

> **Needs clarification:** RabbitMQ has no consumer. Whether it remains an intended capability, and what it is for, is the owner's decision; until then it stays an infrastructure unit with this requirement set.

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
