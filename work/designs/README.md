# Designs | lifecycle catalog

Reset 2026-12-03: HOR-D01/D02 deleted (recover at `a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3`). Earlier terminal dossiers: `8e337b2eeac313f990cd15f4e53374b700c7523d`. [Archive](archive/README.md) keeps minimal markers; [backlog](backlog/README.md) cleared. One folder per encapsulated design. Entries below have their own standing. The former [combined Library/Workbench](open/library-and-workbench/README.md) dossier is superseded for Wave V and retained only as historical input/link compatibility.

## Open

| Design | App | Intent |
| --- | --- | --- |
| [GRAF-D01 Operational observability and Grafana](open/grafana-observability/README.md) | Native host + optional Compose; shared OBS/DEV | D1 ratified at `8c8a79de1578`, [pass 02 DEFENDED](open/grafana-observability/committee/pass-02.md); [construction group](../changes/open/grafana-observability/README.md) 01–04 commissioned, native execution held, G1–G4 pending; D2/R separate |
| [CAP-D01 Agent composition and discovery](open/agent-capabilities/README.md) | Existing agent foundation (placement provisional) | Active investigation; E1 working draft, shared runtime/seam freeze pending; no construction; Wave IV [central convergence](committee/foundation-wave-iv/portfolio-convergence.md) published 2026-12-04; independent portfolio review pending |
| [CTX-D01 Agent context, threads and memory](open/agent-context/README.md) | Existing AI Agents; shared placement proposed | Active E1 proposal: authorized native context, progressive disclosure and optional bounded history; central convergence pending; Wave IV [central convergence](committee/foundation-wave-iv/portfolio-convergence.md) published 2026-12-04; independent portfolio review pending |
| [SKL-D01 Agent Skills](open/agent-skills/README.md) | `packages/ai/agents` (proposed) | Active E1 investigation; portable standard, progressive loading, immutable artifact custody; central freeze pending; Wave IV [central convergence](committee/foundation-wave-iv/portfolio-convergence.md) published 2026-12-04; independent portfolio review pending |
| [TOOL-D01 Agent tool engineering](open/agent-tools/README.md) | AI / owning tool adapters; placement open | Active investigation; E1 proposed, not frozen or commissioned; Wave IV [central convergence](committee/foundation-wave-iv/portfolio-convergence.md) published 2026-12-04; independent portfolio review pending |
| [LLM-D01 Reliable LLM execution](open/llm-execution/README.md) | `packages/ai/models` (private policy) | E1 DEFENDED at `e2c486663` (pass 04); owner ratification pending; [LLM-D01-01 draft](../changes/open/llm-execution/README.md); Wave III [portfolio handoff](committee/foundation-wave-iii/portfolio-handoff.md) |
| [LIB-D01 Generic Library](open/library/README.md) | `packages/platform/library` (candidate) | Wave V prepared; generic versioned knowledge |
| [WSP-D01 Generic Workspace](open/workspace/README.md) | `packages/platform/workspace` (candidate) | Wave V prepared; generic working files and isolation |
| [FND-D01 Foundation integration](open/foundation-integration/README.md) | Existing foundation/AI/commerce/host owners | Wave V prepared; consumer-driven gap coordination, no new package |
| [DOM-D01 Game domain decomposition](open/game-domain-decomposition/README.md) | Story Play internal writing/workspace and proposed Inspection boundary | E3 active, [Story Play reconstruction](open/game-domain-decomposition/E3-STORY-PLAY-RECONSTRUCTION.md) on consolidated `34c0418f8`; source-level ownership and [proposed complete file map](open/game-domain-decomposition/E3-FILE-MAP.md), legacy/caller proof remains open; not defended, ratified or commissioned |
| [STO-D01 Storyteller](open/storyteller/README.md) | `packages/domain/storyteller` (candidate) | Wave V prepared; game-specific creative intelligence, generic capability consumer |
| [CAM-D01 Campaign](open/campaign/README.md) | `packages/domain/campaign` (scope provisional) | Wave V prepared; cohesive Campaign responsibilities subject to DOM-D01 convergence. Current direction carries two designs: **Stories** (management, membership, configuration, resource lifecycle) and **Story Play** (gameplay progression and the document-oriented writer) |
| [RET-D01 Knowledge Retrieval](open/retrieval/README.md) | Placement open | Wave V prepared 2026-12-05 from [recovered findings](committee/domain-wave-v/recovered-findings.md); designer assignment pending owner |
| [AUTHZ-D02 Collaborative Access](open/collaborative-access/README.md) | No shared ACL package; enforced by each resource owner | Wave V prepared 2026-12-05 from recovered findings; O1/O3 settled; designer assignment pending owner |
| [PLIB-D01 Product Library](open/product-library/README.md) | Web feature packages over Document Collections | Wave V prepared 2026-12-05; first-story slice owner-ratified 2026-12-06 (Wave VI) |
| [FSX-D01 First Story Experience](open/first-story-experience/README.md) | Web feature packages + thin Nest modules | Wave VI; owner-ratified 2026-12-06 at `7aa286d42`; construction planning |
| [SCP-D01 Starter Content and Profiles](open/starter-content/README.md) | Existing Storyteller, content-packages, `content/` | Wave VI; owner-ratified 2026-12-06 at `7aa286d42`; construction planning |
| [DWB-D01 Developer Story Workbench](open/story-workbench/README.md) | Web feature package + Story Play inspection reads | E2 owner-ratified 2026-12-06; E3 owner-ratified 2026-12-08, built and joined 2026-12-09; W6-10 evidence views open |
| [MONO-D01 Monorepo engineering](open/monorepo-engineering/README.md) | Root/workspace tooling and architecture enforcement | A1/A2/B1 Done and archived; B2 deferred; [open group](../changes/open/monorepo-engineering/README.md); C/D held |
| [DEV-D01 E2 Optional local platform services](open/development-platform-services/README.md) | Native Compose, host development | Owner-ratified, DEFENDED; [construction group](../changes/open/development-platform-services/README.md), G01 pinned mechanism PASS, independent readiness pending; E1 remains archived |
| [INFRA-D01 E2 Operational ownership](open/application-deployment/README.md) | Deployment infrastructure, operational navigation and retirement | Wave VII investigation candidate; E1 archived, native qualification outstanding; no construction or native authority |
| [UI-D01 Frontend engineering foundation](open/ui-foundation/README.md) | `apps/web`, `packages/web/*` | E1 source on main, bounded G04/G05 recorded; G06 held. [E2 owner-ratified](open/ui-foundation/E2-OWNER-ACCEPTANCE.md), [pass 03 DEFENDED](open/ui-foundation/committee/pass-03.md); [construction group](../changes/open/ui-foundation/README.md) commissioned in Cursor (02–05; 06 proof maintenance/repairs assigned); P1–P4 outstanding, P5 separate post-landing convergence |
| [USG-D01 Usage renewal](open/usage/README.md) | `packages/commerce/usage` | E1 owner-ratified and independently DEFENDED; [USG-D01-01 Done at source scope](https://github.com/DenisSkulovic/offscreen-rpg/blob/3d1c7b381e3695fa0bbcf0a10d042e2837d43f33/work/changes/archive/2026-12/other/2026-12-04--usg-d01-01-provider-expense-custody/CHANGE.md), native/funded proof held |
| [ENT-D01 Entitlements renewal](open/entitlements/README.md) | `packages/commerce/entitlements` | Corrected E1 owner-ratified; [ENT-D01-01 Done at source scope](https://github.com/DenisSkulovic/offscreen-rpg/blob/3d1c7b381e3695fa0bbcf0a10d042e2837d43f33/work/changes/archive/2026-12/other/2026-12-04--ent-d01-01-pure-eligibility/CHANGE.md); Done at source scope on `implementation/entitlements`; funded integration held |
| [AGT-D01 Agent turn execution and orchestration](open/agent-execution/README.md) | Existing AI / Agents and Models; placement provisional | Owner-launched design, native baseline proposed; E1 draft, no construction; Wave IV [central convergence](committee/foundation-wave-iv/portfolio-convergence.md) published 2026-12-04; independent portfolio review pending |

## Wave VI | First playable development experience

Owner direction: drive the design wave from the complete first-story browser journey and a transparent Dev UI. Current state: [README](committee/first-playable/README.md), [shared contracts](committee/first-playable/CONVERGENCE.md) and one current candidate per dossier. All six were independently defended, counterpart-accepted and **owner-ratified 2026-12-06 at `7aa286d42`** for design and canon promotion and construction planning. Construction is not commissioned.

| Design | Record | Standing |
| --- | --- | --- |
| FSX-D01 First Story Experience | [open/first-story-experience](open/first-story-experience/README.md) | Ratified; construction planning |
| SCP-D01 Starter Content and Profiles | [open/starter-content](open/starter-content/README.md) | Ratified; construction planning |
| DUR-D01 Durable Writer and Funded Execution | [open/durable-agent-execution](open/durable-agent-execution/README.md) | Ratified; construction planning; funded activation held (Usage lane concurrency, operator runbook) |
| LWP-D01 Live Writer Progress | [open/agent-streaming](open/agent-streaming/README.md) | Ratified; construction planning |
| DWB-D01 Developer Story Workbench | [open/story-workbench](open/story-workbench/README.md) | E2/E3 ratified; E3 joined 2026-12-09; W6-10 commissioned with holds |
| PLIB-D01 Product Library (first-story slice) | [open/product-library](open/product-library/README.md) | Ratified; construction planning |

## Wave V | Shared writer walkthroughs (2026-12-05)

Owner-directed continuation: [shared end-to-end examples](committee/domain-wave-v/walkthroughs/README.md) capture actual illustrative setup, opening, continuation, retrieval, model-visible context, writing skills, text-first narrative and long-story knowledge lifecycle. Central owns the shared examples; dedicated designers maintain their own mechanisms and offers. Start with happy paths to clarify interactions; preserve accepted guarantees, native proof, independent defense and owner decisions. No new approval gate, package decision, source commission or work selector. RET and AUTHZ have individually owner-launched published candidates at the inspected baseline; earlier prepared-only catalog language is historical for those two. Delegation is a focused additional investigation direction; consult its actual dedicated promotion before changing catalog/dispatch. No automatic successor activation.

## Wave V | Domain and reusable application capabilities

Owner-directed preparation 2026-12-05, baseline `737b5d7c877486ce3d47834652d766c94ab58e00`. Wave IV E1-A/E1-B integrated at this revision; source/offline and provider-free native specimen acceptance only. No real inference, funded integration or workload activation inferred. The owner requests splitting generic Library and Workspace, comprehensive game-domain decomposition, remaining foundation integration and preparation for parallel design. **No construction commission or canonical package placement ratification.** Open dossiers are the current prepared investigation horizon; individual launch prompts appoint their dedicated owner. `work/QUEUE.md` remains unchanged; no implicit dispatch.

| Investigation | Parallel start | Indispensable convergence |
| --- | --- | --- |
| FND-D01 | Current foundation inventory/gates and actual seams | Concrete first-consumer requirements from game and generic owners; no duplicate predecessor authority |
| LIB-D01 | Generic collection, pinned view and transaction investigation | Readonly source/output seam with WSP; atomic caller transaction with CAM/DOM; STO consumer needs |
| WSP-D01 | Generic working environment and maintained workspace comparison | Pinned readonly sources and explicit artifact selection; no automatic publication; durable needs with STO/FND |
| DOM-D01 | Full product responsibility landscape | Provisional owners/edges before CAM freeze; share requirements with all owners |
| STO-D01 | Creative behavior, mission and source-backed agent investigation | DOM/CAM authority; LIB/WSP tools; FND generation and workload seam |
| CAM-D01 | Lifecycle, ownership, invariants and narrative slice investigation | DOM ownership decisions; LIB transaction and STO mission/proposal seam; FND workload requirements |

Run the six investigations concurrently once individually launched. DOM-D01 coordinates game responsibility/ownership convergence; FND-D01 coordinates existing foundation owners and gaps; the owner/central custodian resolves material cross-domain tradeoffs. Each designer edits only its own dossier; shared catalog or canonical contract changes belong to central custody. Record counterpart offers and exact evidence revision, not unilateral acceptance; independent work may proceed while unresolved cross-owner semantics gate only dependent scope. No speculative package, service, generic framework or future feature activation. Prefer mainstream mechanisms and small representative specimens. Separate product decisions from technical evidence; present visual owner briefing with actual/proposed tree, alternatives, evidence and risk before material ratification. Follow existing design lifecycle and independent defense. No new approval gate, work selector or source commission. Additional game designs require explicit owner selection after DOM-D01 proposes boundaries. Deferred agent entries remain held except selected requirements coordinated through FND-D01.

**Supersession:** original `open/library-and-workbench/` at `737b5d7c877486ce3d47834652d766c94ab58e00` is retained in place as historical/link compatibility, not active or dispatchable; LIB-D01 and WSP-D01 are the successors. No old accepted product/technical policy is silently revoked. Reconcile package-map and canonical contract changes at actual ratification. No archive pruning/deletion in this preparation.

**Recovered findings (2026-12-05):** a central-ownership session (`f1c68148d..76fcfedfc`) was rejected by the owner and reverted in `d8b9b9939`. Its valuable mechanisms are recorded as **inputs for the dedicated designers to evaluate**, with an assignment matrix, the genuine owner decisions O1–O3 and the explicitly rejected material, in [recovered findings](committee/domain-wave-v/recovered-findings.md). They remove or narrow no existing requirement.

Raw inputs: [docs/Denis_stuff_dont_delete](../../docs/Denis_stuff_dont_delete/).

[Work taxonomy](../../WORKFLOW.md#work-items) · [QUEUE](../QUEUE.md) · [Git lifecycle](../../.agents/rules/git-lifecycle.md)
