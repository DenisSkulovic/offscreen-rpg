# `@offscreen/db` — native PostgreSQL runtime and migrations

One lazy native `pg` Pool and the native Drizzle client over it, plus the controlled migration runner and the ordered SQL assets under [migrations/](migrations). This package declares no domain tables.

## Requirements

The requirement set of this package, in the [requirement-set shape](../../../.agents/rules/documentation.md#requirement-sets). The rest of this page is the source map. Store-wide guarantees (one authority per fact, store-only transactions, unknown commits read back, schema history) are system requirements in [data integrity](../../../docs/system/data-integrity.md), [durability and recovery](../../../docs/system/durability-and-recovery.md) and [compatibility and delivery](../../../docs/system/compatibility-and-delivery.md#schema-changes); this set links them.

### Purpose

Give each SQL-consuming process one bounded connection pool and the native client over it, and apply the reviewed migration history to one database under exact checks. Consumers: the API and Worker composition roots, the local Admin composition, every domain package through the shared database types, and `tools/db-migrations`.

### Required behavior

- `createDatabase` returns only the native client, a bounded read-only connection check and an idempotent close. Closing is coalesced, and errors of idle connections are reported sanitized to the caller's sink.
- The connection check refuses an unreachable target within its bound instead of waiting.
- One pool serves one SQL-consuming process; the composition root owns its lifetime, and no pool is created per request. A process that runs no SQL holds no pool. The local Admin composition is the one process with a second pool, for its separate allowance login ([Admin](../../domain/admin/REQUIREMENTS.md#invariants)).
- A transaction runs only store work in its callback ([data integrity](../../../docs/system/data-integrity.md#invariants)). A pooled connection is reused only after an acknowledged BEGIN and an acknowledged COMMIT or ROLLBACK with no client error; otherwise it is discarded. Only an acknowledged COMMIT is success: a ROLLBACK answer to COMMIT is a failure, and a rollback failure never masks the callback's original error. Each connection is released exactly once.
- A failure after the callback has returned is an unknown outcome for the caller. The package never rolls back speculatively or replays the transaction, and it never retries one ([retries](../../../docs/system/durability-and-recovery.md#required-behavior)).
- The migration runner verifies that it is connected as the expected migration role to the expected database on a writable primary, takes an exclusive migration lock (a busy lock is a refusal), refuses an occupied database that has no migration ledger, and enforces [exact history](../../../docs/system/compatibility-and-delivery.md#schema-changes) before and after applying. A failure after schema changes began is an unknown outcome that needs inspection of the durable ledger, never a replay.

### Invariants

- The package declares no domain tables and imports no domain schema. A package owns its own schema declarations and queries; the shared types are derived from the native client so domain packages declare no copies.
- Business authorization, lock order, idempotency and transaction boundaries stay with the consuming domain.
- Diagnostics and logs never carry SQL, connection strings, credentials or raw driver messages.

### Bounds

- **Limit:** each pool, connection attempt, statement and idle transaction is bounded. **Policy:** the values and their variables are in [`src/config.ts`](src/config.ts); they are initial values, not measured capacity. Capacity admission counts every consumer ([performance and capacity](../../../docs/system/performance-and-capacity.md#required-behavior)).
- **Limit:** the connection check has a per-query deadline.

### Not required

- A managed admission queue, transaction framework, retry framework or telemetry: the hosts report the pool from outside.
- Draining admitted work before close: the host stops its own intake first ([API](../../../apps/api/REQUIREMENTS.md#process-lifecycle)).
- Schema registry, generation and migration review: [`tools/db-migrations`](../../../tools/db-migrations/README.md#requirements).

## Package tree and public entrypoints

```text
packages/foundation/db/
  src/
    index.ts              # package root export
    config.ts             # readDatabaseConfig
    database.ts           # createDatabase: { db, checkConnection, close }
    migrations/           # migrate, cli, journal, runner, diagnostics
  migrations/             # historical deployment SQL + meta (immutable)
  test/unit/              # offline suites (config, database, native-transaction, migrations)
  test/fixtures/
```

| Export | Compiled path | Role |
| --- | --- | --- |
| `@offscreen/db` | `dist/src/index.js` | `createDatabase`, `readDatabaseConfig` and the types `Database`, `Db`, `Tx`, `Executor`, `DatabaseConfig` |
| `@offscreen/db/migrate` | `dist/src/migrations/migrate.js` | `applyMigrations(target, folder)` — exact target/role check, advisory lock, journal and ledger validation, public native Drizzle migrator, post-run ledger/schema check |
| `pnpm --filter @offscreen/db migrate` | `dist/src/migrations/cli.js` | Reads env config and applies `migrations/` assets |

## Types

| Type | Meaning |
| --- | --- |
| `Database` | What `createDatabase` returns |
| `Db` | Its native Drizzle client, `Database['db']` |
| `Tx` | The native transaction that `Db.transaction` passes to its callback |
| `Executor` | `Db` or `Tx` |

These are derived from Drizzle's own types, not an abstraction over the database. Domain packages import them from here and declare no copies.

## Runtime

`createDatabase(config, onBackgroundError)` returns exactly `.db` (native Drizzle, logger off), `.checkConnection()` (`SELECT 1` with a 1 s per-query timeout) and an idempotent `.close()` (`pool.end()`). Transactions use the native `db.transaction`, corrected by the pinned Drizzle patch below; there is no wrapper, queue, retry framework or telemetry. This package does not depend on observability; the API and Worker report the pool from outside through `.db.$client` ([pool metrics](../observability/README.md)). The host stops its own intake and awaits admitted work before `close()`. Defaults: pool max 5, connect 2 s, statement 10 s, idle-in-transaction 10 s, idle 30 s (`DB_POOL_MAX`, `DB_CONNECT_TIMEOUT_MS`, `DB_STATEMENT_TIMEOUT_MS`, `DB_IDLE_TRANSACTION_TIMEOUT_MS`); initial values, not measured capacity.

**Migration execution:** [src/migrations/cli.ts](src/migrations/cli.ts) or `applyMigrations` → [src/migrations/migrate.ts](src/migrations/migrate.ts): one dedicated `pg` Client (5 s connect, 60 s statement and idle-in-transaction, 2 s lock), URL allow-list, `session_user`/`current_user`/`current_database()`/not-in-recovery verified against the explicit expected role and database (`DB_MIGRATE_EXPECTED_ROLE`, `DB_MIGRATE_EXPECTED_DATABASE`, `DATABASE_URL` migrator credential), `pg_try_advisory_lock(683291351)` (busy is refusal), exact ledger prefix, refusal of an occupied database without a ledger, the public native `migrate()`, then ledger length, input identity, ordinary-role status and ownership/validity of every relation in `public` and `drizzle` are checked through small native catalog queries (application-specific constraints are proved by the owning schema's tests; the AuthN baseline's are in `test/integration`) before before the client is closed. Any failure after DDL began is unconfirmed: inspect the durable ledger; never replay blindly. Proof: `pnpm test:db` against one disposable PostgreSQL (`DB_TEST_ADMIN_URL`).

## Migration artifacts

| Artifact | Role |
| --- | --- |
| `migrations/meta/_journal.json` | Ordered deployment journal; runner validates applied prefix before and after DDL |
| Applied ledger (`drizzle.__drizzle_migrations`) | Per-database applied history; full journal length required under lock |
| `tools/db-migrations` `meta/*_snapshot.json` | Generator input for `check:schema`; not deployment history |

Historical generator metadata drift was recovered in G1; keep `check:history`/`check:schema` guards and byte-stable historical SQL. Mixed-version and release sequencing proof is NOT RUN.

## Tests

`pnpm --filter @offscreen/db test` runs the offline unit suites (fake clients and migration fixtures only). Live transaction, migration recovery and capacity proof is NOT RUN; the retired destructive integration suite and the managed-admission verification scenarios are not replaced yet.

## Where domain SQL lives

| Need | Owner |
| --- | --- |
| Identity / auth tables | `@offscreen/authn/db` |
| Admin tables | `@offscreen/admin/db` |
| Schema registry / generation | `tools/db-migrations` |

## Deferred improvements (recorded, not in scope)

1. **Direct Drizzle consumer census** — enumerate remaining `database.db` bypass callers and classify migration vs managed-SQL ownership.
2. **Library-specific telemetry `operationName` coupling** — align registered operation names with Library admission paths when that package is next touched.

## Side effects

`build` and `typecheck` do not require PostgreSQL. `migrate` and `test:integration` are destructive to the target database. Read [check and test a change](../../../docs/guides/testing.md) and [verification policy](../../../.agents/rules/verification.md) before running them.
## Drizzle transaction patch

`patches/drizzle-orm@0.45.2.patch` (pnpm `patchedDependencies`, CJS and ESM) corrects only the top-level `NodePgSession.transaction`: a pooled connection is reused only after an acknowledged BEGIN and COMMIT/ROLLBACK with no client error; otherwise it is destroyed. A `ROLLBACK` tag from COMMIT rejects with `TransactionRollbackError`; the callback's original error is never masked. Drizzle 0.45.3/0.45.4 ship an identical `session.cjs` (sha256 `0df62713…`), so there is no stable fix to take instead. `test/unit/native-transaction.test.ts` is the regression guard (injected client; real PostgreSQL behavior NOT RUN). Drop the patch when upstream fixes the seam.
