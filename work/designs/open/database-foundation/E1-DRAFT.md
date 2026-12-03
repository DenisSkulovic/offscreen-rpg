# DB-D01 | E1 working draft: conventional PostgreSQL foundation

**Standing:** Author assessment, iteration 01; not accepted architecture or an implementation packet. Source reviewed at `9d0ef372dd8932da86b7cc40b14de5ba806c38b9`; dossier placement baseline `543fc28a2ed0599c750eda52542091166efdb583` (intervening changes to adjacent designs, not DB source). Local dirty paths unobserved. The current binding [architecture laws](../../../../.agents/rules/architecture-boundaries.md) require native mechanisms first, one owner per concern, package-owned SQL and no speculative abstraction. The [existing DB contract](../../../../docs/technical/platform/database-infrastructure.md) remains authoritative until explicitly reconciled and ratified.

## 1. Owner direction and selected evolution

The previous exploratory application has been demolished. The goal is ordinary PostgreSQL, pg Pool, Drizzle ORM, Drizzle Kit and package-owned tables and queries. Do not repair or replay retired product schemas or retain custom machinery merely for compatibility with discarded architecture. Fresh initialization is the desired E1 use case. Existing data or migration ledger destruction requires independent explicit authorization. Preserve atomicity, concurrent invariants, connection lifetime, credentials, migration ordering/integrity and uncertainty about committed effects. No implementation or live database operations in this assignment.

**E1 target criterion:** One comprehensible database runtime and one native migration path support the selected AuthN/API foundation without duplicate admission or telemetry, with deliberate behavior under overload, database loss, transaction failure and migration contention. Existing financial safeguards cannot disappear silently. Do not expand E1 into domain schema design, a second ORM, generic repositories, distributed transaction frameworks, replicas, PgBouncer, speculative queues, arbitrary data repair or zero-downtime production evolution machinery.

## 2. Observed footprint and findings

Committed tree inventory (decimal KB): DB `src/` 23 files / 78.1 KB; 12 TypeScript test files / 145.7 KB; migration development tooling seven non-test TS/MJS files / 27.2 KB (excludes metadata). DB source groups: connections 26.7 KB, transactions 22.7 KB, migrations 16.5 KB, telemetry 6.5 KB, config/factory/exports 5.8 KB. `connection/admission.ts` alone 18,070 bytes. These are size observations, not proof of bad behavior or a deletion quota.

| Finding | Actual source anchor | Assessment |
| --- | --- | --- |
| Two SQL execution paths | `packages/foundation/db/src/database.ts` `createDatabase`; `apps/api/src/modules/auth/auth.ts` `authOptions` | Raw `drizzle(pool)` bypasses custom admission and managed transaction policy, although it shares the pool. Global admission guarantee is false. Replace parallel machinery. |
| Duplicate admission and leases | `connection/admission.ts`, `connection/managed-client.ts`, `connection/probe.ts` | Custom FIFO, permits, queue timeout, late settlement and drain on top of native pg. Useful scenarios, but choose intake bounds at API/worker and native pool behavior. |
| Custom transaction engine | `transaction/execute.ts`, `attempt.ts`, `errors.ts`, `policy.ts` | Absolute deadlines, retry budget, SQLSTATE mapping, direct `NodePgSession`/`PgDialect`/`NodePgTransaction` construction and commit-tag checks. Native-first, but unknown commit and bad-connection handling are real guarantees. |
| Obsolete telemetry | `telemetry/types.ts` and `runtime.ts` | Foundation names demolished Library operations (`library.seal`, `library.custody`, etc.); custom event vocabulary and aggregation should disappear. |
| Migration internal SDK coupling | `src/migrations/migrate.ts` `drizzleMigrateVerified`; `runner.ts`, `journal.ts`, `applied-ledger.ts` | Dedicated client and lock/checksum prefix protect real invariants; private dialect/session calls and runner abstraction are unnecessary if public migrator plus small wrapper suffices. |
| Duplicate generator tooling | `tools/db-migrations/scripts/{check-history,check-schema,review-change}.mjs` | Sparse historical metadata recovery and lexical risk review are disproportionate to fresh baseline; retain native checks and only justified additional integrity checks. |

Current pin set: `pg 8.23.0`, `drizzle-orm 0.45.2`, `drizzle-kit 0.31.10`. Current SQL is already auth-only: `packages/foundation/db/migrations/0000_initial.sql` plus snapshot and journal, not the pre-demolition product migration stream. `tools/db-migrations/src/registry/auth.ts` imports five tables (`user`, `session`, `account`, `verification`, `rate_limit`) and relations from `@offscreen/identity-persistence/auth`. Other surviving package schema declarations do not automatically belong in the active migration registry.

## 3. Provisional target: runtime

```mermaid
flowchart LR
    A[API: bounded HTTP intake] --> B[AuthN and package operations]
    W[Worker: native activity concurrency] --> D[Package activities when needed]
    B --> AP[One Drizzle and pg Pool per API process]
    D --> WP[One Drizzle and pg Pool per DB-using worker process]
    AP --> DB[(Application PostgreSQL)]
    WP --> DB
    M[Dedicated migration Job and role] --> DB
```

- Preserve `@offscreen/db`, `readDatabaseConfig`, `createDatabase`, native `.db`, `checkConnection`, `close`; names remain provisional. One pool per DB-using process, no per-request pool, no separate AuthN pool. Pool error listener and close custody stay explicit. Shutdown host stops intake and drains real work before closing pool and telemetry. Worker creates no DB resource until its role needs it.
- Remove custom `withClient` admission, queue and workload classes, deadline/retry policy engine, telemetry snapshot and Library event catalog. Use native Pool max, acquisition timeout, idle timeout, release/discard and end; use PostgreSQL statement and idle-in-transaction timeouts, lock timeout where appropriate. Current defaults 5 connections, 5s acquisition, 10s statement and idle-in-transaction, 30s pool idle timeout are starting settings, not measured capacity. Distinguish acquire, statement, transaction, request and shutdown budgets; no assertion of cancellation from timeout alone.
- Native pg queues waiting callers; pool size is not a request concurrency limit. API/ingress owns one finite bound before both ordinary handlers and native auth with real completion custody and immediate overload refusal, not another application queue. Determine precise native/ingress mechanism and limit with API/AUTHN, using overload proof and budget for rollout overlap, dev slots, Temporal, migration/admin/monitoring. Worker uses native activity slots; excess tasks remain upstream. No database-global semaphore, adaptive queue or workload scheduler. Readiness probe must not cause accumulated abandoned work or claim success after drain.
- Use ordinary native Drizzle queries and transaction callbacks, PostgreSQL unique/FK/check constraints, conditional writes, row locks, advisory locks and isolation as the invariant requires. No generic repository or SQL in apps; no hidden transaction context, external provider calls or escaped handles inside replayable transactions. Parameterize user values.

### Transaction safety author candidate

**Iteration 03 refinement:** [SDK seams](SDK-SEAMS.md) records the installed-artifact fault receipt and selected author candidate: one native Drizzle transaction path, narrow exact-version SDK correction via pnpm patch if no compatible stable fix passes the gates. The earlier helper alternative below is not the selected path. Runtime readiness and public migration wrapper remain as refined in SDK-SEAMS. This is not ratification, patch construction or live proof.

Prefer native `db.transaction` for ordinary operations. Retain at most one narrow explicit transaction helper if pinned SDK source/specimens demonstrate it is required to preserve authoritative commit outcomes and resource disposal. Candidate: checked-out pg client, public `drizzle(client)`, explicit begin/commit/rollback and phase-aware cleanup, no direct construction of SDK internals, no global retries. Do not freeze exact helper/type signature until verified. A known rollback differs from uncertain commit; an acknowledged COMMIT must not become timeout solely due to outward deadline. PostgreSQL may acknowledge `ROLLBACK` on attempted COMMIT of an aborted transaction; never report that as success. Discard clients on uncertain/broken transaction state or failed cleanup. On `40001`/`40P01`, only operation-owner bounded retry of the complete SQL-only decision after known abort; no blind replay on network failure, ambiguous commit or provider side effect.

Current real consumers: `packages/commerce/usage/src/persistence/storage.ts` (`createUsageStore`, `policyForKind`, protected session validation, transaction advisory lock, explicit commit-unknown result); `packages/platform/outbox/src/{relay,managed-relay}.ts` (native and managed alternatives); `apps/api/src/bootstrap/database-lifecycle.ts`, API integration tests and current auth. Usage and outbox absent from current migration registry, but surviving source and financial invariants require explicit disposition, not a breaking edit or schema activation. Full import/caller census still open (GitHub code search returned no matches even for known symbols; tree/manifests and concrete paths were inspected).

## 4. Provisional target: migrations

```mermaid
flowchart TD
    S[Package-owned tables] --> K[Static composition and Drizzle Kit generate]
    K --> G[Reviewed version-controlled SQL and native metadata]
    G --> C[Kit check and small history/schema CI guard]
    C --> J[One migration Job or explicitly targeted command]
    J --> P[PostgreSQL and native applied migration ledger]
    P --> A[Deploy compatible application]
```

Preserve existing two workspaces and native Drizzle SQL/snapshot/journal format. Prefer explicit table imports in one `tools/db-migrations/src/schema.ts` (or equivalently small existing registry), one config, native generation/check and a minimal schema-drift/history guard only where demonstrated. Review actual SQL, including lock scope, constraints, destructive statements and rollout compatibility. No push at runtime, no migration at API/worker startup, no automatic down, no separate product migration ledger. Remove sparse historical metadata recovery obligations and lexical SQL classifier where ordinary review and native tooling suffice. Preserve future append-only applied history after baseline selection; reconcile existing `check-history`/`check-schema` obligations through the owner contract rather than silently deleting them.

For execution, favor the public Drizzle node-postgres migrator on a single dedicated `pg.Client` session using DDL credential and explicit target. Minimal wrapper: (1) connect; (2) acquire session advisory lock; (3) compare native applied history to exact expected prefix before DDL; (4) public migrator on same connection; (5) verify complete ledger, close and release lock. The migration lock key `683291351` coordinates with `tools/db-operations` while retained; never acquire on another pool/session. Checksum/prefix and exclusive execution are not assumed from the mere existence of a ledger. Verify pinned SDK behavior, transaction boundaries, malformed journal refusal, file immutability and uncertain interruption before freezing the implementation. No automatic replay of ambiguous outcomes without inspecting durable history. Ordinary transactional migrations only in E1; separate authorization/design for nontransactional DDL.

Regenerate a single clean baseline from final AuthN schema if chosen and authorized; this is a source-history proposal, not a reset command. A database with incompatible applied history refuses; separately authorize any disposable/dev-slot reinitialization and preserve Temporal persistence, unrelated tenants and real user/financial records. Existing release migration Job/CLI path and image closure remain a dependency. Runtime DML-only and migration DDL roles, target authority and connection capacity must be verified, not assumed qualified.

## 5. Proposed physical footprint

```text
packages/foundation/db/
  src/
    index.ts
    config.ts
    database.ts
    transaction.ts       # only if narrow helper is justified
    migrations/
      migrate.ts
      cli.ts
  migrations/            # native SQL and metadata
  test/                  # focused behavioral evidence

tools/db-migrations/
  drizzle.config.ts
  src/schema.ts          # explicit schema imports, provisional path
  scripts/check-schema.mjs  # only necessary additional guard
  package.json
  README.md
```

Delete/consolidate `connection/`, `transaction/`, `telemetry/` and excess `src/migrations/` internals after caller mapping and accepted proof. Keep meaningful test scenarios, not tests of deleted invented APIs. Change actual dependent exports/config/manifest/lockfile/test fixtures, API lifecycle and migration Job/image consumers as needed; docs must reconcile `database-infrastructure.md`, `database-operations.md`, relevant deployment/verification claims and package READMEs. Exact file list is not frozen. Estimated DB production source 10–20 KB (74–87% reduction from 78.1 KB), not a size quota or delivered result. No new workspace.

## 6. Counterpart seams

- API-D01 currently refers to managed operations and readiness deadlines in `RUNTIME.md`; simplify DB dependency and settle common ingress cap, actual completion drain, finite probe behavior and pool shutdown. No SQL or pool in controllers.
- AUTHN-D01 current draft at handoff baseline explicitly needs only native Drizzle and native transactions (`createAuth(db, config)`, `drizzleAdapter(..., transaction:true)`); no dependency on `withClient`, transaction policy or telemetry snapshot. Preserve SDK user/account atomicity, actual concurrency uniqueness and fail-closed database outage behavior. Schema registry cutover and exact auth baseline jointly decided. No second pool, wrapper adapter or additional limiter.
- OBS-D01 current draft disables automatic SQL tracing for E1 because supported source privacy is not yet established. Remove DB-owned telemetry vocabulary/aggregation; use native safe logging/metrics and standard PostgreSQL monitoring. No SQL, parameters, DSN, raw driver errors or dynamic operation labels exported. If safe native pool gauges later warranted, OBS owns instrumentation and privacy, pg owns observable counts; no proprietary subsystem.
- WRK/TMP: one process-owned pool only for roles consuming application SQL; workflows remain deterministic and Temporal persistence separate. Web accesses API only. USG/outbox disposition required before public API removals. Counterpart drafts are evolving proposals, not ratified dependencies; recheck current versions at freeze. Do not edit their dossiers unilaterally.

## 7. Discriminating evidence and next decisions

| Seam | Required evidence before affected freeze/qualification |
| --- | --- |
| Native SDK behavior | Exact installed pg/Drizzle source for pool acquisition/end, failed BEGIN, callback/rollback errors, COMMIT tags, disconnect, escaped handles; focused native or fault specimens with safe owned resources when authorized. |
| Admission/readiness | Concurrent native auth + ordinary request saturation, finite refusal, DB loss/recovery, no late query/resource leak, safe shutdown; bound actual admitted work not socket lifetime alone. |
| Transaction integrity | Atomic rollback, constraint/lock concurrency, no false commit success or false rollback claim on transport loss, no replay, correct discard. Verify Usage/outbox adaptation or explicit inactive disposition. |
| Migration | Empty DB init; existing prefix and altered checksum refusal; concurrent Job refusal under same-session lock; interrupted transactional migration, safe resume/reconciliation, restricted runtime role. |
| Integration | Current source/manifest and active image closure; AuthN transaction option rollback and identity uniqueness, API mapping/drain and OBS source privacy; existing dev-slot/release authority. |

No tests executed or native proof claimed. Upstream documentation consulted for design direction; pinned Drizzle source retrieval via attempted tag URL failed. Next: retrieve exact installed source, decide whether narrow helper is required, validate public migrator gaps and finish source census. Establish selected E1 candidate, actual positive/negative proof plan, self-defense, independent review and owner ratification before construction. Not ready. No new Change selected; `work/QUEUE.md` remains unchanged.

## References

- [pg Pool](https://node-postgres.com/apis/pool), [pool sizing](https://node-postgres.com/guides/pool-sizing), [transactions](https://node-postgres.com/features/transactions)
- [Drizzle transactions](https://orm.drizzle.team/docs/transactions), [migrations](https://orm.drizzle.team/docs/migrations), [Kit config](https://orm.drizzle.team/docs/drizzle-config-file)
- [PostgreSQL client timeout settings](https://www.postgresql.org/docs/current/runtime-config-client.html), [serialization failure handling](https://www.postgresql.org/docs/current/mvcc-serialization-failure-handling.html), [explicit locking](https://www.postgresql.org/docs/current/explicit-locking.html)
- [DB package at source-review SHA](https://github.com/DenisSkulovic/offscreen-rpg/tree/9d0ef372dd8932da86b7cc40b14de5ba806c38b9/packages/foundation/db), [migration tooling](https://github.com/DenisSkulovic/offscreen-rpg/tree/9d0ef372dd8932da86b7cc40b14de5ba806c38b9/tools/db-migrations)
