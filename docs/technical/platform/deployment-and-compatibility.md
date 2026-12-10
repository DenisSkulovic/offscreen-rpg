# Deployment and compatibility

This page describes the retained deployment boundaries, not a new game architecture. Current application code and the actual rendered manifests determine what is runnable. Product requirements live in [product](../../product/README.md).

## Ratified INFRA-D01 deployment target (2026-12-03)

Owner accepted [INFRA-D01 E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/application-deployment/E1.md) and [DEV-D01](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/development-environments/README.md) at `65840316a57b62be671e83af1ce99b8863bfae2c`. The [focused independent verdict](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/reviews/foundation-renewal/infra-dev-focused-review-b06bf0574.md) at `b06bf0574` found no Critical or High; the author corrected its conditions and the owner confirmed Temporal retention. This is the selected target, not a claim that source, native qualification or deployment is complete. Older descriptions below remain source/recovery context, not requirements to perpetuate the legacy topology. Preserve applicable data, security, migration, spend and operational guarantees until their safe replacement is proven.

- Ordinary development uses host framework processes and independent Compose backing services; no daily Kubernetes dependency. One separately invoked, dedicated one-node Kind `offscreen-test` cluster is the deployment-testing target. The old release and manager estates are the previous implementation of the release environment, recovery-only and protected from adoption/reset/deletion until a release design converges. Deployment testing is a narrow rehearsal of the application release path, not the release environment itself.
- Owner direction (2026-12-07, not yet a ratified design): the release environment is a Kind cluster running the whole infrastructure as a real company would, with observability retained outside the cluster's failure domain. See [release environment](../../../work/backlog/release-environment/PROPOSAL.md). The bullets below describe the ratified test-cluster slice and do not decide release scope.
- Native pinned upstream CNPG and Traefik/Gateway configuration, immutable Web/API images loaded by native Kind, a plain Helm chart with Web/API Deployments and Services and one HTTPRoute (`/api` to API, `/` to Web). No Worker template until a real workload; no custom renderer, installer, registry or release state machine. API owns exact endpoint/method admission; no release Web API rewrite; health is internal. Keep native probes, resource bounds, nonroot execution and actual graceful drain.
- Explicit migration Job from the same immutable API image, separately rendered and created before Helm upgrade; separate migrator/runtime credentials, exact DB identity, native advisory lock, reviewed append-only history, grants, confirmed schema and settlement. Default stop affected writers for actual DDL unless compatible/no-op is established; never proceed on uncertain result or perform blind replay, automatic DB rewind or incompatible Helm rollback. Native Helm upgrade on the same owned DB from N to N+1, focused smoke; application release excludes migration Job. No automatic startup DDL.
- Redis and Temporal remain selected foundations. Redis rework is separately owned; native Temporal service and actual native Worker activate with the first real workflow, with independent persistence, credentials, resource limits and histories. S3 activation deferred; RabbitMQ/operator retirement is proposed and separately decided. Central telemetry is optional, private and safe; preserve Pino/OTel and source privacy. No mandatory idle infrastructure.
- Actual caller/resource census, legacy data/effect disposition, exact counterpart convergence, provider-free native proof, separate commission and operation permission remain required. Do not remove historical recovery capability while obligations remain. No construction or live operation authorized by this promotion.

## Current deployment boundary

The intended application set is Web (`apps/web`), API (`apps/api`) and Worker (`apps/worker`); the deployable chart is narrower. Source and native proof are distinct: the chart is source-checked, and native deployment on the test cluster is NOT RUN.

- The chart in `infra/workloads/chart/` renders Web and API Deployments and Services, one HTTPRoute and the migration Job. It has no Worker and no `game-authority` template.
- Web: Next.js standalone build; the release edge does not rewrite API paths. Keep build/runtime profile agreement.
- API: NestJS authentication, identity and health. Database and authentication configuration are explicit; no legacy gameplay service is implied.
- Worker: dormant. `apps/worker` is a composition root with no workload that fails closed; it has no image or deployment. See [Worker README](../../../apps/worker/README.md).
- The old `game-control`, `game-executor`, `game-relay`, `game-authority` and `game-worker` workloads and the six-role chart are retired. Historical cleanup allowlists remain necessary for resources already created; removing source is not authorization to delete those resources.

## Environment execution

| Purpose | Current entry point | Boundary |
| --- | --- | --- |
| Source-only work | Package scripts, focused checks | No cluster or credentials needed by default |
| Host development | `pnpm dev:setup`, `dev:db`, `dev:migrate`, `dev`, `dev:stop`, `dev:service` ([development.md](../../runbooks/development.md)) | Native host processes and checkout-local Compose services; no Kubernetes |
| Deployment testing | [deployment-testing.md](../../runbooks/deployment-testing.md), [infra/clusters/README.md](../../../infra/clusters/README.md) | Dedicated `kind-offscreen-test` cluster; separate authority; native NOT RUN |
| Legacy recovery | [infra/README.md](../../../infra/README.md#recovery-only-navigation) | Read-only inspection and owned stop of the previous release estate; no activation |
| Verification | `pnpm verify`, `pnpm infra:verify` | Selected isolated checks, not default application startup |

See [developer environments](developer-environments.md) and [verification](verification-programmes.md). Check current commands and admission before use; these links do not grant permission to provision or reset anything.

The platform is independent of application activation. Keep explicit environment profiles and pinned service-specific manifests/Helm configuration. PostgreSQL, object storage, Temporal and gateway use pinned service-specific manifests and installers; the generic environment planner is exposed but not supported (see the infra recovery navigation). Optional Redis, RabbitMQ and observability must not silently become required dependencies. Temporal Helm owns its own schema lifecycle; application migrations are separate. Reuse compatible owned resources, distinguish absent from unreadable, and refuse incompatible or unknown state. Never automatically adopt, rotate credentials, replay schema hooks or delete storage to repair a failed startup.

## Application workloads and images

The native chart in `infra/workloads/chart/` is the render authority; the retired `infra/workloads/render.mjs` and six-role profiles no longer exist. Helm rendering is not a second application deployment controller. Keep chart inputs, image references, namespaces, selectors, service accounts, ports, resource limits and migration ordering consistent. No reintroduction of retired app identities as active workloads without an explicit design decision.

Use the pinned workspace toolchain and lockfile, explicit build/runtime dependency closure, and the actual Dockerfile COPY inputs of `infra/images/Dockerfile.{api,web}`. Verify the image identity on every required Kind node before use; a matching tag alone is not evidence. Do not silently substitute stale artifacts. Do not claim a green HTTP probe proves the compiled source generation or every dependency.

No Worker image, Deployment or health listener exists; `apps/worker/dist/main.js` exits 1 (`apps/worker/README.md`). When a real Worker workload is selected, it must preserve readiness withdrawal and graceful drain; its sizing is not yet measured. The earlier qualification figures remain evidence in the WORKER-07D receipt below.

## Deployment sequencing and database compatibility

- Use a single authorized release install/rollout owner. Verify exact environment, resource ownership, credentials and image identity before mutation. Read existing secret projections without echoing values; create only confirmed absence, refuse mismatches and unreadable state. No silent fallback to owner credentials or foreign services.
- Review migration SQL and historical journal, apply migrations with the migration identity, verify the resulting ledger and admit runtime only with the intended schema and runtime role. Keep old/new application compatibility for rolling updates. Expand, roll out compatible readers/writers, perform bounded resumable backfill, validate, then contract only after obsolete consumers are retired. Never rewrite historical SQL or treat destructive rollback as routine recovery.
- An uncertain mutation or migration result requires observation/reconciliation, not blind repetition. Preserve tenant data, storage, and unrelated resources. Application stop, release teardown and destructive reset have distinct authority.
- The database release-security gate remains in [database infrastructure](database-infrastructure.md). Do not expose real customer data or enable an unqualified separated release. Hosted deployment requires reviewed TLS, DNS/origin/cookie and network boundaries, scoped credentials, backups and restore, connection/resource capacity, monitoring and real release acceptance. Local Kind is not hosted production proof.

## Evidence and local checks

Use `pnpm workload:check` for source render tests and current package-specific build/typecheck/test scripts. Native affected selection (`turbo run <tasks> --affected` with `TURBO_SCM_BASE`/`TURBO_SCM_HEAD`, `--dry=json` for a plan) is a local optimization: divergent or rewound history, files outside workspaces and global inputs, and taskless workspaces can give incomplete or empty plans, and an empty plan is never acceptance evidence. Run the full commands and the applicable explicit checks when it cannot establish sufficient scope; [ENGINEERING](../../../ENGINEERING.md) states the cases. See the [verification policy](../../../.agents/rules/verification.md).

The 2026-12-03 Worker native qualification (WORKER-07D) observed `workerProbe` return `pong` and a graceful scale-to-zero/replacement scenario complete the same Run ID on Activity attempt 1. This was an isolated dev-cluster qualification of a pinned image, not release activation, hard node failure, server failover, arbitrary domain effects, or full application deployment. [Exact receipt](../../../work/sessions/entries/2026-12-03/worker--native-k8s-qualification--WORKER-07D.md). No new runtime proof is established by this documentation rewrite.

Historical architecture and acceptance programmes are recoverable at [the pre-rewrite revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/c22c0f4140955ed575e6301829c4ddd285e29def/docs/technical/platform/deployment-and-compatibility.md). Retired campaign/chamber designs are not current implementation instructions.
