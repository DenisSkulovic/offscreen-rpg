# infra/platform/observability/dashboards requirements

- **ID prefix:** `GRF`
- **Kind:** infrastructure unit
- **Owns:** which dashboards the Grafana group loads, for whom and what each answers, their identities and folder, their source and the generated files.
- **Does not own:** Grafana itself, its data sources, loading the files and the alert rules ([development group](../dev/REQUIREMENTS.md)), what each application sends ([Observability](../../../../packages/foundation/observability/REQUIREMENTS.md) and each application), the format of a dashboard and of a panel ([Grafana content](../../../../.agents/stacks/grafana/grafana-content.md)), or how to read the pages ([guide](../../../../docs/guides/development-observability.md)).

## Purpose

This unit is what Grafana shows: the dashboards through which a developer or an operator sees how the API, Web, the Worker and the Storyteller are doing ([navigable operator view](../../../../docs/system/observability-and-operability.md#telemetry)).
Each dashboard is written as source and generated into a file that Grafana loads.
Consumers: the developer, coding agents, the operator of the release's rehearsal, the [development group](../dev/REQUIREMENTS.md), which loads the files, and its alert rules, which name a dashboard as the place to look.

## Promises

- **GRF-P1** **One page says whether the programs are well, and links lead to the cause.** A reader starts on one page and reaches the program, what it depends on and the single trace without typing a query. Today the page has no row for the Storyteller.
  For: [navigable operator view](../../../../docs/system/observability-and-operability.md#telemetry), [three levels, and links between them](../../../../.agents/stacks/grafana/grafana-content.md#principles), [the development group](../dev/REQUIREMENTS.md) (OBG-P1).
- **GRF-P2** **Every program and everything it depends on has its page.** Each page answers one question about the API, Web, the Worker, the Storyteller, their dependencies, their processes or the telemetry itself. The Storyteller has none yet.
  For: [useful diagnostic coverage](../../../../docs/system/observability-and-operability.md#telemetry), [Storyteller attempts are observable](../../../../docs/system/observability-and-operability.md#telemetry), [the Worker](../../../../apps/worker/REQUIREMENTS.md) (WRK-39, WRK-40, WRK-64), [Model Execution](../../../../packages/ai/model-execution/REQUIREMENTS.md) (MEX-53), [Object Storage](../../../../packages/foundation/object-storage/REQUIREMENTS.md) (OBJ-45).
- **GRF-P3** **No figure pretends.** What was not measured shows as missing, never as zero, and no query fails.
  For: [honest observations](../../../../docs/system/observability-and-operability.md#invariants), [views that distinguish fresh, stale, absent and zero](../../../../docs/system/observability-and-operability.md#telemetry).
- **GRF-P4** **Every page reads like every other.** Whoever has read one finds the same things in the same places on the next, and every panel says what it means. Today nothing requires it.
  For: [the format of a dashboard and of a panel](../../../../.agents/stacks/grafana/grafana-content.md#the-format-of-a-dashboard).
- **GRF-P5** **Grafana shows what the repository says.** A page cannot differ from its source.
  For: [content is code](../../../../.agents/stacks/grafana/grafana-content.md#principles), [declarative and idempotent](../../../../docs/system/observability-and-operability.md#infrastructure-lifecycle).
- **GRF-P6** **Nothing that is measured stays unseen.** A measurement that a program may send has a place where somebody looks at it.
  For: [every signal has a home](../../../../.agents/stacks/grafana/grafana-content.md#principles), [useful diagnostic coverage](../../../../docs/system/observability-and-operability.md#telemetry).

## Interface

### Offers

| Name | Kind | Statements |
| --- | --- | --- |
| The generated files in [`shared/`](shared), one for each dashboard | files | GRF-1, GRF-27 |
| `pnpm --filter @offscreen/infra-dashboards generate` | command | GRF-27 |
| The `uid` of each dashboard, `offscreen-<name>` | identity | GRF-26 |

### Errors

None: the unit is read by Grafana and by tests; a departure is a failing test.

### Configuration

None: the unit reads no setting; the environment and the process are chosen on a page.

## Required behavior

### Levels and links

Constrained by [three levels, and links between them](../../../../.agents/stacks/grafana/grafana-content.md#principles).

- **GRF-1** The dashboards are Home at the start, the API, Web, the Worker and the Storyteller as services, and Dependencies, Node runtime and Telemetry as causes, and no other. (not built: the Storyteller has none) (for GRF-P1, GRF-P2)
- **GRF-2** Every dashboard has a link to Home and a list of the dashboards of each level from its own down, and each link keeps the time range and the variables. (for GRF-P1)
- **GRF-3** From the row of a service on Home a link opens the dashboard of that service, and from there a link opens Dependencies and Node runtime for that service. (not built: the Storyteller has no row and no dashboard, and a cause page does not open for the service it was reached from) (for GRF-P1)
- **GRF-4** From a panel of durations or failures, a link opens the traces of that service in the same time range. (not built) (for GRF-P1)

### Home

- **GRF-5** Home shows one row for each of the API, Web, the Worker and the Storyteller: its rate of requests or work, the share that failed, its duration, and how long ago it last reported, each as it is now. (not built: the Storyteller has no row) (for GRF-P1)
- **GRF-6** Home lists the alerts that fire. (for GRF-P1)

### The API and Web

- **GRF-7** The API dashboard shows the rate of requests, the share that ended in a server error, the aborted requests and the duration, each in total and by method and route template. (for GRF-P2)
- **GRF-8** The Web dashboard shows the rate of requests, the server errors, the aborted requests and the duration, by route template. (for GRF-P2)
- **GRF-9** The Web dashboard shows the Core Web Vitals of real browsers at the 75th percentile, by route template. (for GRF-P2)
- **GRF-10** The API and the Web dashboard each list the latest records of failed requests, each with a link to its trace where it has one. (for GRF-P1, GRF-P2)

### The Worker

- **GRF-11** For each Worker role and source, the Worker dashboard shows the work in hand against its limit, the work that ended by outcome, given up for good included, how long it took and waited, and how long stopping took and what it cut off (WRK-13, WRK-39, WRK-40). (not built: never seen with a running Worker) (for GRF-P2)
- **GRF-12** For each Worker role and source, the Worker dashboard shows whether the source is connected, its state, and the units that were taken and never started (WRK-40). (not built: the state, which the Worker reports wrongly) (for GRF-P2, GRF-P6)
- **GRF-13** The Worker dashboard shows how long the Worker's Activities took and which failed, by activity. (for GRF-P2)
- **GRF-34** The Worker dashboard lists the latest records of model calls that the supplier refused to our own account ([MEX-216](../../../../packages/ai/model-execution/REQUIREMENTS.md)), with their reason. (for GRF-P1)

### The Storyteller

- **GRF-14** The Storyteller dashboard shows the attempts that ended, by outcome and reason (WRK-64), the share that failed, and how long an attempt took. (not built: only the count of ended attempts is shown, on the Worker dashboard, from log records; the measurements are sent, SP-473) (for GRF-P2)
- **GRF-15** The Storyteller dashboard shows the model calls by model and outcome, their duration, their tokens in and out and their known cost. (not built)
  Without it, a supplier that slows down or a cost that rises would be found only in single traces. (for GRF-P2)
- **GRF-16** The Storyteller dashboard lists the latest failed attempts, each with a link to its trace. (not built: the list stands on the Worker dashboard) (for GRF-P1, GRF-P2)

### Causes

- **GRF-17** For each of PostgreSQL, Redis, object storage, Temporal, Stripe and the model supplier, the Dependencies dashboard shows, as the programs measure it, the rate of calls, the share that failed and the duration, for each program. (not built: the model supplier, whose measurements (MEX-217) no panel draws yet, and the failures of PostgreSQL, which its client cannot tell) (for GRF-P2, GRF-P6)
- **GRF-18** For each cache, the Dependencies dashboard shows the share of requests answered from it, how long a load took and how many entries were pushed out. (for GRF-P2, GRF-P6)
- **GRF-19** The Node runtime dashboard shows, for each process, event loop utilization, heap use, the time spent in garbage collection, and database pool connections, limits and waiting callers. (not built: garbage collection) (for GRF-P2)
- **GRF-20** The Telemetry dashboard shows, for each kind of signal (logs, metrics and spans), how much the Collector received, dropped and exported; every dropped log record, metric point and span counts. (for GRF-P2, GRF-P3)
- **GRF-21** The Telemetry dashboard shows whether each store of the group answers. (for GRF-P2)

### Honest figures

Constrained by [honest observations](../../../../docs/system/observability-and-operability.md#invariants).

- **GRF-22** Every query of every dashboard runs without error against the group. (for GRF-P3)
- **GRF-23** A series with no data shows as no data, never as zero. (for GRF-P3)
- **GRF-31** A series that is no longer reported shows no further value. (not built: only on Node runtime) (for GRF-P3)

### One format

Constrained by [the format of a dashboard and of a panel](../../../../.agents/stacks/grafana/grafana-content.md#the-format-of-a-dashboard).

- **GRF-24** Every panel has a description, and every panel that draws a figure a unit. (not built: nothing refuses a panel without)
  Without it, a reader would have to know a query to know what a curve means. (for GRF-P4)
- **GRF-25** Every dashboard has the same time range, refresh, tags of its level and order of variables. (for GRF-P4)
- **GRF-26** The `uid` of a dashboard is `offscreen-<name>`, and no two are equal.
  Without a fixed `uid`, the link of an alert or a bookmark would lead nowhere. (for GRF-P1)
- **GRF-33** The title of a dashboard is `Storyhand | <Name>`, and its folder is `Storyhand`. (not built: both say Offscreen) (for GRF-P4)
- **GRF-30** Every dashboard offers the environment, the service and the instance that apply to it, and each query filters by each one that its series carry. (not built: only the API, Web, the Worker, Dependencies and Node runtime offer the process) (for GRF-P1)
- **GRF-29** Every dashboard marks the start of every process, with its version where the application sends one. (not built)
  Without it, a change of a curve could not be set beside the change of the program. (for GRF-P1)
- **GRF-32** The dashboard that an alert names shows what the alert measures, with its limit where it has one. (not built) (for GRF-P1)

### Source

- **GRF-27** Each file in `shared/` is what the source of this unit generates; a committed file that differs is refused. (for GRF-P5)
- **GRF-28** Every metric that an application may send ([what is let in](../dev/REQUIREMENTS.md#what-is-let-in)) is drawn in a panel, read by an alert rule, or listed here with the reason why it is kept. (for GRF-P6)

| Metric without a panel | Why it is kept |
| --- | --- |
| `nodejs.eventloop.time` | The times of which the utilization is the ratio: asked by hand for how long a loop was busy or idle. |
| `v8js.gc.duration` | Waits for its panel on Node runtime (GRF-19). |
| `v8js.memory.heap.space.available_size` | The size of each heap space beside its use: asked by hand when a heap grows. |
| `v8js.memory.heap.space.physical_size` | As above. |
| `v8js.memory.heap.space.size` | As above. |
| `v8js.resource.active` | The open handles and requests of a process: asked by hand when a process does not end or leaks them. |
| `offscreen.worker.source.state` | The Worker reports it wrongly, so no panel draws it until that is repaired (GRF-12). |
| `offscreen.story.attempt.duration` | Waits for the Storyteller dashboard (GRF-14). |
| `gen_ai.client.operation.duration` | Waits for the Storyteller dashboard (GRF-15) and Dependencies (GRF-17). |
| `gen_ai.client.token.usage` | Waits for the Storyteller dashboard (GRF-15). |
| `offscreen.model_call.cost` | Waits for the Storyteller dashboard (GRF-15). |

## Services

None: the unit generates files while it is developed, and holds no logic that runs on a server.

## Folders

| Folder | Holds | May import from |
| --- | --- | --- |
| `dashboards/` | The source of each dashboard, in a file or a folder with a file for each row, and a file for rows that several have alike: titles, descriptions, links, and queries that are no service's work | `builders/`, `metrics/` |
| `builders/` | One builder for each kind of panel and one for a dashboard, which set what the format fixes | none |
| `metrics/` | The names of the metrics as the stores hold them, and the queries of what a service works on | none |
| `./` | The list of the dashboards, and the entry that generates the files | every folder |

## Owned data

None: nothing is stored; the generated files are in Git.

## Invariants

None: every rule that always holds stands under Required behavior.

## Bounds

None: the limits of a panel, such as the number of its series, are the [format](../../../../.agents/stacks/grafana/grafana-content.md#the-format-of-a-panel)'s.

## Best effort

None: a dashboard is generated whole or not at all.

## Concerns

| Concern | Answer |
| --- | --- |
| Authorization | None: who may open Grafana is the [development group](../dev/REQUIREMENTS.md)'s (OBG-11). |
| Untrusted input | None: the unit reads only its own source. |
| Secrets and personal data | None: a panel draws only what was let in ([OBG-4, OBG-41](../dev/REQUIREMENTS.md#what-is-let-in)); an identifier of a story or an attempt appears only in a list of cases, never as a series or a variable. |
| Concurrent calls | None: generating writes files from source, and two runs write the same. |
| Repetition and retry | GRF-27 |
| A dependency fails | GRF-22, GRF-23 |
| Atomicity | None: each file is written whole. |
| Retention and erasure | None: nothing is stored. |
| Telemetry | GRF-20, GRF-28 |
| Paid or external calls | None: nothing is called. |

## Not required

- Dashboards for the servers themselves (PostgreSQL, Redis, RabbitMQ, Temporal, the cluster): they are not measured yet ([release observability](../../../kubernetes/platform/observability/REQUIREMENTS.md), OBR-2), and will be those of their makers.
- Figures of the product, such as stories, passages, accounts and income: telemetry never says what is true ([honest observations](../../../../docs/system/observability-and-operability.md#invariants)).
- Objectives with an error budget: they need real traffic first.
- Alerts: the [development group](../dev/REQUIREMENTS.md#alerts).
- Changing a dashboard in Grafana's interface: the group refuses it (OBG-12).

## Open questions

- **Needs clarification:** what do the Worker's panels show with a running Worker? One session with a working Worker answers it. Decides: the tech lead. Waits: GRF-11.
- **Needs clarification:** the panels of the database pools were never seen in Grafana, and those of the `admin` pool not with a real Admin process. Decides: the tech lead. Waits: GRF-19.
