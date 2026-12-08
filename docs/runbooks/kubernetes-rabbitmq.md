# Kubernetes RabbitMQ (native optional platform)

Optional RabbitMQ on the release kind cluster from [Kubernetes lab](kubernetes-lab.md). It is **not** the game, not the PostgreSQL outbox, not a development broker, and not [First hosted deployment](../technical/platform/deployment-and-compatibility.md#deployment-sequencing-and-database-compatibility). Enable only when an actual consumer requirement exists and authorized live proof is in scope.

Implementation and contract: [Native RabbitMQ infrastructure](../technical/platform/rabbitmq-native-infrastructure.md). **Runtime live install, fresh release runtime, migration, and fault proof are NOT RUN** on the integration branch; source tests exist under `infra/platform/rabbitmq/tests/`. There is no live protocol or fault proof harness in the repository.

## What the native chart installs

Render-only chart at `infra/platform/rabbitmq/chart/`: **Namespace** and **RabbitmqCluster** named `rabbitmq`.

| Profile | Kubernetes context | Broker namespace |
| --- | --- | --- |
| release | `kind-offscreen-release` | `offscreen-rabbitmq` |

Default warm release ensure **excludes** RabbitMQ unless explicitly selected (direct `install.mjs` with authorization).

`install.mjs` applies pinned cert-manager v1.21.3, RabbitMQ cluster operator v2.23.3, then the namespace and cluster custom resource. No `definitions.json`, no fixed queue names, no `release-install.mjs`. Operator-generated credentials; no Git-stored broker password.

Broker image (pinned in chart): `docker.io/library/rabbitmq:4.3.4-management@sha256:eb5295d083325da5929a5ade766684d4019ffd2bce8bc7e43d6f9a05cafc8646`. Service type ClusterIP, one replica, persistence 5Gi on `local-path`.

## What it must not do

- Do not treat optional RabbitMQ as proof that production or development messaging is wired.
- Do not call one replica high availability.
- Do not assume exactly-once processing.
- Do not run ensure/install without explicit authorization and target context confirmation.
- Do not adopt or upgrade a legacy `messaging` / `lab-broker` installation; census returns **legacy occupied** and refuses writes.

## Source verification (no cluster mutation)

```bash
node --test infra/platform/rabbitmq/tests/*.test.mjs
```

Or `pnpm infra:verify --suite source` for registered Node groups. Bash wrapper syntax: `bash -n infra/platform/rabbitmq/install.sh`.

## Authorized live entry (owner-operated, NOT RUN here)

Live install is **not** documented as passed on current HEAD. When separately authorized:

```bash
OFFSCREEN_RABBITMQ_ENSURE=authorized node infra/platform/rabbitmq/install.mjs ensure release kind-offscreen-release
```

Release ensure on an occupied legacy release cluster is expected to refuse with zero writes (negative acceptance). Fresh release runtime proof remains gated.

## Historical lab runs (2026-11-19)

Two dated runs used the retired `messaging` / `lab-broker` / `lab.durable` procedure on a disposable release cluster. They are evidence only, not operator steps, and not native v1 acceptance: a broker restart and redelivery smoke ([record](https://github.com/DenisSkulovic/offscreen-rpg/blob/cf06088f5cc434188686e40cf66eed79c130570d/docs/runbooks/kubernetes-rabbitmq.md)) and a [worker-loss fault run](https://github.com/DenisSkulovic/offscreen-rpg/blob/cf06088f5cc434188686e40cf66eed79c130570d/docs/runbooks/kubernetes-fault.md) that observed at-least-once redelivery with a duplicated effect on one replica.
