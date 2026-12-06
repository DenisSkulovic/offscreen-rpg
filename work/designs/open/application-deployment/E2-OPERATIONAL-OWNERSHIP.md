# INFRA-D01 | E2 operational ownership investigation

**Status:** Wave VII owner-assigned operational ownership candidate; source-confirmed normal-activation residue, proposed bounded disconnection and reconciliation. Not ratified or construction-commissioned. DEV-D01 E2 retains its existing independent owner.  
**Baseline:** `DenisSkulovic/offscreen-rpg`, `main`, `a5a049a012421ce31b669d081d960f0fce9053b4`; exact 526-path census remains bound to `a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6` (no infrastructure source changes in the nine-commit comparison).  
**Authority:** read-only source investigation; no local resource/credential inspection, installation, migration, cluster mutation, teardown or destructive test.  
**Recommendation:** retain December architecture; complete operational qualification and reconcile the residual November estate. No new infrastructure framework.

## 1. Evidence and limits

The untruncated tree at the census baseline contained 3,078 entries including directories; `SOURCE-INVENTORY.tsv` enumerates all 526 tracked `infra/` files, including vendor files, tests, fixtures and docs. The nine-commit comparison to current main contains governance, Designs and other documentation only, no infrastructure source changes. The path census remains valid for those inspected commits; individual file disposition and reverse-consumer closure are incomplete. Area-derived rows are provisional. GitHub code search for `runInfraUp`, `runPlatformPlan`, `OFFSCREEN_DEV_CLUSTER_ENSURE`, `infra:up` and `runDevEnvironmentLiveProgramme` returned zero matches with `incomplete_results=true` despite directly retrieved known occurrences; it is not negative evidence. Exact closure requires tracked local source search and inspection of callers, not another speculative deletion list. No local worktree, engine, cluster, credential, or data custody has been observed. No native test was run here.

Projected main was considered: the inspected `implementation/application-deployment`, `implementation/development-environments`, `implementation/observability`, `implementation/worker-runtime`, `implementation/durable-execution` and `implementation/durable-story-execution` refs are ancestral to current main (zero ahead). `implementation/domain-wave-v` diverges (17 ahead, 14 behind; 63 returned changed files, none in infra, root Compose, selected tooling/CI or Worker paths). The attempted `implementation/development-platform-services` and `implementation/monorepo-engineering` refs returned 404; use their published current Change/Design records, not imagined branch contents. This is a scoped branch comparison, not a census of every active worktree/change branch. WRK E2 educational transport, DUR R1 content/recovery and MONO Wave VII remain unratified proposals. They inform projected requirements, but none removes the old provisioning surface in the inspected source. The repository-health candidate assigns infrastructure retirement to this owner. Refresh actual active Changes and branch diffs at readiness; do not charge old source as new cleanup when a successor already owns its replacement.

Repository authority: `AGENTS.md`, `CHATGPT.md`, `.agents/rules/{architecture-boundaries,stack-server,stack-data,verification,work-authority,target-driven-renewal,review-policy}.md`, `.agents/references/planner-investigation-standard.md`, `work/WORK-TAXONOMY.md`, `REPOSITORY-STRUCTURE.md`. Use native mainstream mechanisms, preserve financial/data/permission guarantees, and distinguish design, construction, independent review and native proof. The 5 December simplification law protects owner-approved outcomes; the 6 December current-state and preproduction replacement laws require a single coherent current candidate and retirement of obsolete executable source within authorized replacement scope. A concrete recovery obligation, actual consumer, safety or transition requirement must name its owner and removal trigger; speculative compatibility is not a retention reason. This dossier records recommendations and gates rather than changing canonical requirements.

Relevant source authorities at the baseline:
- [Archived INFRA-D01](https://github.com/DenisSkulovic/offscreen-rpg/tree/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/archive/application-deployment): E1 source accepted, native proof outstanding.
- [DEV-D01 E2](https://github.com/DenisSkulovic/offscreen-rpg/tree/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/development-platform-services): existing owner; E2 accepted at `0a725f19a0d4fb85e6a278f85a3596459672bdba`; later changes must be reconciled with receipts.
- [DEV-D01-08 proof](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/changes/archive/2026-12/other/2026-12-05--dev-d01-08-desktop-bind-identity/PROOF.md): partial native evidence, tested `5906ec959`.
- [DEV-D01-06](https://github.com/DenisSkulovic/offscreen-rpg/tree/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/changes/open/development-platform-services/dev-d01-06-object-store): C-G01 native feasibility and OBJ agreement remain held.
- `work/designs/archive/observability/`, `work/designs/archive/worker-pod/FIRST-WORKER.md`, `work/designs/open/durable-agent-execution/E2-CANDIDATE.md`: observability, generic worker and prospective durable workload contracts respectively.
- `docs/technical/platform/{developer-environments,deployment-and-compatibility}.md`, `docs/runbooks/{development,deployment-testing}.md`, `infra/{README.md,development/README.md,clusters/README.md}`: canonical intent vs operational navigation needing reconciliation.

Classification vocabulary: **ACTIVE** current selected source/entrypoint; **SOURCE-ONLY** constructed target awaiting native qualification; **RECOVERY** necessary until custody and caller closure prove otherwise; **FUTURE** accepted/selected capability not activated or proposal explicitly pending; **RETIRE-CANDIDATE** possible obsolete mechanism, not permission to delete; **MIXED/UNRESOLVED** individual callers and custody not resolved. A test or vendored artifact is not a running component. No physical deletion is certified without caller closure; the ordinary activation paths below are specifically identified as inconsistent with the accepted target.

## 2. Human navigation and topology

| Question | Authoritative starting point | Boundary |
|---|---|---|
| How do I work on one checkout? | `docs/runbooks/development.md`, root Compose files, `scripts/dev.sh`, `infra/development/` | Host Web/API; private checkout-specific DB and optional services |
| How do I test a deployment? | `infra/clusters/README.md`, `docs/runbooks/deployment-testing.md` | Dedicated Kind test cluster; not ordinary development |
| How do images and manifests work? | `infra/images/Dockerfile.{web,api}`, `infra/workloads/chart`, `infra/workloads/profiles/release.yaml` | Native Docker, immutable build IDs, ordinary Helm |
| How do I recover November data? | Existing legacy runbooks and explicitly approved recovery routes | No fresh activation; identify custody first |
| What actually passed? | Exact Change receipts and `STATUS.md` | Source, stub and native evidence are distinct |
| Where is background work? | WRK-D01, DUR-D01 and `apps/worker/README.md` | No deployed Worker at baseline |

### Old source topology (not a claim of live inventory)

```text
Tilt/dev slots -> Kind dev cluster -> slot applications + shared platform services
stack/infra wrappers -> Kind release/dev profiles -> platform installers, legacy images/chart
                       -> verification runner, monitoring, custody/lease machinery
```

### Selected December topology

```text
One checkout:  browser -> host Next.js -> private TLS host NestJS API
                                          -> Compose PostgreSQL (separate project/volume)
                                          -> optional Redis / Temporal / future S3, explicit only
Another checkout: independent ports, TLS identity, project, volume and credentials

Dedicated deployment test: kind-offscreen-test
  Gateway (Traefik) -> /api -> API Service -> API Deployment -> CNPG lab-pg
                    -> /    -> Web Service -> Web Deployment -> API internal service
  explicit one-shot migration Job ---------------------------> CNPG lab-pg
  no Worker Deployment; no default broker; no default telemetry exporter
```

Private TLS refers to Web-to-API on host development, not database transport. Migration Job connects to PostgreSQL directly. Runtime Web receives no DB/migrator credentials. Recovery estates remain separate, not renamed into the dedicated test cluster.

## 3. Complete area map and provisional disposition

See the TSV for exact paths, proposed responsible boundary and source-review level. Owner names refer to design/component responsibilities, not assigned human operators; the project owner must confirm custody and any transfer.

| Area | Files | Disposition and responsibility |
|---|---:|---|
| `infra/README.md` | 1 | Rewrite navigation after review; INFRA + DEV |
| `infra/clusters/` | 19 | Keep `kind.yaml` + README for selected test path; old dev/release/manager/common storage routes recovery/retirement candidates; INFRA |
| `infra/development/` | 11 | Retain current host service config, identity checks, init and focused tests; DEV |
| `infra/environments/` | 16 | Legacy platform planner/CLI reachable, release qualification/locks mixed; refuse ordinary legacy creation before effect; retain proven recovery closure; INFRA |
| `infra/host/` | 7 | Review OS-specific bootstrap/setup/check for current host requirements and hidden old activation; DEV + INFRA |
| `infra/images/` | 35 | Native Web/API Dockerfiles + native tests retained; old dev/distribution/release helpers mixed recovery; INFRA, MONO for workspace tooling |
| `infra/monitoring/` | 28 | Separate workstation monitoring; source-only install evidence, retained query/history obligations unknown; INFRA + OBS |
| `infra/platform/common/` | 20 | Old dev/release profile/render/command helpers; mixed/recovery pending exact consumer closure; INFRA |
| `infra/platform/gateway/` | 9 | Reuse vendor CRDs/chart, values, pins, native Gateway; old install entrypoints review; INFRA |
| `infra/platform/postgres/` | 62 | Native selected test cluster/grants/operator retained; legacy bootstrap/chart/topology and temporal-persistence mixed; INFRA + DB/Temporal |
| `infra/platform/redis/` | 23 | Redis selected foundation; old Kind realization recovery/future reuse review, not default dev; INFRA + CACHE |
| `infra/platform/temporal/` | 11 | Old deployment source mixed; reuse native chart/pins only when qualified for actual workload; INFRA + DUR |
| `infra/platform/object-storage/` | 36 | Old SeaweedFS provisioning/chart mixed/recovery; DEV06 new path separate; INFRA + OBJ + DEV |
| `infra/platform/rabbitmq/` | 23 | Legacy operator/queues custody first; optional future/education only, no default install; INFRA + WRK |
| `infra/platform/observability/` | 72 | Historical dashboards, vendors, custody, upgrade and proof; qualify lean native export path independently; INFRA + OBS |
| `infra/verification/` | 142 | Mixed source, fixtures, old smoke/chaos/release and diagnostic operations. Preserve applicable proof and safety checks; retire stale launch paths only after mapping; INFRA + MONO + relevant domain |
| `infra/workloads/` | 11 | Selected Helm release profile/chart/native tests, source-built not native-qualified; INFRA |
| **Total** | **526** | No unconditional deletion list |

## 4. Selected source and consumer anchors

| Path / anchor | Actual function and implication |
|---|---|
| `compose.yaml`, `compose.redis.yaml`, `compose.temporal.yaml` | Ordinary independent Compose service definitions; S3 overlay not yet on baseline |
| `scripts/dev.sh` -> `scripts/dev-actions.sh` (`compose`, `compose_service`, `resource_state`, `load_role`, `check_db`) | Role-specific start/stop/setup, scrubbed child environment, explicit service selection, migration path and identity; keep required narrow safeguards rather than expanding into orchestration platform |
| `infra/development/{config,docker-identity,host-identity}.mjs` | Configuration, Docker identity and checkout-specific host TLS; preserve foreign-resource refusal |
| `infra/development/postgres-init.sh`, `redis.conf` | Database roles/init; disposable cache policy |
| `package.json` -> `infra/environments/infra-cli.mjs::runInfraUp` L751 | `infra:up` still exposed; legacy dev/release platform activation reachable in source; downstream effect not executed or proven |
| `infra/environments/platform-plan.mjs::corePhases` L297; `infra/platform/common/profile.mjs` | Legacy dev/release profiles and mutation-capable planned service commands; no selected new test profile here |
| `scripts/repo-tools/root-command-surface.test.mjs` | Explicitly retains `infra:up`; changing only documentation cannot close exposure |
| `Tiltfile`, `tools/dev-environments/src/cli/dev-tilt.mjs` L369, `scripts/repo-tools/stack-lifecycle.mjs` L109 | Retired ordinary activation explicitly refused; status/stop/recovery retained. Preserve refusal and recovery; verify any direct bypass |
| `tools/dev-environments/src/cli/dev-tilt.mjs` -> `infra/images/distribution/kind-image-loader.mjs::verifyAdmittedApiImage` | Example residual dependency: do not bulk-delete old image machinery |
| `scripts/repo-tools/stack.mjs`, `stack-acceptance.mjs`, `testlab-kind-*` | Old stack/proof and operator machinery, mixed; trace actual entrypoint and transitive recovery need |
| `tools/verification/suites/infra/{manifest,adapter}.mjs`, `infra/verification/verify.mjs`, `CAPABILITIES.md` | Old verification selection still offers legacy lifecycle/profiles; static review needed before claiming no mutation path |
| `.github/workflows/code.yml`, `scripts/repo-tools/check-dxk05-ci-guards.mjs` | CI infrastructure and guard consumers; current native Compose/chart/image source tests plus older checks; MONO owns command/test interface, INFRA proof intent |
| `infra/clusters/kind.yaml`, `infra/platform/postgres/{cluster.yaml,test-app-grants.sql,operator.pin}` | Dedicated native deployment substrate; explicit namespace and operator order; native qualification outstanding |
| `infra/platform/gateway/{gateway.yaml,values.yaml,pins.yaml,vendor/}` | Native Gateway and pinned upstream chart/CRDs; separate from old provisioning wrappers |
| `infra/images/Dockerfile.{api,web}` | Multi-stage pnpm/Turbo prune, standalone Next and compiled API including migration CLI; no Worker image |
| `infra/workloads/chart/templates/{api-deployment,web-deployment,api-service,web-service,httproute,migration-job}.yaml` | Web/API only; direct routing; separate one-shot migration; no default optional services |
| `apps/worker/README.md` | Dormant generic host; no current workload or deployment |
| `infra/monitoring/operation-entrypoint.mjs` and legacy stack callers | Workstation measurement integration; don't confuse report collection with active application observability |

### Normal legacy activation: confirmed call chain and proposed closure

`infra-cli.mjs::runInfraCliArgv` L1060+ wraps `up` in `runTrackedEntrypoint`; `dispatchInfraCli` L1008+ forwards to `runInfraUp` L751–889. That function inventories old clusters, calls the dev manager with an injected `OFFSCREEN_DEV_CLUSTER_ENSURE=authorized` or the old release shell, verifies the old cluster and calls the generic service planner. `platform-plan.mjs::buildPlatformPlan` L610–677 accepts dev/release `ensure` with exact old-context confirmation; `runPlatformPlan` L876+ preflights and runs phases. `corePhases` L296+ itself supplies authorization markers for the service installers. `--services none` still can create a legacy cluster. The markers prove compliance with the old call protocol, not current lifecycle authority. Read-only inspection establishes source reachability, not success of a real mutation; no command or child runner was executed.

| Direct or indirect route at current main | Proposed disposition (not implementation authority) | Exact guard/caller obligation |
|---|---|---|
| Root `infra:up` and `infra:plan`; `scripts/repo-tools/root-command-surface.test.mjs` REQUIRED_ROOT_KEYS | Remove normal aliases, no replacement wrapper; native deployment runbook is the supported path | MONO owns shared manifest/test edits. `infra:plan` is a plan for superseded activation, not a generic current readiness command. Preserve named historical diagnostics only if a real recovery caller is found. |
| `infra/environments/infra-cli.mjs::{runInfraCliArgv,dispatchInfraCli,runInfraUp}` | Retire the normal `up` branch; until caller closure, direct retired call must refuse before tracking, inventory or runner calls | `runInfraCliArgv` must not enter `runTrackedEntrypoint` for refused `up`; imported dispatcher/function must also fail closed. Keep existing read-only status behaviour and its target checks for known recovery, not normal startup. |
| `infra/environments/dev/platform.mjs`, `platform-plan.mjs::{buildPlatformPlan,runPlatformPlan,corePhases}` | Retire generic legacy `ensure` path; no alternate `test` profile added here | Direct script and imported planner entrypoint must not recreate ordinary activation. Inspect recovery imports and fixture-only planning before deleting functions; no reduction of existing custody gates. |
| `infra/clusters/kind/manager/{dev-cli,dev-bootstrap,cli,lifecycle}.mjs`, `infra/clusters/kind/release/up.sh` | Retire old cluster create/ensure entrypoints | `dev-cli` L12 checks env marker; release manager `executeReleaseClusterCreate` L52 invokes `createKindCluster`; `up.sh` invokes manager then applies local-path storage. No ordinary old-cluster creation or default-context switch; retain specific status/cleanup access if required. |
| `infra/platform/postgres/install.sh` -> `release-install.mjs`; dev CNPG bootstrap adapter | No routine old CNPG provisioning | Reuse selected `cluster.yaml`, grants, operator pin/vendor; preserve existing SQL read/role/recovery custody and any Temporal DB dependencies until proven. |
| `infra/platform/gateway/install.sh` -> `install.mjs::main/ensureGatewayInstall` L1762+ | Retire old installer, retain native assets | Uses `readPlatformProfile('release')`; no repoint to test cluster. Status/inspection may have old stack callers. Keep pins, values, Gateway YAML and relevant render tests. |
| `infra/platform/temporal/install.mjs::ensureTemporal` L213+, CLI L270+ | Retire routine old service ensure | Exact context and marker not permission to reinitialize existing persistence. Preserve approved historical namespace/Workflow recovery access; DUR owns successor. |
| `infra/platform/redis/install.mjs::ensureRedisInstall` L833+, smoke paths L885+; RabbitMQ `install.mjs::ensureRabbitmqInstall/lockedEnsureRabbitmq` L780+ | No routine old broker/cache installation; keep only named recovery/verification obligations | Check smoke/ensure call sites, legacy Redis clients/queues and native data/effect retention. Do not remove upstream operator artifact until custody and caller closure. |
| `infra/platform/object-storage/install.sh` L30 -> `providers/seaweedfs/install.mjs::ensureObjectStorage` L203+ / CLI L827+; metrics upgrade L553+ | Retire routine old release creation; separately classify genuine occupied-store maintenance | Old `release-install.mjs` already refuses directly (L180+); native provider direct path remains. Preserve retained buckets/refs and exact operator access; DEV06 is separate, not an automatic transfer. |
| `infra/platform/observability/install.mjs::runObservabilityEnsure` L430+, `upgrade.mjs::runObservabilityUpgrade` L510+, `upgrade-e2.mjs` | No routine legacy stack installation or upgrade | Keep historical read/report/retention and explicitly needed occupied-resource recovery only; no automatic full telemetry stack or reuse of old private endpoints. OBS decides signal/retention contract. |
| `tools/verification/suites/infra/{manifest,adapter}.mjs`, `infra/verification/dev-environments/dev-environment-live-dispatch.mjs::runDevEnvironmentLiveProgramme` L59+ | Remove retired ordinary lifecycle profiles, not relabel them as successful checks of Compose | Manifest selects `dev-lifecycle`, `dev-recovery`, `dev-selective-profiles`, mixed-slot and tenant programmes; dispatch constructs old lifecycle ports. Before any dispatch, refuse ordinary old live selectors without invoking port constructors. Preserve relevant source/recovery/funding guards and exact historical evidence; inspect direct programme invocation and diagnostic runner. |
| `scripts/repo-tools/stack-acceptance.mjs` L284+ | Retire normal legacy acceptance selector after caller review | Current direct path observes old context/stack and probes loopback; reports no attached live player/browser proof. Do not claim new Kind qualification from it. Separate true recovery status from obsolete acceptance verdict. |
| `dev:legacy:status`, `dev:legacy:stop`, `stack:status`, `stack:down`, `infra:status` and component read paths | Temporary named recovery custody only | No blind deletion or widening permission. Existing down allowlist is not fresh authorization. Custodian must name actual retained resources and exact required operations; otherwise retire after reviewed evidence. |
| `infra:verify`, `verify`, `infra:render`, `infra:postgres`, `infra:monitor:*`, `infra:repair` | Mixed; no blanket removal or continued normal use | Source-only tests, old diagnostic/proof/maintenance, and true recovery consumers must be separated. MONO owns shared selection surface; verify exact direct invocation and existing guards. |

Each ordinary creation route is a retirement candidate independent of whether the old resource still exists. Do not confuse retention of a recovery operation with retention of the old normal launcher. This is an application/repository safety fence, not an OS security boundary against a developer manually invoking native tools. The currently accepted replacement owns routine operations. Prefer delete of closed source and tests over indefinite refusal stubs; a temporary direct refusal is justified only while imported recovery helpers or caller transition are retained. The final source change must demonstrate the concrete retained obligations and remove the obsolete instructions in place.

### Reverse-caller closure still required

Direct source inspection has confirmed the call chains above, but the incomplete connector code search cannot enumerate every reverse import or constructed command. Before commissioning deletions, inspect tracked current source plus active implementation refs for reverse imports, command names, shell subprocesses, YAML resources, dynamically formed paths and docs/CI/verification call sites. A one-off read-only source search is sufficient to start; no proprietary inventory service:

```bash
# Only tracked source; no local env files, no Docker or kubectl.
git rev-parse --show-toplevel
git rev-parse HEAD
git ls-files infra scripts tools apps .github
git grep -n -o -I -E 'infra:up|infra:plan|infra:status|infra:verify|infra:render|infra:postgres|infra:repair|infra:monitor|stack:acceptance|stack:down|dev:legacy:(status|stop)|runInfraUp|dispatchInfraCli|runPlatformPlan|buildPlatformPlan|corePhases|createKindCluster|executeReleaseClusterCreate|runDevEnvironmentLiveProgramme|infra-cli|platform-plan|kind-image-loader|dev-tilt|stack-lifecycle|OFFSCREEN_[A-Z_]+_(ENSURE|UPGRADE)|infra/platform/|infra/environments/|infra/verification/' HEAD -- package.json scripts tools apps .github infra docs ':!**/vendor/**' ':!**/.env*' ':!**/*secret*'
```

Only match tokens and file/line metadata are printed, not source line contents or untracked config. This is source search, not Docker/Kubernetes/DB access. Inspect named caller bodies on the same revision; include manifest/config references, indirect imports and constructed strings. Distinguish tests/fixtures/historical docs from callable runtime. A zero match from a known incomplete index is not proof of absence. Record exact consumers, reachable operation, owned data/effect dependencies, successor, proof and refusal/retirement decision. Do not run matched commands. Branch/worktree and owner coordination must precede edits to shared files.

## 5. Component engineering and target choices

### DEV: host processes and Compose

Keep ordinary host Next.js/NestJS and Compose project isolation. Use explicit project name and ports; never let a copied checkout reuse another checkout's identity/credentials/volume. Default PostgreSQL 18.7-trixie, 768 MiB configured cap, 40 connections, 64 MB shared buffers, work_mem 4 MB, maintenance_work_mem 32 MB. Host role separation: bootstrap owner, migrator and runtime; normal application has runtime DML, not schema change authority. Explicit migration, never boot-time implicit DDL. Keep `.env.compose` nonsecret and role-local secret files ignored/protected; do not copy credentials into app images or Web. `DEV-D01-04` adds checkout-private TLS identity and peer verification before forwarding cookies. No global trust-store change. E1 configurations must not silently become E2 Web/API identities without explicit port and TLS setup.

DEV08 is a real residual: Docker Desktop WSL2 29.9.3/Compose 5.7.0 Ubuntu-24.04 observed `desktop-linux` npipe and opaque/UNC mount representations; opaque bind hash and matching dev:ino were verified on that version, not an upstream stability guarantee. Foreign mount/engine/project/credentials rejected, PostgreSQL stop/start and two-checkout isolation passed, Redis/Temporal startup passed, Temporal stop passed. Redis stop exit 1, watcher and credential-rewrite coverage incomplete; inode replacement fails closed. Four Desktop-owned mirrors persisted after fixture cleanup. Do not delete mirrors, weaken identity, broaden endpoint trust or substitute container labels for proof. Reproduce the Redis stop phase and classify exact refusal/exit code before deciding the smallest fix. Preserve current safeguards while evaluating native configuration/immutable file alternatives only if identity maintenance is materially costly.

Optional service choices:
- Redis 8.2.11 digest-pinned; 128 MiB cap/0.5 CPU, 32 MiB maxmemory, allkeys-lru, ACL, tmpfs, no persistence. Cache only. Redis default-off and no consumer forced to start it.
- Temporal CLI 1.10.1 digest-pinned, SQLite persisted in checkout volume, project namespace, private gRPC/UI ports; 768 MiB/1 CPU. Dev-only, not production durability or HA.
- Object storage DEV06: SeaweedFS 4.54 proposed, 768 MiB/0.5 CPU. Preserve C-G01 feasibility and OBJ agreement, H02 WSL2 IPv4 NAT restriction, H03 exclusive generation, flock/attempted/ready, single CreateBucket maxAttempts=1, scoped static credentials. Do not commission a duplicate Change or change its safety terms. Deployment S3 selection/proof separate.

### INFRA: dedicated Kind/Helm deployment test

Keep a single explicit control-plane test cluster `kind-offscreen-test`, not the legacy dev/release estate. `infra/clusters/README.md` describes ordered namespace creation (`lab-postgres`, `lab-edge`, `lab-gateway`), pinned CNPG 1.30.2 and pinned Gateway API/Traefik inputs. Operator/CRD readiness before creating `lab-pg`. Single instance, 1 Gi storage, native CNPG PostgreSQL role management; DB `lab`, roles `game_migrate` (2 connections), `game_runtime` (20); superuser access disabled. Grants SQL is fresh-only. Its maintenance execution under disabled superuser access is a feasibility checkpoint, not a reason to enable superuser casually. Never replay grants on old data. Keep native default storage and inspect actual PVC ownership before any cleanup.

API/Web native Dockerfiles use Node 24.19.0 pinned base, pnpm 11.19 and Turbo 2.10.13; prune/build multi-stage, nonroot runtime, Web standalone, API contains migration CLI. Audit build context `.dockerignore` and image history using synthetic markers in an authorized test; no credentials read. Build with unique immutable BUILD_ID, load explicitly to selected Kind nodes, verify digest/ID consistency; no overwrite of reused tags. `imagePullPolicy: Never` is local test behavior, not a registry deployment strategy.

Native Helm chart owns Web/API Services/Deployments, HTTPRoute `/api` -> API:3001, `/` -> Web:3000, no default Worker. Verify actual Gateway Accepted/ResolvedRefs and route/method behavior, browser/origin/cookie protection and internal API access. Preserve process-only liveness, dependency-aware readiness, bounded startup, SIGTERM drain with 30-second pod grace; actual shutdown still needs native proof. No public Worker/DB/metrics route.

Migration Job is explicit and separate from normal release, enabled false by default; unique attempt, `backoffLimit: 0`, `activeDeadlineSeconds: 300`, compiled `packages/foundation/db/dist/src/migrations/cli.js`, expected DB/role, migrator credential. Default drain for actual DDL. Failure/unknown outcome blocks rollout; no blind retry, rollback of database, or Helm rollback across incompatible schema. Test release N -> N+1 on same database preserving state and validating migration append/no-op and real app behavior. No generic Kubernetes controller or release transaction wrapper.

### DUR / WRK / transport capabilities

DUR E2 at the current main proposes native Workflow per attempt and Activities in `packages/domain/story-play/src/{workflows,activities}`, deterministic Workflow ID, post-commit start and 60 s Schedule reconciliation, and SQL deduplication; its R1 review reopens the payload/content boundary, codec, external payload storage evaluation, Worker Versioning, continue-as-new, reset/transfer, and Usage-owned exact Run binding. The first actual host edit remains DUR-owned. The candidate must not assume IDs-only history, no codec or no external storage. See [DUR candidate](../durable-agent-execution/E2-CANDIDATE.md), [DUR owner](../durable-agent-execution/README.md) and [central convergence](../../committee/first-playable/CONVERGENCE.md). INFRA does not own business retry, dedupe, publication, billing or result custody. WRK owns native role composition, credential scope, concurrency, task queue and graceful drain; INFRA owns pod configuration, resource requests/probes and native service deployment. No idle Worker deployment or default broker. Before selecting a deployable service contract, DUR must resolve payload protection/key custody, persistence and Visibility, retention/history/storage, namespace/task-queue identity, compatibility and recovery invariants; INFRA then selects the smallest native service realization that satisfies them. SQLite dev server is not production persistence. Upstream [small self-hosted service](https://docs.temporal.io/self-hosted-guide/small-deployment) is a credible baseline to compare with the retained upstream Helm assets: one server process, PostgreSQL persistence/Visibility and optional private Web UI. Separate DBs/roles from the game database; no automatic adoption of legacy Temporal persistence or unconditional second PostgreSQL server. Exact pinned service version, schema lifecycle, resource requirements, upgrade and backup/restore proof remain open. No hosted production claim.

[WRK E2](../worker-native-transports/E2-CANDIDATE.md) proposes five native educational reference workloads in a non-production entrypoint/build; education is a legitimate named purpose, not a product workload. The infrastructure offer is separate explicit disposable Compose projects for individual laboratory services, not another product platform. Do not mount product config, use product queues/databases or extend the ordinary `dev` service set. Reuse the applicable pinned-image/config evidence, not live resources. Exact image/tag/digest, platform feasibility and installed service version proof belong to WRK/DEV/INFRA before construction. Candidate profiles:

| Lab | Native infrastructure offer | Required distinction from product |
|---|---|---|
| Temporal | Separate selected lab Temporal dev server or disposable native test service; own namespace/queue and persisted test history if needed | Never use product Workflow/Activity credentials or live product namespace. Development-server proof does not qualify deployed Temporal. |
| RabbitMQ | One maintained RabbitMQ broker image, separate vhost/user and persistent volume for restart/redelivery exercise, management UI only if needed on loopback | No old operator, shared queue, mandatory cert-manager or cross-lab effects; prove publisher confirms, acknowledgements and bounded prefetch with WRK. |
| BullMQ | Distinct Redis service, `noeviction`, native AOF persistence, named volume, explicit Lua/queue command permissions and isolated credentials | Existing cache ACL denies required scripting and its tmpfs/allkeys-lru is disposable. A key prefix is not an isolation boundary. Do not modify the cache contract to support a queue. |
| Kafka | Native single-node KRaft broker for learning partitions, offsets, groups/rebalance and replay; bounded log retention/disk and listeners | No ZooKeeper, default broker or production HA claim. Exact client/native binary and pinned broker compatibility are WRK evidence gates. |
| PostgreSQL LISTEN/NOTIFY | Disposable PostgreSQL instance and dedicated fixture roles; no new broker | A notification is not a durable queue. Exercise reconnect and authoritative rescan; dedicated listening connection; no product state or credentials. |

Use native Compose project identity and explicit service files; interpolation happens before merge per file (https://docs.docker.com/reference/compose-file/interpolation/), so an optional profile must not force unrelated variables or credentials. Keep selected lab files unreferenced by ordinary development and application release. Proposed placement, only after counterpart agreement: infrastructure manifests near the existing `infra/development/` ownership, with actual WRK educational specimen source in its selected non-production build tree. Do not create a new generic lab launcher, allocator, common transport contract or permanent platform framework. Run one bounded lab at a time by default; measure resource costs before declaring simultaneous profiles supported. See [BullMQ production guidance](https://docs.bullmq.io/guide/going-to-production) for persistence/noeviction. No construction or live permission follows from this offer.

### OBS and workstation operations

Preserve Pino structured stdout and OTel application instrumentation; export currently disabled. Candidate lean path: maintained upstream Collector, standard OTLP gRPC/HTTP 4317/4318 on private network, bounded memory/batch queues and export timeout; qualify one real trace/metric/log correlation, redaction and exporter failure not blocking user path before expanding. Do not automatically install entire historical Grafana/Prometheus/Loki/Tempo stack. Historic `infra/platform/observability/` contains vendored collector 0.183.2, Grafana 14.6.1, Loki 21.6, Prometheus 31, Tempo 3.2.1, dashboards, inventory, artifact history, custody and upgrade code. Previous bounded dev E2 acceptance is not evidence for the selected test topology. Preserve diagnostic data/retention and legitimate recovery access. Add backends only for a named operational question and resource budget; use native tools and existing telemetry, not custom telemetry protocols.

Separate `infra/monitoring/` workstation measurement (Netdata, systemd, Python collector, report/export, operation events) from app telemetry. Source-only installation evidence; no claim it is installed. Investigate existing data and operational consumers before retaining as active or retiring. Ordinary host/Docker/Kind measurement can use native facilities where sufficient; avoid always-running extra monitoring agents without demonstrated benefit.

### Backup, recovery, cost and production boundary

Development DB data may be valuable even if environment is local; explicit owner-approved `pg_dump` and role/grant inventory, restore into independent disposable DB and verify row counts plus representative invariant/content checks; no hot raw filesystem copy of PostgreSQL. Temporal SQLite needs consistent stopped copy or native export semantics; deployed Temporal persistence/visibility separate. Object data backup needs metadata/version/reference consistency with DB and checksum validation. Redis cache is disposable; BullMQ or durable queue/event log is not. Backups and restored credentials must remain private. CNPG native supported backup/PITR (e.g. maintained Barman Cloud plugin) only when a real durable estate and owner-defined RPO/RTO justify it. No claim of backup/restore success until demonstrated. No automatically scheduled destructive lifecycle.

Runbooks separate install, upgrade, stop, recovery, explicitly authorized teardown. Test cluster N and N+1 preserve same DB; cleanup only named owned resources after receipt and permission. Old environments never seized, renamed, reset or used as free test resources. Provider-free proof, no paid calls. Hosted production has additional DNS/TLS, registry, secrets, storage/backups, scaling, alerting, cost and disaster-recovery requirements; current Kind proof is not production certification. Do not add a cloud control plane in this evolution.

## 6. Resource budget and native measurement

Values below are declared caps/requests, not measured usage or guarantees of host capacity. Compose `M` values are approximate MiB for planning; check actual Docker configured bytes. No live measurement was authorized.

| Scenario | Declared service memory budget |
|---|---:|
| One default checkout PostgreSQL | 768 MiB |
| Two default checkouts | 1,536 MiB |
| One DB + Redis | 896 MiB |
| One DB + Redis + Temporal | 1,664 MiB |
| One with proposed S3 as well | 2,432 MiB |
| Two all-optional checkouts | 4,864 MiB |
| Kind steady Web + API + CNPG | 896 MiB requests / 2,560 MiB caps |
| Kind simultaneous Web/API maxSurge 1 | 4,352 MiB caps including CNPG |
| Separate migration Job | 128 MiB request / 512 MiB cap; add only when concurrent |

Kind components: Web 256/768 MiB; API 384/1024; CNPG 256/768. CPU requests Web 50m, API 50m, DB 100m. API pool max 5, one surge allows two API pods/pools = 10 connections against runtime role cap 20; count all other consumers before scaling. These numbers exclude host Next/Nest/watchers, WSL/Docker daemon/VM overhead, Kind control plane/operator/Gateway/storage/cache, build peaks and possible optional telemetry/Worker. Against the owner-described ~20 GiB WSL budget, default development should stay small; do not assume many full checkouts plus Kind are safe. Prefer explicit service activation and serialize expensive builds/native suites. No provisioned cloud service or ongoing infrastructure bill assumed.

For authorized later resource proof record idle baseline and startup/build/migration/steady/rollout/drain peaks using native Docker stats, host memory/cgroup tools and available Kubernetes metrics, plus process RSS, latency, disk/image/PVC growth, OOM/restart and connection observations. Use 1 then 2 owned checkouts; measure optional profiles separately; do not increase limits blindly. Report peak vs steady, elapsed time, sample coverage and artifacts; choose thresholds with owner based on workload evidence. Stop on identity mismatch, unexpected existing resource, exhausted headroom, unexplained restart, mutation outside scope or unknown result. Do not start new workloads to measure capacity without explicit authority.

## 7. Priority findings and documentation reconciliation

| ID | Priority | Finding and acceptance target |
|---|---|---|
| I-01 | High, source-confirmed policy discrepancy | Legacy normal activation is still exposed via `infra:up`, direct environment/cluster/service entrypoints and old authorization markers. Close ordinary activation before any inventory/tracking/runner effect, preserve specifically justified recovery; no assertion of a successful unauthorized live mutation. |
| I-02 | P1 | Current `infra/README.md` largely explains November slots; canonical development/deployment docs still describe obsolete current states/old Worker probe or older API port. Reconcile navigation and proof status, not approved intent. |
| I-03 | P1 | DEV08 partial native receipt, Redis stop failure, watcher/credential rewriting. Resolve targeted failure and outstanding native proof under DEV-D01. |
| I-04 | P1 | INFRA E1 source-built but native test platform, image, explicit migration and N->N+1 release unproven. Native qualification first; no reimplementation without reproduced defect. |
| I-05 | High for activation-capable selectors; P1 for stale reporting | The manifest still dispatches old lifecycle and selective-profile programmes through old port constructors; source routing confirmed. Retire ordinary old live selection without running constructors; preserve useful safety proof and actual recovery. Old `stack:acceptance` is not current deployment proof. |
| I-06 | P2 | Legacy platform/image/monitoring/cluster/source retirement blocked by per-resource custody and caller closure. No file removal by directory name. |
| I-07 | P2 dependency | DEV06 S3 native feasibility and OBJ agreement held; retain existing Change and its gates. |
| I-08 | Triggered | Actual DUR workload/WRK native hosting and optional lean observability; no default brokers or unused services. |

Documentation changes proposed (not applied by this candidate): the new normal entrypoint must not advertise `infra:up`, Tilt, `stack:up/reset`, `dev:new/reserve/attach`, old cluster bootstrap or historical proof as normal operations. Preserve immutable links to old operational documents for actual recovery. Proposed complete `infra/README.md` replacement outline, rather than a warning appended to the old document:

1. Start here: `docs/runbooks/development.md` for host development; `infra/clusters/README.md` and `docs/runbooks/deployment-testing.md` for dedicated Kind testing; both identify their actual proof and permission boundaries.
2. Read the current source: root Compose files and `scripts/dev.sh`/`infra/development`; native Dockerfiles; selected `kind.yaml`, CNPG/Gateway manifests and vendor pins; application chart, explicit migration Job and release values. Explain each consumer in a short table.
3. Optional facilities: Redis cache and Temporal dev source; S3 DEV06 held; no Worker image/deployment yet; OBS export off; proposed education profiles separate, not default.
4. Recovery-only navigation: existing `dev:legacy:status/stop`, legacy `stack:status/down` and relevant read-only diagnostics under existing authority; no fresh activation. Until the source closure Change lands, explicitly identify the exposed old provisioning routes as not supported ordinary operations. Retained custody is not permission to mutate; original old README preserved at [census baseline](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/infra/README.md).
5. Evidence: exact DEV08 partial native receipt, INFRA E1 source-only receipt, current `STATUS.md` and verification obligations. No full qualification claim. No new framework, status catalog or duplicate canon.

Reconcile the following owning files in place, not via a second overlay document:

| File or area | Reconciliation |
|---|---|
| `infra/README.md` | Replace ordinary entrypoint/navigation with Compose host vs dedicated Kind; short exact current source map, optional services, evidence and recovery link. Remove stale operational instructions from primary navigation only after preserving their recovery authority. |
| `infra/development/README.md`, `docs/runbooks/development.md` | Current role/port/TLS/service commands, DEV08 partial matrix, truthful Redis stop residual; no unconditional NOT RUN for proven portions or PASS for incomplete ones. |
| `docs/technical/platform/developer-environments.md` | Keep accepted E2 semantics, correct dated implementation status; separate old E1 port/current E2 identity. |
| `docs/technical/platform/deployment-and-compatibility.md` | Correct active Web/API chart and dormant Worker; explicitly distinguish source vs native; retain release and compatibility law. |
| `infra/clusters/README.md`, `docs/runbooks/deployment-testing.md` | One explicit test cluster, native commands and grants prerequisites, N->N+1 and failure fences; record proof only when actually run. |
| `docs/runbooks/{fresh-clone-bootstrap,local-development-platform,dev-worktree-stacks,kubernetes-lab}.md` and service runbooks | Classify current vs legacy recovery, stop directing fresh setup to retired slots. Preserve historical provenance/required recovery commands. |
| `infra/verification/CAPABILITIES.md`, catalog, `STATUS.md` | Map active proofs, historical evidence and refusal; no history rewrite or blanket PASS. |

## 8. Current and projected filesystem navigation

Current actual top-level shape (all descendants in TSV):

```text
compose.yaml  compose.redis.yaml  compose.temporal.yaml
scripts/dev.sh  scripts/dev-actions.sh
infra/
  README.md
  clusters/     kind.yaml + kind/{common,dev,release,manager}/
  development/  config, identity, init, redis, tests
  environments/ dev/, release/, CLI, planner, tests
  host/         OS setup/check
  images/       Dockerfile.api, Dockerfile.web, common/, development/, distribution/, release/, tests/
  monitoring/   host collector, queries, installer, tests
  platform/     common/, gateway/, postgres/, redis/, temporal/, object-storage/, rabbitmq/, observability/
  verification/ capabilities, fixtures, smoke, chaos, release, legacy lifecycle, runner
  workloads/    chart/, profiles/, tests/
```

Projected navigable active surface after approved completion/retirement (logical pruning, not a file move order; unspecified source remains until proven disposition):

```text
compose.yaml  compose.redis.yaml  compose.temporal.yaml
[compose.objects.yaml only if DEV06 lands]
scripts/dev.sh  scripts/dev-actions.sh
infra/
  README.md                 # current entrypoints + explicit recovery link
  development/              # checkout config, identity, native init, focused tests
  host/                     # only useful host prerequisites/checks
  clusters/README.md
  clusters/kind.yaml        # dedicated test cluster
  images/Dockerfile.{api,web}
  images/tests/             # native artifact contracts
  platform/postgres/        # cluster.yaml, operator pin/vendor, grants, applicable tests
  platform/gateway/         # pins/vendor/values/Gateway, applicable tests
  workloads/{chart,profiles,tests}/
  platform/{redis,temporal,object-storage,observability}/ # only selected deployment assets when needed
  verification/             # current focused tests/proof, not parallel orchestration
  [existing recovery-only source paths kept explicitly fenced until closure]
  [optional workstation monitoring if demonstrated useful]
```

Do not create a new `legacy/` migration merely for tidiness; moving source breaks callers without improving capability. A future physical removal is a small separately approved change only after exact closure, and Git history is not a substitute for live recovery access. RabbitMQ or other education assets only after an explicit use-case decision; historical custody remains until then.

## 9. Independent evolutionary work proposals

These are candidate outcomes with bounded source anchors and proof predicates, not dispatched implementation packets. No paid agent should be asked to invent the missing design or perform an open-ended investigation. Refresh affected source and settle remaining blockers here before commissioning edits.

| Proposal | Owner / bounded scope | Proof / stop conditions |
|---|---|---|
| A: Navigation and truthful status | INFRA + DEV; documentation files in §7 only | Exact current source/receipt links, commands match retained surface; no change to intended guarantees, no operational invocation; stop if an owner contract conflicts. Independently useful even if other work held. |
| B1: Disconnect generic legacy activation | INFRA + MONO. `package.json` remove `infra:up` and obsolete `infra:plan`; root command test reflects removal. `infra-cli.mjs` remove/refuse up dispatch and direct export before tracking or inventory; `infra/environments/dev/platform.mjs` and `platform-plan.mjs` retire ordinary ensure. Narrow direct Change candidate; finalize actual retained imports at readiness. | Existing fixture counters prove zero tracker, runner, inventory, spawn, registry, cluster and service invocations for retired routes, including `none/core/all` and dev/release. Unknown commands remain rejected. Existing status and named custody access unchanged. Delete functions if no retained caller; otherwise refusal until identified retention closes. No live operations. |
| B2: Disconnect remaining normal installers and old live qualification selectors | INFRA + MONO + DEV and named component owners. Exact direct routes in §4; group by connected caller boundary, not by entire directory. Preserve native vendor/manifests and existing current Compose/Kind entrypoints. | Tests invoke exact retired direct entrypoints with stubbed commands and injected runner/port counters; exit nonzero before effect. Use no real env/secret, daemon or cluster. Legacy read-only and specifically approved recovery paths retain identity/refusal tests; current native render/Compose tests still pass. Stop affected scope on real unresolved recovery need; not a claim that B1 alone closes all routes. |
| C: Complete DEV08 residual | Existing DEV owner; `scripts/dev-actions.sh`, `infra/development/docker-identity.mjs` and launcher/identity tests as indicated by reproduction; separate Redis-stop diagnostic, watcher and credential rewrite proof. | Targeted source tests for exact reproduced bug; later authorized fresh fixture only: owned stop succeeds, foreign resource refuses without effect; two-checkout isolation and role/TLS/watcher behavior. No weakening identity or broad restart. Stop on opaque mount semantics change or unowned resource. |
| D: Qualify accepted INFRA E1 | INFRA; `infra/clusters/README.md`, `docs/runbooks/deployment-testing.md`, native Dockerfiles/chart, CNPG grants, Gateway. No replacement design. | Separate authority before any install; explicit isolated target; native proof sequence §10; preserve database across N->N+1. Stop before upgrade on grant/Job unknown or migration/schema mismatch. Code changes only against reproduced defects. |
| E: Retire obsolete estate | INFRA/DEV + repository health + OBS/DB/OBJ/DUR; exact source/caller and per-resource custody ledger, then small approved deletions. | All consumers closed/replaced; retained recovery access tested non-destructively; old volumes, queues, histories, images, leases and external effects accounted for; no source deletion if unresolved. Cleanup of resources is separate permission. |
| F: Lean telemetry activation | OBS defines safe signal/export contract; INFRA config native Collector in named test profile when needed | No default exporter; bounded export/memory, private endpoint, trace/metric/log proof as applicable, privacy, failure doesn't block user work; no mandatory full stack. |
| G: First real Worker deployment | DUR/WRK decide native workload/lifecycle; INFRA adds minimal role-specific image/config/Deployment after selection | Native workflow attempt, worker polling/termination and restart, retry/idempotency/publication domain proofs owned by DUR; independent creds, bounded concurrency/resources, no public exposure or idle service. No speculative broker. |

Order: A independently; B1 and B2 are distinct bounded parts of the existing accepted cutover obligation, with shared root/CI edits serialized through MONO. B1 precedes B2 when needed to prevent competing source writers; neither confers recovery-resource deletion permission. DEV residual C independent; D after separate permission and platform preconditions; E after exact caller/custody evidence; F/G when an actual selected workload or operational requirement triggers them. DEV06 gates unchanged. WRK educational service offers can be developed only within its separate approved scope; no default activation. No new generic INFRA epic or duplicate DEV lifecycle.

B1/B2 readiness predicates: exact current `git grep` receipt and direct-call map; classification of each found consumer as current, historical, fixture or named recovery; shared-file owner agreement; no introduced route to retired normal activation; exact positive tests for retained read-only/approved recovery paths and zero-effect negatives. The generic old platform API is not itself a required recovery capability. If a necessary occupied-service maintenance operation is found, preserve only its exact guard and caller with named custodian and a removal trigger, not a blanket legacy ensure exception. Do not add a generic authorization env marker or new wrapper. Do not dispatch a paid agent to discover these decisions.

## 10. Native proof plan (NOT AUTHORIZED / NOT RUN)

| Gate | Exact purpose and evidence | Failure boundary |
|---|---|---|
| S0 source | Existing focused Compose config/identity/launcher, native image/chart, root command guard tests; render with synthetic secrets/values; inspect generated objects | No contact with live engine/cluster; no claims of runtime qualification |
| D1 DEV identity | Explicit disposable worktrees and unique ports/projects; start default only; runtime/migrator separation, cross-checkout foreign refusal, TLS peer verification before cookie forwarding | Unknown engine/bind/ownership, port conflict, credential leak -> stop |
| D2 DEV optional | Separate Redis and Temporal opt-in start/stop, Redis stop residual, watcher and credential-rewrite residual, persistence exactly as selected; S3 only after its existing gates | No collateral resource recreation or mirror cleanup; unknown outcome -> stop |
| K1 substrate | Fresh separately authorized `kind-offscreen-test` identity, operator/CRD/Gateway readiness, CNPG single instance, grants with correct authority | Never adopt old cluster; wrong DB/owner/role -> stop |
| K2 images | Build uniquely tagged Web/API, inspect image for synthetic secret marker absence, load native Kind image, verify node image identity | No reused ambiguous artifact or paid/provider credentials |
| K3 migration | Explicit migration Job, success/failure/unknown classification, correct role/db, runtime lacks DDL; prove no replay of unknown | No next deployment if result not conclusively success |
| K4 deployment N | Ordinary Helm release, ready pods, route/status, liveness/readiness behavior, auth/private boundaries, same DB | No public DB/worker/metrics exposure; no automatic recovery |
| K5 N+1 | Insert provider-free test fixture through legitimate owner, explicit compatible migration as needed, upgrade same DB, preserved fixture and rollback constraints, bounded native drain | No incompatible rollback; no data loss or speculative retry |
| R1 recovery/backup | Separate owner-approved restore test using disposable target and synthetic data; verify data, roles, references and service-specific recovery semantics | Never restore over existing data or use unidentified volume |
| P1 resource | Record budget/peak/steady per §6 at each phase | Stop before exceeding agreed resource headroom; do not seize resources |

Every receipt names exact revision, environment identity, inputs (no secrets), permitted operations, observed outputs and exit status, scope of PASS/FAIL/NOT RUN, surviving resources/custodian and follow-up. Uncertain migration or external effect remains held. Source checks cannot substitute for native vendor behavior. No proof operations in this handoff.

## 11. Shared ownership and coordination offers

| Boundary | Responsible party and permitted scope |
|---|---|
| `infra/clusters`, platform deployment manifests, pins/vendor, workload chart, Dockerfiles | INFRA; DB owns schema/migration invariants, app owners define health/contracts |
| Root Compose, `infra/development`, host launcher/TLS | DEV-D01; coordinate INFRA on shared provider images and operational docs |
| `package.json` root commands, common repo tooling, CI selection | MONO owns command/tool interface and policy; INFRA/DEV own semantic operation/refusal and test requirements. Single shared edit owner, explicit review. |
| `tools/verification` / `infra/verification` | MONO tool selection + INFRA/DEV proof semantics; domain owner for product/financial proofs; no bypass of protected guards |
| DB roles/init/grants/connection budget | DB contract; INFRA/DEV implement environment-specific projection; no startup schema mutation |
| `apps/worker`, workload source | WRK generic composition; DUR/domain workload and transaction semantics; INFRA images/resources/network only after actual workload selected |
| Redis/OBJ/OBS | Component owners specify security/data/telemetry invariants; INFRA deploys native mechanism; DEV owns optional local activation |
| Historic data/effects and old source retirement | Named resource custodians + owner, coordinated with repo-health investigation; preserve recovery until confirmed |

Counterpart convergence inputs at current main (read; offers below are not independently reviewed or accepted):
- [WRK E2](../worker-native-transports/E2-CANDIDATE.md) asks for distinct education entrypoint/build and explicitly recognizes cache Redis incompatibility. Agree in direction: separate fixture infrastructure, no default services, product credentials or product mutations. INFRA/DEV offer the §5 profiles; WRK decides the exact role/proof and pinned compatibility. DUR owns first actual host edit. Need precise profile paths, config, network, resource caps and proof before commission.
- [DUR E2 and central R1](../durable-agent-execution/E2-CANDIDATE.md) reopen content/codec/recovery: infrastructure does not fix those semantics by choosing storage blindly. Require key custody, persistence/Visibility, retention, versioning/transfer and drain requirements before selecting service config. No second Story Play workflow, no Temporal wrapper.
- [MONO Wave VII inventory](../monorepo-engineering/WAVE-VII-INVENTORY.md) classifies `infra:up` as retire/replace with explicit native install, `infra:plan` as native render/diff candidate, and old status/stop as recovery-held; INFRA specifies §4 retained/refused semantics and MONO integrates the root/CI command surface once. Do not turn `infra:plan` into another wrapper for native Helm without a demonstrated caller need. Verify shared verification selectors together.
- [Repository health](../../../undertakings/open/human-ownership-renewal/WAVE-VII-REPOSITORY-HEALTH.md) assigns infrastructure/tooling retirement to these owners, avoiding duplicate changes. Actual caller/custody decisions in this design; no parallel deletions. Projected main evaluation must retain incoming selected functions and not charge planned replacement as extra cleanup.

## 12. Professional upstream baseline

The selected direction is consistent with ordinary maintained mechanisms; these references are engineering baselines, not version-specific verification of the pinned artifacts or claims that an upstream vulnerability has been resolved.

- Docker Compose project isolation: https://docs.docker.com/compose/how-tos/project-name/ ; profiles: https://docs.docker.com/compose/how-tos/profiles/ ; networking: https://docs.docker.com/compose/how-tos/networking/ ; WSL guidance: https://docs.docker.com/desktop/features/wsl/best-practices/
- Kind native image loading and local cluster: https://kind.sigs.k8s.io/docs/user/quick-start/ ; Helm upgrade: https://helm.sh/docs/helm/helm_upgrade/ ; Kubernetes probes: https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/ ; lifecycle: https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/ ; Gateway HTTPRoute: https://gateway-api.sigs.k8s.io/api-types/httproute/
- CNPG backup: https://cloudnative-pg.io/documentation/current/backup/ ; PostgreSQL logical backup: https://www.postgresql.org/docs/current/app-pgdump.html ; Temporal development server: https://docs.temporal.io/cli/server ; Redis eviction: https://redis.io/docs/latest/develop/reference/eviction/
- RabbitMQ confirms: https://www.rabbitmq.com/docs/confirms ; Kafka documentation: https://kafka.apache.org/documentation/ ; BullMQ production Redis configuration: https://docs.bullmq.io/guide/going-to-production ; OTel Collector: https://opentelemetry.io/docs/collector/

## 13. Next owner decision

Recommendation for owner decision: retain accepted December architecture; approve navigation reconciliation A and ordinary legacy activation closure B1/B2 in principle, with implementation-ready scope contingent on exact reverse-caller evidence and named recovery obligations. No live permission, physical data disposal or blanket deletion. Native qualification remains an existing obligation, not a new redesign. Do not ratify an infrastructure evolution that assumes the open DUR payload/recovery decisions or silently narrows the WRK educational purpose. Next measurable planning milestone: exact local tracked-source reverse-caller receipt, focused B1/B2 retained/retired map, concrete source-diff proposal and MONO/DEV shared-file agreement; separate scope for any resource-custody observation, which is not authorized here. Existing candidate is usable for human navigation now; no false claim of exhaustive closure.
