# Development Grafana group requirements

Component requirements of the development observability group (the Collector, Prometheus, Loki, Tempo and Grafana in [`compose.observability.yaml`](../../../../compose.observability.yaml), their configuration in this directory, the dashboards in [`../dashboards/shared/`](../dashboards/shared/), `pnpm dev:service observability` and export activation in `pnpm dev`), ID prefix `OBG`. **Owns:** receiving, admitting, storing and showing the telemetry of the applications running from this checkout, and the commands that operate the group. **Does not own:** what each application sends and the bounds on its values (each application's requirements and the [observability package](../../../../packages/foundation/observability/REQUIREMENTS.md)), the Storyteller's agent traces ([Phoenix](../../../development/README.md)), the release observability stack ([release requirements](../../../kubernetes/platform/observability/REQUIREMENTS.md)), or the platform-wide guarantees ([observability and operability](../../../../docs/system/observability-and-operability.md)). Operating steps are in the [development observability guide](../../../../docs/guides/development-observability.md).

## Purpose

Let a developer see what the API, Web and Worker running from this checkout are doing, through logs, metrics, traces and dashboards on their own machine, without the group ever being needed for the applications to run ([telemetry](../../../../docs/system/observability-and-operability.md#telemetry)).

## Required behavior

**Ingress.** Constrained by [development and release separation](../../../../docs/system/security-boundaries.md#development-and-release-separation).

- **OBG-1** The group publishes exactly two host ports, both on `127.0.0.1`: OTLP/gRPC into the Collector and Grafana's HTTP interface. Prometheus, Loki and Tempo are reachable only inside the group.
- **OBG-2** The Collector accepts OTLP/gRPC from this machine without TLS or client credentials.

**Admission.** Constrained by [bounded vocabularies](../../../../docs/system/observability-and-operability.md#invariants). The interface specification of what each producer may send is the admission configuration in [`collector.yaml`](collector.yaml).

- **OBG-3** A signal is admitted only from an enrolled producer (`game-api`, `game-web`, `game-worker`) whose resource names the deployment `development` and a UUID `service.instance.id`. Any other signal is dropped.
- **OBG-4** For each producer, only its declared log messages, metric names and span instrumentation scopes are admitted, each with only its declared attribute keys. A log record, metric point or span with an undeclared name or key is dropped whole, never stripped and kept.
- **OBG-5** Admission does not depend on the version of the instrumentation library that produced a signal.
- **OBG-6** Before storage, resource attributes other than `service.name`, `service.instance.id` and `deployment.environment.name` are removed.
- **OBG-7** Every dropped log record, metric point and span is counted per signal, and the Telemetry dashboard shows the counts.
- **OBG-30** `game-web` declares its request duration metric, its browser Core Web Vitals metrics, its request failure and browser error log records, and the spans of its server requests and of its calls to the API, so that the Web's diagnostics ([WEB-40 to WEB-42, WEB-54](../../../../apps/web/REQUIREMENTS.md)) are admitted.

- **OBG-37** `game-worker` declares the log records of its units ([WRK-37](../../../../apps/worker/REQUIREMENTS.md#required-behavior)) and of ended Storyteller attempts ([WRK-64](../../../../apps/worker/REQUIREMENTS.md#required-behavior)), and the spans of its units, of Storyteller attempts and tool calls ([SP-223](../../../../packages/domain/story-play/REQUIREMENTS.md#attempt-telemetry)) and of model calls ([MEX-53](../../../../packages/ai/model-execution/REQUIREMENTS.md#best-effort)), so that a Storyteller attempt's trace and end record are admitted. Story and attempt ids are span attributes and log fields only, never metric attributes or Loki index labels.
- **OBG-39** `game-api` and `game-worker` declare the metrics of the memory caches ([CA-44 to CA-46](../../../../packages/foundation/cache/REQUIREMENTS.md#memory-cache)), each with the cache's name and, for requests, the outcome.
- **OBG-40** `game-api` and `game-worker` declare the duration metric of object storage calls ([OBJ-45 to OBJ-47](../../../../packages/foundation/object-storage/REQUIREMENTS.md#measurement)), with the operation and the outcome.

**Storage.** Constrained by [bounded vocabularies](../../../../docs/system/observability-and-operability.md#invariants).

- **OBG-8** Admitted metrics are stored in Prometheus, logs in Loki and spans in Tempo. Loki indexes logs only by service and deployment; trace and request ids are structured metadata, never index labels.
- **OBG-9** Each backend deletes data older than its retention.
- **OBG-10** The group's data lives in volumes of this checkout's Compose project; stopping or restarting the group keeps it.

**Grafana.** Constrained by [navigable operator view](../../../../docs/system/observability-and-operability.md#telemetry) and [honest observations](../../../../docs/system/observability-and-operability.md#invariants).

- **OBG-11** Every Grafana interface requires a login. There is no anonymous access and no sign-up. The administrator password is generated for this checkout at setup and kept in a file only its owner can read.
- **OBG-12** Grafana starts with the group's three data sources and its dashboards provisioned and not editable in the interface, and downloads nothing at startup (inspection: plugin preinstall and update checks are off).
- **OBG-13** From a log record that carries a trace id, Grafana opens that trace.
- **OBG-14** The Overview dashboard shows whether runtime data is fresh, whether each backend is up, the API's request rate, server errors and latency by route, and the Worker's Activity durations, failures and business outcomes.
- **OBG-31** The Overview dashboard shows the Web's request rate, server errors and latency by route template, and its Core Web Vitals at the 75th percentile by route template.
- **OBG-15** The Node runtime dashboard shows, per process, event loop utilization, heap use, database pool connections, limits and waiting callers, and query rate and latency.
- **OBG-16** The Telemetry dashboard shows, per signal (logs, metrics and spans), how much the Collector received, dropped and exported.
- **OBG-17** Every dashboard query runs without error against the group, and a series with no data shows as no data, never as zero.
- **OBG-32** The Overview dashboard shows, for each Worker role and source, the units in flight against the cap, the units ended by outcome including dead-lettered ones, their duration and wait before starting, and the drain duration and units stopped at the end of a drain ([WRK-13, WRK-39, WRK-40](../../../../apps/worker/REQUIREMENTS.md#required-behavior)). (not built: the panels exist, but have not been shown with a running Worker's data)

**Operation.** Constrained by [operator control](../../../../docs/system/observability-and-operability.md#operator-control) and the [infrastructure lifecycle](../../../../docs/system/observability-and-operability.md#infrastructure-lifecycle).

- **OBG-18** `setup <otlp-port> <grafana-port>` writes this checkout's ports and Grafana credential to private files and changes nothing in Docker. If either file exists, or the two ports are equal or collide with a port this checkout already uses, it refuses and writes nothing.
- **OBG-19** The group belongs to this checkout when its Compose project has this checkout's project name and every container of that project was created from this checkout's directory. Every command refuses a project of that name created elsewhere and never stops, removes, adopts or changes it.
- **OBG-20** `up` creates the group, or starts this checkout's existing group, and succeeds only when Grafana, each of its three data sources and the Collector answer as ready. If one does not within the start bound, `up` names it and leaves the group in place.
- **OBG-21** If Docker's free disk is below the activation threshold, `up` refuses before it creates or starts anything ([telemetry cannot exhaust resources](../../../../docs/system/performance-and-capacity.md#invariants)). (not built)
- **OBG-22** `ps` and `logs` only read. `stop` stops the members and keeps their data. `restart` restarts every member, and the restarted group uses the configuration and dashboard files currently in the checkout.
- **OBG-23** No command removes a container or volume, prunes, or pulls an image. (inspection)

**Query.** Constrained by [navigable operator view](../../../../docs/system/observability-and-operability.md#telemetry); for a developer or coding agent that reads no Grafana credential.

- **OBG-38** `query <logs|traces|trace|metrics> <expression>` reads this checkout's running group from inside it and prints the backend's JSON answer: for `logs` a LogQL query over the last 24 hours, newest first, at most 200 lines; for `traces` a TraceQL search over the last 24 hours, at most 50 traces; for `trace` the trace with that 32-hex-digit id; for `metrics` a PromQL instant query. An answer over 2 MB is refused with a request to narrow the query, never cut, and a query the backend rejects as malformed is reported as such. It only reads, uses no credential and publishes no port (OBG-1). Another kind, an empty expression, a malformed trace id or extra arguments are refused before any Docker call, and a group created elsewhere is refused (OBG-19).

**Activation.** Constrained by [optional activation](../../../../docs/system/observability-and-operability.md#telemetry).

- **OBG-24** When this checkout's group is running, `pnpm dev` starts the API, Web and Worker with export enabled to its OTLP port and the deployment `development`. Otherwise it starts them with export off and prints one line saying so; neither case stops an application from starting.
- **OBG-25** The applications receive only the telemetry configuration: never a Grafana credential.

**Release instance.** Constrained by [release observability](../../../kubernetes/platform/observability/REQUIREMENTS.md): telemetry of the Kind environment is kept outside its cluster.

- **OBG-33** A second instance of the group, the release instance, runs from the same Compose file, configuration and dashboards under its own project name and volumes, and is the telemetry backend of the Kind environment (OBR-3). (inspection) (not built)
- **OBG-34** The release instance admits the same producers and vocabularies as the development instance, with the deployment `release` in place of `development` (OBG-3). (demonstration) (not built)
- **OBG-35** The release instance accepts OTLP only from the Kind cluster's Docker network and publishes only Grafana, on `127.0.0.1`; while the Kind cluster does not exist, it receives nothing. (demonstration) (not built)
- **OBG-36** Deleting the Kind cluster leaves the release instance and its data unchanged. (demonstration) (not built)

## Invariants

- **OBG-26** An unhealthy, stopped or absent backend never stops the Collector from accepting signals, and never affects the applications ([telemetry never changes an outcome](../../../../docs/system/observability-and-operability.md#invariants)).

## Bounds

- **OBG-27** **Limit:** every member runs under a memory ceiling, and the Collector refuses new data when it reaches its own memory limit (inspection: `memory_limiter`).
- **OBG-28** **Objective:** the group's steady memory is at most 1.25 GiB in total, sampled while the applications run ordinary local traffic. (demonstration) (not built: never measured)
- **Policy:** memory ceilings: `deploy.resources.limits` in [`compose.observability.yaml`](../../../../compose.observability.yaml); Collector memory limit, export queues and timeouts: [`collector.yaml`](collector.yaml); retention: Prometheus flags in the Compose file, [`loki.yaml`](loki.yaml) and [`tempo.yaml`](tempo.yaml); start bound: [`infra/development/observability-group.ts`](../../../development/observability-group.ts); the free-disk threshold of OBG-21 is not built.

## Best effort

- **OBG-29** The Collector exports to each backend through a bounded queue with bounded retries; when the queue is full or the retries end, the data is dropped and counted. Nothing is persisted for redelivery ([best effort](../../../../docs/system/observability-and-operability.md#best-effort)).

## Not required

- Bounding the values producers send (routes, codes, outcomes, counts): each producer's requirements.
- Transport encryption or client authentication on loopback, and isolation from other users of the same machine ([security boundaries](../../../../docs/system/security-boundaries.md#development-and-release-separation)).
- Monitoring Grafana's own internals, alerting, and quotas on volume size (retention bounds the data).
- Recreating, resetting or deleting the group or its data: done with Docker directly, by the developer.
- Lossless telemetry, durable queues or exact totals.
