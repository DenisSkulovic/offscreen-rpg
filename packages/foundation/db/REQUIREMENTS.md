# Database package requirements

Component requirements of `@offscreen/db`, ID prefix `DB`. **Owns:** the connection pool and native Drizzle client of each process that runs SQL, the semantics of its transactions, the shared database types, applying the application migration history to one database, and that history's ledger. **Does not own:** any domain table, query or business transaction (each capability package owns its own, under the [data conventions](../../../.agents/rules/stack-data.md#ownership)), or generating and reviewing migrations ([`tools/db-migrations`](../../../tools/db-migrations/README.md#requirements)). The source map, development notes and known gaps are in the [README](README.md).

## Purpose

Give each process that runs SQL against the authoritative PostgreSQL store a bounded connection pool and the native Drizzle client over it, and apply the reviewed migration history to one database only after exact checks. Consumers: the API and Worker composition roots (including the API's local Admin composition), `tools/storyteller-publish`, every capability package that runs SQL (through the shared types), the release migration Job (through the `migrate` command), and the PostgreSQL test fixtures of the capability packages and `tools/api-integration` (through `applyMigrations`).

## Required behavior

**Configuration.** The interface specification is `DatabaseConfig` in [`src/config.ts`](src/config.ts).

- **DB-1** `readDatabaseConfig(env, applicationName)` returns the connection settings from `DATABASE_URL` and the optional pool and timeout variables; an optional variable that is unset takes its policy default.
- **DB-2** If `DATABASE_URL` is not a `postgres:` or `postgresql:` URL that names a host and a database, or an optional variable is not a whole number within its range, the call throws an error that names the invalid variables and contains none of their values.

**Connection pool.** Constrained by [bounded work](../../../docs/system/performance-and-capacity.md#required-behavior).

- **DB-3** `createDatabase(config, onBackgroundError)` creates one pool and returns its Drizzle client `db`, `checkConnection` and `close`. It opens no connection; the first query does.
- **DB-4** Every pooled connection runs under the configured statement timeout and idle-in-transaction timeout. When a statement exceeds the statement timeout, the server cancels it, the call rejects with the server's cancellation error, and the pool keeps serving.
- **DB-5** If an idle pooled connection fails, the error is passed to `onBackgroundError` and the process keeps running; an exception thrown by `onBackgroundError` is ignored.
- **DB-6** `checkConnection()` resolves when the database answers a read-only query within the probe deadline, and rejects otherwise, including when the pool is saturated or the server is unreachable.
- **DB-7** If a connection stops answering during `checkConnection()`, that connection is discarded, not returned to the pool, and the next call uses a new connection.
- **DB-8** `close()` ends the pool; repeated calls return the same promise. After `close()`, every query and `checkConnection()` rejects.
- **DB-9** `db.$client` is the pool, whose total, idle and waiting connection counts the host reads to report it ([pool metrics](../observability/README.md)).
- **DB-10** If a connection stops answering during any query, the query rejects within the statement timeout plus a fixed margin, and the connection is discarded.
- **DB-42** When the host passes `applicationName` to `readDatabaseConfig`, every pooled connection reports it to the server as its application name, so the server's session list shows which process holds each connection. An `application_name` parameter in `DATABASE_URL` takes precedence.
- **DB-43** A pooled connection is closed and replaced once it has been open longer than the maximum connection lifetime. A connection in use is closed only when it is released, never during a query or transaction.

**Transactions.** Constrained by [commits](../../../docs/system/data-integrity.md#invariants) and [retries](../../../docs/system/durability-and-recovery.md#required-behavior). `db.transaction` is Drizzle's own; this package guarantees its behavior on the pooled client.

- **DB-11** `db.transaction(callback, config)` runs the callback on one connection inside one transaction, begun with the isolation level and access mode `config` requests. When the callback resolves, the transaction commits and the call returns the callback's value.
- **DB-12** If the callback throws or rejects, the transaction rolls back and the call rejects with exactly the value the callback threw, also when the rollback itself fails.
- **DB-13** The call succeeds only after the server acknowledges the commit. If the server answers the commit with a rollback, the call rejects with Drizzle's `TransactionRollbackError`. If the commit fails or is answered with anything else, the call rejects and the outcome is unknown to the caller; no rollback is attempted.
- **DB-14** `tx.transaction(callback)` runs the callback in a savepoint: its failure undoes only the savepoint's work, and the enclosing transaction continues.
- **DB-15** A connection returns to the pool only after an acknowledged begin and an acknowledged commit or rollback with no connection error; otherwise it is destroyed. Each connection is released exactly once.
- **DB-16** If the connection reports an error while the callback runs, the transaction is not committed and the call rejects with that error.

**Shared types.** Constrained by the [data conventions](../../../.agents/rules/stack-data.md#ownership).

- **DB-17** `Db`, `Tx` and `Executor` are the native types of `createDatabase`'s client, of the transaction its `transaction` passes to the callback, and of either, so consumers declare no copies. (inspection)

**Applying migrations.** Constrained by [schema changes](../../../docs/system/compatibility-and-delivery.md#schema-changes) and the [separate migration identity](../../../docs/system/security-boundaries.md). The interface specification is `MigrationTarget` and the error classes in [`src/migrations/migrate.ts`](src/migrations/migrate.ts).

- **DB-18** `applyMigrations(target, folder)` applies, in history order, every migration of the history in `folder` that the database's ledger does not record, and records each one. When every migration is recorded, it changes nothing.
- **DB-19** The pending migrations apply in one transaction: either all of them and their ledger entries commit, or none does.
- **DB-20** A refused run rejects with `MigrationRefusedError`, whose `reason` names the failed check, and has changed nothing in the database.
- **DB-21** If the history in `folder` cannot be read, or its timestamps are not strictly increasing, the run is refused before connecting.
- **DB-22** If the target URL carries a parameter other than its TLS settings and application name, the run is refused before connecting.
- **DB-23** If the connection's session and current user are not both the expected role, or its database is not the expected database, the run is refused.
- **DB-44** If the server is in recovery (a read-only standby), the run is refused. (inspection)
- **DB-24** If the role holds, directly or through membership, superuser, role creation, database creation, replication or row-security bypass, the run is refused.
- **DB-25** If another run holds the migration lock of the same database, the run is refused at once; it never waits for the lock.
- **DB-26** If the ledger is not an exact prefix of the history (the same order, content hashes and timestamps, and no entry beyond it), the run is refused.
- **DB-27** If the database has no ledger and its application schema already holds relations, the run is refused.
- **DB-28** If the application or ledger schema, or a relation in them, is not owned by the migration role, or an index in them is invalid, the run is refused.
- **DB-29** The run succeeds only when, after applying, the ledger records exactly the full history.
- **DB-30** If anything fails after applying began, the run rejects with `MigrationUnconfirmedError`: the database state must be read from the ledger before another run. The run never retries or replays.
- **DB-31** The `migrate` command reads the target from `DATABASE_URL`, `DB_MIGRATE_EXPECTED_DATABASE` and `DB_MIGRATE_EXPECTED_ROLE`, applies this package's history, and exits 0 on success and 1 on failure. A missing variable is a failure before connecting, and the output names it.
- **DB-32** The `migrate` command's output says whether the run was refused (with its reason) or is unconfirmed, and contains no SQL, connection string, credential, database identifier or driver message.

**The database stub.** `scriptedDatabase(expected)` stands in for this package's client in the unit tests of every package, under the [testing standard](../../../.agents/rules/testing.md#stubs). It serves cases whose logic is the orchestration itself: it never proves that a query is right. The interface specification is `ExpectedStatement` in [`src/testing/scripted-database.ts`](src/testing/scripted-database.ts).

- **DB-46** `scriptedDatabase(expected)` returns the native client with production's SQL generation and transactions over a driver that never connects, and records every statement in order.
- **DB-47** Each expected statement names its text (contained, or matched by a pattern, whatever the white space) and, where given, parameters that must all be among the statement's. The first that fits answers, however often it is asked and in any order, or exactly `times` times where given: with rows, a row count, an error, or a function of the statement, which may answer later.
- **DB-48** A statement that no expected statement fits is refused with an error that names its text and parameters, and fails the test case also when the code under test catches that error. Transaction control is the one exception: it succeeds unless an expected statement fits it.
- **DB-49** An expected statement that was never asked, or not asked `times` times, fails the test case when it ends, without the case calling anything. One marked `optional` need not be asked: that is for what a shared fixture answers in every case, never for a fact the case itself states.
- **DB-50** `storedRows(rows)` answers a statement with the columns it selects or returns, taken by name from whole table rows, in its own order; a column no row holds fails the case, and a statement that returns nothing gets no rows. `storedRow(table, values)` is a whole row of a table, with null for each column not given; a value for a column the table does not have is an error.
- **DB-51** `storedTable(name, rows, keys)` expects any statement on one table and answers it like `storedRows`, for code that asks one table in several ways. A select, update or delete must carry at least one of `keys`, the identities of the rows; one that carries none is refused, so a lost filter fails the case.

**Public surface.** The entries of the package's export map are the contract consumers import.

- **DB-45** `@offscreen/db` exports at runtime exactly `createDatabase` and `readDatabaseConfig`, and the types `Database`, `Db`, `Executor`, `Tx` and `DatabaseConfig`; `@offscreen/db/migrate` exports exactly `applyMigrations`, `MigrationRefusedError` and `MigrationUnconfirmedError`, and the type `MigrationTarget`; `@offscreen/db/testing` exports exactly `scriptedDatabase`, `storedRow`, `storedRows` and `storedTable`, and the types `ExpectedStatement`, `ScriptedAnswer`, `ScriptedDatabase` and `Statement`. Nothing else is exported.

## Owned data

The interface specification is the history in [`migrations/`](migrations) (its journal `meta/_journal.json` and one SQL file per entry). Tables in it belong to the packages that declare them.

- **DB-33** The history is the one application migration stream for every package that declares tables. Once an entry is applied to any database, it is never edited, reordered or removed ([applied history is never rewritten](../../../docs/system/compatibility-and-delivery.md#invariants)). (inspection: `check:history` of [`tools/db-migrations`](../../../tools/db-migrations/README.md#requirements))
- **DB-34** Each database's ledger (`drizzle.__drizzle_migrations`) records one entry per applied migration, with its content hash and history timestamp. Only the run that applies a migration writes its entry, in the same transaction; this package never rewrites or deletes ledger entries.

## Invariants

- **DB-35** The package declares no domain table and imports no domain schema. (inspection)
- **DB-36** The package holds no module-level pool or connection: every pool belongs to the `createDatabase` call that created it, and its caller owns its lifetime. (inspection)
- **DB-37** The package never retries, replays or speculatively rolls back a transaction or a migration run ([retries](../../../docs/system/durability-and-recovery.md#required-behavior)).
- **DB-38** The client logs no SQL. (inspection)

## Bounds

- **DB-39** **Limit:** a pool holds at most its configured number of connections, and a caller waits at most the connect timeout for one.
- **DB-40** **Limit:** `checkConnection()` settles within the probe deadline once it holds a connection.
- **DB-41** **Limit:** a migration run bounds its connection attempt, each statement, idle time in a transaction and each wait for a table lock; a migration that exceeds a bound fails the run.
- **Policy:** pool size and timeouts: the defaults and ranges in [`src/config.ts`](src/config.ts); the margin after the statement timeout and the maximum connection lifetime: `QUERY_DEADLINE_MARGIN_MS` and `MAX_LIFETIME_SECONDS` in [`src/config.ts`](src/config.ts); the probe deadline: `PROBE_TIMEOUT_MS` in [`src/database.ts`](src/database.ts); migration run bounds: `MIGRATION_SETTINGS` and `LOCK_TIMEOUT` in [`src/migrations/migrate.ts`](src/migrations/migrate.ts).

> **Needs clarification:** the pool defaults are initial values, not measured capacity. The pool size of each process follows from [capacity admission](../../../docs/system/performance-and-capacity.md#required-behavior), which counts every consumer of the store; the owner decides the sizes when capacity is measured.

## Not required

- An admission queue, a retry framework or telemetry: the hosts report the pool through [pool metrics](../observability/README.md), and retries belong to the operation's owner ([retries](../../../docs/system/durability-and-recovery.md#required-behavior)).
- Draining admitted work before `close()`: the host stops its intake first ([API process lifecycle](../../../apps/api/REQUIREMENTS.md#required-behavior)).
- How many pools a process opens and their sizes: the composition roots, under [capacity admission](../../../docs/system/performance-and-capacity.md#required-behavior).
- Declaring tables, queries and transaction boundaries: each capability package ([data conventions](../../../.agents/rules/stack-data.md#ownership)).
- Generating, checking and reviewing the history: [`tools/db-migrations`](../../../tools/db-migrations/README.md#requirements).
- Down migrations and rollback of applied history ([destructive rollback is not recovery](../../../docs/system/compatibility-and-delivery.md#invariants)); ordering migrations against application rollout: the release environment.
- Transport security to the server: [security boundaries](../../../docs/system/security-boundaries.md) (the release environment is not yet designed).
