# `@offscreen/db`: PostgreSQL pool, client and migrations

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

One lazy native `pg` Pool per call and the native Drizzle client over it, and the migration runner. This package declares no domain tables.

## Source map

The folders under `src/`, and what each is for, are listed in [Folders](REQUIREMENTS.md#folders). Beside it: each `*.spec.ts` beside its source holds that file's offline specification tests, `test/integration/` those against a disposable PostgreSQL, and `test/fixtures/` three small histories: `migrations/` (one entry, for the runner's tests), `history/` (three, for the history client's) and `test-database/` (four, for the test database's).

| Export | Compiled path | Role |
| --- | --- | --- |
| `@offscreen/db` | `dist/src/index.js` | `createDatabase`, `readDatabaseConfig`, `readDatabaseFailure` and the types `Database`, `Db`, `Tx`, `Executor`, `DatabaseConfig`, `DatabaseFailure` |
| `@offscreen/db/migrate` | `dist/src/migrations/index.js` | `createMigrationService`, `MigrationService`, `MigrationTarget` and the two migration errors |
| `@offscreen/db/test-database` | `dist/src/test-database/index.js` | `createTestDatabase`: the private database of an integration test, and the type `TestDatabase` |
| `node dist/src/migrations/migrate.entry.js <folder>` | `dist/src/migrations/migrate.entry.js` | The `migrate` command, given the folder of the history; `pnpm dev:migrate` and the release migration Job run it |

## How it works

`createDatabase` passes the configuration to `new Pool()` and wraps it with `drizzle(pool, { logger: false })`. Statement, idle-in-transaction and whole-transaction timeouts are startup parameters of every connection; the last one goes in the `options` parameter, which a connection pooler such as PgBouncer refuses unless told otherwise. The server ends the connection of a transaction that runs too long. A shorter limit for one transaction takes `SET LOCAL transaction_timeout = 0` first. A statement limit above the transaction's limit has no effect: the latter cuts it. The address may carry `sslmode`, `sslrootcert`, `sslcert` and `sslkey`, and no other parameter. node-postgres's client-side `query_timeout`, the statement timeout plus a margin, rejects a query on a connection that stopped answering, and the pool then discards that connection. `checkConnection` is `SELECT 1` with a shorter per-query `query_timeout`. Each host passes its name to `readDatabaseConfig` as the connections' `application_name`, and pg-pool's `maxLifetimeSeconds` recycles connections after 30 minutes, closing a busy one only when it is released. Transactions are Drizzle's own `db.transaction`, corrected by the patch below. Hosts report the pool from outside through `db.$client` ([pool metrics](../observability/README.md)).

A migration run has no limit on its whole transaction: each statement, pause, lock wait, unanswered query and the closing of its connection has one.

The migration lock is free once the server has ended the run's session. After a normal end that is at once. A run that gives up on a server or network that says nothing only closes its own side. The server then ends the session when a running statement finishes or meets its 60 s, or after 60 s idle inside a transaction. A session that is idle outside a transaction stays, with the lock, until the server's TCP keepalive finds the connection dead, which its operating system settings decide. Until then another run is refused as `lock-busy`.

`MigrationService.applyMigrations` checks the URL and reads the history before connecting, then on one dedicated `pg` Client verifies `session_user`, `current_user`, `current_database()` and `pg_is_in_recovery()`, refuses a privileged role, sets `search_path` to `public`, takes `pg_try_advisory_lock(683291351)` (a session lock, freed when the server ends the session, which is not always when the client does: see below), compares the ledger `drizzle.__drizzle_migrations` with the history, refuses an occupied database without a ledger, then calls Drizzle's public `migrate()`. Drizzle applies every pending entry in one transaction and decides what is pending by comparing timestamps, which is why the history's timestamps must strictly increase. Afterwards the ledger must equal the history. A ledger that holds the whole history and further entries is ahead: the run stops after the comparison, with nothing applied, and returns their number.

`createTestDatabase()` copies a migrated template on the server of `scripts/test-services.sh`, in tens of milliseconds. The first call on a server creates the two roles and, for each content of the history, the template, under one advisory lock. A finished template accepts no connections, which is also its mark. Templates and roles stay until the server goes: never drop them from a test.

Its `planQueries` gives a runtime client of its own and has PostgreSQL's [`auto_explain`](https://www.postgresql.org/docs/18/auto-explain.html) send the plan of each real execution to that client as a notice. The admin session sets this on the test database while `run` works, because only a superuser may load the module, so a session that another client opens in that time sends notices too, which nothing reads. [Which queries need that proof](../../../.agents/stacks/postgres/query-plans.md#the-plan-of-a-query) is the integration testing rule.

## Errors

The pool's connections and the migration's connection are a `CleaningClient`, pg's client whose failed query gives an error without the server's or the driver's words; [statement-error.rules.ts](src/connection/statement-error.rules.ts) says what stays. A connection that could not be had or that ended gets a code of db's own, and [database-failure.rules.ts](src/connection/database-failure.rules.ts) says which kind of failure an error is. The patch below keeps the parameters out of Drizzle's own error.

## Drizzle patch

`patches/drizzle-orm@0.45.2.patch` (pnpm `patchedDependencies`, CJS and ESM) corrects only the top-level `NodePgSession.transaction`: a pooled connection is reused only after an acknowledged BEGIN and COMMIT or ROLLBACK with no client error, otherwise it is destroyed; a `ROLLBACK` answer to COMMIT rejects with `TransactionRollbackError`; the callback's original error is never masked. Drizzle 0.45.3 and 0.45.4 ship an identical `session.cjs`, so there is no upstream fix to take instead. [src/connection/database.client.spec.ts](src/connection/database.client.spec.ts) fails if the patch is lost. The same patch keeps every parameter out of `DrizzleQueryError` ([patches](../../../patches/README.md)). Drop the patch when upstream fixes both.

## Migration artifacts

The package holds no history of its own: `migrate` is given its folder, today [the one of the migration tool](../../../tools/db-migrations/README.md). Each database keeps a ledger, `drizzle.__drizzle_migrations`, of the entries applied to it.

## Development

- `pnpm test:unit --filter=@offscreen/db` runs the offline unit suites. They need no PostgreSQL.
- `pnpm test:integration --filter=@offscreen/db` runs the integration suite against one disposable PostgreSQL named by `DB_TEST_ADMIN_URL`, with the history of `test/fixtures/test-database` (`vitest.config.ts`) ([check and test a change](../../../docs/guides/testing.md)). Its migration cases create and drop only their own randomly named databases and roles; the rest use `createTestDatabase`, which everywhere else needs `DB_TEST_MIGRATIONS` as well; `scripts/test-services.sh` names both.
- `build` and `typecheck` need no database. `migrate` changes the database it is pointed at; read the [verification policy](../../../.agents/rules/verification.md) before running it.

## Known gaps

- No census of direct `database.db` callers classifies migration versus managed-SQL ownership.
- Mixed-version rollout and release sequencing of migrations are not tested here.
- **Cutover cost on large data is unmeasured.** `0027` copies row by row under the store's insert guard, runs correlated assertions and holds exclusive locks for its whole transaction. That is fine at developer data sizes. Measure it before migrating a large database.
