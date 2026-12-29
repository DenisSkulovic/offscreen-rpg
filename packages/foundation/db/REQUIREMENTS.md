# packages/foundation/db requirements

- **ID prefix:** `DB`
- **Kind:** server package
- **Owns:** the connection pool and native Drizzle client of each process that runs SQL, the semantics of its transactions, the shared database types, applying a history of migrations to one database, and that database's ledger.
- **Does not own:** any domain table, query or business transaction (each capability package, under the [data conventions](../../../.agents/rules/stack-data.md#ownership)), or keeping a history of migrations, generating it and reviewing it ([`tools/db-migrations`](../../../tools/db-migrations/REQUIREMENTS.md)).

## Purpose

Give each process that runs SQL against the authoritative PostgreSQL store a bounded connection pool and the native Drizzle client over it, and apply a reviewed history of migrations to one database only after exact checks.
Consumers: the API and Worker composition roots (including the API's local Admin composition), the billing repair command, `tools/storyteller-publish`, every capability package that runs SQL (through the shared types), the release migration Job (through the `migrate` command), and every integration test that needs PostgreSQL (through `createTestDatabase`; `tools/db-migrations` still prepares its own database through `applyMigrations`).

## Promises

- **DB-P1** **Changes are made whole or not at all.** Changes that belong together are all made or none is, also when the program stops in the middle. They count as made only when the database has said so. When its answer is lost, the caller gets an error and not a success, and nothing is tried again by itself.
  For: [commits](../../../docs/system/data-integrity.md#invariants), [unknown outcomes are read, never repeated](../../../docs/system/durability-and-recovery.md#required-behavior), [Usage](../../commerce/usage/REQUIREMENTS.md) (USG-256), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-82).
- **DB-P2** **Private words and passwords stay out of errors and logs.** In a running program, no error and no output of this package holds a value that a caller stores or asks for, or a password.
  For: [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials), [Document Collections](../../platform/document-collections/REQUIREMENTS.md#open-questions).
- **DB-P3** **Nobody waits for the database without end.** Waiting for a free connection, waiting for an answer and a whole group of changes each has a limit. When the database is busy or gone, the caller gets an error, a broken connection is not used again, and the program goes on and finds the database again when it is back.
  For: [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [readiness checks are bounded](../../../docs/system/observability-and-operability.md#health), [the API](../../../apps/api/REQUIREMENTS.md) (API-55).
- **DB-P4** **The structure of the data changes only as it was reviewed.** The reviewed changes are made in their order, all that are due or none, by the one login meant for it and in exactly the database that was named. Whatever is not as expected stops the run before it changes anything.
  For: [schema changes](../../../docs/system/compatibility-and-delivery.md#schema-changes), [applied history is never rewritten](../../../docs/system/compatibility-and-delivery.md#invariants), [separate identities](../../../docs/system/security-boundaries.md#secrets-and-credentials), [the release's migration step](../../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior) (WL-7).
- **DB-P5** **The operator can see what is going on.** They see how many connections each program uses and how many callers wait, and which program holds a connection. A change of the structure says whether it was made, not needed because the database is ahead, refused and why, or is uncertain.
  For: [useful diagnostic coverage](../../../docs/system/observability-and-operability.md#telemetry), [failures leave a safe next step](../../../docs/system/observability-and-operability.md#operator-control), [Observability](../observability/REQUIREMENTS.md) (OBS-18), [the migration Job](../../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior) (WL-8).
- **DB-P6** **One plain way to the database.** Every package works with the same client, and learns from an error which kind of failure it was. Each program opens and closes its own connections, and a wrong setting is refused at the start, by name. Whose data it is, this package does not know.
  For: [PostgreSQL through Drizzle](../../../docs/decisions/0007-postgresql-drizzle.md), [one authority per fact](../../../docs/system/data-integrity.md#invariants), [Usage](../../commerce/usage/REQUIREMENTS.md) (USG-258), [the API](../../../apps/api/REQUIREMENTS.md), [the Worker](../../../apps/worker/REQUIREMENTS.md).
- **DB-P7** **Tests show what is true, quickly, and harm nobody.** A test that needs a database gets one of its own in a moment, with the structure of today or of an earlier day, in which the program has only the rights it has in real use. It reaches only a server on the same machine, and removes its own database afterwards. A test that needs none gets a stand-in, which fails the test for everything it was not told to expect.
  For: [truthful results](../../../docs/system/engineering-environment.md#verification), [a real, private dependency](../../../.agents/rules/integration-testing.md#a-real-private-dependency), [stubs](../../../.agents/rules/testing.md#stubs), [Story Play](../../domain/story-play/REQUIREMENTS.md).

## Interface

### Offers

| Name                                                                   | Kind      | Statements                                                                   |
| ---------------------------------------------------------------------- | --------- | ---------------------------------------------------------------------------- |
| `readDatabaseConfig`                                                   | function  | DB-1, DB-2, DB-42, DB-72, DB-78                                              |
| `createDatabase`                                                       | function  | DB-3 to DB-6, DB-8 to DB-17, DB-43, DB-67, DB-68, DB-71, DB-74, DB-76, DB-77 |
| `Database`, `Db`, `Tx`, `Executor`, `DatabaseConfig`                   | types     | DB-17, DB-45                                                                 |
| `readDatabaseFailure`, `DatabaseFailure`                               | function  | DB-71, DB-80, DB-81, DB-83                                                   |
| `createMigrationService`                                               | function  | DB-18 to DB-30, DB-44, DB-67, DB-70, DB-79                                   |
| `MigrationService`, `MigrationTarget`                                  | types     | DB-18, DB-45                                                                 |
| `migrate <folder>`                                                     | command   | DB-31, DB-32, DB-82                                                          |
| `scriptedDatabase`                                                     | function  | DB-46 to DB-49, DB-61, DB-62                                                 |
| `storedRows`, `storedRow`                                              | functions | DB-50, DB-63, DB-65                                                          |
| `ExpectedStatement`, `ScriptedAnswer`, `ScriptedDatabase`, `Statement` | types     | DB-84, DB-47                                                                 |
| `createTestDatabase`                                                   | function  | DB-52 to DB-60, DB-73, DB-75                                                 |
| `TestDatabase`                                                         | type      | DB-58                                                                        |

### Errors

| Error                                             | Means                                             | What changed                                                       | Statements                 |
| ------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------ | -------------------------- |
| `Error` "Invalid database configuration: <names>" | A variable is missing or unacceptable             | Nothing                                                            | DB-2                       |
| `Error` of the pool                               | No connection was free, or could be made, in time | Nothing: nothing was sent                                          | DB-39, DB-71               |
| Drizzle's error of a statement, with its cause    | The server refused it, or the connection failed   | Nothing by a refused statement; unknown when the connection failed | DB-10, DB-67, DB-68, DB-71 |
| The server's cancellation error                   | A statement ran longer than the statement timeout | Nothing by that statement                                          | DB-4                       |
| The server's end of the connection                | A transaction ran longer than its limit           | Nothing; unknown when it was ending in a commit                    | DB-76                      |
| `Error` of `checkConnection`                      | The database did not answer in time               | Nothing                                                            | DB-6                       |
| Drizzle's `TransactionRollbackError`              | The server answered the commit with a rollback    | Nothing                                                            | DB-13                      |
| `MigrationRefusedError`, with `reason`            | A check of the folder, history or target failed   | Nothing                                                            | DB-20                      |
| `MigrationUnconfirmedError`                       | A failure after applying began                    | Unknown until the ledger is read                                   | DB-30, DB-67               |
| `Error` of `createTestDatabase`                   | No usable test server or history, or unknown tag  | Nothing                                                            | DB-54, DB-57, DB-75        |
| `Error` of `waitUntilBlocked`                     | Too few sessions waited for a lock in time        | Nothing                                                            | DB-59                      |
| `Error` of the database stub                      | A statement or stored row the case did not expect | The case fails                                                     | DB-48, DB-49, DB-63, DB-65 |

### Configuration

| Setting                                  | Required                 | Checked by                                  | Statements               |
| ---------------------------------------- | ------------------------ | ------------------------------------------- | ------------------------ |
| `DATABASE_URL`                           | Yes                      | `readDatabaseConfig`; the `migrate` command | DB-1, DB-2, DB-31, DB-72 |
| `DB_POOL_MAX`                            | No                       | `readDatabaseConfig`                        | DB-1, DB-2               |
| `DB_CONNECT_TIMEOUT_MS`                  | No                       | `readDatabaseConfig`                        | DB-1, DB-2               |
| `DB_STATEMENT_TIMEOUT_MS`                | No                       | `readDatabaseConfig`                        | DB-1, DB-2               |
| `DB_IDLE_TRANSACTION_TIMEOUT_MS`         | No                       | `readDatabaseConfig`                        | DB-1, DB-2               |
| `DB_TRANSACTION_TIMEOUT_MS`              | No                       | `readDatabaseConfig`                        | DB-1, DB-2, DB-76        |
| `DB_MIGRATE_EXPECTED_DATABASE`           | For `migrate`            | the `migrate` command                       | DB-31                    |
| `DB_MIGRATE_EXPECTED_ROLE`               | For `migrate`            | the `migrate` command                       | DB-31                    |
| The folder of the history (the argument) | For `migrate`            | the `migrate` command                       | DB-31                    |
| `DB_TEST_ADMIN_URL`                      | For `createTestDatabase` | `createTestDatabase`                        | DB-54                    |
| `DB_TEST_MIGRATIONS`                     | For `createTestDatabase` | `createTestDatabase`                        | DB-75                    |

The source map, development notes and known gaps are in the [README](README.md).

## Required behavior

### Configuration

The interface specification is `DatabaseConfig` in [`src/connection/database-config.schema.ts`](src/connection/database-config.schema.ts).

- **DB-1** `readDatabaseConfig(env, applicationName)` returns the connection settings from `DATABASE_URL` and the optional pool and timeout variables; an optional variable that is unset takes its policy default. (for DB-P6)
- **DB-2** If `DATABASE_URL` is not a `postgres:` or `postgresql:` URL that names a host and a database, or an optional variable is not a whole number within its range, the call throws an error that names the invalid variables and contains none of their values. (for DB-P2, DB-P6)
- **DB-72** If `DATABASE_URL` carries a parameter other than `sslmode`, `sslrootcert`, `sslcert` or `sslkey`, the call throws the error of DB-2.
  Without it, a parameter could change or switch off a time limit, or lead to another server. (for DB-P3, DB-P6)
- **DB-78** The error of DB-72 names each such parameter and never a value.
  Where a name is not plain letters and underscores, or an `@` follows the `?`, it names none, because that text may be a piece of the password. (for DB-P2, DB-P6)

### Connection pool

Constrained by [bounded work](../../../docs/system/performance-and-capacity.md#required-behavior).

- **DB-3** `createDatabase(config, onBackgroundError)` creates one pool and returns its Drizzle client `db`, `checkConnection` and `close`.
  It opens no connection; the first query does.
  Without it, a command that only builds the application, such as the generator of the sign-in tables, would need a database. (for DB-P6)
- **DB-4** Every pooled connection runs under the configured statement timeout and idle-in-transaction timeout.
  When a statement exceeds the statement timeout, the server cancels it, the call rejects with the server's cancellation error, and the pool keeps serving. (for DB-P3)
- **DB-5** If an idle pooled connection fails, the error is passed to `onBackgroundError` and the process keeps running; an exception thrown by `onBackgroundError` is ignored.
  Without it, one lost connection would end the program for everybody. (for DB-P3)
- **DB-6** `checkConnection()` resolves when the database answers a read-only query, and rejects otherwise, including when the pool is saturated or the server is unreachable.
  Without it, a program that cannot reach the database would go on being given requests. (for DB-P3)
- **DB-8** `close()` ends the pool; repeated calls return the same promise.
  After `close()`, every query and `checkConnection()` rejects. (for DB-P6)
- **DB-9** `db.$client` is the pool, whose total, idle and waiting connection counts the host reads to report it ([pool metrics](../observability/README.md)). (for DB-P5)
- **DB-10** If a connection stops answering during any query, the query rejects within the statement timeout plus the margin named under [Bounds](#bounds), and in `checkConnection()` within the probe deadline.
  The connection is discarded, not returned to the pool, and the next query outside its transaction uses another one. (for DB-P3)
- **DB-42** When the host passes `applicationName` to `readDatabaseConfig`, every pooled connection reports it to the server as its application name, so the server's session list shows which process holds each connection. (for DB-P5)
- **DB-76** Every transaction of a pooled connection, a statement outside one included, runs under the configured transaction limit.
  When it is exceeded, the server ends the connection, the call rejects without success, and the next query uses another connection.
  Without it, many short steps could hold locks for any time. (for DB-P3)
- **DB-77** While a transaction runs under DB-76, a shorter limit that its caller sets takes effect only after the caller first sets the limit to 0.
  Without it, a caller would rely on a limit that the server ignores. (for DB-P3)
- **DB-43** A pooled connection is closed and replaced once it has been open longer than the maximum connection lifetime.
  A connection in use is closed only when it is released, never during a query or transaction.
  Without it, a program could stay connected to a server that another has replaced, and fail until it is restarted. (for DB-P3)

### Transactions

Constrained by [commits](../../../docs/system/data-integrity.md#invariants) and [retries](../../../docs/system/durability-and-recovery.md#required-behavior). `db.transaction` is Drizzle's own; this package guarantees its behavior on the pooled client.

- **DB-11** `db.transaction(callback, config)` runs the callback on one connection inside one transaction, begun with the isolation level and access mode `config` requests.
  When the callback resolves, the transaction commits and the call returns the callback's value. (for DB-P1)
- **DB-12** If the callback throws or rejects, the transaction rolls back and the call rejects with exactly the value the callback threw, also when the rollback itself fails. (for DB-P1)
- **DB-13** The call succeeds only after the server acknowledges the commit.
  If the server answers the commit with a rollback, the call rejects with Drizzle's `TransactionRollbackError`.
  If the commit fails or is answered with anything else, the call rejects and the outcome is unknown to the caller. (for DB-P1)
- **DB-14** `tx.transaction(callback)` runs the callback in a savepoint: its failure undoes only the savepoint's work, and the enclosing transaction continues.
  Without it, one refused step would undo all the others, or leave half of itself behind. (for DB-P1)
- **DB-15** A connection returns to the pool only after an acknowledged begin and an acknowledged commit or rollback with no connection error; otherwise it is destroyed.
  Each connection is released exactly once.
  Without it, the next caller could write into the unfinished transaction of another. (for DB-P1)
- **DB-16** If the connection reports an error while the callback runs, the transaction is not committed, and the call rejects with that error, or with the callback's own if it threw (DB-12). (for DB-P1)

### Errors

Constrained by [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants).

- **DB-67** If a statement of the client or of a migration is refused, cancelled or cannot be sent, no error of it holds a value: no parameter, detail, hint, context or server message, except what a migration itself raised.
  It keeps the statement's text. (for DB-P2)
- **DB-68** If the server refuses a statement, the error, or one that it wraps, carries the server's error code and severity, and the names of the constraint, table and column where the server gives them.
  Without it, a package could not tell a busy database from a wrong value. (for DB-P6)
- **DB-71** When no connection can be had, free (DB-39) or new, when no answer comes (DB-10), or when a connection ends without one, the error carries `NO_CONNECTION`, `NO_ANSWER` or `CONNECTION_LOST` as its code.
  Without it, the API could not say that trying again later is right. (for DB-P6)
- **DB-80** `readDatabaseFailure(error)` returns, for a database failure on the error or what it wraps, its kind, the server's code as `sqlstate` where the server answered, and `NO_ANSWER` or `CONNECTION_LOST` as `code` where the error carries it (DB-71); for any other error, nothing.
  The kinds are `no_connection`, `lock_timeout`, `serialization`, `canceled`, `refused` and `unanswered`. (for DB-P6)
- **DB-81** `no_connection`: none could be had, so nothing was sent.
  `lock_timeout`, `serialization`, `canceled`: SQLSTATE `55P03`, `40001`, `57014`.
  `refused`: any other refusal, or a commit answered with a rollback. (for DB-P6)
- **DB-83** `unanswered`: the connection ended, no answer came, or the server leaves the outcome open (`FATAL`, class `08`, `40003`).
  Only after it may the statement have been stored.
  The server's messages are in English.
  Without it, a caller could repeat what was stored. (for DB-P1, DB-P6)

### Shared types

Constrained by the [data conventions](../../../.agents/rules/stack-data.md#ownership).

- **DB-17** `Db`, `Tx` and `Executor` are the native types of `createDatabase`'s client, of the transaction its `transaction` passes to the callback, and of either, so consumers declare no copies. (inspection) (for DB-P6)

### Applying migrations

Constrained by [schema changes](../../../docs/system/compatibility-and-delivery.md#schema-changes) and the [separate migration identity](../../../docs/system/security-boundaries.md). The interface specification is `MigrationService` in [`src/migrations/migration.service.ts`](src/migrations/migration.service.ts), `MigrationTarget` in [`src/migrations/migration.types.ts`](src/migrations/migration.types.ts) and the error classes in [`src/migrations/migration.errors.ts`](src/migrations/migration.errors.ts). `createMigrationService()` creates the service.

- **DB-18** `MigrationService.applyMigrations(target, folder)` applies, in history order, every migration of the history in `folder` that the database's ledger does not record, and records each one.
  When every migration is recorded, it changes nothing. (for DB-P4)
- **DB-19** The pending migrations apply in one transaction: either all of them and their ledger entries commit, or none does. (for DB-P4)
- **DB-20** A refused run rejects with `MigrationRefusedError`, whose `reason` names the failed check, and has changed nothing in the database. (for DB-P4)
- **DB-21** If the history in `folder` cannot be read, or its timestamps are not strictly increasing, the run is refused before connecting, with the reason `folder` for the first and `history` for the second.
  Without it, a migration dated before the last one would be left out unseen. (for DB-P4)
- **DB-22** If the target URL carries a parameter other than its TLS settings and application name, the run is refused before connecting.
  Without it, a parameter could lead the run to another role, schema or limit. (for DB-P4)
- **DB-23** If the connection's session and current user are not both the expected role, or its database is not the expected database, the run is refused. (for DB-P4)
- **DB-44** If the server is in recovery (a read-only standby), the run is refused.
  Without it, the run would fail only later, and be reported as uncertain although nothing had changed. (for DB-P4, DB-P5)
- **DB-24** If the role holds, directly or through membership, superuser, role creation, database creation, replication or row-security bypass, the run is refused.
  Without it, a mistake in a migration could reach other databases and logins of the server. (for DB-P4)
- **DB-25** If another run holds the migration lock of the same database, the run is refused at once; it never waits for the lock. (for DB-P4)
- **DB-26** Wherever the history and the ledger both have an entry, the two must be the same one (order, content hash and timestamp), or the run is refused.
  A ledger with entries and a history with none is refused too: nothing shows that they belong together. (for DB-P4)
- **DB-27** If the database has no ledger and its application schema already holds relations, the run is refused.
  Without it, the run could build on tables that nobody reviewed. (for DB-P4)
- **DB-29** A run that applies succeeds only when the ledger then records exactly the full history.
  A database whose ledger holds more after that history is ahead: the run changes nothing, succeeds and returns the number of further entries, which is otherwise 0.
  Without it, no earlier version could return after a migration. (for DB-P4)
- **DB-30** If anything fails after applying began, the run rejects with `MigrationUnconfirmedError`: the database state must be read from the ledger before another run. (for DB-P4, DB-P5)
- **DB-31** The `migrate` command reads the target from `DATABASE_URL`, `DB_MIGRATE_EXPECTED_DATABASE` and `DB_MIGRATE_EXPECTED_ROLE`, applies the history in the folder given as its argument, and exits 0 on success and 1 on failure.
  A missing variable or argument is a failure before connecting, and the output names everything that is missing. (for DB-P4, DB-P5)
- **DB-32** The `migrate` command says whether the history was applied, the database is ahead (in its own line, with the number), the run was refused (with its reason), failed before applying or is unconfirmed.
  It prints no connection string, credential, database identifier, driver message or SQL beyond DB-82. (for DB-P2, DB-P5)
- **DB-82** Where the server refused a statement of a run, the command also prints the server's code, the constraint, the table, the statement and what the migration itself raised.
  Without it, nobody could tell what to repair. (for DB-P5)

### The database stub

`scriptedDatabase(expected)` stands in for this package's client in the unit tests of every package, under the [testing standard](../../../.agents/rules/testing.md#stubs). It serves cases whose logic is the orchestration itself: it never proves that a query is right. The interface specification is `ExpectedStatement` in [`src/testing/scripted-database.types.ts`](src/testing/scripted-database.types.ts).

- **DB-46** `scriptedDatabase(expected)` returns the native client with production's SQL generation and transactions over a driver that never connects, and records every statement in order. (for DB-P7)
- **DB-47** Each expected statement names its text (contained, or matched by a pattern, whatever the white space) and, where given, parameters that must all be among the statement's. (for DB-P7)
- **DB-61** The first expected statement that fits answers, however often it is asked and in any order, or exactly `times` times where given. (for DB-P7)
- **DB-62** An expected statement answers with rows, a row count, an error, or a function of the statement, which may answer later. (for DB-P7)
- **DB-48** A statement that no expected statement fits is refused with an error that names its text and parameters, and fails the test case also when the code under test catches that error.
  Transaction control is the one exception: it succeeds unless an expected statement fits it. (for DB-P7)
- **DB-49** An expected statement that was never asked, or not asked `times` times, fails the test case when it ends, without the case calling anything.
  One marked `optional` need not be asked: that is for what a shared fixture answers in every case, never for a fact the case itself states. (for DB-P7)
- **DB-50** `storedRows(rows)` answers a statement with the columns it selects or returns, taken by name from whole table rows, in its own order, and with no rows where it returns nothing. (for DB-P7)
- **DB-63** If no row holds a column the statement selects or returns, the case fails. (for DB-P7)
- **DB-65** `storedRow(table, values)` is a row of exactly the table's columns: null for each one not given, and an error for a value of a column that the table does not have.
  Without it, a test could stand on a row that the table cannot hold. (for DB-P7)

### The test database

`createTestDatabase(options?)` gives an integration test a private, ready database on the disposable server of `scripts/test-services.sh`, under the [integration standard](../../../.agents/rules/integration-testing.md#a-real-private-dependency). The interface specification is `TestDatabase` in [`src/test-database/test-database.client.ts`](src/test-database/test-database.client.ts).

- **DB-52** Without arguments the call returns a new database that holds the whole named history and no application rows.
  Its runtime login may do what a deployment's may and nothing more: it reads and writes rows, takes the next value of a sequence, and creates no table, temporary table or schema, sets no sequence and assumes no other role. (for DB-P7)
- **DB-53** Each database is private: what is done in one is not seen in another, and any number of files and processes may create theirs at once on one server. (for DB-P7)
- **DB-54** The server is the one `DB_TEST_ADMIN_URL` names.
  If the variable is unset, the error names the command that starts the services.
  If it names a host other than loopback, or carries a parameter, which could redirect the driver, the call is refused before connecting.
  Without it, a test could change a database that somebody uses. (for DB-P7)
- **DB-75** The named history is in the folder `DB_TEST_MIGRATIONS` gives, absolute or relative to the repository that holds this package, wherever the run starts.
  An unset variable, or a folder without a journal, refuses the call before connecting, naming the variable and the command that starts the services.
  Without it, a run could use another checkout's history. (for DB-P7)
- **DB-55** The named history runs once for each content of it on a server; every further database is a copy.
  Without it, each test file would spend about half of the [second that a case may take](../../../.agents/rules/integration-testing.md#time-and-waiting) on the history. (for DB-P7)
- **DB-73** If the process that prepares the first copy dies, the next call prepares it again and never hands out a half-prepared one. (for DB-P7)
- **DB-56** The roles `game_migrate` and `game_runtime` are created when the server lacks them, as ordinary logins with one fixed disposable password.
  The call never changes or drops a role, and never drops a finished template: the server is disposable.
  Without it, tests that run at the same time would take the login or the template from each other. (for DB-P7)
- **DB-57** With `upTo`, a migration's tag, `createTestDatabase` returns a database that holds the history only through that migration; an unknown tag is refused.
  `migrate(upTo?)` of the result then applies the rest, or the part through that tag, as a deployment does.
  Without it, no test could show what a migration does to rows that were there before it. (for DB-P7)
- **DB-58** The result offers `db` (the runtime login's client), `owner` (the migrator's client), `admin` (a superuser session), the `urls` of the three logins, and `openClient(login)` and `openDatabase(login)` for a further connection or pool.
  Without the other two logins, a test could not prepare or check what the running program may not do. (for DB-P7)
- **DB-59** `waitUntilBlocked(sessions?)` resolves once that many sessions of this database, one by default, wait for a lock, and rejects when they do not within its deadline.
  A session of another database never counts.
  Without it, a test of two writers could pass although they never met. (for DB-P7)
- **DB-60** `close()` ends every client the database handed out and drops that database only.
  If one of them fails to end, the others are ended and the database is dropped all the same, and the promise then rejects with that failure.
  Repeated calls return the same promise.
  Without it, every run would leave its databases on the server. (for DB-P7)

### Public surface

The entries of the package's export map are the contract consumers import.

- **DB-45** `@offscreen/db` exports at runtime exactly `createDatabase`, `readDatabaseConfig` and `readDatabaseFailure`, and the types `Database`, `DatabaseConfig`, `DatabaseFailure`, `Db`, `Executor` and `Tx`; `@offscreen/db/migrate` exports exactly `createMigrationService`, `MigrationRefusedError` and `MigrationUnconfirmedError`, and the types `MigrationService` and `MigrationTarget`.
  Nothing else is exported. (for DB-P6)
- **DB-84** `@offscreen/db/testing` exports exactly `scriptedDatabase`, `storedRow` and `storedRows`, and the types `ExpectedStatement`, `ScriptedAnswer`, `ScriptedDatabase` and `Statement`, and `@offscreen/db/test-database` exports exactly `createTestDatabase` and the type `TestDatabase`.
  Nothing else is exported. (for DB-P6)

## Services

| Service            | Responsible for                                                                                                                | Statements                                               | May call | Not its job                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- | -------- | ------------------------------------------------------------------ |
| `MigrationService` | Checking the target database and its ledger, refusing an unsafe one, applying the history, and the `migrate` command's outcome | DB-18 to DB-32, DB-41, DB-44, DB-67, DB-70, DB-79, DB-82 | none     | The pool and client that serve a process, or generating migrations |

The other statements hold for the package as a whole: the pool, the transactions, the stub, the test database and the public surface are clients, rules and types; no production code runs the last three.

## Files

Paths are relative to `src/`.

| Folder           | Holds                                                                     | May import from              |
| ---------------- | ------------------------------------------------------------------------- | ---------------------------- |
| `./`             | The package root export                                                   | `connection/`                |
| `connection/`    | The pool and native client of one process                                 | none                         |
| `migrations/`    | Applying the history to one database, and its `./migrate` export          | `connection/`                |
| `testing/`       | The database stub of unit tests, the `./testing` export                   | `connection/`                |
| `test-database/` | The private database of an integration test, the `./test-database` export | `connection/`, `migrations/` |

| File                                        | Its job                                                                                                                                                          | Must not hold                                                                                            |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `index.ts`                                  | The package's public names (DB-45)                                                                                                                               | Anything of the other exports: `migrations/index.ts`, `testing/index.ts`, `test-database/index.ts`       |
| `connection/database-config.schema.ts`      | The environment schema with defaults and ranges, and `DatabaseConfig`                                                                                            | Building the settings: `connection/database-config.rules.ts`                                             |
| `connection/database-config.rules.ts`       | `readDatabaseConfig`: the settings from the environment, or the refusal that names variables (DB-1, DB-2, DB-42, DB-72, DB-76, DB-78)                            | The pool: `connection/database.client.ts`                                                                |
| `connection/database.client.ts`             | `DatabaseClient`: the pool, the native client, the probe and the close; the types `Database`, `Db`, `Tx`, `Executor` (DB-3 to DB-17, DB-67, DB-68, DB-71, DB-74) | Reading the environment: `connection/database-config.rules.ts`                                           |
| `connection/cleaning.client.ts`             | pg's client, whose failed query gives the cleaned error and whose lost connection says so (DB-67, DB-68, DB-71)                                                  | What an error keeps: `connection/statement-error.rules.ts`                                               |
| `connection/statement-error.rules.ts`       | What the error of a failed query or checkout keeps (DB-67, DB-68, DB-71)                                                                                         | Calling the driver: `connection/cleaning.client.ts`                                                      |
| `connection/database-failure.rules.ts`      | `readDatabaseFailure`: which kind of failure an error is (DB-80, DB-81, DB-83)                                                                                   | Removing private text from an error: `connection/statement-error.rules.ts`                               |
| `connection/database.module.ts`             | `createDatabase`                                                                                                                                                 | Pool behavior: `connection/database.client.ts`                                                           |
| `migrations/index.ts`                       | The `./migrate` export                                                                                                                                           | The wiring: `migrations/migration.module.ts`                                                             |
| `migrations/migration.module.ts`            | `createMigrationService`                                                                                                                                         | Any check: `migrations/migration.service.ts`                                                             |
| `migrations/migration.service.ts`           | `MigrationService`: the steps of one run in order, and the command's outcome                                                                                     | SQL: `migrations/target-database.repository.ts`; the driver and Drizzle: `migrations/migrator.client.ts` |
| `migrations/target-database.repository.ts`  | What the run asks of and sets on the target's session: identity, privilege, lock, ledger                                                                         | What an answer means: `migrations/migration.rules.ts`                                                    |
| `migrations/migrator.client.ts`             | `MigratorClient`: the dedicated connection, Drizzle's history reader and native migrator                                                                         | Which history or target is acceptable: `migrations/migration.rules.ts`                                   |
| `migrations/migration.rules.ts`             | Whether a URL, a history, an identity and a ledger are acceptable (DB-21 to DB-23, DB-26, DB-29, DB-44)                                                          | The command's variables and lines: `migrations/migrate-command.rules.ts`                                 |
| `migrations/migrate-command.rules.ts`       | The target and folder the command is given, and the one line per outcome (DB-31, DB-32)                                                                          | Applying: `migrations/migration.service.ts`                                                              |
| `migrations/migration.errors.ts`            | `MigrationRefusedError`, `MigrationUnconfirmedError` and the refusal words                                                                                       | The printed lines: `migrations/migrate-command.rules.ts`                                                 |
| `migrations/migration.types.ts`             | `MigrationTarget` and `LedgerRow`                                                                                                                                | Connection settings: `migrations/migrator.client.ts`                                                     |
| `migrations/migrate.entry.ts`               | The `migrate` command: passes its argument to the service and sets the exit code                                                                                 | Messages: `migrations/migrate-command.rules.ts`                                                          |
| `testing/index.ts`                          | The `./testing` export (DB-84)                                                                                                                                   | Behavior: the files beside it                                                                            |
| `testing/scripted-database.module.ts`       | `scriptedDatabase`: one case's script, pool and client, verified when the case ends                                                                              | How a statement is answered: `testing/script.state.ts`                                                   |
| `testing/scripted-database.client.ts`       | The pg client and pool that never connect                                                                                                                        | Which answer fits: `testing/script.state.ts`                                                             |
| `testing/script.state.ts`                   | One case's script: what was asked, refused and missed (DB-46 to DB-49, DB-61, DB-62)                                                                             | Comparing a statement: `testing/statement.rules.ts`                                                      |
| `testing/statement.rules.ts`                | Whether an expected statement fits, and how one is described                                                                                                     | Answering: `testing/script.state.ts`                                                                     |
| `testing/query-result.mapper.ts`            | A driver call to a statement, and a scripted answer to a driver result                                                                                           | Deciding the answer: `testing/script.state.ts`                                                           |
| `testing/stored-rows.mapper.ts`             | `storedRows` and `storedRow` (DB-50, DB-63, DB-65)                                                                                                               | The driver: `testing/scripted-database.client.ts`                                                        |
| `testing/scripted-database.types.ts`        | `Statement`, `ExpectedStatement`, `ScriptedAnswer`, `ScriptedDatabase` and `Row`                                                                                 | Logic                                                                                                    |
| `test-database/index.ts`                    | The `./test-database` export (DB-84)                                                                                                                             | Behavior: the files beside it                                                                            |
| `test-database/test-database.module.ts`     | `createTestDatabase`: reads the two variables, names one database and connects the parts (DB-54, DB-75)                                                          | Any statement or step: `test-database/test-server.client.ts`                                             |
| `test-database/test-database.client.ts`     | `TestDatabaseClient`: the connections to one test database, its later migrations, the wait for a lock and the close (DB-57 to DB-60)                             | Roles, templates and copies: `test-database/test-server.client.ts`                                       |
| `test-database/test-server.client.ts`       | `TestServerClient`: one superuser session on the server; prepares roles and template under the server's lock, copies and drops (DB-53, DB-55, DB-56, DB-73)      | SQL text: `test-database/test-server.repository.ts`                                                      |
| `test-database/test-server.repository.ts`   | The catalogue statements: lock, roles, databases, grants, template mark, blocked sessions                                                                        | When each is needed: `test-database/test-server.client.ts`                                               |
| `test-database/test-server.rules.ts`        | Which server a test may use, the URL of each login, and the history it names (DB-54, DB-75)                                                                      | The history: `test-database/migration-history.rules.ts`                                                  |
| `test-database/migration-history.client.ts` | `MigrationHistoryClient`: finds the named folder, reads its files and lends a part of them as a folder (DB-75)                                                   | Where it ends: `test-database/migration-history.rules.ts`                                                |
| `test-database/migration-history.rules.ts`  | The journal cut after a tag, and the template's name from the history's content (DB-55, DB-57)                                                                   | Reading or writing files: `test-database/migration-history.client.ts`                                    |

## Owned data

| Data                           | Kept until                 | Erased by                        | Statements          |
| ------------------------------ | -------------------------- | -------------------------------- | ------------------- |
| `drizzle.__drizzle_migrations` | The database is dropped    | Its operator                     | DB-34               |
| A test database                | `close()`                  | `createTestDatabase`'s `close()` | DB-53, DB-60        |
| Test templates and roles       | The disposable server goes | Whoever removes the server       | DB-55, DB-56, DB-73 |

- **DB-34** Each database's ledger (`drizzle.__drizzle_migrations`) records one entry per applied migration, with its content hash and history timestamp.
  Only the run that applies a migration writes its entry; this package never rewrites or deletes ledger entries. (for DB-P4)

## Invariants

- **DB-35** The package declares no domain table and imports no domain schema. (inspection) (for DB-P6)
- **DB-36** The package holds no module-level pool or connection: every pool belongs to the `createDatabase` or `createTestDatabase` call that created it, and its caller owns its lifetime. (inspection)
  Without it, one part of a program could close the connections of another. (for DB-P6)
- **DB-37** The package never retries or replays a transaction or a migration run, and never sends a rollback after a commit that was not acknowledged ([retries](../../../docs/system/durability-and-recovery.md#required-behavior)). (for DB-P1, DB-P4)
- **DB-38** The client logs no SQL. (for DB-P2)

## Bounds

- **DB-39** **Limit:** a pool holds at most its configured number of connections, and a caller waits at most the connect timeout for one; then its call rejects, and nothing was sent. (for DB-P3)
- **DB-40** **Limit:** `checkConnection()` waits at most the connect timeout for a connection, and then at most the probe deadline for the answer. (for DB-P3)
- **DB-74** **Limit:** if a connection stops answering inside a transaction, the transaction rejects at most the time of DB-10 after its callback has failed, because the rollback waits for an answer as well. (for DB-P3)
- **DB-41** **Limit:** a migration run bounds its connection attempt, each statement, idle time in a transaction and each wait for a table lock; a migration that exceeds a bound fails the run.
  Without it, a migration that waits for a table would hold up everybody who uses that table. (for DB-P3)
- **DB-70** **Limit:** if the server stops answering during a migration run, each statement waiting for it, the rollback included, fails within the bound of a statement plus the margin named below.
  The run then fails, as unconfirmed once applying began, because the server may still commit (DB-30). (for DB-P3)
- **DB-79** **Limit:** if the server stops answering after the last answer of a migration run, the run ends within the bound of a connection attempt, with the outcome it already had.
  Without it, a finished run would never say how it ended. (for DB-P3, DB-P5)
- **Policy:** pool size and timeouts: the defaults and ranges in [`src/connection/database-config.schema.ts`](src/connection/database-config.schema.ts); the margin after the statement timeout and the maximum connection lifetime: `QUERY_DEADLINE_MARGIN_MS` and `MAX_LIFETIME_SECONDS` in [`src/connection/database-config.rules.ts`](src/connection/database-config.rules.ts); the probe deadline: `PROBE_TIMEOUT_MS` in [`src/connection/database.client.ts`](src/connection/database.client.ts); migration run bounds: `MIGRATION_SETTINGS` in [`src/migrations/migrator.client.ts`](src/migrations/migrator.client.ts) and `LOCK_TIMEOUT` in [`src/migrations/target-database.repository.ts`](src/migrations/target-database.repository.ts).

## Best effort

None: the package starts no work whose loss it hides from its caller.

## Concerns

| Concern                   | Answer                                                                                          |
| ------------------------- | ----------------------------------------------------------------------------------------------- |
| Authorization             | DB-23, DB-24, DB-52                                                                             |
| Untrusted input           | DB-2, DB-21, DB-22, DB-54, DB-72, DB-75                                                         |
| Secrets and personal data | DB-2, DB-32, DB-38, DB-67, DB-78                                                                |
| Concurrent calls          | DB-25, DB-39, DB-53                                                                             |
| Repetition and retry      | DB-8, DB-18, DB-37                                                                              |
| A dependency fails        | DB-5, DB-10, DB-13, DB-16, DB-30, DB-68, DB-70, DB-71, DB-73, DB-74, DB-76, DB-79, DB-81, DB-83 |
| Atomicity                 | DB-11, DB-14, DB-19                                                                             |
| Retention and erasure     | DB-34, DB-60                                                                                    |
| Telemetry                 | DB-9, DB-38, DB-42                                                                              |
| Paid or external calls    | None: PostgreSQL is part of the deployment and no call is paid.                                 |

## Not required

- An admission queue, a retry framework or telemetry: the hosts report the pool through [pool metrics](../observability/README.md), and retries belong to the operation's owner ([retries](../../../docs/system/durability-and-recovery.md#required-behavior)).
- Draining admitted work before `close()`: the host stops its intake first ([API process lifecycle](../../../apps/api/REQUIREMENTS.md#required-behavior)).
- How many pools a process opens and their sizes: the composition roots, under [capacity admission](../../../docs/system/performance-and-capacity.md#required-behavior).
- Keeping two writers from overwriting each other: each package that writes, with the locks and checks of its own transaction ([commits](../../../docs/system/data-integrity.md#invariants)). This package gives it the transaction and its isolation level (DB-11).
- That a confirmed change survives the loss of the server or its disk, and the backups: the [PostgreSQL platform](../../../infra/kubernetes/platform/postgres/REQUIREMENTS.md#required-behavior) (PG-8, PG-13).
- What the login of a running program may do in the database: the [PostgreSQL platform](../../../infra/kubernetes/platform/postgres/REQUIREMENTS.md#required-behavior) (PG-17) for every table, and the migration of the package that owns a table for less than that. Such a login cannot change the structure; a test database gives it the same rights (DB-52).
- Declaring tables, queries and transaction boundaries: each capability package ([data conventions](../../../.agents/rules/stack-data.md#ownership)).
- Refusing a database because another role owns something in it, or an index in it is invalid, also when nothing is pending: PostgreSQL refuses a migration that changes what the role does not own, and the run then changes nothing (DB-19). Restoring a database with its owners is the release's ([PostgreSQL platform](../../../infra/kubernetes/platform/postgres/REQUIREMENTS.md#required-behavior)).
- The history itself, and generating, checking and reviewing it: [`tools/db-migrations`](../../../tools/db-migrations/REQUIREMENTS.md).
- Down migrations and rollback of applied history ([destructive rollback is not recovery](../../../docs/system/compatibility-and-delivery.md#invariants)); ordering migrations against application rollout: the release environment.
- Transport security to the server: [security boundaries](../../../docs/system/security-boundaries.md) (the release environment is not yet designed).

## Open questions

### Defects to fix

- **Defect:** the check whether the API or the Worker is ready asks over the same pool that serves its work. When all connections are in use for the connect timeout, a busy copy counts as broken and is taken out of service, which leaves its load to the others. Target: the check has a connection of its own, counted in the sum of connections. Decides: the tech lead, how. Waits: DB-6, DB-39 ([#302](https://github.com/DenisSkulovic/offscreen-rpg/issues/302)).
- **Defect:** a deadlock (`40P01`) is named `refused`, like a lasting refusal, so a caller that repeats only a passing failure does not repeat it, although PostgreSQL ends one of two transactions and expects it to be repeated, as with `40001`. No real deadlock was seen. Decides: the tech lead, how. Waits: DB-80 ([#357](https://github.com/DenisSkulovic/offscreen-rpg/issues/357)).

### For the tech lead to find out

- **Needs clarification:** how many connections does each program need? 5 is a first value, not a measured one, and the Worker runs up to 20 activities on them. The driver's [guide](https://node-postgres.com/guides/pool-sizing) calls its default of 10 usually fine, and asks that all pools of all instances together stay well below the server's limit. Recommended: keep 5 until callers are seen waiting (DB-9) at the [design load](../../../docs/system/performance-and-capacity.md#design-load), then try 10; and write the sum over all programs, doubled for a rollout, beside the limit of 100 in the release. Decides: the tech lead. Waits: DB-39's policy values.
- **Needs clarification:** how does a large table get a new index while people write to it? The rest is [settled](../../../.agents/rules/stack-data.md#migrations): rows are moved outside the migration, and a rule for a large table is added in one release and checked in the next. But PostgreSQL's way to [build an index without stopping writes](https://www.postgresql.org/docs/18/sql-createindex.html) cannot run in a transaction, and all migrations that are due run in one (DB-19). Recommended: build it in a separate step before the release, and let the migration only confirm it. Decides: the tech lead, before the first such index. Waits: DB-19.
- **Needs clarification:** may one stolen login open everything? The API, the Worker and the billing repair share one login, so whoever takes over one of them can read what all of them can, the sessions included. The system asks that a compromise of one process [exposes only the secrets its role needs](../../../docs/system/security-boundaries.md#invariants), and this one login opens more than any of the three needs. A new table is open to that login in full unless its migration takes rights away. Recommended: a login for each program, before people from outside use the product. Its place is the [PostgreSQL platform](../../../infra/kubernetes/platform/postgres/REQUIREMENTS.md#required-behavior) (PG-4, PG-17). Decides: the tech lead.
- **Needs clarification:** are the disk and the backups encrypted? No page says so; hosted databases commonly do both, and the [PostgreSQL platform](../../../infra/kubernetes/platform/postgres/REQUIREMENTS.md#required-behavior) should require it. Decides: the tech lead.
