# INFRA-D01 | E2 operational ownership investigation

**Status:** Wave VII owner-assigned investigation; first candidate, not ratified, not construction-commissioned. DEV-D01 E2 remains its existing independent development owner.  
**Baseline:** `DenisSkulovic/offscreen-rpg`, `main`, `a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6`.  
**Authority:** read-only source investigation; no local resource/credential inspection, installation, migration, cluster mutation, teardown or destructive test.  
**Recommendation:** retain December architecture; complete operational qualification and reconcile the residual November estate. No new infrastructure framework.

## 1. Evidence and limits

The recursive Git tree returned untruncated (3,078 entries including directories); the companion `SOURCE-INVENTORY.tsv` enumerates all 526 tracked files under `infra/`. Counts are file counts, not measures of active complexity. The census includes vendor files, tests, fixtures and documentation. Exact path inventory is complete for this revision; individual file disposition and reverse-consumer closure are not. Area-derived entries deliberately say provisional; absence of a caller in this investigation is not proof of dead code. Selected source, contracts, rules and receipts were inspected; not every historical receipt, file body or transitive/dynamic caller was reviewed. Local worktrees, branches not on main, container identity, cluster state and actual data custody are unobserved. Neither source acceptance nor a receipt for an earlier environment establishes current live state. No native test was run here.

Repository authority: `AGENTS.md`, `CHATGPT.md`, `.agents/rules/{architecture-boundaries,stack-server,stack-data,verification,work-authority,target-driven-renewal,review-policy}.md`, `.agents/references/planner-investigation-standard.md`, `work/WORK-TAXONOMY.md`, `REPOSITORY-STRUCTURE.md`. Use native mainstream mechanisms, preserve financial/data/permission guarantees, and distinguish design, construction, independent review and native proof. The 5 December simplification law prohibits silently reducing owner-approved outcomes. This dossier records recommendations and gates rather than changing canonical requirements.

Relevant source authorities at the baseline:
- [Archived INFRA-D01](https://github.com/DenisSkulovic/offscreen-rpg/tree/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/archive/application-deployment): E1 source accepted, native proof outstanding.
- [DEV-D01 E2](https://github.com/DenisSkulovic/offscreen-rpg/tree/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/development-platform-services): existing owner; E2 accepted at `0a725f19a0d4fb85e6a278f85a3596459672bdba`; later changes must be reconciled with receipts.
- [DEV-D01-08 proof](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/changes/archive/2026-12/other/2026-12-05--dev-d01-08-desktop-bind-identity/PROOF.md): partial native evidence, tested `5906ec959`.
- [DEV-D01-06](https://github.com/DenisSkulovic/offscreen-rpg/tree/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/changes/open/development-platform-services/dev-d01-06-object-store): C-G01 native feasibility and OBJ agreement remain held.
- `work/designs/archive/observability/`, `work/designs/archive/worker-pod/FIRST-WORKER.md`, `work/designs/open/durable-agent-execution/E2-CANDIDATE.md`: observability, generic worker and prospective durable workload contracts respectively.
- `docs/technical/platform/{developer-environments,deployment-and-compatibility}.md`, `docs/runbooks/{development,deployment-testing}.md`, `infra/{README.md,development/README.md,clusters/README.md}`: canonical intent vs operational navigation needing reconciliation.

Classification vocabulary: **ACTIVE** current selected source/entrypoint; **SOURCE-ONLY** constructed target awaiting native qualification; **RECOVERY** necessary until custody and caller closure prove otherwise; **FUTURE** accepted/selected capability not activated or proposal explicitly pending; **RETIRE-CANDIDATE** possible obsolete mechanism, not permission to delete; **MIXED/UNRESOLVED** individual callers and custody not resolved. A test or vendored artifact is not a running component. No specific file is certified ownerless by this first pass.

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

External census is selected anchored routes, not exhaustive. Before any retirement/implementation commission, inspect current main and active implementation branches for reverse imports, command names, shell subprocesses, YAML resources, dynamically formed paths and docs/CI/verification call sites. A one-off read-only source search is sufficient to start; no proprietary inventory service:

```bash
# Only tracked source; no local env files, no Docker or kubectl.
git rev-parse --show-toplevel
git rev-parse HEAD
git ls-files infra scripts tools apps .github
git grep -l -I -E 'infra:up|infra:verify|infra-cli|platform-plan|kind-image-loader|dev-tilt|stack-lifecycle|infra/platform/|infra/environments/|infra/verification/' HEAD -- package.json scripts tools apps .github infra docs
```

Inspect named caller bodies on the same revision; include manifest/config references, indirect imports and constructed strings. Record exact consumers, reachable operation, owned data/effect dependencies, successor, proof and refusal/retirement decision. Do not run matched commands. Branch/worktree and owner coordination must precede edits to shared files.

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

At baseline DUR E2 candidate is not ratified. Candidate `d55b89ac9` selects native Workflow per attempt and Activities in `packages/domain/story-play/src/{workflows,activities}`, deterministic Workflow ID, post-commit start and 60 s Schedule reconciliation, SQL deduplication, ids/digests only in workflow history, `patched()` versioning. Infra must not own business retry, dedupe, publication, billing or result custody. WRK composes actual role and native SDK; separate credential scope, concurrency, task queue and graceful drain. INFRA owns pod config/resource requests/probes and native service deployment. No generic Worker abstraction, idle Worker deployment or new broker until a named consumer exists. DUR must settle service/persistence/namespace/visibility/retention and shutdown requirements before INFRA native chart selection; SQLite dev server is not production deployment.

RabbitMQ, Kafka, BullMQ are possible optional learning/consumer profiles, not base platform:
- RabbitMQ: native broker, acknowledgements/publisher confirms, bounded prefetch, retry/DLQ only for actual queue semantics. Historical operator/cert-manager/vendor and existing queues are custody-held until inventoried.
- Kafka: native single-node test only when event log, partitions, consumer offsets/replay and throughput justify it. No speculative always-running Kafka.
- BullMQ: library on a distinct appropriately persistent Redis with `noeviction`; never reuse the disposable cache configuration. Its durability, retry and dedupe guarantees require explicit consumer design.
- Compare to simpler SQL polling/outbox where it actually meets the use case. No universal transport interface and no production dependencies merely for education. Any educational profile explicit opt-in, provider-free/synthetic, isolated, separately approved.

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
| I-01 | P0 investigate (potential High) | `infra:up` remains in root and retained-command test; legacy provisioning planner still reachable. Prove refusal before any mutation on ordinary route and direct bypasses, while preserving specifically approved recovery. No assertion that current downstream guards permit a forbidden live mutation. |
| I-02 | P1 | Current `infra/README.md` largely explains November slots; canonical development/deployment docs still describe obsolete current states/old Worker probe or older API port. Reconcile navigation and proof status, not approved intent. |
| I-03 | P1 | DEV08 partial native receipt, Redis stop failure, watcher/credential rewriting. Resolve targeted failure and outstanding native proof under DEV-D01. |
| I-04 | P1 | INFRA E1 source-built but native test platform, image, explicit migration and N->N+1 release unproven. Native qualification first; no reimplementation without reproduced defect. |
| I-05 | P1 | Legacy verification selectors and fixtures still represent dev-slot lifecycle; trace reachable operations before normal use, preserve current useful negative proof. |
| I-06 | P2 | Legacy platform/image/monitoring/cluster/source retirement blocked by per-resource custody and caller closure. No file removal by directory name. |
| I-07 | P2 dependency | DEV06 S3 native feasibility and OBJ agreement held; retain existing Change and its gates. |
| I-08 | Triggered | Actual DUR workload/WRK native hosting and optional lean observability; no default brokers or unused services. |

Documentation changes proposed (not applied by this candidate):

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
| B: Close legacy activation | INFRA with MONO; `package.json`, `infra-cli.mjs::runInfraUp`/dispatch, `platform-plan.mjs`, root command test, old direct installers, verification catalog/aliases. First settle exact bypass closure and legitimate recovery operations. | Ordinary legacy provisioning refuses before runner/spawn/resource observation with injected counters proving zero calls; unknown target refuses; approved recovery commands retain unchanged fences and behavior; source-only tests. Do not disable needed recovery or remove a guard. Stop on active consumer or unresolved data obligation. No actual live test. |
| C: Complete DEV08 residual | Existing DEV owner; `scripts/dev-actions.sh`, `infra/development/docker-identity.mjs` and launcher/identity tests as indicated by reproduction; separate Redis-stop diagnostic, watcher and credential rewrite proof. | Targeted source tests for exact reproduced bug; later authorized fresh fixture only: owned stop succeeds, foreign resource refuses without effect; two-checkout isolation and role/TLS/watcher behavior. No weakening identity or broad restart. Stop on opaque mount semantics change or unowned resource. |
| D: Qualify accepted INFRA E1 | INFRA; `infra/clusters/README.md`, `docs/runbooks/deployment-testing.md`, native Dockerfiles/chart, CNPG grants, Gateway. No replacement design. | Separate authority before any install; explicit isolated target; native proof sequence §10; preserve database across N->N+1. Stop before upgrade on grant/Job unknown or migration/schema mismatch. Code changes only against reproduced defects. |
| E: Retire obsolete estate | INFRA/DEV + repository health + OBS/DB/OBJ/DUR; exact source/caller and per-resource custody ledger, then small approved deletions. | All consumers closed/replaced; retained recovery access tested non-destructively; old volumes, queues, histories, images, leases and external effects accounted for; no source deletion if unresolved. Cleanup of resources is separate permission. |
| F: Lean telemetry activation | OBS defines safe signal/export contract; INFRA config native Collector in named test profile when needed | No default exporter; bounded export/memory, private endpoint, trace/metric/log proof as applicable, privacy, failure doesn't block user work; no mandatory full stack. |
| G: First real Worker deployment | DUR/WRK decide native workload/lifecycle; INFRA adds minimal role-specific image/config/Deployment after selection | Native workflow attempt, worker polling/termination and restart, retry/idempotency/publication domain proofs owned by DUR; independent creds, bounded concurrency/resources, no public exposure or idle service. No speculative broker. |

Order: A independently; B/I-05 closure investigation and DEV residual C in parallel with no shared-file collision; D after separate permission and known platform preconditions; E after evidence/custody; F/G only triggered by actual selected workload or operational requirement. Existing DEV06 held gates remain unchanged. No new generic INFRA epic or duplicate DEV lifecycle.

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

Counterpart offers (not delivered, accepted or independently reviewed):
- DUR/WRK: identify first actual workload and resource/namespace/persistence/visibility/credentials/drain contract; no new default transport, no business semantics in infra. Offer isolated educational profiles only if separately commissioned.
- MONO: classify `infra:up`, `infra:verify`, legacy stack/dev status/stop and root/CI/verification aliases. INFRA specifies retained/refused semantics, MONO integrates command changes once. Do not create another CLI to standardize native commands.
- Repository-health owner: use exact census and custody statuses; INFRA owns infrastructure retirement decisions, shared inventory can be reused. No parallel deletions.

## 12. Professional upstream baseline

The selected direction is consistent with ordinary maintained mechanisms; these references are engineering baselines, not version-specific verification of the pinned artifacts or claims that an upstream vulnerability has been resolved.

- Docker Compose project isolation: https://docs.docker.com/compose/how-tos/project-name/ ; profiles: https://docs.docker.com/compose/how-tos/profiles/ ; networking: https://docs.docker.com/compose/how-tos/networking/ ; WSL guidance: https://docs.docker.com/desktop/features/wsl/best-practices/
- Kind native image loading and local cluster: https://kind.sigs.k8s.io/docs/user/quick-start/ ; Helm upgrade: https://helm.sh/docs/helm/helm_upgrade/ ; Kubernetes probes: https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/ ; lifecycle: https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/ ; Gateway HTTPRoute: https://gateway-api.sigs.k8s.io/api-types/httproute/
- CNPG backup: https://cloudnative-pg.io/documentation/current/backup/ ; PostgreSQL logical backup: https://www.postgresql.org/docs/current/app-pgdump.html ; Temporal development server: https://docs.temporal.io/cli/server ; Redis eviction: https://redis.io/docs/latest/develop/reference/eviction/
- RabbitMQ confirms: https://www.rabbitmq.com/docs/confirms ; Kafka documentation: https://kafka.apache.org/documentation/ ; BullMQ production Redis configuration: https://docs.bullmq.io/guide/going-to-production ; OTel Collector: https://opentelemetry.io/docs/collector/

## 13. Next owner decision

Accept or amend the investigation direction: **completion, qualification, clear navigation and evidence-based retirement, not a second rewrite.** Approve candidate navigation/retirement recommendations individually before implementation where approval is required. Native authorization remains separate. Current blocking evidence for implementation-ready retirement is exact reverse-caller and custody closure; for DEV/INFRA native work it is the existing residual/permission gates; for future DUR/WRK it is workload/architecture selection. The human-facing file census is usable now. This candidate deliberately does not pretend those gates are closed.
