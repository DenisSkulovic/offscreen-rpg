# infra/kubernetes/platform/temporal requirements

- **ID prefix:** `TMP`
- **Kind:** infrastructure unit
- **Owns:** the Temporal server of a released environment: that it runs and keeps its state, its namespaces and how long a finished history is kept, and who may reach it.
- **Does not own:** its databases and their login ([PostgreSQL platform](../postgres/REQUIREMENTS.md): PG-4, PG-5, PG-16), the workflows ([Worker](../../../../apps/worker/REQUIREMENTS.md), [Story Play](../../../../packages/domain/story-play/REQUIREMENTS.md)), the encryption of what is in a history ([Temporal Payloads](../../../../packages/foundation/temporal-payloads/REQUIREMENTS.md)), or changing workflow code while turns run ([durable execution](../../../../docs/system/compatibility-and-delivery.md#durable-execution)).

## Purpose

This unit runs the server that remembers how far each piece of durable work has come ([0008](../../../../docs/decisions/0008-temporal-durable-execution.md)).
Where Temporal Cloud or another server is attached instead (KUB-4), this unit is not used.
Consumers: the API and the Worker, through the [application chart](../../charts/storyhand/REQUIREMENTS.md).

## Promises

- **TMP-P1** **Work that is under way is not forgotten.** Its progress is kept in the database, so it survives when Temporal is restarted or gets a new version, which is the one tried in development. One check shows that Temporal answers.
  For: [admitted work survives](../../../../docs/system/durability-and-recovery.md#required-behavior), [0008](../../../../docs/decisions/0008-temporal-durable-execution.md#decision), [Story Play](../../../../packages/domain/story-play/REQUIREMENTS.md).
- **TMP-P2** **What a person erased goes from here too.** The record of finished work deletes itself after a set time, so that nothing erased is left here after a week; the copies in the backups of the database follow later (PG-20).
  For: [the bound for an erased story](../../../../docs/system/privacy-and-data-lifecycle.md#bounds), [0016](../../../../docs/decisions/0016-histories-lapse.md#decision), [the Worker](../../../../apps/worker/REQUIREMENTS.md) (WRK-67 to WRK-70).
- **TMP-P3** **Only our own programs can give it work.** Nobody outside can start, stop or look at work.
  For: [trust boundaries](../../../../docs/system/security-boundaries.md#trust-boundaries), [Temporal Payloads](../../../../packages/foundation/temporal-payloads/REQUIREMENTS.md#for-the-tech-lead-to-find-out).

## Interface

### Offers

| Name                                                          | Kind      | Statements          |
| ------------------------------------------------------------- | --------- | ------------------- |
| `temporal-frontend.temporal.svc:7233`                         | Service   | TMP-1, TMP-4, TMP-8 |
| The namespace `storyhand`                                     | namespace | TMP-3               |
| The web interface, where the values turn it on                | Service   | TMP-4               |
| `helmfile --environment <name> --selector name=temporal test` | command   | TMP-6               |

### Errors

| Error                                       | Means                                              | What changed             | Statements |
| ------------------------------------------- | -------------------------------------------------- | ------------------------ | ---------- |
| `temporal needs postgres in the cluster: …` | Temporal is in the cluster and its database is not | Nothing: rendering stops | TMP-1      |

The errors of the server reach the API and the Worker through Temporal's own client.

### Configuration

| Setting                                                                          | Required | Checked by                                                               | Statements |
| -------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------ | ---------- |
| `services.temporal.mode`                                                         | No       | [Rendering](../../REQUIREMENTS.md) (KUB-5)                               | TMP-1      |
| The Secret `postgres-temporal` in both namespaces, for the login at the database | Yes      | The database                                                             | TMP-1      |
| Each namespace and how long it keeps a history                                   | Yes      | The [Worker](../../../../apps/worker/REQUIREMENTS.md) (WRK-68 to WRK-70) | TMP-3      |
| The number of history shards                                                     | Yes      | Nothing                                                                  | TMP-7      |
| Whether the web interface runs                                                   | No       | Nothing                                                                  | TMP-4      |

## Required behavior

### Keeping its state

- **TMP-1** The upstream Temporal server keeps histories and their search in PostgreSQL and in no other store.
  Without it, a second database would have to be run, secured and backed up. (for TMP-P1)
- **TMP-8** The version of the Temporal server is pinned, and equals that of the server inside the [development Temporal](../../../development/README.md#optional-temporal-service) in its first two numbers.
  Every stable version so far begins with 1, so the first number alone would say nothing. (for TMP-P1)
- **TMP-2** Apply creates and upgrades the tables of Temporal before the server version that needs them; if that step fails, the server is not upgraded. (demonstration)
  Without it, a new server could stop on tables that it does not know, and with it all writing. (for TMP-P1)
- **TMP-6** The `helm test` of the release reaches the health check of the server. (for TMP-P1)

### Letting histories lapse

- **TMP-3** Every namespace that the applications use is declared in the values with the time for which it keeps a finished history, and apply creates it when it is absent.
  That time is so short that nothing of what was erased is left [after 7 days](../../../../docs/system/privacy-and-data-lifecycle.md#bounds); the Worker checks it (WRK-68). (for TMP-P2)

### Who can reach it

- **TMP-4** The server takes connections only from the API, the Worker, its own parts, its release test and the Collector of OBR-2, and its web interface, where it runs, none from outside the cluster. (not built: the Collector)
  Without it, any program in the cluster could start or cancel a turn. (for TMP-P3)

## Services

None: the unit is the values of an upstream chart, and holds no server-side logic.

## Folders

None: this section lists the source of packages and apps; the files of this unit are in the [README](README.md#source-map).

## Owned data

| Data                                   | Kept until                                       | Erased by           | Statements   |
| -------------------------------------- | ------------------------------------------------ | ------------------- | ------------ |
| The histories, in Temporal's databases | The time of their namespace after the work ended | The Temporal server | TMP-1, TMP-3 |

Copies of them in the backups of the database are the [PostgreSQL platform's](../postgres/REQUIREMENTS.md#open-questions).

## Invariants

- **TMP-7** The number of parts into which Temporal divides its histories (history shards) is chosen once for an environment and never changes after the first install. (inspection)
  Without it, an environment would be stuck with a number too small for the [design load](../../../../docs/system/performance-and-capacity.md#design-load), because Temporal ignores a later change. (for TMP-P1)

## Bounds

The 72 hours leave room for stored texts that last longer than a history and for a day of deletion, within the 7 days that [the system allows](../../../../docs/system/privacy-and-data-lifecycle.md#bounds).

| Policy value                        | Value                                                                                                              | Serves                          |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------- |
| How long a finished history is kept | 72 hours, in [`defaults.yaml`](../../environments/defaults.yaml)                                                   | TMP-3                           |
| History shards                      | 512, in [`defaults.yaml`](../../environments/defaults.yaml)                                                        | TMP-7                           |
| Connections to the database         | At most 24 for all servers together, 48 while they are replaced, in [`temporal.values.yaml`](temporal.values.yaml) | [KUB-30](../../REQUIREMENTS.md) |
| An attempt to reach the database    | Given up after 5 seconds, there too                                                                                | TMP-1                           |

## Best effort

None: whatever the server has accepted is in PostgreSQL.

## Concerns

| Concern                   | Answer                                                                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Authorization             | TMP-4: whoever can reach the server may use it.                                                                                      |
| Untrusted input           | None: only our own programs reach it (TMP-4).                                                                                        |
| Secrets and personal data | TMP-3; the text in a history is encrypted by [Temporal Payloads](../../../../packages/foundation/temporal-payloads/REQUIREMENTS.md). |
| Concurrent calls          | None: Temporal's own; one execution for one attempt is [Story Play's](../../../../packages/domain/story-play/REQUIREMENTS.md).       |
| Repetition and retry      | None: how often a step is tried is set by the workflows, in [Story Play](../../../../packages/domain/story-play/REQUIREMENTS.md).    |
| A dependency fails        | TMP-2; without PostgreSQL the server accepts nothing, and what it had accepted goes on afterwards (TMP-1).                           |
| Atomicity                 | TMP-2                                                                                                                                |
| Retention and erasure     | TMP-3                                                                                                                                |
| Telemetry                 | None: the server's own counts are gathered by the [release observability](../observability/REQUIREMENTS.md) (OBR-2).                 |
| Paid or external calls    | None: the server calls only its database; model calls are made by the Worker.                                                        |

## Not required

- More than one region, an archive of old histories, or high availability beyond its numbers of replicas.
- Changing the time of a namespace that exists by apply: an operator does it with a command, and the Worker refuses to start until both agree (WRK-70).

## Open questions

### Defects to fix

- The Worker of the chart is told no period for a Temporal in the cluster, so it does not start with one ([WL-24](../../charts/storyhand/REQUIREMENTS.md)).
- **TMP-2:** when the step that prepares the tables fails, Kubernetes removes its Pod and the log with it, so the reason has to be read while it runs. Decides: the tech lead, how.
- **TMP-3:** where Temporal is switched off or attached from outside later, its two databases stay and nothing deletes the histories in them. An operator has to drop them within 7 days; no runbook says so yet. Decides: the tech lead, how.
- **TMP-3:** a namespace that is lost while the values stay the same, as after a restored database, comes back only with `helmfile sync`, because `apply` skips a release without a change.

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

No question was found.
