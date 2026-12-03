# DEV-D01 | Ordinary isolated development

**Standing:** owner-directed revision of existing E1 author candidate, 2026-12-03. Reviewed `DenisSkulovic/offscreen-rpg` remote `main` at `40dd4c6d49c17ef2221b31e429077a9dc23fca0f` (second committee baseline). Local checkout, installed tools and resources unobserved. Supersedes image-per-API-edit, migration digest/gate and parked-session architecture; [INVENTORY](INVENTORY.md) is historical source evidence, not the current target. Counterpart reconciliation and targeted independent review precede promotion/commission. No construction, installation, cluster operation, DB mutation, reset or cleanup authorized.

## Human workflow

| Command | Behavior |
| --- | --- |
| `pnpm dev` | Resolve this canonical worktree's owned slot or allocate one; ensure only owned backing tenants; start foreground Tilt; print app and Tilt URLs. No application DDL. |
| `pnpm dev:migrate` | Resolve/allocate owned slot, ensure backing tenants, explicitly apply DB migrations with applications stopped. |
| `pnpm dev:stop` | After Ctrl-C exits foreground Tilt, remove owned Web/API workloads via native Tilt down. Keep namespace, tenant data, credentials, ports and owner mapping. Busy slot lock: refuse and tell operator to exit Tilt; never signal a guessed PID. |
| `pnpm dev:destroy --instance dev-N` | Stopped owned slot only; show exact destructive scope, require typed slot-ID confirmation, clean only verified owned tenants/namespace. |

First use: `pnpm dev:migrate`, then `pnpm dev`. On ordinary existing slots just `pnpm dev`. For DDL: Ctrl-C, stop, migrate, dev. Initially use stopped migrations for all DDL, including compatible changes. Unmigrated application errors are ordinary development errors, not an orchestration failure protocol. No automatic DDL. One slot per canonical worktree, not branch name. Preserve valid mappings; retire reserve/attach/new public verbs after caller and retained-state closure. Ambiguous old mappings require explicit disposition. Tilt UI is status; no `dev:status` engine.

## Native build and reload

| Role | Nonroot container command / workdir | Edit loop |
| --- | --- | --- |
| Web | `/app/apps/web`: `pnpm exec next dev --hostname 0.0.0.0 --port 3000`; `API_INTERNAL_URL=http://game-api:3001`, `WEB_API_REWRITES=1` | Tilt sync + native HMR |
| API | `/app/apps/api`: `pnpm exec tsc-watch -p tsconfig.json --noEmitOnError --preserveWatchOutput --onSuccess 'node dist/src/main.js'` | Tilt sync + typed compilation + Node restart in same container |
| Worker | `worker.enabled: false` | No build, Deployment, Service, Tilt resource or readiness role |

API owns `dev` script (same tsc-watch arguments), build/start and native Nest hooks. Existing pinned tsc-watch 7.2.1 / TypeScript 5.9.3, NodeNext, `rootDir: .`, `outDir: dist`, decorators/metadata remain. No Nest CLI dependency or custom supervisor. Use direct argv, no outer signal-swallowing shell; prove actual pnpm/bin signal chain or invoke installed CLI directly if needed. Errors visible in Tilt logs, no new invalid emitted runtime, prior healthy response is not proof of current source. Repair and save; stuck child: native stop/down and bounded Kubernetes termination, not a bespoke kill loop. Dev API 45s / Web 30s termination grace. API internal `/healthz/live` and `/healthz/ready`, Web `/healthz/ready` and host `/` smoke; no public API port.

INFRA owns `infra/images/development/Dockerfile` explicit `web`/`api` targets, pinned Node/pnpm, frozen install/patch inputs, nonroot writable source/output dirs, BuildKit cache and initial workspace dependency build (`pnpm exec turbo run build --filter=@offscreen/web^...` / `--filter=@offscreen/api^...`). No API release artifact build or schema gate on ordinary app edits. Initial Live Update sync `apps/api/src`, Web app/static source paths and explicitly supported source-exported Web packages. Compiled dependency package edits initially rebuild the affected role image because its compiled output is a genuine build input; this is a deliberate limitation, not package-level HMR. Native workspace watch is a later measured improvement, not another custom graph watcher. Manifests/lock/config/patches/Dockerfile/build inputs rebuild. Never sync host dist, node_modules, .next, credentials, .env, Git state or migration history. Use native `docker_build` with slot-specific `offscreen-dev-web-dev-N` / `offscreen-dev-api-dev-N` repositories and explicit targets, native tag injection, sync and fall_back_on where needed, safe dependency closure. Prove native Kind delivery and WSL concurrent loads. Per-Tilt max_parallel_updates=1; automatic Docker prune disabled. Single-replica Recreate only for actual full rebuilds.

DEV owns Tiltfile: assert `k8s_context()` and `k8s_namespace()` equal admitted dev context/namespace; one INFRA Helm render for exactly two Deployments and two Services, validate names/kinds/namespace/owner before `k8s_yaml`; no shared, cluster-scoped, namespace, Job or Secret resources. `k8s_resource('game-web', port_forwards=[port_forward(game_port, 3000, host='127.0.0.1')])`. Launch from owned worktree with `tilt up --context kind-offscreen-dev --namespace offscreen-dev-N --host 127.0.0.1 --port <owned-tilt-port>`. Stop with `tilt down --context kind-offscreen-dev --namespace offscreen-dev-N` and same slot binding, no delete-namespaces/volumes flags. Down evaluates current Tiltfile: enforce exact bounded resource set for up/down; invalid config or owner evidence refuses, not wider deletion. Verify known owned deployments/services and descendant Pods absent, no residual writer/unknown object before migration or destruction. Ordinary stop never parks/scales deployments.

## Ownership, lifecycle and capacity

- **Identity:** retain existing host-local registry location and atomic write under `owners.lock.flock`: canonical checkout, unique slot and ports, namespace UID, verified tenant/resource identity/provenance needed for cleanup. Credentials stay in approved Secrets/store, never registry cleartext/args/logs/YAML. Verify Git common-dir/worktree, exact dev cluster, expected namespace/UID, tenant credentials, origin/cookie bindings and ports before mutation. No automatic transfer/adoption, ambient context or reuse of unclassified old resources. Trusted local operator exclusion is not hostile multi-tenant security; enforce real DB/S3 credential scope and namespace binding.
- **Writer:** one existing per-slot operation flock held for the complete mutating command, including foreground Tilt lifetime. Use util-linux flock with inherited open-file lock and exec handoff to foreground Tilt (no unlock/relock gap; `--no-fork` native path). Prove lock inheritance, interruption/death and port-forward release; busy lock refuses. Short registry lock for allocation/identity writes only; never take slot lock under registry lock. No PID/start-tick storage, pending-spawn/lease protocol or process supervisor in final ordinary path. Ctrl-C leaves workloads until explicit down; crash recovery is the same down command after owner/port/namespace checks. Occupied Tilt port without lock, unknown writer or uncertain identity refuses. Failure keeps mapping and owned/partial data; no implicit data rollback or replay.
- **Transition:** exclude old writers, reconcile retained registry/session/namespace identities before replacing active path; no lossy conversion, nulling legacy fields or deletion. INFRA owns SeaweedFS reader reconciliation; require exclusive operator maintenance excluding launches/provision/migrate/destroy and residual writers. DEV preserves genuine same-checkout host migration build exclusion (`assertExclusiveHostWrite`) until replacement lock/caller closure. INFRA retains release host-output fallback until cold-build proof of no host writes. No second registry or distributed lease.
- **Capacity:** initial static ceiling of **two admitted/provisioned slots, including stopped slots**, each runtime role connectionLimit 8, migration role 2, app pool max 2. Budget 20 of provisional app30/Temporal50/other20 of max_connections100; reserve remainder rather than dynamic session borrowing. Allocate under registry lock before provisioning; partial slot consumes place until verified cleanup. Extra/unknown retained tenants remain held, never auto-destroyed; reconcile role limits and residual borrowers before activation. Capacity increase only after evidence. Keep 1536Mi available-memory preflight floor (not reservation), each Web/API 384Mi request, Web 1536Mi/API 1024Mi limit, 50m CPU request each, no CPU limit. Two slots request 1536Mi and cap app containers at 5120Mi, excluding shared services/builds/overlap. INFRA/TMP establish actual Temporal/other SQL limits and WSL peak headroom before activation; role limits approximate, not global safety proof.
- **Destruction:** explicit current canonical owner and target, stopped writer and no residual borrowers; print exact DB/roles, bucket/credential identity, Temporal namespace, Kubernetes namespace, no secrets. Require interactive exact slot-ID confirmation; foreign/unknown identity or incomplete state refuses. Under slot lock revoke/disable tenant access, settle borrowers, delete exact owned DB/roles/grants, bucket/credential, Temporal namespace (verify asynchronous completion), then exact namespace/Secrets after contained inventory verified. Release mapping/ports only after verified absence; partial/unknown retains custody and refuses reuse. No wildcard cleanup, shared resources, global prune, force delete or automatic deletion. Existing tenant adapters provision rather than establish safe deletion; DB/INFRA/TMP with DEV must demonstrate exact native deletion capability and ownership/partial-failure behavior before enabling destroy. Until then refuses. No destructive operation authorized now.

## Explicit migration

Keep `src/adapters/dev-slot-migrate.mjs:migrateOwnedDevSlot`, DB native migration API, runtime/migration credential split, actual target identity, migration lock/ledger and physical schema/grant verification, sanitized failures, client/port-forward settlement. DB owns correctness; DEV owns explicit owned target/invocation. Trusted developer exclusion of migration-file edits during command; no DEV immutable migration-tree copy, input digest, session binding, Docker ARG (`DB_MIGRATION_INPUT_SHA256` / `DEV_MIGRATION_SHA256`) or build-time schema gate. Standalone DB checks remain DB-owned; release immutable qualification unchanged. Normal mismatch is surfaced. Failed/unknown migration fails command, preserves evidence, no auto replay/reset; DB-owned verification under explicit authority. Keep actual host-output exclusion for migration compilation.

## Physical scope and ownership

Existing committed tools: 108 files (50 src, 5 runtime, 53 test/fixtures); previous census 59,908 lines incl. tests. Proposed placement, not a LOC quota:

```text
CURRENT                                  TARGET
Tiltfile (custom_build, 3 roles)          Tiltfile (docker_build, 2 roles)
tools/dev-environments/                  tools/dev-environments/
  runtime/ (5 files)                       [remove after caller closure]
  src/cli/dev-tilt.mjs                     src/cli/dev-tilt.mjs (four commands)
  src/application/                        src/application/dev-lifecycle.mjs (linear lifecycle)
    dev-lifecycle.mjs                      src/domain/dev-worktree-registry.mjs (mapping + locks)
    dev-status.mjs, dev-slot-startup...    src/domain/dev-host-output-guard.mjs (actual writers)
    d08-*, dev-agent-*, dev-api-*          src/adapters/ (tenant/bootstrap operations)
  src/domain/ (session, allocator...)      src/rendering/ (tenant SQL contract + thin Helm binding)
  src/rendering/ (app graph, fixtures)    test/ (focused retained invariants)
  src/adapters/ (tenant/bootstrap)
  test/ (53 files/fixtures)
```

Remove compile-watch/generation/launch-loaded/status/check-packaging, optional agent/API fixtures/journals, D08 orchestration, duplicate graph/status/forwarder and parked/session classifiers after active caller and retained-state closure. Simplify `dev-worktree-allocator.mjs`, `dev-environment-session.mjs`, `dev-slot-startup.mjs`, `dev-slot-app-graph.mjs` into existing target owners. Preserve SQL executor/live adapter/reconciler, S3 tenant/live adapter, Temporal tenant, shared platform preflight and identity/grants; do not blindly delete tenancy capabilities or tests for surviving invariants. Root `package.json` DEV scripts, runbook and technical docs reconcile at construction. Historical records remain evidence. No unrelated tooling audit.

| Owner | Required reconciliation in own paths |
| --- | --- |
| API | tsc-watch dev entry; keep TypeScript metadata and native shutdown/health. Previously transferred custom-supervisor packet remains non-executable. |
| WEB | Native Next dev command, fixed same-slot API origin and rewrite, source-export HMR. |
| INFRA | Chart and dev Dockerfile: native two targets, commands/resources/grace, image delivery; remove digest ARG/gate, reconcile maintenance/release guard; release unchanged. |
| DB | Supersede iteration 08 dev snapshot/digest/schema-gate clauses; retain native migration integrity/identity/settlement, explicit stopped dev command; release unchanged. |
| TMP/WRK | No Worker until real workload; actual Temporal budget and authorized tenant cleanup capability. |

Prior counterpart agreements still describe superseded image/schema/park contracts at reviewed SHA. This is DEV's response, not evidence of their agreement. AuthN fixed origins/credentials and OBS disabled-until-qualified unchanged. No competing writers.

## One coherent cutover and two-slot acceptance

One coherent DEV cutover with counterpart changes under their owners, not successive incompatible orchestrators. First inventory retained local state and actual external callers; no mixed writers. Focused offline ownership/lock/refusal tests and pinned API watcher specimen: real DI metadata, successful compilation, failure/no invalid launch, recovery, rapid edits, TERM/INT compiling/serving, no borrower overlap or orphan; native stop on stuck child. Upstream documentation supports tsc-watch restart and SIGTERM/wait, not pinned runtime proof. Tilt docs explicitly leave workloads on Ctrl-C and support down. If an indispensable native behavior fails, return exact seam to owners; no custom replacement or silent retreat to per-edit images.

**Two-slot scenario** (later separately authorized, disposable fixtures and owned slots only):

1. Worktrees A/B allocate distinct known identities; explicitly migrate each, start two foreground Tilt instances. Verify Web/API ready, native local image identity, distinct ports/Tilt UIs, correct DB roles/databases, bucket credentials, Temporal namespaces and same-slot rewrite. Duplicate start, foreign slot/credential, third allocation and wrong context refuse without mutation.
2. Edit A ordinary API source: same Deployment/Pod UID/image, only A's new typed response and actual DI; type error visible in logs, no new invalid runtime, repair restores; rapid changes converge, old process settles. A Web HMR; B unchanged. Change manifest/build input and witness native full rebuild. Record actual reload times, memory peaks and process/SQL observations, no artificial latency promise.
3. Edit disposable migration in A: save does not run DDL. Ctrl-C/stop A, Pods absent, B still serving. Wrong target/failed migration refuses without false success; valid explicit command changes only A history/schema and settles client/forwarder. Restart A, correct response. No reset.
4. Independent A stop including interrupted launch/down recovery, no residual writer/Pods, data/credentials retained; B unchanged. Resume same A data. After separate destruction permission, target stopped A and type confirmation; wrong/foreign/unknown refuses. Prove all A tenants gone before releasing mapping, B and shared/release infrastructure unchanged. Partial deletion retains custody. No automatic cleanup.

**Evidence/limits:** source and official docs only; runtime/cluster/SQL/native tests NOT RUN. [Tilt Live Update](https://docs.tilt.dev/live_update_reference.html), [API](https://docs.tilt.dev/api.html), [up](https://docs.tilt.dev/cli/tilt_up.html), [down](https://docs.tilt.dev/cli/tilt_down.html), [tsc-watch 7.2.1](https://www.npmjs.com/package/tsc-watch), [changelog](https://github.com/gilamran/tsc-watch/blob/master/CHANGELOG.md). Existing pinned compiler/metadata favors tsc-watch over new Nest CLI or per-edit image builds. Static retained-slot budget replaces session admission; measured headroom may require a smaller bound. Independent targeted review, counterpart agreement, exact cleanup capabilities and retained-state/native evidence are real gates. No Change or construction commission.
