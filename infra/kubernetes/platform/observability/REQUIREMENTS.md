# Release observability requirements

Component requirements of `infra/kubernetes/platform/observability/`, ID prefix `OBR`. **Owns:** telemetry collection in the release cluster and its export to a backend outside the cluster. **Does not own:** what every release meets ([release definition](../../REQUIREMENTS.md)); what applications report, honest observations and that telemetry never changes an outcome ([observability and operability](../../../../docs/system/observability-and-operability.md)); telemetry content ([privacy and data lifecycle](../../../../docs/system/privacy-and-data-lifecycle.md)); the application SDK ([`@offscreen/observability`](../../../../packages/foundation/observability/README.md)); the backend that stores and shows telemetry, which is outside the cluster (on Kind, the workstation's [observability group](../../../platform/observability/dev/REQUIREMENTS.md)). The source map is in the [README](README.md).

## Purpose

Collect the logs, metrics and traces of the applications and the cluster in the release environment and send them to an observability backend in a separate failure domain, so telemetry and its history survive the loss of the cluster ([release environment](../../../../work/backlog/release-environment/PROPOSAL.md)). A hosted environment's backend is a managed service or a stack in a separate cluster or account; the Kind environment's is a Compose instance on the workstation.

## Required behavior

- **OBR-1** One OpenTelemetry Collector receives OTLP from every application; the applications' telemetry endpoint (WL-12) points at it. (not built)
- **OBR-2** The Collector also gathers the cluster's own signals: Kubernetes object state, kubelet and container metrics, and container logs. (not built)
- **OBR-3** The Collector exports every signal over OTLP to the endpoint named in the environment's values, with its credential from a Secret; nothing in the release cluster stores telemetry. (not built)
- **OBR-4** Every exported signal carries the environment's name as `deployment.environment.name`, taken from values, so one backend can serve several environments. (not built)
- **OBR-5** If the backend is unreachable, the Collector holds signals in a bounded in-memory queue, then drops and counts what does not fit ([best effort](../../../../docs/system/observability-and-operability.md#best-effort)). (not built)
- **OBR-6** Where reading container logs needs a host path, that collector runs in a namespace listed as an exception to KUB-22 with the reason, and only it does. (not built)
- **OBR-7** Deleting the cluster leaves every exported signal in the backend. (demonstration)

> **Needs clarification:** does the Collector admit only declared producers, messages, names and attributes, as [bounded vocabularies](../../../../docs/system/observability-and-operability.md#invariants) demand and the development group does ([OBG-4](../../../platform/observability/dev/REQUIREMENTS.md#required-behavior))? No statement here says so. The tech lead decides.

## Not required

- Storing or showing telemetry in the release cluster.
- Alert routing or on-call notification.
- A durable queue or lossless delivery.
