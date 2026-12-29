# infra/kubernetes/platform/observability requirements

- **ID prefix:** `OBR`
- **Kind:** infrastructure unit
- **Owns:** gathering what the programs and the cluster of a released environment report about themselves, and sending it to a place outside the cluster.
- **Does not own:** what a program reports ([Observability](../../../../packages/foundation/observability/REQUIREMENTS.md)), what may never be in it ([privacy and data lifecycle](../../../../docs/system/privacy-and-data-lifecycle.md#invariants)), or the place that stores and shows it (for Kind the [group on the workstation](../../../platform/observability/dev/REQUIREMENTS.md)).

## Purpose

This unit collects logs, metrics and traces in the cluster and sends them to a backend that does not fall with it ([0013](../../../../docs/decisions/0013-opentelemetry.md)).
That backend is a hosted service or a stack of its own for a hosted environment, and a Compose instance on the workstation for Kind.
Nothing of it is built, so every statement is a target.
Consumers: Web, the API and the Worker, which send to it, and the operator, who reads the backend.

## Promises

- **OBR-P1** **When the cluster is lost, what happened in it can still be read.** Reports are sent out of it at once and none is kept only inside; what was still waiting to be sent is lost. This is not built yet.
  For: [release telemetry leaves the cluster](../../../../docs/decisions/0013-opentelemetry.md#consequences), [release environment](https://github.com/DenisSkulovic/offscreen-rpg/issues/176), [the telemetry of Kind](../../../kind/REQUIREMENTS.md) (KND-9).
- **OBR-P2** **An operator sees all parts in one place.** The programs, the services under them and the machines all report there, each under the name of its environment. This is not built yet.
  For: [useful diagnostic coverage](../../../../docs/system/observability-and-operability.md#telemetry), [navigable operator view](../../../../docs/system/observability-and-operability.md#telemetry), [the application chart](../../charts/storyhand/REQUIREMENTS.md) (WL-12).
- **OBR-P3** **Nothing private leaves the cluster this way.** Only what was declared beforehand is sent on, and only the one part that has to read files of a machine may do so. This is not built yet.
  For: [no private content in ordinary telemetry](../../../../docs/system/privacy-and-data-lifecycle.md#invariants), [bounded vocabularies](../../../../docs/system/observability-and-operability.md#invariants), [least secret per process](../../../../docs/system/security-boundaries.md#invariants).
- **OBR-P4** **Trouble with the reports harms nobody.** When the place that stores them is down, no program waits. What cannot be sent is held a little, then dropped, and the loss is counted. This is not built yet.
  For: [best effort](../../../../docs/system/observability-and-operability.md#best-effort), [telemetry cannot exhaust resources](../../../../docs/system/performance-and-capacity.md#invariants).

## Interface

None of it is built.

### Offers

| Name                                         | Kind    | Statements            |
| -------------------------------------------- | ------- | --------------------- |
| The Collector's OTLP endpoint in the cluster | Service | OBR-1                 |
| Every signal, at the backend, over OTLP      | export  | OBR-2 to OBR-4, OBR-8 |

### Errors

None: a program that cannot send loses only that signal ([Observability](../../../../packages/foundation/observability/REQUIREMENTS.md)); losses here are counted (OBR-5, OBR-8).

### Configuration

| Setting                                     | Required | Checked by    | Statements |
| ------------------------------------------- | -------- | ------------- | ---------- |
| The endpoint of the backend, and its Secret | Yes      | The Collector | OBR-3      |
| `environment.name`                          | Yes      | Nothing       | OBR-4      |

## Required behavior

### Gathering

- **OBR-1** One OpenTelemetry Collector takes OTLP from every application, at the endpoint that the application chart gives them (WL-12). (not built) (for OBR-P2)
- **OBR-2** The Collector also gathers what the cluster knows: the state of its objects, the metrics of its machines, containers and platform services, and the logs of containers. (not built)
  Without it, a database that is full or a program that is killed would not show. (for OBR-P2)
- **OBR-6** Where reading the logs of containers needs a path of the machine, only that collector gets it, in a namespace of its own, listed with the reason as an exception to the restricted Pod Security of all others (KUB-22). (not built) (for OBR-P3)

### Sending on

- **OBR-8** The Collector sends on only what is declared for a known producer: its messages, metrics, spans and their attributes; anything else is dropped whole and counted. (not built)
  Without it, a line in which the database quotes private text would leave the cluster. (for OBR-P3)
- **OBR-3** The Collector sends every such signal over OTLP to the endpoint outside the cluster that the values name, with a credential from a Secret; nothing in the cluster stores telemetry. (not built) (for OBR-P1)
- **OBR-4** Every signal carries the name of the environment from the values, as `deployment.environment.name`. (not built)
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

None: the size of the queue (OBR-5) is not chosen yet.

## Best effort

- **OBR-5** While the backend cannot be reached, signals wait in a queue of limited size in memory; what does not fit is dropped and counted. (not built)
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

- Nothing is built: a release sends telemetry only where an endpoint is attached from outside, and then nothing but what the applications report.

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

No question was found.
