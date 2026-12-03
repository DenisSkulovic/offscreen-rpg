# DB-D01 | E1: ordinary PostgreSQL foundation

**Standing:** consolidated author candidate, 2026-12-03, `DenisSkulovic/offscreen-rpg` main `0aa41c7a7be6ceb97b8700987a62244f6e4593aa` (committee baseline `40dd4c6d49c17ef2221b31e429077a9dc23fca0f`; nine intervening documentation-only commits). The owner approved the second independent committee's targeted reconciliation directions: native runtime unchanged, explicit development migrations without a session/image digest, repeatable release deployments, stable-first SDK correction, retirement-first consumer closure. Owner ratification on 2026-12-03 accepts §§1–2 only at published `575406d5595f944c624e60ee03d9c1f4ad83d86d`; independent pass 02 remains bound to `40dd4c6d49c17ef2221b31e429077a9dc23fca0f` and supports the unchanged runtime direction. §§3–5 migration/retirement deltas remain author proposals pending targeted independent impact review. The [technical owner](../../../../docs/technical/platform/database-infrastructure.md#ratified-db-d01-native-runtime-target) records the accepted runtime target; existing source obligations remain until coherent cutover. No construction commission or live authority. Local working tree, installed artifacts and live resources unobserved. [SDK evidence](SDK-SEAMS.md), [consumer and writer closure](CONSUMERS.md), [migration and deployment contract](DEPLOYMENT.md).

## 1. Selected runtime (owner-ratified architecture)

One pg Pool per real SQL-consuming process, native Drizzle ORM and Kit, package-owned `db/tables.ts` and business queries/transactions, one application migration stream. API composes the native handle with AuthN; Web has no SQL; Worker has no SQL pool or Deployment until a real selected workload requires one. Temporal server persistence is separate. AuthN is the only selected application schema in E1. No generic repository, managed client leases/queue, transaction policy/error taxonomy, automatic retry framework, telemetry catalog, compatibility adapter for dormant finance or speculative role. No paid dispatch in E1.

```text
packages/foundation/db/
  src/index.ts
  src/config.ts
  src/database.ts
  src/migrations/{journal,migrate,cli}.ts
  migrations/                     # reviewed application history + Kit metadata
  test/                           # focused native behavior and SDK regression
  package.json
  README.md
tools/db-migrations/
  drizzle.config.ts
  src/registry/index.ts           # static package-owned schema imports
  scripts/{check-history,check-schema}.mjs
  package.json
  README.md
patches/                          # exact native dependency correction only if needed
```

Source assessment: current 23 production TS files (~78.1 KB) plus ~145.7 KB tests; target about six production TS files (10–20 KB estimate, not a quota). The actual `src/database.ts:createDatabase` currently instantiates a second managed runtime with `withClient`, managed `.transaction` and `telemetrySnapshot`. Replace that with `createDatabase(config, safeErrorSink)` returning only native `.db` (`drizzle(pool,{logger:false})`), `.checkConnection()` and `.close()`. Root exports `createDatabase`, `readDatabaseConfig`, `Database`, `DatabaseConfig`; retain `./migrate`, compiled journal/migrate/CLI paths for actual callers. Remove managed vocabulary and obsolete native `Transaction` alias after tracked-reference closure. No raw public checkout, generic drain, pool instrumentation catalog, or custom queue. Configuration validates native options and never leaks URLs/SQL/errors. Attach safe idle-pool error sink, coalesce one `pool.end()` promise. Capability owners use parameterized SQL, constraints, native locks/isolation and their own idempotency/reconciliation. Never issue manual transaction-control SQL within native callbacks, swallow failed statements, escape handles, launch unawaited work or perform provider calls inside SQL transactions.

### Native limits and ownership

| Setting | Initial envelope |
| --- | --- |
| API pool max | release 5, dev 2 |
| Native connect/acquire timeout | 2s |
| Server statement / idle-in-transaction timeout | 10s / 10s |
| Idle pool timeout | 30s |
| Read-only probe | `pool.query({text:'SELECT 1',query_timeout:1000})` |
| API readiness | 10s period, 6s timeout, 1 failure |

Use native pg acquisition and one probe-specific read timeout; no detached Promise.race, second timeout layer, separate health pool or global client-side query_timeout. Prove installed option/type support, actual disposal/settlement and recovery; if unsupported, stop affected probe implementation for narrow resolution. Acquisition plus probe nominal 3s, supported outward <=5s; incompatible config fails before use. API owns the actual auth-operation gate (10 initial, immediate overload refusal, no waiting queue) and intake/drain through actual work settlement including disconnect. Close pool after no further work can acquire; forced termination is not clean. API clean drain <=25s is a qualification target; pod grace dev/release 45/30s. API/INFRA own direct internal readiness/live paths; OBS owns safe signals, no SQL/parameter capture. Aggregate connection envelopes in DEPLOYMENT are provisional activation limits, not performance or observed capacity claims.

## 2. Narrow native transaction correction

Owner-run installed CJS specimen at `824b235bd75fe75e852a1ba95e78f468da56d7e1`, pg 8.23.0 / Drizzle 0.45.2: failed BEGIN leaked checkout; rollback failure masked original callback error; uncertain COMMIT attempted rollback and masked original commit error; ROLLBACK command tag falsely resolved. Two controls behaved normally. No live server. AuthN selects `transaction:true`; these defects matter for the first user/account transaction, not just future finance. [SDK-SEAMS §2](SDK-SEAMS.md#2-transactions-fix-the-sdk-seam-not-a-second-transaction-framework) preserves the actual receipt/hash and exact contract. 0.45.3 and 0.45.4 tagged session.ts matched 0.45.2 at the previous same-day check; newer installed distribution regression NOT RUN. No qualifying stable fix has been demonstrated here.

Stable-first: compatible stable upstream actual CJS/ESM distributions passing the focused tests win. Otherwise use the exact `drizzle-orm@0.45.2` native pnpm patch for top-level node-postgres `session.cjs` and `session.js` only. No driver fork, new transaction API, retry loop, experimental major prerelease, changes to other drivers or nested semantics, or disabled AuthN transactions. Acquire once, protect all post-checkout actions in cleanup, discard failed/uncertain BEGIN or broken connection, preserve primary error on rollback failure, recognize acknowledged COMMIT only, reject ROLLBACK tag, discard uncertain commit without speculative rollback/replay, release exactly once. Checked-out error listener is local to this native seam; prove actual emitted disconnect as well as existing zero-listener observation. A directly supplied Client remains caller-owned. Preserve confirmed success, unknown outcomes require reconciliation. Remove patch when compatible upstream fix passes identical tests. If the narrow remedy fails, stop affected SQL activation rather than expand the patch without evidence. INFRA owns install/image closure: exact pinned patch/config and lock available before frozen install in full/pruned contexts; build invalidation covers them; actual API and migration artifact identity verified. No runtime patching.

## 3. Migrations: ordinary generation and explicit execution

[DEPLOYMENT](DEPLOYMENT.md) is the selected interface. Native Kit `generate`/`check`, explicit review of SQL and compatibility, append-only SQL/journal/snapshot history after accepted baseline, one small guard for history, and public Drizzle node-postgres migrator. Current `0000_initial.sql` already contains five AuthN tables and provider/account uniqueness. Preserve exact SQL/snapshot/journal if equivalent to final AUTHN declarations. For differences generate reviewed forward migration(s); a clean source baseline replacement is separate explicit disposable-history authority, never a live reset or implicit ledger adoption. No recovered legacy/sparse compatibility, generic SQL risk scanner, second ledger, startup migration or schema repair engine.

DEV: independent Compose PostgreSQL per worktree, native host watchers and explicit stopped-worktree `pnpm dev:migrate` with actual writer settlement, reviewed stable history and DB native identity/lock/ledger/grant checks. No startup DDL, snapshot, digest, session/image gate, shared CNPG tenant or port-forward in the new active path. [Deployment](DEPLOYMENT.md) owns exact seam.

Release: separately controlled unique-attempt native migration Job with distinct migrator credential, then `helm upgrade --install --wait` on same owned DB. Default stop affected writers for actual DDL; verified complete no-op or proven compatible migration may skip drain; incompatible/uncertain compatibility always requires actual settlement. No automatic DB/Helm rollback. [Deployment](DEPLOYMENT.md) owns exact seam.

## 4. Retire consumers, not their guarantees

[CONSUMERS](CONSUMERS.md) owns the exact declared graph, source evidence, coordinated retirement scope and single-writer boundaries. The owner selected retirement of obsolete Usage, Outbox, Lab Support, Story Persistence, Inference Custody, old identity machinery, guarded Models paid paths and coupled historical proof. Keep only independent provider-free utilities/tests and actual surviving Agents capability; no permissive custody stub or unrestricted provider. TMP owns removal of its entire unused workspace and AGT combined-host caller closure; WRK owns its production probe; DB retirement owns the coupled inference fixture and shared verification manifest once, not duplicate TMP Changes. AUTHN A1 owns the active old identity schema cutover. No dormant table activation or FK rebinding solely to retain dead code. No durable record deletion. Owner-approved direction does not prove no live paid work, outstanding obligations or existing operator history. Preserve future spend controls: reserve before dispatch, single-use authorization, bounded budget, durable identity, idempotent settlement, honest unknown recovery. Hold only the affected retirement if real obligations or actual retained consumers are found.

## 5. Boundaries, order and proof

- **Native runtime architecture** is owner-ratified (2026-12-03): ordinary SDK surface, initial limits, lifecycle, stable-first correction policy. [Committee pass 02](../../committee/foundation-renewal/pass-02.md) supports this scope. It neither requires a finished future product nor approves source construction, breaking legacy imports, patched artifacts or live use. The targeted migration/retirement edits need independent impact review before their promotion. An accepted architecture may be planned independently; landing its incompatible API waits for coherent consumer retirement or actual caller adaptation without reintroducing a framework. No temporary production wrapper.
- **Retirement/source closure:** one coordinated no-spend retirement removes paid capability before/with custody, stale proof, imports/exports/manifests/lock and build/closure gates. Preserve active `identity-persistence/auth` until AUTHN A1. Shared verification manifest/fixtures have one writer; TMP and AUTHN refer to the same closure rather than duplicate it. DB-operations empty registry and migration scanner retirement subject to exact caller/history/protected-state closure. No source deletions now.
- **AuthN A1:** single new schema owner and registry/API/integration-test cutover, native transaction correction, first-login atomicity and concurrent unique provider identity. Final baseline comparison and selected migration/role contracts gate activation. API/INFRA/DEV retain their own paths; no duplicate implementation ownership.

Necessary proof, staged by claim: installed CJS/ESM transaction faults and healthy controls (SDK-SEAMS); native PostgreSQL probe saturation/timeout/recovery, socket eviction, rollback, confirmed/unknown commit/no replay and actual host drain; provider-free AuthN first-login atomicity/uniqueness; exact source and clean build/image closure of retired paid paths and independent retained tests; append-only history tamper/refusal/no-op, native migration lock, role/target isolation, actual clean baseline and N -> N+1 same-DB release with compatible/incompatible handling and uncertain Job refusal; dev explicit migration with native watch, no edit-triggered DDL, isolated worktree database and no digest gate. Prove only on authorized owned disposable targets; no new native, SDK install, CI, Docker/Helm or provider proof performed here. Actual local tracked-reference closure, counterpart owner confirmations and aggregate capacity evidence remain before affected construction/activation. Queue remains none at reviewed SHA. No installation, migration execution, source deletion, reset, deployment or provider operation authorized.
