# Deployment and compatibility

This page describes the retained deployment boundaries, not a new game architecture. Current application code and the actual rendered manifests determine what is runnable. Product requirements live in [product](../../product/README.md).

## Ratified INFRA-D01 deployment target (2026-12-03)

Owner accepted [INFRA-D01 E1](../../../work/designs/archive/application-deployment/E1.md) and [DEV-D01](../../../work/designs/archive/development-environments/README.md) at `65840316a57b62be671e83af1ce99b8863bfae2c`. The [focused independent verdict](../../../work/designs/committee/foundation-renewal/infra-dev-focused-review-b06bf0574.md) at `b06bf0574` found no Critical or High; the author corrected its conditions and the owner confirmed Temporal retention. This is the selected target, not a claim that source, native qualification or deployment is complete. Older descriptions below remain source/recovery context, not requirements to perpetuate the legacy topology. Preserve applicable data, security, migration, spend and operational guarantees until their safe replacement is proven.

- Ordinary development uses host framework processes and independent Compose backing services; no daily Kubernetes dependency. One separately invoked, dedicated one-node Kind `offscreen-test` cluster is the deployment-testing target; old dev/release/manager estates are recovery-only, protected from adoption/reset/deletion.
- Native pinned upstream CNPG and Traefik/Gateway configuration, immutable Web/API images loaded by native Kind, a plain Helm chart with Web/API Deployments and Services and one HTTPRoute (`/api` to API, `/` to Web). No Worker template until a real workload; no custom renderer, installer, registry or release state machine. API owns exact endpoint/method admission; no release Web API rewrite; health is internal. Keep native probes, resource bounds, nonroot execution and actual graceful drain.
- Explicit migration Job from the same immutable API image, separately rendered and created before Helm upgrade; separate migrator/runtime credentials, exact DB identity, native advisory lock, reviewed append-only history, grants, confirmed schema and settlement. Default stop affected writers for actual DDL unless compatible/no-op is established; never proceed on uncertain result or perform blind replay, automatic DB rewind or incompatible Helm rollback. Native Helm upgrade on the same owned DB from N to N+1, focused smoke; application release excludes migration Job. No automatic startup DDL.
- Redis and Temporal remain selected foundations. Redis rework is separately owned; native Temporal service and actual native Worker activate with the first real workflow, with independent persistence, credentials, resource limits and histories. S3 activation deferred; RabbitMQ/operator retirement is proposed and separately decided. Central telemetry is optional, private and safe; preserve Pino/OTel and source privacy. No mandatory idle infrastructure.
- Actual caller/resource census, legacy data/effect disposition, exact counterpart convergence, provider-free native proof, separate commission and operation permission remain required. Do not remove historical recovery capability while obligations remain. No construction or live operation authorized by this promotion.

## Current deployment boundary

The intended application set is Web (`apps/web`), API (`apps/api`) and Worker (`apps/worker`). Their deployment integration is transitional. Do not equate the intended set with the current default Helm render.

- Web: Next.js standalone build; local and dev use scoped browser API rewrites; release-edge does not. Keep build/runtime profile agreement and trusted namespace-derived API binding.
- API: NestJS authentication, identity and health. Current database and authentication configuration are explicit; no legacy gameplay service is implied.
- Worker: Node process with explicit roles, inactive by default. The independently rendered `game-worker` Deployment supports the provider-free `temporal-probe` role. It has no public Service or ingress. See [Worker README](../../../apps/worker/README.md) for executable, environment, probe, drain, image and native proof details.
- Old `game-control`, `game-executor` and `game-relay` provisioning was retired. The remaining development chart still renders Web, API and legacy `game-authority`; this is not a complete runnable application stack. Ordinary dev launch and ordinary full release installation are intentionally refused until topology reconciliation. Explicit worker qualification remains available. Historical cleanup allowlists remain necessary for resources already created; removing source is not authorization to delete those resources.

## Environment execution

| Purpose | Current entry point | Boundary |
| --- | --- | --- |
| Source-only work | Package scripts, focused checks | No cluster, slot or credentials needed by default |
| Developer environments | `pnpm dev:reserve`, `dev:attach`, `dev:status`, `dev:stop` | Owned slots on `kind-offscreen-dev`; normal launch currently refused |
| Backing platform | `pnpm infra:plan`, `infra:status`, `infra:up` | Explicit dev/release environment and service selection; mutation separately authorized |
| Release laboratory | `pnpm stack:preflight`, `stack:status`, `stack:up`, `stack:down` | Separate `kind-offscreen-release`; full application install currently refused |
| Verification | `pnpm verify`, `pnpm infra:verify` | Selected isolated checks, not default application startup |

See [developer environments](developer-environments.md), [platform runbook](../../runbooks/local-development-platform.md), and [verification](verification-programmes.md). Check current commands and admission before use; these links do not grant permission to provision or reset anything.

The platform is independent of application activation. Keep explicit environment profiles and pinned service-specific manifests/Helm configuration. PostgreSQL, object storage, Temporal and gateway compose through the selected environment planner; optional Redis, RabbitMQ and observability must not silently become required dependencies. Temporal Helm owns its own schema lifecycle; application migrations are separate. Reuse compatible owned resources, distinguish absent from unreadable, and refuse incompatible or unknown state. Never automatically adopt, rotate credentials, replay schema hooks or delete storage to repair a failed startup.

## Application workloads and images

The local application chart in `infra/workloads/chart/` is the render authority; `infra/workloads/render.mjs` and the selected dev/release operators consume it. Helm rendering is not a second application deployment controller. Keep chart inputs, image references, namespaces, selectors, service accounts, ports, resource limits and migration ordering consistent. No reintroduction of retired app identities as active workloads without an explicit design decision.

Use the pinned workspace toolchain and lockfile, explicit build/runtime dependency closure, and the actual Dockerfile COPY inputs. The developer image preparation produces and loads an artifact; Tilt is the sole active development Pod-template writer after bootstrap handoff. Release installation owns release rollout. Verify the image identity on every required Kind node before use; a matching tag alone is not evidence. Do not silently substitute stale artifacts. Retain the current compile/sync and startup fences until deliberately redesigned. Do not claim a green HTTP probe proves the compiled source generation or every dependency.

The Worker release target runs `node apps/worker/dist/main.js`, non-root. Its explicit qualification deployment uses a 45-second Kubernetes termination grace period and a 35-second application shutdown budget. Preserve readiness withdrawal and graceful drain; sizing is provisional, not measured production capacity.

## Deployment sequencing and database compatibility

- Use a single authorized release install/rollout owner. Verify exact environment, resource ownership, credentials and image identity before mutation. Read existing secret projections without echoing values; create only confirmed absence, refuse mismatches and unreadable state. No silent fallback to owner credentials or foreign services.
- Review migration SQL and historical journal, apply migrations with the migration identity, verify the resulting ledger and admit runtime only with the intended schema and runtime role. Keep old/new application compatibility for rolling updates. Expand, roll out compatible readers/writers, perform bounded resumable backfill, validate, then contract only after obsolete consumers are retired. Never rewrite historical SQL or treat destructive rollback as routine recovery.
- An uncertain mutation or migration result requires observation/reconciliation, not blind repetition. Preserve tenant data, storage, and unrelated resources. Application stop, release teardown and destructive reset have distinct authority.
- The database release-security gate remains in [database infrastructure](database-infrastructure.md). Do not expose real customer data or enable an unqualified separated release. Hosted deployment requires reviewed TLS, DNS/origin/cookie and network boundaries, scoped credentials, backups and restore, connection/resource capacity, monitoring and real release acceptance. Local Kind is not hosted production proof.

## Evidence and local checks

Use `pnpm workload:check` for source render tests and current package-specific build/typecheck/test scripts. The affected-check route (`pnpm repo:affected`) is a plan by default; only execute deliberately. Dependency graph uncertainty, unknown paths or toolchain/lockfile changes require the safe broader check set, not guessed skips. See the [verification policy](../../../.agents/rules/verification.md).

The 2026-12-03 Worker native qualification (WORKER-07D) observed `workerProbe` return `pong` and a graceful scale-to-zero/replacement scenario complete the same Run ID on Activity attempt 1. This was an isolated dev-cluster qualification of a pinned image, not release activation, hard node failure, server failover, arbitrary domain effects, or full application deployment. [Exact receipt](../../../work/sessions/entries/2026-12-03/worker--native-k8s-qualification--WORKER-07D.md). No new runtime proof is established by this documentation rewrite.

Historical architecture and acceptance programmes are recoverable at [the pre-rewrite revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/c22c0f4140955ed575e6301829c4ddd285e29def/docs/technical/platform/deployment-and-compatibility.md). Retired campaign/chamber designs are not current implementation instructions.
