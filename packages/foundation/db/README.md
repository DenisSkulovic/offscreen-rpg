# `@offscreen/db` — connection, runtime, and historical migrations

Generic PostgreSQL connection configuration, bounded admission, managed `withClient` / `transaction` execution, redacted telemetry helpers, controlled migration running, and the ordered SQL assets under [migrations/](migrations). This package does **not** declare domain business tables. For durable-record semantics start with [data and consistency](../../docs/technical/platform/data-and-persistence.md); for managed execution contracts see [database infrastructure](../../docs/technical/platform/database-infrastructure.md) (active owner). Retired monolithic `packages/db` paths in old docs are not live layout — use `packages/foundation/db`.

## Package tree and public entrypoints

```text
packages/foundation/db/
  src/
    index.ts              # package root export
    config.ts             # readDatabaseConfig
    database.ts           # createDatabase, withClient, transaction
    connection/           # admission, managed client, probe
    transaction/          # execute, attempt, errors, policy, concurrency
    migrations/           # migrate, cli, journal, runner, diagnostics
    telemetry/
  migrations/             # historical deployment SQL + meta (immutable)
  test/
    unit/                 # 10 offline suites
    integration/          # 4 PostgreSQL suites (destructive)
    typecheck/            # transaction vocabulary (tsc only)
    fixtures/
```

| Export | Compiled path | Role |
| --- | --- | --- |
| `@offscreen/db` | `dist/src/index.js` | `createDatabase`, `readDatabaseConfig`, transaction types/errors, telemetry factory, concurrency helpers |
| `@offscreen/db/migrate` | `dist/src/migrations/migrate.js` | `applyMigrations` — session advisory lock, journal validation, post-DDL ledger assert |
| `pnpm --filter @offscreen/db migrate` | `dist/src/migrations/cli.js` | Reads env config and applies `migrations/` assets |

| Surface | Admission? |
| --- | --- |
| `createDatabase(...).db` | **No** — untyped Drizzle on the shared pool; bypasses managed admission (legacy or direct SQL) |
| `withClient` / `transaction` | **Yes** — bounded queue, deadlines, policy-driven retries via [connection/managed-client.ts](src/connection/managed-client.ts) and [transaction/execute.ts](src/transaction/execute.ts) |

## Execution paths

**Managed connection:** `createDatabase` → `createManagedClientRuntime` → [connection/admission.ts](src/connection/admission.ts) (FIFO queue, permit ownership, late connect settlement) → pool checkout → caller callback → release and drain.

**Managed transaction:** `database.transaction` → [transaction/execute.ts](src/transaction/execute.ts) (absolute deadline, attempt budget, retry decision) → `withTransactionClient` (`settled-transaction` completion policy) → [transaction/attempt.ts](src/transaction/attempt.ts) (BEGIN, session timeouts, callback, COMMIT uncertainty handling, rollback).

**Migration execution:** [src/migrations/cli.ts](src/migrations/cli.ts) or `applyMigrations` → [src/migrations/migrate.ts](src/migrations/migrate.ts) → [src/migrations/runner.ts](src/migrations/runner.ts) (lock, pre/post ledger validation, verified Drizzle migrate, cleanup). **Migration generation** (schema diff, snapshots, registry) lives in `tools/db-migrations` — not in this package.

## Migration artifacts

| Artifact | Role |
| --- | --- |
| `migrations/meta/_journal.json` | Ordered deployment journal; runner validates applied prefix before and after DDL |
| Applied ledger (`drizzle.__drizzle_migrations`) | Per-database applied history; full journal length required under lock |
| `tools/db-migrations` `meta/*_snapshot.json` | Generator input for `check:schema`; not deployment history |

Historical generator metadata drift was recovered in G1; keep `check:history`/`check:schema` guards and byte-stable historical SQL. [DBOPS01](../../work/changes/backlog/platform-operations/2026-11-22--dbops01-safe-schema-migrations-and-release-compatibility/CHANGE.md) retains mixed-version and release sequencing proof.

## Tests

| Script | Permission |
| --- | --- |
| `pnpm --filter @offscreen/db test` | Offline unit suites under `test/unit/`; fake pool and migration fixtures only |
| `pnpm --filter @offscreen/db test:integration` | **Destructive** — disposable `offscreen_db_test`; never point at a real tenant |

`test/typecheck/transaction-vocabulary.typecheck.ts` is compiled with `tsc` to guard policy/telemetry vocabularies; it is not part of `node --test`.

Deferred live transaction, migration recovery, and replicated-topology proof: **[VER04](../../work/changes/backlog/platform-operations/2026-11-25--ver04-db-transaction-migration-recovery-programme/CHANGE.md)**, **[VER05](../../work/changes/backlog/platform-operations/2026-11-25--ver05-db-replicated-topology-programme/CHANGE.md)**.

## Where domain SQL lives

| Need | Owner |
| --- | --- |
| Identity / auth tables | `@offscreen/identity-persistence` |
| Story Engine durable schema | `@offscreen/story-persistence` |
| Admin / lab tables | `@offscreen/admin/persistence` |
| Outbox delivery | `@offscreen/outbox` |
| Schema registry / generation | `tools/db-migrations` |

Table-to-module mapping: [Story Engine SQL ownership](../story-engine/SQL-OWNERSHIP.md). [Canonical files](../../docs/technical/storyteller/context-and-memory.md) describes a **future** file-ownership target; do not infer live migration state from it alone.

## Deferred improvements (recorded, not in scope)

1. **Direct Drizzle consumer census** — enumerate remaining `database.db` bypass callers and classify migration vs managed-SQL ownership.
2. **Library-specific telemetry `operationName` coupling** — align registered operation names with Library admission paths when that package is next touched.

## Side effects

`build` and `typecheck` do not require PostgreSQL. `migrate` and `test:integration` are destructive to the target database. Read [local development](../../docs/runbooks/local-development.md) and [verification policy](../../.agents/rules/verification.md) before running them.
## Drizzle transaction patch

`patches/drizzle-orm@0.45.2.patch` (pnpm `patchedDependencies`, CJS and ESM) corrects only the top-level `NodePgSession.transaction`: a pooled connection is reused only after an acknowledged BEGIN and COMMIT/ROLLBACK with no client error; otherwise it is destroyed. A `ROLLBACK` tag from COMMIT rejects with `TransactionRollbackError`; the callback's original error is never masked. Drizzle 0.45.3/0.45.4 ship an identical `session.cjs` (sha256 `0df62713…`), so there is no stable fix to take instead. `test/unit/native-transaction.test.ts` is the regression guard (injected client; real PostgreSQL behavior NOT RUN). Drop the patch when upstream fixes the seam.
