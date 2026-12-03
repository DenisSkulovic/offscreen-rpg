# PostgreSQL and database execution

Source baseline: `06686dbc667791b76fd0b542a3730759048764f4` (2026-12-03). This is the cross-package database contract after the application reset. It does not choose a new game schema, authorize migration execution, or certify production readiness.

## Ratified DB-D01 native runtime target

Owner accepted the bounded runtime evolution on 2026-12-03, against [published `575406d5`](https://github.com/DenisSkulovic/offscreen-rpg/tree/575406d5595f944c624e60ee03d9c1f4ad83d86d/work/designs/open/database-foundation), following [independent committee pass 02](../../../work/designs/committee/foundation-renewal/pass-02.md) at `40dd4c6d49c17ef2221b31e429077a9dc23fca0f`. This is selected architecture, not implemented or qualified behavior. The remaining sections describe the current implementation and existing migration/consumer obligations until their coherent successor is accepted and joined. Do not remove legacy interfaces while actual consumers still require them.

- One native node-postgres Pool per actual SQL-consuming process; native Drizzle handle, package-owned tables/queries/transactions. `createDatabase(config, safeErrorSink)` returns only `.db`, `.checkConnection()` and `.close()`. No foundation-owned managed admission queue, transaction framework, retries, or telemetry catalog in the target. Web and inactive Worker have no SQL pool. API owns actual request admission and drain before DB close; native pool close is coalesced and idle errors sanitized. Forced termination is not clean settlement.
- Initial test envelope: API pool max 5 release / 2 dev, connection/acquisition 2s, server statement and idle-in-transaction 10s each, pool idle 30s. One read-only `SELECT 1` readiness probe with native per-query 1s read timeout subject to installed option/type support and disposal/recovery proof; no global client-side query timeout or detached race. API readiness budget 6s, DB outward target <=5s. No capacity or performance certification; aggregate and rollout/slot admission remain separate activation gates.
- Use native `db.transaction` with SQL-only callbacks, parameterized statements, constraints, locks and domain-owned idempotency/reconciliation. No manual transaction-control SQL within callbacks, swallowed failed statements, escaped handles, unawaited work or network/provider effects. Native Drizzle transaction correction is stable-first: prefer a compatible stable actual installed artifact passing both module-format regressions; otherwise exact-version `drizzle-orm@0.45.2` pnpm patch limited to top-level node-postgres `session.cjs` and `session.js`. Protect failed BEGIN checkout, discard uncertain/broken connections, preserve primary error on rollback failure, recognize acknowledged COMMIT only, refuse ROLLBACK tag as success, no speculative rollback/replay after ambiguous commit, release exactly once, handle active-client errors. Direct Client is caller-owned. Remove patch when compatible upstream passes the same tests. No new transaction abstraction or weakened AuthN atomicity.
- Evidence: [SDK receipt and acceptance cases](../../../work/designs/open/database-foundation/SDK-SEAMS.md) record four installed unpatched CJS faults and two healthy controls. Newer installed distributions, corrected CJS/ESM, actual PostgreSQL timeout/disposal/transaction recovery, AuthN atomicity, host drain and artifact proof are NOT RUN. No SQL or raw credentials/errors in diagnostics. If selected narrow correction/probe fails, stop affected implementation/activation and resolve the exact defect.

The [DB-D01 dossier](../../../work/designs/open/database-foundation/E1-DRAFT.md) retains the selected runtime detail and provisional migration/retirement contracts. This ratification does not approve their pending deltas, source deletion, construction, dependency installation, live migration, DB reset, deployment or provider operations. Native runtime planning can proceed independently; incompatible source joins require actual consumer closure. Preserve existing durable records, financial custody and role/ledger protections throughout.

## Ownership and dependency law

| Owner | Responsibility |
| --- | --- |
| [Foundation DB](../../../packages/foundation/db/README.md) | Connection, pool, managed SQL execution, transaction errors, migration runner and historical deployment SQL |
| [Identity persistence](../../../packages/platform/identity-persistence/) | Auth and retained terminal credential declarations |
| [Story persistence](../../../packages/domain/story-persistence/) | Retained historical domain declarations, including financial dependencies; not a new game design |
| [Usage](../../../packages/commerce/usage/CONTRACT.md) | Generic inference financial declarations and transactions |
| [Outbox](../../../packages/platform/outbox/) | Generic outbox persistence and delivery |
| [Migration tooling](../../../tools/db-migrations/README.md) | Explicit schema registry, generation, metadata and migration review |
| [PostgreSQL infrastructure](../../../infra/platform/postgres/) | Local CloudNativePG installation, topology and database/role operations |
| [Controlled operations](database-operations.md) | Exceptional reviewed data repair and transformation |

PostgreSQL owns committed relational state. A package owns its schema declarations and authorized queries; a foreign key or shared database does not confer write authority. Use canonical table objects, not duplicated declarations. The generic DB package has no domain schema imports. SQL clients and server-only declarations stay out of browser and deterministic Workflow runtime closures. Keep business authorization, lock order, idempotency and transaction boundaries with the consuming domain. No generic repository per table or implicit transaction framework is required. The former game architecture and its proposed schema are not standing design authority.

## Schema composition and evolution

Preserve all existing SQL migrations, applied journal identities and generator metadata. Removing source is not permission to drop tables, rewrite history, erase user or financial records, or reinterpret existing foreign keys. The explicit migration registry composes server-owned declarations; it is not a runtime dependency of those owners.

The deployed SQL and `meta/_journal.json` live in `packages/foundation/db/migrations`. Generation and snapshot verification are owned by `tools/db-migrations`. Run `check:history` and `check:schema` before relying on generated changes; inspect generated SQL for lock duration, table rewrite, dropped data, constraints, index order and mixed-version compatibility. A custom migration needs corresponding reviewed generator metadata. No automatic schema push or destructive down migration. The existing recovered `0024_snapshot.json` is historical generator provenance, not another applied migration. See the migration README for the pinned Kit full-schema composite-FK/index ordering defect; do not assume fresh generation is safe to execute without inspection.

The generic migration runner acquires its session advisory lock, verifies the applied ledger is an exact prefix of the verified journal, applies the allowed ordered migration and rechecks the full ledger before reporting success. Unknown outcomes require inspection, not blind replay. Keep SQL and ledger transactional where possible; nontransactional DDL requires an explicitly reviewed separate operating path. Preserve the existing migration lock, role and timeout controls. Logs must not disclose SQL, credentials or raw driver messages.

For incompatible schema evolution use expand, compatible rollout, bounded resumable backfill, validation, then contract only after old consumers are retired. Backfills need explicit authorization, stable progress keys, idempotency and lock/time/row bounds. No release activation is implied by successful generation or source checks.

## Database runtime

`createDatabase` returns the native Drizzle `.db` client over one lazy `pg` Pool, a bounded `checkConnection()` (`SELECT 1`, 1 s per-query timeout) and an idempotent `close()`. There is no managed queue, `withClient` or transaction wrapper. Composition roots own pool lifetime; the host stops intake and awaits admitted work before closing. No pool per request.

| Setting | Default |
| --- | --- |
| `DB_POOL_MAX` | 5 |
| `DB_CONNECT_TIMEOUT_MS` | 2000 ms |
| `DB_STATEMENT_TIMEOUT_MS` | 10000 ms |
| `DB_IDLE_TRANSACTION_TIMEOUT_MS` | 10000 ms |
| Idle pool connection timeout | 30000 ms |

These are per-pool defaults, not capacity estimates. Include all application pools, Temporal stores, independent SQL sessions, migrations, reconnect and rollout overlap when admitting capacity. Never log DSNs or secret configuration values.

## Transaction execution and errors

Use the native `db.transaction` with a short SQL-only callback; the repository's pinned Drizzle patch makes cleanup and commit acknowledgement correct (see the DB package README). Never run network, provider, object-store, payment, email or Temporal effects inside the callback; keep locks short and rely on PostgreSQL isolation, constraints and row or advisory locks. There is no automatic retry: a caller that retries must do so for the complete operation after a confirmed `40001`/`40P01` abort with stable idempotency identity. Treat any failure after a successful callback as unknown outcome and reconcile by durable operation identity; never replay blindly.

## Local CNPG topology

The shared local CNPG platform remains a legitimate engineering capability. Its source is under `infra/platform/postgres/`; operating procedures are in [Kubernetes PostgreSQL](../../runbooks/kubernetes-postgres.md). Existing dev/release baseline names are `dev-pg` and `lab-pg`. The selected source baseline is `max_connections=100` for both profiles; occupied runtime configuration can differ. This is not a workload capacity or HA certification.

Ordinary ensure creates absent exact pinned resources or reuses compatible resources without implicitly changing the instance count. Refuse partial/unreadable or incompatible operator/cluster identities. No adoption, overwrite, forced conflicts, repair-by-deletion or blind retry of unknown writes. Preserve exact ownership, pinned manifests/default comparison, primary/RW readiness and writable SQL checks. Cooperating installers use bounded exclusive lock custody; owner maintenance excludes other mutation paths. No general repair executor.

Explicit topology operations retain their existing contract:

```text
pnpm infra:postgres <plan|ensure|status> --env dev|release --cluster NAME --instances N
  [--owner RUN_ID] [--confirm-context CONTEXT] [--allow-scale-down] [--json]
```

`plan` and `status` are read-only. `ensure` requires exact profile context confirmation and ownership, not a substitute for RBAC. Shared baseline resizing is owner-only maintenance; named experiments require their explicit owner and isolated namespace. Compare-and-swap only `spec.instances` on healthy owned targets, with UID/resourceVersion checks; require explicit scale-down permission. Preserve 4096 MiB workstation headroom plus incremental configured memory, and refuse unreadable/insufficient capacity. Readiness requires convergence, healthy primary and observed desired/ready instances. Standby PVC retention is not guaranteed on scale-down. No implicit experiment deletion, data redistribution, sharding, zero-loss or backup/restore claim.

## Development CNPG monitoring access

The selected dev-only exception permits only CONNECT without grant option to the verified non-superuser `cnpg_metrics_exporter` with `pg_monitor`, on exact owned monitored databases. Verify actual database/role OIDs, exploded ACLs, grantor/grant-option and effective membership/assumption paths. No PUBLIC restoration, elevation, schema/table grants, release mutation or unapproved store access. The role has system-statistics visibility, not tenant-isolated metadata. Preserve owner-only predecessor semantics, existing application/Temporal CONNECT isolation, and refuse unsafe identity. Fresh provisioning may add this narrow grant; occupied repair requires explicit owner maintenance, exact custody, transaction, readback and unknown-outcome refusal. Ordinary observability ensure must never grant. The existing repair path is `infra/platform/postgres/monitoring-access.mjs`; follow its current command admission and the operational runbook, not an improvised grant. Retain the selected 45s transaction/20s statement/5s lock and 60s subprocess budgets for the occupied repair path.

## Verification and release gates

Offline DB package tests use injected dependencies. Real PostgreSQL integration tests are destructive disposable fixtures and must never target a tenant. Native proof of contention, rollback, isolation, migration ledger and ambiguous commit behavior is separate from source tests. Use owned targets and distinct ports/identities. No provider or protected deployment is authorized here.

Historical evidence is revision-bound:

- G1 generator recovery at [`ca70eeb6`](https://github.com/DenisSkulovic/offscreen-rpg/commit/ca70eeb6fc3062efbea6f7a55b84cb26ed020d94): equivalent 1318-record catalogs, normalized dumps, additive migration and 20/20 guard tests; not full upgrade certification.
- Local CNPG foundation closure reported 220/220 source tests at `2b676cb` and isolated dev/release reuse. Comprehensive contention, parent-death, creation-collision and guard failure qualification remains unestablished. PG01 occupied dev monitoring correction reported 25/25 effective CONNECT predicates and collector recovery; distinct/fresh and release scope not implied.
- Database Foundation bounded owner closure at `fddd6f5e166e9437a266e54f0fa71878a292270b` (2026-12-02) did not waive DBF-H03/G2.

**DBF-H03 / G2 is a High release-security obligation.** Do not activate a separated release or expose real customer data through an unqualified legacy owner credential route. Before activation prove actual migration-only and runtime-only identities, effective ACL/membership/PUBLIC negatives, protected ledger, unrelated/Temporal store isolation, runtime DML and future-object grants, exact role/Secret identity/authentication, migration readback and capacity admission. No owner URI in runtime or credential fallback. Require fresh and seeded predecessor proof. Occupied conversion requires separately authorized maintenance, old-consumer quiescence, supported password rotation and rejection of old credentials, exact identity-fenced removal of projections, preserved rows/ledger/ownership, resumable phase evidence and admission before restoring service. Stop on unknown state; no volume reset or blind retry. Refresh actual topology, role limits and safe capacity before choosing sizes; earlier proposals are not accepted sizing. Trusted local work still needs actual tenant/actor isolation and affected transactional proof.

Mixed-version/interrupt/backfill and nontransactional DDL proof, capacity/maintenance health, backup/restore, topology/HA and broader transaction recovery remain separate unresolved gates. Do not resume retired work automatically. [Verification](verification-programmes.md) routes maintained machinery. The [pre-reset database contract](https://github.com/DenisSkulovic/offscreen-rpg/blob/06686dbc667791b76fd0b542a3730759048764f4/docs/technical/platform/database-infrastructure.md) retains exact historical evidence and residual detail; it is not authority for resurrecting retired domain designs.
