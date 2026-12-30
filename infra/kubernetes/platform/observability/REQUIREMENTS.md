# infra/kubernetes/platform/observability requirements

- **ID prefix:** `OBR`
- **Kind:** infrastructure unit
- **Owns:** gathering what the programs and the cluster of a released environment report about themselves, and sending it to a place outside the cluster.
- **Does not own:** what a program reports ([Observability](../../../../packages/foundation/observability/REQUIREMENTS.md)), what may never be in it ([privacy and data lifecycle](../../../../docs/system/privacy-and-data-lifecycle.md#invariants)), or the place that stores and shows it (for Kind the [group on the workstation](../../../platform/observability/dev/REQUIREMENTS.md)).

## Purpose

This unit collects logs, metrics and traces in the cluster and sends them to a backend that does not fall with it ([0013](../../../../docs/decisions/0013-opentelemetry.md)).
That backend is a hosted service or a stack of its own for a hosted environment, and a Compose instance on the workstation for Kind.
Built is the way of what the applications report; what the cluster itself knows is not gathered yet.
Consumers: Web, the API and the Worker, which send to it, and the operator, who reads the backend.

## Promises

- **OBR-P1** **When the cluster is lost, what happened in it can still be read.** Reports are sent out of it at once and none is kept only inside; what was still waiting to be sent is lost. The state of the cluster itself is not among them yet.
  For: [release telemetry leaves the cluster](../../../../docs/decisions/0013-opentelemetry.md#consequences), [release environment](https://github.com/DenisSkulovic/offscreen-rpg/issues/176), [the telemetry of Kind](../../../kind/REQUIREMENTS.md) (KND-9).
- **OBR-P2** **An operator sees all parts in one place.** The programs, the services under them and the machines all report there, each under the name of its environment. Only the programs do so yet.
  For: [useful diagnostic coverage](../../../../docs/system/observability-and-operability.md#telemetry), [navigable operator view](../../../../docs/system/observability-and-operability.md#telemetry), [the application chart](../../charts/storyhand/REQUIREMENTS.md) (WL-12).
- **OBR-P3** **Nothing private leaves the cluster this way.** Only what was declared beforehand is sent on, and only the one part that has to read files of a machine may do so.
  For: [no private content in ordinary telemetry](../../../../docs/system/privacy-and-data-lifecycle.md#invariants), [bounded vocabularies](../../../../docs/system/observability-and-operability.md#invariants), [least secret per process](../../../../docs/system/security-boundaries.md#invariants).
- **OBR-P4** **Trouble with the reports harms nobody.** When the place that stores them is down, no program waits. What cannot be sent is held a little, then dropped, and the loss is counted. The count stays in the Collector, where nobody sees it yet.
  For: [best effort](../../../../docs/system/observability-and-operability.md#best-effort), [telemetry cannot exhaust resources](../../../../docs/system/performance-and-capacity.md#invariants).

## Interface

### Offers

| Name                                         | Kind    | Statements            |
| -------------------------------------------- | ------- | --------------------- |
| The Collector's OTLP endpoint in the cluster | Service | OBR-1                 |
| Every signal, at the backend, over OTLP      | export  | OBR-2 to OBR-4, OBR-8 |

### Errors

None: a program that cannot send loses only that signal ([Observability](../../../../packages/foundation/observability/REQUIREMENTS.md)); losses here are counted (OBR-5, OBR-8).

### Configuration

| Setting                               | Required | Checked by | Statements |
| ------------------------------------- | -------- | ---------- | ---------- |
| `services.telemetry.backend.endpoint` | Yes      | Rendering  | OBR-3      |
| `environment.name`                    | Yes      | Rendering  | OBR-4      |

## Required behavior

### Gathering

- **OBR-1** One OpenTelemetry Collector takes OTLP from every application, and from nobody else, at the endpoint that the application chart gives them (WL-12). (for OBR-P2)
- **OBR-2** The Collector also gathers what the cluster knows: the state of its objects, the metrics of its machines, containers and platform services, and the logs of containers. (not built)
  Without it, a database that is full or a program that is killed would not show. (for OBR-P2)
- **OBR-6** Where reading the logs of containers needs a path of the machine, only that collector gets it, in a namespace of its own, listed with the reason as an exception to the restricted Pod Security of all others (KUB-22). (not built) (for OBR-P3)

### Sending on

- **OBR-8** The Collector sends on only what is declared for a known producer: its messages, metrics, spans and their attributes; anything else is dropped whole and counted.
  The declaration is the one of the [group on the workstation](../../../platform/observability/dev/REQUIREMENTS.md#what-is-let-in), read from its file, so that there is one list.
  Without it, a line in which the database quotes private text would leave the cluster. (for OBR-P3)
- **OBR-3** The Collector sends every such signal over OTLP to the endpoint outside the cluster that the values name, with a credential from a Secret where the backend asks for one; nothing in the cluster stores telemetry. (not built: the credential) (for OBR-P1)
- **OBR-4** Every signal carries the name of the environment from the values, as `deployment.environment.name`; one that names another is dropped.
  Without it, a rehearsal could not be told from the real thing in the same backend. (for OBR-P2)

## Services

None: the unit is the configuration of an upstream Collector, and holds no server-side logic.

## Folders

None: this section lists the source of packages and apps; the files of this unit are in the [README](README.md#source-map).

## Owned data

None: what waits to be sent is in memory only (OBR-5), and what was sent belongs to the backend.

## Invariants

None: every rule that always holds stands under Required behavior.

## Bounds

| Policy value          | Value                                            | Serves |
| --------------------- | ------------------------------------------------ | ------ |
| The queue, and memory | [`collector.values.yaml`](collector.values.yaml) | OBR-5  |

## Best effort

- **OBR-5** While the backend cannot be reached, signals wait in a queue of limited size in memory; what does not fit is dropped and counted.
  No program waits for it. (for OBR-P4)

## Concerns

| Concern                   | Answer                                                                                             |
| ------------------------- | -------------------------------------------------------------------------------------------------- |
| Authorization             | OBR-3, OBR-6; who may read the backend is decided there.                                           |
| Untrusted input           | OBR-8                                                                                              |
| Secrets and personal data | OBR-3, OBR-8                                                                                       |
| Concurrent calls          | None: signals do not depend on each other.                                                         |
| Repetition and retry      | OBR-5: a signal may be sent again while it is in the queue, and nothing depends on an exact count. |
| A dependency fails        | OBR-5                                                                                              |
| Atomicity                 | None: each signal stands by itself.                                                                |
| Retention and erasure     | None: nothing is stored here, and OBR-8 lets nothing pass that would have to be erased.            |
| Telemetry                 | OBR-5, OBR-8: the Collector counts what it drops.                                                  |
| Paid or external calls    | None: only the backend is called; whether it costs money is decided when an environment names it.  |

## Not required

- Storing or showing telemetry in the cluster.
- Alerts and calling somebody out; who is told of what is asked in the sets that need it, such as the [PostgreSQL platform](../postgres/REQUIREMENTS.md#for-the-tech-lead-to-find-out).
- A queue that survives a restart, or delivery without loss.

## Open questions

### Defects to fix

- **OBR-2, OBR-6:** a database that is full, a program that was killed and the log of the Gateway or of a migration are only visible with `kubectl`, while the cluster exists.
- **OBR-3:** the Collector sends no credential and does not encrypt, which is enough for a backend on the same machine only. A hosted environment needs both first.
- **OBR-8:** the list covers the attributes of a span, but not its events, links or status text: those pass unexamined. No program sends any today, as far as its code shows, and the first that recorded an exception this way would send its text. Target: the list of the [group](../../../platform/observability/dev/REQUIREMENTS.md#what-is-let-in) drops them, for both places. Decides: the tech lead, how.
- A release has traces of Web only: the API makes its spans in development alone ([API-51](../../../../apps/api/REQUIREMENTS.md)), so a slow request cannot be followed into it. Most of what is kept are the health checks of Web, every few seconds. Decides: the tech lead, with that set. Waits: OBR-P2.
- What the Collector dropped or could not send is counted in its own metrics, and nothing sends these on.

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

No question was found.
