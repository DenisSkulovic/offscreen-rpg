# INFRA-D01 | E1 draft: ordinary application deployment

**Status:** initial proposal, not accepted architecture. Source inspection at main `9d0ef372dd8932da86b7cc40b14de5ba806c38b9`, refreshed against `543fc28a2ed0599c750eda52542091166efdb583`. The intervening commits change documentation only, including revised OBS and AuthN proposals. No tests, renders or live operations run for this review. A full tracked tree census was obtained; transitive executable reference closure and local dirty state are not established. The exact source observations are pinned, not claims about running resources.

## 1. Selected evolution proposed

Retain the existing Kind development and release clusters, Tilt development slot management, pinned platform charts and operators. Deliver a coherent three-image application release with readable Helm Deployment and Service templates, one release HTTPRoute, explicit credentials and a separately gated migration Job. Worker is parked at zero replicas until a real compiled composition and its owned namespace/task queue are accepted; no production fixture role. Existing platform services are not reset, renamed, upgraded or broadly redesigned. E1 proves a fresh owned application deployment on existing infrastructure; warm upgrade of an occupied deployment is deliberately not selected. This is a proposed owner decision, not an instruction to destroy an occupied deployment.

```mermaid
flowchart LR
    Browser --> Gateway[Traefik / Gateway API]
    Gateway --> Web[Next.js Web :3000]
    Gateway --> API[NestJS API :3001]
    Web -->|internal session lookup| API
    API --> DB[(PostgreSQL / CNPG)]
    Temporal[Temporal server] --> DB
    Worker[Worker :3003] -->|native polling| Temporal
    Web --> Collector[OTLP Collector]
    API --> Collector
    Worker --> Collector
    Collector --> Loki
    Collector --> Tempo
    Collector --> Prometheus
```

Worker port is internal; no public ingress or mandatory Service unless an actual operational consumer requires one. Temporal server persistence and application DB use separate owned credentials/databases. Telemetry arrows are conditional on approved enrollment; Web E1 logs and process metrics only per revised OBS. No business API-to-Temporal call is invented before a real feature. Existing release Gateway `lab-edge` listener `web` is HTTP lab only; public HTTPS production exposure is not part of this evolution.

## 2. Source inventory and findings

Paths below are relative to the repository root. Size is tracked bytes at the reviewed revision, not measured reliability or authorized deletion volume. A High finding blocks only its affected scope; independent host work remains eligible under its own gates.

| Finding | Source anchor and observed behavior | Initial disposition |
| --- | --- | --- |
| I01 High: obsolete release topology | `infra/environments/release/install.sh` selects web/api/game-authority; ordinary worker install refused; `content.mjs` mandatory. `infra/workloads/chart/templates/deployments.yaml` and `services.yaml` still render authority. `infra/images/release/Dockerfile.services` still builds authority and asserts probe workflow artifact. | Replace with exactly Web/API/Worker image and workload contracts; retire mandatory demolished content, authority and probe prerequisites after closure census. |
| I02 High: transition protocol obstructs new deployment | `infra/environments/release/edge-transition.mjs` (112678 B, 2077 lines): `preflightEdgeRoute`, `captureWebGeneration`, `planEdgeGeneration`, `runPreparedEdgeTransition`, `restoreWebGeneration`, `preflightApiCompatibility`; `edge-transition.test.mjs` (77146 B); `edge-probe.mjs` (15017 B) and tests (12907 B). Installer invokes both compatibility preflight and prepared transition. | Replace warm-only mechanics with fresh-only install and native rollout; preserve essential authority, foreign-route, image and failure guarantees. |
| I03 High: stale edge | `infra/environments/release/game-edge-route.yaml`: stories/drafts/storytellers/chamber-tools/admin/terminal-auth/web-v1 paths, two response marker rules. `infra/verification/smoke/gateway/routes.yaml` competing exact `/` and broad `/api`. | Coordinate exact edge with Web/API/AuthN; remove production markers, preserve separate fixture ownership. |
| I04 High: lifecycle drift | `infra/workloads/chart/templates/_helpers.tpl` Web readiness only, release API TCP readiness; `worker.yaml` legacy `/startup`, `/ready`, `/live`. `tools/dev-environments/runtime/compile-watch.mjs` API child stop budget (10s reported in API draft) inconsistent with planned 25s drain. | Align app-specific probes and compiler supervisor without creating shared lifecycle machinery. |
| I05 High: no ordinary app telemetry admission | `infra/platform/observability/values/collector.yaml`: service `obs-e04-probe`, synthetic scope/span/log names and metric value 7. Dev overlay admits only agent POC/developer proof. | Dedicated real app lane in existing Collector; never accept synthetic shape as app contract. |
| I06 High: worker activation mismatch | `infra/workloads/chart/templates/worker.yaml` requires temporal-probe and probe-prefixed queue, disallows `default`; `infra/platform/temporal/README.md` documents release `default`. Dev graph `renderDevSlotAppGraph` asserts probe role/queue. | Agree explicit owned release namespace and task queue with WRK/TMP/platform; park until actual workload. |
| I07 Medium: indirect chart | `infra/workloads/chart/templates/_helpers.tpl` 39901 B, 1090 lines, stores complete resource bodies; wrapper files emit selected documents via `jsonFrom`. `infra/workloads/render.mjs` 24882 B. | Ordinary direct resource YAML with small real helpers; preserve meaningful binding/overlay validation. |

Further scope anchors: `infra/environments/release/rollout.mjs` (25274 B) verifies selected families, annotated image ID and actual pod images; `credentials.mjs` (19074 B) performs custody and legacy token reconciliation; `binding.mjs`, `migration.mjs`, `owned-app-resources.json` (11-entry teardown list); `scripts/repo-tools/stack-lifecycle.mjs` asserts the historical count and imports TURN03 fixture roots. `web-e1-{artifact-qualification,qualification}.mjs` and tests encode old feature/marker assumptions. `infra/images/release/{build-release-images.sh,select-affected-images.mjs,images.pin,lib-build.sh}` plus actual Docker/Kind loaders need artifact closure. `tools/dev-environments/src/application/dev-status.mjs` still probes sign-in per WEB draft. Exact tracked caller search is required before retirement; docs and historical evidence are not active dependencies merely because they contain an old name.

## 3. Fresh release versus warm transition

Proposed E1 retains Helm rendering but uses create-only Kubernetes installation (native `kubectl create`, not update-capable apply) for the fresh release. The detailed [release installation and custody refinement](RELEASE.md) owns this proposed protocol, command boundary and additional findings I08–I10. No new Helm release owner, GitOps controller or custom rollout engine. Native Kubernetes Deployment controllers own ReplicaSets, readiness and rollout status. Helm release ownership transfer is deferred. Warm changes must refuse before mutation until a separately reviewed upgrade contract exists; normal rolling updates do not establish application/schema compatibility or reverse external effects. Do not silently drop old safeguards on still-supported paths. No automatic adoption, blanket deletion, reset, rollback or legacy recovery. A failed install reports residual owned resources and stops. A subsequent recovery or cleanup needs its own exact authorization.

The release entrypoint must establish these ordered postconditions:

1. Explicit authorized context/target and platform identity; same host edge lock as competing writers (`edge-route-lock.sh`, canonical owner-private FD9 flock; not a cross-host distributed lock). Any additional shared writers must be accounted for. No ambient kubectl.
2. Before app mutations, authoritative observation of intended resources, ownership, namespace/selector/route conflicts and absence of occupied legacy/foreign/partial state. Unreadable/ambiguous is not absence. Existing platform objects are not app resources. Refuse rather than adopt; concurrent foreign writer risk must be addressed by effective authorization/exclusive operator scope, not asserted from flock alone.
3. Verify exact selected image artifact identities and authorized node availability. Prefer immutable generation identity supported by existing distribution; local Kind image ID and registry manifest digest are not interchangeable. No tag-only success, fallback builds or silent cross-context reuse.
4. Prepare only approved required credentials; retain create/reuse verification, secret custody, redacted reporting, separate runtime/migration DB roles and no implicit rotation. No obsolete authority tokens, legacy S3 content prerequisites or OAuth credentials in Web/Worker. Keep approved object storage available for future real consumers.
5. Run exact DB-owner migration Job only when required by selected deployment; verify successful intended artifact/schema target, no repeated unknown mutation, no app startup migration. DB owner determines schema/history/reset policy; no independent database reset permission here.
6. Render, validate, and create the scoped app resources using native tooling. Wait for rollout and verify current-generation ready endpoints/image identity before exposing success. For parked Worker verify zero desired/actual consumers, not a fictional ready Worker. Apply the approved route in coherent order and verify current-generation Accepted/ResolvedRefs for intended parent and Gateway Programmed, plus real HTTP behavior. No response marker dependency.
7. On failure report actual residuals, no automatic destructive recovery. Maintain separate operator teardown allowlist and exact ownership checks, not a numeric count or name alone. Account for legacy residuals without deleting them.

Existing transition safety may only be retired once all its active callers and responsibilities are accounted for. Keep the platform Gateway chart/CRDs and independent smoke fixtures; never install both competing routes on the same listener. Smoke teardown remains separately authorized.

## 4. Gateway and AuthN seam

Final proposed browser exposure after coordinated A1 cutover:

| Method | Path | Backend |
| --- | --- | --- |
| GET | `/api/me` | API |
| POST | `/api/auth/sign-in/social` | API |
| GET | `/api/auth/callback/github` | API |
| POST | `/api/auth/sign-out` | API |
| Normal page/asset methods | `/` and Web paths | Web |
| Any | Other `/api` paths, retired paths, API operational routes, Worker | No public API upstream; reject via appropriate native boundary |

Local/dev use native Next rewrites and the minimum necessary refusal; release Next artifact has zero API rewrites. Direct Web must not accidentally expose a second API route. API remains authoritative for exact path/method, input and auth; Gateway is not authorization. Gateway API Exact and HTTP method matches are preferred, subject to actual pinned Traefik support (method match is extended). If method matching is unsupported, use exact paths with authoritative API method refusal and obtain counterpart agreement; no custom router. Prove real encoded/near-prefix, wrong method, unknown and retired path handling, including fallback Web and competing routes. Do not invent a public `/api/v1` until a feature exists. Retain the legacy auth bridge and public live/ready compatibility only while an actual consumer needs them; final API probes are direct-Service. Resolve WEB's compatibility offer vs API's direct-only proposal before route cutover. No public `get-session` or generic auth prefix after A1.

Revised AUTHN at refreshed HEAD distinguishes private HTTP lab/dev peer attribution (validated socket peer; shared proxy bucket acceptable, ignore untrusted forwarded IP) from public HTTPS (proven trusted proxy chain and effective direct bypass protection). API overwrites/removes inbound `x-offscreen-client-ip`; no trust-all or guessed hop counts. Public activation held until actual peer custody, body/receive limits, provider settlement and aggregate API/DB admission are proven. Current Gateway is HTTP lab only; do not broaden exposure or add public TLS infrastructure by reflex.

## 5. Manifest and lifecycle convergence

See [WORKLOADS.md](WORKLOADS.md) for the refined chart, native rendering and explicit dev-slot/parked-Worker contract at `435454e6877f070415e82f48b0ac0cfa58b8c86a`. It adds High finding I11 (parked Worker/retired graph) and supersedes old probe and shutdown assumptions. Retain existing chart and profile paths. Prefer direct `web-deployment.yaml`, `api-deployment.yaml`, `worker-deployment.yaml`, `web-service.yaml`, `api-service.yaml`, `migration-job.yaml` and one `httproute.yaml` (or existing route path, but only one owner). Small `_helpers.tpl` for genuinely shared labels/naming/security, schema for actual values. Avoid new generic chart framework. Preserve identities where compatible; no cosmetic namespace migration. Keep nonroot, no escalation, dropped capabilities, RuntimeDefault seccomp, disabled automatic service account tokens and least credentials. Preserve slot-specific namespace, SQL/S3/Temporal tenant, image aliases, cookie prefix and selected lease. Tilt owns dev activation; release installer owns release activation. No broad dev lifecycle redesign.

Initial values from current source and counterpart proposals (unmeasured):

| Setting | Web | API | Worker |
| --- | --- | --- | --- |
| Port | 3000 | 3001 | 3003 internal |
| Startup | `/healthz/live` | `/api/health/live` | `/startupz` |
| Liveness | `/healthz/live` | `/api/health/live` | `/livez` |
| Readiness | `/healthz/ready` | `/api/health/ready` | `/readyz` |
| Startup period/timeout/failures | 5s/2s/12 release, 24 dev | 5s/2s/24 | 5s/2s/24 candidate |
| Liveness period/timeout/failures | 10s/2s/3 | 10s/2s/3 | 10s/2s/3 candidate |
| Readiness period/timeout/failures | 5s/2s/2 | 10s/6s/1 | 2s/1s/2 candidate |
| Release grace | 30s | 30s | 45s candidate |
| Dev grace | 30s | 45s | 60s candidate |
| Release memory request/limit | 256/768 MiB | 384/1024 MiB | 256/768 MiB |
| Release CPU request | 50m | 50m | 100m |

One of each active consumes 896 MiB requested and 2560 MiB memory limits excluding platform/overlap. E1 starts Web/API at one replica with Worker parked at zero in both profiles (release 640 MiB requested/1792 MiB limits, dev 768 MiB requested); test overlap/two replicas when authorized. Don't impose arbitrary CPU limits or dev compiler memory caps. Count replica overlap and other pools when sizing DB (API draft max 5 per pod, subject to DB renewal). Web native shutdown, no custom handler or default preStop delay. API revised fixed 30s process startup and 25s absolute drain without propagation sleep, then 5s pod reserve; reconcile compile-watch API allowance 30s + 5s force exit within 45s pod grace. Worker provisional 35s app deadline inside 45s release grace; native SDK grace, cleanup and telemetry all fit inside it. Readiness alone never stops polling; app owns process drain, TMP owns native worker/connection lifetime. Liveness independent of remote dependencies. Dev HMR and child exit need native witnesses; no inferred timing guarantee. API readiness timeout follows current proposed DB check; revisit with DB owner. Binding Worker metrics law remains in force until explicit owner amendment.

## 6. Application observability

Revised OBS-D01 selects one existing Collector Deployment with a dedicated application OTLP gRPC lane (candidate port 4337), not node stdout harvesting or a sidecar. Pino stdout remains local; direct native OTLP is the one central log path. Web exports logs/process metrics only in E1; no automatic Next traces or guaranteed final flush. API/Worker use explicit privacy-safe native spans when actual operations exist; no dummy feature. Native Temporal metrics use approved identity and bounded tags, no duplicate scrape of same signals. OBS proposes amending Worker operational surface law so selected OTLP or internal `/metrics` may be used, never both for same signal; owner ratification required. Do not override the law silently.

Use native OTLP receivers, memory limiter, verified metadata, necessary native filter/transform defense in depth, batch and bounded export queues to existing Loki, Tempo and Prometheus. Preserve all five backend histories/PVCs, existing synthetic and developer lanes at first if active consumers require them; no permanent synthetic contract for applications. No widening existing filters, broad host mounts, raw stdout capture, broad RBAC or public OTLP. Later retire obsolete verification lanes only after closure and explicit approval. Dedicated app Service/port private, deployment identity trusted, no conflicting per-signal env overrides. Source privacy mandatory before emission; Collector is not a substitute. Actual CNI enforcement/approved authenticated transport and confidentiality must be demonstrated; ClusterIP or self-asserted service.name alone is not sender authorization. Hold centralized export disabled until verified. Separate source signal proof from Collector/backend delivery and storage/upgrade custody. Existing platform observability installers and native-service scrape jobs stay outside broad redesign.

## 7. Ownership and coordination

| Owner | Contract | Not its responsibility |
| --- | --- | --- |
| WEB-D01 | Native Next config/rewrites/Proxy, health, standalone lifecycle | Gateway writes or rollout |
| API-D01 | Native HTTP/auth mount and admission, health, process shutdown | Kubernetes orchestration or DB pool internals |
| WRK-D01 | Role composition, bounded intake, worker process lifecycle | Namespace provisioning or SDK resource internals |
| TMP-D01 | Native Temporal SDK connection/worker lifetime | Server Helm or app process management |
| AUTHN-D01 | Auth config/session authority, exact routes, cookie/origin | Credential provisioning or separate limiter |
| OBS-D01 | Safe application signals, SDK and source privacy | Collector release/storage custody |
| DB owner | Pool, schema registry, migration command and DB guarantees | Migration Job scheduling or app deployment |
| INFRA-D01 | Workload/chart profiles, image deployment, Gateway, credential injection and platform/Collector binding, scoped release/slot graph convergence | Product behavior or application lifecycle implementation |

Single shared writer for chart, release installer, route and Collector values. App owners supply exact contracts and may build independent host-only slices; jointly map any already proposed overlapping Change before commission. No global barrier or duplicate design. Retain Kind, CNPG, upstream Temporal Helm, Traefik, S3 and dev-slot capabilities; Redis/RabbitMQ opt-in, not E1 app requirements. Host monitoring, platform installer internals, persistent infrastructure redesign, warm upgrades, GitOps, public production hosting and autoscaling deferred.

## 8. Next investigations and gates

Before design acceptance: exact tracked executable census across package scripts, installer/rollout/test entrypoints, image graph, dev slot graph and legacy acceptance commands; distinguish history from live consumers. Confirm current pinned Kubernetes/Gateway/Traefik/Helm native behavior and relevant OTel chart options from primary documentation and focused offline specimens where needed. Resolve fresh-only operation refusal and residual recovery policy, exact image identity and owned namespace/queue, route-method capability and normalization, public health retirement, lifecycle/probe values, DB migration/credential contract, approved collector sender boundary, and worker metrics law with counterparts. Record accepted alternatives and any material unresolved issue, not a new framework or registry.

Proposed source workstreams (not Changes): three-image/chart shape; fresh release and caller retirement; coordinated edge and lifecycle convergence; application Collector lane. Partition by real shared files and atomic safety boundaries after acceptance. No broad deletion based on size. Preserve unrelated work and historical evidence.

Focused proof after authorized construction: Helm lint/render dev/release exact resource identity, no obsolete active artifact/route/credential references, failure/refusal before mutations for wrong context/foreign/occupied/unknown/lock contention, migration failure blocks app activation, verified image identity/rollout, route positives and wrong method/encoded/unknown/fixture conflict negatives, no public worker/operational or raw auth token route, correct dev two-slot binding/HMR/child stop, native three-app shutdown and readiness behavior, telemetry privacy at source and actual backend delivery with isolation/no duplication/outage bounds. Test-only fixtures do not enter production artifacts. Separate offline source checks, native disposable qualification and owner acceptance; live operations require explicit authorization. Independent design review and owner ratification are still pending. No implementation packet, source edit or cluster action authorized by this draft.
