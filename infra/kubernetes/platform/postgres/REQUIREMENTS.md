# PostgreSQL platform requirements

Component requirements of `infra/kubernetes/platform/postgres/`, ID prefix `PG`. **Owns:** the in-cluster PostgreSQL service of the release definition: its operator, database cluster, roles, connection Secrets and backups. **Does not own:** what every release meets ([release definition](../../REQUIREMENTS.md)); separate migration and runtime identities and their privileges ([secrets and credentials](../../../../docs/system/security-boundaries.md#secrets-and-credentials)); schema changes ([compatibility and delivery](../../../../docs/system/compatibility-and-delivery.md#schema-changes)); the schema itself ([`@offscreen/db`](../../../../packages/foundation/db/REQUIREMENTS.md)). The source map is in the [README](README.md).

## Purpose

Provide PostgreSQL to the API, the Worker, the migration Job, the billing repair and Temporal through the CloudNativePG operator, on any cluster. An environment that uses a managed PostgreSQL instead attaches it as an external service (KUB-4) and does not enable this unit.

## Required behavior

**The cluster.**

- **PG-1** The CloudNativePG operator, at a pinned version, and one PostgreSQL cluster whose instance count is a value; with more than one instance, the operator keeps a synchronous-capable standby and fails over to it.
- **PG-2** The PostgreSQL major version is pinned and equals the major version of the development database ([environment parity](../../../../docs/system/compatibility-and-delivery.md#environment-parity)).
- **PG-3** Changing the instance count, the PostgreSQL minor version or the operator version is a values change that apply converges, and the operator performs it as a rolling change. (demonstration)

**Roles and connections.**

- **PG-4** The cluster declares one login role per consumer identity (application migration, application runtime, Temporal); none is a superuser or may create roles or databases. Each role's password comes from a Secret named in values.
- **PG-5** The application database is owned by the migration role. Temporal's history and visibility databases are each owned by the Temporal role and are not reachable by the application roles.
- **PG-16** The server refuses a connection of an application role to a Temporal database, and of the Temporal role to the application database.
  The declared permissions are tested offline; the refusal itself is a demonstration on Kind.
- **PG-17** In the application database the runtime role has exactly the rights it has in a development database ([environment parity](../../../../docs/system/compatibility-and-delivery.md#environment-parity)): it reads and writes rows, takes the next value of a sequence, and creates nothing, temporary tables included.
- **PG-6** Each consumer receives its connection through a Secret with the keys `host`, `port`, `dbname`, `user`, `password` and `uri`; an external PostgreSQL is attached with a Secret of the same keys (KUB-4).
- **PG-7** The database accepts connections only from inside the cluster, and only from the API, the Worker, the migration Job, the billing repair ([WL-22](../../charts/storyhand/REQUIREMENTS.md#required-behavior)), Temporal and the operator.
- **PG-15** Every connection to the database is encrypted with TLS: the server accepts no unencrypted connection, and each consumer's `uri` requires encryption.

**Backup and restore.** Constrained by [durability and recovery](../../../../docs/system/durability-and-recovery.md#required-behavior).

- **PG-8** The cluster archives its write-ahead log continuously and takes base backups on a schedule set in values, to the object storage named in values, outside the database's own volumes.
- **PG-9** Backups older than the retention set in values are removed by the operator; no other process deletes them.
- **PG-10** A new cluster can be created from the backups to a chosen point in time by a documented procedure, and the procedure is rehearsed on the Kind environment. (demonstration)

**Check.**

- **PG-11** The release's `helm test` connects as the runtime role and runs a query.

## Owned data

- **PG-12** The database cluster's volumes and backups are kept when the release is removed (KUB-20); only the release definition's teardown deletes the cluster, and only the retention policy deletes backups.

## Bounds

- **PG-13** **Objective:** at most the last 5 minutes of committed transactions are lost when the cluster's volumes are lost, measured in the PG-10 rehearsal. (demonstration)
- **PG-14** **Objective:** restoring into a new cluster (PG-10) makes the database available within 1 hour, measured in the rehearsal at its data size. (demonstration)
- **Policy:** a base backup daily and backups kept for 30 days, set in values (PG-8, PG-9); the 5-minute objective is met by the write-ahead-log archive timeout. The connection limit, memory and storage size are values per environment.

## Not required

- A connection pooler: none until a measured connection load needs one.
- Logical replication, sharding or more than one database cluster.
- Consumers verifying the server's certificate inside the cluster: the network policy (PG-7) limits who reaches the server. An external database may require verification in its `uri`.
- Backups that survive deleting the Kind cluster when the object store is inside it (KND).

## Open questions

- **Defect:** the server's log can hold the text of a story or a prompt. When the server refuses a statement, it logs the refused row or a piece of the value by default, and neither this cluster nor the [development server](../../../../compose.yaml) changes that. [Logs never contain story content](../../../../docs/system/privacy-and-data-lifecycle.md#invariants). Target: `log_error_verbosity = terse` on both, which leaves out the row but not a value that the message itself quotes, and `log_parameter_max_length_on_error` stays 0, its default. Decides: the tech lead, how.
- **Needs clarification:** does a confirmed change survive a restart of the server? PostgreSQL confirms it by default only once it is on disk, but no statement here keeps that default. A lost volume may cost the last 5 minutes (PG-13). A failover may cost confirmed changes too; the affected work then [stops until it is reconciled](../../../../docs/system/durability-and-recovery.md#invariants). Before an environment runs more than one instance, the owner decides whether a standby must confirm first. Recommended: a statement that `fsync`, `full_page_writes` and `synchronous_commit` stay on. Decides: the tech lead.
