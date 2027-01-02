# Deployment

**Type:** deployment view. **Concern:** what runs where? Commands are in the [local development guide](../guides/fresh-clone-bootstrap.md) and the [release runbooks](../runbooks/README.md); the infrastructure source is mapped in [infrastructure](../../infra/README.md).

There are two environments. Development runs the applications on the host beside Docker Compose, meeting the local-environment obligations of the [engineering environment](../system/engineering-environment.md). Release runs the built images on Kubernetes. The [release definition](../../infra/kubernetes/README.md) targets any conforming cluster, hosted or local; locally it runs on a one-node Kind cluster.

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
| RabbitMQ | Compose service; started on request, and needed once payment is set up with a test key: the API sends it the ids of Stripe's events, and the Worker takes them | [`compose.rabbitmq.yaml`](../../compose.rabbitmq.yaml) |
| Telemetry backends | Compose services; started on request, export off otherwise | [`compose.observability.yaml`](../../compose.observability.yaml), [`compose.phoenix.yaml`](../../compose.phoenix.yaml) |
| Model access | A scripted model lane or a live OpenRouter lane, each provisioned explicitly; only the live lane spends money | [`infra/development/`](../../infra/development/README.md) |

Each checkout gets its own Compose project, ports and data, so several checkouts can run side by side. No Kubernetes is involved.

The browser reaches the API through the Web dev server, which forwards the `/api` prefix to the API over checkout-local TLS ([`next.config.ts`](../../apps/web/next.config.ts)). In release the Gateway routes `/api` to the API, and Web forwards nothing; what Web reads to show a signed-in person's page, it asks of the API inside the cluster.

## Release

```mermaid
---
title: Release environment (any conforming Kubernetes cluster; locally Kind)
---
flowchart LR
    subgraph Cluster[Kubernetes cluster]
        subgraph Edge[edge]
            Gateway[Traefik<br/>Gateway API]
        end
        subgraph Apps[storyhand]
            Web[Web Deployment]
            API[API Deployment]
            Worker[Worker Deployments<br/>one for each build]
            Migrate[Migration Job]
            Repair[Billing repair CronJob]
            Clear[Expired sign-ins CronJob]
            Chores[Worker chore CronJobs]
        end
        subgraph Data[postgres]
            PG[(CloudNativePG<br/>PostgreSQL)]
        end
        subgraph Messages[rabbitmq]
            Broker[(RabbitMQ)]
        end
        subgraph Versions[worker-controller]
            Controller[Temporal Worker<br/>Controller]
        end
    end
    Controller --> Worker
    Gateway --> Web & API
    Web --> API
    API & Worker & Migrate & Repair & Clear & Chores --> PG
```

| Building block | Runs as | Infrastructure source |
| --- | --- | --- |
| Release definition | One Helmfile: upstream charts and the application chart, one values file per environment | [`infra/kubernetes/`](../../infra/kubernetes/README.md) |
| Web, API, Worker | Deployments from images referenced by digest; Web and the API are routed by one HTTPRoute. The Worker runs only where there is a Temporal and object storage is attached, and Temporal's Worker Controller keeps a Deployment of each of its builds until the work begun on it has ended | [`infra/images/`](../../infra/images), [`infra/kubernetes/charts/storyhand/`](../../infra/kubernetes/charts/storyhand/README.md) |
| Database migrations | A Job of the API image, its own release, applied before the applications, with its own database role | [`infra/kubernetes/charts/storyhand/`](../../infra/kubernetes/charts/storyhand/README.md) |
| Billing repair | A CronJob of the API image that runs Billing's `reconcile` command every few minutes; only where billing is on. In development the command is run by hand | [`infra/kubernetes/charts/storyhand/`](../../infra/kubernetes/charts/storyhand/README.md) |
| Expired sign-ins | A CronJob of the API image that runs authn's `clear-expired` command every hour. In development the command is [run by hand](../guides/database.md#clear-expired-sign-ins) | [`infra/kubernetes/charts/storyhand/`](../../infra/kubernetes/charts/storyhand/README.md) |
| Chores of the Worker | Three CronJobs of the Worker image, only where the Worker runs: estimated costs are corrected every 5 minutes, discarded pictures deleted every 15, and accounts closed more than 30 days ago erased every hour. In development the commands are [run by hand](../guides/story-play.md#corrections-and-discarded-pictures) | [`infra/kubernetes/charts/storyhand/`](../../infra/kubernetes/charts/storyhand/README.md) |
| PostgreSQL | A CloudNativePG cluster with separate migration and runtime roles, and backups to object storage where the environment names a destination | [`infra/kubernetes/platform/postgres/`](../../infra/kubernetes/platform/postgres/README.md) |
| RabbitMQ | One broker that the RabbitMQ Cluster Operator runs, the operator in a namespace of its own; used where billing is on, which no environment has yet | [`infra/kubernetes/platform/rabbitmq/`](../../infra/kubernetes/platform/rabbitmq/README.md) |
| Edge | Traefik implementing the Gateway API, HTTPS with a cert-manager certificate | [`infra/kubernetes/platform/gateway/`](../../infra/kubernetes/platform/gateway/README.md) |
| Object storage | Never in the cluster: a provider's S3 store is attached; beside the local cluster a SeaweedFS container stands in for it | [`infra/kubernetes/platform/object-storage/`](../../infra/kubernetes/platform/object-storage/README.md), [`compose.objects.release.yaml`](../../compose.objects.release.yaml) |
| Local cluster | One Kind node and a local image registry on the workstation | [`infra/kind/`](../../infra/kind/README.md) |

Temporal runs in the cluster on the same PostgreSQL, and one Redis that keeps nothing. Object storage stands beside the cluster. One RabbitMQ broker, which its operator runs, is installed with them; the API and the Worker use it where billing is on, which no environment has yet. The Worker runs and the built-in Storytellers are published before each new version, and in the Kind environment a stand-in in the cluster writes in the place of a model supplier, so stories are told there and nothing is paid ([risks and debt](risks-and-debt.md)). Telemetry leaves the cluster for a backend in a separate failure domain; locally that is the release instance of the development observability group.
