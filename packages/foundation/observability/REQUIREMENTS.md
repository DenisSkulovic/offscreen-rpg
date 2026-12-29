# packages/foundation/observability requirements

- **ID prefix:** `OBS`
- **Kind:** server package
- **Owns:** each Node process's local structured logger, its one OpenTelemetry SDK, the database pool metrics and a separate tracer of caller-declared, content-free spans.
- **Does not own:** what each application logs, measures and traces (its own requirements), what the Collector admits and the backends keep ([development Grafana group](../../../infra/platform/observability/dev/REQUIREMENTS.md)), the trace vocabulary of an agent (whoever runs it, today [Story Play](../../domain/story-play/REQUIREMENTS.md)), and the platform-wide guarantees ([observability and operability](../../../docs/system/observability-and-operability.md)).

## Purpose

Give every Node application process one way to write local structured logs and, when enabled, to export its logs, runtime metrics, database diagnostics and admitted spans over OTLP, without telemetry ever changing what the application does ([telemetry](../../../docs/system/observability-and-operability.md#telemetry)). Consumers: `apps/api`, `apps/web`, `apps/worker`.

## Promises

- **OBS-P1** **Every process says what it does, in one form.** Each process writes its log lines in the same form to its own output, also when export is off or fails. Once export is on, it also sends those lines and the figures of its own health. Each names the process that it comes from, and a line written while a request is traced leads to that trace.
  For: [every application takes part](../../../docs/system/observability-and-operability.md#telemetry), [one writer per producer identity](../../../docs/system/observability-and-operability.md#invariants), [the API](../../../apps/api/REQUIREMENTS.md) (API-52), [the Worker](../../../apps/worker/REQUIREMENTS.md) (WRK-42).
- **OBS-P2** **Watching never gets in the way.** A receiver that is slow or gone, a full queue, a blocked output or a measurement that fails neither stops nor changes what a process does for people. Observing adds little to its start and its memory, and what waits to be sent has a limit. What does not fit or arrive is lost. A process that ends waits a few seconds at most to send the rest.
  For: [telemetry never changes an outcome](../../../docs/system/observability-and-operability.md#invariants), [telemetry cannot exhaust resources](../../../docs/system/performance-and-capacity.md#invariants), [the API](../../../apps/api/REQUIREMENTS.md) (API-58).
- **OBS-P3** **Off until it is switched on, and never half right.** Nothing is sent until the settings say so. A wrong setting is refused at the start, and the refusal says what is wrong without repeating the value. Only what the application hands over counts, which is not yet true of every setting that the library below knows.
  For: [optional activation](../../../docs/system/observability-and-operability.md#telemetry), [settings only from the process's own configuration](../../../docs/system/security-boundaries.md#secrets-and-credentials), [the release](../../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md) (WL-12).
- **OBS-P4** **Nothing private goes along by itself.** What this package adds of its own holds no words of a person, no database statement and no key. One exception is the address of a call, when an application records its calls without naming the details that may leave. Of an error given to the log, only its class and code are written, which is not built yet. An application can name the steps and the details that may leave in a trace, and then no other does. Any other text that an application writes into a log line, or allows in a trace, leaves as it is: keeping private words out of it is its own duty.
  For: [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials), [Web](../../../apps/web/REQUIREMENTS.md) (WEB-47), [the Worker](../../../apps/worker/REQUIREMENTS.md) (WRK-63).
- **OBS-P5** **An operator sees whether the database keeps up.** They see how long its work takes, how many connections are in use and how many callers wait for one. A figure that cannot be read is missing, never zero. That failures are shown too is not built yet.
  For: [useful diagnostic coverage](../../../docs/system/observability-and-operability.md#telemetry), [honest observations](../../../docs/system/observability-and-operability.md#invariants), [the API](../../../apps/api/REQUIREMENTS.md) (API-53), [the Worker](../../../apps/worker/REQUIREMENTS.md) (WRK-41).
- **OBS-P6** **One piece of work is one picture.** A developer who looks up a request sees its steps together and in order, also where one process called another. The same for work that outlives every process, such as a turn of an agent, is not built yet.
  For: [useful diagnostic coverage](../../../docs/system/observability-and-operability.md#telemetry), [Web](../../../apps/web/REQUIREMENTS.md) (WEB-41), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-253).
- **OBS-P7** **The steps of agents can be kept apart, without a word of what they work on.** A separate way out takes only steps and values that were declared beforehand, and drops anything else whole. A developer is told when it was set up wrongly or refused a step, and, once it stops, that something could not be sent. No process uses it yet.
  For: [Storyteller attempts are observable in development](../../../docs/system/observability-and-operability.md#telemetry), [a record with unrecognized content is dropped whole](../../../docs/system/observability-and-operability.md#invariants), [the decision for a separate tracer](../../../docs/decisions/0013-opentelemetry.md#decision), [the Worker](../../../apps/worker/REQUIREMENTS.md) (WRK-54).

## Interface

### Offers

| Name                          | Kind     | Statements                                                     |
| ----------------------------- | -------- | -------------------------------------------------------------- |
| `createLogger`                | function | OBS-1, OBS-2, OBS-36, OBS-41, OBS-56, OBS-61, OBS-65 to OBS-67 |
| `createStdoutDestination`     | function | OBS-2, OBS-36                                                  |
| `Logger`, `LoggerOptions`     | types    | OBS-1                                                          |
| `readTelemetryConfig`         | function | OBS-3, OBS-4, OBS-36, OBS-42                                   |
| `InvalidTelemetryConfigError` | class    | OBS-4, OBS-36, OBS-43                                          |
| `TelemetryConfig`             | type     | OBS-3                                                          |
| `startTelemetry`              | function | OBS-6 to OBS-15, OBS-36, OBS-57, OBS-60, OBS-62                |
| `Telemetry`                   | type     | OBS-14                                                         |
| `TelemetryOptions`            | type     | OBS-6 to OBS-12, OBS-34, OBS-35                                |
| `ReadableSpan`                | type     | OBS-11                                                         |
| `withPoolMetrics`             | function | OBS-18 to OBS-21, OBS-36, OBS-47, OBS-58                       |
| `PoolCounts`, `PoolName`      | types    | OBS-18                                                         |
| `startAgentTracing`           | function | OBS-22 to OBS-24, OBS-36                                       |
| `AgentTracing`                | type     | OBS-25 to OBS-28, OBS-50                                       |
| `StartAgentTracingOptions`    | type     | OBS-22, OBS-49                                                 |
| `createPlannedSpans`          | function | OBS-51 to OBS-55                                               |
| `PlannedSpanClient`           | type     | OBS-51 to OBS-54                                               |
| `PlannedSpan`                 | type     | OBS-51                                                         |
| `grpcReceiver`                | function | OBS-36, OBS-63, OBS-64                                         |

### Errors

| Error                           | Means                                                       | What changed               | Statements    |
| ------------------------------- | ----------------------------------------------------------- | -------------------------- | ------------- |
| `InvalidTelemetryConfigError`   | A telemetry variable is invalid                             | Nothing                    | OBS-4, OBS-43 |
| `Error`, from `startTelemetry`  | Enabled telemetry has an unacceptable endpoint or ratio     | Nothing is started         | OBS-7         |
| `agent_tracing_config_invalid`  | The tracer's endpoint, key or ambient headers are refused   | No tracer is started       | OBS-23        |
| `agent_tracing_span_rejected`   | A record was dropped, reported the first time only          | The record is not exported | OBS-27        |
| `agent_tracing_shutdown_failed` | The tracer's export failed or its stop did not end in bound | Queued spans may be lost   | OBS-28        |

### Configuration

| Setting                             | Required | Checked by            | Statements   |
| ----------------------------------- | -------- | --------------------- | ------------ |
| `LOG_LEVEL`                         | No       | `readTelemetryConfig` | OBS-3, OBS-4 |
| `OTEL_SDK_DISABLED`                 | No       | `readTelemetryConfig` | OBS-3, OBS-4 |
| `OTEL_EXPORTER_OTLP_ENDPOINT`       | No       | `readTelemetryConfig` | OBS-3, OBS-7 |
| `DEPLOYMENT_ENVIRONMENT`            | No       | `readTelemetryConfig` | OBS-3, OBS-9 |
| `OTEL_EXPORTER_OTLP_HEADERS`        | No       | `startAgentTracing`   | OBS-23       |
| `OTEL_EXPORTER_OTLP_TRACES_HEADERS` | No       | `startAgentTracing`   | OBS-23       |

## Required behavior

### Local logs

Constrained by [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants).

- **OBS-1** `createLogger({ serviceName, level })` returns a logger that writes each record at or above `level` as one JSON object per line to stdout, with the fields `service` (the service name), `level` (the level's name), `time` (ISO 8601) and `msg`, plus the record's own fields.
  Records below `level` are not written. (for OBS-P1)
- **OBS-2** Once stdout has failed, or while it takes no more, a line is dropped. (for OBS-P2)
- **OBS-41** Logging never waits for stdout, and a failure of stdout never throws into the caller. (for OBS-P2)
- **OBS-56** A log call never throws, whatever it is given.
  Without it, a mistake in a log line could end the request that it only describes. (for OBS-P2)
- **OBS-65** When something given to a log call cannot be written, the record is still written and holds a mark in its place.
  Without it, one bad field would take the whole line, and nobody would learn what was missing. (for OBS-P1, OBS-P2)
- **OBS-61** Of an error, a log record holds only the class and the code, wherever in a log call or in a child logger's fields the error stands.
  The one exception: a child logger's `req` and `res` are left to pino-http's serializers.
  Neither its message, its causes, its stack nor its other fields are written. (for OBS-P4)

### Configuration reading

The interface specification is the variable schema in [`src/telemetry/telemetry-config.schema.ts`](src/telemetry/telemetry-config.schema.ts).

- **OBS-3** `readTelemetryConfig(env)` returns the log level from `LOG_LEVEL` (default `info`), export enabled only when `OTEL_SDK_DISABLED` is `false`, the endpoint from `OTEL_EXPORTER_OTLP_ENDPOINT` and the deployment name from `DEPLOYMENT_ENVIRONMENT`. (for OBS-P3)
- **OBS-42** `readTelemetryConfig` reads only the `env` it is given.
  Without it, a setting could count that the application never handed over. (for OBS-P3)
- **OBS-4** If a variable is invalid, `readTelemetryConfig` throws an `InvalidTelemetryConfigError` whose `variables` field lists the invalid variables' names and whose message names them. (for OBS-P3)
- **OBS-43** An `InvalidTelemetryConfigError` contains none of the values of the variables. (for OBS-P4)

### Process telemetry

Constrained by [optional activation](../../../docs/system/observability-and-operability.md#telemetry) and [explicit identity](../../../docs/system/observability-and-operability.md#invariants).

- **OBS-6** Unless `enabled` is `true`, `startTelemetry` starts nothing: no exporter, instrumentation, global provider or connection. (for OBS-P3)
- **OBS-7** If telemetry is enabled with a missing endpoint, an endpoint that is not an `http` or `https` URL, or a `sampleRatio` outside 0 to 1, `startTelemetry` throws an error that names the fault and contains none of the values, and starts nothing. (for OBS-P3, OBS-P4)
- **OBS-8** Enabled, the process exports over OTLP/gRPC to the endpoint: the records written through `createLogger` after the start, each carrying the trace and span id when written inside an active span, and the Node runtime metrics (event loop, heap and garbage collection) at every metric interval. (for OBS-P1)
- **OBS-62** A module that a process imports as an ES module is prepared for instrumentation only if an instrumentation of this start names it.
  Without it, every module would be wrapped, and a process would start later and hold more memory. (for OBS-P2)
- **OBS-9** Every signal that `startTelemetry` exports carries exactly these resource attributes: `service.name` (the given service name), `service.instance.id` (a new random UUID at each start) and, when given, `deployment.environment.name`.
  No host, process, container or environment attribute is detected or added.
  Without it, the figures of two processes would run together, and names from the machine would go along. (for OBS-P1, OBS-P4)
- **OBS-10** Spans are exported only with `traces: true`.
  Where that is not given, no tracer provider is registered and no span leaves the process.
  Without this rule, an application that allows no traces would send some. (for OBS-P3, OBS-P4)
- **OBS-11** With `admitSpan`, a finished span is exported only if `admitSpan` returns `true` for it; a span it rejects or throws on is dropped before the export queue. (for OBS-P4)
- **OBS-34** With `spanAttributes`, every exported span keeps only the listed attribute keys, and is exported without its events, links or status description, so no attribute, recorded exception or status message an instrumentation adds leaves the process. (for OBS-P4)
- **OBS-44** A span reduced by `spanAttributes` keeps its name as it is, and its trace and its parent span identity.
  Without it, its step would stand in no trace, or could not be recognized there. (for OBS-P6)
- **OBS-35** With traces and `fetch: true`, each request the process makes through `fetch` is one client span named by its method, a child of the span active when the request was made, and the request carries that span's W3C trace context. (for OBS-P6)
- **OBS-45** A `fetch` client span records no metric of its own.
  That metric names the address that was called, and nobody could keep it back. (for OBS-P4)
- **OBS-12** With traces on, the fraction `sampleRatio` of new traces is recorded. (no reason found)
- **OBS-57** With traces on and no `sampleRatio`, every trace is recorded.
  Without it, a developer would look for a request that was never recorded. (for OBS-P6)
- **OBS-13** If enabled telemetry cannot start for a reason other than its configuration, `startTelemetry` returns with export off, writes one fixed line naming no value to stderr, and does not throw.
  Without the line, nobody would know why nothing arrives. (for OBS-P2)
- **OBS-14** `shutdown()` tries to send what is queued, returns the same promise on every call, never rejects, and resolves within the [shutdown bound](#bounds) whatever the state of the endpoint. (for OBS-P2)
- **OBS-60** Its options alone decide what `startTelemetry` does: no other telemetry setting of the process environment changes it. (not built)
  Without it, a setting that no application knows could cut traces apart or send a foreign header along. (for OBS-P3)

### Database diagnostics

Constrained by [useful diagnostic coverage](../../../docs/system/observability-and-operability.md#telemetry).

- **OBS-15** With `postgres: true`, every statement a `pg` client in the process runs is recorded in the `db.client.operation.duration` histogram, in seconds, with `db.system.name` and, for a failure, the error type of OBS-16, and no other attribute. (for OBS-P5)
- **OBS-46** With `postgres: true`, no `pg` span is created, and no statement text, parameter or connection detail is recorded. (for OBS-P4)
- **OBS-16** A failed statement is recorded with its `error.type`, so failures are counted separately from successes. (not built) (for OBS-P5)
- **OBS-17** A connection that is refused or never acquired is counted. (not built) (for OBS-P5)
- **OBS-18** `withPoolMetrics(database, name)` returns the same database, and while it is open the process reports its `pg` pool at every metric export as `db.client.connection.count` by `state` (`idle` or `used`, counting connections still opening as used), `db.client.connection.limit` and `db.client.connection.pending_requests`, each labelled with `db.client.connection.pool.name`. (for OBS-P5)
- **OBS-47** Reporting a pool runs no SQL.
  Without it, watching a full pool would need one of its connections. (for OBS-P2)
- **OBS-19** A pool count that is missing or not a non-negative integer is left out, never reported as zero. (for OBS-P5)
- **OBS-20** `close()` of the returned database stops reading the pool, and then closes it and answers as the original `close` does.
  Without it, connections would stay open and the process would not end. (for OBS-P2)
- **OBS-58** Once the pool is closed, its counts are no longer exported. (not built)
  Without it, its last counts would pass for the present ones. (for OBS-P5)
- **OBS-21** With telemetry off, or when reading or reporting the pool fails, the database behaves exactly as without `withPoolMetrics`. (for OBS-P2)

### Metadata tracer

Constrained by [Storyteller attempts are observable in development](../../../docs/system/observability-and-operability.md#telemetry). The interface specification is the vocabulary and record types in [`src/agent-tracing/agent-tracing.types.ts`](src/agent-tracing/agent-tracing.types.ts).

- **OBS-22** `startAgentTracing({ endpoint, apiKey, serviceName, projectName, vocabulary, onDiagnostic })` returns a tracer when both an endpoint and a key are given, and `undefined`, without a diagnostic, when neither is. (for OBS-P3, OBS-P7)
- **OBS-23** If only one of endpoint and key is given, the endpoint is not an `http` URL on a loopback address or an `https` URL, either carries credentials or is malformed, or the process environment sets OTLP exporter headers, `startAgentTracing` reports `agent_tracing_config_invalid` and returns `undefined`.
  Without it, the key could cross a network in the open. (for OBS-P4, OBS-P7)
- **OBS-48** No diagnostic of the metadata tracer contains a configured value. (for OBS-P4)
- **OBS-24** The tracer is independent of the process SDK: it is never registered as the global provider and changes nothing about process telemetry.
  Without it, the steps of the whole process would go where only those of agents belong. (for OBS-P4, OBS-P7)
- **OBS-25** `record({ name, startedAtMs, endedAtMs, failed, attributes })` exports one span, over OTLP/HTTP with the key as a bearer token, carrying the resource `service.name` and `openinference.project.name`, the span's OpenInference kind from the vocabulary, its times, its attributes and, when `failed`, an error status with no message. (for OBS-P7)
- **OBS-26** A record is dropped whole when its vocabulary does not declare its name or one of its attributes, or does not accept a value, or when a time is not finite or it ends before it starts.
  Were only a part dropped, an incomplete step would pass for a whole one. (for OBS-P4, OBS-P7)
- **OBS-49** A vocabulary declares each span name with its attributes, and each attribute's value as one of a closed set of strings, a bounded integer, a UUID or a decimal string, and as nothing else.
  Without it, a value could be free text, and so the words that an agent was given or wrote. (for OBS-P4, OBS-P7)
- **OBS-27** The first dropped record reports `agent_tracing_span_rejected` once.
  Without it, a developer would miss a step and not learn that it was refused. (for OBS-P7)
- **OBS-50** `record` never throws, also after shutdown. (for OBS-P2)
- **OBS-28** `shutdown()` returns the same promise on every call, never rejects and resolves within the [shutdown bound](#bounds); an export that failed, or a stop that did not end within that bound, reports `agent_tracing_shutdown_failed`. (for OBS-P2, OBS-P7)

### Planned spans

For work that no single process lives as long as, such as a turn of an agent (today [Story Play](../../domain/story-play/REQUIREMENTS.md#attempt-telemetry), SP-253).

- **OBS-51** `plan(key)` answers, as plain JSON data, the trace, the parent, the start and the number of a span that is not written yet; the number follows from the key alone.
  Without it, no later process could name that span as a parent. (for OBS-P6)
- **OBS-52** Spans made while work runs under a planned span are its children, in whichever process that work runs. (for OBS-P6)
- **OBS-53** A planned span is written once its end is known, under its planned number, with its planned start, its real end, its attributes and an error status when it failed. (for OBS-P6)
- **OBS-54** A planned span is recorded, reduced and exported as every other span of the process (OBS-10 to OBS-12, OBS-34, OBS-57).
  Without it, it could carry an attribute that nobody admitted. (for OBS-P4, OBS-P6)

### The test collector

`grpcReceiver()` of `./testing` stands in for the collector in the tests of this package, the API and the Worker, under the [testing standard](../../../.agents/rules/testing.md#stubs). This package's own tests also use an OTLP/HTTP one.

- **OBS-63** A test collector listens on loopback, accepts every export and gives back what arrived, the OTLP/gRPC one as the text of each signal apart.
  Without it, a test could pass though nothing, or the wrong signal, arrived. (for OBS-P1)
- **OBS-64** `close()` of a test collector also ends the connections that are still open.
  Without it, a test whose sender still holds a connection would not end. (for OBS-P1)

### Public surface

The entries are those of the export map in [`package.json`](package.json).

- **OBS-36** The entries export at runtime: `.` `createLogger` and `createStdoutDestination`; `./config` `readTelemetryConfig` and `InvalidTelemetryConfigError`; `./startup` `startTelemetry`; `./pool-metrics` `withPoolMetrics`; `./agent-tracing` `startAgentTracing`; `./testing` `grpcReceiver`; and nothing else.
  Settings and start stand apart from the logger: loaded together, the logger would come before the start, and its lines would not be exported. (for OBS-P1, OBS-P3)
- **OBS-55** `@offscreen/observability/planned-span` exports `createPlannedSpans`.
  Without it, no application could have such a span. (for OBS-P6)

## Services

None: the package only connects a process to stdout and to OpenTelemetry with clients, rules and their wiring; it has no operation of several steps.

## Files

| Folder           | Holds                                                                          | May import from       |
| ---------------- | ------------------------------------------------------------------------------ | --------------------- |
| `./`             | The package root export                                                        | `logging/`            |
| `logging/`       | The local structured logger                                                    | none                  |
| `telemetry/`     | The one OpenTelemetry SDK of a process, the `./config` and `./startup` exports | `shutdown/`, `spans/` |
| `pool-metrics/`  | The database pool metrics, the `./pool-metrics` export                         | none                  |
| `agent-tracing/` | The metadata tracer, the `./agent-tracing` export                              | `shutdown/`           |
| `spans/`         | Spans that are written later than they began, the `./planned-span` export      | none                  |
| `shutdown/`      | The bound of a telemetry shutdown, shared by both providers                    | none                  |
| `testing/`       | The collector that tests export to, the `./testing` export                     | none                  |

| File                                        | Its job                                                                                                                                                                                   | Must not hold                                                                                       |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `index.ts`                                  | The `.` export (OBS-36)                                                                                                                                                                   | Behavior: `logging/`                                                                                |
| `logging/logger.module.ts`                  | `createLogger` and `createStdoutDestination` (OBS-1, OBS-56)                                                                                                                              | Dropping lines, or what of a value is written                                                       |
| `logging/record.rules.ts`                   | What of a log call's arguments is written: marks, the summary of an error and the cuts (OBS-56, OBS-61, OBS-65 to OBS-67)                                                                 | Pino and the destination: `logging/logger.module.ts`                                                |
| `logging/stdout-destination.client.ts`      | `StdoutDestination`: writing to stdout or dropping the line (OBS-2, OBS-32, OBS-41)                                                                                                       | The record's shape: `logging/logger.module.ts`                                                      |
| `telemetry/telemetry.module.ts`             | `startTelemetry`: starts the SDK client for accepted options, or a telemetry that does nothing; registered before what it patches loads (OBS-6)                                           | Deciding (the options rules); importing Pino, `pg` or a framework                                   |
| `telemetry/telemetry-config.schema.ts`      | The variables `readTelemetryConfig` accepts                                                                                                                                               | Reading them: `telemetry/telemetry-config.rules.ts`                                                 |
| `telemetry/telemetry-config.errors.ts`      | `InvalidTelemetryConfigError`: the names of the invalid variables (OBS-4)                                                                                                                 | Finding them: `telemetry/telemetry-config.rules.ts`                                                 |
| `telemetry/telemetry-config.rules.ts`       | `readTelemetryConfig`, the `./config` export (OBS-3, OBS-4, OBS-42, OBS-43)                                                                                                               | Starting anything: `telemetry/telemetry.module.ts`                                                  |
| `telemetry/telemetry-options.rules.ts`      | Whether telemetry is off, refused or started, and the endpoint origin and sample ratio it starts with (OBS-6, OBS-7, OBS-12, OBS-57)                                                      | Reading the environment: `telemetry/telemetry-config.rules.ts`                                      |
| `telemetry/telemetry.types.ts`              | `TelemetryOptions`, `Telemetry` and the export batch bounds                                                                                                                               | Behavior: the files beside it                                                                       |
| `telemetry/node-sdk.client.ts`              | `NodeSdkClient`: the native `NodeSDK`, its exporters, instrumentations, resource, import hook, start and bounded stop (OBS-8 to OBS-10, OBS-12 to OBS-14, OBS-35, OBS-45, OBS-60, OBS-62) | Which span is exported: `telemetry/span-export.client.ts`                                           |
| `telemetry/span-export.client.ts`           | `SpanExportClient`, the span processor: admitted spans into the batch queue (OBS-11, OBS-31)                                                                                              | Removing attributes: `telemetry/span.mapper.ts`                                                     |
| `telemetry/span.mapper.ts`                  | A span reduced to the listed attribute keys (OBS-34, OBS-44)                                                                                                                              | Deciding admission: `telemetry/span-export.client.ts`                                               |
| `telemetry/postgres-metrics.client.ts`      | `PostgresMetricsClient`: the `pg` instrumentation reduced to one histogram and no spans (OBS-15, OBS-46)                                                                                  | The pool's counts: `pool-metrics/pool-report.client.ts`                                             |
| `pool-metrics/pool-metrics.module.ts`       | `withPoolMetrics`: the same database with its report stopped on close (OBS-18, OBS-20, OBS-21)                                                                                            | Reading counts: `pool-metrics/pool-report.client.ts`                                                |
| `pool-metrics/pool-report.client.ts`        | The observed instruments that read one pool at each export, and their removal (OBS-19, OBS-47, OBS-58)                                                                                    | Anything of the database besides its pool counts                                                    |
| `agent-tracing/agent-tracing.module.ts`     | `startAgentTracing`: the tracer with its private provider and batch bounds, or none with its diagnostic (OBS-22, OBS-24, OBS-25)                                                          | Deciding: `agent-tracing/agent-tracing.rules.ts`; recording: `agent-tracing/agent-tracer.client.ts` |
| `agent-tracing/agent-tracer.client.ts`      | `AgentTracer`: one span per admitted record, the first refusal and the shutdown report (OBS-25, OBS-27, OBS-28, OBS-50)                                                                   | What the vocabulary admits: `agent-tracing/vocabulary.rules.ts`                                     |
| `agent-tracing/observed-exporter.client.ts` | The exporter that remembers a failed export                                                                                                                                               | Reporting it: `agent-tracing/agent-tracer.client.ts`                                                |
| `agent-tracing/agent-tracing.rules.ts`      | Whether tracing is off, refused with its diagnostic or started, from the endpoint, key and ambient headers (OBS-22, OBS-23, OBS-48)                                                       | Records: `agent-tracing/vocabulary.rules.ts`                                                        |
| `agent-tracing/vocabulary.rules.ts`         | The attributes of a record the vocabulary admits, or none (OBS-26, OBS-49)                                                                                                                | Spans and providers: `agent-tracing/agent-tracer.client.ts`                                         |
| `agent-tracing/agent-tracing.types.ts`      | The vocabulary, record, option and diagnostic types                                                                                                                                       | Behavior: the files beside it                                                                       |
| `spans/planned-span.module.ts`              | `createPlannedSpans`, the `./planned-span` export (OBS-55)                                                                                                                                | Anything a span does: `spans/planned-span.client.ts`                                                |
| `spans/planned-span.client.ts`              | `PlannedSpanClient`: plans a span, runs work under it and writes it at its end (OBS-51 to OBS-54)                                                                                         | Starting the SDK: `telemetry/node-sdk.client.ts`                                                    |
| `spans/planned-span-ids.client.ts`          | `PlannedSpanIds`: the SDK's id generator, with random numbers, or those of the planned span that is being written (OBS-53)                                                                | Planning and writing a span: `spans/planned-span.client.ts`                                         |
| `shutdown/bounded-shutdown.state.ts`        | One stop, settled within the shutdown bound (OBS-14, OBS-28)                                                                                                                              | What is stopped: its callers                                                                        |
| `testing/index.ts`                          | The `./testing` export (OBS-36)                                                                                                                                                           | Behavior: the file beside it                                                                        |
| `testing/otlp-receiver.client.ts`           | `OtlpReceiverClient`: OTLP/gRPC and OTLP/HTTP receivers on loopback that keep what arrives (OBS-63, OBS-64)                                                                               | Anything that a running process loads                                                               |
| `testing/otlp-receiver.module.ts`           | `grpcReceiver` (OBS-36), and what only this package's tests use beside it                                                                                                                 | Receiving: `testing/otlp-receiver.client.ts`                                                        |

## Owned data

None: nothing is stored; telemetry waits only in bounded queues in the process.

## Invariants

- **OBS-29** Export failure, an unreachable or failing endpoint and queue overflow never throw into, block or change the caller; they lose telemetry only ([telemetry never changes an outcome](../../../docs/system/observability-and-operability.md#invariants)). (for OBS-P2)

## Bounds

- **OBS-31** **Limit:** every queue that holds telemetry in the process has a fixed capacity and every export attempt a timeout; at capacity, new items are dropped. (for OBS-P2)
- **OBS-32** **Limit:** at most the stdout bound (`MAX_PENDING_BYTES`) of unsent log data is held; a line that would pass it is dropped. (for OBS-P2)
- **OBS-66** **Limit:** of one log call, and of the fields of one child logger, a record holds at most `MAX_RECORD_CHARS` characters of text, `MAX_TEXT_CHARS` in one value or message, and `MAX_VALUES` values nested `MAX_DEPTH` deep; what is cut is marked.
  Without it, a long value would take the whole line from the output and still be exported. (for OBS-P1, OBS-P2)
- **OBS-67** **Limit:** `SHORT_ROOM_CHARS` of those characters are kept for texts of at most `SHORT_TEXT_CHARS`, which long ones never take.
  Without it, two long values would cost the fields by which a line is found, such as a status or an identifier. (for OBS-P1)
- **Policy:** process SDK queue, batch and export timeout, and metric interval: `BATCH` in [`src/telemetry/telemetry.types.ts`](src/telemetry/telemetry.types.ts) and `METRIC_INTERVAL_MS` in [`src/telemetry/node-sdk.client.ts`](src/telemetry/node-sdk.client.ts); metadata tracer batching: `BATCH` in [`src/agent-tracing/agent-tracing.module.ts`](src/agent-tracing/agent-tracing.module.ts); the stdout bound: `MAX_PENDING_BYTES` in [`src/logging/stdout-destination.client.ts`](src/logging/stdout-destination.client.ts); the bounds of one record: [`src/logging/record.rules.ts`](src/logging/record.rules.ts); the shutdown bound: `SHUTDOWN_TIMEOUT_MS` in [`src/shutdown/bounded-shutdown.state.ts`](src/shutdown/bounded-shutdown.state.ts).

## Best effort

- **OBS-33** Each signal passes through its bounded queue: overflow, timeout and outage lose it.
  No retry, persistence, flush or delivery is guaranteed ([best effort](../../../docs/system/observability-and-operability.md#best-effort)). (analysis) (for OBS-P2)

## Concerns

| Concern                   | Answer                                                                                                |
| ------------------------- | ----------------------------------------------------------------------------------------------------- |
| Authorization             | None: the package serves its own process; the tracer's key authenticates it to the endpoint (OBS-25). |
| Untrusted input           | OBS-4, OBS-7, OBS-23, OBS-26, OBS-56, OBS-60, OBS-65, OBS-66, OBS-67                                  |
| Secrets and personal data | OBS-7, OBS-9, OBS-11, OBS-34, OBS-43, OBS-45, OBS-46, OBS-48, OBS-49, OBS-54, OBS-61                  |
| Concurrent calls          | OBS-14, OBS-28                                                                                        |
| Repetition and retry      | OBS-14, OBS-28, OBS-33                                                                                |
| A dependency fails        | OBS-2, OBS-13, OBS-21, OBS-29                                                                         |
| Atomicity                 | None: nothing is written that would have to happen together.                                          |
| Retention and erasure     | None: nothing is stored; the backends keep what they admit.                                           |
| Telemetry                 | OBS-9, OBS-13, OBS-27, OBS-28; not that signals were lost: [open](#for-the-tech-lead-to-find-out)     |
| Paid or external calls    | None: export goes to endpoints of the deployment and no call is paid.                                 |

## Not required

- Deciding what is logged, measured or traced, keeping content out of log fields, span names and allowed attributes, and keeping the values of a metric label few: each application, under [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants).
- Admitting, rejecting or storing signals: the [development Grafana group](../../../infra/platform/observability/dev/REQUIREMENTS.md).
- The span names, outcomes and attributes of an agent, and which of its steps becomes which span: whoever runs the agent, today [Story Play](../../domain/story-play/REQUIREMENTS.md).
- Deciding in which deployment the metadata tracer runs, and supplying its endpoint and key: the Worker and the [development Phoenix service](../../../infra/development/README.md).
- Transport security to the endpoint: development runs on loopback ([security boundaries](../../../docs/system/security-boundaries.md#development-and-release-separation)).
- Content capture of any kind, and measuring trace coverage. Whether lost signals are to be noticed is [open](#for-the-tech-lead-to-find-out).

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** after a pool is closed, its last counts are still sent as if they were current, against [honest observations](../../../docs/system/observability-and-operability.md#invariants). No process closes its pool and lives on today. Decides: the tech lead, how. Waits: OBS-P5, OBS-58.
- **Defect:** the library below reads telemetry settings from the process environment by itself. With `OTEL_PROPAGATORS` set to `none` a call no longer carries its trace, and what `OTEL_EXPORTER_OTLP_HEADERS` holds is sent along; limits, compression and certificates among others act too. The [system](../../../docs/system/security-boundaries.md#secrets-and-credentials) lets no ambient setting in. No application needs one: the Collector holds the credential ([OBR-3](../../../infra/kubernetes/platform/observability/REQUIREMENTS.md#required-behavior)). Decides: the tech lead, how. Waits: OBS-P3, OBS-60.
- **Defect:** some lines never pass through the logger, so they have no common form and are not exported: those of [Image Jobs](../../ai/image-jobs/REQUIREMENTS.md#defects-to-fix) and [Story Play](../../domain/story-play/REQUIREMENTS.md#defects-to-fix). A line that a process must write before it has a logger, such as a refused start, is no defect. Decides: the tech lead, how. Waits: OBS-P1.

### Questions for the owner

- **Needs clarification:** where does a developer study how the Storyteller worked on a passage, in Phoenix or in Grafana alone? The code that sends a trail of its own to [Phoenix](../../../docs/decisions/0013-opentelemetry.md) is finished and tested, but no program uses it, and since then each turn also appears in Grafana with its model and tool calls. Recommended: connect it in a trial with one scripted story, compare the same attempt in both, and remove nothing before the answer. Decides: the owner, after the trial. Waits: OBS-P7, OBS-22 ([#316](https://github.com/DenisSkulovic/offscreen-rpg/issues/316)).

### For the tech lead to find out

- **Needs clarification:** what keeps the server's words out if the spans of `pg` are switched on? Its instrumentation writes the server's raw message on the span of a failed statement, before [db](../db/REQUIREMENTS.md#errors) cleans the error (DB-67). No program records these spans today (OBS-15). Recommended: leave them off, or drop status and events (OBS-34) before any is switched on. Decides: the tech lead. Waits: OBS-15.
- **Needs clarification:** may traces be switched on without naming what may leave? Without `admitSpan` and `spanAttributes` every span of every library is exported whole, with `fetch` also the full address and its query. API and Worker name the spans, Web both. Recommended: require both, as a change of its own, since API and Worker first have to list their attributes. Decides: the tech lead. Waits: OBS-P4, OBS-11, OBS-34.
- **Needs clarification:** who learns that nothing arrives? A process whose Collector cannot be reached says nothing about it, and neither a dropped line nor a dropped signal is counted. Recommended: one fixed line in the process's own output when export begins to fail and one when it works again, because no count can arrive while the Collector is away. The library's own counts are experimental and would have to be connected to each queue. Decides: the tech lead. Waits: OBS-P2, OBS-33.
- **Needs clarification:** who needs only a share of the traces, or a log destination of their own? No application sets `sampleRatio` below 1, and none uses `createStdoutDestination`. Recommended: keep the first for the first real load, and find the second a user. Decides: the tech lead. Waits: OBS-12, OBS-36.
- **Needs clarification:** how much may telemetry cost the application in processor time, memory and delay? Start and memory of a ready process have been measured, processor time and delay under load have not, and no objective is set. Recommended: measure the rest with the first load test and set the objectives from that. Decides: the tech lead. Waits: nothing.
