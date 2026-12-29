# apps/worker requirements

- **ID prefix:** `WRK`
- **Kind:** app
- **Owns:** hosting one role's background work on native transports: choosing the role, claiming and settling units of work, how many it takes at once, the life of the process, its health, and its own records and metrics; and putting each compiled role together from its packages.
- **Does not own:** what the work means, what makes a repeat harmless, and how often it is tried (the role's package, today [Story Play](../../packages/domain/story-play/REQUIREMENTS.md)); encrypting and storing payloads ([Temporal Payloads](../../packages/foundation/temporal-payloads/REQUIREMENTS.md)); the logger and the export of telemetry ([Observability](../../packages/foundation/observability/REQUIREMENTS.md)); how many processes run and when they are replaced ([the application chart](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md)).

## Purpose

The Worker is the program that does background work for any role, from any work source, so that work is taken only as fast as it can be done, is not lost when a process fails, and is finished before a process stops. It knows how to perform work and nothing about what the work is ([its law](../../.agents/rules/architecture-boundaries.md#appsworker--the-generic-faceless-configurable-worker-pod)).
Consumers: the transports that hand it work (today Temporal), the packages whose handlers it runs (today `@offscreen/story-play`, with the image job of `@offscreen/image-jobs`), the platform that starts, probes and stops it, and operators.

## Promises

The first ten hold for any work. The last two are those of the one role that exists.

- **WRK-P1** **Work that was taken is not lost.** A piece of work counts as done only when it has been done. It is given to one process at a time. When that process dies, the work is given out again, or, when it may be tried only once, a regular pass of its role finds it and finishes or ends it. So it can be begun twice; its handler can tell, because it has the same number both times.
  For: [admitted work survives](../../docs/system/durability-and-recovery.md#required-behavior), [effects happen once](../../docs/system/data-integrity.md#invariants), [Story Play](../../packages/domain/story-play/REQUIREMENTS.md) (SP-50).
- **WRK-P2** **A stop cuts nothing off.** Told to stop, the process takes nothing new and gives what it has begun the time to finish, also the longest step there is. What takes longer still is stopped and made good like work that was lost. Then the process ends by itself. Told to stop while it is still starting, it takes no work and ends.
  For: [cancellation reaches running work](../../docs/system/durability-and-recovery.md#required-behavior), [rollout](../../docs/system/compatibility-and-delivery.md#rollout), [the application chart](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md) (WL-P1), [Story Play](../../packages/domain/story-play/REQUIREMENTS.md) (SP-259).
- **WRK-P3** **It takes no more than it can do at once.** The operator sets how much that is. The rest waits where it is kept safely, not in the process. More copies carry more work, without knowing of each other. How much memory a full process needs has not been measured yet.
  For: [work is bounded by construction](../../docs/system/performance-and-capacity.md#invariants), [more processes carry more load](../../docs/system/performance-and-capacity.md#design-load).
- **WRK-P4** **Work that fails comes to an end.** Every piece has a longest time. One that fails harms no other. It is tried again only where its owner says so, never without end, and what is given up for good is counted, not dropped in silence.
  For: [retries are bounded](../../docs/system/durability-and-recovery.md#bounds), [cancellation reaches running work](../../docs/system/durability-and-recovery.md#required-behavior), [Temporal Payloads](../../packages/foundation/temporal-payloads/REQUIREMENTS.md) (TP-P4).
- **WRK-P5** **The platform always knows how the process is.** It can ask whether the process lives, has started and can work. Once it has started, an outage elsewhere makes it wait and does not restart it; without the service that hands it work it cannot start, ends and is started again. When the process itself is broken it ends, says so by the way it ends, and is started anew. What it can do without never holds it up.
  For: [health](../../docs/system/observability-and-operability.md#health), [no masking by an automatic restart](../../docs/system/durability-and-recovery.md#required-behavior), [telemetry never changes an outcome](../../docs/system/observability-and-operability.md#invariants), [the application chart](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md) (WL-4), [Cache](../../packages/foundation/cache/REQUIREMENTS.md).
- **WRK-P6** **The operator can see what happened.** Every piece of work leaves its beginning, its end and the time it took. Figures show how busy each source is, what failed and how long a stop took. A start that failed says whether its settings were refused or what could not be reached. Two things are not built yet: a click cannot be followed from the page into the work, and nothing is sent to the separate view of the steps inside a piece of work, which is for developers.
  For: [useful diagnostic coverage](../../docs/system/observability-and-operability.md#telemetry), [the observability group](../../infra/platform/observability/dev/REQUIREMENTS.md) (OBG-32, OBG-37), [the trace store of agents](../../infra/platform/observability/phoenix/REQUIREMENTS.md) (OBP-P1), [the API](../api/REQUIREMENTS.md) (API-69).
- **WRK-P7** **Nothing private is written down or shown.** What the process records holds nothing that the work contains and nothing of an error's text. What it hands to the service that keeps track of the work is encrypted. Developers can look into the work only in development. One gap remains: an error that nobody expected is printed as it is.
  For: [no private content in ordinary telemetry](../../docs/system/privacy-and-data-lifecycle.md#invariants), [development and release separation](../../docs/system/security-boundaries.md#development-and-release-separation), [Temporal Payloads](../../packages/foundation/temporal-payloads/REQUIREMENTS.md) (TP-P1).
- **WRK-P8** **A wrong setup does not start.** Settings are checked before any work is taken, and a refusal names the wrong ones without their values. Answers made up for tests cannot take the place of real ones in a release. One gap remains: a process that is not told which environment it runs in starts all the same.
  For: [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials), [scripted and live spending are separate](../../docs/system/financial-integrity.md#required-behavior), [Story Play](../../packages/domain/story-play/REQUIREMENTS.md) (SP-120), [Models](../../packages/ai/models/REQUIREMENTS.md) (MOD-181).
- **WRK-P9** **Any kind of work can run here, and a process does only its own.** Another role, or another way to receive work, is added beside the present one without a change to either. The rules of the work stay in its package. Each process holds only the keys of its role. One gap remains: every process is still asked for the settings of the one role that exists.
  For: [each kind of background work gets its mechanism](../../docs/decisions/0015-background-work-mechanisms.md#decision), [the law of this application](../../.agents/rules/architecture-boundaries.md#appsworker--the-generic-faceless-configurable-worker-pod), [least secret per process](../../docs/system/security-boundaries.md#invariants).
- **WRK-P10** **Begun work stays with the version that began it.** Another version never goes on with it in the middle, and a release runs exactly the steps that were built for it. That a release keeps the earlier version until its work is over is not built yet, nor is anything that builds those steps.
  For: [durable execution compatibility](../../docs/system/compatibility-and-delivery.md#durable-execution), [artifacts are identified by content](../../docs/system/compatibility-and-delivery.md#rollout), [Story Play](../../packages/domain/story-play/REQUIREMENTS.md) (SP-50).
- **WRK-P11** **What a person erased does not live on in the background.** While a story is written, copies of its text lie in Temporal, the service that keeps track of the work, and in a storage for its long texts. In a release no story is written unless both are declared to drop them in time, 7 days after an erasure at the latest. The Worker asks Temporal whether that is so; nobody asks the storage yet.
  For: [the bound for an erased story](../../docs/system/privacy-and-data-lifecycle.md#bounds), [histories lapse](../../docs/decisions/0016-histories-lapse.md#decision), [Temporal](../../infra/kubernetes/platform/temporal/REQUIREMENTS.md) (TMP-3), [object storage](../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md) (OS-8).
- **WRK-P12** **Everything that writes a story in the background runs here.** That is its passages, its pictures where they are offered, and the regular pass that finds what was left behind and replaces an estimated cost by the supplier's own figure. The text that the writing needs is there as long as it needs it, and whoever has the story open hears of a change.
  For: [Story Play](../../packages/domain/story-play/REQUIREMENTS.md) (SP-50, SP-110, SP-216, SP-221, SP-316), [admitted work survives](../../docs/system/durability-and-recovery.md#required-behavior), [Model Execution](../../packages/ai/model-execution/REQUIREMENTS.md) (MEX-55), [while the Storyteller works](../../docs/product/experience/reading-and-choosing.md#while-the-storyteller-works).

## Interface

### Offers

Nothing imports this app: it is a process.

| Name                                                                                                    | Kind    | Statements                     |
| ------------------------------------------------------------------------------------------------------- | ------- | ------------------------------ |
| `node dist/main.js`, under the role `story-play`                                                        | process | WRK-1, WRK-60, WRK-62          |
| `/livez`, `/startupz`, `/readyz`                                                                        | probes  | WRK-16, WRK-17, WRK-27, WRK-28 |
| `SIGTERM`, `SIGINT`                                                                                     | signals | WRK-18, WRK-19, WRK-76         |
| `worker starting`, `worker stopped`, `worker failed`, and the role's diagnostics                        | records | WRK-34, WRK-36                 |
| `activity started`, `activity completed`, `activity cancelled`, `activity failed`                       | records | WRK-37                         |
| `story attempt ended`                                                                                   | record  | WRK-64                         |
| The metrics of units, sources and drains; their names are in the [README](README.md#logs-and-telemetry) | metrics | WRK-13, WRK-39, WRK-40         |
| One span for a unit                                                                                     | span    | WRK-42, WRK-63                 |

### Errors

What the platform and the operator can tell apart.

| Error                                                                        | Means                                                                                       | What changed                                       | Statements                      |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------- |
| Exit 1, after a line that names settings                                     | A setting is missing, invalid or does not fit another                                       | Nothing: no unit was taken                         | WRK-2, WRK-33, WRK-67 to WRK-70 |
| Exit 1, after `worker failed`, whose fields name the cause of a failed start | The start failed, a source failed or stopped by itself, or a cleanup failed or was given up | Units in hand are offered again (WRK-7)            | WRK-23, WRK-25, WRK-77, WRK-79  |
| The same, after a stop                                                       | Some units had to be stopped at the end of the drain                                        | They are offered again or made good (WRK-7)        | WRK-21, WRK-23                  |
| `503` from `/readyz`                                                         | It has not started, is stopping, or cannot reach what it needs                              | Nothing                                            | WRK-14, WRK-17, WRK-30          |
| `503` from `/livez`                                                          | A source has failed for good                                                                | Nothing by the answer; the process is about to end | WRK-25, WRK-28                  |

### Configuration

Ranges and defaults are in [`src/config/env.schema.ts`](src/config/env.schema.ts); what the policy values are is under [Bounds](#bounds).

| Setting                                                                               | Required                                                                    | Checked by                                                          | Statements                               |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------- |
| `WORKER_ROLE`                                                                         | Yes                                                                         | `readWorkerConfig`                                                  | WRK-1, WRK-44                            |
| `WORKER_ACTIVITY_SLOTS`, `WORKER_WORKFLOW_SLOTS`                                      | No                                                                          | `readWorkerConfig`                                                  | WRK-43, WRK-47, WRK-57                   |
| `WORKER_SHUTDOWN_GRACE_MS`, `WORKER_SHUTDOWN_CANCEL_MS`, `WORKER_SHUTDOWN_CLEANUP_MS` | No                                                                          | `readWorkerConfig`                                                  | WRK-19 to WRK-21, WRK-43, WRK-71, WRK-77 |
| `HEALTH_HOST`, `HEALTH_PORT`, `HEALTH_READY_TIMEOUT_MS`                               | No                                                                          | `readWorkerConfig`                                                  | WRK-27, WRK-30, WRK-43, WRK-70           |
| `TEMPORAL_ADDRESS`, `TEMPORAL_NAMESPACE`, `TEMPORAL_TASK_QUEUE`                       | Yes                                                                         | `readWorkerConfig`                                                  | WRK-46, WRK-82                           |
| `WORKER_DEPLOYMENT_NAME`, `WORKER_BUILD_ID`                                           | Yes                                                                         | `readWorkerConfig`                                                  | WRK-45, WRK-46                           |
| `WORKFLOW_BUNDLE_PATH`                                                                | In staging and production                                                   | `readWorkerConfig`                                                  | WRK-48                                   |
| `PAYLOAD_CODEC_KEYS`                                                                  | Yes                                                                         | `@offscreen/temporal-payloads`                                      | WRK-49                                   |
| `TEMPORAL_HISTORY_RETENTION`, `TEMPORAL_PAYLOAD_EXPIRY`                               | In staging and production                                                   | `readWorkerConfig`                                                  | WRK-67 to WRK-70                         |
| `OFFSCREEN_DEPLOYMENT`                                                                | For scripted writing, previews and inspectors                               | `readWorkerConfig`                                                  | WRK-50, WRK-52, WRK-53, WRK-81           |
| `WRITER_ROUTES`                                                                       | Yes                                                                         | `@offscreen/story-play` and `@offscreen/models`, `readWorkerConfig` | WRK-2, WRK-50, WRK-51                    |
| `MODELS_API_KEY`                                                                      | With a live route                                                           | `readWorkerConfig`                                                  | WRK-51                                   |
| `MODELS_SCRIPT_MODULE`                                                                | With a scripted route                                                       | `readWorkerConfig`, `ScriptModuleClient`                            | WRK-50, WRK-83                           |
| `REDIS_URL`                                                                           | No                                                                          | `@offscreen/cache`                                                  | WRK-31                                   |
| `PREVIEW_REDIS_URL`                                                                   | No; refused outside `development-poc`                                       | `@offscreen/cache`, `readWorkerConfig`                              | WRK-52                                   |
| `DEV_INSPECTORS`                                                                      | No; refused outside `development-poc`                                       | `readWorkerConfig`                                                  | WRK-53                                   |
| `STORYTELLER_REVISION_CACHE`                                                          | No                                                                          | `readWorkerConfig`                                                  | WRK-66                                   |
| `AGENT_TRACING_ENDPOINT`, `AGENT_TRACING_API_KEY`                                     | No                                                                          | nothing yet                                                         | WRK-54                                   |
| `DATABASE_URL` and the bounds of the pool                                             | The first                                                                   | `@offscreen/db`                                                     | WRK-2                                    |
| `OBJECT_STORAGE_*`                                                                    | Yes, two of them                                                            | `@offscreen/object-storage`                                         | WRK-2                                    |
| The settings of telemetry                                                             | [No](../../packages/foundation/observability/REQUIREMENTS.md#configuration) | `readTelemetryConfig`                                               | WRK-33, WRK-72                           |

## Required behavior

A **work source** is one native transport subscription: a Temporal task queue, a RabbitMQ queue, a PostgreSQL table claimed by the Worker, or a later kind.
A **unit** is one piece of work that a source delivers: an Activity or Workflow task, a message, a claimed row.
A **handler** is the package function that performs a unit.

Everything up to [Temporal](#temporal) holds for every role and every source. How each source meets it stands under the name of the source, and what one role adds under [Roles](#roles).

### Role and composition

Constrained by the [law of this application](../../.agents/rules/architecture-boundaries.md#appsworker--the-generic-faceless-configurable-worker-pod).

- **WRK-1** A process runs exactly one role, named by `WORKER_ROLE` from the roles compiled into the app.
  There is no default role, and no role, handler or source is discovered or loaded by name at run time.
  Without the last, a setting could decide which code runs. (for WRK-P9)
- **WRK-3** Handlers are written in packages and registered by the role's composition in the app; the app holds no business rule, table, query, provider call or idempotency rule. (inspection) (for WRK-P9)
- **WRK-4** Each source is hosted with its transport's own SDK consumer, its own concurrency, acknowledgement and recovery options, and is not adapted to an interface shared with other transports. (inspection)
  Without it, a source would get only the guarantees that every transport has. (for WRK-P9)
- **WRK-44** Each deployment of a role holds only that role's credentials and network access; `WORKER_ROLE` is not a security boundary. (inspection) (for WRK-P9)
- **WRK-86** What only one role needs (settings, messages, trace scopes, records) is given to the host by that role; the host names none of it. (not built)
  Without it, a second role could not start without the settings of the first. (for WRK-P9)

### Settings

Constrained by [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials).

- **WRK-2** If `WORKER_ROLE` names no compiled role or any setting is invalid, the process refuses to start before it opens a connection or takes a unit; only WRK-70 has to ask Temporal first.
  It writes the names of the invalid settings to stderr, never their values, and exits nonzero. (for WRK-P7, WRK-P8)
- **WRK-81** If the process is not told which deployment it runs in, it refuses to start. (not built)
  Without it, a release that forgot to say so would write stories without the checks of a release (WRK-48, WRK-67 to WRK-70). (for WRK-P8, WRK-P11)
- **WRK-43** Every cap, time bound and deadline is a setting validated against a fixed range; a value outside it is refused at startup.
  Without it, a slip of a digit could take in more than the process can carry. (for WRK-P3, WRK-P8)
- **WRK-72** The settings of telemetry have the names, values and refusals that [Observability](../../packages/foundation/observability/REQUIREMENTS.md#configuration-reading) gives them (OBS-3, OBS-4), and the process reads none in its own way. (inspection)
  Without it, one setting would mean different things in our applications. (for WRK-P8)

### Claiming and settling units

Constrained by [admitted work survives](../../docs/system/durability-and-recovery.md#required-behavior) and [effect identity](../../docs/system/data-integrity.md#invariants).

- **WRK-5** Any number of processes of the same role and build can serve the same sources at once, without coordinating with each other. (demonstration) (for WRK-P3)
- **WRK-6** A unit is held by at most one process at a time, through the transport's own claim (task dispatch, delivery to one consumer, a row lock or lease).
  The Worker keeps no registry, heartbeat table or other state of its own about which process holds what. (inspection) (for WRK-P1)
- **WRK-7** A unit is acknowledged to its transport only after its handler has returned.
  If the process stops before that, the transport offers the unit again, after its timeout or on the loss of the connection.
  A unit with one try is instead made good by its role's recovery. (demonstration) (for WRK-P1)
- **WRK-8** Delivery is at least once.
  Every handler can read its unit's stable identity and attempt number from the transport, so that the handler's owner can deduplicate the effects of a repeated delivery. (inspection) (for WRK-P1)
- **WRK-9** Where a source's signal can be lost (a notification without a durable record behind it), the signal only wakes the Worker; units are claimed from a durable record. (inspection)
  Without it, work whose signal was lost would never be done. (for WRK-P1)

### Unit failure

Constrained by [retries](../../docs/system/durability-and-recovery.md#required-behavior) and by poison-message handling in the [law of this application](../../.agents/rules/architecture-boundaries.md#appsworker--the-generic-faceless-configurable-worker-pod).

- **WRK-10** Every unit runs under a bounded execution time, set by its role or its transport.
  When it is exceeded, the handler is cancelled and the unit fails. (inspection) (for WRK-P4)
- **WRK-11** A handler is told of cancellation, whether it comes from shutdown, from its transport or from its time bound, and the Worker waits for the handler to settle within the shutdown bounds (WRK-21). (demonstration) (for WRK-P2, WRK-P4)
- **WRK-12** A failure the handler reports fails only that unit.
  The host passes the handler's classification to the transport unchanged: a failure marked non-retryable is never retried, and the host never retries a unit by itself. (inspection) (for WRK-P4)
- **WRK-13** A unit that exhausts its retries, or that cannot be decoded, ends in its transport's dead-letter or terminal failed state, and is counted by source and role.
  It is never dropped silently and never offered again without bound. (for WRK-P4)

### Dependencies

Constrained by backpressure in the [law of this application](../../.agents/rules/architecture-boundaries.md#appsworker--the-generic-faceless-configurable-worker-pod) and by [health](../../docs/system/observability-and-operability.md#health).

- **WRK-14** A required dependency is one without which no unit of the role can succeed.
  While one is unreachable, readiness is false. (for WRK-P5)
- **WRK-15** Where a transport can stop delivering to a consumer natively, the Worker stops intake from that source while a required dependency is unreachable, and resumes when it is reachable again. (inspection)
  Without it, an outage would use up the tries of work that has nothing wrong. (for WRK-P5)
- **WRK-84** Where a transport cannot stop delivering, a unit that fails on a required dependency is returned to it as retryable, and it retries the unit after its backoff, unless it has only one try (WRK-7). (inspection)
  Without it, a short outage would end work for good. (for WRK-P1)
- **WRK-31** An optional dependency (the cache, the preview channel, telemetry, agent tracing) never makes the process unready or not live, and its failure never stops the role. (inspection) (for WRK-P5)

### Start and stop

Constrained by lifecycle in the [law of this application](../../.agents/rules/architecture-boundaries.md#appsworker--the-generic-faceless-configurable-worker-pod) and by [no masking by automatic restart](../../docs/system/durability-and-recovery.md#required-behavior).

- **WRK-16** Startup reports started only after the role has started and every source has begun taking units. (for WRK-P5)
- **WRK-17** Readiness is true only while the process has started, every source is taking units and no shutdown has begun. (for WRK-P5)
- **WRK-18** One owner in the process handles SIGTERM and SIGINT. (inspection)
  Without it, a library could end the process before its work is finished. (for WRK-P2)
- **WRK-19** On SIGTERM or SIGINT, readiness turns false at once and no source asks for a further unit.
  Units in flight then have until the drain deadline to finish. (for WRK-P2)
- **WRK-76** A signal that comes before the role has been composed and its sources opened ends the start with exit status zero once the step in hand has returned, and no unit is taken; if that step fails, WRK-23 holds.
  Without it, a container starts on, and its kill cuts off what it took. (for WRK-P2)
- **WRK-20** The drain deadline exceeds the longest execution time bound (WRK-10) of the role's units; a shorter deadline is refused at startup. (for WRK-P2)
- **WRK-21** At the drain deadline, the units still in flight are cancelled and given a further bounded time to settle, after which the process stops them.
  A unit not acknowledged by then is offered again by its transport (WRK-7). (for WRK-P2)
- **WRK-22** When the sources have stopped, the process closes its health surface, its role's resources and its transport connections, then flushes telemetry, then exits.
  Without this order, a unit could lose its database while it still runs, or the last records be missing. (for WRK-P2, WRK-P6)
- **WRK-23** The process exits zero only after a shutdown that drained every unit, or a start that a signal ended (WRK-76).
  A fatal error, a failed cleanup or one given up (WRK-77), a failure to load the host, or a shutdown that had to stop units (WRK-21) exits nonzero. (for WRK-P5)
- **WRK-25** A source that fails beyond its SDK's own recovery, or that stops taking units without a shutdown having begun, is fatal: the process exits nonzero and does not restart anything in process; the orchestrator restarts it. (for WRK-P5)
- **WRK-80** If an error reaches nobody who handles it, the process writes one fixed record without anything of the error, sends its telemetry and exits nonzero. (not built)
  Without it, the text of the error, which can hold a person's words, is printed as it is. (for WRK-P5, WRK-P7)

### Health

Constrained by [health](../../docs/system/observability-and-operability.md#health).

- **WRK-27** The health surface answers `GET /livez`, `/startupz` and `/readyz` with 200 or 503 and no body, and every other path with 404, on the configured host and port; the host defaults to loopback. (for WRK-P5)
- **WRK-28** `/livez` is 200 unless a source has failed; it never depends on a remote dependency.
  Without the last, an outage of the database would restart every process. (for WRK-P5)
- **WRK-30** A readiness check answers within a fixed bound.
  One that fails, throws or does not finish in time answers 503. (for WRK-P5)
- **WRK-32** A failure while answering a health request ends only that response; it never becomes an unhandled rejection or stops the process. (for WRK-P5)

### Records and metrics

Constrained by [telemetry](../../docs/system/observability-and-operability.md#telemetry), [bounded vocabularies](../../docs/system/observability-and-operability.md#invariants) and [no private content in telemetry](../../docs/system/privacy-and-data-lifecycle.md#invariants). Export and the metrics of the runtime are [Observability](../../packages/foundation/observability/REQUIREMENTS.md)'s.

- **WRK-33** The process starts telemetry before it loads the host, under the producer identity `game-worker`, the name by which the operator's views know it.
  A telemetry setting that is invalid or cannot start refuses startup before the host loads, with a fixed line on stderr.
  Without this order, what the host loads would not be measured. (for WRK-P6, WRK-P8)
- **WRK-34** The process records `worker starting` when the host begins, and then either `worker stopped` or `worker failed`. (for WRK-P6)
- **WRK-79** When a start fails, `worker failed` also names what failed, from a fixed list: the settings, or what could not be opened or reached, with a known code where there is one.
  It holds nothing of the error itself.
  Without it, an operator cannot tell a refused setting from a Temporal that cannot be reached. (for WRK-P6)
- **WRK-35** Every log record has a fixed message and bounded fields.
  No record carries an error's name, message, stack or cause, or any content of the work.
  This includes what the SDK of a transport logs. (for WRK-P7)
- **WRK-36** When a role reports trouble of its own, such as a lost connection, the message is written only when it is one that the role declared; any other is written as `worker diagnostic`. (for WRK-P7)
- **WRK-89** Each report of a Redis connection of a role ([CA-9, CA-60](../../packages/foundation/cache/REQUIREMENTS.md#outage-report)) writes one record, whose fixed message names the connection and the reported word.
  The record of `restored` is at info level, and every other at error.
  Without it, an operator could not tell what failed, or that it is over. (for WRK-P6)
- **WRK-37** Each unit writes one record when it starts and one when it ends, as completed, cancelled or failed, both with its role, source, unit kind, unit identity and attempt number.
  A failed unit is recorded at error level and every other record at info, whatever outcome fields the handler adds. (for WRK-P6)
- **WRK-39** For each source, metrics report the units in flight and the cap, the units ended by outcome (completed, cancelled, or failed and then either retried or dead-lettered), their execution duration and, where the transport exposes it, their wait before starting.
  Labels are role, source and unit kind; names follow the OpenTelemetry messaging conventions where one exists. (for WRK-P6)
- **WRK-40** Metrics report the process lifecycle: the drain duration, units stopped at the end of a drain, and changes of each source's connection state. (for WRK-P6)
- **WRK-41** The process reports its database pool and, in development, the duration of its queries, when its role uses the database ([OBS-15, OBS-18](../../packages/foundation/observability/REQUIREMENTS.md#required-behavior)). (inspection) (for WRK-P6)
- **WRK-42** When a unit carries trace context, the Worker continues that trace with one span for the unit, and the unit's log records carry the trace and span identity.
  A unit without trace context starts a new trace. (for WRK-P6)
- **WRK-63** The process exports the spans of its own unit scope and of the scopes that its role declares, and of no other scope.
  Without it, the span of a library could carry content out. (for WRK-P7)

### Build compatibility

Constrained by [recorded shape changes](../../docs/system/compatibility-and-delivery.md#durable-execution).

- **WRK-45** Where a transport routes units by build, the process declares its build, and units pinned to another build are never run by it.
  A process without a declared build identity refuses to start. (for WRK-P10)

### Temporal

How the one source of today meets the statements above. A further source is written here with the first role that uses it.

- **WRK-46** A Temporal source polls one task queue in one namespace, for the role's Activities and Workflows, with Worker Versioning on and pinned by default to the process's deployment name and build identity (WRK-45). (for WRK-P10)
- **WRK-82** The Worker polls the queue that `TEMPORAL_TASK_QUEUE` names, and no package exports a name for one. (inspection)
  Whoever starts Workflows, as the API does, names the queue in a setting of its own, so a deployment sets both to the same value.
  Without it, work would wait on a queue that no process polls. (for WRK-P9)
- **WRK-47** Its caps are the Activity and Workflow task slots, and its drain deadline is the SDK's shutdown grace time. (for WRK-P2, WRK-P3)
- **WRK-73** A unit that Temporal hands out after the signal, in answer to a request for work that the process had already sent, is normally not begun.
  It is offered again after its timeout, or, with one try, made good by its role's recovery.
  One that is begun drains (WRK-19). (analysis) (for WRK-P1)
- **WRK-48** In staging and production, Workflows run from a prebuilt bundle; a missing bundle path is refused at startup.
  Without it, a release would put its Workflows together when it starts, and nobody would have tested the result. (for WRK-P10)
- **WRK-49** Its client and worker use the one data converter ([TP-23](../../packages/foundation/temporal-payloads/REQUIREMENTS.md#required-behavior)). (inspection)
  Without it, texts would lie readable in Temporal, or work could not be begun because its input cannot be read. (for WRK-P1, WRK-P7)
- **WRK-87** While an Activity with a heartbeat limit runs, the Worker heartbeats for it six times within that limit, so that no handler has to.
  These heartbeats bring the handler the cancellation of its Workflow (WRK-11).
  Without it, running work would be taken as lost and offered again, and a cancel could not stop it. (for WRK-P1, WRK-P4)
- **WRK-88** An Activity whose Workflow set no heartbeat limit gets no heartbeat from the Worker.
  Without it, the Worker would beat without pause for a limit of 0, which is how Temporal reports none. (for WRK-P3)
- **WRK-59** A Workflow passes the trace context it was started with (`_tracer-data`, [API-69](../api/REQUIREMENTS.md#what-is-recorded)) on to each Activity it schedules, unchanged, so that the Activity's unit continues the trace of the request that started the execution (WRK-42).
  The Workflow makes no span of its own. (not built) (for WRK-P6)
- **WRK-75** Of a record of the SDK or its native Core, only the fixed part of its message, the identity, attempt, duration and state of the unit or Worker, the part of Core it came from, its own time and a failed call's gRPC status name are written.
  What a handler logs through the SDK is not written. (for WRK-P7)

### Roles

Story Play is the one role. It runs the Workflows and Activities of [Story Play](../../packages/domain/story-play/REQUIREMENTS.md), and the image job's Activities of [Image Jobs](../../packages/ai/image-jobs/REQUIREMENTS.md#required-behavior), on Temporal, and the rest of this section and the four after it are its own.
An **attempt** is one try at writing a passage. **Recovery** is the regular pass over the attempts that were left behind.

- **WRK-60** The role registers the attempt Workflow and Activities and the recovery Workflow and Activity.
  At start it ensures Story Play's recovery schedule on its task queue ([SP-110](../../packages/domain/story-play/REQUIREMENTS.md)); the Workers of a deployment may all do so.
  A schedule that cannot be ensured fails startup.
  Without the schedule, a story whose start was lost would never go on. (for WRK-P12)
- **WRK-62** Where illustrations are offered, the role also registers the image job's Activities ([IMJ-69](../../packages/ai/image-jobs/REQUIREMENTS.md#required-behavior)) with Story Play's answers; they tell a story's readers when an illustration is shown or failed.
  The illustration Workflow is always registered; it never runs against a Worker without its Activities, because the API starts it only where illustrations are offered. (for WRK-P12)
- **WRK-65** For each of its writer routes, the role gives Story Play's recovery the way to read that supplier's records, so that estimated costs are corrected from them ([MEX-55](../../packages/ai/model-execution/REQUIREMENTS.md)). (inspection) (for WRK-P12)
- **WRK-66** `STORYTELLER_REVISION_CACHE`, `on` unless it says `off`, decides whether the process keeps built-in storytellers in memory ([SP-239](../../packages/domain/story-play/REQUIREMENTS.md)). (no reason found)
- **WRK-71** The smallest drain deadline the role accepts lies above the longest try of a part of an attempt ([SP-258](../../packages/domain/story-play/REQUIREMENTS.md)), and not only above the deadline of the turn.
  Without it, WRK-20 would not hold for a model call that is settled after the deadline. (for WRK-P2)

### Who writes, live or scripted

Constrained by [scripted and live spending are separate](../../docs/system/financial-integrity.md#required-behavior).

- **WRK-51** No writer route has a default, and a live route is accepted only with a provider key.
  Without the first, a forgotten setting could spend money. (for WRK-P8)
- **WRK-50** A scripted writer route is accepted only in the `development-poc` deployment, and only with a `MODELS_SCRIPT_MODULE` ([scripted mode is development-only](../../packages/domain/story-play/REQUIREMENTS.md), SP-120).
  Without it, people would be told made-up stories. (for WRK-P8)
- **WRK-83** A script module is accepted only when it exports `script`, which answers a request in place of a supplier, and `generation`, which tells what such an answer cost, as a supplier's own record does for an estimated cost ([MOD-22](../../packages/ai/models/REQUIREMENTS.md)). (for WRK-P8)

### What developers see

Constrained by [development and release separation](../../docs/system/security-boundaries.md#development-and-release-separation).

- **WRK-52** A preview channel is accepted only in the `development-poc` deployment, and only with a Redis user other than the cache's ([0009](../../docs/decisions/0009-redis-progress-hints.md#decision)).
  Without the second, whoever may use the cache could read stories as they are written. (for WRK-P7)
- **WRK-53** Development inspectors are accepted only in the `development-poc` deployment ([development inspection](../../packages/domain/story-play/REQUIREMENTS.md), SP-142). (for WRK-P7)
- **WRK-54** Agent tracing starts only in the `development-poc` deployment, after the role has started.
  Absent settings leave it off; invalid settings or a failed start leave it off with a fixed diagnostic, and the role keeps running. (not built) (for WRK-P5, WRK-P6)
- **WRK-55** When tracing is on, each Activity of the role reaches the tracer, and tracing is shut down after the rest of the role's resources are closed. (not built) (for WRK-P6)

### What an attempt leaves

Constrained by [Storyteller attempts are observable in development](../../docs/system/observability-and-operability.md#telemetry).

- **WRK-64** Each attempt-end report of Story Play ([SP-224](../../packages/domain/story-play/REQUIREMENTS.md)) is one record `story attempt ended` with exactly the report's fields, at info level for `published` and warn level otherwise.
  Written during a unit, it is in the unit's trace and carries the identity of the span it was written under. (for WRK-P6)
- **WRK-78** The role declares two scopes for export (WRK-63): `offscreen.story-play` ([SP-223](../../packages/domain/story-play/REQUIREMENTS.md)) and `offscreen.model-execution` ([MEX-53](../../packages/ai/model-execution/REQUIREMENTS.md#best-effort)).
  Without it, a developer would see that an attempt took minutes and not in which call. (for WRK-P6)
- **WRK-90** The role gives Story Play the process's logger, so that what its packages log ([SP-344](../../packages/domain/story-play/REQUIREMENTS.md)) is a record of the process. (for WRK-P6)

### Copies of an erased story

Constrained by the [bound for an erased story](../../docs/system/privacy-and-data-lifecycle.md#bounds).

- **WRK-67** In staging and production, the role starts only when told how long execution histories are kept (`TEMPORAL_HISTORY_RETENTION`) and when their stored payloads expire (`TEMPORAL_PAYLOAD_EXPIRY`), as `72h` or `3d`.
  Without it, an erased story could live on in a history or a stored payload that nobody ever deletes. (for WRK-P11)
- **WRK-68** In staging and production, the role refuses to start when the longest execution that Story Play starts for an attempt or an illustration, the longer of the two periods of WRK-67 and one day for the deletion itself are together longer than the [bound for an erased story](../../docs/system/privacy-and-data-lifecycle.md#bounds). (for WRK-P11)
- **WRK-69** In staging and production, the role refuses to start unless stored payloads expire later than that longest execution and the time its history is kept, taken together.
  Without it, a running turn could lose the text it still needs, or a kept history could no longer be read. (for WRK-P12)
- **WRK-70** In staging and production, the role refuses to start unless Temporal itself reports the declared retention for its namespace, within `HEALTH_READY_TIMEOUT_MS`.
  Without it, a namespace whose retention was changed by hand, or never applied, would pass WRK-67 to WRK-69. (for WRK-P11)

## Services

Three services. All three live as long as the process.

| Service                  | Responsible for                                                                                                                          | Statements                                                                                                                                                 | May call                 | Not its job                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------- |
| `WorkerHostService`      | The life of the process: telemetry around everything, the role's start, health, the stop a signal asks for, orderly stop and exit status | WRK-1, WRK-2, WRK-14, WRK-16 to WRK-19, WRK-21 to WRK-23, WRK-25, WRK-27, WRK-28, WRK-30 to WRK-36, WRK-63, WRK-64, WRK-72, WRK-76, WRK-77, WRK-79, WRK-80 | `TaskQueueService`       | The Temporal SDK, composing a role, or what is recorded about a unit                    |
| `TaskQueueService`       | A Temporal task queue: its worker and connection, caps, build and shutdown bounds, each Activity's heartbeats and its observation        | WRK-4, WRK-6 to WRK-8, WRK-10 to WRK-12, WRK-15, WRK-84, WRK-45 to WRK-47, WRK-49, WRK-57, WRK-59, WRK-75, WRK-82, WRK-87, WRK-88                          | `UnitObservationService` | Signals, health or closing the role's resources                                         |
| `UnitObservationService` | What is recorded of units: each unit's span, records, metrics and end, and the metrics of its source                                     | WRK-13, WRK-37, WRK-39, WRK-40, WRK-42, WRK-74                                                                                                             | none                     | Anything of one transport: how a Temporal Activity names itself or fails is the queue's |

`WorkerHostService` starts before the code it hosts may be loaded (WRK-33), so it is given a loader in its constructor and calls the `TaskQueueService` that the loaded wiring creates.

The other statements hold for the unit as a whole and no service carries them. The settings are refused by the rules in `config/`, the role's statements are met by its composition in `roles/`, and the rest by the Worker's design and deployment.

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

| File                                                 | Its job                                                                                                                                                                                                | Must not hold                                                                                                                              |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `main.ts`                                            | The process entry: listens for `SIGTERM` and `SIGINT` before it loads anything else (WRK-18, WRK-76), then creates the host and starts it on the process's environment                                 | Telemetry, the exit status or a `catch`: `host/worker-host.service.ts`                                                                     |
| `worker.module.ts`                                   | `createWorkerHost`: the host with telemetry's start, the health client, the exit that `main.ts` gives it and the loader of `hosting.module.ts`, which it imports only dynamically                      | A static import of anything that loads Pino, PostgreSQL, Redis or the Temporal SDK: `hosting.module.ts`                                    |
| `hosting.module.ts`                                  | What is loaded once telemetry has started: the `game-worker` logger, the settings reader, the compiled roles by name (WRK-1) and `createTaskQueue`                                                     | What one role is built from: `roles/story-play.module.ts`                                                                                  |
| `config/env.schema.ts`                               | The environment's shape, each cap, bound and default with its range (WRK-43), and the `WorkerConfig` type                                                                                              | A refusal that reads two settings: `config/env.rules.ts`                                                                                   |
| `config/env.rules.ts`                                | `readWorkerConfig`: the environment to `WorkerConfig`, or a refusal naming the invalid settings, also those that do not fit together (WRK-20, WRK-48, WRK-50 to WRK-53, WRK-67 to WRK-69); `isRelease` | The range of one setting: `config/env.schema.ts`                                                                                           |
| `config/env.errors.ts`                               | `ConfigurationError`, a refusal whose message is safe to print; it imports nothing, so the host can know it before telemetry starts                                                                    | A message holding a setting's value                                                                                                        |
| `host/worker-host.service.ts`                        | `WorkerHostService`: its row under Services, with the lifecycle, diagnostic and attempt-end records                                                                                                    | `Worker.create` or a connection to Temporal: `host/queue/`; the HTTP exchange: `host/health.server.ts`                                     |
| `host/worker-host.types.ts`                          | What the host takes from outside itself: the loaded composition, the role diagnostic sink and the attempt-end sink                                                                                     | The role the queue runs: `host/queue/task-queue.types.ts`                                                                                  |
| `host/worker-record.rules.ts`                        | The declared role messages (WRK-36), the fields of a failed start (WRK-79), the level of an attempt-end record (WRK-64) and the exported trace scopes (WRK-63, WRK-78)                                 | The record of a unit: `host/queue/observation/unit-record.mapper.ts`                                                                       |
| `host/startup.errors.ts`                             | `CannotReachError`: what a start could not open or reach (WRK-79)                                                                                                                                      | The record of it: `host/worker-record.rules.ts`                                                                                            |
| `host/stop.state.ts`                                 | One shutdown: whether it was asked for, its deadline, whether it expired and how long it took                                                                                                          | The signal listeners and the call that drains the queue: `main.ts` and `host/worker-host.service.ts`                                       |
| `host/health.server.ts`                              | The health surface's HTTP server, which answers from the probes it is given, each readiness check bounded (WRK-27, WRK-30, WRK-32)                                                                     | What makes the process live or ready: `host/worker-host.service.ts`                                                                        |
| `host/queue/task-queue.service.ts`                   | `TaskQueueService`: its row under Services, with the source's report of itself                                                                                                                         | A direct SDK call: `host/queue/temporal-worker.client.ts`; how an Activity's failure ends: `host/queue/activity-outcome.rules.ts`          |
| `host/queue/activity-heartbeat.state.ts`             | `ActivityHeartbeat`: the heartbeats of one Activity attempt while its handler runs, or none where no limit is set (WRK-87, WRK-88)                                                                     | Which Activity has a limit: the Workflow that schedules it, in its package                                                                 |
| `host/queue/task-queue.types.ts`                     | `HostedRole`: what a role gives the queue and the host, namely activities, converter, Workflows path, start, readiness check and close                                                                 | A type of one role's package: `roles/`                                                                                                     |
| `host/queue/temporal-worker.client.ts`               | The Temporal Worker SDK: installs its runtime, logger and Core metrics, connects, creates the Worker, asks whether the frontend serves, and reports units the SDK could not run                        | The queue's name, caps or versioning: `host/queue/task-queue.service.ts`                                                                   |
| `host/queue/sdk-record.rules.ts`                     | What is kept of a record the Temporal SDK or its Core logs, or that nothing is (WRK-75)                                                                                                                | Writing it: `host/queue/temporal-worker.client.ts`                                                                                         |
| `host/queue/activity-unit.mapper.ts`                 | A Temporal Activity as a unit: its identity, how long it waited and the trace context it carries                                                                                                       | Whether a failure is retried: `host/queue/activity-outcome.rules.ts`                                                                       |
| `host/queue/activity-outcome.rules.ts`               | How a failed Activity ends: cancelled, retried or dead-lettered, and whether the drain stopped it                                                                                                      | Reading the clock or a header: the caller passes the time; headers are `host/queue/activity-unit.mapper.ts`                                |
| `host/queue/trace-context.workflow.ts` (not built)   | The Workflow interceptor that passes `_tracer-data` on to each Activity unchanged (WRK-59)                                                                                                             | A span, a timer or a business step                                                                                                         |
| `host/queue/observation/unit-observation.service.ts` | `UnitObservationService`: each unit's span and start and end records, the unit, source and drain metrics, and the count of units that could not run                                                    | Anything naming Temporal: `host/queue/`                                                                                                    |
| `host/queue/observation/unit.types.ts`               | A unit's identity and end, a source's labels and probes, the Worker's instrumentation scope and the duration buckets                                                                                   | A role's or a transport's types                                                                                                            |
| `host/queue/observation/unit-record.mapper.ts`       | A unit's start or end as one log record: its level, message and fields (WRK-37)                                                                                                                        | Writing the record: `host/queue/observation/unit-observation.service.ts`                                                                   |
| `roles/story-play.module.ts`                         | `createStoryPlayRole`: the role's connections, each route's model, made by Models from its settings with the key or the script, Story Play's services, their readiness check and the order of closing  | What a setting means or whether it is accepted: `roles/story-play-settings.rules.ts` and `config/`; Redis: `roles/story-notices.client.ts` |
| `roles/story-play-config.mapper.ts`                  | The role's connections and settings as Story Play's configuration (WRK-53, WRK-64, WRK-66, WRK-90)                                                                                                     | Opening or closing a connection: `roles/story-play.module.ts`                                                                              |
| `roles/story-play-workload.module.ts`                | `createStoryPlayWorkload`: the Workflows file and Activities the role registers, and its recovery schedule at start (WRK-60, WRK-62)                                                                   | Opening a connection: `roles/story-play.module.ts`                                                                                         |
| `roles/history-retention.client.ts`                  | `HistoryRetentionClient`: asks Temporal how long the namespace keeps a history (WRK-70)                                                                                                                | The refusal of a start: `roles/history-retention.rules.ts`                                                                                 |
| `roles/history-retention.rules.ts`                   | Whether the retention that Temporal reports is the declared one, and the refusal when it is not (WRK-70)                                                                                               | Asking Temporal: `roles/history-retention.client.ts`                                                                                       |
| `roles/story-play-settings.rules.ts`                 | The database settings and `requireSetting` for a missing `MODELS_API_KEY` (WRK-51), each refusal naming its setting, also when Models refuses a route (WRK-2)                                          | How a model is called, limited or priced: `@offscreen/models`; loading the script module: `roles/script-module.client.ts`                  |
| `roles/story-notices.client.ts`                      | `StoryNoticesClient`: the cache's client and the previews' own, connected in the background, each failure a fixed diagnostic; a story's hint (WRK-31, WRK-52)                                          | What a preview message holds: `@offscreen/story-play/inspection`                                                                           |
| `roles/script-module.client.ts`                      | Loads the configured script module and checks that it and its answers have the shape of a provider's (WRK-83)                                                                                          | Which deployment may script: `config/env.rules.ts`                                                                                         |
| `roles/script-module.types.ts`                       | `ScriptedAnswers`: what a loaded script module gives                                                                                                                                                   | Loading or checking it: `roles/script-module.client.ts`                                                                                    |

## Owned data

None: a unit is held by its transport and by its handler's store, and what the process remembers ends with it (WRK-56).

## Invariants

- **WRK-56** The Worker owns no business table and no work state that must outlive the process: everything needed to resume a unit is held by its transport or by its handler's store, so a process may be killed at any point. (inspection) (for WRK-P1)
- **WRK-85** Telemetry never changes the outcome of a unit ([OBS-29](../../packages/foundation/observability/REQUIREMENTS.md#invariants)). (inspection) (for WRK-P5)

## Bounds

- **WRK-57** **Limit:** for each source, the units in flight never exceed its cap.
  The Worker takes a unit only when it has a free slot; the remaining units stay with the transport, and no unbounded in-memory buffer of units exists. (inspection) (for WRK-P3)
- **WRK-77** **Limit:** closing the role's resources and connections ends within `WORKER_SHUTDOWN_CLEANUP_MS`, 20 s unless set; the process then still sends its telemetry ([OBS-14](../../packages/foundation/observability/REQUIREMENTS.md)) and exits nonzero.
  Of [the release's](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#workloads-and-rollout) 420 s, the drain (360), cancellation (30), this and telemetry (5) leave 5.
  Without it, a hanging connection holds the process until it is killed. (for WRK-P2)
- **WRK-58** **Limit:** the drain deadline, the cancellation time of WRK-21, the cleanup and the sending of telemetry together stay below the orchestrator's termination grace period, so the process is never killed before it exits. (analysis) (for WRK-P2)

The policy values are defaults in [`src/config/env.schema.ts`](src/config/env.schema.ts). Caps are fixed settings; resource-based slot control is adopted only where the SDK provides it.

| Policy value                 | Value                                                                   | Serves                 |
| ---------------------------- | ----------------------------------------------------------------------- | ---------------------- |
| `WORKER_ACTIVITY_SLOTS`      | 20 (1 to 500)                                                           | WRK-47, WRK-57         |
| `WORKER_WORKFLOW_SLOTS`      | 40 (2 to 500)                                                           | WRK-47, WRK-57         |
| `WORKER_SHUTDOWN_GRACE_MS`   | The deadline of a Story Play turn plus 60 s (above WRK-71, to one hour) | WRK-19, WRK-20, WRK-71 |
| `WORKER_SHUTDOWN_CANCEL_MS`  | 30 s (1 s to 10 min)                                                    | WRK-21                 |
| `WORKER_SHUTDOWN_CLEANUP_MS` | 20 s (1 s to 10 min)                                                    | WRK-77                 |
| `HEALTH_READY_TIMEOUT_MS`    | 2 s (0.1 to 60 s)                                                       | WRK-30, WRK-70         |

## Best effort

- **WRK-74** The records, metrics and traces of units may be lost, as every signal may ([OBS-33](../../packages/foundation/observability/REQUIREMENTS.md#best-effort)).
  Losing them never obstructs a unit. (inspection) (for WRK-P5)

## Concerns

| Concern                   | Answer                                                                                                            |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Authorization             | None: nobody asks this process for anything but its health; what a unit may do is decided by its handler's owner. |
| Untrusted input           | WRK-2, WRK-13, WRK-83; what a unit carries is checked by its converter and its handler                            |
| Secrets and personal data | WRK-2, WRK-35, WRK-36, WRK-44, WRK-49, WRK-52, WRK-63, WRK-75, WRK-80                                             |
| Concurrent calls          | WRK-5, WRK-6, WRK-60                                                                                              |
| Repetition and retry      | WRK-7, WRK-8, WRK-12, WRK-13                                                                                      |
| A dependency fails        | WRK-14, WRK-15, WRK-84, WRK-25, WRK-28, WRK-31, WRK-54, WRK-70, WRK-79                                            |
| Atomicity                 | None: it writes no record of the work; WRK-7 says when a unit counts as done.                                     |
| Retention and erasure     | WRK-67 to WRK-70: nothing is stored here; the copies in Temporal and beside it lapse in time                      |
| Telemetry                 | WRK-33 to WRK-37, WRK-39 to WRK-42, WRK-59, WRK-63, WRK-64, WRK-74, WRK-75, WRK-78 to WRK-80, WRK-85, WRK-90      |
| Paid or external calls    | WRK-3, WRK-50, WRK-51, WRK-65: the app calls no provider itself; its role's packages hold a paid call to once     |

## Not required

- Exactly-once effects and business idempotency: the handler's owner, under [data integrity](../../docs/system/data-integrity.md).
- How often a unit is tried, how long a kind of unit may take and what counts as retryable: the role's package.
- How many processes run, and scaling on backlog: the deployment ([the application chart](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md)).
- Schedules and timers: periodic work of one step is a CronJob of the release definition, not a role ([P9](../../docs/architecture/solution-strategy.md#p9-background-work-gets-the-mechanism-of-its-kind)); a pass over Temporal's executions uses Temporal's own schedule (WRK-60).
- A scheduler of its own, a common interface, envelope or retry engine for all transports: the [law of this application](../../.agents/rules/architecture-boundaries.md#appsworker--the-generic-faceless-configurable-worker-pod) refuses them.
- Order between units, unless a source states it for a role.
- Receiving external events over HTTP, such as payment webhooks: the [API](../api/REQUIREMENTS.md) (API-71).

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** of wrong settings, a start names only those that its first check finds; those of the database and of object storage come one start later. Decides: the tech lead, how. Waits: WRK-P8.
- **Defect:** an error that nobody handles is printed by Node, or by the Temporal SDK, with its whole text, and what was not yet sent of telemetry is lost. The [system](../../docs/system/privacy-and-data-lifecycle.md#invariants) keeps the message of an exception out of every log. The API ends in order in the same case ([API-60](../api/REQUIREMENTS.md#start-and-stop)). Decides: the tech lead, how. Waits: WRK-P7, WRK-80.
- **Defect:** with a live route and `OFFSCREEN_DEPLOYMENT` unset, the Worker skips the checks of a release instead of refusing to start. Decides: the tech lead, how. Waits: WRK-P8, WRK-81.
- **Defect:** a rollout of a new build leaves no Worker of the old one, so a turn that outlives the drain waits until the limit of its execution ([WL-36, the chart's](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#open-questions)). Waits: WRK-P10.
- **Defect:** WRK-48 demands a prebuilt Workflow bundle for a release and nothing builds one ([IMG-7](../../infra/images/REQUIREMENTS.md)), so nothing ensures that such a bundle holds the failure converter ([TP-9](../../packages/foundation/temporal-payloads/REQUIREMENTS.md#failures)). Decides: the tech lead, how. Waits: WRK-P10, WRK-48.
- **Defect:** the generic part knows its one role. The host writes the record of WRK-64, holds the messages and the scopes that Story Play declares (WRK-36, WRK-78) and takes a type from its package, and every process is asked for Story Play's settings. A second role could not start without them. Decides: the tech lead, how. Waits: WRK-P9, WRK-86.
- **Defect:** when a notice to a story's readers cannot be sent, the operator reads only `worker diagnostic`. The role reports `story notice not sent`, which is not among its declared messages. [Story Play](../../packages/domain/story-play/REQUIREMENTS.md) (SP-180) wants that logged. Decides: the tech lead, how. Waits: WRK-P6, WRK-36.
- **Defect:** when the text of a Workflow or an Activity cannot be read, the operator sees that units of a type fail, but not why. WRK-75 drops the error, and Temporal shows only `Encoded failure`. Target: the record names the fixed type of the error, such as `PayloadDecodeError`, and never its text. Decides: the tech lead. Waits: WRK-P6, WRK-75.
- **Defect:** neither the memory of Node.js nor the number of Workflows that the Temporal SDK keeps is set, while the Pod may use 1 GB and an idle Worker took about 590 MB. Together they can pass the limit, the Pod is ended at once and up to 20 pieces of work begin again or are lost. This was calculated, not observed. Decides: the tech lead, after a measurement under full load. Waits: WRK-P3, WRK-57 ([#359](https://github.com/DenisSkulovic/offscreen-rpg/issues/359)).
- **Defect:** of all that the Temporal SDK reports about itself, one figure is used, so how long work waits, how many requests to Temporal fail and how full its memory is reach nobody. The name of that one figure is tested only against a stand-in, so a renaming would stop the count unnoticed. Decides: the tech lead, how. Waits: WRK-13 ([#360](https://github.com/DenisSkulovic/offscreen-rpg/issues/360)).
- **Defect:** the process opens two connections to Temporal where one may do. Decides: the tech lead, how ([#360](https://github.com/DenisSkulovic/offscreen-rpg/issues/360)).
- **Defect:** nearly every passage that is being written at a release fails when its time is up, although its calls were paid: the old Worker finishes only the step in hand and leaves, and a begun passage stays with the version that began it. Nothing makes the new version the current one either, nor the older one when going back. This was read from the code; no release was tried. Recommended: Temporal's own controller for Worker versions, if it suits our server and Helm. Decides: the tech lead, how. Waits: WRK-P10, WRK-48 ([#358](https://github.com/DenisSkulovic/offscreen-rpg/issues/358)).
- **Defect:** the integration test of a started process once did not get an answer on `/readyz` within 20 seconds, and the cause is unknown. A failure now shows what the Worker printed; a longer wait or a retry would only hide the cause. Decides: the tech lead, from the next failure. Waits: WRK-22 ([#156](https://github.com/DenisSkulovic/offscreen-rpg/issues/156)).

### Questions for the owner

None was found: nothing open here is for the owner to decide.

### For the tech lead to find out

- **Needs clarification:** is the Worker's connection to Temporal to wait less long between its tries? By default it waits up to 2 minutes, so after a long outage the starts of the recovery pass can lag by a pass or two. Recommended: at most 5 seconds, as the API does (API-110). Decides: the tech lead. Waits: WRK-P12.
- **Needs clarification:** the memory and event-loop objective: at its configured caps, under a sustained full backlog, the process stays below its memory limit and its event-loop delay below a target. The owner wants the objective; its numbers come from a load test of the role. Decides: the tech lead, after the test. Waits: WRK-P3, WRK-57.
- **Needs clarification:** does an operator need the record, the span and the figures of WRK-37, WRK-39 and WRK-42 for a Workflow task too? By our words it is a unit, but only an Activity gets them; of a Workflow task only a failure is counted (WRK-13). Recommended: no, because it is one short decision between two Activities, and there are many. Then the three statements say so. Decides: the tech lead. Waits: WRK-37, WRK-39, WRK-42.
- **Needs clarification:** may a refusal repeat the name of a supplier? The one for a route whose model names another supplier than its transport does ([MOD-181](../../packages/ai/models/REQUIREMENTS.md)), although WRK-2 allows no value. A supplier's name is no secret and says at once what is wrong. Recommended: name the route alone, so that the rule has no exception. Decides: the tech lead. Waits: WRK-2.
- **Needs clarification:** which work is the first to come from another source than Temporal? WRK-9 and WRK-15 speak of such a source, and nothing uses them yet. [Decision 0015](../../docs/decisions/0015-background-work-mechanisms.md#decision) gives RabbitMQ to many short jobs and to one event with several receivers; Stripe's events have that shape. Recommended: keep both as they are and check them with that first use. Decides: the tech lead, with the design of that work. Waits: WRK-9, WRK-15.
- **Needs clarification:** who needs to switch the memory of built-in storytellers off? A developer can do it in `.env.play`; no page says why, and the API has the same switch (API-86). Recommended: drop both switches once the memory has proven itself in a release. Decides: the tech lead. Waits: WRK-66.
