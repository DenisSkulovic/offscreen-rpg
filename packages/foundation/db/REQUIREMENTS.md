# packages/foundation/db requirements

- **ID prefix:** `DB`
- **Kind:** server package
- **Owns:** the connection pool and native Drizzle client of each process that runs SQL, the semantics of its transactions, the shared database types, applying the application migration history to one database, and that history's ledger.
- **Does not own:** any domain table, query or business transaction (each capability package, under the [data conventions](../../../.agents/rules/stack-data.md#ownership)), or generating and reviewing migrations ([`tools/db-migrations`](../../../tools/db-migrations/README.md#requirements)).

## Purpose

Give each process that runs SQL against the authoritative PostgreSQL store a bounded connection pool and the native Drizzle client over it, and apply the reviewed migration history to one database only after exact checks.
Consumers: the API and Worker composition roots (including the API's local Admin composition), `tools/storyteller-publish`, every capability package that runs SQL (through the shared types), the release migration Job (through the `migrate` command), and every integration test that needs PostgreSQL (through `createTestDatabase`; `tools/db-migrations` still prepares its own database through `applyMigrations`).

## Interface

### Offers

| Name                                                                   | Kind      | Statements                   |
| ---------------------------------------------------------------------- | --------- | ---------------------------- |
| `readDatabaseConfig`                                                   | function  | DB-1, DB-2, DB-42            |
| `createDatabase`                                                       | function  | DB-3 to DB-17, DB-43         |
| `Database`, `Db`, `Tx`, `Executor`, `DatabaseConfig`                   | types     | DB-17, DB-45                 |
| `createMigrationService`                                               | function  | DB-18 to DB-30, DB-44        |
| `MigrationService`, `MigrationTarget`                                  | types     | DB-18, DB-45                 |
| `migrate`                                                              | command   | DB-31, DB-32                 |
| `scriptedDatabase`                                                     | function  | DB-46 to DB-49, DB-61, DB-62 |
| `storedRows`, `storedRow`                                              | functions | DB-50, DB-63 to DB-66        |
| `ExpectedStatement`, `ScriptedAnswer`, `ScriptedDatabase`, `Statement` | types     | DB-45, DB-47                 |
| `createTestDatabase`                                                   | function  | DB-52 to DB-60               |
| `TestDatabase`                                                         | type      | DB-58                        |

### Errors

| Error                                             | Means                                              | What changed                     | Statements                 |
| ------------------------------------------------- | -------------------------------------------------- | -------------------------------- | -------------------------- |
| `Error` "Invalid database configuration: <names>" | A variable is missing or unacceptable              | Nothing                          | DB-2                       |
| The server's cancellation error                   | A statement ran longer than the statement timeout  | Nothing by that statement        | DB-4                       |
| `Error` of `checkConnection`                      | The database did not answer in time                | Nothing                          | DB-6                       |
| Drizzle's `TransactionRollbackError`              | The server answered the commit with a rollback     | Nothing                          | DB-13                      |
| `MigrationRefusedError`, with `reason`            | A check of the target or history failed            | Nothing                          | DB-20                      |
| `MigrationUnconfirmedError`                       | A failure after applying began                     | Unknown until the ledger is read | DB-30                      |
| `Error` of `createTestDatabase`                   | No usable test server, or an unknown migration tag | Nothing                          | DB-54, DB-57               |
| `Error` of `waitUntilBlocked`                     | Too few sessions waited for a lock in time         | Nothing                          | DB-59                      |
| `Error` of the database stub                      | A statement or stored row the case did not expect  | The case fails                   | DB-48, DB-49, DB-63, DB-66 |

### Configuration

| Setting                          | Required                 | Checked by                                  | Statements        |
| -------------------------------- | ------------------------ | ------------------------------------------- | ----------------- |
| `DATABASE_URL`                   | Yes                      | `readDatabaseConfig`; the `migrate` command | DB-1, DB-2, DB-31 |
| `DB_POOL_MAX`                    | No                       | `readDatabaseConfig`                        | DB-1, DB-2        |
| `DB_CONNECT_TIMEOUT_MS`          | No                       | `readDatabaseConfig`                        | DB-1, DB-2        |
| `DB_STATEMENT_TIMEOUT_MS`        | No                       | `readDatabaseConfig`                        | DB-1, DB-2        |
| `DB_IDLE_TRANSACTION_TIMEOUT_MS` | No                       | `readDatabaseConfig`                        | DB-1, DB-2        |
| `DB_MIGRATE_EXPECTED_DATABASE`   | For `migrate`            | the `migrate` command                       | DB-31             |
| `DB_MIGRATE_EXPECTED_ROLE`       | For `migrate`            | the `migrate` command                       | DB-31             |
| `DB_TEST_ADMIN_URL`              | For `createTestDatabase` | `createTestDatabase`                        | DB-54             |

The source map, development notes and known gaps are in the [README](README.md).

## Required behavior

### Configuration

The interface specification is `DatabaseConfig` in [`src/connection/database-config.schema.ts`](src/connection/database-config.schema.ts).

- **DB-1** `readDatabaseConfig(env, applicationName)` returns the connection settings from `DATABASE_URL` and the optional pool and timeout variables; an optional variable that is unset takes its policy default.
- **DB-2** If `DATABASE_URL` is not a `postgres:` or `postgresql:` URL that names a host and a database, or an optional variable is not a whole number within its range, the call throws an error that names the invalid variables and contains none of their values.

### Connection pool

Constrained by [bounded work](../../../docs/system/performance-and-capacity.md#required-behavior).

- **DB-3** `createDatabase(config, onBackgroundError)` creates one pool and returns its Drizzle client `db`, `checkConnection` and `close`.
  It opens no connection; the first query does.
- **DB-4** Every pooled connection runs under the configured statement timeout and idle-in-transaction timeout.
  When a statement exceeds the statement timeout, the server cancels it, the call rejects with the server's cancellation error, and the pool keeps serving.
- **DB-5** If an idle pooled connection fails, the error is passed to `onBackgroundError` and the process keeps running; an exception thrown by `onBackgroundError` is ignored.
- **DB-6** `checkConnection()` resolves when the database answers a read-only query within the probe deadline, and rejects otherwise, including when the pool is saturated or the server is unreachable.
- **DB-7** If a connection stops answering during `checkConnection()`, that connection is discarded, not returned to the pool, and the next call uses a new connection.
- **DB-8** `close()` ends the pool; repeated calls return the same promise.
  After `close()`, every query and `checkConnection()` rejects.
- **DB-9** `db.$client` is the pool, whose total, idle and waiting connection counts the host reads to report it ([pool metrics](../observability/README.md)).
- **DB-10** If a connection stops answering during any query, the query rejects within the statement timeout plus a fixed margin, and the connection is discarded.
- **DB-42** When the host passes `applicationName` to `readDatabaseConfig`, every pooled connection reports it to the server as its application name, so the server's session list shows which process holds each connection.
  An `application_name` parameter in `DATABASE_URL` takes precedence.
- **DB-43** A pooled connection is closed and replaced once it has been open longer than the maximum connection lifetime.
  A connection in use is closed only when it is released, never during a query or transaction.

### Transactions

Constrained by [commits](../../../docs/system/data-integrity.md#invariants) and [retries](../../../docs/system/durability-and-recovery.md#required-behavior). `db.transaction` is Drizzle's own; this package guarantees its behavior on the pooled client.

- **DB-11** `db.transaction(callback, config)` runs the callback on one connection inside one transaction, begun with the isolation level and access mode `config` requests.
  When the callback resolves, the transaction commits and the call returns the callback's value.
- **DB-12** If the callback throws or rejects, the transaction rolls back and the call rejects with exactly the value the callback threw, also when the rollback itself fails.
- **DB-13** The call succeeds only after the server acknowledges the commit.
  If the server answers the commit with a rollback, the call rejects with Drizzle's `TransactionRollbackError`.
  If the commit fails or is answered with anything else, the call rejects and the outcome is unknown to the caller; no rollback is attempted.
- **DB-67** The error of a failed statement holds none of the values that the statement was given or that the database holds. (not built)
- **DB-14** `tx.transaction(callback)` runs the callback in a savepoint: its failure undoes only the savepoint's work, and the enclosing transaction continues.
- **DB-15** A connection returns to the pool only after an acknowledged begin and an acknowledged commit or rollback with no connection error; otherwise it is destroyed.
  Each connection is released exactly once.
- **DB-16** If the connection reports an error while the callback runs, the transaction is not committed and the call rejects with that error.

### Shared types

Constrained by the [data conventions](../../../.agents/rules/stack-data.md#ownership).

- **DB-17** `Db`, `Tx` and `Executor` are the native types of `createDatabase`'s client, of the transaction its `transaction` passes to the callback, and of either, so consumers declare no copies. (inspection)

### Applying migrations

Constrained by [schema changes](../../../docs/system/compatibility-and-delivery.md#schema-changes) and the [separate migration identity](../../../docs/system/security-boundaries.md). The interface specification is `MigrationService` in [`src/migrations/migration.service.ts`](src/migrations/migration.service.ts), `MigrationTarget` in [`src/migrations/migration.types.ts`](src/migrations/migration.types.ts) and the error classes in [`src/migrations/migration.errors.ts`](src/migrations/migration.errors.ts). `createMigrationService()` creates the service.

- **DB-18** `MigrationService.applyMigrations(target, folder)` applies, in history order, every migration of the history in `folder` that the database's ledger does not record, and records each one.
  When every migration is recorded, it changes nothing.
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
- **DB-29** The run succeeds only when, after applying, the ledger records exactly the full history.
- **DB-30** If anything fails after applying began, the run rejects with `MigrationUnconfirmedError`: the database state must be read from the ledger before another run.
  The run never retries or replays.
- **DB-31** The `migrate` command reads the target from `DATABASE_URL`, `DB_MIGRATE_EXPECTED_DATABASE` and `DB_MIGRATE_EXPECTED_ROLE`, applies this package's history, and exits 0 on success and 1 on failure.
  A missing variable is a failure before connecting, and the output names it.
- **DB-32** The `migrate` command's output says whether the run was refused (with its reason) or is unconfirmed, and contains no SQL, connection string, credential, database identifier or driver message.

### The database stub

`scriptedDatabase(expected)` stands in for this package's client in the unit tests of every package, under the [testing standard](../../../.agents/rules/testing.md#stubs). It serves cases whose logic is the orchestration itself: it never proves that a query is right. The interface specification is `ExpectedStatement` in [`src/testing/scripted-database.types.ts`](src/testing/scripted-database.types.ts).

- **DB-46** `scriptedDatabase(expected)` returns the native client with production's SQL generation and transactions over a driver that never connects, and records every statement in order.
- **DB-47** Each expected statement names its text (contained, or matched by a pattern, whatever the white space) and, where given, parameters that must all be among the statement's.
- **DB-61** The first expected statement that fits answers, however often it is asked and in any order, or exactly `times` times where given.
- **DB-62** An expected statement answers with rows, a row count, an error, or a function of the statement, which may answer later.
- **DB-48** A statement that no expected statement fits is refused with an error that names its text and parameters, and fails the test case also when the code under test catches that error.
  Transaction control is the one exception: it succeeds unless an expected statement fits it.
- **DB-49** An expected statement that was never asked, or not asked `times` times, fails the test case when it ends, without the case calling anything.
  One marked `optional` need not be asked: that is for what a shared fixture answers in every case, never for a fact the case itself states.
- **DB-50** `storedRows(rows)` answers a statement with the columns it selects or returns, taken by name from whole table rows, in its own order.
- **DB-63** If no row holds a column the statement selects or returns, the case fails.
- **DB-64** A statement that returns nothing gets no rows from `storedRows`.
- **DB-65** `storedRow(table, values)` is a whole row of a table, with null for each column not given.
- **DB-66** If `storedRow` is given a value for a column the table does not have, it throws.

### The test database

`createTestDatabase(options?)` gives an integration test a private, ready database on the disposable server of `scripts/test-services.sh`, under the [integration standard](../../../.agents/rules/integration-testing.md#a-real-private-dependency). The interface specification is `TestDatabase` in [`src/test-database/test-database.client.ts`](src/test-database/test-database.client.ts).

- **DB-52** Without arguments the call returns a new database that holds this package's whole history and no application rows.
  Its runtime login may do what a deployment's may and nothing more: it reads and writes rows, takes the next value of a sequence, and creates no table, temporary table or schema, sets no sequence and assumes no other role.
- **DB-53** Each database is private: what is done in one is not seen in another, and any number of files and processes may create theirs at once on one server.
- **DB-54** The server is the one `DB_TEST_ADMIN_URL` names.
  If the variable is unset, the error names the command that starts the services.
  If it names a host other than loopback, or carries a parameter, which could redirect the driver, the call is refused before connecting.
- **DB-55** The history runs once for each content of it on a server; every further database is a copy.
  If the process that prepares it dies, the next call prepares it again and never hands out a half-prepared one.
- **DB-56** The roles `game_migrate` and `game_runtime` are created when the server lacks them, as ordinary logins with one fixed disposable password.
  The call never changes or drops a role, and never drops a finished template: the server is disposable.
- **DB-57** With `upTo`, a migration's tag, the database holds the history only through that migration; an unknown tag is refused.
  `migrate(upTo?)` then applies the rest, or the part through that tag, as a deployment does.
- **DB-58** The result offers `db` (the runtime login's client), `owner` (the migrator's client), `admin` (a superuser session), the `urls` of the three logins, and `openClient(login)` and `openDatabase(login)` for a further connection or pool.
- **DB-59** `waitUntilBlocked(sessions?)` resolves once that many sessions of this database, one by default, wait for a lock, and rejects when they do not within its deadline.
  A session of another database never counts.
- **DB-60** `close()` ends every client the database handed out and drops that database only.
  If one of them fails to end, the others are ended and the database is dropped all the same, and the promise then rejects with that failure.
  Repeated calls return the same promise.

### Public surface

The entries of the package's export map are the contract consumers import.

- **DB-45** `@offscreen/db` exports at runtime exactly `createDatabase` and `readDatabaseConfig`, and the types `Database`, `Db`, `Executor`, `Tx` and `DatabaseConfig`; `@offscreen/db/migrate` exports exactly `createMigrationService`, `MigrationRefusedError` and `MigrationUnconfirmedError`, and the types `MigrationService` and `MigrationTarget`; `@offscreen/db/testing` exports exactly `scriptedDatabase`, `storedRow` and `storedRows`, and the types `ExpectedStatement`, `ScriptedAnswer`, `ScriptedDatabase` and `Statement`; `@offscreen/db/test-database` exports exactly `createTestDatabase` and the type `TestDatabase`.
  Nothing else is exported.

## Services

| Service            | Responsible for                                                                                                                | Statements                   | May call | Not its job                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- | -------- | ------------------------------------------------------------------ |
| `MigrationService` | Checking the target database and its ledger, refusing an unsafe one, applying the history, and the `migrate` command's outcome | DB-18 to DB-32, DB-41, DB-44 | none     | The pool and client that serve a process, or generating migrations |

The other statements hold for the package as a whole: the pool, the transactions, the stub, the test database and the public surface are clients, rules and types; no production code runs the last three.

## Files

Paths are relative to `src/`.

| Folder           | Holds                                                                     | May import from              |
| ---------------- | ------------------------------------------------------------------------- | ---------------------------- |
| `./`             | The package root export                                                   | `connection/`                |
| `connection/`    | The pool and native client of one process                                 | none                         |
| `migrations/`    | Applying the history to one database, and its `./migrate` export          | none                         |
| `testing/`       | The database stub of unit tests, the `./testing` export                   | `connection/`                |
| `test-database/` | The private database of an integration test, the `./test-database` export | `connection/`, `migrations/` |

| File                                        | Its job                                                                                                                                              | Must not hold                                                                                            |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `index.ts`                                  | The package's public names (DB-45)                                                                                                                   | Anything of the other exports: `migrations/index.ts`, `testing/index.ts`, `test-database/index.ts`       |
| `connection/database-config.schema.ts`      | The environment schema with defaults and ranges, and `DatabaseConfig`                                                                                | Building the settings: `connection/database-config.rules.ts`                                             |
| `connection/database-config.rules.ts`       | `readDatabaseConfig`: the settings from the environment, or the refusal that names variables (DB-1, DB-2, DB-42)                                     | The pool: `connection/database.client.ts`                                                                |
| `connection/database.client.ts`             | `DatabaseClient`: the pool, the native client, the probe and the close; the types `Database`, `Db`, `Tx`, `Executor` (DB-3 to DB-17)                 | Reading the environment: `connection/database-config.rules.ts`                                           |
| `connection/database.module.ts`             | `createDatabase`                                                                                                                                     | Pool behavior: `connection/database.client.ts`                                                           |
| `migrations/index.ts`                       | The `./migrate` export                                                                                                                               | The wiring: `migrations/migration.module.ts`                                                             |
| `migrations/migration.module.ts`            | `createMigrationService`                                                                                                                             | Any check: `migrations/migration.service.ts`                                                             |
| `migrations/migration.service.ts`           | `MigrationService`: the steps of one run in order, and the command's outcome                                                                         | SQL: `migrations/target-database.repository.ts`; the driver and Drizzle: `migrations/migrator.client.ts` |
| `migrations/target-database.repository.ts`  | What the run asks of and sets on the target's session: identity, privilege, lock, ledger                                                             | What an answer means: `migrations/migration.rules.ts`                                                    |
| `migrations/migrator.client.ts`             | `MigratorClient`: the dedicated connection, Drizzle's history reader and native migrator                                                             | Which history or target is acceptable: `migrations/migration.rules.ts`                                   |
| `migrations/migration.rules.ts`             | Whether a URL, a history, an identity and a ledger are acceptable (DB-21 to DB-23, DB-26, DB-44)                                                     | The command's variables and lines: `migrations/migrate-command.rules.ts`                                 |
| `migrations/migrate-command.rules.ts`       | The target the command's variables name and the one line per outcome (DB-31, DB-32)                                                                  | Applying: `migrations/migration.service.ts`                                                              |
| `migrations/migration.errors.ts`            | `MigrationRefusedError`, `MigrationUnconfirmedError` and the refusal words                                                                           | The printed lines: `migrations/migrate-command.rules.ts`                                                 |
| `migrations/migration.types.ts`             | `MigrationTarget` and `LedgerRow`                                                                                                                    | Connection settings: `migrations/migrator.client.ts`                                                     |
| `migrations/migrate.entry.ts`               | The `migrate` command: runs the service and sets the exit code                                                                                       | Messages: `migrations/migrate-command.rules.ts`                                                          |
| `testing/index.ts`                          | The `./testing` export (DB-45)                                                                                                                       | Behavior: the files beside it                                                                            |
| `testing/scripted-database.module.ts`       | `scriptedDatabase`: one case's script, pool and client, verified when the case ends                                                                  | How a statement is answered: `testing/script.state.ts`                                                   |
| `testing/scripted-database.client.ts`       | The pg client and pool that never connect                                                                                                            | Which answer fits: `testing/script.state.ts`                                                             |
| `testing/script.state.ts`                   | One case's script: what was asked, refused and missed (DB-46 to DB-49, DB-61, DB-62)                                                                 | Comparing a statement: `testing/statement.rules.ts`                                                      |
| `testing/statement.rules.ts`                | Whether an expected statement fits, and how one is described                                                                                         | Answering: `testing/script.state.ts`                                                                     |
| `testing/query-result.mapper.ts`            | A driver call to a statement, and a scripted answer to a driver result                                                                               | Deciding the answer: `testing/script.state.ts`                                                           |
| `testing/stored-rows.mapper.ts`             | `storedRows` and `storedRow` (DB-50, DB-63 to DB-66)                                                                                                 | The driver: `testing/scripted-database.client.ts`                                                        |
| `testing/scripted-database.types.ts`        | `Statement`, `ExpectedStatement`, `ScriptedAnswer`, `ScriptedDatabase` and `Row`                                                                     | Logic                                                                                                    |
| `test-database/index.ts`                    | The `./test-database` export (DB-45)                                                                                                                 | Behavior: the files beside it                                                                            |
| `test-database/test-database.module.ts`     | `createTestDatabase`: names one database and connects the parts                                                                                      | Any statement or step: `test-database/test-server.client.ts`                                             |
| `test-database/test-database.client.ts`     | `TestDatabaseClient`: the connections to one test database, its later migrations, the wait for a lock and the close (DB-57 to DB-60)                 | Roles, templates and copies: `test-database/test-server.client.ts`                                       |
| `test-database/test-server.client.ts`       | `TestServerClient`: one superuser session on the server; prepares roles and template under the server's lock, copies and drops (DB-53, DB-55, DB-56) | SQL text: `test-database/test-server.repository.ts`                                                      |
| `test-database/test-server.repository.ts`   | The catalogue statements: lock, roles, databases, grants, template mark, blocked sessions                                                            | When each is needed: `test-database/test-server.client.ts`                                               |
| `test-database/test-server.rules.ts`        | Which server a test may use, and the URL of each login (DB-54)                                                                                       | The history: `test-database/migration-history.rules.ts`                                                  |
| `test-database/migration-history.client.ts` | `MigrationHistoryClient`: reads the history's files and lends a part of it as a folder                                                               | Where it ends: `test-database/migration-history.rules.ts`                                                |
| `test-database/migration-history.rules.ts`  | The journal cut after a tag, and the template's name from the history's content (DB-55, DB-57)                                                       | Reading or writing files: `test-database/migration-history.client.ts`                                    |

## Owned data

The interface specification is the history in [`migrations/`](migrations) (its journal `meta/_journal.json` and one SQL file per entry). Tables in it belong to the packages that declare them.

| Data                           | Kept until                 | Erased by                        | Statements   |
| ------------------------------ | -------------------------- | -------------------------------- | ------------ |
| The history in `migrations/`   | Always                     | Nobody                           | DB-33        |
| `drizzle.__drizzle_migrations` | The database is dropped    | Its operator                     | DB-34        |
| A test database                | `close()`                  | `createTestDatabase`'s `close()` | DB-53, DB-60 |
| Test templates and roles       | The disposable server goes | Whoever removes the server       | DB-55, DB-56 |

- **DB-33** The history is the one application migration stream for every package that declares tables.
  Once an entry is applied to any database, it is never edited, reordered or removed ([applied history is never rewritten](../../../docs/system/compatibility-and-delivery.md#invariants)).
  `check:history` of [`tools/db-migrations`](../../../tools/db-migrations/README.md#requirements) checks it. (inspection)
- **DB-34** Each database's ledger (`drizzle.__drizzle_migrations`) records one entry per applied migration, with its content hash and history timestamp.
  Only the run that applies a migration writes its entry, in the same transaction; this package never rewrites or deletes ledger entries.

## Invariants

- **DB-35** The package declares no domain table and imports no domain schema. (inspection)
- **DB-36** The package holds no module-level pool or connection: every pool belongs to the `createDatabase` or `createTestDatabase` call that created it, and its caller owns its lifetime. (inspection)
- **DB-37** The package never retries, replays or speculatively rolls back a transaction or a migration run ([retries](../../../docs/system/durability-and-recovery.md#required-behavior)).
- **DB-38** The client logs no SQL. (inspection)

## Bounds

- **DB-39** **Limit:** a pool holds at most its configured number of connections, and a caller waits at most the connect timeout for one.
- **DB-40** **Limit:** `checkConnection()` settles within the probe deadline once it holds a connection.
- **DB-41** **Limit:** a migration run bounds its connection attempt, each statement, idle time in a transaction and each wait for a table lock; a migration that exceeds a bound fails the run.
- **Policy:** pool size and timeouts: the defaults and ranges in [`src/connection/database-config.schema.ts`](src/connection/database-config.schema.ts); the margin after the statement timeout and the maximum connection lifetime: `QUERY_DEADLINE_MARGIN_MS` and `MAX_LIFETIME_SECONDS` in [`src/connection/database-config.rules.ts`](src/connection/database-config.rules.ts); the probe deadline: `PROBE_TIMEOUT_MS` in [`src/connection/database.client.ts`](src/connection/database.client.ts); migration run bounds: `MIGRATION_SETTINGS` in [`src/migrations/migrator.client.ts`](src/migrations/migrator.client.ts) and `LOCK_TIMEOUT` in [`src/migrations/target-database.repository.ts`](src/migrations/target-database.repository.ts).

## Best effort

None: the package starts no work whose loss it hides from its caller.

## Concerns

| Concern                   | Answer                                                          |
| ------------------------- | --------------------------------------------------------------- |
| Authorization             | DB-23, DB-24, DB-52                                             |
| Untrusted input           | DB-2, DB-21, DB-22, DB-54                                       |
| Secrets and personal data | DB-2, DB-32, DB-38, DB-67                                       |
| Concurrent calls          | DB-25, DB-39, DB-53                                             |
| Repetition and retry      | DB-8, DB-18, DB-37                                              |
| A dependency fails        | DB-5, DB-7, DB-10, DB-13, DB-16, DB-30                          |
| Atomicity                 | DB-11, DB-14, DB-19                                             |
| Retention and erasure     | DB-34, DB-60                                                    |
| Telemetry                 | DB-9, DB-38, DB-42                                              |
| Paid or external calls    | None: PostgreSQL is part of the deployment and no call is paid. |

## Not required

- An admission queue, a retry framework or telemetry: the hosts report the pool through [pool metrics](../observability/README.md), and retries belong to the operation's owner ([retries](../../../docs/system/durability-and-recovery.md#required-behavior)).
- Draining admitted work before `close()`: the host stops its intake first ([API process lifecycle](../../../apps/api/REQUIREMENTS.md#required-behavior)).
- How many pools a process opens and their sizes: the composition roots, under [capacity admission](../../../docs/system/performance-and-capacity.md#required-behavior).
- Declaring tables, queries and transaction boundaries: each capability package ([data conventions](../../../.agents/rules/stack-data.md#ownership)).
- Refusing a database because another role owns something in it, or an index in it is invalid, also when nothing is pending: PostgreSQL refuses a migration that changes what the role does not own, and the run then changes nothing (DB-19). Restoring a database with its owners is the release's ([PostgreSQL platform](../../../infra/kubernetes/platform/postgres/REQUIREMENTS.md#required-behavior)).
- Generating, checking and reviewing the history: [`tools/db-migrations`](../../../tools/db-migrations/README.md#requirements).
- Down migrations and rollback of applied history ([destructive rollback is not recovery](../../../docs/system/compatibility-and-delivery.md#invariants)); ordering migrations against application rollout: the release environment.
- Transport security to the server: [security boundaries](../../../docs/system/security-boundaries.md) (the release environment is not yet designed).

## Open questions

- **Defect:** the error of a failed statement names its parameters, and so can hold the text of a document, a story or a prompt: Drizzle writes them into its message, and PostgreSQL can quote a row in its detail. [Private text stays out of diagnostics](../../../docs/system/privacy-and-data-lifecycle.md#invariants), and every package that runs SQL is affected. The Worker and the API write no such message to their logs. Target: the caller still gets the code of the failure, without the values. Decides: the tech lead, how. Waits: DB-67.
- **Needs clarification:** the pool defaults are initial values, not measured capacity. The pool size of each process follows from [capacity admission](../../../docs/system/performance-and-capacity.md#required-behavior), which counts every consumer of the store. Decides: the owner, when capacity is measured. Waits: DB-39's policy values.
