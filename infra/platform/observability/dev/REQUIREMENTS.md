# infra/platform/observability/dev requirements

- **ID prefix:** `OBG`
- **Kind:** infrastructure unit
- **Owns:** letting in and storing the logs, traces and metrics of the applications that run from one checkout, showing them in Grafana, raising alerts on them, reading them from the terminal, and whether `pnpm dev` lets the applications send.
- **Does not own:** which dashboards there are and what each shows ([dashboards](../dashboards/REQUIREMENTS.md)), what each application sends and the values in it ([Observability](../../../../packages/foundation/observability/REQUIREMENTS.md) and each application), setting up, starting and stopping the group, its secrets, its memory limits and its data ([development services](../../../development/REQUIREMENTS.md)), [Phoenix](../phoenix/REQUIREMENTS.md), and collecting in the release ([release observability](../../../kubernetes/platform/observability/REQUIREMENTS.md)).

## Purpose

This group shows a developer, on their own computer, what the API, Web and the Worker of a checkout did and how they are doing ([telemetry](../../../../docs/system/observability-and-operability.md#telemetry)).
It is a Collector that lets signals in, Prometheus for metrics, Loki for logs, Tempo for traces, and Grafana that shows them and raises the alerts.
Consumers: the developer, coding agents, and the [API](../../../../apps/api/REQUIREMENTS.md), [Web](../../../../apps/web/REQUIREMENTS.md) and the [Worker](../../../../apps/worker/REQUIREMENTS.md), which send to it.

## Promises

- **OBG-P1** **A developer can see what a run did.** What the API, Web and the Worker, which does the long work, noted down, what each did one after the other and how long it took, and their measurements are in one place. A line of the log leads to what happened around it, and Grafana loads the ready-made [pages](../dashboards/REQUIREMENTS.md).
  For: [useful diagnostic coverage and navigable operator view](../../../../docs/system/observability-and-operability.md#telemetry), [runtime evidence](../../../../.agents/project/running-system.md#which-source-answers-which-question), [observe the local system](../../../../docs/guides/development-observability.md), [Model Execution](../../../../packages/ai/model-execution/REQUIREMENTS.md) (MEX-53), [Object Storage](../../../../packages/foundation/object-storage/REQUIREMENTS.md) (OBJ-45), [the Worker](../../../../apps/worker/REQUIREMENTS.md) (WRK-39, WRK-64).
- **OBG-P2** **A coding agent can ask as well.** It reads the same logs, steps and measurements from the terminal, without a password, and can change nothing. It gets the newest part of a long answer; that it is told so, and that a too long answer is refused in clear words, is not built yet.
  For: [runtime evidence](../../../../.agents/project/running-system.md#how), [reading from a terminal](../../../../docs/guides/development-observability.md#reading-from-a-terminal).
- **OBG-P3** **Nothing is let in that nobody has looked at.** What an application may send is written down here by name. Anything else is left out whole, and the developer sees how much ([the dashboards](../dashboards/REQUIREMENTS.md), GRF-20).
  For: [bounded vocabularies](../../../../docs/system/observability-and-operability.md#invariants), [no private content in ordinary telemetry](../../../../docs/system/privacy-and-data-lifecycle.md#invariants).
- **OBG-P4** **Only the developer gets in, and nothing gets out by itself.** Looking needs a password, and what is stored cannot be reached from outside. The group reports nothing about itself to its makers. That the store of traces has no way to the internet at all is not built yet.
  For: [development and release separation](../../../../docs/system/security-boundaries.md#development-and-release-separation).
- **OBG-P5** **No figure pretends.** What was not measured shows as missing and never as zero, and what the group itself left out or lost is counted ([the dashboards](../dashboards/REQUIREMENTS.md), GRF-20, GRF-23).
  For: [honest observations](../../../../docs/system/observability-and-operability.md#invariants).
- **OBG-P6** **It takes a limited share of the computer.** Old data goes by itself, and a flood of signals is turned away before the memory is full. How much memory the group needs together was never measured.
  For: [telemetry cannot exhaust resources](../../../../docs/system/performance-and-capacity.md#invariants), [bounded workstation resources](../../../../docs/decisions/0013-opentelemetry.md#decision-drivers).
- **OBG-P7** **The applications do not need it.** They start with the group or without it, and when `pnpm dev` runs without it, a line says so. Where the group was never set up, that line is missing.
  For: [optional activation](../../../../docs/system/observability-and-operability.md#telemetry), [telemetry never changes an outcome](../../../../docs/system/observability-and-operability.md#invariants).
- **OBG-P8** **The rehearsal of the release can be watched too.** A second copy of the group shows the release that runs on the same computer, and keeps its records when that release is deleted.
  For: [release observability](../../../kubernetes/platform/observability/REQUIREMENTS.md) (OBR-3, OBR-7), [Kind](../../../kind/REQUIREMENTS.md), [development and release separation](../../../../docs/system/security-boundaries.md#development-and-release-separation).
- **OBG-P9** **A developer is told when something needs them.** The problem, since when and where to look stand in Grafana, without a search. So far a Worker or an API that went silent, too many failed passages or requests, and a refusal of our own account at OpenRouter raise one.
  For: [alerts](../../../../docs/system/observability-and-operability.md#alerts).

## Interface

### Offers

| Name | Kind | Statements |
| --- | --- | --- |
| `pnpm dev:service observability setup`, `up`, `stop`, `restart`, `ps`, `logs` | command | OBG-20, OBG-44; [DEV-3, DEV-7, DEV-8, DEV-14, DEV-54, DEV-59](../../../development/REQUIREMENTS.md) |
| `pnpm dev:service observability query <logs, traces, trace or metrics> <expression>` | command | OBG-38, OBG-46, OBG-49 |
| [`infra/kind/observability.sh`](../../../kind/observability.sh) `start`, `stop`, for the release instance | command | OBG-33, OBG-35, OBG-44 |
| Grafana, on `127.0.0.1` | interface | OBG-11 to OBG-13, OBG-51 to OBG-60 |
| OTLP over gRPC, on `127.0.0.1` | interface | OBG-1, OBG-3 to OBG-5, OBG-37 |
| What each application may send, in [`collector.yaml`](collector.yaml) | contract | OBG-3, OBG-4, OBG-37, OBG-41 |

### Errors

Every refusal is one line that begins with `dev:`, and ends the command with a status other than zero. Those of setup, start and stop are in the [development services](../../../development/REQUIREMENTS.md#errors).

| Error | Means | What changed | Statements |
| --- | --- | --- | --- |
| `the observability group is not ready: <members>` | These members did not answer in time | The group stays as it is | OBG-20 |
| `the backend refused the query as malformed (HTTP 400); …` | The expression is wrong | Nothing | OBG-38 |
| `observability export is off (…); starting without it` | No refusal: the application starts, and sends nothing | Nothing | OBG-24 |

### Configuration

| Setting | Required | Checked by | Statements |
| --- | --- | --- | --- |
| `collector.yaml`, `loki.yaml`, `tempo.yaml`, `prometheus.yaml` and `provisioning/` here | Yes | Each member | OBG-3, OBG-9, OBG-12 |
| `OTEL_SDK_DISABLED`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `DEPLOYMENT_ENVIRONMENT`, handed on | No | The application | OBG-24 |
| `DEPLOYMENT` of the Collector, the one deployment that is let in | Yes | Nothing; without it nothing is let in | OBG-3 |
| `.env.observability.release`, the login and port of the release instance; the first start makes it | Yes | Compose | OBG-35 |

## Required behavior

### Way in and out

Constrained by [development and release separation](../../../../docs/system/security-boundaries.md#development-and-release-separation).

- **OBG-1** The group publishes exactly two ports: the Collector's, for OTLP over gRPC, and Grafana's.
  Prometheus, Loki and Tempo are reachable only inside the group. (for OBG-P4)
- **OBG-50** Tempo is attached only to a network that has no route outside the group. (not built)
  Without it, traces could leave the computer. (for OBG-P4)
- **OBG-43** No member downloads anything when it starts, looks for updates or reports its use to its makers. (inspection) (for OBG-P4)

### What is let in

Constrained by [bounded vocabularies](../../../../docs/system/observability-and-operability.md#invariants). The interface specification of what each application may send is [`collector.yaml`](collector.yaml).

- **OBG-3** A signal is let in only from `game-api`, `game-web` or `game-worker`, and only when it names its instance's deployment (a checkout's is `development`) and a UUID as `service.instance.id`.
  Any other is dropped, and any further attribute of the sender removed.
  Without it, a new version of a library could store the names of the machine and its user. (for OBG-P3)
- **OBG-4** For each application, only its declared log messages, names of metrics and libraries that make spans are let in, each with only its declared attribute keys.
  Anything with an undeclared name or key is dropped whole, never stripped and kept.
  Without it, a value that nobody examined could be stored. (for OBG-P3)
- **OBG-5** Whether a signal is let in does not depend on the version of the library that made it.
  Without it, an update of a library would silence an application. (for OBG-P1)
- **OBG-37** Declared is what applications promise: `game-web` WEB-40 to WEB-42 and WEB-54; `game-api` API-105, API-108, API-133, API-136, API-137 and BIL-196 to BIL-198; `game-worker` WRK-37, WRK-64, WRK-89, WRK-112, SP-223, SP-473, MEX-53, MEX-217 to MEX-219.
  Both servers: CA-44 to CA-46, CA-61, OBJ-45 to OBJ-47, MEX-208, OBS-68.
  Without it, an attempt of an agent or a slow page would leave no trail. (for OBG-P1)
- **OBG-41** The identifier of a single piece of work, an attempt, a request or a trace is declared for spans and log records only, never as an attribute of a metric. (inspection)
  Without it, every piece of work would add series of its own until the memory is used up. (for OBG-P6)

### Storage

- **OBG-8** Metrics are stored in Prometheus, logs in Loki and spans in Tempo.
  Loki indexes logs only by service and deployment; trace and request identifiers are kept beside the line, never as index labels. (for OBG-P1, OBG-P6)
- **OBG-9** Each of the three deletes what is older than the time under [Owned data](#owned-data). (for OBG-P6)

### Grafana

Constrained by [navigable operator view](../../../../docs/system/observability-and-operability.md#telemetry).

- **OBG-11** Every Grafana interface requires a login; there is no anonymous access and no sign-up. (for OBG-P4)
- **OBG-12** Grafana starts with the group's three data sources and its dashboards, which cannot be changed in the interface. (for OBG-P1)
- **OBG-13** From a log record that carries a trace id, Grafana opens that trace. (for OBG-P1)
- **OBG-56** From a trace, Grafana opens the log records of that trace. (for OBG-P1)

### Alerts

Constrained by [alerts](../../../../docs/system/observability-and-operability.md#alerts). The rules and their limits are in [`provisioning/alerting`](provisioning/alerting/rules.yaml).

- **OBG-51** Grafana loads the alert rules from these files, and they cannot be changed in the interface.
  Starting again with unchanged files leaves one of each rule; after a changed file, `restart` changes the rule (OBG-44). (for OBG-P9)
- **OBG-52** An alert is shown in Grafana only: the files name no contact point, and Grafana is given no way to send mail. (inspection) (for OBG-P4)
- **OBG-53** An alert names the problem, the time since when, and where to look.
  Its text is fixed words, the name of a program and a time, never a value that a person wrote. (for OBG-P9)
- **OBG-54** A silent Worker raises one alert, and a silent API another, if its last report came within two days and over 30 seconds after its last orderly stop that the group received (WRK-35, [API-133](../../../../apps/api/REQUIREMENTS.md)).
  Several of one program count as one.
  The alert ends with that program's next report, or after the two days. (for OBG-P9)
- **OBG-55** The same holds for Web. (not built)
  Without it, a Web that ended or hangs is noticed only by a person who tries it.
  Web notes no stop, because Next ends the process before a record can be sent ([#164](https://github.com/DenisSkulovic/offscreen-rpg/issues/164)). (for OBG-P9)
- **OBG-57** One alert is raised when, within 30 minutes, at least 3 passages failed and they are more than a fifth of the passages that ended.
  A cancelled passage, one stopped by a pause of spending, and a setup are not counted.
  The alert ends when this no longer holds. (for OBG-P9)
- **OBG-58** One alert is raised when, within 10 minutes, the API answered at least 5 requests, and more than 5% of all, with a 5xx status.
  A caller who left early and a health check are not counted; a refusal for the platform's limit or a freeze is.
  The alert ends when this no longer holds. (for OBG-P9)
- **OBG-59** One alert is raised when a refusal of our own account ([MEX-216](../../../../packages/ai/model-execution/REQUIREMENTS.md)) for `key_rejected` or `credit_short` was recorded and no live passage was published since, or when at least 3 for `in_flight_budget` were recorded within 10 minutes.
  It says to check the key or to add credit at OpenRouter, and when the last refusal was. (for OBG-P9)
- **OBG-60** That alert ends when neither holds: a refused key or credit counts until a live passage is published, at most two days; refusals in flight count for 10 minutes, whatever is published.
  While nobody plays, a refused key or credit therefore counts although it may be repaired. (for OBG-P9)

### Ready and up to date

- **OBG-20** The group counts as ready only when Grafana, each of its three data sources and the Collector answer as ready, and the command that starts it names those that do not (DEV-3).
  Without it, an empty page would look like a run that did nothing. (for OBG-P1)
- **OBG-44** After `restart`, or `start` of the release instance, the group uses the configuration and dashboard files that are now in the checkout.
  Without it, a signal that was just declared would still be dropped. (for OBG-P1)

### Asking from the terminal

- **OBG-38** `query <logs|traces|trace|metrics> <expression>` prints the JSON answer of this checkout's group: from the last 24 hours the newest 200 log records for LogQL or up to 50 traces for TraceQL, one trace by its id, or present values for PromQL.
  It only reads and uses no credential, and it refuses what is malformed. (for OBG-P2)
- **OBG-49** An answer that reaches 200 log records or 50 traces says that there may be more. (not built)
  Without it, a reader would take a part for the whole. (for OBG-P2)
- **OBG-46** An answer over 2 MB is refused with a request to narrow the query, and never cut. (not built) (for OBG-P2)

### Sending or not

Constrained by [optional activation](../../../../docs/system/observability-and-operability.md#telemetry).

- **OBG-24** When this checkout's group runs, `pnpm dev` starts the API, Web and the Worker with export enabled to its OTLP port and the deployment `development`.
  Otherwise it starts them with export off, and where the group was set up one line says so.
  Neither case stops an application from starting. (for OBG-P1, OBG-P7)
- **OBG-47** Where the group was never set up, a line says that export is off, too. (not built)
  Without it, an agent looks for a run that nothing recorded. (for OBG-P7)

### The copy for the release

Constrained by [release observability](../../../kubernetes/platform/observability/REQUIREMENTS.md): telemetry of the Kind environment is kept outside its cluster.

- **OBG-33** A second instance of the group, the release instance, has its own project name and volumes and receives the telemetry of the Kind environment (OBR-3).
  It runs from the same files and admits the same, with the deployment `kind`, the name of that environment (OBR-4).
  Deleting the Kind cluster leaves it and its data unchanged. (demonstration) (for OBG-P8)
- **OBG-35** The release instance accepts OTLP only from the Kind cluster's Docker network and publishes only Grafana, on `127.0.0.1`; while the Kind cluster does not exist, it receives nothing. (demonstration) (for OBG-P4, OBG-P8)

## Services

None: the group is Compose and configuration, and its commands are part of the [launcher](../../../development/README.md).

## Folders

None: the unit has no `src/`; the [README](../README.md#source-map) of the folder above says what each file is for.

## Owned data

`<project>` is the name of the checkout's Compose project.

| Data | Kept until | Erased by | Statements |
| --- | --- | --- | --- |
| Volume `<project>_obs-metrics` | 7 days old, or more than 3 GB together | Prometheus | OBG-9 |
| Volumes `<project>_obs-logs`, `<project>_obs-traces` | 72 hours old | Loki, Tempo | OBG-8, OBG-9 |
| Volume `<project>_obs-grafana`: Grafana's own settings, its password and the past states of alerts | Somebody deletes it | The developer, by hand; a command is not built | [DEV-14, DEV-50](../../../development/REQUIREMENTS.md) |

## Invariants

- **OBG-26** While one store is down, signals for the others still arrive. (for OBG-P1)

## Bounds

- **OBG-48** **Limit:** the Collector refuses new data when it reaches a limit of memory of its own, which is below that of its container (DEV-4). (inspection)
  Without it, a flood of signals would end the Collector and lose what it holds. (for OBG-P6)
- **OBG-28** **Objective:** the group's steady memory is at most 1.25 GiB in total, sampled while the applications run ordinary local traffic. (demonstration) (not built) (for OBG-P6)

| Policy value | Value | Serves |
| --- | --- | --- |
| Collector memory, queues, timeouts | [`collector.yaml`](collector.yaml) | OBG-29, OBG-48 |
| Limits of the alerts, estimates until real use | [`provisioning/alerting/rules.yaml`](provisioning/alerting/rules.yaml) | OBG-54, OBG-57 to OBG-60 |
| Retention | Prometheus flags in [`compose.observability.yaml`](../../../../compose.observability.yaml), [`loki.yaml`](loki.yaml), [`tempo.yaml`](tempo.yaml) | OBG-9 |
| Reach of a query | [`observability-query.ts`](../../../development/observability-query.ts) | OBG-38, OBG-49 |

## Best effort

- **OBG-29** The Collector sends to each backend through a bounded queue with bounded retries; when the queue is full or the retries end, the data is dropped and counted.
  Nothing is stored for a later delivery. (inspection) (for OBG-P5, OBG-P6)

## Concerns

| Concern | Answer |
| --- | --- |
| Authorization | OBG-1, OBG-11; `query` needs the right to use Docker on this computer. |
| Untrusted input | OBG-3, OBG-4, OBG-38 |
| Secrets and personal data | OBG-3, OBG-4, OBG-50; that declared values hold no private word is each application's duty. |
| Concurrent calls | None: two commands at once meet in Docker Compose, which leaves the group as the definition says. |
| Repetition and retry | OBG-20, OBG-29 |
| A dependency fails | OBG-20, OBG-24, OBG-26, OBG-29 |
| Atomicity | OBG-4 |
| Retention and erasure | OBG-9; the volumes by [DEV-50](../../../development/REQUIREMENTS.md). |
| Telemetry | OBG-43, OBG-54; what was dropped is shown by [GRF-20](../dashboards/REQUIREMENTS.md#causes) |
| Paid or external calls | None: the group calls nothing outside itself. |

## Not required

- Bounding the values that applications send, such as routes, codes and outcomes: each application's requirements.
- Encryption or a credential between programs of this machine, and isolation from its other users ([development and release separation](../../../../docs/system/security-boundaries.md#development-and-release-separation)).
- Watching Grafana itself, sending an alert out of the group, and a limit on the size of the volumes of logs and traces: their retention bounds them.
- Protecting a running application from a group that fails: the library does it ([telemetry never changes an outcome](../../../../docs/system/observability-and-operability.md#invariants), OBS-31).
- Lossless telemetry, durable queues or exact totals ([observability and operability](../../../../docs/system/observability-and-operability.md#not-required)).

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** a dashboard cannot be changed in Grafana's interface or through its older API, but its newer API (`/apis/dashboard.grafana.app`) accepts a change from a signed-in administrator. The change stays until the file changes or the group starts again. Decides: the tech lead, how. Waits: OBG-12.
- **Defect:** the first count of a new series reads as no increase: a counter that appears at 1 has nothing before it, so a rate, a share of failures or an alert misses the first failure of each kind in each process. In the dashboards' tables, the share that failed and the counts of rare failures count instead of taking a rate. Their rates and durations, the curves and figures of now, and the alert rules still miss it. No flag of Prometheus helps: it sets the zero at the start of the process. Decides: the tech lead, how. Waits: OBG-P1, GRF-P3 ([#313](https://github.com/DenisSkulovic/offscreen-rpg/issues/313)).
- **Defect:** `query` stops at 200 log records or 50 traces without a word, so a coding agent may take a part for the whole. Decides: the tech lead, how. Waits: OBG-P2, OBG-49.
- **Defect:** Tempo's network has a way to the internet, though the [system](../../../../docs/system/security-boundaries.md#development-and-release-separation) allows the trace store none. Only its own settings hold it back (OBG-43). Recommended: an internal network, as Phoenix has. Decides: the tech lead. Waits: OBG-P4, OBG-50.
- **Defect:** an answer over 2 MB is refused with the words of a failed query, which send the reader to look at the group. One with characters of several bytes can even be cut and printed as if it were whole, because the launcher counts characters where it cut bytes. Decides: the tech lead, how. Waits: OBG-P2, OBG-46.
- **Defect:** where the group was never set up, `pnpm dev` says nothing about export. The [runtime evidence rule](../../../../.agents/project/running-system.md#how) already warns its readers of this. Decides: the tech lead. Waits: OBG-P7, OBG-47.
- **Defect:** the Collector of the development group drops every log message that it does not list, without a word, and no check compares the list with the code. A reworded or new message, such as those of image jobs once they use the logger, disappears there. Decides: the tech lead, how. Waits: OBG-5 ([#314](https://github.com/DenisSkulovic/offscreen-rpg/issues/314)).
- **Defect:** the Collector drops the Worker's records of a lost or restored Redis connection (WRK-89) and `worker diagnostic`, because they carry a `role` that it does not expect, and `activity deferred` (WRK-92), which it does not list. The test producer sends the Redis records without `role`, so its cases pass. Target: all three arrive. Decides: the tech lead, when. Waits: OBG-37.
- **Defect:** the events, links and status text of a span are let in unexamined, so the text of an error could be stored the first time that a program records one there. No program does so today, as far as its code shows. Target: the Collector drops them. Decides: the tech lead, how. Waits: OBG-P3, OBG-4.
- **Defect:** a stop that is noted while the group is down is lost, also when the release's cluster is removed without stopping its programs. Such a stop then looks like a crash, and raises an alert for up to two days. Decides: the tech lead, how. Waits: OBG-54, OBR-9.
- **Defect:** a program that dies within about 30 seconds of an orderly stop, as after a restart by the watcher, raises no alert, because its last report still counts as part of that stop (OBG-54). Observed in a trial. With `LOG_LEVEL` at `warn` or higher no stop is noted at all, so each one raises an alert. Recommended: compare with the start of the process as well. Decides: the tech lead, how. Waits: OBG-P9 ([#313](https://github.com/DenisSkulovic/offscreen-rpg/issues/313)).
- **Defect:** Web notes no orderly stop, so nothing tells its stop on purpose from a crash, and no alert watches it. Decides: the tech lead, with [Web](../../../../apps/web/REQUIREMENTS.md), how Web's stop sends its last record. Waits: OBG-P9, OBG-55 ([#164](https://github.com/DenisSkulovic/offscreen-rpg/issues/164)).

### Questions for the owner

None was found.

### For the tech lead to find out

- **Needs clarification:** how much memory does the group take while a Worker runs? One session with a working Worker answers it. Decides: the tech lead. Waits: OBG-28.
- **Needs clarification:** how fast do the stored spans of requests and operations grow? It was not measured. Decides: the tech lead. Waits: OBG-9 ([#162](https://github.com/DenisSkulovic/offscreen-rpg/issues/162)).
