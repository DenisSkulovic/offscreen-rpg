# Designs | lifecycle catalog

Reset 2026-12-03: HOR-D01/D02 deleted (recover at `a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3`). Earlier terminal dossiers: `8e337b2eeac313f990cd15f4e53374b700c7523d`. [Archive](archive/README.md) keeps minimal markers; [backlog](backlog/README.md) cleared. One folder per encapsulated design; all below are stubs; the domain three start from a [vision](open/library-and-workbench/VISION.md).

## Open

| Design | App | Intent |
| --- | --- | --- |
| [LLM-D01 Reliable LLM execution](open/llm-execution/README.md) | AI / consumer policy; placement open | Bounded attempts, validation, deadlines, spend and ambiguous-outcome recovery above AI-D01 |
| [LIB-D01 Library and Workbench](open/library-and-workbench/README.md) | `packages/domain/library` | Versioned collections and private provisional workspace |
| [STO-D01 Storyteller](open/storyteller/README.md) | `packages/domain/storyteller` | AI writer: missions, context, tools, proposals |
| [CAM-D01 Campaign](open/campaign/README.md) | `packages/domain/campaign` | Game state, decisions, admission and publication |
| [AUTHZ-D01 Authorization](open/authz/README.md) | `packages/platform/authz` | Default-deny access decisions on the authenticated actor |
| [CACHE-D01 Redis and caching renewal](open/cache/README.md) | `packages/foundation/cache` | First-class Redis, native integration and conventional caching |
| [OBJ-D01 Object storage renewal](open/object-storage/README.md) | `packages/foundation/object-storage` | Native byte transport and reusable storage foundation |
| [DOC-D01 Versioned text storage renewal](open/text-versioning/README.md) | `packages/foundation/document-versioning` (name open) | Forkable exact text revisions, adaptive snapshots and deltas |
| [AI-D01 AI foundation renewal](open/ai-foundation/README.md) | `packages/ai/models`, retained `packages/ai/agents` | Ratified native OpenRouter-first offline adapter E1; C01/H01/H02 held; construction proposed |
| [WIKI-D01 Documentation and knowledge architecture](open/knowledge-architecture/README.md) | `docs/` and documentation corpus | Semantic inventory, annotations, provenance and coherent wiki navigation |
| [MONO-D01 Monorepo engineering](open/monorepo-engineering/README.md) | Root/workspace tooling and architecture enforcement | A1/A2/B1/B2 ratified; [construction proposed](../changes/open/monorepo-engineering/README.md); C/D held |
| [DEV-D01 E2 Optional local platform services](open/development-platform-services/README.md) | Native Compose, host development | Optional Redis/S3/Temporal, checkout isolation and credential boundaries; E1 remains archived |
| [UI-D01 Frontend engineering foundation](open/ui-foundation/README.md) | `apps/web`, `packages/web/*` | Selected mainstream UI stack, reusable design system and state/screen conventions |
| [USG-D01 Usage renewal](open/usage/README.md) | `packages/commerce/usage` | Extract ideas, redesign provider-expense control |
| [ENT-D01 Entitlements renewal](open/entitlements/README.md) | `packages/commerce/entitlements` | Extract ideas, redesign capability permissions |

Raw inputs: [docs/Denis_stuff_dont_delete](../../docs/Denis_stuff_dont_delete/).

[Work taxonomy](../WORK-TAXONOMY.md) · [QUEUE](../QUEUE.md) · [Git lifecycle](../../.agents/rules/git-lifecycle.md)
