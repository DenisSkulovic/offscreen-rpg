# Verification programmes

Verify the behavior that actually exists or is deliberately selected for adoption. A programme is an explicit, repeatable check of a bounded subject with a discriminating oracle. It is not a second application or a mandate to restore retired game fixtures.

## Entry points and ownership

| Need | Entry / owner |
| --- | --- |
| Source build, types, unit checks | Subject package or application scripts |
| Infrastructure diagnostic | `pnpm infra:verify --suite diagnostic`; [capability catalogue](../../../infra/verification/CAPABILITIES.md) |
| Package and app programme | `pnpm verify`; `tools/verification/runner/` and its explicit suite registry |
| Worker native process / Kubernetes probe | [Worker README](../../../apps/worker/README.md) and its explicit qualification routes |
| Native service lifecycle | Corresponding infrastructure owner and runbook |

`tools/verification/` is private tooling, not a production dependency. Its runner, resources and registered suites own orchestration, not business semantics. Inspect the current registry/CLI and scenario definitions before planning. A registered but obsolete scenario is not proof of an existing product. Unimplemented subjects must not return empty success. Use existing subject-local tests and public interfaces rather than building a general game-test framework or another runner.

## Execution, safety, evidence

- Source, fixture and live evidence are distinct. A fake or compiled-source test does not establish a native connection, a real paid request, a deployed application or production readiness. Historical results retain exact source and resource scope.
- Choose an explicit subject, profile, dependencies, bounded time and resource plan. Reject unknown IDs, dependency cycles and unsupported combinations. Execute scarce-resource sections sequentially; do not start unused services. A source-only profile needs no native resources. Independent checks can continue after a failure; dependents are blocked.
- Live resource creation, fault injection, schema application, paid calls and protected mutations require separate applicable permission. Ordinary automated checks are provider-free. Verify target identity and available resources first; no fallback to shared dev DB, release services, real tenants or default Temporal namespace.
- Use run-owned resources with exact immutable identity (container ID/owner label, Kubernetes UID, process ID/start ticks as appropriate), bounded commands and cleanup in reverse order. Stop on unknown mutation outcome; do not auto-adopt or delete stale/foreign resources. No broad Docker prune, shared database reset or namespace deletion. A failed cleanup fails the run; an interrupted run remains incomplete.
- Record source revision/dirty state, command, scope, scenario IDs, tier, expected/observed outcome, durations, actual topology, and cleanup. PASS, FAIL, BLOCKED, NOT-RUN and TIMEOUT are different. No PASS from empty results, mere command exit, or omitted cases. A timeout is not proof that underlying work stopped. Use private bounded receipts and redact secrets, SQL parameters, credentials and payloads; do not commit raw reports. The infrastructure diagnostic can contain error excerpts: inspect before sharing.
- The detailed runner manifest and actual scenario IDs are owned by executable source, not a duplicated markdown registry. Retain bounded subprocesses, signal handling, atomic report updates and ownership checks. See [verification policy](../../../.agents/rules/verification.md).

## Database and cache verification

Separate database infrastructure from `@offscreen/db` runtime behavior. The managed-runtime DB verification suite was retired (DB-D01, 2026-12-03); DB behavior is proved by ordinary package integration tests against one disposable PostgreSQL (`DB_TEST_ADMIN_URL`); historical receipts below remain evidence of the retired runtime. Installation, storage, failover and replication are infrastructure claims; transactions, admission, migration and error semantics are package claims. The database release-security gate remains in [database infrastructure](database-infrastructure.md). Cache is proved by ordinary package tests (`pnpm exec turbo run test --filter=@offscreen/cache`, no Redis) and the explicit, owner-authorized `test:integration` against a disposable loopback Redis; the retired CA-* verification suite and distributed harness are historical only. Real Redis and consumer proof are NOT RUN unless a receipt exists.

Keep the residual predicates for retained foundations:

| Area | Proof required before relying on behavior |
| --- | --- |
| DB runtime | Native pool readiness timeout, idempotent disposal and unreachable-target refusal: ordinary package integration tests (`pnpm test:db`), not a verification-runner suite |
| Transactions | Actual rollback, isolation, lock exclusion, deadlock/serialization retry only after confirmed rollback, read-only/lock-timeout, idempotency |
| Unknown commit | Independently observed durable rows after actual wire-level lost COMMIT response; no blind callback retry |
| Migration | Historical prefix/hash refusal, exact applied journal, lock exclusion, failed migration recovery, compatible rollout, backfill interruption/restart |
| Replication | Owned isolated clusters, actual primary/standby health, WAL replay barrier and failover observation; no zero-loss claim from async replication |
| Cache | Real Redis outage/reconnect/eviction and late command settlement; origin bounds, key isolation, observed revision, unchanged absolute expiry, optional-cache bypass without authority change |

Bounded Database Foundation E1 acceptance on 2026-12-02 recorded native component `746115b614e017df76490c5bfe47fbf5a4c0e118`, run `9f90934c0e1dd066`, 19/19 TAP (18 subtests), cleanup PASS; G1 `ca70eeb6fc3062efbea6f7a55b84cb26ed020d94` technically PASS. This does not close the whole VER03/04/05 catalogue. Actual active-backend termination/restart (DB-R02/R03) and wire-level lost COMMIT completion (DB-R04) remain unestablished as such. A real-COMMIT-then-injected-error test does not close the latter. Release security, mixed-version deployment, operational capacity, restore and HA remain separate obligations; use the exact prior receipt and scenario definitions when selecting later proof. Retired campaign-specific scenarios require a new consumer decision, not an automatic rerun.

## Disposable PostgreSQL resource safety

The existing Docker adapter supports bounded single/constrained profiles using the pinned PostgreSQL 17.11 image; verify actual resolved image identity, never claim CNPG server parity. Default single and constrained profiles historically select 100/20 max connections, 768/384 MiB memory, 1/0.5 CPU and 256 MiB tmpfs data. Confirm current source settings before use. Dedicated containers, loopback-only dynamic publication and ownership-fenced faults/cleanup are mandatory. No fallback to shared PostgreSQL. Replicated CNPG resource proof requires a separately selected isolated run-owned namespace and explicit topology; do not mutate `dev-pg` or `lab-pg`. Do not invent a replicated adapter if the current registry does not implement one.

### Docker Desktop on WSL: disk-capacity admission (VER02-R01)

The PostgreSQL planner (`tools/verification/resources/postgres/docker-plan.mjs`) retains the 2 GiB free disk threshold, pinned-image, memory and verified local Unix endpoint checks. Native Linux measures the daemon root filesystem. Positively identified Docker Desktop on WSL must instead verify the actual running docker-desktop distribution, daemon identity and daemon process-root filesystem; Ubuntu/Windows free space is not a substitute. Keep the fixed read-only command, bounded timeouts, strict safe path and response validation, no automatic distro start, and fail closed on insufficient/unverified disk or mismatched engine. Capacity is point-in-time, not a reservation.

Use the native Linux Docker CLI on WSL, not an `npipe` Windows wrapper. The 2026-12-02 real read-only plan worked with an explicit bounded command adapter and process-local PATH. The generic resource factory and database suite were then missing that adapter and refused; do not assert this is fixed without inspecting the actual caller. Redis has its own planner; do not infer it uses this reader.

### PostgreSQL owner port lifecycle (VER02-R02)

Distinguish requested publication from allocated port. Created/exited container: exact `5432/tcp`, literal loopback `127.0.0.1`, dynamic host port, no other mappings or host networking; allocated port may be absent. Running: additionally require one actual loopback binding with valid port. Verify before and after start, create no SQL client before running-state admission, and retain exact acknowledged ID on partial failure for cleanup. Restart checks identity and unchanged host/port, refuses change. Never delete by guessed name.

2026-12-02 bounded real Docker round trip observed correct created/running publication, non-superuser runtime authentication, 3/3 client closure and exact-ID removal with positive absence checks. Dynamic-port restart was not exercised. The generic absence helper historically accepted any failed inspect as absent; preserve stricter independent absence checks where required. Do not promote inability to inspect to verified deletion.

## AI, commerce and application verification

Keep ordinary tests provider-free. Agent replay, static tool admission, cancellation and physical dispatch counts are separate from model/usage accounting. Model and Usage qualification must discriminate exact Run/Activity binding, atomic budget reservation, one-use dispatch, settlement before result, uncertain transport, legacy liability and protected SQL role isolation. No funded activation or new credential grant by passing offline or synthetic fixtures. See [agents](agent-core.md), [inference](inference.md) and [spending](spending-and-entitlements.md).

Web/API currently need authentication and identity checks, cookie/owner isolation, sanitized outage behavior and profile/route admission proof. Worker has explicit native process and isolated Kubernetes probe proof; do not infer actual domain workflows, full cluster activation, paid provider use, hard node loss or server failover. Deployment remains transitional. Later domain suites should be chosen from actual requirements, not revived from the old campaign matrices.

## Authorization and eligibility integration obligations

AUTHZ-D01 source-free E1 and ENT-D01 pure E1 owner-ratified 2026-12-04; independent design defense is not behavior or integration proof. [AUTHZ contract](security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1), [ENT contract](../../../packages/commerce/entitlements/CONTRACT.md#selected-pure-account-eligibility-ent-d01-e1). Pure ENT construction requires strict positive/negative fixture, existing legacy tests, cold build and export proof at its Change. Native/funded proof NOT RUN; no real consumer activation.

| Owner / gate | Discriminating evidence before affected integration |
| --- | --- |
| Domain / G-AUTHZ-01, AUTHZ-M01 | Actual unique beneficiary/payer association, scoped read/list/aggregate/nested and mount access, private Workbench, current effect/publication, expected revisions, duplicate/unknown commit. Foreign or absent scope indistinguishable; mount without independent source denies; revocation between read and delayed disclosure/effect blocks new exposure; already lawful bytes not recalled. |
| Domain + ENT/Usage / G-AUTHZ-02, AUTHZ-M02 | Native two-connection writer/T2 ordering, absent-child and first association insertion under actual stable parent, deterministic roots, fresh post-wait DB time, lock timeout/rollback/deadlock, unrelated domain writer without finance lock. Actual normal bootstrap roles/default/inherited grants, narrow lock/read rights, no unauthorized DML/role escalation; no detached authorization. Revocation-first zero fake sends, T2-first at most one, lost ACK zero permits; same-transaction and one-use wire binding. |
| ENT + Usage + actual quota owners / G-AUTHZ-03, G-ENT-01/02, ENT-M02 | Historical whole-task all-applicable quantitative reservation equivalence (not just per-dispatch projections), exact units, scope/rule/window selectors, revisions/tombstones, E=A+U+P, outstanding/unknown/overrun and old history, no reset or double counts. Actual shared nonmoney atomic admission and counted writers including unpaid jobs, exact replay, no phantom headroom; original settlement after permission loss. Track/deployed writer census and exclusive cutover before legacy export/state retirement. Unsupported facts disable admission. |
| AI/Usage/LLM/ENT/Domain/DB/Worker / G-AUTHZ-04, C01/H01/H02 | Existing exact-wire/price/privacy/receipt/role/legacy exclusivity and explicitly authorized funded gate, actual durable native identity/alias/replay/abort/custody, no duplicate effect, result closure and current publication. Preserve one deliberate development attempt/reconcile rule, existing native AuthN DB role/browser-incarnation and other qualification obligations. Do not claim fixture PASS as integrated authority or grant spend. |

Use actual consumer schemas, approved resources and existing test conventions; no new harness or activation in pure E1. AUTHZ-L01 provenance and original committee evidence retained; refresh counterpart source at integration.

## Foundation batch closure obligations (2026-12-04)

The nine-Design foundation batch (DB, OBS, AUTHN, API, WEB, DEV, INFRA, WRK, TMP) is source-integrated at `c2ba99442c0bff7461635fa89c694f10bfb2f6a3` and owner-accepted as the pre-POC baseline. It is **not** operationally qualified. Outstanding, owned here:

- **AuthN source correction:** `packages/platform/authn/src/auth.ts` does not configure the selected Better Auth `transaction: true`. Fix before any external activation.
- **AuthN outstanding:** Better Auth stays at 1.7.5 (upgrade to 1.7.29, provider deadline and `onAPIError.throw` open); native transaction, authoritative revocation, provider settlement and real OAuth proof NOT RUN. External activation must not be certified until these hold.
- **Native proof NOT RUN for the final integrated baseline:** Docker image build, Compose, PostgreSQL, Kind/CNPG, migration Job, Helm install, browser, DB-backed tests and repeatable N→N+1 release.
- **Known offline failures (baseline-equal):** about 90 stale `tools/dev-environments` tests; two INF-MOVE-MAP atlas tests in `infra-layout.test.mjs` (missing `work/undertakings` path); one object-storage case in `check-lab-manifests.test.mjs`.
- **Later retirement (coordinate with MONO-D01):** legacy `web-e1-artifact-{fixture,qualification}` files, `tools/dev-environments` and legacy Tilt/stack paths, `infra/images/{development,distribution}` and release-acceptance remnants. Legacy cluster, image and data disposition is a separate owner decision; nothing was deleted.
- **Development limit (current E1 source):** the dev API port is fixed at 3001 by WEB A1, so two checkouts cannot run their APIs concurrently. Ratified DEV-D01 E2 owns the correction; no new native proof implied.
- **Documentation (coordinate with WIKI-D01):** `local-development.md` and Temporal/worker pages that still describe retired machinery need reconciliation.

## Foundation Wave II closure obligations (2026-12-04)

OBJ-D01, CACHE-D01, AI-D01 (offline E1), DOC-D01 and WIKI-D01 are constructed on `main`; MONO A1/A2/B1 are constructed. Source and offline results are not native, funded or deployed proof. Outstanding, owned here:

- **Native object storage (OBJ G02–G04, DOC-H02):** real S3-compatible conditional-write race, missing-vs-unavailable, bounded-body settlement, persistence and recovery proof for `@offscreen/object-storage` is NOT RUN. Optional Compose/Kind realization and legacy retirement remain held. The offline `LocalObjectStorage` fixture is testing-only.
- **Native Redis (CACHE):** real Redis, ACL/TLS, outage and reconnect behavior of `@offscreen/cache` is NOT RUN (`test/integration/redis.test.ts` needs `CACHE_TEST_REDIS_URL`). No consumer is activated; old cache semantics were removed with the package.
- **AI/LLM (AI-D01):** the offline OpenRouter adapter suite is the predecessor of later AI/LLM work, not a production runtime. C01 (funded dispatch guards, reserve/settlement, ZDR policy), H01 (retained Models/Agents/developer source, financial recovery) and H02 (Temporal plugin/Worker rollout) stay with the AI, Usage, Entitlements and Worker owners; no provider call was made.
- **Library/content adoption (DOC):** legacy v5-shaped SHA-256 IDs stay opaque; BOM-preserving or labeled-normalized ingress; anchor reachability for retention/erasure/restore; no GC.
- **CI (MONO-D01-01):** the isolated PostgreSQL `database` and `identity` jobs are NOT RUN until separately authorized; the service port is a host publication on a job-local runner, not proof of loopback-only binding.
- **MONO B2 (shipped by [MONO-D01-04](../../../work/changes/archive/2026-12/other/2026-12-06--mono-d01-04-tasks/CHANGE.md)):** every `tsc` build removes its own `dist/`; compiled tests are emitted to a cleaned package-owned `build/` and `tools/api-integration` runs its `.ts` tests natively, so no test script executes a deleted or renamed test. Compiled-test `test` tasks depend on their own `build`; Web, Authn Web, Design System and API Integration tests depend on `^build` only; `@offscreen/web#typecheck` runs after `@offscreen/web#build` because both write `.next`, and both Web tasks are uncached. C/D stay outside.
- **Inherited issues (owners):** `pnpm audit` totals (9 critical, 18 high) and the module-graph `@offscreen/web → @offscreen/authn → drizzle-orm` failure with about 87 unresolved-relative warnings (MONO); `.mjs` test lint `no-undef` errors (MONO lint cleanup); broken wiki links and dead-end pages (WIKI).

## DEV-D01 E2 qualification obligations (2026-12-04)

Owner-ratified [E2](developer-environments.md#ratified-dev-d01-e2-development-target-2026-12-04), [independent pass 02](../../../work/designs/open/development-platform-services/committee/pass-02.md). Source-level H01–H03 resolved; M01–M03 remain assigned. No native/pinned runtime proof or consumer release implied. DEV owns the following, with CACHE/OBJ/AUTHN/MONO counterpart owners where specified:

- **A host readiness:** pinned mechanism and caller evidence before independent readiness. [G01 receipt](../../../work/designs/open/development-platform-services/specimens/G01-HOST-RECEIPT.md): owner-executed at `ef7676870571556ce9c49c278e62f4a16dfc925b`, Node 24.19.0/Next 16.3.5/Nest 12.0.3/tsc-watch 7.2.1/OpenSSL 3.0.13; seven synthetic rewrite/SSR transport scenarios PASS, exclusive trust and zero forwarded foreign credentials, actual watcher replacement. R1 Compose/context format observed, context custody unresolved; R3 no Docker. Planner caller disposition recorded; independent readiness pending. Actual Offscreen standalone/bind/DB/credential admission, AuthN and production regression are downstream source/joint proof, not this mechanism specimen; native two-checkout and all historical gates NOT RUN. No live authority.
- **B Redis:** installed selected image and Compose model isolation, authenticated ACL/health/reconnect/eviction and disposable-data proof, independent namespace and exact current CACHE settings. G2/G3/G4/G5 remain distinct. No speculative setting rename or activation.
- **C S3:** installed pinned image and actual Desktop WSL2 perimeter feasibility before commission; no extra listener bypass from Windows/WSL/foreign networks, static IAM positive/negative, bounded conditional write/read, one-shot fresh-volume/receipt failure and uncertainty, no implicit replacement, restart and persistence. OBJ agreement on operator script placement; OBJ G02–G04 and DOC H02 remain separate. No ordinary bucket bootstrap until separately authorized native acceptance; no legacy migration/deletion.
- **D Temporal:** native CLI/entrypoint/namespace, health and persistent SQLite restart/history, test-only recovery fixture only under separate authority; no runtime Worker, AI H02 or funded workload activation. Preserve distinct Kind/Helm production-oriented persistence.
- **E consumer bindings:** held for actual CACHE/OBJ contracts and separately authorized adoption, explicit credentials/no ambient fallback and existing OBJ runtime retry/client custody. Preserve AI/LLM/USG provider/spend admission. M01 common literal grammar/role checks and selected-service stop independence (DEV); M02 binding economy (CACHE/OBJ with DEV); M03 actual resource, disk/history, eviction/recovery headroom and two-checkout measurement (DEV).
- Existing E1 role/DDL/history/unknown-COMMIT, native two-checkout, legacy recovery, AUTHN and deployment gates remain open. No live operations, native qualification or deployment by owner design ratification. Failed indispensable proof returns to designer; do not weaken safety or silently substitute tooling.

## GRAF-D01 D1 qualification obligations (2026-12-07)

[Owner-ratified D1](observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07), exact `8c8a79de157816c132053db1fb908073cb5a76cf`, [independent pass 02](../../../work/designs/open/grafana-observability/committee/pass-02.md). **All joint gates NOT RUN.** Component S1–S9 evidence is revision-specific; S7 incomplete/STOP and changed Prometheus auth/config/mount/recovery/projection are not PASS. [Group proof owner](../../../work/changes/open/grafana-observability/README.md) retains these obligations through source joins.

- **D1-G1 OBS/GRAF + API/Web/DEV:** actual API watcher and Next launch, exact clean optional child/final six-key role, malformed/partial/duplicate/extra/nonzero/timeout nonfatal, missing/off/down and wrong CA/peer/client including system-trusted wrong root where feasible, no ambient override, safe producer/wire/backend content, unique process UUID and complete bounded API operation/DB/telemetry shutdown, actual Next exit (no fabricated flush). M02/M04 retained.
- **D1-G2 GRAF:** exact pinned native configs and retained metrics/logs, legitimate selected native dimensions, mixed malformed/valid batches, native rejection/queue/error diagnostics without sensitive fields, browser/Explore and actual query selectors/units/stale/zero/replica behavior. Grafana metrics anonymous/wrong/foreign denial and authenticated `up{job="grafana"}=1`; normal UI/login/health unchanged, no credential in source/render/argv/logs/app env. No artificial D1 spans or exact loss ledger.
- **D1-G3 DEV/GRAF:** exact full Compose render with synthetic credentials and two checkout identities/ports/volumes, installed image users/file access, valid activation and native bounded readiness, verified partial-group and credential-independent exact-ID recovery with expired unchanged cert, missing nonmounted client key/admin env, malformed unrelated service metadata, all four stores retained and sibling unchanged; foreign/ambiguous engine/project/container/holder/port/bind/lock refused; H01/H03 custody and no secrets, no cluster or mandatory optional credentials for DB-only. Serialize shared writes, preserve DEV08 and DEV06.
- **D1-G4 GRAF/DEV:** modest provider-free app flow, core 2.25 GiB caps +1.5 GiB headroom plus actual other resources, disk >=5 GiB preflight and stop below 2 GiB, sample every 5 s at startup/5 min idle/5 min active/faults/recovery. Exact before/after same-volume metric/log markers and Grafana login, independent 60 s Prometheus/Loki outages and <=120 s fresh-marker recovery with unaffected path and app usable. Tempo storage/start/honest empty state. Record actual storage, observed peak/steady vs <=1.25 GiB target, separate primary failure/cleanup. Do not repeat S7 heavy lab, lower retention, remove Tempo or raise resource limits unilaterally. M01/M03 retained; hold affected activation on material failure.

Preserve M01–M04/L01 in [pass 02](../../../work/designs/open/grafana-observability/committee/pass-02.md#nonblocking-findings-retained-from-pass-01), D2 actual RED/dependency/workload/tracing and R release convergence. No operational authority from this record. No new proof registry; use subject-local maintained tests and exact owner receipts. Ordinary enabled use waits all four joint gates.

## Historical detail

The [pre-rewrite verification document](https://github.com/DenisSkulovic/offscreen-rpg/blob/c22c0f4140955ed575e6301829c4ddd285e29def/docs/technical/platform/verification-programmes.md) retains the full earlier matrices, exact historical scenario labels, platform receipts and deferred proof details. Preserve applicable existing predicates and evidence; only the obsolete application architecture loses current authority. No new runtime qualification has been run for this documentation change.
