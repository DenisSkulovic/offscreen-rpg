# infra/kubernetes/platform/postgres requirements

- **ID prefix:** `PG`
- **Kind:** infrastructure unit
- **Owns:** the PostgreSQL server of a released environment: its instances, its logins and what each may do, who may connect, and its backups and how long they are kept.
- **Does not own:** that its volumes outlive a release ([release definition](../../REQUIREMENTS.md): KUB-20, KUB-21), the structure of the data and the connections of a program ([db](../../../../packages/foundation/db/REQUIREMENTS.md)), when an account or a story is erased ([privacy and data lifecycle](../../../../docs/system/privacy-and-data-lifecycle.md#erasure)), or which program gets which login ([application chart](../../charts/storyhand/REQUIREMENTS.md)).

## Purpose

This unit runs the database of a released environment inside the cluster, through the CloudNativePG operator.
Where a hosted PostgreSQL is attached instead (KUB-4), this unit is not used.
Nothing is released today, and this unit is checked by rendering only: neither a backup nor a restore has ever been made with it.
Consumers: the API, the Worker, the migration Job and the billing repair ([application chart](../../charts/storyhand/REQUIREMENTS.md)), and [Temporal](../temporal/REQUIREMENTS.md).

## Promises

- **PG-P1** **What was saved is not lost with the server.** A change that was confirmed survives a crash. Where the environment names a place for backups, everything is copied there all the time: when the disk is lost, at most the last five minutes are, and the stories are back within an hour. The way back from a backup is not built yet.
  For: [backup and restore](../../../../docs/system/durability-and-recovery.md#required-behavior), [history is exact and persistent](../../../../docs/product/foundations/vision.md#history-is-exact-and-persistent), [db](../../../../packages/foundation/db/REQUIREMENTS.md#not-required).
- **PG-P2** **What was erased also goes from the backups, and does not come back.** 30 days after something is erased here, no backup holds it any more, and a restored database is cleared of it before anybody uses it. Today it takes a day longer, the backups of an environment that is given up stay for ever, and nothing clears a restored database.
  For: [erasure](../../../../docs/system/privacy-and-data-lifecycle.md#erasure), [erasure is not undone](../../../../docs/system/privacy-and-data-lifecycle.md#invariants), [when an account is deleted](../../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted), [AuthN](../../../../packages/platform/authn/REQUIREMENTS.md) (AN-103).
- **PG-P3** **Only our own programs get at the data, each with its own rights.** No login is all-powerful, the programs that serve people cannot change the structure, and Temporal and the applications do not see each other's data. Nobody can listen on the way. That the server's own log holds no private words is not built yet.
  For: [secrets and credentials](../../../../docs/system/security-boundaries.md#secrets-and-credentials), [least secret per process](../../../../docs/system/security-boundaries.md#invariants), [no private content in ordinary telemetry](../../../../docs/system/privacy-and-data-lifecycle.md#invariants), [the application chart](../../charts/storyhand/REQUIREMENTS.md) (WL-10).
- **PG-P4** **The programs meet the database that they were tested with.** It has the version and the rights of the one in development, and is reached the same way as a hosted one. One check shows whether a program gets in.
  For: [environment parity](../../../../docs/system/compatibility-and-delivery.md#environment-parity), [the release definition](../../REQUIREMENTS.md) (KUB-4), [db](../../../../packages/foundation/db/REQUIREMENTS.md) (DB-52).

## Interface

### Offers

| Name                                                                          | Kind     | Statements               |
| ----------------------------------------------------------------------------- | -------- | ------------------------ |
| `postgres-rw.postgres.svc:5432`, database `storyhand`                         | Service  | PG-1, PG-2, PG-7, PG-15  |
| The logins `game_migrate`, `game_runtime` and, with Temporal here, `temporal` | role     | PG-4, PG-5, PG-16, PG-17 |
| The databases `temporal` and `temporal_visibility`, with Temporal here        | database | PG-5, PG-16              |
| The backups at `postgres.backup.destinationPath`                              | objects  | PG-8, PG-9, PG-10, PG-20 |
| `helmfile --environment <name> --selector name=postgres test`                 | command  | PG-11                    |

### Errors

| Error                                                                | Means                                                | What changed | Statements         |
| -------------------------------------------------------------------- | ---------------------------------------------------- | ------------ | ------------------ |
| `backup.destinationPath is required`, `backup.retention is required` | Backups are on, and a value they need is missing     | Nothing      | PG-8, PG-9         |
| A refused or unanswered connection                                   | The program, its login or its way in is not admitted | Nothing      | PG-7, PG-15, PG-16 |

### Configuration

The values and their defaults are in [`environments/defaults.yaml`](../../environments/defaults.yaml).

| Setting                                                                                                   | Required               | Checked by   | Statements  |
| --------------------------------------------------------------------------------------------------------- | ---------------------- | ------------ | ----------- |
| `postgres.instances`, `postgres.image`                                                                    | No                     | The operator | PG-1, PG-2  |
| `postgres.storageSize`, `postgres.maxConnections`, `postgres.resources`                                   | No                     | The operator | PG-1        |
| `postgres.backup.enabled`                                                                                 | No, and off by default | Nothing      | PG-8        |
| `postgres.backup.destinationPath`, `.endpointURL`, `.secretName`                                          | With backups           | Rendering    | PG-8        |
| `postgres.backup.schedule`, `postgres.backup.retention`                                                   | No                     | The operator | PG-8, PG-20 |
| The Secrets `postgres-game-migrate`, `postgres-game-runtime` and, with Temporal here, `postgres-temporal` | Yes                    | The operator | PG-4        |

## Required behavior

### The server

- **PG-1** An operator, CloudNativePG at a pinned version, runs one PostgreSQL cluster with the number of instances that the values give. (for PG-P1)
- **PG-3** Where more than one instance runs, another takes over when the first fails or is replaced, as for a new version. (demonstration)
  Without it, everybody would wait until the one server is back. (for PG-P1)
- **PG-21** What the server has confirmed survives a crash or restart of it.
  Without it, a setting that trades this for speed could lose a paid passage in silence. (for PG-P1)
- **PG-2** The major version of PostgreSQL is pinned and equals that of the development database. (for PG-P4)
- **PG-11** The `helm test` of the release logs in as the runtime role and runs a query. (for PG-P4)

### Who gets in, and to what

- **PG-4** Each kind of consumer has a login of its own, for the migration, the running applications and Temporal; none is a superuser or may create roles or databases.
  Its password comes from a Secret that the values name. (for PG-P3)
- **PG-5** The application database belongs to the migration role, and Temporal's two databases, for its histories and its search, belong to the Temporal role. (for PG-P3)
- **PG-16** The server refuses a connection of an application role to a database of Temporal, and one of the Temporal role to the application database. (for PG-P3)
- **PG-17** In the application database the runtime role has exactly the rights it has in a development database.
  It reads and writes rows, takes the next value of a sequence, and creates nothing, temporary tables included. (for PG-P3, PG-P4)
- **PG-6** Each consumer gets its connection from a Secret with the keys `host`, `port`, `dbname`, `user`, `password` and `uri`, and the `uri` asks for encryption; a hosted PostgreSQL is attached with the same keys. (inspection) (for PG-P4)
- **PG-7** The database takes connections only from the API, the Worker, the migration Job, the billing repair, Temporal, the operator, its own instances and its release test. (for PG-P3)
- **PG-15** The server accepts no unencrypted connection over the network. (for PG-P3)
- **PG-18** The server's log holds no row, no parameter and no value of a refused statement. (not built)
  Without it, a passage or a prompt that the database refuses is written into the log. (for PG-P3)

### Backup and restore

Constrained by [durability and recovery](../../../../docs/system/durability-and-recovery.md#required-behavior).

- **PG-8** Where backups are on, the server archives its log of changes continuously and takes a full backup on the schedule in the values, to the object storage that they name, outside its own volumes. (for PG-P1)
- **PG-9** The operator removes the backups that the retention in the values no longer needs, and no other process deletes one. (for PG-P1, PG-P2)
- **PG-10** A documented procedure creates a new cluster from the backups, as it was at a chosen time. (not built) (demonstration) (for PG-P1)
- **PG-19** After a restore, no person gets in and no work runs before what was erased since the chosen time is erased again, and paid calls made since are reconciled with their suppliers. (not built) (demonstration)
  Without it, a deleted account would come back, and a model call be paid twice. (for PG-P2)

## Services

None: the unit is a Helm chart and the values of an operator, and holds no server-side logic.

## Files

None: this section lists the source of packages and apps; the files of this unit are in the [README](README.md#source-map).

## Owned data

| Data                                        | Kept until                                                              | Erased by                        | Statements     |
| ------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------- | -------------- |
| The volumes of the cluster                  | The environment is torn down                                            | The teardown, which is not built | KUB-20, KUB-21 |
| The backups, with all that the volumes held | The retention no longer needs them, while the cluster runs and backs up | The operator; afterwards nobody  | PG-9, PG-20    |

What the rows mean belongs to the package that owns each table.

## Invariants

None: every rule that always holds stands under Required behavior, beside what it binds.

## Bounds

- **PG-13** **Objective:** when the volumes are lost, at most the last 5 minutes of committed changes are, measured in the rehearsal of PG-10. (not built) (demonstration) (for PG-P1)
- **PG-14** **Objective:** a restore (PG-10) makes the database available within 1 hour, measured in the rehearsal at its size of data. (not built) (demonstration) (for PG-P1)
- **PG-20** **Limit:** 30 days after something is erased from the database, no backup holds it, also when backups were switched off or failed, or the environment was torn down. (not built)
  Without it, private stories would outlive the promise to delete them. (for PG-P2)

| Policy value                | Value                                                                     | Serves      |
| --------------------------- | ------------------------------------------------------------------------- | ----------- |
| `postgres.backup.schedule`  | Every day at 3:00, in [`defaults.yaml`](../../environments/defaults.yaml) | PG-8        |
| `postgres.backup.retention` | 30 days, in [`defaults.yaml`](../../environments/defaults.yaml)           | PG-9, PG-20 |
| `archive_timeout`           | 5 minutes, in [`cluster.yaml`](chart/templates/cluster.yaml)              | PG-13       |

## Best effort

None: a confirmed change is kept or its loss is bounded (PG-13).

## Concerns

| Concern                   | Answer                                                                                                                             |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | PG-4, PG-5, PG-7, PG-16, PG-17                                                                                                     |
| Untrusted input           | None: only our own programs connect (PG-7), and they check what people send.                                                       |
| Secrets and personal data | PG-4, PG-6, PG-15, PG-18; encryption of disk and backups is an [open question](#for-the-tech-lead-to-find-out).                    |
| Concurrent calls          | None: transactions are [db's](../../../../packages/foundation/db/REQUIREMENTS.md), and one operator changes the cluster.           |
| Repetition and retry      | PG-19; a missed or failed backup is followed by that of the next day.                                                              |
| A dependency fails        | PG-3, PG-21; who learns that backups fail is an [open question](#for-the-tech-lead-to-find-out).                                   |
| Atomicity                 | None: the unit makes no change of its own to the data; a restore brings all databases back to one moment (PG-10).                  |
| Retention and erasure     | PG-9, PG-19, PG-20                                                                                                                 |
| Telemetry                 | PG-18; the counts of the server are for the [release observability](../observability/REQUIREMENTS.md) (OBR-2), which is not built. |
| Paid or external calls    | None: the unit orders nothing; the storage of the backups is the choice of the environment's operator.                             |

## Not required

- A pooler of connections: none until a measured load needs one.
- Logical replication, sharding or more than one cluster.
- Programs that verify the server's certificate inside the cluster: PG-7 limits who reaches the server. A hosted database may ask for it in its `uri`.
- Backups that survive the loss of the Kind cluster when their store is inside it ([Kind](../../../kind/REQUIREMENTS.md#not-required)).

## Open questions

### Defects to fix

- **PG-20:** three things keep an erased text longer than 30 days. A retention of 30 days keeps the full backup [before its beginning as well](https://cloudnative-pg.io/plugin-barman-cloud/docs/retention/), so with a daily one it takes about 31. Only a running cluster with backups on removes old ones, so when they are switched off, or the environment is torn down, the last 30 days of private stories stay for ever. And when new backups fail, the old ones stay too. Recommended: a retention of 28 days, a rule of the bucket itself that ends every object after its time, and a teardown that names the backups. Decides: the tech lead, how; a rule of the bucket changes PG-9.
- **PG-10, PG-13, PG-14:** nothing can be restored. The chart only ever begins an empty database, and [no runbook](../../../../docs/runbooks/README.md) says how. A new environment has besides no full backup until 3:00 of its first night.
- **PG-19:** what was erased since is known only to the database that was lost. Recommended: each erasure is also noted, by its identifier alone, outside the database, for as long as a backup is kept. Decides: the tech lead.
- **PG-18:** the server logs the refused row or a piece of the value by default, and neither this cluster nor the [development server](../../../../compose.yaml) changes that. Target: `log_error_verbosity = terse` on both, which leaves out the row but not a value that the message itself quotes; `log_parameter_max_length_on_error` stays 0, its default. Decides: the tech lead, how the rest is kept out.
- The product says that a deleted account's private content is ["really deleted"](../../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted) after 30 days, and the system lets [backups keep it for 30 more](../../../../docs/system/privacy-and-data-lifecycle.md#erasure). People are not told. Recommended, as other services do: the product page says that copies in backups follow within 30 more days. Decides: the owner approves the sentence.

### Questions for the owner

One approval is needed: the sentence about backups, the last defect above.

### For the tech lead to find out

- **Needs clarification:** must a second instance confirm a change before it counts as made? Without that, the loss of the first instance can cost the last changes although the disk of the second is whole; the affected work then [stops until it is reconciled](../../../../docs/system/durability-and-recovery.md#invariants). With it, a change waits for the second, and with only two instances nothing can be saved while one is away. Recommended: yes, from three instances on. Decides: the tech lead, before an environment runs more than one. Waits: PG-3.
- **Needs clarification:** are the disk and the backups encrypted where they lie? [db](../../../../packages/foundation/db/REQUIREMENTS.md#for-the-tech-lead-to-find-out) and [Text Versioning](../../../../packages/foundation/text-versioning/REQUIREMENTS.md) ask it too, and no page says so. Recommended: a system page demands both, as hosted databases do. Decides: the tech lead. Waits: PG-P3.
- **Needs clarification:** who learns that the backups fail? Nobody is told, old ones then stay (PG-20), and the changes that wait to be archived fill the disk until the database stops. Recommended: an alert on the age of the last backup and of the last archived change, once the [release observability](../observability/REQUIREMENTS.md) exists. Decides: the tech lead. Waits: PG-13, PG-20.
- **Needs clarification:** may the backups hold Temporal's histories? They hold encrypted text of an erased story for [up to 7 days](../../../../docs/system/privacy-and-data-lifecycle.md#bounds), and a backup of this cluster copies them with everything else, for 30 more. Recommended: the system page says so beside its bound. Decides: the tech lead. Waits: nothing until Temporal runs here.
