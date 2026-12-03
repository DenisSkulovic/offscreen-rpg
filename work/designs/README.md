# Designs | lifecycle catalog

Reset 2026-12-03: HOR-D01/D02 deleted (recover at `a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3`). Earlier terminal dossiers: `8e337b2eeac313f990cd15f4e53374b700c7523d`. [Archive](archive/README.md) keeps minimal markers; [backlog](backlog/README.md) cleared. One folder per encapsulated design; all below are stubs; the domain three start from a [vision](open/library-and-workbench/VISION.md).

## Open

| Design | App | Intent |
| --- | --- | --- |
| [WEB-D01 Web app production foundation](open/web-app-foundation/README.md) | `apps/web` | Pageless production Next.js server pod; finish residual cleanup |
| [API-D01 API app production foundation](open/api-app-foundation/README.md) | `apps/api` | Routeless production NestJS pod; finish residual cleanup |
| [WRK-D01 Generic worker pod](open/worker-pod/README.md) | `apps/worker` | Complete faceless worker; role, sources and logic set by Kubernetes config |
| [TMP-D01 Temporal runtime renewal](open/temporal-runtime/README.md) | `packages/foundation/temporal-runtime` | Review and properly design the Temporal SDK integration the worker and agents depend on |
| [DB-D01 Database foundation renewal](open/database-foundation/README.md) | `packages/foundation/db`, `tools/db-migrations` | Conventional PostgreSQL/pg/Drizzle runtime, safe native migrations and coordinated foundation simplification |
| [LIB-D01 Library and Workbench](open/library-and-workbench/README.md) | `packages/domain/library` | Versioned collections and private provisional workspace |
| [STO-D01 Storyteller](open/storyteller/README.md) | `packages/domain/storyteller` | AI writer: missions, context, tools, proposals |
| [CAM-D01 Campaign](open/campaign/README.md) | `packages/domain/campaign` | Game state, decisions, admission and publication |
| [AUTHN-D01 Authentication](open/authn/README.md) | `packages/platform/authn` | Verified actor identity, sessions, sign-in |
| [AUTHZ-D01 Authorization](open/authz/README.md) | `packages/platform/authz` | Default-deny access decisions on the authenticated actor |
| [OBS-D01 Application observability](open/observability/README.md) | Shared capability (placement TBD) | Common logs, metrics, traces and collection integration for apps |
| [INFRA-D01 Application deployment foundation](open/application-deployment/README.md) | `infra/` and deployment tooling | Conventional three-app Kubernetes deployment, retained environment custody and real telemetry collection |
| [DEV-D01 Development environment renewal](open/development-environments/README.md) | `tools/dev-environments`, Tilt development integration | Small native worktree-slot workflow, tenant isolation, safe lifecycle and render-derived readiness |
| [AGT-D01 Agents renewal](open/agents/README.md) | `packages/ai/agents` | Extract ideas, redesign generic agent execution |
| [MDL-D01 Models renewal](open/models/README.md) | `packages/ai/models` | Extract ideas, redesign model calls and adapters |
| [USG-D01 Usage renewal](open/usage/README.md) | `packages/commerce/usage` | Extract ideas, redesign provider-expense control |
| [ENT-D01 Entitlements renewal](open/entitlements/README.md) | `packages/commerce/entitlements` | Extract ideas, redesign capability permissions |

Raw inputs: [docs/Denis_stuff_dont_delete](../../docs/Denis_stuff_dont_delete/).

[Work taxonomy](../WORK-TAXONOMY.md) · [QUEUE](../QUEUE.md) · [Git lifecycle](../../.agents/rules/git-lifecycle.md)
