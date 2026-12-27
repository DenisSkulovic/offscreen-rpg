# Infrastructure

Map of the infrastructure source: the two environments and the unit that owns each piece. What runs where is the [deployment view](../docs/architecture/deployment.md); each unit's README holds its requirements and operating steps.

## Environments

| Environment     | What it is                                                                                                                                                                                       | Start here                                                                                                                         |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| **Development** | The host API, Web and Worker with hot reload, beside per-checkout Docker Compose services (PostgreSQL always; Redis, Temporal, object storage, telemetry backends and Phoenix on request). No Kubernetes. | [Run Storyhand locally](../docs/guides/fresh-clone-bootstrap.md); [local environments](../docs/system/engineering-environment.md#local-environments) |
| **Release**     | The built Web and API images, the migration Job, PostgreSQL and the Gateway on Kubernetes. The chart targets any conforming cluster; locally it runs on the Kind cluster `kind-offscreen-test`. | [Release runbooks](../docs/runbooks/README.md); [environment parity](../docs/system/compatibility-and-delivery.md#environment-parity) |

The installers in [`platform/`](#infrastructure-toolkit) form an infrastructure toolkit that is used in subsets. Today they target a separate local Kind cluster, `kind-offscreen-release`, not the release cluster. Bringing them into one release composition is the [release environment](https://github.com/DenisSkulovic/offscreen-rpg/issues/176) backlog item.

## Target

The release is being rebuilt as a cluster-agnostic definition ([INFRA-REQ-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/bd9e61fc0827f7ebf261e61a33d7f1cb8e3be902/work/open/component-requirements/infra-req-01-infrastructure-requirements/ISSUE.md)). Its requirement sets are written; the source below moves into them unit by unit, and the custom installers, `environments/`, `platform/common/` and `verification/` are retired as each is replaced.

| Path | Requirements |
| --- | --- |
| [`kubernetes/`](kubernetes/README.md) | The release definition for any conforming cluster ([KUB](kubernetes/REQUIREMENTS.md)), its application chart ([WL](kubernetes/charts/storyhand/REQUIREMENTS.md)) and platform services ([PG](kubernetes/platform/postgres/REQUIREMENTS.md), [GW](kubernetes/platform/gateway/REQUIREMENTS.md), [TMP](kubernetes/platform/temporal/REQUIREMENTS.md), [RDS](kubernetes/platform/redis/REQUIREMENTS.md), [MQ](kubernetes/platform/rabbitmq/REQUIREMENTS.md), [OS](kubernetes/platform/object-storage/REQUIREMENTS.md), [OBR](kubernetes/platform/observability/REQUIREMENTS.md)) |
| [`kind/`](kind/README.md) | The local Kind cluster that runs it ([KND](kind/REQUIREMENTS.md)) |
| [`images/`](images/README.md) | The release images ([IMG](images/REQUIREMENTS.md)) |

## Development

| Path                                                                                                                     | Holds                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `compose.yaml`, `compose.redis.yaml`, `compose.temporal.yaml`, `compose.objects.yaml`, `compose.observability.yaml`, `compose.phoenix.yaml` (repository root) | The Compose services of one checkout                                                                                                        |
| `scripts/dev.sh` → `scripts/dev-actions.sh`                                                                              | The launcher behind `pnpm dev:setup`, `dev:db`, `dev:migrate`, `dev`, `dev:stop`, `dev:service`, `dev:play` and `dev:admin`                 |
| [`development/`](development/README.md)                                                                                  | Launcher configuration, host and Docker identity, PostgreSQL initialization and the optional services                                      |
| [`host/`](host/README.md)                                                                                                | Workstation prerequisite check and setup                                                                                                    |
| [`monitoring/`](monitoring/README.md)                                                                                    | The workstation flight recorder (Netdata and its companion)                                                                                 |

## Release

| Path                                             | Holds                                                                                                     |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| [`kubernetes/`](kubernetes/README.md)            | The release definition for any conforming cluster: one Helmfile, per-environment values, the application chart and the platform services; checked by `pnpm test:integration:root` |
| [`kind/`](kind/README.md)                        | The local Kind cluster and image registry that run the release definition on the workstation              |
| [`images/`](images/README.md)                    | The immutable API and Web images                                                                          |
| [`clusters/`](clusters/README.md)                | Superseded Kind definitions, retired by INFRA-REQ-01                                                      |
| [`platform/postgres/`](platform/postgres/README.md) | Superseded database installer, retired by INFRA-REQ-01                                                 |
| [`platform/gateway/`](platform/gateway/README.md)   | Superseded Gateway installer, retired by INFRA-REQ-01                                                  |

## Infrastructure toolkit

| Path                                                             | Holds                                                                                      |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| [`platform/common/`](platform/common/README.md)                  | The shared profile, pins, target guard and offline rendering (`pnpm infra:render`)        |
| [`platform/temporal/`](platform/temporal/README.md)              | The durable-execution server on CloudNativePG                                              |
| [`platform/redis/`](platform/redis/README.md)                    | A disposable cache instance                                                                |
| [`platform/rabbitmq/`](platform/rabbitmq/README.md)              | A single-instance message broker, kept for a later consumer                                |
| [`platform/object-storage/`](platform/object-storage/README.md)  | S3-compatible object storage                                                               |
| [`platform/observability/`](platform/observability/README.md)    | The telemetry backends, for development and for the cluster                                |
| [`environments/`](environments/README.md)                        | Read-only platform status (`pnpm infra:status`)                                            |

## Verification

| Path                                          | Holds                                                                                          |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| [`verification/`](verification/README.md)     | The source and diagnostic suites (`pnpm infra:verify`) and the [capability catalog](verification/CAPABILITIES.md) |
| `verification/smoke/`                        | Per-service smoke tests; each unit's README says when to run them                              |
| [`verification/chaos/`](verification/chaos/README.md) | The Pod-deletion fault controller                                                     |

Demonstrated coverage is in [STATUS](../STATUS.md).

## Known gaps

- `clusters/kind/manager/lifecycle.test.mjs` fails: creating the toolkit cluster under a minikube context returns `ok: true` where the test expects a `foreign-context` refusal.
- There is no Worker image or release workload, so story writing does not run in the release environment.
