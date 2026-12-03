# Monorepo package organization

**Standing:** Owner-accepted E1 engineering foundation, source `15869a5c2456469ec3b53168d62ab041e0d4afe0`. [Agent Core technical contract](../docs/technical/platform/agent-core.md) and [bounded acceptance](https://github.com/DenisSkulovic/offscreen-rpg/blob/5b8cb88596efae72c43ced9e51a59b76f2d08214/work/designs/archive/agent-core-monorepo-map/OWNER-ACCEPTANCE.md). Existing flat identities and app closures preserved. No production consumer, relocation, additional workspace activation or comprehensive native qualification implied by that acceptance. Durable Execution E1 separately selects the maintained `packages/foundation/temporal-runtime` workspace, integrated into main and qualified only at the bounded native dev E1 scope described below; no production consumer or legacy Workflow migration.

## Internal package shape (binding)

Every package follows the fixed vocabulary in [architecture boundaries](../.agents/rules/architecture-boundaries.md#packages--standard-internal-shape): `src/index.ts` curated public API; `src/<feature>/` behavior named by domain meaning; `src/schemas/` runtime validators; `src/db/{tables,queries}` owned persistence; `src/workflows/` deterministic Temporal workflows and `src/activities/` thin side-effecting adapters (separate `exports` subpaths); `src/adapters/` named integrations; `test/`. Create a directory only when it holds real code. No `utils`/`helpers`/`common`/`shared`/`core`/`services`/`types`/`internal` dumping grounds. Apps import packages, never the reverse. Existing layouts that predate the rule are debt; new and materially edited areas conform.

## Organization and E1 migration boundary

Use `packages/<family>/<leaf>/` with one family level and short globally unique `@offscreen/<name>` workspace identities; family directories are navigation, not workspaces, dependency permissions or deployment boundaries. The six families are domain (product behavior), ai (reusable inference and agents), commerce (entitlement/spend/settlement), platform (shared application services), foundation (lower-level technical mechanisms) and **web** (browser-side screens and design system; ratified 2026-12-03, no workspace yet, see [web family law](../.agents/rules/architecture-boundaries.md#the-web-family--browser-side-packages-owner-decision-2026-12-03)). Apps and tools remain their own root families.

Retain `packages/*` and add the five explicit `packages/<family>/*` workspace globs (the `web` glob is added with its first package). The Agent Core E1 activation was limited to `packages/ai/agent-core`; all existing flat paths and package identities remain. **HOR-AI-08 (2026-12-03):** the maintained Agent Core workspace is `packages/ai/agents` (`@offscreen/agents`); AC03–AC08 evidence below retains the original path and package name. AC03 source created those globs, the `@offscreen/agent-core` manifest, and the five README leaves. AC08 compiled `@offscreen/agent-core` and ran its offline package tests. The original AC08 source gate was offline. Durable Execution E1 subsequently qualified the maintained synthetic Agent Core suite (29/29, dev-only) and plain host probe (5/5) at `7da9ad3de205122207d997f3954433717cbd89d6`; [exact evidence](../evidence/runs/2026-11-29-durable-execution-e1.md). This does not qualify the full production dependency closure or a domain consumer. At original Agent Core E1 acceptance the five README-only candidates were `ai/inference`, `ai/model-routing`, `ai/ai-providers`, `domain/library`, `foundation/document-versioning`; no manifests, source, exports or dependencies for placeholders. A family itself must not have a package manifest. No duplicate workspace names. Physical relocation requires later path/build/migration/rollback audit. Existing app runtime/build closures must not change in original Agent Core E1; dev image copy/install of all packages is not equivalent to a production closure.

**Selected Inference Foundation E1 (2026-11-30):** activate [ai/models](ai/models/README.md) (`@offscreen/models`; **HOR-AI-09 (2026-12-03)** renames the maintained workspace from `ai/inference` / `@offscreen/inference`) and [commerce/usage](commerce/usage/README.md), both Node-only, with entitlement semantics in `@offscreen/entitlements` at [commerce/entitlements](commerce/entitlements/README.md) and budget allocation at `@offscreen/usage/budgets`. The [selected contract](../docs/technical/platform/inference.md) owns inference and spending boundaries. Source activation NOT RUN; no new service, second funding ledger or Node import in Core Workflow. Model routing and provider adapters are internal Inference responsibilities ([ai family overview](ai/README.md)); the former `ai/model-routing` and `ai/ai-providers` README-only placeholders are retired. Preserve all original synthetic profile/history and legacy financial facts.

**Selected Document Versioning E1 (2026-11-29):** [foundation/document-versioning](foundation/document-versioning/README.md) is ratified for activation as `@offscreen/document-versioning` using the existing grouped glob; activated, source and native component qualified, owner-accepted 2026-11-30 ([qualification evidence](../evidence/runs/2026-11-30-document-versioning-e1.md)). Private server-only leaf, one runtime workspace edge to `@offscreen/object-storage`, normal config/types/TS development edges. No legacy relocation, app dependency, new service or database. Exact logical identity and bounded adaptive physical representation; D02/D04 own selection/authority. Keep all existing app build/runtime closures unchanged.

## Selected next workspace: Temporal Runtime

Durable Execution E1 was owner-ratified 2026-11-28, architecture defended at `a2e5eea430df62bc9527c85978f8b93f5e9fc154`. Select exactly one additional grouped workspace, `packages/foundation/temporal-runtime` (`@offscreen/temporal-runtime`), under the existing `foundation/*` glob (relocated from `platform/*` by HOR 2026-12-02; package identity unchanged). Source constructed by DE-E1-01 and natively qualified at the bounded E1 scope (PASS at `7da9ad3de205122207d997f3954433717cbd89d6`, [evidence](../evidence/runs/2026-11-29-durable-execution-e1.md); no production consumer). Native SDK host custody only, Node root, no Workflow-sandbox entrypoint; Agent Core consumes it as a test-only dev dependency. The two maintained native qualification consumers are not two Workflow types. Legacy `packages/workflows`, app closures and identities stay unchanged. See [execution contract](../docs/technical/platform/execution-and-delivery.md#native-temporal-host-foundation-durable-execution-e1). The T01 offline receipt shows identical four-app runtime and build closures against the accepted post-E2 baseline (retained, not rerun at the final candidate); no new production consumer.

## Grouped workspace inventory (2026-12-02, HOR-D02 package grouping)

Physical layout is `packages/<family>/<leaf>/` for every maintained workspace manifest. Family directories are navigation only. Each row is one pnpm workspace with a unique `@offscreen/<name>` identity. README-only folders under a family are not workspaces and are listed separately.

| Family | Workspace (`@offscreen/…`) | Path |
| --- | --- | --- |
| **domain** | content-packages | [domain/content-packages](domain/content-packages/) |
| | story-persistence | [domain/story-persistence](domain/story-persistence/) |
| **ai** | agents | [ai/agents](ai/agents/) |
| | models | [ai/models](ai/models/) |
| **commerce** | usage | [commerce/usage](commerce/usage/) |
| | entitlements | [commerce/entitlements](commerce/entitlements/) |
| **platform** | identity-interface | [platform/identity-interface](platform/identity-interface/) |
| | identity-persistence | [platform/identity-persistence](platform/identity-persistence/) |
| | lab-support | [platform/lab-support](platform/lab-support/) |
| | outbox | [platform/outbox](platform/outbox/) |
| | storyteller-developer | [platform/storyteller-developer](platform/storyteller-developer/) |
| **foundation** | cache | [foundation/cache](foundation/cache/) |
| | config | [foundation/config](foundation/config/) |
| | db | [foundation/db](foundation/db/) |
| | document-versioning | [foundation/document-versioning](foundation/document-versioning/) |
| | object-storage | [foundation/object-storage](foundation/object-storage/) |
| | runtime-logging | [foundation/runtime-logging](foundation/runtime-logging/) |
| | observability | [foundation/observability](foundation/observability/) |
| | temporal-runtime | [foundation/temporal-runtime](foundation/temporal-runtime/) |

**README-only candidates (no workspace manifest):** [commerce/pricing](commerce/pricing/README.md), [commerce/billing](commerce/billing/README.md). The four intended **commerce** owners are pricing, billing, entitlements, and usage (the last two are active workspaces in the inventory table). The **ai** family has two active workspaces only; see [ai/README.md](ai/README.md).

**Deleted legacy identities (provenance only, not workspaces):** `packages/application`, `packages/game`, `packages/story-engine`, `packages/workflows`, `packages/lab-interface`, `packages/domain/game-authority-protocol` (`@offscreen/game-authority-protocol`, retired with the demolished Game Authority service; HOR-DOM-03), and other removed owners referenced in historical evidence. Agent Core has no API or Web consumer.

## Longer-term responsibility candidates

Selected workspace activations are described above; other candidate names and splits below are hypotheses, not implementation assignments. Existing physical owners remain authoritative until the corresponding separately accepted source transitions and cutover proof.

| Family | Candidate package | Status | Owns | Excludes |
|---|---|---|---|---|
| domain | admin | Candidate | Staff workflows and explicitly scoped administration | Implicit omnipotent access |
| domain | content-packages | Candidate | Authored world/rule content import and provenance | Generic revision engine |
| domain | game | Candidate | Deterministic game rules and mechanics | Inference, account billing |
| domain | library | E1 architecture owner-ratified; README-only, construction pending | Governed collections, paths, roots, visibility, mounts, document revision references | Generic revision algorithms, game authority |
| domain | story-engine / story-authority | Candidate, boundary open | Campaign lifecycle, scene/clock/history/fork/publication authority | Generic AI execution |
| domain | storyteller | Candidate | Creative behavior, domain prompts, skills, mission definitions, domain tools | Generic loop, authoritative world mutation |
| ai | agents (`@offscreen/agents`) | Initial foundation, owner-accepted (E1); further capability remains a candidate | Agent Core: generic mission execution, context, tool lifecycle, loop, delegation, bounded execution semantics | Story fiction, storage adapters, billing, concrete provider wire protocols, Node-side inference |
| ai | models (`@offscreen/models`) | Inference Foundation E1 ratified; maintained workspace | Model configuration, authorized execution, provider adapters, normalized usage and provider recovery | Agent loop, commercial policy and ledger authority |
| commerce | pricing | README-only (HOR 2026-12-02) | Product catalogue, versioned plans/offers, tariffs, Stripe Price ID binding | Payment execution, entitlements, usage custody |
| commerce | billing | README-only (HOR 2026-12-02) | Stripe customer mapping, Checkout/Portal, subscription/invoice lifecycle, idempotent webhooks, verified purchase outcomes for entitlements/usage | Catalogue/tariffs, direct usage balance mutation, provider dispatch |
| commerce | entitlements | Active (`@offscreen/entitlements`) | Pure eligibility, restriction intersection and storyteller dispatch registry | SQL mutation, provider transport, payment processing, creative settings |
| commerce | usage budgets | `@offscreen/usage/budgets` export | Metric definitions, scope budget rules and allocation plans | — |
| commerce | usage | Active (`@offscreen/usage`) | Atomic reservation/dispatch/settlement, effect and supplier receipt identity, recovery, independent budget revision authority | Provider protocol, creative behavior, commercial checkout, Stripe |
| platform | identity/access | Candidate family | Principals, tenancy, membership, access policies | Creative profile or provider selection |
| platform | notifications | Discovery candidate | User-facing event delivery and preferences | Agent authority |
| platform | observability | Candidate | Shared tracing/metrics/log conventions, correlation and redaction | Authoritative execution or financial ledger |
| platform | search/retrieval | Discovery candidate | Generic indexing, query and ranking mechanisms if warranted | Library visibility policy, canonical facts |
| foundation | temporal-runtime | Implemented and natively qualified at bounded E1 scope (2026-11-29) | Native Temporal Client/Worker custody and lifecycle | Domain Workflow semantics, duplicate business execution truth, legacy migration |
| foundation | cache | Outside core | Reusable cache infrastructure | Authoritative agent state or policy |
| foundation | document-versioning | E1 implemented and component qualified | Exact logical Markdown/JSON revisions and bounded adaptive physical encoding | Library membership, campaign history, authorization, storage selection |
| foundation | object-storage | Candidate | Storage adapter and integrity/error contract | Library semantics |
| foundation | persistence / db | Candidate family | Connection/migration infrastructure; domain schema ownership remains open | Domain business decisions |

## API-driven renewal hypotheses (2026-11-29)

Source investigation at `de6417da7a035f06bd18c9da35e368b1e84567a1`. These are unratified architectural directions, not new workspace identities, implementation assignments or defects proven by runtime. The current owners remain authoritative; revisit at the named consumer/renewal trigger.

| Existing owner / candidate | Discovery and trigger |
| --- | --- |
| identity-interface, identity-persistence / platform identity-access | API-local Better Auth composition and terminal-token persistence suggest a server-side identity/access owner for principal, credential type, session/token lifecycle and bounded credential validation; domain ownership and staff grants remain separate. High priority before browser-authenticated developer or new player endpoints. Preserve OAuth library custody and generated schema. |
| story-engine, game-authority-protocol / story authority | Distributed StorySeam routes only a subset while API still composes local story operations. Map a single command owner and typed query/command ports before migrating gameplay routes; retain existing receipts, commit/publication fences and privacy 404. No generic service-per-package rule. |
| foundation temporal-runtime / native client custody | The Worker host owns native Worker and Client connections; API admission needs a client-only path and exact namespace/Workflow/Run identity. Inspect the existing developer client before deciding whether to extract shared custody. High priority for first API synthetic mission; do not introduce a second orchestration engine or bypass domain SQL/outbox on real effects. |
| cache / notifications | API-local PostgreSQL LISTEN fanout is a viable invalidation candidate, with per-pod stream limits and reconnect. Consider reusable bounded delivery primitives only when a second consumer justifies them; domain projection versions and durable GET state stay authoritative. Revisit when multi-replica SSE is selected. |
| db / identity persistence | Shared raw Drizzle access and managed connection admission coexist. Before real authenticated load, inventory raw versus managed paths, dedicated LISTEN sessions, pool budgets and deadline/queue behavior per process. Reuse DB Foundation rather than creating API-local pools. |
| library, documents, object-storage | Separate authorized Library read/export requests from storage transport, revision ownership and long-running export execution. Small reads/downloads need no Workflow; large, retryable export production may. Revisit before new Library endpoints; never expose storage keys as authorization. |
| observability / runtime-logging | API composition should emit bounded request/dependency/stream and admission telemetry without credentials, prompt/result bodies or arbitrary high-cardinality labels. Revisit at E1 process qualification; reuse accepted observability foundations. |

## Known limitations and next triggers

All maintained package workspaces use the grouped paths above. pnpm discovers them via `packages/*` and `packages/<family>/*` globs without recursive family nesting. Image closure, dev sync and repository source/knowledge checks remain NOT RUN at full qualification scope; see [repo tooling findings](../scripts/repo-tools/README.md). No speculative split, global rename or second active workspace for an existing identity. Preserve [existing execution](../docs/technical/platform/execution-and-delivery.md), [canonical documents](../docs/technical/storyteller/canonical-documents-and-packages.md), and [spending](../docs/technical/platform/spending-and-entitlements.md) authority.

**E1-IR-M01 (Medium; focused classifier proof observed, joint qualification NOT RUN):** `requiresFullImageRebuild` classifies `packages/(domain|ai|commerce|platform|foundation)/<leaf>/package.json`, including deleted grouped paths, and rejects README-only placeholders, unrelated deeper manifests and unknown families. AC01 focused tests cover that classifier together with grouped image closure and dev sync. The actual four-app runtime/build workspace closure comparison is recorded at bounded integration; further release/native qualification retains its original proof boundary.
