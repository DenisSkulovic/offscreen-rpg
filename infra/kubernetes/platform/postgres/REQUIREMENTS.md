# infra/kubernetes/platform/postgres requirements

- **ID prefix:** `PG`
- **Kind:** infrastructure unit
- **Owns:** the PostgreSQL server of a released environment: its instances, its logins and what each may do, who may connect, and its backups and how long they are kept.
- **Does not own:** that its volumes outlive a release ([release definition](../../REQUIREMENTS.md): KUB-20, KUB-21), the structure of the data and the connections of a program ([db](../../../../packages/foundation/db/REQUIREMENTS.md)), when an account or a story is erased ([privacy and data lifecycle](../../../../docs/system/privacy-and-data-lifecycle.md#erasure)), or which program gets which login ([application chart](../../charts/storyhand/REQUIREMENTS.md)).

## Purpose

This unit runs the database of a released environment inside the cluster, through the CloudNativePG operator.
Where a hosted PostgreSQL is attached instead (KUB-4), this unit is not used.
Nothing is released today, and this unit is checked by rendering; what a run on a cluster showed is in the [README](../../README.md). Neither a backup nor a restore has ever been made with it.
The operator restores one with the [restore runbook](../../../../docs/runbooks/release/restore-database.md).
Consumers: the API, the Worker, the migration Job, the billing repair, the publication of the built-in Storytellers, the clearing of expired sign-ins, the correction of costs, the clearing of pictures and the erasure of deleted accounts ([application chart](../../charts/storyhand/REQUIREMENTS.md)), and [Temporal](../temporal/REQUIREMENTS.md).

## Promises

- **PG-P1** **What was saved is not lost with the server.** A change that was confirmed survives a crash. Everything is copied elsewhere all the time: when the disk is lost, at most the last five minutes are, and the data are back within an hour. Where several servers run, another takes over when one fails, and the last changes can then still be lost. An environment that real people can use is refused without backups. The way back from them is described, and has never been run.
  For: [backup and restore](../../../../docs/system/durability-and-recovery.md#required-behavior), [history is exact and persistent](../../../../docs/product/foundations/vision.md#history-is-exact-and-persistent), [db](../../../../packages/foundation/db/REQUIREMENTS.md#not-required).
- **PG-P2** **What was erased also goes from the backups, and does not come back.** 40 days after something is erased, no backup holds it any more, and a restored database is cleared of it before anybody uses it. This is not finished: the backups of an environment that is given up, or of a server that was restored, stay for ever, and nothing clears a restored database, which therefore stays closed.
  For: [erasure](../../../../docs/system/privacy-and-data-lifecycle.md#erasure), [erasure is not undone](../../../../docs/system/privacy-and-data-lifecycle.md#invariants), [when an account is deleted](../../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted), [AuthN](../../../../packages/platform/authn/REQUIREMENTS.md) (AN-103).
- **PG-P3** **Only our own programs get at the data, each with its own rights.** The programs that people use cannot change how the data is built, and Temporal and our programs do not see each other's. What travels to the database and back is encrypted. That the database's own log holds no private words is not built yet.
  For: [secrets and credentials](../../../../docs/system/security-boundaries.md#secrets-and-credentials), [least secret per process](../../../../docs/system/security-boundaries.md#invariants), [no private content in ordinary telemetry](../../../../docs/system/privacy-and-data-lifecycle.md#invariants), [the application chart](../../charts/storyhand/REQUIREMENTS.md) (WL-10).
- **PG-P4** **The programs meet the database that they were tested with.** It has the version and the rights of the one in development, and is reached the same way as a hosted one. One check shows whether a program gets in.
  For: [environment parity](../../../../docs/system/compatibility-and-delivery.md#environment-parity), [the release definition](../../REQUIREMENTS.md) (KUB-4), [db](../../../../packages/foundation/db/REQUIREMENTS.md) (DB-52).

## Interface

### Offers

| Name | Kind | Statements |
| --- | --- | --- |
| `postgres-rw.postgres.svc:5432`, database `storyhand` | Service | PG-1, PG-2, PG-7, PG-15 |
| The logins `game_migrate`, `game_runtime` and, with Temporal here, `temporal` | role | PG-4, PG-5, PG-16, PG-17 |
| The databases `temporal` and `temporal_visibility`, with Temporal here | database | PG-5, PG-16 |
| The backups at `postgres.backup.destinationPath` | objects | PG-8, PG-9, PG-10, PG-20 |
| `helmfile --environment <name> --selector name=postgres test` | command | PG-11 |
| A database begun from backups, through `postgres.restore` | values | PG-10, PG-25, PG-26 |

### Errors

| Error | Means | What changed | Statements |
| --- | --- | --- | --- |
| `backup.destinationPath is required`, `backup.retention is required` | Backups are on, and a value they need is missing | Nothing | PG-8, PG-9 |
| `… needs backups of its database: set …` | An environment that others trust has none; the settings that are missing are named | Nothing | PG-24 |
| `a restore needs backups: …`, `a restore may not write into the archive it reads: …`, `restore.serverName is required …`, `restore.targetTime needs a zone …` | The settings of a restore contradict each other, or are incomplete | Nothing | PG-25 |
| `the database that runs here was restored, and these values have no restore.serverName …`, `restore.open is true or false …` | The values would open a restored database | Nothing | PG-26 |
| A refused or unanswered connection | The program, its login or its way in is not admitted | Nothing | PG-7, PG-15, PG-16 |

### Configuration

The values and their defaults are in [`environments/defaults.yaml`](../../environments/defaults.yaml).

| Setting | Required | Checked by | Statements |
| --- | --- | --- | --- |
| `postgres.instances`, `postgres.image` | No | The operator | PG-1, PG-2 |
| `postgres.storageSize`, `postgres.maxConnections`, `postgres.resources` | No | The operator | PG-1 |
| `postgres.backup.enabled` | Where `tls.localCa` is off; off by default | Rendering | PG-8, PG-24 |
| `postgres.backup.destinationPath`, `.endpointURL`, `.secretName` | With backups | Rendering | PG-8, PG-24 |
| `postgres.backup.serverName` | After a restore, for good | Rendering | PG-25 |
| `postgres.restore.serverName`, `.targetTime`, `.open` | To restore | Rendering | PG-10, PG-25, PG-26 |
| `postgres.backup.schedule`, `postgres.backup.retention` | No | The operator | PG-8, PG-20 |
| The Secrets `postgres-game-migrate`, `postgres-game-runtime` and, with Temporal here, `postgres-temporal` | Yes | The operator | PG-4 |

## Required behavior

### The server

- **PG-1** An operator, CloudNativePG at a pinned version, runs one PostgreSQL cluster with the number of instances that the values give. (for PG-P1)
- **PG-3** Where several instances run, another takes over when the first fails or is replaced, as for a new version. (demonstration)
  Without it, everybody would wait until the one server is back. (for PG-P1)
- **PG-21** What the server has confirmed survives a crash or restart of it, when the same server comes back.
  Without it, a setting that trades this for speed could lose confirmed work, even paid work, in silence. (for PG-P1)
- **PG-2** The major version of PostgreSQL is pinned and equals that of the development database. (for PG-P4)
- **PG-11** The `helm test` of the release logs in as the runtime role and runs a query. (for PG-P4)

### Who gets in, and to what

- **PG-4** Each kind of consumer has a login of its own, for the migration, the running applications and Temporal; none is a superuser or may create roles or databases.
  Its password comes from a Secret that the values name. (for PG-P3)
- **PG-5** The application database belongs to the migration role, and Temporal's two databases, for its histories and its search, belong to the Temporal role. (for PG-P3)
- **PG-16** The server refuses a connection of an application role to a database of Temporal, and one of the Temporal role to the application database.
  The declared permissions are tested; the refusal itself is a demonstration. (for PG-P3)
- **PG-17** In the application database the runtime role has exactly the rights it has in a development database.
  It reads and writes rows, takes the next value of a sequence, and creates nothing, temporary tables included. (for PG-P3, PG-P4)
- **PG-6** Each consumer gets its connection from a Secret with the keys `host`, `port`, `dbname`, `user`, `password` and `uri`, and the `uri` asks for encryption; a hosted PostgreSQL is attached with the same keys. (inspection) (for PG-P4)
- **PG-7** The database takes connections only from the API, the Worker, the Jobs that migrate, repair billing, publish Storytellers, clear expired sign-ins, correct costs and clear pictures, a program of the role `billing`, Temporal, the operator, its own instances, its release test and the Collector of OBR-2. (not built: the Collector) (for PG-P3)
- **PG-15** The server accepts no unencrypted connection over the network. (for PG-P3)
- **PG-18** The server's log holds no row, no parameter and no value of a refused statement.
  Without it, a private text that the database refuses is written into the log. (for PG-P3)
- **PG-23** The server counts what each statement costs, utility statements left out.
  In the application database only a superuser reads that, as in development ([DEV-69, DEV-70](../../../development/REQUIREMENTS.md#required-behavior)).
  Without it, nobody could say which statements a released database spends its time on, or a password could be read there. (for PG-P3, PG-P4)

### Backup and restore

Constrained by [durability and recovery](../../../../docs/system/durability-and-recovery.md#required-behavior).

- **PG-8** The server archives its log of changes continuously and takes a full backup on the schedule in the values, to the object storage that they name, outside its own volumes. (not built: in an environment that names no storage) (for PG-P1)
- **PG-9** While backups are on, the operator removes those that the retention in the values no longer needs, and no other process deletes one.
  Without it, a rule that looks only at the age of a file could delete the last good backup. (for PG-P1, PG-P2)
- **PG-24** Where others trust the environment's certificate (`tls.localCa` is off) and the database runs here, rendering is refused without backups, and names the settings that are missing.
  Without it, the loss of one disk would lose real people's stories for good. (for PG-P1)
- **PG-10** A documented procedure creates a new cluster from the backups, as it was at a chosen time: the [restore runbook](../../../../docs/runbooks/release/restore-database.md).
  The rendering of that cluster is tested; that the restore works is not demonstrated. (demonstration) (for PG-P1)
- **PG-25** A restored cluster reads the backups of one server name and archives under another.
  Rendering refuses a restore without backups or under the name it reads, and a time without a restore or its zone.
  Without it, a restore could damage the only copy, or go to the wrong moment. (for PG-P1)
- **PG-19** After a restore, nobody gets in before what was erased since the chosen time is erased again. (not built) (demonstration)
  Without it, a deleted account would come back. (for PG-P2)
- **PG-26** A database begun from backups admits no application and no Temporal until `postgres.restore.open` is true, which no text is.
  While it runs, rendering against its cluster refuses values without `postgres.restore`.
  Without it, people would get in before what was erased is erased again (PG-19). (for PG-P2)
- **PG-22** After a restore, no paid work starts before the paid calls made since the chosen time are reconciled with their suppliers. (not built) (demonstration)
  Without it, a model call could be paid twice, and its cost be missing from an account. (for PG-P1)

## Services

None: the unit is a Helm chart and the values of an operator, and holds no server-side logic.

## Folders

None: this section lists the source of packages and apps; the files of this unit are in the [README](README.md#source-map).

## Owned data

| Data | Kept until | Erased by | Statements |
| --- | --- | --- | --- |
| The volumes of the cluster | The environment is torn down | The teardown, which is not built | KUB-20, KUB-21 |
| The backups, with all that the volumes held | The retention no longer needs them, while the cluster runs and backs up | The operator; afterwards, and for the server that a restore read, nobody | PG-9, PG-20 |

What the rows mean belongs to the package that owns each table.

## Invariants

None: every rule that always holds stands under Required behavior, beside what it binds.

## Bounds

- **PG-13** **Objective:** when the volumes are lost, at most the last 5 minutes of committed changes are, measured in the rehearsal of PG-10.
  Never measured: no rehearsal was run. (demonstration) (for PG-P1)
- **PG-14** **Objective:** a restore (PG-10) makes the database available within 1 hour, measured in the rehearsal at its size of data.
  Never measured: no rehearsal was run. (demonstration) (for PG-P1)
- **PG-20** **Limit:** 40 days after something is erased, no backup holds it, neither in its own table nor in a history of Temporal. (not built: when backups are off, new ones fail, the environment is gone, or its server was restored)
  Without it, private content would outlive the promise to delete it. (for PG-P2)

| Policy value | Value | Serves |
| --- | --- | --- |
| `postgres.backup.schedule` | Every day at 3:00, in [`defaults.yaml`](../../environments/defaults.yaml) | PG-8 |
| `postgres.backup.retention` | 30 days, in [`defaults.yaml`](../../environments/defaults.yaml) | PG-9, PG-20 |
| `archive_timeout` | 5 minutes, in [`cluster.yaml`](chart/templates/cluster.yaml) | PG-13 |

## Best effort

None: a confirmed change is kept or its loss is bounded (PG-13).

## Concerns

| Concern | Answer |
| --- | --- |
| Authorization | PG-4, PG-5, PG-7, PG-16, PG-17 |
| Untrusted input | None: only our own programs connect (PG-7), and they check what people send. |
| Secrets and personal data | PG-4, PG-6, PG-15, PG-18; encryption of disk and backups is an [open question](#for-the-tech-lead-to-find-out). |
| Concurrent calls | None: transactions are [db's](../../../../packages/foundation/db/REQUIREMENTS.md), and one operator changes the cluster. |
| Repetition and retry | PG-22; a missed or failed backup is followed by that of the next day. |
| A dependency fails | PG-3, PG-21, PG-25; who learns that backups fail is an [open question](#for-the-tech-lead-to-find-out). |
| Atomicity | None: the unit makes no change of its own to the data; a restore brings all databases back to one moment (PG-10). |
| Retention and erasure | PG-9, PG-19, PG-20, PG-26; what a teardown owes is an [open question](#for-the-tech-lead-to-find-out). |
| Telemetry | PG-18, PG-23; the counts of the server are for the [release observability](../observability/REQUIREMENTS.md) (OBR-2), which is not built. |
| Paid or external calls | None: the unit orders nothing; the storage of the backups is the choice of the environment's operator. |

## Not required

- A pooler of connections: none until a measured load needs one.
- Logical replication, sharding or more than one cluster.
- Programs that verify the server's certificate inside the cluster: PG-7 limits who reaches the server. A hosted database may ask for it in its `uri`.
- Backups that survive the loss of the Kind cluster when their store is inside it ([Kind](../../../kind/REQUIREMENTS.md#not-required)).

## Open questions

### Defects to fix

- **PG-20:** while backups run, the last copy goes after about 39 days: 7 for the histories of Temporal, 30 of the retention, and one each because the retention keeps the full backup [before its beginning as well](https://cloudnative-pg.io/plugin-barman-cloud/docs/retention/) and deletes only after the next. But only a running cluster removes old ones. When backups are switched off or fail, or the environment is torn down, the last private content stays for ever. After a restore the new server [removes only the backups of its own name](https://github.com/cloudnative-pg/plugin-barman-cloud/blob/v0.16.0/internal/cnpgi/instance/retention.go), so those of the lost one stay too, and some of what they hold is due at once. Recommended: switching off, the teardown and a restore name the backups and end them when they are due. A rule of the bucket by age would do it too, but when new backups fail unnoticed it deletes the last good one, so it needs the alert on a backup's age [below](#for-the-tech-lead-to-find-out) first. Decides: the tech lead, how.
- **PG-8:** the Kind rehearsal, a release environment, has no backups.
- **PG-10, PG-13, PG-14:** no restore was ever run. A new environment with backups, and a restored one, has no full backup until 3:00 of its first night.
- **Defect:** PG-26 is refused only while values are rendered. `helm rollback` renders nothing, so going back to a revision from before a restore opens the database. Values from before a second restore still name a restore, so they pass, and the server would write into the previous archive. Recommended: also refuse values whose archive and restored name are both foreign to the running database. Decides: the tech lead, together with PG-19, before a restored database is ever opened.
- **PG-19:** what was erased since is known only to the database that was lost, so a restored database is never to be opened (PG-26). Recommended: each erasure is also noted, by its identifier alone, outside the database, for as long as a backup is kept. Decides: the tech lead.

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

- **Needs clarification:** who sees that statements are refused? The server's log no longer shows them, nor its warnings (PG-18), and the programs do not count them yet ([issue 162](https://github.com/DenisSkulovic/offscreen-rpg/issues/162)). Decides: the tech lead. Waits: PG-18.
- **Needs clarification:** does a change wait until a second instance has it? Without that, a takeover (PG-3) can lose the last changes; the affected work then [stops until it is reconciled](../../../../docs/system/durability-and-recovery.md#invariants). CloudNativePG offers [two ways](https://cloudnative-pg.io/documentation/current/replication/#data-durability-and-synchronous-replication): `required` loses nothing, but nothing can be saved while too few instances are there, so it wants three; `preferred` goes on alone, and what is saved meanwhile can be lost. Recommended: `required` with three instances. Decides: the tech lead, before an environment runs more than one. Waits: PG-3.
- **Needs clarification:** are the disk and the backups encrypted where they lie? [db](../../../../packages/foundation/db/REQUIREMENTS.md#for-the-tech-lead-to-find-out) and [Text Versioning](../../../../packages/foundation/text-versioning/REQUIREMENTS.md) ask it too, and no page says so. Recommended: a system page demands both, as hosted databases do. Decides: the tech lead. Waits: PG-P3.
- **Needs clarification:** who learns that the backups fail? Nobody is told, old ones then stay (PG-20), and the changes that wait to be archived fill the disk until the database stops. Recommended: an alert on the age of the last backup and of the last archived change, once the [release observability](../observability/REQUIREMENTS.md) exists. Decides: the tech lead. Waits: PG-13, PG-20.
- **Needs clarification:** what becomes of the records that must stay for [5 years or longer](../../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted) when an environment is torn down? Payments, what membership allowed, and what operators did ([AD-62](../../../../packages/domain/admin/REQUIREMENTS.md)) are only in this database, and a teardown ends its volumes and its backups. Recommended: a teardown first hands over the records whose time still runs. Decides: the tech lead. Waits: the teardown (KUB-21).
