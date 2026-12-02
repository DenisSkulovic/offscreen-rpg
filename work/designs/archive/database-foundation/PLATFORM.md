# E1 platform boundary | roles, capacity and process custody

**Historical record:** bounded owner acceptance and retirement 2026-12-02; [current disposition](ACCEPTANCE.md). Prior standing below is historical; unproved G2/VER04 gates remain at permanent owners, not active dispatch.

**Selected candidate, not ratified or authorized for mutation.** Source baseline main `72ee8c153fbce12104b12cc83ea3b1903201e7f4`; Observability E2 branch `8a0ae4c9eaf972a74f2a6d08fcc60c36a9c79f35` inspected for relevant PG01 ownership. No live observation. This file owns the selected release role boundary, initial capacity policy, process cleanup and proof; [MIGRATIONS](MIGRATIONS.md) owns metadata; [RUNTIME](RUNTIME.md) owns transaction execution.

## 1. Release identity and alternatives

`infra/platform/postgres/bootstrap/reference/release.json` identifies CNPG `lab-pg` in `lab-postgres`, bootstrap database/owner `lab`, PostgreSQL 18.7, max_connections 20. `infra/environments/release/credentials.mjs:ensureReleaseCredentials` checks CNPG controller ownership of `lab-pg-app` then copies its URI as `game-db` into lab-edge, lab-authority and lab-workers. `infra/workloads/profiles/release.yaml` and `chart/templates/_helpers.tpl` use that same URI for migration Job, API, Authority and relay. `install.sh` prepares credentials before migration before rollout; subset installs can observe a prior successful migration Job rather than run it. Neither source readiness nor a completed Job proves current runtime grants. `migration.mjs:ensureReleaseMigration` owns Job/image/UID custody, including same-image reuse. Preserve that route and add explicit current SQL authority admission; do not infer new credential identity from an old Job receipt.

| Option | Decision |
| --- | --- |
| Continue sharing owner credentials | Reject: runtime compromise can modify schema and migration integrity. |
| Retain existing database owner as migrator; separate runtime login | Select: no ownership rewrite, no migration of application data, existing CNPG ownership preserved. |
| Introduce three roles per domain or move data into new DBs | Defer: no current requirement justifies authority proliferation or cross-domain consistency changes. |

Target identities (new names are design decisions, not observed existing resources):

| Identity | Scope |
| --- | --- |
| `lab` | Existing DB owner and application migration authority; CNPG-owned `lab-postgres/lab-pg-app`; only `lab-edge/game-db-migrate` (`uri`) projected for `game-migrate`. Never project owner URI to API, Authority or relay. |
| `lab_runtime` | New dedicated CNPG DatabaseRole `lab-runtime` in `lab-postgres`, password Secret `lab-runtime-db`, initially NOLOGIN, no inherit, superuser, createdb, createrole, replication, bypassrls, direct or transitive memberships in either direction. Retain reclaim policy; explicit connection limit below. |
| `game-db-runtime` | URI only, projected to lab-edge, lab-authority, lab-workers for API, Authority, relay respectively; same cluster RW service, database `lab`, user `lab_runtime`. Exact identity and credential authentication checked; no role substitution. |
| `game-db` | Legacy owner projection; never a fallback in separated mode. Fresh path refuses any present legacy projection; occupied path handled below. |

Keep Web, control and executor SQL-free. Secret values never enter logs/receipts, command arguments or Git. In-cluster role/Secret provisioning belongs to existing PostgreSQL owner, not workload chart or release credentials copying layer. Use CNPG DatabaseRole and its native password reconciliation as in `infra/platform/postgres/temporal-persistence/prepare.mjs`; do not change Temporal resources to provision application authority. Validate cluster UID, exact resource identity, role spec/status, Secret UID/version and authentication before using projections. Foreign or unreadable state refuses; no adopt-by-name. Reuse current platform custody (`bootstrap/custody.mjs`, direct kubectl lock inheritance) and compatible owner adapters; do not invent a parallel role controller. Exact CNPG Role resource rendering and secret rotation behavior must be confirmed with vendored CRD/pinned native specimen before packet freeze.

## 2. Effective permissions

`lab` remains owner; no ownership transfer or blanket REASSIGN OWNED. Restrict runtime to CONNECT on `lab`, USAGE on application schema public, SELECT/INSERT/UPDATE/DELETE on application tables, USAGE/SELECT on application sequences (UPDATE only if a named inspected consumer requires setval; none selected). No grant option, TRUNCATE, REFERENCES, TRIGGER, schema or database CREATE, TEMP, role administration or ownership. No ledger access in `drizzle` (schema and objects including `__drizzle_migrations`); no generic grants on all schemas. No SQL authority in Temporal stores, template or maintenance databases. No RLS introduction or per-user SQL roles; application authorization remains domain-owned. Verify effective privileges including PUBLIC, inherited roles and role assumption, not merely explicit ACL entries. Preserve exact monitor/maintenance owners and their allowed grants; no broad role revocation without evidence. PostgreSQL default PUBLIC CONNECT/TEMP and executable routines must be included in the admission inventory; distinguish existing built-in routines from any application SECURITY DEFINER path. Refuse unexpected owner, grantor, object, membership, schema or foreign login rather than granting around it.

Fresh application path: before exposing login or projections, admit only exact owned cluster, empty application schema or exact application schema created in this run, no legacy projections, no SQL workload or unknown sessions. Provision nonlogin role/secret, restrict PUBLIC database/schema privileges and unrelated-database access using the existing PostgreSQL owner's authority. Verify all existing database ACL owners and affected service access first; if unrelated ACL repair is needed, stop and return to planner rather than mutate Temporal/foreign DBs. Reuse E2 PG01's effective-ACL/membership discipline and its separately owned Temporal isolation, not its dev tenant names or its dev-only monitoring exception. Set owner-specific default privileges in `public` for future migration-created tables/sequences; grant only corresponding privileges on exact existing application objects after migration. Require effective negative checks for protected schemas, existing and future objects, and login identity. Role enable and projection occur only after the isolation checks; migration Secret can precede runtime projection. Release install sequence is identity/admission -> migrator -> verified full ledger and grant projection -> runtime admission/projection -> rollout. Future normal migration requires current grants and default privileges; verify post-migration privileges before new runtime rollout; old binaries during ordinary additive deployment remain under same non-owner role. No destructive or incompatible schema migration in this E1.

Existing separated environment: re-observe exact role/Secret identity and effective ACLs; no credential rotation, owner correction or blind grant on normal ensure. Explicitly admitted missing projections may be created from the exact authenticated backing role; mismatch refuses. Preserve migration-job image checks; warm subset must additionally verify current migration-role/ledger and runtime authority postconditions, not accept prior owner-mode Job alone. No secret fallback. Status must distinguish legacy, pending, separated-ready and unknown/refused. No claim of production-grade least privilege across arbitrary SQL functions or domains.

## 3. Occupied release: explicit cutover gate

Existing owner URI may already be in live Pod env and Secret copies; changing a Secret or chart alone cannot revoke it. Select maintenance cutover, not rolling mixed-authority upgrade. Keep existing release data and database/owner names. **E1 source construction and disposable fresh/occupied specimens may proceed, but an actual occupied cutover is a separately authorized operator action.** No implicit release `up`, owner-password rotation, deletion or deployment authority. Ordinary new installer refuses legacy/partially converted identity instead of silently migrating it; legacy release remains honestly classified and may be left running until authorized cutover. No automatic legacy fallback. Existing application lifecycle/down operations remain available under their own authority. This temporary operational restriction needs explicit owner acceptance.

Selected order for separately authorized cutover: verify exact cluster, owned resources and ledger, capture sanitized before state (resource UIDs/versions, ACL/role/object/ledger and row-preservation specimen, no secrets), take exclusive platform/release custody and prevent competing install/migration/rollout. Stop ingress/SQL producers through existing workload owners, quiesce API, Authority, relay and any SQL migration/operations job, verify zero old owner application sessions and no remaining workload capable of reconnecting. Do not stop or mutate unrelated Temporal/monitoring. Create/verify the disabled runtime role and apply the bounded grant/default-privilege correction as a transactional owner operation, subject to exact before-state admission. Verify ownership/data/ledger unchanged. Retire only exact owned legacy Secret projections with UID/version preconditions after proving no consumer; old owner copies must be invalidated by supported CNPG owner-password rotation and fresh authentication, including an explicit old-credential rejection. No rotation by arbitrary SQL behind CNPG's back. Existing unknown external owner consumers, ambiguous writes, foreign/replaced resources, unresolved owner credential-rotation semantics, or unprovable quiescence stop before further mutation. If the supported rotation route cannot be demonstrated, do not claim occupied conversion completed; keep it gated and escalate. Never delete/recreate database or reset volume as recovery.

After new owner credential authentication, create migration-only projection, run/verify migration identity (replace stale owned Job only through migration owner), enable and authenticate runtime role, create runtime-only projections and apply separated chart. Prove old owner URI cannot authenticate, no old projection or old owner-bound Pod survives, verify current role and positive/negative SQL on disposable specimens, then restore service only after exact ledger/privilege/capacity admission. Persist minimal private phase/UID/operation evidence before and after each mutation; resume only from re-observed exact state, no blind replay of password change or Secret deletion. Failure after quiescence leaves affected application stopped until operator/planner resolves; no automatic re-distribution of old owner URI. Unchanged unrelated state is an acceptance criterion. Detailed pinned rotation, journal and operation mechanics are packet-preparation obligations for the gated occupied scope, not tasks for a cheap agent to design. If material complexity remains, split the occupied conversion into a subsequent reviewed evolution; do not block runtime/schema construction.

## 4. Connection capacity baseline

Owner-selected baseline: max_connections=100 in both dev
and release. Dev already used 100; release source was
normalized at 8595b3317af25d280cb50378418415d715bd0406.
Other resource, application pool and Temporal settings
remain unchanged.

Do not optimize around the previous arbitrary release
limit of 20. Representative stress, resource measurement
and Grafana-driven tuning follow staged main integration.
No performance certification is implied.

The earlier proposed two-connection application pools,
runtime role cap of six and non-overlapping rollout policy
are unaccepted candidates, not current implementation
requirements. Any future credential admission must account
for actual pools, dedicated LISTEN sessions, migration and
operator access, Temporal and reconnect/rollout overlap.
Observed idle counts are not configured maxima.

Existing release remains at its observed limit of 20 until
separately authorized maintenance. Ordinary ensure must
refuse incompatible configuration. Preserve data and
cluster identity; verify restart and effective readback.

## 5. Process lifecycle (targeted repair)

`apps/api/src/main.ts:main` constructs DB before awaited cache initialization outside try; partial failure can bypass DB close. `bootstrap/api-providers.ts:DatabaseLifecycle` and CacheLifecycle own normal Nest shutdown. `apps/game-authority/src/bootstrap/main.ts:main` constructs DB before document setup/probe/server; startup rejection lacks close and signal handler drops rejected shutdown promise; separate SIGINT/SIGTERM handlers can invoke stop twice. `apps/worker/src/bootstrap/main.ts:main` already stops relay runtime then DB in finally, but cleanup failure can replace a primary startup/runtime failure. Keep one process pool; no shared lifecycle framework.

API: enter guarded scope immediately after DB creation; track optional acquired cache/app. If startup fails, close constructed app first if available (stop new work and run lifecycle hooks), then close any resource not already successfully disposed. Use one idempotent cache-close wrapper shared with Nest and startup cleanup; DB close is already idempotent. Preserve primary startup error, report safe cleanup category separately, never claim successful close on rejection. Existing createApp partial-init custody must be checked during packet mapping. Authority: guarded startup after DB allocation; on failure stop acquired server if present, then close DB even if stop fails. On normal shutdown one memoized stop promise, remove/disable both listeners, stop intake/drain server then DB, catch and report rejection with nonzero exit status. Relay: preserve existing runtime owner and stop order, handle repeated signals and primary vs cleanup failure consistently; no SQL acquisition in control/executor. Do not prematurely close DB while legitimate work still owns a lease; don't introduce forced kill/cancellation. Stuck cleanup remains failed/unsettled, not fictitious success. Test actual composition-root seams using injected structural fakes (no new runtime dependency) and exercise failed cache, document/probe, app/server startup, cleanup failure, repeated signals and successful order. No provider calls.

## 6. Qualification and unresolved evidence

| Gate | Required discriminating proof |
| --- | --- |
| Source | Render exact migration/runtime refs, no SQL secret for Web/control/executor, no owner secret in runtime, SQL replica/pool bounds; reject missing/foreign/legacy and unknown identities, mismatched/stale receipts. Startup/stop fake checks retain original failures. |
| Native fresh | Owned disposable CNPG release-like database and role/Secret resources: exact ownership, allowed DML and new-object default grants, migration ledger apply, refusal of DDL, ledger writes/reads, TRUNCATE, role assumption, unrelated/Temporal DB connections, no unapproved PUBLIC privilege. Effective ACL negatives through actual login. |
| Native occupied | Disposable predecessor with seeded durable rows and existing owner projections/Pod identity. Authorized quiescence, supported password rotation and old credential refusal, exact Secret custody, preserved data/ledger/owner, resume/refusal at interrupted phases, unrelated-store invariance. No real occupied release operation implied. |
| Capacity | Baseline source PASS; live maintenance and representative stress NOT RUN. Credential admission retains its own safety proof. |

Capacity baseline source PASS. Native credential and occupied transition gates remain NOT RUN. DBF-H03 design candidate is selected but permission and capacity claims remain evidence-gated; actual occupied transition remains separately authorized and gated. Do not declare E1 release-ready from fresh-only proof. No need to wait for unrelated E2 joint acceptance to prepare runtime or migration Changes; reconcile the actual integrated PostgreSQL authority source before platform dispatch. Review the consequential credential/occupied authority transition independently before ratification if retained in E1; do not reopen settled runtime and migration architecture solely for ceremony.
