# Designs | lifecycle catalog

Reset 2026-12-03: HOR-D01/D02 deleted (recover at `a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3`). Earlier terminal dossiers: `8e337b2eeac313f990cd15f4e53374b700c7523d`. [Archive](archive/README.md) keeps minimal markers; [backlog](backlog/README.md) cleared. One folder per encapsulated design; all below are stubs; the domain three start from a [vision](open/library-and-workbench/VISION.md).

## Open

| Design | App | Intent |
| --- | --- | --- |
| [WEB-D01 Web app production foundation](open/web-app-foundation/README.md) | `apps/web` | Native Next.js host, development-phase rewrite only, real sign-in/account mounts; E1 proposed |
| [API-D01 API app production foundation](open/api-app-foundation/README.md) | `apps/api` | Native NestJS host (R1/A1/O1 proposed); API owns the `dev` watch script |
| [WRK-D01 Generic worker pod](open/worker-pod/README.md) | `apps/worker` | Retirement-first: remove probe and bootstrap, keep a fail-closed skeleton until a real workload |
| [TMP-D01 Temporal runtime renewal](open/temporal-runtime/README.md) | `packages/foundation/temporal-runtime` | Retire the entire obsolete workspace; consumers use the native SDK directly |
| [DB-D01 Database foundation renewal](open/database-foundation/README.md) | `packages/foundation/db`, `tools/db-migrations` | Conventional PostgreSQL/pg/Drizzle runtime, safe native migrations and coordinated foundation simplification |
| [LIB-D01 Library and Workbench](open/library-and-workbench/README.md) | `packages/domain/library` | Versioned collections and private provisional workspace |
| [STO-D01 Storyteller](open/storyteller/README.md) | `packages/domain/storyteller` | AI writer: missions, context, tools, proposals |
| [CAM-D01 Campaign](open/campaign/README.md) | `packages/domain/campaign` | Game state, decisions, admission and publication |
| [AUTHN-D01 Authentication](open/authn/README.md) | `packages/platform/authn` | Verified actor identity, sessions, sign-in |
| [AUTHZ-D01 Authorization](open/authz/README.md) | `packages/platform/authz` | Default-deny access decisions on the authenticated actor |
| [OBS-D01 Application observability](open/observability/README.md) | Shared capability (placement TBD) | Common logs, metrics, traces and collection integration for apps |
| [INFRA-D01 Application deployment foundation](open/application-deployment/README.md) | `infra/` and deployment tooling | Dedicated on-demand Kind test cluster, plain native Helm Web/API chart, separate migration Job, repeatable N → N+1 on one owned test database; optional OTLP |
| [DEV-D01 Development environment renewal](open/development-environments/README.md) | Compose, host framework development | Independent worktree PostgreSQL and retained Redis, native `next dev` and `tsc-watch`, explicit stopped-worktree `dev:migrate` |
| [CACHE-D01 Redis and caching renewal](open/cache/README.md) | `packages/foundation/cache` | First-class Redis, native integration and conventional caching |
| [OBJ-D01 Object storage renewal](open/object-storage/README.md) | `packages/foundation/object-storage` | Native byte transport and reusable storage foundation |
| [DOC-D01 Versioned text storage renewal](open/text-versioning/README.md) | `packages/foundation/document-versioning` (name open) | Forkable exact text revisions, adaptive snapshots and deltas |
| [AI-D01 AI foundation renewal](open/ai-foundation/README.md) | `packages/ai/models`, `packages/ai/agents` (split open) | Unified native-first model and agent engineering design; supersedes MDL-D01 and AGT-D01 as separate assignments |
| [WIKI-D01 Documentation and knowledge architecture](open/knowledge-architecture/README.md) | `docs/` and documentation corpus | Semantic inventory, annotations, provenance and coherent wiki navigation |
| [MONO-D01 Monorepo engineering](open/monorepo-engineering/README.md) | Root/workspace tooling and architecture enforcement | Native-first scripts, task graph, dependency boundaries and developer experience |
| [USG-D01 Usage renewal](open/usage/README.md) | `packages/commerce/usage` | Extract ideas, redesign provider-expense control |
| [ENT-D01 Entitlements renewal](open/entitlements/README.md) | `packages/commerce/entitlements` | Extract ideas, redesign capability permissions |

Raw inputs: [docs/Denis_stuff_dont_delete](../../docs/Denis_stuff_dont_delete/).

[Work taxonomy](../WORK-TAXONOMY.md) · [QUEUE](../QUEUE.md) · [Git lifecycle](../../.agents/rules/git-lifecycle.md)
