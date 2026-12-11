# Release observability requirements

Component requirements of `infra/kubernetes/platform/observability/`, ID prefix `OBR`. **Owns:** the telemetry stack of the release definition: collection, storage, dashboards and export off the cluster. **Does not own:** what every release meets ([release definition](../../REQUIREMENTS.md)); what applications report, honest observations and that telemetry never changes an outcome ([observability and operability](../../../../docs/system/observability-and-operability.md)); telemetry content ([privacy and data lifecycle](../../../../docs/system/privacy-and-data-lifecycle.md)); the application SDK ([`@offscreen/observability`](../../../../packages/foundation/observability/README.md)); the development group ([OBG](../../../platform/observability/dev/REQUIREMENTS.md)). The source map is in the [README](README.md).

## Purpose

Receive, store and show the logs, metrics and traces of the applications and the cluster in the release environment, and keep telemetry history when the cluster is lost ([release environment](../../../../work/backlog/release-environment/PROPOSAL.md)).

## Required behavior

**Collection.**

- **OBR-1** One OpenTelemetry Collector receives OTLP from every application; the applications' telemetry endpoint (WL-12) points at it.
- **OBR-2** The Collector also gathers the cluster's own signals: Kubernetes object state, kubelet and container metrics, and container logs.
- **OBR-3** The Collector exports to in-cluster backends, to an external OTLP endpoint named in values, or to both, chosen per environment.

**Storage and views.**

- **OBR-4** Where in-cluster backends are enabled, metrics, logs and traces are stored by Prometheus, Loki and Tempo at pinned versions, on persistent volumes, with retention set per backend in values.
- **OBR-5** Grafana, at a pinned version, has its data sources and dashboards provisioned from files in the repository; changes made in its interface are not kept.
- **OBR-6** Grafana and the backends are reachable only inside the cluster.

**History outside the cluster.**

- **OBR-7** Telemetry history survives deleting the cluster: every environment that keeps history exports it to an external endpoint (OBR-3). (demonstration)

> **Needs clarification:** where the external telemetry store lives for the Kind environment (a Compose group on the workstation, a second cluster or a managed service). The owner decides ([release environment](../../../../work/backlog/release-environment/PROPOSAL.md), question 2).

**Workload baseline.**

- **OBR-8** Where reading container logs needs a host path, that collector runs in a namespace listed as an exception to KUB-22 with the reason, and only it does.

## Not required

- Alert routing or on-call notification.
- A telemetry ledger, durable queue or lossless delivery ([best effort](../../../../docs/system/observability-and-operability.md#best-effort)).
