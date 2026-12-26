# infra/platform/observability/dev requirements

- **ID prefix:** `OBG`
- **Kind:** infrastructure unit
- **Owns:** receiving, admitting, storing and showing the logs, traces and metrics of the applications that run from one checkout, the commands that operate this Grafana group, and whether `pnpm dev` lets the applications send to it.
- **Does not own:** what each application sends and the values in it ([Observability](../../../../packages/foundation/observability/REQUIREMENTS.md) and each application), the [Phoenix service](../phoenix/REQUIREMENTS.md), the other services of a checkout ([development services](../../../development/REQUIREMENTS.md)), and collecting in the release ([release observability](../../../kubernetes/platform/observability/REQUIREMENTS.md)).

## Purpose

This group shows a developer, on their own computer, what the API, Web and the Worker of a checkout did and how they are doing ([telemetry](../../../../docs/system/observability-and-operability.md#telemetry)).
It is a Collector that lets signals in, Prometheus for metrics, Loki for logs, Tempo for traces, and Grafana that shows them.
Consumers: the developer, coding agents, and the [API](../../../../apps/api/REQUIREMENTS.md), [Web](../../../../apps/web/REQUIREMENTS.md) and the [Worker](../../../../apps/worker/REQUIREMENTS.md), which send to it.

## Promises

- **OBG-P1** **A developer can see what a run did.** What the applications wrote, the steps of a request or of a turn of the Storyteller, and their figures are in one place. A line of the log leads to the steps around it, and ready-made pages show whether things go well. That the Worker's figures show with a running Worker is not seen yet.
  For: [useful diagnostic coverage and navigable operator view](../../../../docs/system/observability-and-operability.md#telemetry), [runtime evidence](../../../../.agents/rules/runtime-evidence.md#which-source-answers-which-question), [observe the local system](../../../../docs/guides/development-observability.md).
- **OBG-P2** **A coding agent can ask as well.** It reads the same logs, steps and figures from the terminal, without a password, and can change nothing. That a too long answer is refused in clear words, and never cut, is not built yet.
  For: [runtime evidence](../../../../.agents/rules/runtime-evidence.md#how), [reading from a terminal](../../../../docs/guides/development-observability.md#reading-from-a-terminal).
- **OBG-P3** **What was announced arrives, and what was not is left out and counted.** An application announces the names of what it sends. Anything else is dropped whole, and the developer sees how much.
  For: [bounded vocabularies](../../../../docs/system/observability-and-operability.md#invariants), [Model Execution](../../../../packages/ai/model-execution/REQUIREMENTS.md) (MEX-53), [Object Storage](../../../../packages/foundation/object-storage/REQUIREMENTS.md) (OBJ-45), [the Worker](../../../../apps/worker/REQUIREMENTS.md) (WRK-39, WRK-64).
- **OBG-P4** **Only the developer gets in, and nothing gets out by itself.** Grafana asks for a password that was made for this checkout, no other computer can reach the group, and the group reports nothing about itself to its makers. It keeps no more about the sender than which application, which start of it and which environment.
  For: [development and release separation](../../../../docs/system/security-boundaries.md#development-and-release-separation), [no private content in ordinary telemetry](../../../../docs/system/privacy-and-data-lifecycle.md#invariants).
- **OBG-P5** **No figure pretends.** What was not measured shows as missing and never as zero, and what was lost on the way in or out is counted.
  For: [honest observations](../../../../docs/system/observability-and-operability.md#invariants).
- **OBG-P6** **It takes a limited share of the computer.** Every part has a limit of memory, and old data goes by itself. That it refuses to start on a full disk is not built, and how much memory it needs together was never measured.
  For: [telemetry cannot exhaust resources](../../../../docs/system/performance-and-capacity.md#invariants), [bounded workstation resources](../../../../docs/decisions/0013-opentelemetry.md#decision-drivers).
- **OBG-P7** **The applications do not need it.** They start and run with the group or without it, and when `pnpm dev` runs without it, a line says so. Where the group was never set up, that line is missing.
  For: [optional activation](../../../../docs/system/observability-and-operability.md#telemetry), [telemetry never changes an outcome](../../../../docs/system/observability-and-operability.md#invariants).
- **OBG-P8** **It is this checkout's own, and says how it stands.** A command works on the group of this checkout only and keeps what was recorded. A start counts as done only when every part answers, and otherwise names the part that does not.
  For: [infrastructure lifecycle](../../../../docs/system/observability-and-operability.md#infrastructure-lifecycle), [failures leave a safe next step](../../../../docs/system/observability-and-operability.md#operator-control), [independent checkouts](../../../../docs/system/engineering-environment.md#local-environments).
- **OBG-P9** **The rehearsal of the release can be watched too.** A second copy of the group shows the release that runs on the same computer, and keeps its records when that release is deleted. This is not built yet.
  For: [release observability](../../../kubernetes/platform/observability/REQUIREMENTS.md) (OBR-3, OBR-7), [Kind](../../../kind/REQUIREMENTS.md), [development and release separation](../../../../docs/system/security-boundaries.md#development-and-release-separation).

## Interface

### Offers

| Name                                                                                 | Kind      | Statements                                     |
| ------------------------------------------------------------------------------------ | --------- | ---------------------------------------------- |
| `pnpm dev:service observability setup <otlp-port> <grafana-port>`                    | command   | OBG-18, OBG-42                                 |
| `pnpm dev:service observability up`, `stop`, `restart`, `ps`, `logs`                 | command   | OBG-19 to OBG-23, OBG-44                       |
| `pnpm dev:service observability query <logs, traces, trace or metrics> <expression>` | command   | OBG-19, OBG-38, OBG-45, OBG-46                 |
| Grafana, on `127.0.0.1`                                                              | interface | OBG-11 to OBG-17, OBG-31, OBG-32               |
| OTLP over gRPC, on `127.0.0.1`                                                       | interface | OBG-1 to OBG-6, OBG-30, OBG-37, OBG-39, OBG-40 |
| What each application may send, in [`collector.yaml`](collector.yaml)                | contract  | OBG-3, OBG-4, OBG-41                           |

### Errors

Every refusal is one line that begins with `dev:`, and ends the command with a status other than zero.

| Error                                                          | Means                                                          | What changed             | Statements |
| -------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------ | ---------- |
| `Observability is not configured for this checkout; run: …`    | The group was never set up                                     | Nothing                  | OBG-18     |
| `observability state already exists; …`, or a port must differ | Setup ran before, or a port is taken                           | Nothing                  | OBG-18     |
| `observability group was not confirmed as this checkout's`     | A container of that project was created from another directory | Nothing                  | OBG-19     |
| `the observability group is not ready: <members>`              | These members did not answer in time                           | The group stays as it is | OBG-20     |
| `the backend refused the query as malformed (HTTP 400); …`     | The expression is wrong                                        | Nothing                  | OBG-45     |
| `observability export is off (…); starting without it`         | No refusal: the application starts, and sends nothing          | Nothing                  | OBG-24     |

### Configuration

| Setting                                                                                 | Required | Checked by      | Statements           |
| --------------------------------------------------------------------------------------- | -------- | --------------- | -------------------- |
| The two ports that are given to `setup`                                                 | Yes      | `setup`, `up`   | OBG-1, OBG-18        |
| `collector.yaml`, `loki.yaml`, `tempo.yaml`, `prometheus.yaml` and `provisioning/` here | Yes      | Each member     | OBG-3, OBG-9, OBG-12 |
| `OTEL_SDK_DISABLED`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `DEPLOYMENT_ENVIRONMENT`, handed on | No       | The application | OBG-24, OBG-25       |

## Required behavior

### Way in

Constrained by [development and release separation](../../../../docs/system/security-boundaries.md#development-and-release-separation).

- **OBG-1** The group publishes exactly two host ports, both on `127.0.0.1`: OTLP over gRPC into the Collector, and Grafana's HTTP interface.
  Prometheus, Loki and Tempo are reachable only inside the group. (for OBG-P4)
- **OBG-2** The Collector takes OTLP over gRPC from this machine without TLS and without a credential.
  Without it, an application would need a secret only to be watched. (for OBG-P7)

### What is let in

Constrained by [bounded vocabularies](../../../../docs/system/observability-and-operability.md#invariants). The interface specification of what each application may send is [`collector.yaml`](collector.yaml).

- **OBG-3** A signal is admitted only from `game-api`, `game-web` or `game-worker`, and only when it names the deployment `development` and a UUID as `service.instance.id`.
  Any other signal is dropped. (for OBG-P3)
- **OBG-4** For each application, only its declared log messages, metric names and span instrumentation scopes are admitted, each with only its declared attribute keys.
  A log record, metric point or span with an undeclared name or key is dropped whole, never stripped and kept.
  Without it, a value that nobody examined could be stored. (for OBG-P3, OBG-P4)
- **OBG-5** Admission does not depend on the version of the instrumentation library that produced a signal.
  Without it, an update of a library would silence an application. (for OBG-P3)
- **OBG-6** Before storage, resource attributes other than `service.name`, `service.instance.id` and `deployment.environment.name` are removed.
  Without it, names of the machine and its user could be kept. (for OBG-P4)
- **OBG-41** The identifier of a story, an attempt, a request or a trace is declared for spans and log records only, never as an attribute of a metric. (inspection)
  Without it, every story would add series of its own until the memory is used up. (for OBG-P6)
- **OBG-30** `game-web` declares its request duration metric, its Core Web Vitals metrics, its request failure and browser error log records, and the spans of its server requests and of its calls to the API ([WEB-40 to WEB-42, WEB-54](../../../../apps/web/REQUIREMENTS.md)). (for OBG-P3)
- **OBG-37** `game-worker` declares the log records of its units (WRK-37) and of ended Storyteller attempts (WRK-64), and the spans of its units, of Storyteller attempts and tool calls (SP-223) and of model calls (MEX-53).
  Without it, an attempt would leave no trail. (for OBG-P3)
- **OBG-39** `game-api` and `game-worker` declare the metrics of the memory caches ([CA-44 to CA-46](../../../../packages/foundation/cache/REQUIREMENTS.md#memory-cache)), each with the cache's name and, for requests, the outcome. (for OBG-P3)
- **OBG-40** `game-api` and `game-worker` declare the duration metric of object storage calls ([OBJ-45 to OBJ-47](../../../../packages/foundation/object-storage/REQUIREMENTS.md#measurement)), with the operation and the outcome. (for OBG-P3)

### Storage

- **OBG-8** Admitted metrics are stored in Prometheus, logs in Loki and spans in Tempo.
  Loki indexes logs only by service and deployment; trace and request identifiers are structured metadata, never index labels. (for OBG-P1, OBG-P6)
- **OBG-9** Each of the three deletes data that is older than its retention. (for OBG-P6)
- **OBG-10** The data of the group lives in volumes of this checkout's Compose project; stopping or restarting the group keeps it. (for OBG-P8)

### Grafana

Constrained by [navigable operator view](../../../../docs/system/observability-and-operability.md#telemetry).

- **OBG-11** Every Grafana interface requires a login; there is no anonymous access and no sign-up. (for OBG-P4)
- **OBG-42** Setup makes the administrator's password for this checkout and keeps it in a file that only its owner can read. (for OBG-P4)
- **OBG-12** Grafana starts with the group's three data sources and its dashboards, which cannot be changed in the interface.
  Without it, two checkouts could show different things under one name. (for OBG-P1)
- **OBG-43** No member downloads anything when it starts, looks for updates or reports its use to its makers. (inspection) (for OBG-P4)
- **OBG-13** From a log record that carries a trace id, Grafana opens that trace. (for OBG-P1)
- **OBG-14** The Overview dashboard shows whether runtime data is fresh, whether each backend is up, the API's request rate, server errors and latency by route, and the Worker's Activity durations, failures and business outcomes. (for OBG-P1)
- **OBG-31** The Overview dashboard shows the Web's request rate, server errors and latency by route template, and its Core Web Vitals at the 75th percentile by route template. (for OBG-P1)
- **OBG-32** The Overview dashboard shows, for each Worker role and source, the units in flight against the cap, the units ended by outcome with the dead-lettered ones, their duration and wait before starting, and the drain duration and units stopped at its end (WRK-13, WRK-39, WRK-40). (not built) (for OBG-P1)
- **OBG-15** The Node runtime dashboard shows, for each process, event loop utilization, heap use, database pool connections, limits and waiting callers, and query rate and latency. (for OBG-P1)
- **OBG-16** The Telemetry dashboard shows, for each kind of signal (logs, metrics and spans), how much the Collector received, dropped and exported; every dropped log record, metric point and span counts. (for OBG-P3, OBG-P5)
- **OBG-17** Every dashboard query runs without error against the group, and a series with no data shows as no data, never as zero. (for OBG-P5)

### Operating it

Constrained by [operator control](../../../../docs/system/observability-and-operability.md#operator-control) and the [infrastructure lifecycle](../../../../docs/system/observability-and-operability.md#infrastructure-lifecycle).

- **OBG-18** `setup <otlp-port> <grafana-port>` writes this checkout's ports and Grafana credential to private files and changes nothing in Docker.
  If either file exists, or the two ports are equal or collide with a port that this checkout already uses, it refuses and writes nothing. (for OBG-P8)
- **OBG-19** The group belongs to this checkout when its Compose project has this checkout's project name and every container of it was created from this checkout's directory.
  Every command refuses a project of that name that was created elsewhere, and never stops, removes, adopts or changes it. (for OBG-P8)
- **OBG-20** `up` creates the group or starts the existing one, and succeeds only when Grafana, each of its three data sources and the Collector answer as ready.
  If one does not within the start bound, `up` names it and leaves the group in place. (for OBG-P8)
- **OBG-21** If Docker's free disk is below the activation threshold, `up` refuses before it creates or starts anything. (not built) (for OBG-P6)
- **OBG-22** `ps` and `logs` only read, and `stop` stops the members and keeps their data. (for OBG-P8)
- **OBG-44** `restart` restarts every member, and the group then uses the configuration and dashboard files that are now in the checkout.
  Without it, a signal that was just declared would still be dropped. (for OBG-P1, OBG-P3)
- **OBG-23** No command deletes a volume, prunes, or pulls an image; `up` replaces a container only when its definition has changed. (inspection)
  Without it, looking at a run could cost its record. (for OBG-P8)

### Asking from the terminal

- **OBG-38** `query <logs|traces|trace|metrics> <expression>` reads this checkout's running group and prints the backend's JSON answer: newest log records for a LogQL expression, traces for a TraceQL one, one trace by its id, or present values for a PromQL one.
  It only reads, uses no credential and publishes no port. (for OBG-P2)
- **OBG-45** Another kind of query, an empty expression, a malformed trace id or an extra argument is refused before any Docker call, and an expression that the backend rejects is reported as malformed. (for OBG-P2)
- **OBG-46** An answer over the limit is refused with a request to narrow the query, and never cut. (not built)
  Without it, a reader would take a part for the whole. (for OBG-P2)

### Sending or not

Constrained by [optional activation](../../../../docs/system/observability-and-operability.md#telemetry).

- **OBG-24** When this checkout's group runs, `pnpm dev` starts the API, Web and the Worker with export enabled to its OTLP port and the deployment `development`.
  Otherwise it starts them with export off and prints one line that says so; neither case stops an application from starting. (for OBG-P1, OBG-P7)
- **OBG-47** Where the group was never set up, that line is printed too. (not built)
  Without it, an agent looks for a run that nothing recorded. (for OBG-P7)
- **OBG-25** The applications receive only the telemetry configuration, never a Grafana credential. (for OBG-P4)

### The copy for the release

Constrained by [release observability](../../../kubernetes/platform/observability/REQUIREMENTS.md): telemetry of the Kind environment is kept outside its cluster.

- **OBG-33** A second instance of the group, the release instance, runs from the same Compose file, configuration and dashboards under its own project name and volumes, and is the telemetry backend of the Kind environment (OBR-3). (inspection) (not built) (for OBG-P9)
- **OBG-34** The release instance admits the same producers and vocabularies as the development instance, with the deployment `release` in place of `development` (OBG-3). (demonstration) (not built) (for OBG-P9)
- **OBG-35** The release instance accepts OTLP only from the Kind cluster's Docker network and publishes only Grafana, on `127.0.0.1`; while the Kind cluster does not exist, it receives nothing. (demonstration) (not built) (for OBG-P4, OBG-P9)
- **OBG-36** Deleting the Kind cluster leaves the release instance and its data unchanged. (demonstration) (not built) (for OBG-P9)

## Services

None: the group is Compose and configuration, and its commands are part of the [launcher](../../../development/README.md).

## Files

None: the unit has no `src/`; the [README](../README.md#source-map) of the folder above says what each file is for.

## Owned data

`<project>` is the name of the checkout's Compose project.

| Data                                                                    | Kept until                             | Erased by              | Statements      |
| ----------------------------------------------------------------------- | -------------------------------------- | ---------------------- | --------------- |
| Volume `<project>_obs-metrics`                                          | 7 days old, or more than 3 GB together | Prometheus             | OBG-9, OBG-10   |
| Volumes `<project>_obs-logs`, `<project>_obs-traces`                    | 72 hours old                           | Loki, Tempo            | OBG-8 to OBG-10 |
| Volume `<project>_obs-grafana`: Grafana's own settings and its password | Somebody deletes it                    | The developer, by hand | OBG-10, OBG-42  |
| `.env.observability.ports`, `.env.observability.grafana`                | Somebody deletes them                  | The developer, by hand | OBG-18, OBG-42  |

## Invariants

- **OBG-26** If a backend is unhealthy, stopped or absent, the Collector still accepts signals. (for OBG-P7)

## Bounds

- **OBG-27** **Limit:** every member runs under a memory ceiling. (for OBG-P6)
- **OBG-48** **Limit:** the Collector refuses new data when it reaches its own memory limit, which is below its ceiling. (inspection)
  Without it, a flood of signals would end the Collector and lose what it holds. (for OBG-P6)
- **OBG-28** **Objective:** the group's steady memory is at most 1.25 GiB in total, sampled while the applications run ordinary local traffic. (demonstration) (not built) (for OBG-P6)

| Policy value                       | Value                                                                                                         | Serves         |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------- |
| Memory ceilings                    | `deploy.resources.limits` in [`compose.observability.yaml`](../../../../compose.observability.yaml)           | OBG-27         |
| Collector memory, queues, timeouts | [`collector.yaml`](collector.yaml)                                                                            | OBG-29, OBG-48 |
| Retention                          | Prometheus flags in the Compose file, [`loki.yaml`](loki.yaml), [`tempo.yaml`](tempo.yaml)                    | OBG-9          |
| Start bound                        | `START_BOUND_MS` in [`observability-group.ts`](../../../development/observability-group.ts)                   | OBG-20         |
| Reach of a query                   | 24 hours, 200 log records, 50 traces: [`observability-query.ts`](../../../development/observability-query.ts) | OBG-38         |
| Largest answer of a query          | 2 MB, in `scripts/dev-actions.sh`                                                                             | OBG-46         |
| Free disk that `up` needs          | None yet                                                                                                      | OBG-21         |

## Best effort

- **OBG-29** The Collector sends to each backend through a bounded queue with bounded retries; when the queue is full or the retries end, the data is dropped and counted.
  Nothing is stored for a later delivery. (inspection) (for OBG-P5, OBG-P6)

## Concerns

| Concern                   | Answer                                                                                              |
| ------------------------- | --------------------------------------------------------------------------------------------------- |
| Authorization             | OBG-1, OBG-11, OBG-19; `query` needs the right to use Docker on this computer.                      |
| Untrusted input           | OBG-3, OBG-4, OBG-45                                                                                |
| Secrets and personal data | OBG-4, OBG-6, OBG-25, OBG-42; that declared values hold no private word is each application's duty. |
| Concurrent calls          | None: two commands at once meet in Docker Compose, which leaves the group as the definition says.   |
| Repetition and retry      | OBG-18, OBG-20, OBG-29                                                                              |
| A dependency fails        | OBG-20, OBG-24, OBG-26, OBG-29                                                                      |
| Atomicity                 | OBG-4, OBG-18                                                                                       |
| Retention and erasure     | OBG-9, OBG-10                                                                                       |
| Telemetry                 | OBG-14, OBG-16, OBG-43                                                                              |
| Paid or external calls    | None: the group calls nothing outside itself, and `up` pulls no image (OBG-23).                     |

## Not required

- Bounding the values that applications send, such as routes, codes and outcomes: each application's requirements.
- Encryption or a credential between programs of this machine, and isolation from its other users ([development and release separation](../../../../docs/system/security-boundaries.md#development-and-release-separation)).
- Watching Grafana itself, alerting, and a limit on the size of the volumes of logs and traces: their retention bounds them.
- Resetting or deleting the group or its data: done with Docker, by the developer.
- Lossless telemetry, durable queues or exact totals ([observability and operability](../../../../docs/system/observability-and-operability.md#not-required)).

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** an answer over 2 MB is refused with the words of a failed query, which send the reader to look at the group. One with characters of several bytes can even be cut and printed as if it were whole, because the launcher counts characters where it cut bytes. Decides: the tech lead, how. Waits: OBG-P2, OBG-46.
- **Defect:** `up` does not look at the free disk, though the [system](../../../../docs/system/performance-and-capacity.md#invariants) lets local telemetry start only with enough of it. Memory is the matter of [DEV-32](../../../development/REQUIREMENTS.md#services). Decides: the tech lead, how and at which amount. Waits: OBG-P6, OBG-21.
- **Defect:** where the group was never set up, `pnpm dev` says nothing about export. The [runtime evidence rule](../../../../.agents/rules/runtime-evidence.md#how) already warns its readers of this. Decides: the tech lead. Waits: OBG-P7, OBG-47.

### Questions for the owner

None was found.

### For the tech lead to find out

- **Needs clarification:** must Tempo be cut off from the internet? The [system](../../../../docs/system/security-boundaries.md#development-and-release-separation) allows the trace store no way out. Phoenix has none; Tempo keeps traces as well, and only its own settings hold it back (OBG-43). Recommended: put the backends on an internal network, as Phoenix is. Decides: the tech lead. Waits: OBG-P4.
- **Needs clarification:** what do the Worker's panels show with a running Worker, and how much memory does the group take then? One session with story writing answers both. Decides: the tech lead. Waits: OBG-28, OBG-32.
