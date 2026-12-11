# Deployment

**Type:** deployment view. **Concern:** what runs where? Commands are in the [local development guide](../guides/fresh-clone-bootstrap.md) and the [release runbooks](../runbooks/README.md); the infrastructure source is mapped in [infrastructure](../../infra/README.md).

There are two environments. Development runs the applications on the host beside Docker Compose, meeting the local-environment obligations of the [engineering environment](../system/engineering-environment.md). Release runs the built images on Kubernetes. The chart and installers target any conforming cluster, hosted or local; today the release environment is a one-node Kind cluster on a workstation.

## Development

```mermaid
---
title: Development environment
---
flowchart LR
    subgraph Host[Developer workstation]
        Web[Web<br/>Next.js dev server]
        API[API<br/>NestJS, watch mode]
        Worker[Worker<br/>Story Play role]
    end
    subgraph Compose[Docker Compose, one project per checkout]
        PG[(PostgreSQL)]
        Temporal[Temporal dev server]
        Objects[(SeaweedFS)]
        Redis[(Redis)]
        Obs[Collector, Prometheus,<br/>Loki, Tempo, Grafana]
        Phoenix[Phoenix]
    end
    Web --> API
    API --> PG & Temporal & Objects & Redis
    Worker --> Temporal & PG & Objects & Redis
    API & Worker & Web -.-> Obs
    Worker -.-> Phoenix
```

| Building block | Runs as | Infrastructure source |
| --- | --- | --- |
| Web, API, Worker | Host Node processes with hot reload, started by the dev launcher | [`scripts/dev.sh`](../../scripts/dev.sh), [`infra/development/`](../../infra/development/README.md) |
| PostgreSQL | Compose service; always started | [`compose.yaml`](../../compose.yaml) |
| Temporal | Compose service (Temporal dev server); started on request, needed by the story routes | [`compose.temporal.yaml`](../../compose.temporal.yaml) |
| Object storage | Compose service (SeaweedFS S3 gateway); started on request, needed by the story routes | [`compose.objects.yaml`](../../compose.objects.yaml) |
| Redis | Compose service; started on request, needed by the story routes | [`compose.redis.yaml`](../../compose.redis.yaml) |
| Telemetry backends | Compose services; started on request, export off otherwise | [`compose.observability.yaml`](../../compose.observability.yaml), [`compose.phoenix.yaml`](../../compose.phoenix.yaml) |
| Model access | A scripted model lane or a live OpenRouter lane, each provisioned explicitly; only the live lane spends money | [`infra/development/`](../../infra/development/README.md) |

Each checkout gets its own Compose project, ports and data, so several checkouts can run side by side. No Kubernetes is involved.

The browser reaches the API through the Web dev server, which forwards the `/api` prefix to the API over checkout-local TLS ([`next.config.ts`](../../apps/web/next.config.ts)). In release the Gateway routes `/api` to the API, and Web forwards nothing.

## Release

```mermaid
---
title: Release cluster (kind-offscreen-test)
---
flowchart LR
    subgraph Kind[One-node Kind cluster]
        Gateway[Traefik<br/>Gateway API]
        Web[Web Deployment]
        API[API Deployment]
        Migrate[Migration Job]
        PG[(CloudNativePG<br/>PostgreSQL)]
    end
    Gateway --> Web & API
    API --> PG
    Migrate --> PG
```

| Building block | Runs as | Infrastructure source |
| --- | --- | --- |
| Web, API | Deployments from immutable images, routed by one HTTPRoute | [`infra/images/`](../../infra/images), [`infra/workloads/chart/`](../../infra/workloads/chart) |
| Database migrations | A Job run explicitly before the API, with its own database role | [`infra/workloads/chart/`](../../infra/workloads/chart) |
| PostgreSQL | A single-instance CloudNativePG cluster with separate migration and runtime roles | [`infra/platform/postgres/`](../../infra/platform/postgres) |
| Edge | Traefik implementing the Gateway API, cluster-internal | [`infra/platform/gateway/`](../../infra/platform/gateway) |
| Cluster | One disposable Kind node | [`infra/clusters/`](../../infra/clusters/README.md) |

The release environment runs Web, API, migrations and PostgreSQL only. It has no Worker, Temporal, object storage, Redis or telemetry yet, so story writing cannot run in it ([risks and debt](risks-and-debt.md)).

The infrastructure toolkit in `infra/platform/` (mapped in [infrastructure](../../infra/README.md)) also holds installers for Temporal (the upstream Helm chart on CloudNativePG), Redis, RabbitMQ, object storage and an observability stack. They target a separate local cluster today and are not part of the release composition above; bringing them into one release composition is listed in [risks and debt](risks-and-debt.md). No application uses RabbitMQ yet; it is kept in the toolkit for a later consumer.
