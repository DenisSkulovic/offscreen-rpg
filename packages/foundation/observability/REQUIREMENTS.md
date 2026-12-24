# Observability requirements

Component requirements of `@offscreen/observability`, ID prefix `OBS`. **Owns:** each Node process's local structured logger, its one OpenTelemetry SDK (log, runtime metric, database metric and admitted span export), the database pool metrics, and a separate metadata tracer that exports caller-declared, content-free spans. **Does not own:** what each application logs, measures and traces (its own requirements), what the Collector admits and the backends keep ([development Grafana group](../../../infra/platform/observability/dev/REQUIREMENTS.md)), the Storyteller's trace vocabulary ([Story Play](../../domain/story-play/REQUIREMENTS.md)), or the platform-wide telemetry guarantees ([observability and operability](../../../docs/system/observability-and-operability.md)). The source map and known gaps are in the [README](README.md).

## Purpose

Give every Node application process one way to write local structured logs and, when enabled, to export its logs, runtime metrics, database diagnostics and admitted spans over OTLP, without telemetry ever changing what the application does ([telemetry](../../../docs/system/observability-and-operability.md#telemetry)). Consumers: `apps/api`, `apps/web`, `apps/worker`.

## Required behavior

**Local logs.** Constrained by [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants).

- **OBS-1** `createLogger({ serviceName, level })` returns a logger that writes each record at or above `level` as one JSON object per line to stdout, with the fields `service` (the service name), `level` (the level's name), `time` (ISO 8601) and `msg`, plus the record's own fields. Records below `level` are not written.
- **OBS-2** If stdout has failed, is waiting to drain, or the line would take unsent stdout data past the stdout bound, the line is dropped. Logging never throws and never waits for stdout.

**Configuration.** The interface specification is the variable schema in [`src/telemetry/telemetry-config.schema.ts`](src/telemetry/telemetry-config.schema.ts).

- **OBS-3** `readTelemetryConfig(env)` returns the log level from `LOG_LEVEL` (default `info`), export enabled only when `OTEL_SDK_DISABLED` is `false`, the endpoint from `OTEL_EXPORTER_OTLP_ENDPOINT` and the deployment name from `DEPLOYMENT_ENVIRONMENT`. It reads only the `env` it is given.
- **OBS-4** If a variable is invalid, `readTelemetryConfig` throws an `InvalidTelemetryConfigError` whose `variables` field lists the invalid variables' names and whose message names them. The error contains none of their values.
- **OBS-5** Every Node application reads its telemetry configuration through `readTelemetryConfig`. (inspection)

**Process telemetry.** Constrained by [optional activation](../../../docs/system/observability-and-operability.md#telemetry) and [explicit identity](../../../docs/system/observability-and-operability.md#invariants).

- **OBS-6** Unless `enabled` is `true`, `startTelemetry` starts nothing: no exporter, instrumentation, global provider or connection.
- **OBS-7** If telemetry is enabled with a missing endpoint, an endpoint that is not an `http` or `https` URL, or a sample ratio outside 0 to 1, `startTelemetry` throws an error that names the fault and contains none of the values, and starts nothing.
- **OBS-8** Enabled, the process exports over OTLP/gRPC to the endpoint: the records written through `createLogger` after the start, each carrying the trace and span id when written inside an active span, and the Node runtime metrics (event loop, heap and garbage collection) at every metric interval.
- **OBS-9** Every exported signal carries exactly these resource attributes: `service.name` (the given service name), `service.instance.id` (a new random UUID at each start) and, when given, `deployment.environment.name`. No host, process, container or environment attribute is detected or added.
- **OBS-10** Spans are exported only with `traces: true`. Without it no tracer provider is registered and no span leaves the process.
- **OBS-11** With `admitSpan`, a finished span is exported only if `admitSpan` returns `true` for it; a span it rejects or throws on is dropped before the export queue.
- **OBS-34** With `spanAttributes`, every exported span keeps only the listed attribute keys, and is exported without its events, links or status description, so no attribute, recorded exception or status message an instrumentation adds leaves the process. Span names are exported as they are, and a reduced span keeps its trace and its parent span identity.
- **OBS-35** With traces and `fetch: true`, each request the process makes through `fetch` is one client span named by its method, a child of the span active when the request was made, and the request carries that span's W3C trace context. It records no metric of its own.
- **OBS-12** With traces on, the fraction `sampleRatio` of new traces is recorded; without a ratio, every trace is.
- **OBS-13** If enabled telemetry cannot start for a reason other than its configuration, `startTelemetry` returns with export off, writes one fixed line naming no value to stderr, and does not throw.
- **OBS-14** `shutdown()` flushes what is queued, returns the same promise on every call, never rejects, and resolves within the shutdown bound whatever the state of the endpoint.

**Database diagnostics.** Constrained by [useful diagnostic coverage](../../../docs/system/observability-and-operability.md#telemetry).

- **OBS-15** With `postgres: true`, every statement a `pg` client in the process runs is recorded in the `db.client.operation.duration` histogram, in seconds, with `db.system.name` as its only attribute. No `pg` span is created, and no statement text, parameter or connection detail is recorded.
- **OBS-16** A failed statement is recorded with its `error.type`, so failures are counted separately from successes. (not built)
- **OBS-17** A connection that is refused or never acquired is counted. (not built)
- **OBS-18** `withPoolMetrics(database, name)` returns the same database, and while it is open the process reports its `pg` pool at every metric export as `db.client.connection.count` by `state` (`idle` or `used`, counting connections still opening as used), `db.client.connection.limit` and `db.client.connection.pending_requests`, each labelled with `db.client.connection.pool.name`. It runs no SQL.
- **OBS-19** A pool count that is missing or not a non-negative integer is left out, never reported as zero.
- **OBS-20** `close()` of the returned database stops the pool reporting and then closes the pool as the original `close` does.
- **OBS-21** With telemetry off, or when reading or reporting the pool fails, the database behaves exactly as without `withPoolMetrics`.

**Metadata tracer.** Constrained by [Storyteller attempts are observable in development](../../../docs/system/observability-and-operability.md#telemetry). The interface specification is the vocabulary and record types in [`src/agent-tracing/agent-tracing.types.ts`](src/agent-tracing/agent-tracing.types.ts).

- **OBS-22** `startAgentTracing({ endpoint, apiKey, serviceName, projectName, vocabulary, onDiagnostic })` returns a tracer when both an endpoint and a key are given, and `undefined`, without a diagnostic, when neither is.
- **OBS-23** If only one of endpoint and key is given, the endpoint is not an `http` URL on a loopback address or an `https` URL, either carries credentials or is malformed, or the process environment sets OTLP exporter headers, `startAgentTracing` reports `agent_tracing_config_invalid` and returns `undefined`. No diagnostic contains a configured value.
- **OBS-24** The tracer is independent of the process SDK: it is never registered as the global provider and changes nothing about process telemetry.
- **OBS-25** `record({ name, startedAtMs, endedAtMs, failed, attributes })` exports one span, over OTLP/HTTP with the key as a bearer token, carrying the resource `service.name` and `openinference.project.name`, the span's OpenInference kind from the vocabulary, its times, its attributes and, when `failed`, an error status with no message.
- **OBS-26** A vocabulary declares each span name with its attributes, and each attribute's value as one of a closed set of strings, a bounded integer, a UUID or a decimal string. A record whose name is not declared, or with any attribute that is not declared for its name or whose value its declaration does not accept, is dropped whole: nothing of it is exported.
- **OBS-27** The first dropped record reports `agent_tracing_span_rejected` once. `record` never throws, also after shutdown.
- **OBS-28** `shutdown()` returns the same promise on every call, never rejects and resolves within the shutdown bound; a failed export at shutdown reports `agent_tracing_shutdown_failed`.

**Public surface.** Each entry of the package's export map exports exactly the runtime names below and nothing else.

- **OBS-36** `@offscreen/observability` exports `createLogger` and `createStdoutDestination`.
- **OBS-37** `@offscreen/observability/config` exports `readTelemetryConfig` and `InvalidTelemetryConfigError`.
- **OBS-38** `@offscreen/observability/startup` exports `startTelemetry`.
- **OBS-39** `@offscreen/observability/pool-metrics` exports `withPoolMetrics`.
- **OBS-40** `@offscreen/observability/agent-tracing` exports `startAgentTracing`.

## Services

This package has no service, because it only connects a process to stdout and to OpenTelemetry: clients, rules and their wiring, with no operation of its own to orchestrate.

## Files

Paths are relative to `src/`.

| Folder           | Holds                                                                          | May import from |
| ---------------- | ------------------------------------------------------------------------------ | --------------- |
| `./`             | The package root export                                                        | `logging/`      |
| `logging/`       | The local structured logger                                                    | none            |
| `telemetry/`     | The one OpenTelemetry SDK of a process, the `./config` and `./startup` exports | `shutdown/`     |
| `pool-metrics/`  | The database pool metrics, the `./pool-metrics` export                         | none            |
| `agent-tracing/` | The metadata tracer, the `./agent-tracing` export                              | `shutdown/`     |
| `shutdown/`      | The bound of a telemetry shutdown, shared by both providers                    | none            |

| File                                        | Its job                                                                                                                                                                                                                   | Must not hold                                                                                                              |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`                                  | The `.` export (OBS-36)                                                                                                                                                                                                   | Behavior: `logging/`                                                                                                       |
| `logging/logger.module.ts`                  | `createLogger` and `createStdoutDestination` (OBS-1)                                                                                                                                                                      | Dropping lines: `logging/stdout-destination.client.ts`                                                                     |
| `logging/stdout-destination.client.ts`      | `StdoutDestination`: writing to stdout or dropping the line (OBS-2, OBS-32)                                                                                                                                               | The record's shape: `logging/logger.module.ts`                                                                             |
| `telemetry/telemetry.module.ts`             | `startTelemetry`: builds and starts the SDK client for accepted options, or a telemetry that does nothing; registered before what it patches loads (OBS-6)                                                                | Deciding: `telemetry/telemetry-options.rules.ts`; any import of Pino, `pg` or a framework, which must load after the start |
| `telemetry/telemetry-config.schema.ts`      | The variables `readTelemetryConfig` accepts                                                                                                                                                                               | Reading them: `telemetry/telemetry-config.rules.ts`                                                                        |
| `telemetry/telemetry-config.errors.ts`      | `InvalidTelemetryConfigError`: the names of the invalid variables (OBS-4)                                                                                                                                                 | Finding them: `telemetry/telemetry-config.rules.ts`                                                                        |
| `telemetry/telemetry-config.rules.ts`       | `readTelemetryConfig`, the `./config` export (OBS-3, OBS-4)                                                                                                                                                               | Starting anything: `telemetry/telemetry.module.ts`                                                                         |
| `telemetry/telemetry-options.rules.ts`      | Whether telemetry is off, refused or started, and the endpoint origin and sample ratio it starts with (OBS-6, OBS-7, OBS-12)                                                                                              | Reading the environment: `telemetry/telemetry-config.rules.ts`                                                             |
| `telemetry/telemetry.types.ts`              | `TelemetryOptions`, `Telemetry` and the export batch bounds                                                                                                                                                               | Behavior: the files beside it                                                                                              |
| `telemetry/node-sdk.client.ts`              | `NodeSdkClient`: the native `NodeSDK` with its exporters, instrumentations, resource and import hook, its start in order, its fallback to export off and its one bounded stop (OBS-8 to OBS-10, OBS-12 to OBS-14, OBS-35) | Which span is exported: `telemetry/span-export.client.ts`                                                                  |
| `telemetry/span-export.client.ts`           | `SpanExportClient`, the span processor: admitted spans into the batch queue (OBS-11, OBS-31)                                                                                                                              | Removing attributes: `telemetry/span.mapper.ts`                                                                            |
| `telemetry/span.mapper.ts`                  | A span reduced to the listed attribute keys (OBS-34)                                                                                                                                                                      | Deciding admission: `telemetry/span-export.client.ts`                                                                      |
| `telemetry/postgres-metrics.client.ts`      | `PostgresMetricsClient`: the `pg` instrumentation reduced to one histogram and no spans (OBS-15)                                                                                                                          | The pool's counts: `pool-metrics/pool-report.client.ts`                                                                    |
| `pool-metrics/pool-metrics.module.ts`       | `withPoolMetrics`: the same database with its report stopped on close (OBS-18, OBS-20, OBS-21)                                                                                                                            | Reading counts: `pool-metrics/pool-report.client.ts`                                                                       |
| `pool-metrics/pool-report.client.ts`        | The observed instruments that read one pool at each export, and their removal (OBS-19)                                                                                                                                    | Anything of the database besides its pool counts                                                                           |
| `agent-tracing/agent-tracing.module.ts`     | `startAgentTracing`: the tracer with its private provider and batch bounds, or none with its diagnostic (OBS-22, OBS-24, OBS-25)                                                                                          | Deciding: `agent-tracing/agent-tracing.rules.ts`; recording: `agent-tracing/agent-tracer.client.ts`                        |
| `agent-tracing/agent-tracer.client.ts`      | `AgentTracer`: one span per admitted record, the first refusal and the shutdown report (OBS-25, OBS-27, OBS-28)                                                                                                           | What the vocabulary admits: `agent-tracing/vocabulary.rules.ts`                                                            |
| `agent-tracing/observed-exporter.client.ts` | The exporter that remembers a failed export                                                                                                                                                                               | Reporting it: `agent-tracing/agent-tracer.client.ts`                                                                       |
| `agent-tracing/agent-tracing.rules.ts`      | Whether tracing is off, refused with its diagnostic or started, from the endpoint, key and ambient headers (OBS-22, OBS-23)                                                                                               | Records: `agent-tracing/vocabulary.rules.ts`                                                                               |
| `agent-tracing/vocabulary.rules.ts`         | The attributes of a record the vocabulary admits, or none (OBS-26, OBS-30)                                                                                                                                                | Spans and providers: `agent-tracing/agent-tracer.client.ts`                                                                |
| `agent-tracing/agent-tracing.types.ts`      | The vocabulary, record, option and diagnostic types                                                                                                                                                                       | Behavior: the files beside it                                                                                              |
| `shutdown/bounded-shutdown.state.ts`        | One stop, settled within the shutdown bound (OBS-14, OBS-28)                                                                                                                                                              | What is stopped: its callers                                                                                               |

## Invariants

- **OBS-29** Export failure, an unreachable or failing endpoint and queue overflow never throw into, block or change the caller; they lose telemetry only ([telemetry never changes an outcome](../../../docs/system/observability-and-operability.md#invariants)).
- **OBS-30** The metadata tracer cannot carry free text: span names, attribute keys and string values come only from the vocabulary its caller declared. (inspection)

## Bounds

- **OBS-31** **Limit:** every queue that holds telemetry in the process has a fixed capacity and every export attempt a timeout; at capacity, new items are dropped.
- **OBS-32** **Limit:** at most the stdout bound of unsent log data is held; further lines are dropped (OBS-2).
- **Policy:** process SDK queue, batch and export timeout, and metric interval: `BATCH` in [`src/telemetry/telemetry.types.ts`](src/telemetry/telemetry.types.ts) and `METRIC_INTERVAL_MS` in [`src/telemetry/node-sdk.client.ts`](src/telemetry/node-sdk.client.ts); metadata tracer batching: `BATCH` in [`src/agent-tracing/agent-tracing.module.ts`](src/agent-tracing/agent-tracing.module.ts); the stdout bound: `MAX_PENDING_BYTES` in [`src/logging/stdout-destination.client.ts`](src/logging/stdout-destination.client.ts); the shutdown bound: `SHUTDOWN_TIMEOUT_MS` in [`src/shutdown/bounded-shutdown.state.ts`](src/shutdown/bounded-shutdown.state.ts).

> **Needs clarification:** telemetry's overhead on the application (CPU, memory, latency) has no quantitative objective. Owner's decision.

## Best effort

- **OBS-33** Each signal is exported at most once through its bounded queue: overflow, timeout and outage lose it. There is no retry, persistence, flush guarantee or delivery claim, and loss never obstructs the application ([best effort](../../../docs/system/observability-and-operability.md#best-effort)).

## Not required

- Deciding what is logged, measured or traced, and keeping content out of log fields: each application, under [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants).
- Admitting, rejecting or storing signals: the [development Grafana group](../../../infra/platform/observability/dev/REQUIREMENTS.md).
- The Storyteller's span names, outcomes and attribute vocabulary, and which Activity becomes which span: [Story Play](../../domain/story-play/REQUIREMENTS.md).
- Deciding in which deployment the metadata tracer runs, and supplying its endpoint and key: the Worker and the [development Phoenix service](../../../infra/development/README.md).
- Transport security to the endpoint: development runs on loopback ([security boundaries](../../../docs/system/security-boundaries.md#development-and-release-separation)).
- Content capture of any kind, and measuring export loss or trace coverage.
