# Worker requirements

Component requirements of `apps/worker`, ID prefix `WRK`. **Owns:** hosting one role's background work on native transports: role selection, claiming and settling units of work, bounded intake, the process lifecycle, health, and the operational records and metrics of that hosting. **Does not own:** what the work means, its idempotency or its retry policy values (the role's package, for Story Play the [Story Play requirements](../../packages/domain/story-play/REQUIREMENTS.md)); payload encryption and offloading ([Temporal Payloads](../../packages/foundation/temporal-payloads/REQUIREMENTS.md)); the logger and telemetry export ([Observability](../../packages/foundation/observability/REQUIREMENTS.md)); how many processes run and when they scale (the deployment). The source map, operating notes and known gaps are in the [README](README.md).

## Purpose

Run background work for any role, from any work source, so that work is taken only as fast as the process can do it, is never lost or silently dropped when a process fails, and stops cleanly when the process is told to stop, with health and diagnostics an operator can rely on. The Worker knows how to perform work and nothing about what the work is ([`apps/worker` law](../../.agents/rules/architecture-boundaries.md#appsworker--the-generic-faceless-configurable-worker-pod)). Consumers: the transports that dispatch to it (today Temporal), the role packages whose handlers it runs (today Story Play), the orchestrator that starts, probes and stops it, and operators.

A **work source** is one native transport subscription: a Temporal task queue, a RabbitMQ queue, a PostgreSQL table claimed by the Worker, or a later kind. A **unit** is one piece of work a source delivers: an Activity or Workflow task, a message, a claimed row. A **handler** is the package function that performs a unit.

## Required behavior

Statements under this heading hold for every role and every source. How each source meets them is under [Sources](#sources); constraints of one role are under [Roles](#roles).

**Role selection and composition.** Constrained by the [`apps/worker` law](../../.agents/rules/architecture-boundaries.md#appsworker--the-generic-faceless-configurable-worker-pod).

- **WRK-1** A process runs exactly one role, named by `WORKER_ROLE` from the roles compiled into the app. There is no default role, and no role, handler or source is discovered or loaded by name at run time.
- **WRK-2** If `WORKER_ROLE` names no compiled role or any setting is invalid, the process refuses to start before it opens a connection or takes a unit: it writes the names of the invalid settings to stderr, never their values, and exits nonzero.
- **WRK-3** Handlers are written in packages and registered by the role's composition in the app; the app holds no business rule, table, query, provider call or idempotency rule. (inspection)
- **WRK-4** Each source is hosted with its transport's own SDK consumer, its own concurrency, acknowledgement and recovery options, and is not adapted to an interface shared with other transports. (inspection)

**Claiming and settling units.** Constrained by [admitted work survives](../../docs/system/durability-and-recovery.md#required-behavior) and [effect identity](../../docs/system/data-integrity.md#required-behavior).

- **WRK-5** Any number of processes of the same role and build can serve the same sources at once, without coordinating with each other. (demonstration)
- **WRK-6** A unit is held by at most one process at a time, through the transport's own claim (task dispatch, delivery to one consumer, a row lock or lease). The Worker keeps no registry, heartbeat table or other state of its own about which process holds what. (inspection)
- **WRK-7** A unit is acknowledged to its transport only after its handler has returned. If the process stops before that, the transport offers the unit again, after its timeout or on the loss of the connection. (demonstration)
- **WRK-8** Delivery is at least once. Every handler can read its unit's stable identity and attempt number from the transport, so that the handler's owner can deduplicate the effects of a repeated delivery. (inspection)
- **WRK-9** Where a source's signal can be lost (a notification without a durable record behind it), the signal only wakes the Worker; units are claimed from a durable record. (inspection)

**Unit failure.** Constrained by [retries](../../docs/system/durability-and-recovery.md#required-behavior) and by poison-unit handling in the [`apps/worker` law](../../.agents/rules/architecture-boundaries.md#appsworker--the-generic-faceless-configurable-worker-pod).

- **WRK-10** Every unit runs under a bounded execution time, set by its role or its transport. When it is exceeded, the handler is cancelled and the unit fails. (inspection)
- **WRK-11** A handler is told of cancellation, whether it comes from shutdown, from its transport or from its time bound, and the Worker waits for the handler to settle within the shutdown bounds (WRK-21). (demonstration)
- **WRK-12** A failure the handler reports fails only that unit. The host passes the handler's classification to the transport unchanged: a failure marked non-retryable is never retried, and the host never retries a unit by itself. (inspection)
- **WRK-13** A unit that exhausts its retries, or that cannot be decoded, ends in its transport's dead-letter or terminal failed state, and is counted by source and role. It is never dropped silently and never offered again without bound.

**Dependencies.** Constrained by backpressure in the [`apps/worker` law](../../.agents/rules/architecture-boundaries.md#appsworker--the-generic-faceless-configurable-worker-pod) and by [health](../../docs/system/observability-and-operability.md#health).

- **WRK-14** A required dependency is one without which no unit of the role can succeed. While one is unreachable, readiness is false.
- **WRK-15** Where a transport can stop delivering to a consumer natively, the Worker stops intake from that source while a required dependency is unreachable, and resumes when it is reachable again. Elsewhere a unit that fails on the dependency is returned to its transport as retryable, which retries it after its backoff. (inspection)

**Lifecycle.** Constrained by lifecycle in the [`apps/worker` law](../../.agents/rules/architecture-boundaries.md#appsworker--the-generic-faceless-configurable-worker-pod) and by [no masking by automatic restart](../../docs/system/durability-and-recovery.md#required-behavior).

- **WRK-16** Startup reports started only after the role has started and every source has begun taking units.
- **WRK-17** Readiness is true only while the process has started, every source is taking units and no shutdown has begun.
- **WRK-18** One owner in the process handles SIGTERM and SIGINT. (inspection)
- **WRK-19** On SIGTERM or SIGINT, readiness turns false at once and no source takes a further unit. Units in flight then have until the drain deadline to finish.
- **WRK-20** The drain deadline exceeds the longest execution time bound (WRK-10) of the role's units; a shorter deadline is refused at startup.
- **WRK-21** At the drain deadline, the units still in flight are cancelled and given a further bounded time to settle, after which the process stops them. A unit not acknowledged by then is offered again by its transport (WRK-7).
- **WRK-22** When the sources have stopped, the process closes its health surface, its role's resources and its transport connections, then flushes telemetry, then exits.
- **WRK-23** The process exits zero only after a shutdown that drained every unit. A fatal error, a failed cleanup or a failure to load the host exits nonzero.
- **WRK-24** A shutdown that had to stop units at the end of WRK-21 exits nonzero.
- **WRK-25** A source that fails beyond its SDK's own recovery is fatal: the process exits nonzero and does not restart anything in process; the orchestrator restarts it.
- **WRK-26** A source that stops taking units without a shutdown having begun is fatal in the same way.

**Health.** Constrained by [health](../../docs/system/observability-and-operability.md#health).

- **WRK-27** The health surface answers `GET /livez`, `/startupz` and `/readyz` with 200 or 503 and no body, and every other path with 404, on the configured host and port; the host defaults to loopback.
- **WRK-28** `/livez` is 200 unless a source has failed; it never depends on a remote dependency.
- **WRK-29** A readiness check that fails or throws answers 503.
- **WRK-30** A readiness check answers within a fixed bound; a check that does not finish in time answers 503.
- **WRK-31** An optional dependency (the cache, the preview channel, telemetry, agent tracing) never makes the process unready or not live, and its failure never stops the role. (inspection)
- **WRK-32** A failure while answering a health request ends only that response; it never becomes an unhandled rejection or stops the process.

**Records and metrics.** Constrained by [telemetry](../../docs/system/observability-and-operability.md#telemetry), [bounded vocabularies](../../docs/system/observability-and-operability.md#invariants) and [no private content in telemetry](../../docs/system/privacy-and-data-lifecycle.md#invariants). Export, its configuration and runtime metrics are the [Observability package](../../packages/foundation/observability/REQUIREMENTS.md)'s (OBS-3 to OBS-14).

- **WRK-33** The process starts telemetry before it loads the host, under the producer identity `game-worker`; a telemetry setting that is invalid or cannot start refuses startup before the host loads, with a fixed line on stderr.
- **WRK-34** The process records `worker starting` when the host begins, and then either `worker stopped` or `worker failed`.
- **WRK-35** Every log record has a fixed message and bounded fields. No record carries an error's name, message, stack or cause, or any content of the work.
- **WRK-36** A role diagnostic is written with its message only when the message is one the role declared; any other is written as `worker diagnostic`.
- **WRK-37** Each unit produces one record when it starts and one when it ends, as completed, cancelled or failed. A failed unit is recorded at error level and every other record at info, whatever outcome fields the handler adds.
- **WRK-38** The start and end records of a unit carry its role, source, unit kind, unit identity and attempt number.
- **WRK-39** For each source, metrics report the units in flight and the cap, the units ended by outcome (completed, cancelled, or failed and then either retried or dead-lettered), their execution duration and, where the transport exposes it, how long they waited before starting, labelled with role, source and unit kind. Metric names follow the OpenTelemetry messaging conventions where one exists.
- **WRK-40** Metrics report the process lifecycle: the drain duration, units stopped at the end of a drain, and changes of each source's connection state.
- **WRK-41** The process reports its database pool and, in development, the duration of its queries, when its role uses the database ([OBS-15](../../packages/foundation/observability/REQUIREMENTS.md#required-behavior), [OBS-18](../../packages/foundation/observability/REQUIREMENTS.md#required-behavior)). (inspection)
- **WRK-42** When a unit carries trace context, the Worker continues that trace with one span for the unit, and the unit's log records carry the trace and span identity. A unit without trace context starts a new trace.
- **WRK-63** The process exports the spans of its unit scope and of the role's packages' declared scopes, for Story Play `offscreen.story-play` ([SP-223](../../packages/domain/story-play/REQUIREMENTS.md#attempt-telemetry)) and `offscreen.model-execution` ([MEX-53](../../packages/ai/model-execution/REQUIREMENTS.md#best-effort)), and of no other scope.
- **WRK-64** Each attempt-end report of Story Play ([SP-224](../../packages/domain/story-play/REQUIREMENTS.md#attempt-telemetry)) is one record `story attempt ended` with exactly the report's fields, at info level for `published` and warn level otherwise. Written during a unit, it is in the unit's trace and carries the identity of the span it was written under.
- **WRK-59** A Workflow passes the trace context it was started with (`_tracer-data`, as the API sets it, [API-69](../api/REQUIREMENTS.md#required-behavior)) on to each Activity it schedules, unchanged, so that Activity's unit continues the trace of the request that started the execution (WRK-42). The Workflow makes no span of its own. (not built)

**Configuration and access.** Constrained by [secrets in output](../../docs/system/security-boundaries.md) and the [`apps/worker` law](../../.agents/rules/architecture-boundaries.md#appsworker--the-generic-faceless-configurable-worker-pod).

- **WRK-43** Every cap, time bound and deadline is a setting validated against a fixed range; a value outside it is refused at startup.
- **WRK-44** Each deployment of a role holds only that role's credentials and network access; `WORKER_ROLE` is not a security boundary. (inspection)

**Build compatibility.** Constrained by [recorded shape changes](../../docs/system/compatibility-and-delivery.md#required-behavior).

- **WRK-45** Where a transport routes units by build, the process declares its build, and units pinned to another build are never run by it. A process without a declared build identity refuses to start.

## Sources

How each hosted transport meets the host statements. A source is written here with the first role that uses it.

**Temporal.**

- **WRK-46** A Temporal source polls one task queue in one namespace, for the role's Activities and Workflows, with Worker Versioning on and pinned by default to the process's deployment name and build identity (WRK-45). The Worker's configuration (`TEMPORAL_TASK_QUEUE`) owns the queue's name: no package exports one. The API starts Workflows on the queue its own `TEMPORAL_TASK_QUEUE` names, so a deployment sets the two to the same value; a start on a queue no Worker polls is never processed.
- **WRK-47** Its caps are the Activity and Workflow task slots, and its drain deadline is the SDK's shutdown grace time.
- **WRK-48** In staging and production, Workflows run from a prebuilt bundle; a missing bundle path is refused at startup.
- **WRK-49** Its client and worker use the one data converter ([TP-23](../../packages/foundation/temporal-payloads/REQUIREMENTS.md#required-behavior)). (inspection)

## Roles

**Story Play.** Runs Story Play's Workflows and Activities on Temporal. Constrained by the [Story Play requirements](../../packages/domain/story-play/REQUIREMENTS.md) and [Redis progress hints](../../docs/decisions/0009-redis-progress-hints.md).

- **WRK-50** A scripted writer route is accepted only in the `development-poc` deployment, and only with a `MODELS_SCRIPT_MODULE` that exports `script` and `generation`: the scripted provider's answer to a request, and its record of each generation, which Models reads for an estimated scripted cost as it reads a supplier's (MOD-22) ([scripted mode is development-only](../../packages/domain/story-play/REQUIREMENTS.md#execution-modes)).
- **WRK-51** No writer route has a default, and a live route is accepted only with a provider key.
- **WRK-52** A preview channel is accepted only in the `development-poc` deployment, and only with a Redis user other than the cache's ([0009](../../docs/decisions/0009-redis-progress-hints.md)).
- **WRK-53** Development inspectors are accepted only in the `development-poc` deployment ([development inspection](../../packages/domain/story-play/REQUIREMENTS.md#development-inspection)).
- **WRK-54** Agent tracing starts only in the `development-poc` deployment, after the role has started. Absent settings leave it off; invalid settings or a failed start leave it off with a fixed diagnostic, and the role keeps running. (not built)
- **WRK-55** When tracing is on, each Activity of the role reaches the tracer, and tracing is shut down after the rest of the role's resources are closed. (not built)
- **WRK-60** The role registers the attempt Workflow and Activities and the recovery Workflow and Activity, and at start ensures Story Play's recovery schedule on its task queue ([SP-110](../../packages/domain/story-play/REQUIREMENTS.md#required-behavior)); the Workers of a deployment may all do so. A schedule that cannot be ensured fails startup.
- **WRK-62** Where illustrations are offered, the role also registers Story Play's illustration Activities, with the change notice the attempt path uses, so a story's readers hear when an illustration is shown or failed. The illustration Workflow is in the same Workflows file; it never runs against a Worker without its Activities, because the API starts it only where illustrations are offered.
- **WRK-65** The role gives Story Play's recovery the transport of each of its writer routes, so that estimated costs are corrected from their suppliers' records ([MEX-55](../../packages/ai/model-execution/REQUIREMENTS.md#required-behavior)). A Worker with no route, and so no provider key, has none and reads none. (inspection)

## Invariants

- **WRK-56** The Worker owns no business table and no work state that must outlive the process: everything needed to resume a unit is held by its transport or by its handler's store, so a process may be killed at any point. (inspection)
- Telemetry never changes the outcome of a unit ([telemetry never changes an outcome](../../docs/system/observability-and-operability.md#invariants), [OBS-29](../../packages/foundation/observability/REQUIREMENTS.md#invariants)).

## Bounds

- **WRK-57** **Limit:** for each source, the units in flight never exceed its cap. The Worker takes a unit only when it has a free slot; the remaining units stay with the transport, and no unbounded in-memory buffer of units exists. (inspection)
- **WRK-58** **Limit:** the drain deadline, the cancellation time of WRK-21 and the cleanup together stay below the orchestrator's termination grace period, so the process is never killed before it exits. (analysis) (not built)
- **Policy:** Activity slots 20 (1 to 500), Workflow slots 40 (2 to 500), drain deadline the Story Play step deadline plus 60 s (up to one hour), cancellation time after the drain deadline 30 s (1 s to 10 min), readiness check bound 2 s (0.1 to 60 s): `WORKER_ACTIVITY_SLOTS`, `WORKER_WORKFLOW_SLOTS`, `WORKER_SHUTDOWN_GRACE_MS`, `WORKER_SHUTDOWN_CANCEL_MS` and `HEALTH_READY_TIMEOUT_MS` in [`src/config/env.schema.ts`](src/config/env.schema.ts). Caps are fixed settings; resource-based slot control is adopted only where the SDK provides it.

> **Needs clarification:** the memory and event-loop objective: at its configured caps, under a sustained full backlog, the process stays below its memory limit and its event-loop delay below a target. The owner approved the objective on 2026-12-11; its numbers come from a load test of the role and are not chosen yet.

## Best effort

- Unit records, metrics and traces are delivered as every signal is ([OBS-33](../../packages/foundation/observability/REQUIREMENTS.md#best-effort)): bounded, possibly lost, never obstructing a unit.

## Not required

- Exactly-once effects and business idempotency: the handler's owner, under [data integrity](../../docs/system/data-integrity.md).
- Retry policy values, timeouts per unit kind and what counts as retryable: the role's package.
- How many processes run, and scaling on backlog: the deployment (Kubernetes, KEDA).
- Schedules and timers: the transport (Temporal Schedules); a custom scheduler is refused by the [`apps/worker` law](../../.agents/rules/architecture-boundaries.md#appsworker--the-generic-faceless-configurable-worker-pod), as are a common transport interface, envelope or retry engine.
- Order between units, unless a source states it for a role.
- Receiving external events over HTTP, such as payment webhooks: the [API](../../apps/api/REQUIREMENTS.md), which has the owning package record them durably and process them ([API-71](../../apps/api/REQUIREMENTS.md)).
