# Infrastructure ownership and navigation

Two supported routes exist. Neither is a runnable-command claim beyond what its own page records, and neither authorizes mutation, deletion or provider spend by being listed here.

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

The retired Tilt development slots and the legacy release estate may still exist on a workstation. These commands stay reachable only to inspect or stop what already exists. Retained access grants no permission to mutate; nothing here deletes clusters, volumes, images or data.

- **Read-only:** `pnpm offscreen status`, `pnpm offscreen cluster list|status`, `pnpm offscreen platform status <env>`, `pnpm infra:status --env <env>`, `pnpm offscreen release status`, `pnpm stack:status`, `pnpm dev:legacy:status`, `pnpm infra:verify --suite source|diagnostic`, `pnpm infra:render`.
- **Owned stop, existing allowlists only:** `pnpm stack:down` (the same as `pnpm offscreen release down`; removes the owned application allowlist, never cluster nodes) and `pnpm dev:legacy:stop` (parks an existing legacy slot). Nothing deletes clusters, volumes, images or data.
- **Refused:** `node scripts/repo-tools/stack.mjs up|reset` (legacy, refused with exit 2), `pnpm offscreen release up`, `pnpm offscreen dev up|new|reserve|attach`, and `tilt up`. The root scripts `dev:new`, `dev:reserve`, `dev:attach`, `stack:up` and `stack:reset` no longer exist.
- **Exposed but not supported:** generic activation routes remain in source but are not ordinary operations: `pnpm infra:plan`, `pnpm infra:up`, `node infra/environments/infra-cli.mjs plan|up`, `pnpm offscreen cluster start`, `pnpm offscreen platform plan|up`, `node infra/environments/dev/platform.mjs`, `node infra/verification/provisioning.mjs`. Their removal is scheduled in [INFRA-E2-B1a](../work/changes/open/infra-operational-ownership/infra-e2-b1a-generic-provisioning-retirement/CHANGE.md). Component installers are also exposed but not supported and stay until their B2 groups: `pnpm infra:postgres ensure` and `pnpm offscreen postgres ensure`, `node infra/platform/<service>/install.mjs`, `infra/platform/*/install.sh`, `infra/clusters/kind/release/up.sh`, `tools/dev-environments/src/adapters/dev-{cluster,cnpg}-bootstrap-cli.mjs` and `pnpm infra:repair`.

The former navigation page, with the November slot and release-lab layout, is at [the planning-base revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/3a23a33037b8d5906a6ca857305ff316bca10c31/infra/README.md).

## Evidence

- DEV-D01-08 desktop bind identity: partial native receipt in [its Change](../work/changes/archive/2026-12/other/2026-12-05--dev-d01-08-desktop-bind-identity/CHANGE.md); the Redis stop exited 1 and watcher and credential-rewrite proof are incomplete.
- INFRA-D01 E1: source-only register in [REGISTER.md](../work/changes/archive/2026-12/application-deployment/REGISTER.md); native test-cluster, image, migration and rollout proof is NOT RUN.
- Actual coverage: [STATUS](../STATUS.md). No page here is a qualification claim.
