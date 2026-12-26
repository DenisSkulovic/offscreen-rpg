# Worker requirements

Component requirements of `apps/worker`, ID prefix `WRK`. **Owns:** hosting one role's background work on native transports: role selection, claiming and settling units of work, bounded intake, the process lifecycle, health, and the operational records and metrics of that hosting. **Does not own:** what the work means, its idempotency or its retry policy values (the role's package, for Story Play the [Story Play requirements](../../packages/domain/story-play/REQUIREMENTS.md)); payload encryption and offloading ([Temporal Payloads](../../packages/foundation/temporal-payloads/REQUIREMENTS.md)); the logger and telemetry export ([Observability](../../packages/foundation/observability/REQUIREMENTS.md)); how many processes run and when they scale (the deployment). Which services and files the app has is in [Services](#services) and [Files](#files); operating notes and known gaps are in the [README](README.md).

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
- **WRK-7** A unit is acknowledged to its transport only after its handler has returned.
  If the process stops before that, the transport offers the unit again, after its timeout or on the loss of the connection.
  A unit with one try is instead made good by its role's recovery. (demonstration)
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
- **WRK-19** On SIGTERM or SIGINT, readiness turns false at once and no source asks for a further unit. Units in flight then have until the drain deadline to finish.
- **WRK-73** A unit that the transport still hands to a request open at the signal is normally not begun.
  It then counts as lost and is offered again after its timeout, or, if it has one try, is made good by its role's recovery. One that is begun drains under WRK-19. (analysis)
  Core 1.24 waits for open polls only if the server reports `worker_poll_complete_on_shutdown`; Temporal 1.32.2 does not by default.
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
- **WRK-72** The process reads its telemetry settings through `readTelemetryConfig` ([Observability](../../packages/foundation/observability/REQUIREMENTS.md#configuration-reading)), so that one setting means the same in every application. (inspection)
- **WRK-34** The process records `worker starting` when the host begins, and then either `worker stopped` or `worker failed`.
- **WRK-35** Every log record has a fixed message and bounded fields. No record carries an error's name, message, stack or cause, or any content of the work. This includes what the Temporal SDK and its native Core log: of such a record only the fixed part of its message, the identity, attempt, duration and state of the unit or Worker, the part of Core it came from, its own time and, for a failed call, the gRPC status name are written. What a handler logs through the SDK is not written.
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
- **WRK-66** `STORYTELLER_REVISION_CACHE`, `on` unless it says `off`, decides whether the process keeps built-in storytellers in memory ([SP-239](../../packages/domain/story-play/REQUIREMENTS.md#storytellers-in-memory)); any other value is refused.
- **WRK-54** Agent tracing starts only in the `development-poc` deployment, after the role has started. Absent settings leave it off; invalid settings or a failed start leave it off with a fixed diagnostic, and the role keeps running. (not built)
- **WRK-55** When tracing is on, each Activity of the role reaches the tracer, and tracing is shut down after the rest of the role's resources are closed. (not built)
- **WRK-60** The role registers the attempt Workflow and Activities and the recovery Workflow and Activity, and at start ensures Story Play's recovery schedule on its task queue ([SP-110](../../packages/domain/story-play/REQUIREMENTS.md#required-behavior)); the Workers of a deployment may all do so. A schedule that cannot be ensured fails startup.
- **WRK-62** Where illustrations are offered, the role also registers Story Play's illustration Activities, with the change notice the attempt path uses, so a story's readers hear when an illustration is shown or failed. The illustration Workflow is in the same Workflows file; it never runs against a Worker without its Activities, because the API starts it only where illustrations are offered.
- **WRK-65** The role gives Story Play's recovery the transport of each of its writer routes, so that estimated costs are corrected from their suppliers' records ([MEX-55](../../packages/ai/model-execution/REQUIREMENTS.md#required-behavior)). A Worker with no route, and so no provider key, has none and reads none. (inspection)
- **WRK-67** In staging and production, a Worker with a writer route starts only when told how long execution histories are kept (`TEMPORAL_HISTORY_RETENTION`) and when their stored payloads expire (`TEMPORAL_PAYLOAD_EXPIRY`), as `72h` or `3d`.
  Without it, an erased story could live on in a history or a stored payload that nobody ever deletes.
- **WRK-68** In staging and production, a Worker with a writer route refuses to start when the longest execution that Story Play starts for an attempt or an illustration, the longer of the two periods of WRK-67 and one day for the deletion itself are together longer than the [bound for an erased story](../../docs/system/privacy-and-data-lifecycle.md#bounds).
- **WRK-69** In staging and production, a Worker with a writer route refuses to start unless stored payloads expire later than that longest execution and the time its history is kept, taken together.
  Without it, a running turn could lose the text it still needs, or a kept history could no longer be read.
- **WRK-70** In staging and production, a Worker with a writer route refuses to start unless Temporal itself reports the declared retention for its namespace, within `HEALTH_READY_TIMEOUT_MS`.
  Without it, a namespace whose retention was changed by hand, or never applied, would pass WRK-67 to WRK-69.
- **WRK-71** The smallest drain deadline the role accepts lies above the longest try of a step of an attempt ([SP-258](../../packages/domain/story-play/REQUIREMENTS.md#bounds)), and not only above the deadline of the turn.
  Without it, WRK-20 would not hold for a model call that is settled after the deadline.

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
- Schedules and timers: periodic work of one step is a CronJob of the release definition, not a role ([P9](../../docs/architecture/solution-strategy.md#p9-background-work-gets-the-mechanism-of-its-kind)); a pass over Temporal's executions uses Temporal's own schedule (WRK-60). A custom scheduler is refused by the [`apps/worker` law](../../.agents/rules/architecture-boundaries.md#appsworker--the-generic-faceless-configurable-worker-pod), as are a common transport interface, envelope or retry engine.
- Order between units, unless a source states it for a role.
- Receiving external events over HTTP, such as payment webhooks: the [API](../../apps/api/REQUIREMENTS.md), which has the owning package record them durably and process them ([API-71](../../apps/api/REQUIREMENTS.md)).

## Open questions

### Defects to fix

- **Defect:** with a live route and `OFFSCREEN_DEPLOYMENT` unset, the Worker skips the checks of a release instead of refusing to start. Target: a live route requires a named deployment. Decides: the tech lead, how. Waits: WRK-48, WRK-67 to WRK-70.
- **Defect:** a rollout of a new build leaves no Worker of the old one, so a turn that outlives the drain waits until the limit of its execution ([WL-36, the chart's](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#open-questions)).
- **Defect:** WRK-48 demands a prebuilt Workflow bundle for a release and nothing builds one, so nothing ensures that such a bundle holds the failure converter ([TP-9](../../packages/foundation/temporal-payloads/REQUIREMENTS.md#failures)). Decides: the tech lead, how. Waits: WRK-48.

## Services

Three services, as the owner approved on 2026-12-23. All three live as long as the process.

| Service                  | Responsible for                                                                                                                                                        | Statements                                                                                | May call                 | Not its job                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------- |
| `WorkerHostService`      | Starts the process's role, its health surface and its orderly shutdown: telemetry around everything, the lifecycle records, the signals, readiness and the exit status | WRK-1, WRK-2, WRK-14, WRK-16 to WRK-19, WRK-21 to WRK-36, WRK-63, WRK-64                  | `TaskQueueService`       | The Temporal SDK, composing a role, or what is recorded about a unit                    |
| `TaskQueueService`       | Runs a Temporal task queue's worker and connection: its caps, build and shutdown bounds, and each Activity handed to observation as a unit                             | WRK-4, WRK-6 to WRK-8, WRK-10 to WRK-12, WRK-15, WRK-45 to WRK-47, WRK-49, WRK-57, WRK-59 | `UnitObservationService` | Signals, health or closing the role's resources                                         |
| `UnitObservationService` | Observes the units of work the Worker runs: each unit's span, records, metrics and end, and the metrics of the source that runs them                                   | WRK-13, WRK-37 to WRK-40, WRK-42                                                          | none                     | Anything of one transport: how a Temporal Activity names itself or fails is the queue's |

`WorkerHostService` starts before the code it hosts may be loaded (WRK-33), so it is given a loader in its constructor and calls the `TaskQueueService` that the loaded wiring creates.

These statements hold for the unit as a whole and no service carries them: WRK-3, WRK-5, WRK-9, WRK-20, WRK-41, WRK-43, WRK-44, WRK-48, WRK-50 to WRK-56, WRK-58, WRK-60, WRK-62, WRK-65 and WRK-67 to WRK-71 and WRK-73. The settings are refused by the rules in `config/`, the role's statements are met by its composition in `roles/`, and the rest by the Worker's design and deployment.

## Files

Paths are relative to `src/`. A service used by one other service sits inside that service's folder.

| Folder                    | Holds                                                                         | May import from                                                        |
| ------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `./`                      | The process entry and the two wirings, before and after telemetry has started | `config/`, `host/`, `host/queue/`, `host/queue/observation/`, `roles/` |
| `config/`                 | The Worker's settings and their refusal                                       | none                                                                   |
| `host/`                   | The process's life: start, health, signals, drain and exit                    | `config/`, `host/queue/`, `host/queue/observation/`                    |
| `host/queue/`             | The Temporal task queue the role runs on                                      | `config/`, `host/queue/observation/`                                   |
| `host/queue/observation/` | What the Worker records about units and their source                          | none                                                                   |
| `roles/`                  | The composition of each compiled role from the packages it runs               | `config/`, `host/`, `host/queue/`                                      |

| File                                                 | Its job                                                                                                                                                                                                    | Must not hold                                                                                                                              |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `main.ts`                                            | The process entry: creates the host with the process's exit and starts it on the process's environment                                                                                                     | Telemetry, the exit status or a `catch`: `host/worker-host.service.ts`                                                                     |
| `worker.module.ts`                                   | `createWorkerHost`: the host with telemetry's start, the health client, the exit `main.ts` gives it and the loader of `hosting.module.ts`, which it imports only dynamically                               | A static import of anything that loads Pino, PostgreSQL, Redis or the Temporal SDK: `hosting.module.ts`                                    |
| `hosting.module.ts`                                  | What is loaded once telemetry has started: the `game-worker` logger, the settings reader, the compiled roles by name (WRK-1) and `createTaskQueue`                                                         | What one role is built from: `roles/story-play.module.ts`                                                                                  |
| `config/env.schema.ts`                               | The environment's shape, each cap, bound and default with its range (WRK-43), and the `WorkerConfig` type                                                                                                  | A refusal that reads two settings: `config/env.rules.ts`                                                                                   |
| `config/env.rules.ts`                                | `readWorkerConfig`: the environment to `WorkerConfig`, or a refusal naming every invalid setting, with the refusals across settings (WRK-20, WRK-48, WRK-50 to WRK-53, WRK-67 to WRK-69); `isRelease`      | The range of one setting: `config/env.schema.ts`                                                                                           |
| `config/env.errors.ts`                               | `ConfigurationError`, a refusal whose message is safe to print; it imports nothing, so the host can know it before telemetry starts                                                                        | A message holding a setting's value                                                                                                        |
| `host/worker-host.service.ts`                        | `WorkerHostService`: telemetry's start and flush around the host, the lifecycle, diagnostic and attempt-end records, the role's start, readiness and close, the two signals, the drain and the exit status | `Worker.create` or a connection to Temporal: `host/queue/`; the HTTP exchange: `host/health.server.ts`                                     |
| `host/worker-host.types.ts`                          | What the host takes from outside itself: the loaded composition, the role diagnostic sink and the attempt-end sink                                                                                         | The role the queue runs: `host/queue/task-queue.types.ts`                                                                                  |
| `host/worker-record.rules.ts`                        | The declared role messages (WRK-36), the level of an attempt-end record (WRK-64) and the exported trace scopes (WRK-63)                                                                                    | The record of a unit: `host/queue/observation/unit-record.mapper.ts`                                                                       |
| `host/stop.state.ts`                                 | One shutdown: whether it was asked for, its deadline, whether it expired and how long it took                                                                                                              | The signal listeners and the call that drains the queue: `host/worker-host.service.ts`                                                     |
| `host/health.server.ts`                              | The health surface's HTTP server: `/livez`, `/startupz` and `/readyz` answered from the probes it is given, each readiness check bounded (WRK-27, WRK-29, WRK-30, WRK-32)                                  | What makes the process live or ready: `host/worker-host.service.ts`                                                                        |
| `host/queue/task-queue.service.ts`                   | `TaskQueueService`: connects, creates the Worker with its queue, build, caps, bounds and converter, hands each Activity to observation, runs, drains and closes, and reports the source                    | A direct SDK call: `host/queue/temporal-worker.client.ts`; how an Activity's failure ends: `host/queue/activity-outcome.rules.ts`          |
| `host/queue/task-queue.types.ts`                     | `HostedRole`: what a role gives the queue and the host, namely activities, converter, Workflows path, start, readiness check and close                                                                     | A type of one role's package: `roles/`                                                                                                     |
| `host/queue/temporal-worker.client.ts`               | The Temporal Worker SDK: installs the runtime with its logger and Core metrics, connects, creates the Worker, asks the frontend whether it serves, and reports units the SDK could not run                 | The queue's name, caps or versioning: `host/queue/task-queue.service.ts`                                                                   |
| `host/queue/sdk-record.rules.ts`                     | What is kept of a record the Temporal SDK or its Core logs, or that nothing is (WRK-35)                                                                                                                    | Writing it: `host/queue/temporal-worker.client.ts`                                                                                         |
| `host/queue/activity-unit.mapper.ts`                 | A Temporal Activity as a unit: its identity, how long it waited and the trace context it carries                                                                                                           | Whether a failure is retried: `host/queue/activity-outcome.rules.ts`                                                                       |
| `host/queue/activity-outcome.rules.ts`               | How a failed Activity ends: cancelled, retried or dead-lettered, and whether the drain stopped it                                                                                                          | Reading the clock or a header: the caller passes the time; headers are `host/queue/activity-unit.mapper.ts`                                |
| `host/queue/trace-context.workflow.ts` (not built)   | The Workflow interceptor that passes `_tracer-data` on to each Activity unchanged (WRK-59)                                                                                                                 | A span, a timer or a business step                                                                                                         |
| `host/queue/observation/unit-observation.service.ts` | `UnitObservationService`: each unit's span and start and end records, the unit, source and drain metrics, and the count of units that could not run                                                        | Anything naming Temporal: `host/queue/`                                                                                                    |
| `host/queue/observation/unit.types.ts`               | A unit's identity and end, a source's labels and probes, the Worker's instrumentation scope and the duration buckets                                                                                       | A role's or a transport's types                                                                                                            |
| `host/queue/observation/unit-record.mapper.ts`       | A unit's start or end as one log record: its level, message and fields (WRK-37, WRK-38)                                                                                                                    | Writing the record: `host/queue/observation/unit-observation.service.ts`                                                                   |
| `roles/story-play.module.ts`                         | `createStoryPlayRole`: the database, object storage, Temporal client and converter, Models services and Story Play's services, their readiness check and the order in which they close                     | What a setting means or whether it is accepted: `roles/story-play-settings.rules.ts` and `config/`; Redis: `roles/story-notices.client.ts` |
| `roles/story-play-config.mapper.ts`                  | The role's connections and settings as Story Play's configuration: its deployment, starts, hints, previews, illustrations and attempt-end reports (WRK-53, WRK-64)                                         | Opening or closing a connection: `roles/story-play.module.ts`                                                                              |
| `roles/story-play-workload.module.ts`                | `createStoryPlayWorkload`: the Workflows file and Activities the role registers through Story Play's Worker entry, and its recovery schedule at start (WRK-60, WRK-62)                                     | Opening a connection: `roles/story-play.module.ts`                                                                                         |
| `roles/history-retention.client.ts`                  | `HistoryRetentionClient`: asks Temporal how long the namespace keeps a history (WRK-70)                                                                                                                    | The refusal of a start: `roles/history-retention.rules.ts`                                                                                 |
| `roles/history-retention.rules.ts`                   | Whether the retention that Temporal reports is the declared one, and the refusal when it is not (WRK-70)                                                                                                   | Asking Temporal: `roles/history-retention.client.ts`                                                                                       |
| `roles/story-play-settings.rules.ts`                 | The settings turned into the deployment, the database settings, the live and scripted transports and each route's model options, or refused (WRK-51, SP-203)                                               | Loading the script module: `roles/script-module.client.ts`                                                                                 |
| `roles/story-notices.client.ts`                      | `StoryNoticesClient`: the cache client and the previews' own client, connected in the background, each failure a fixed diagnostic; a story's hint, whose loss changes nothing (WRK-31, WRK-52)             | What a preview message holds: `@offscreen/story-play/inspection`                                                                           |
| `roles/script-module.client.ts`                      | Loads the configured script module and checks that it and its answers have the shape of a provider's (WRK-50)                                                                                              | Which deployment may script: `config/env.rules.ts`                                                                                         |
| `roles/script-module.types.ts`                       | `ScriptedAnswers`: what a loaded script module gives                                                                                                                                                       | Loading or checking it: `roles/script-module.client.ts`                                                                                    |
