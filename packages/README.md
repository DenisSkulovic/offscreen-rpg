# Monorepo package organization

**Standing:** Owner-accepted E1 engineering foundation, source `15869a5c2456469ec3b53168d62ab041e0d4afe0`. [Agent Core technical contract](../docs/technical/platform/agent-core.md) and [bounded acceptance](https://github.com/DenisSkulovic/offscreen-rpg/blob/5b8cb88596efae72c43ced9e51a59b76f2d08214/work/designs/archive/agent-core-monorepo-map/OWNER-ACCEPTANCE.md). Existing flat identities and app closures preserved. No production consumer, relocation, additional workspace activation or comprehensive native qualification implied by that acceptance.

## Internal package shape (binding)

Every package follows the fixed vocabulary in [architecture boundaries](../.agents/rules/architecture-boundaries.md#packages--standard-internal-shape): `src/index.ts` curated public API; `src/<feature>/` behavior named by domain meaning; `src/schemas/` runtime validators; `src/db/{tables,queries}` owned persistence; `src/workflows/` deterministic Temporal workflows and `src/activities/` thin side-effecting adapters (separate `exports` subpaths); `src/adapters/` named integrations; `test/`. Create a directory only when it holds real code. No `utils`/`helpers`/`common`/`shared`/`core`/`services`/`types`/`internal` dumping grounds. Apps import packages, never the reverse. Existing layouts that predate the rule are debt; new and materially edited areas conform.

## Organization and E1 migration boundary

Use `packages/<family>/<leaf>/` with one family level and short globally unique `@offscreen/<name>` workspace identities; family directories are navigation, not workspaces, dependency permissions or deployment boundaries. The six families are domain (product behavior), ai (reusable inference and agents), commerce (entitlement/spend/settlement), platform (shared application services), foundation (lower-level technical mechanisms) and **web** (browser-side screens and design system; ratified 2026-12-03, first workspace `@offscreen/authn-web`, see [web family law](../.agents/rules/architecture-boundaries.md#the-web-family--browser-side-packages-owner-decision-2026-12-03)). Apps and tools remain their own root families.

Retain `packages/*` and add the five explicit `packages/<family>/*` workspace globs (the `web` glob is added with its first package). The Agent Core E1 activation was limited to `packages/ai/agent-core`; all existing flat paths and package identities remain. **HOR-AI-08 (2026-12-03):** the maintained Agent Core workspace is `packages/ai/agents` (`@offscreen/agents`); AC03–AC08 evidence below retains the original path and package name. AC03 source created those globs, the `@offscreen/agent-core` manifest, and the five README leaves. AC08 compiled `@offscreen/agent-core` and ran its offline package tests. The original AC08 source gate was offline. Durable Execution E1 subsequently qualified the maintained synthetic Agent Core suite (29/29, dev-only) and plain host probe (5/5) at `7da9ad3de205122207d997f3954433717cbd89d6`; [exact evidence](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/evidence/runs/2026-11-29-durable-execution-e1.md). This does not qualify the full production dependency closure or a domain consumer. At original Agent Core E1 acceptance the five README-only candidates were `ai/inference`, `ai/model-routing`, `ai/ai-providers`, `domain/library`, `foundation/document-versioning`; no manifests, source, exports or dependencies for placeholders. A family itself must not have a package manifest. No duplicate workspace names. Physical relocation requires later path/build/migration/rollback audit. Existing app runtime/build closures must not change in original Agent Core E1; dev image copy/install of all packages is not equivalent to a production closure.

**Selected Inference Foundation E1 (2026-11-30):** activate [ai/models](ai/models/README.md) (`@offscreen/models`; **HOR-AI-09 (2026-12-03)** renames the maintained workspace from `ai/inference` / `@offscreen/inference`) and [commerce/usage](commerce/usage/README.md), both Node-only, with entitlement semantics in `@offscreen/entitlements` at [commerce/entitlements](commerce/entitlements/README.md) and budget allocation at `@offscreen/usage/budgets`. The [selected contract](../docs/technical/platform/inference.md) owns inference and spending boundaries. Source activation NOT RUN; no new service, second funding ledger or Node import in Core Workflow. Model routing and provider adapters are internal Inference responsibilities ([ai family overview](ai/README.md)); the former `ai/model-routing` and `ai/ai-providers` README-only placeholders are retired. Preserve all original synthetic profile/history and legacy financial facts.

**Text Versioning v2 (2026-12-04):** [foundation/text-versioning](foundation/text-versioning/README.md) replaced the retired Document Versioning E1 package as `@offscreen/text-versioning` using the existing grouped glob; offline-tested, native qualification NOT RUN (the retired E1 [qualification evidence](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/evidence/runs/2026-11-30-document-versioning-e1.md) is historical). Private server-only leaf, one runtime workspace edge to `@offscreen/object-storage`, normal config/types/TS development edges. No legacy relocation, app dependency, new service or database. Exact logical identity and bounded adaptive physical representation; D02/D04 own selection/authority. Keep all existing app build/runtime closures unchanged.

## Grouped workspace inventory (2026-12-02, HOR-D02 package grouping)

Physical layout is `packages/<family>/<leaf>/` for every maintained workspace manifest. Family directories are navigation only. Each row is one pnpm workspace with a unique `@offscreen/<name>` identity. README-only folders under a family are not workspaces and are listed separately.

| Family | Workspace (`@offscreen/…`) | Path |
| --- | --- | --- |
| **domain** | admin | [domain/admin](domain/admin/) |
| | content-packages | [domain/content-packages](domain/content-packages/) |
| **ai** | agents | [ai/agents](ai/agents/) |
| | models | [ai/models](ai/models/) |
| **commerce** | usage | [commerce/usage](commerce/usage/) |
| | entitlements | [commerce/entitlements](commerce/entitlements/) |
| **platform** | authn | [platform/authn](platform/authn/) |
| **web** | admin-web | [web/admin](web/admin/) |
| | authn-web | [web/authn](web/authn/) |
| | design-system | [web/design-system](web/design-system/) |
| | document-viewer | [web/document-viewer](web/document-viewer/) |
| | library-web | [web/library](web/library/) |
| | stories-web | [web/stories](web/stories/) |
| | story-play-web | [web/story-play](web/story-play/) |
| | story-workbench-web | [web/story-workbench](web/story-workbench/) |
| | web-http | [web/http](web/http/) |
| **foundation** | cache | [foundation/cache](foundation/cache/) |
| | config | [foundation/config](foundation/config/) |
| | db | [foundation/db](foundation/db/) |
| | text-versioning | [foundation/text-versioning](foundation/text-versioning/) |
| | temporal-payloads | [foundation/temporal-payloads](foundation/temporal-payloads/) |
| | object-storage | [foundation/object-storage](foundation/object-storage/) |
| | observability | [foundation/observability](foundation/observability/) |

**README-only candidates (no workspace manifest):** [commerce/pricing](commerce/pricing/README.md), [commerce/billing](commerce/billing/README.md). The four intended **commerce** owners are pricing, billing, entitlements, and usage (the last two are active workspaces in the inventory table). The **ai** family has two active workspaces only; see [ai/README.md](ai/README.md).

**Deleted legacy identities (provenance only, not workspaces):** `packages/application`, `packages/game`, `packages/story-engine`, `packages/workflows`, `packages/lab-interface`, `packages/domain/game-authority-protocol` (`@offscreen/game-authority-protocol`, retired with the demolished Game Authority service; HOR-DOM-03), and other removed owners referenced in historical evidence. The legacy mission engine and `@offscreen/storyteller-developer` were retired by AGF-00 (pinned history: [3f698d4efd53](https://github.com/DenisSkulovic/offscreen-rpg/tree/3f698d4efd530bcfcc89226cee0827bb6bba979a/packages)). `@offscreen/agents` has no API or Web consumer.

## Longer-term responsibility candidates

Selected workspace activations are described above; other candidate names and splits below are hypotheses, not implementation assignments. Existing physical owners remain authoritative until the corresponding separately accepted source transitions and cutover proof.

| Family | Candidate package | Status | Owns | Excludes |
|---|---|---|---|---|
| domain | admin | Active (`@offscreen/admin`, local development only) | Staff workflows and explicitly scoped administration | Implicit omnipotent access |
| domain | content-packages | Candidate | Authored world/rule content import and provenance | Generic revision engine |
| domain | game | Candidate | Deterministic game rules and mechanics | Inference, account billing |
| domain | library | E1 architecture owner-ratified; README-only, construction pending | Governed collections, paths, roots, visibility, mounts, document revision references | Generic revision algorithms, game authority |
| domain | story-engine / story-authority | Candidate, boundary open | Campaign lifecycle, scene/clock/history/fork/publication authority | Generic AI execution |
| domain | storyteller | Candidate | Creative behavior, domain prompts, skills, mission definitions, domain tools | Generic loop, authoritative world mutation |
| ai | agents (`@offscreen/agents`) | Wave IV E1 foundation (`./turn`, `./composition`); legacy mission engine retired by AGF-00 | Generic agent turn and composition foundation; new domains compose native SDK directly | Story fiction, storage adapters, billing, concrete provider wire protocols, Node-side inference, new generic engine |
| ai | models (`@offscreen/models`) | AI-D01 OpenRouter-first E1 ratified, offline component construction NOT RUN | Entry `./execution` only; guarded step, stream guard and step invoker with native OpenRouter test-only composition (pre-SDK route/wire/receipt utilities retired by AGF-00); future trusted model configuration and authorized dispatch gated | Agent loop, commercial policy and ledger authority; no funded runtime path now |
| commerce | pricing | README-only (HOR 2026-12-02) | Product catalogue, versioned plans/offers, tariffs, Stripe Price ID binding | Payment execution, entitlements, usage custody |
| commerce | billing | README-only (HOR 2026-12-02) | Stripe customer mapping, Checkout/Portal, subscription/invoice lifecycle, idempotent webhooks, verified purchase outcomes for entitlements/usage | Catalogue/tariffs, direct usage balance mutation, provider dispatch |
| commerce | entitlements | Active (`@offscreen/entitlements`) | Pure eligibility, restriction intersection and storyteller dispatch registry | SQL mutation, provider transport, payment processing, creative settings |
| platform | identity/access | Candidate family | Principals, tenancy, membership, access policies | Creative profile or provider selection |
| platform | notifications | Discovery candidate | User-facing event delivery and preferences | Agent authority |
| platform | observability | Candidate | Shared tracing/metrics/log conventions, correlation and redaction | Authoritative execution or financial ledger |
| platform | search/retrieval | Discovery candidate | Generic indexing, query and ranking mechanisms if warranted | Library visibility policy, canonical facts |
| foundation | cache | Outside core | Reusable cache infrastructure | Authoritative agent state or policy |
| foundation | text-versioning | v2 constructed, offline-tested; native NOT RUN | Exact UTF-8 text revisions and bounded adaptive physical encoding | Library membership, campaign history, authorization, storage selection |
| foundation | object-storage | Candidate | Storage adapter and integrity/error contract | Library semantics |
| foundation | persistence / db | Candidate family | Connection/migration infrastructure; domain schema ownership remains open | Domain business decisions |

## API-driven renewal hypotheses (2026-11-29)

Source investigation at `de6417da7a035f06bd18c9da35e368b1e84567a1`. These are unratified architectural directions, not new workspace identities, implementation assignments or defects proven by runtime. The current owners remain authoritative; revisit at the named consumer/renewal trigger.

| Existing owner / candidate | Discovery and trigger |
| --- | --- |
| identity-interface, identity-persistence / platform identity-access | API-local Better Auth composition and terminal-token persistence suggest a server-side identity/access owner for principal, credential type, session/token lifecycle and bounded credential validation; domain ownership and staff grants remain separate. High priority before browser-authenticated developer or new player endpoints. Preserve OAuth library custody and generated schema. |
| story-engine, game-authority-protocol / story authority | Distributed StorySeam routes only a subset while API still composes local story operations. Map a single command owner and typed query/command ports before migrating gameplay routes; retain existing receipts, commit/publication fences and privacy 404. No generic service-per-package rule. |
| cache / notifications | API-local PostgreSQL LISTEN fanout is a viable invalidation candidate, with per-pod stream limits and reconnect. Consider reusable bounded delivery primitives only when a second consumer justifies them; domain projection versions and durable GET state stay authoritative. Revisit when multi-replica SSE is selected. |
| db / identity persistence | Shared raw Drizzle access and managed connection admission coexist. Before real authenticated load, inventory raw versus managed paths, dedicated LISTEN sessions, pool budgets and deadline/queue behavior per process. Reuse DB Foundation rather than creating API-local pools. |
| library, documents, object-storage | Separate authorized Library read/export requests from storage transport, revision ownership and long-running export execution. Small reads/downloads need no Workflow; large, retryable export production may. Revisit before new Library endpoints; never expose storage keys as authorization. |
| observability | API composition should emit bounded request/dependency/stream and admission telemetry without credentials, prompt/result bodies or arbitrary high-cardinality labels. Revisit at E1 process qualification; reuse accepted observability foundations. |

## Known limitations and next triggers

All maintained package workspaces use the grouped paths above. pnpm discovers them via `packages/*` and `packages/<family>/*` globs without recursive family nesting. Image closure, dev sync and repository source/knowledge checks remain NOT RUN at full qualification scope; see [repo tooling findings](../scripts/repo-tools/README.md). No speculative split, global rename or second active workspace for an existing identity. Preserve [existing execution](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/platform/execution-and-delivery.md), [canonical documents](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/canonical-documents-and-packages.md), and [spending](../docs/technical/platform/spending-and-entitlements.md) authority.

**E1-IR-M01 (Medium; focused classifier proof observed, joint qualification NOT RUN):** `requiresFullImageRebuild` classifies `packages/(domain|ai|commerce|platform|foundation)/<leaf>/package.json`, including deleted grouped paths, and rejects README-only placeholders, unrelated deeper manifests and unknown families. AC01 focused tests cover that classifier together with grouped image closure and dev sync. The actual four-app runtime/build workspace closure comparison is recorded at bounded integration; further release/native qualification retains its original proof boundary.
