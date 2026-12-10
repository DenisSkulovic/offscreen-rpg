# Infrastructure ownership and navigation

There are three environments. Two have a supported route today; the third is owner intent that no Design or source yet realizes. No route is a runnable-command claim beyond what its own page records, and none authorizes mutation, deletion or provider spend by being listed here.

| Environment | What it is | Status |
| --- | --- | --- |
| **Development** | Host Nest API and Next Web with hot reload; PostgreSQL (and optional Redis, Temporal, observability) in per-checkout Docker Compose. No Kubernetes. | Supported |
| **Deployment testing** | One disposable one-node Kind cluster `kind-offscreen-test` that rehearses the application release path (native CloudNativePG, Gateway, plain Helm chart, explicit migration Job). A narrow slice, not the whole release environment. | Source only; native NOT RUN |
| **Release** | **Owner intent (2026-12-07):** a Kind cluster that runs the whole infrastructure the way a real company would run it, with observability retained outside the cluster's failure domain so evidence survives losing the cluster. | **Intent only.** Not designed or ratified: see [release environment](../work/backlog/release-environment/PROPOSAL.md). Today's source for it is the previous release estate below |

**What "legacy", "recovery-only" and "retire candidate" mean on these pages.** They describe a *previous implementation or an instance that exists on a workstation*, never a decision that the capability is abandoned. The previous release estate (`kind-offscreen-release` and the installers under `infra/platform/*`, `infra/environments` and `infra/clusters/kind`) is the earlier implementation of the release environment; it stays until a release design converges and each piece is replaced or confirmed unnecessary. It is not evidence that those components are unwanted.

## Start here

| Purpose | Read | Status |
| --- | --- | --- |
| Host development (Compose PostgreSQL, host API and Web) | [development.md](../docs/runbooks/development.md); target contract in [developer environments](../docs/technical/platform/developer-environments.md#ratified-dev-d01-e2-development-target-2026-12-04) | Source-checked; native matrix partial (see Evidence) |
| Deployment testing on the dedicated Kind cluster (native Helm chart, explicit migration Job) | [infra/clusters/README.md](clusters/README.md), [deployment-testing.md](../docs/runbooks/deployment-testing.md); target contract in [deployment and compatibility](../docs/technical/platform/deployment-and-compatibility.md#ratified-infra-d01-deployment-target-2026-12-03) | Source-only; native NOT RUN; separately authorized |

Fresh workstation preparation: [fresh-clone-bootstrap.md](../docs/runbooks/fresh-clone-bootstrap.md).

## Read the current source

| Path | Consumer |
| --- | --- |
| `compose.yaml`, `compose.redis.yaml`, `compose.temporal.yaml` | `scripts/dev.sh` (PostgreSQL by default; Redis and Temporal dev server on request) |
| `scripts/dev.sh` → `scripts/dev-actions.sh` | root `pnpm dev:setup`, `dev:db`, `dev:migrate`, `dev`, `dev:stop`, `dev:service` |
| `infra/development/` | host identity, Docker identity, configuration and PostgreSQL init used by the launcher ([README](development/README.md)) |
| `infra/images/Dockerfile.{api,web}` | immutable API and Web images for deployment testing |
| `infra/clusters/kind.yaml` | the dedicated test cluster topology |
| `infra/platform/postgres/{cluster.yaml,test-app-grants.sql,operator.pin}` | CloudNativePG cluster, application grants and operator pin for the test cluster |
| `infra/platform/gateway/{gateway.yaml,values.yaml,pins.yaml,vendor/}` | Gateway API edge for the test cluster |
| `infra/workloads/chart/` | Web and API Deployments and Services, one HTTPRoute and the migration Job; checked by `pnpm workload:check` |

## Optional facilities

- Redis and the Temporal dev server are Compose services, source only; commands are in [development.md](../docs/runbooks/development.md).
- Object storage (S3) is held as DEV-D01-06 (C-G01).
- There is no Worker image or deployment: [apps/worker](../apps/worker/README.md) is a dormant composition root.
- Observability export is off.

## Recovery-only navigation

The previous release estate may still exist on a workstation (see the definition of "legacy" above). These commands stay reachable only to inspect or stop what already exists. Retained access grants no permission to mutate; nothing here deletes clusters, volumes, images or data.

- **Read-only:** `pnpm offscreen status`, `pnpm offscreen cluster list|status`, `pnpm offscreen platform status release`, `pnpm infra:status --env release`, `pnpm offscreen release status`, `pnpm stack:status`, `pnpm infra:verify --suite source|diagnostic`, `pnpm infra:render`.
- **Owned stop, existing allowlists only:** `pnpm stack:down` (the same as `pnpm offscreen release down`; removes the owned application allowlist, never cluster nodes). Nothing deletes clusters, volumes, images or data.
- **Refused:** `node scripts/repo-tools/stack.mjs up|reset` are rejected before any observation (exit 2); `pnpm offscreen release up` is no longer a route. The root scripts `stack:up` and `stack:reset` do not exist.
- **Exposed but not supported:** component installers remain exposed but are not ordinary operations until their B2 groups: `pnpm infra:postgres ensure` and `pnpm offscreen postgres ensure`, `node infra/platform/<service>/install.mjs`, `infra/platform/*/install.sh`, `infra/clusters/kind/release/up.sh` and `pnpm infra:repair`.

The former navigation page, with the November layout, is at [the planning-base revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/3a23a33037b8d5906a6ca857305ff316bca10c31/infra/README.md).

## Evidence

- DEV-D01-08 desktop bind identity: partial native receipt in [its Change](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-05--dev-d01-08-desktop-bind-identity/CHANGE.md); the Redis stop exited 1 and watcher and credential-rewrite proof are incomplete.
- INFRA-D01 E1: source-only register in [REGISTER.md](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/application-deployment/REGISTER.md); native test-cluster, image, migration and rollout proof is NOT RUN.
- Known failing tests on `main`, recorded 2026-12-09 and not yet fixed: `infra/clusters/kind/manager/lifecycle.test.mjs` (the release-cluster create under a minikube context returns `ok: true` where the test expects a `foreign-context` refusal), and `infra/platform/observability/tests/readiness.test.mjs`, which fails intermittently.
- Actual coverage: [STATUS](../STATUS.md). No page here is a qualification claim.
