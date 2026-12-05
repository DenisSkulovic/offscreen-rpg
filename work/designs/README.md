# Designs | lifecycle catalog

Reset 2026-12-03: HOR-D01/D02 deleted (recover at `a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3`). Earlier terminal dossiers: `8e337b2eeac313f990cd15f4e53374b700c7523d`. [Archive](archive/README.md) keeps minimal markers; [backlog](backlog/README.md) cleared. One folder per encapsulated design. Entries below have their own standing. The former [combined Library/Workbench](open/library-and-workbench/README.md) dossier is superseded for Wave V and retained only as historical input/link compatibility.

## Open

| Design | App | Intent |
| --- | --- | --- |
| [CAP-D01 Agent composition and discovery](open/agent-capabilities/README.md) | Existing agent foundation (placement provisional) | Active investigation; E1 working draft, shared runtime/seam freeze pending; no construction; Wave IV [central convergence](committee/foundation-wave-iv/portfolio-convergence.md) published 2026-12-04; independent portfolio review pending |
| [CTX-D01 Agent context, threads and memory](open/agent-context/README.md) | Existing AI Agents; shared placement proposed | Active E1 proposal: authorized native context, progressive disclosure and optional bounded history; central convergence pending; Wave IV [central convergence](committee/foundation-wave-iv/portfolio-convergence.md) published 2026-12-04; independent portfolio review pending |
| [SKL-D01 Agent Skills](open/agent-skills/README.md) | `packages/ai/agents` (proposed) | Active E1 investigation; portable standard, progressive loading, immutable artifact custody; central freeze pending; Wave IV [central convergence](committee/foundation-wave-iv/portfolio-convergence.md) published 2026-12-04; independent portfolio review pending |
| [TOOL-D01 Agent tool engineering](open/agent-tools/README.md) | AI / owning tool adapters; placement open | Active investigation; E1 proposed, not frozen or commissioned; Wave IV [central convergence](committee/foundation-wave-iv/portfolio-convergence.md) published 2026-12-04; independent portfolio review pending |
| [LLM-D01 Reliable LLM execution](open/llm-execution/README.md) | `packages/ai/models` (private policy) | E1 DEFENDED at `e2c486663` (pass 04); owner ratification pending; [LLM-D01-01 draft](../changes/open/llm-execution/README.md); Wave III [portfolio handoff](committee/foundation-wave-iii/portfolio-handoff.md) |
| [LIB-D01 Document Collections](open/library/README.md) | `packages/platform/document-collections` (candidate) | Wave V; retargeted to collaborative Document Collections; apply O1/O3/C1 per [central convergence](committee/domain-wave-v/portfolio-convergence.md); next: collaboration E1 (managed mode designed, off first-playable path) |
| [WSP-D01 Workspace](open/workspace/README.md) | `packages/platform/workspace` (candidate) | Wave V; revised E1 stands as generic files; desk policy moved to Story Play (C6); next: native specimen, E1 defense |
| [FND-D01 Foundation integration](open/foundation-integration/README.md) | Existing foundation/AI/commerce/host owners | Wave V; consumer map refresh (Story Play is first consumer); defend C8 reference-only mission Activity per [central convergence](committee/domain-wave-v/portfolio-convergence.md) |
| [DOM-D01 Domain decomposition](open/game-domain-decomposition/README.md) | Responsibility map, no package | Wave V; [ownership map](open/game-domain-decomposition/OWNERSHIP-MAP.md) refreshed centrally 2026-12-05, supersedes cohesive-Campaign allocation |
| [STO-D01 Storyteller Profiles](open/storyteller/README.md) | `packages/domain/storyteller` (candidate) | Wave V; persistent versioned creative profiles; apply C1/O1/C5 per [central convergence](committee/domain-wave-v/portfolio-convergence.md); writer requirements handed to CAM |
| [CAM-D01 Stories and Story Play](open/campaign/README.md) | `packages/domain/stories`, `packages/domain/story-play` (candidates) | Wave V; two-package split accepted (C3); owns writer and desk (C4/C6); next: first-playable E1 candidate |
| [RET-D01 Knowledge Retrieval](open/retrieval/README.md) | Placement decided by RET | Wave V; launched (prepared) 2026-12-05 per [central convergence](committee/domain-wave-v/portfolio-convergence.md); PostgreSQL full-text baseline first; not on first-playable critical path |
| [AUTHZ-D02 Collaborative resource access](open/collaborative-access/README.md) | Canonical security contract evolution, no package | Wave V; launched (prepared) 2026-12-05; shared roles/floor/live-public/revocation semantics for collections, profiles and stories |
| [MONO-D01 Monorepo engineering](open/monorepo-engineering/README.md) | Root/workspace tooling and architecture enforcement | A1/A2/B1 Done and archived; B2 deferred; [open group](../changes/open/monorepo-engineering/README.md); C/D held |
| [DEV-D01 E2 Optional local platform services](open/development-platform-services/README.md) | Native Compose, host development | Owner-ratified, DEFENDED; [construction group](../changes/open/development-platform-services/README.md), G01 pinned mechanism PASS, independent readiness pending; E1 remains archived |
| [UI-D01 Frontend engineering foundation](open/ui-foundation/README.md) | `apps/web`, `packages/web/*` | E1 owner-ratified, DEFENDED; [UI-D01-01 READY and commissioned](../changes/open/ui-foundation/README.md), G02 dispatch pending, G06 held |
| [USG-D01 Usage renewal](open/usage/README.md) | `packages/commerce/usage` | E1 owner-ratified and independently DEFENDED; [USG-D01-01 Done at source scope](../changes/archive/2026-12/other/2026-12-04--usg-d01-01-provider-expense-custody/CHANGE.md), native/funded proof held |
| [ENT-D01 Entitlements renewal](open/entitlements/README.md) | `packages/commerce/entitlements` | Corrected E1 owner-ratified; [ENT-D01-01 Done at source scope](../changes/archive/2026-12/other/2026-12-04--ent-d01-01-pure-eligibility/CHANGE.md); Done at source scope on `implementation/entitlements`; funded integration held |
| [AGT-D01 Agent turn execution and orchestration](open/agent-execution/README.md) | Existing AI / Agents and Models; placement provisional | Owner-launched design, native baseline proposed; E1 draft, no construction; Wave IV [central convergence](committee/foundation-wave-iv/portfolio-convergence.md) published 2026-12-04; independent portfolio review pending |

## Wave V | Domain and reusable application capabilities

**Central ownership (2026-12-05):** the owner delegated central ownership of all Wave V designs to Claude Code, replacing the separate ChatGPT coordinator and per-design conversations. The [central portfolio convergence](committee/domain-wave-v/portfolio-convergence.md) at `d80361bca616a88450a8b5344b42cb0a55120f38` records three owner decisions (O1 live public sharing, O2 failed turn is retried with the same choice, O3 per-document sharing later), central decisions C1–C10, and the revised portfolio. The [DOM-D01 ownership map](open/game-domain-decomposition/OWNERSHIP-MAP.md) is the single responsibility, dependency and lock-order map. **No construction commission, canonical package placement or E1 ratification.** `work/QUEUE.md` is unchanged.

| Investigation | Owns | Critical path to first playable? |
| --- | --- | --- |
| CAM-D01 Stories and Story Play | Story resource; progression, writer, desk, publication, repair | Yes |
| FND-D01 Foundation integration | First-consumer generation, durable execution (C8), finance/privacy gates | Yes |
| LIB-D01 Document Collections | Generic collections; managed story collection; collaboration | No (review 01 M8); collaboration parallel |
| WSP-D01 Workspace | Generic durable working files | No (arrives with writer W2) |
| STO-D01 Storyteller Profiles | Versioned creative profiles | Built-ins yes; custom/sharing parallel |
| AUTHZ-D02 Collaborative resource access | Shared sharing semantics, canonical security evolution | No (gates any sharing activation) |
| RET-D01 Knowledge Retrieval | Search over exact immutable text | No (before large reference attachments) |
| DOM-D01 Domain decomposition | Ownership map; future gameplay boundaries | Map defended with critical-path E1s |

The central owner keeps cross-design semantics converged and edits the shared catalog, ownership map and convergence record. Each dossier still owns its detailed design. Conflicts go to the central owner, and material product choices go to the owner, with a briefing. Future product evolutions (Product Experience, Library product, co-op, forking, mechanics, world state, time, funding, prepared experiences) are [backlog candidates](backlog/README.md#wave-v-product-evolution-candidates), not launched. Deferred Wave IV agent entries stay held, apart from the requirements FND-D01 coordinates.

**Supersession:** `open/library-and-workbench/` is retained as historical input only. The earlier Wave V launch plan (six parallel investigations at `737b5d7c877486ce3d47834652d766c94ab58e00`) is superseded by the convergence record above. Canonical product and technical documents are reconciled when each E1 is ratified ([convergence §7](committee/domain-wave-v/portfolio-convergence.md#7-canonical-reconciliation-deferred-to-ratification)).

Raw inputs: [docs/Denis_stuff_dont_delete](../../docs/Denis_stuff_dont_delete/).

[Work taxonomy](../WORK-TAXONOMY.md) · [QUEUE](../QUEUE.md) · [Git lifecycle](../../.agents/rules/git-lifecycle.md)
