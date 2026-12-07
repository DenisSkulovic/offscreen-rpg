# DOM-D01 E3 | Story Play reconstruction

**Standing:** Open design investigation, 2026-12-07. Owner-selected scope and working direction, not a frozen architecture, independent verdict, ratification, Change packet or construction commission. Design and integration target: `main`. Source baseline [`34c0418f848a2b5ce5e8d0530210a165d2c9aba8`](https://github.com/DenisSkulovic/offscreen-rpg/tree/34c0418f848a2b5ce5e8d0530210a165d2c9aba8); source consolidation `3876988b4a767c11478beff15d44ed5ff8e8a66a`. [Front door](README.md) · [Source map](STORY-PLAY-SOURCE-MAP.md) · [Human Ownership Renewal](../../../undertakings/open/human-ownership-renewal/UNDERTAKING.md).

## 1. Why we are doing this

Story Play began as the home of gameplay. It now contains accepting player actions, pricing and authorizing work, writing, working files, storage, publication, durable execution, reads, streaming and developer diagnostics. On the frozen tree it has 117 source files and 681,192 bytes (665 KiB), excluding tests and documentation. The owner expects considerable growth and wants to be able to read and maintain the code personally. The aim is not smaller numbers on a chart: it is to make the next feature have an obvious home and the existing behavior easy to follow.

All unrelated development is paused. The integration custodian reported selective WVW-R02 integration on top of Wave VI, not a wholesale replacement with earlier Wave V code. The owner wants ChatGPT and the owner to decide the architecture responsibly, then use Claude Code with Sonnet for decisive reconstruction. The executor receives a decided architecture, not permission to invent it. No construction until the existing design defense, owner ratification, planning and commission gates are satisfied.

**Language:** reason accurately in ordinary words. Describe what a player, writer or developer does, what is stored, what changes and what happens on failure. Use established precise terms when they matter; do not make a new architectural noun out of every distinction. [Code quality](../../../../.agents/rules/code-quality.md#design-and-human-readability) owns the general convention. A conceptual distinction alone is not a reason for a separate package, class, interface or framework.

## 2. Scope and preserved behavior

This evolution changes the physical organization and ownership of existing Story Play source. It does not change the first playable product, Storyteller behavior, prompts, tool protocol, model or provider policy, storage design, user permissions, billing, HTTP behavior, existing persisted values, or native infrastructure. No new combat, inventory, relationships, time, autonomy, branching, collaboration or other gameplay features are selected. No deployment, funded activation, provider spend, destructive operation, migration or qualification waiver follows from this dossier.

The [Wave V bounded ratification](../../committee/domain-wave-v/E2-RATIFICATION-CANDIDATE.md#11-ratification-owner-decision-2026-12-05-reviewed-candidate-3904ba3c1) and [Wave VI shared contracts](../../committee/first-playable/CONVERGENCE.md) are the accepted predecessor constraints. E3 proposes a new organization for the realized source, not a competing product specification. In particular retain the finance-first command and publication transactions, single authorized progression slot, immutable historical identities, exact configuration and reference pins, working changes and drafts, evidence and erasure, provider dispatch and recovery safeguards, and current development-only diagnostic access. Current unqualified or defective behavior must not be declared accepted merely because its source is on main. Existing unresolved proof owners remain responsible; a move does not fix a race or qualify a runtime.

## 3. What the product does

| Responsibility | Plain question | Existing natural owner / proposed direction |
| --- | --- | --- |
| Story management | Which story exists, who belongs to it, and how is it configured? | `stories` (retain) |
| Writer profiles | Who is the writer, and what profile and skills define it? | `storyteller` (retain) |
| Playing | What action is allowed, what work was accepted, and what became history? | `story-play` (retain, reorganize) |
| Writing | What is the assignment, what can the writer read or edit, and how is the work run and completed? | `story-writing` (working proposal) |
| Inspection | Who may inspect private execution details, and what evidence can they see? | `story-inspection` (working proposal) |
| Generic document operations | How do collections, editions, sharing and retrieval work? | `document-collections` (retain) |
| Generic model/agent and finance operations | How do reusable model execution, agent turns and Usage work? | Existing Agents, Models, Usage and Entitlements (retain) |

A normal action is quoted and accepted, a generation attempt is started, the writer reads and edits documents and submits a proposal, the proposal is checked and published, and the player reads the result. A prepared opening publishes without a generated attempt. A retry is another execution of the same accepted work, not a new progression slot. These distinctions explain the data and the code better than an inventory of technical layers.

## 4. Options and working recommendation

Compare physical packages against ordinary feature folders, not against an imaginary microservice architecture. All options keep the existing deployable API, Web and Worker, ordinary in-process TypeScript calls, one PostgreSQL database and native SDKs. The repository already enforces declared dependencies, public exports, acyclic packages and browser/workflow closures. A boundary is worthwhile only if it improves ownership, permissions, dependency closure or change locality enough to pay for its interfaces.

| Option | Real benefit | Cost / concern | Current disposition |
| --- | --- | --- | --- |
| One Story Play package with cohesive internal folders and narrow subpaths | Lowest code-motion risk; no extra inter-package calls or public APIs; retain private transaction helpers | Physical package still carries writer/Temporal/inspection dependencies; weaker enforcement of ownership | Serious comparator, not dismissed |
| Story Play + Story Writing + Story Inspection | One obvious home for writing end-to-end, diagnostic permissions separate, potential removal of Temporal from gameplay | Must establish a small real API to play state; avoid exposing private SQL and transferring spend authority | Preferred working direction, evidence-gated |
| Separate Story Generation from Story Writing | Distinguishes creative composition from durable execution | Same actual workload; one more dependency edge, extra vocabulary and shared policy | Rejected as the working direction; use folders in one writing package |
| Separate Story Workspace | Could isolate a real document capability | Current workspace tied to attempt authority, publication and erasure; generic Collections already exists | Open only if a concrete independent boundary is demonstrated; not selected |
| Separate story publication, generic evidence, shared tables/core, or new service | Superficially smaller packages | Mutual foreign keys, atomic writes and shared state; likely cyclic edges or duplicate abstractions | Reject for this evolution |

The owner challenged the initial writing/generation split. The distinction between choosing the writer's instructions/tools and running them durably is real, but it does not by itself warrant separate workspaces. Keep them together for now. There is no `story-generation`, `story-contracts`, `story-core`, generic workspace or transport framework in the working recommendation. If a distinct writing package requires a jungle of interfaces, keep more of it inside Play instead. The alternative must be decided by the planner before implementation, not chosen opportunistically by the executor.

## 5. Proposed destination (not frozen)

```text
packages/domain/
  content-packages/          existing starter/world/rule material
  stories/                   identity, membership, configuration
  storyteller/               reusable writer profiles and skills
  story-play/                authoritative gameplay state and operations
  story-writing/             writing work, including native Temporal execution
  story-inspection/          developer inspection and audit
```

```mermaid
flowchart TD
  API[API] --> Play[Story Play]
  API --> Writing[Story Writing]
  API --> Inspect[Story Inspection]
  Worker[Worker] --> Writing
  Worker --> Inspect
  Writing --> Play
  Inspect --> Play
  Play --> Stories[Stories]
  Play --> Collections[Document Collections]
  Play --> Usage[Usage / Models as required]
  Writing --> Agents[Agents]
  Writing --> Profiles[Storyteller as required]
```

This is the intended direction, not a measured compiler graph or all possible edges. No reverse import from Play to Writing or Inspection; no cycle. Apps assemble the real capabilities using their already existing ordinary composition mechanisms, not business logic or a service locator. Preserve current native host extraction (`apps/worker/src/transports/temporal.ts`) and role composition. Developer preview capability may be supplied by the existing narrow callback/port in the host; writing must not gain diagnostic grant authority. The broader WRK-D01 transport expansion remains separate and uncommissioned.

### Story Play: what the game permits and remembers

Proposed neighborhoods, subject to the source map and next design pass:

```text
story-play/src/
  commands/                    launch, decisions, opening, retry, quotes, status
  attempts/                    attempt lifecycle, executor checks
    steps/                     financially authorized model calls and recovery records
    tool-effects/              recorded tool actions, including refused/skipped actions
  workspace/                   editable files, file revisions and receipts
    drafts/                    retained private drafts
  content/                     stored text and erasure
  publication/                 submitted changes, prepared/generated publication, references
  reads/                       player view, lists, publications and archive
  progress/                    player snapshots, hints and stream
  db/tables/                   groups of related table declarations
  schemas/                     browser-safe contracts
  index.ts                     curated exports
```

Treat `writer/policy.ts` as a real common rule, not a reason for circular imports. Play's existing quote/funding code needs writer purpose and limits; writing/execution needs those same limits. Keep the existing authoritative policy in Play or an equally direct existing owner reachable by both, with a deterministic workflow-safe entrypoint as required. No duplicated limits, new shared package or generic injected policy framework. Exact split of the pure writer policy, proposal schemas, execution limits and provider-specific configuration is open until the interface pass.

### Story Writing: one writing job from start to finish

Proposed organization: `context/`, `tools/`, `workflows/`, `activities/`, `recovery/` only where there is real code and useful cohesion, with explicit entrypoints. The native Temporal client/workflow/Activity dependencies are a concrete reason to consider moving hosting out of gameplay. Keep the writer's composition, instructions, manifest, native Mastra tools and agent turn close to their real use; do not create a service per function. Workflow code must remain deterministic, with actual SDK bundling/replay proof, not merely a type-only import claim. Preserve registered workflow and Activity names, task queues, IDs, retry and timeout behavior, encrypted payloads, and native Worker lifecycle.

Writing should call Story Play's operations to edit files, record effects, reserve/settle model work and submit the result. It should not gain independent write authority over Play tables or trusted Usage composition. `activities/index.ts` and recovery currently do direct SQL/financial work. Move those business operations to their proper owner before extraction, or retain the relevant implementation in Play if extraction creates disproportionate forwarding. Do not prescribe an abstract transport or a separate interface for every internal helper. A `generateStep` operation which coordinates the actual paid step may remain Play-owned despite its name. The exact native context, mission composition and recovery split needs source-level resolution.

### Story Inspection: a window into the work

Developer-specific authorization, designation, audited reads, workbench metadata, dev stream and live preview belong together. It owns its two diagnostic tables; it reads authoritative execution records, but does not own those records or model/working-file mutations. Existing designation callback runs inside launch's transaction; retain this atomicity and default-deny behavior. Existing audited read returns only after its access record commits; preserve concealment and independent denial audit. Use the existing owner read operations or explicitly documented read-only joins for inspection. Separate dev-only preview and player progress without a generic event or subscription engine. Preserve safe browser schemas, shared Redis hint behavior and development-only disclosure controls.

## 6. Database ownership and atomic work

Sixteen actual tables are inventoried in [source map §2](STORY-PLAY-SOURCE-MAP.md#2-table-ownership). Working direction: Play retains fourteen authoritative tables; Inspection gets the two diagnostic designation/access tables; Writing gets none. Table declarations are moved, not copied. Keep current physical database names, columns, constraints, FKs, indexes, grants, journal, applied migrations and data. A code relocation is expected to need zero SQL migrations; prove that rather than assume it. Existing migration registry and canonical snapshot/identity tests are the proof route.

Three transactions are particularly important to this boundary:

- Accept the player's action: preserve the finance-first transaction, story creation where applicable, command receipt, captured configuration, admitted slot, Usage reservation and pending attempt. The launch's optional diagnostic designation remains in this same transaction. No separate commit or asynchronous synchronization just because a package changes.
- Edit/submit/publish: binding creates one working set per attempt; edits record revisions and receipts under the current authority; submission freezes selected changes. Publication checks financial clearance and commits the managed edition, publication rows, retained/released drafts, attempt and working-set state together. Keep the private publication write body behind its existing predicates, not a new public unrestricted write API.
- Erase content: preserve the exclusive story content lock, affected attempt/working-set ordering, bounded content re-encoding, tombstone and durable pending-history-erasure marker. The Temporal history cancellation/deletion call can move to Writing, but the Play-owned persistence and existing ordering/commit boundaries must remain. No direct writes to another owner's tables.

The accepted contracts own the exact algorithms; the source map anchors the present implementation. The design is intentionally not an opportunity to redesign lock orders, change financial classification, merge read and write authority checks, or claim recovery correctness without proof.

## 7. Make the remaining code understandable

Prefer concrete local responsibility names over vague buckets. `launch.ts` should launch a story, not be the common home of quote and finance helpers. `decision.ts` should implement the decision rather than also own general command execution. A content lock used by storage, file tools and publication belongs with content. `activities/index.ts` is an implementation, not merely exports; give its substantial factory a descriptive filename. Keep model steps and tool effects together as attempt records, not under workspace solely because some tool calls edit files.

Candidate local names (decide after reading the real functions): `commands/` instead of top-level `admission/`, `workspace/` instead of `working/`, `recovery/` instead of `reconcile/`, `activities/create-activities.ts` rather than a large index, `publication/writer-references.ts` instead of `at-hand/convert.ts`. Examples `createAttemptWriteCheck`, `createAttemptReadCheck`, `lockContentAgainstErasure`, `saveSubmittedProposal` must still make their transaction/locking/freeze semantics explicit. Keep terms such as admission, attempt, publication and fence where they genuinely distinguish meaning; no automatic renaming campaign. Internal naming decisions do not rename persisted discriminants, public tool names, URLs, Workflow/Activity names or database identifiers.

Group table definitions into a few coherent modules (`gameplay`, `workspace`, `execution-records`, `content`), keeping mutually referencing declarations together and avoiding module initialization cycles. Inspection has a separate `db/tables.ts`. Prefer a few useful modules to a file per helper; keep code comments scan-first and accurate. No technical-layer dumping grounds, unnecessary service classes, generic repositories, wrapper frameworks, event buses or registries.

Investigate retiring `admission/admit.ts`'s old provider-free dispatcher. It is not safe to delete wholesale: funded commands use helpers from it and existing provider-free integration tests use `admitInTransaction`. Establish complete current caller inventory and map every meaningful test guarantee to maintained production-path tests or a narrowly justified test fixture. Remove obsolete executable behavior and old exports only after the replacement is established. Do not silently drop product capability or financial/authority/replay proof. This is a separate decided part of the future reconstruction, not authorized by publishing E3.

## 8. Open decisions and next milestone

| ID | Decision that still needs to be made | Evidence / acceptance criterion |
| --- | --- | --- |
| E3-01 | Three packages versus cohesive folders (and possibly inspection-only extraction) | Actual runtime/type imports and public operation list; demonstrate which dependencies/ownership improve, count newly exposed functions and forwarding code; reject if benefit does not justify plumbing |
| E3-02 | Workspace ownership: remain in Play or extract genuine independent document behavior | Trace file edits, drafts, content and publication; compare current WSP/Collections/Play owners; no generic duplication, no new cycles, no cross-owner writes or split transaction |
| E3-03 | Exact Play-to-Writing calls | List existing functions, input/output types and caller sites; assign paid step, attempt binding, mission context, settled tools, submission, recovery and policy; no broad trusted Usage API access, no private table-write escape hatch |
| E3-04 | Inspection boundary | Move two table declarations and audit/designation owner; exact read-only query ownership, host wiring, browser schemas and hint/preview imports; keep existing transactional authorization |
| E3-05 | Legacy provider-free path | Complete reachable caller and coverage map; preserve witnesses and choose retirement or precisely bounded retention |
| E3-06 | Physical source, exports and proof map | Full current-to-target file/function/test map; actual manifests, dependency/retirement rules, registry, build/runtime paths and unchanged durable contracts; size/coupling trade-off and no obsolete copies |

Planner owns these decisions. Next work is E3-01/E3-03 together: enumerate the actual writing/Play calls and determine the smallest boundary. This is the discriminator between a valuable extraction and overengineering. Use source-level research, maintained native examples and pinned SDK documentation as needed; use bounded provider-free specimens only for material uncertain behavior. Prior chat's conceptual diagrams are not evidence of a compiled acyclic graph. External conventionality comparison and any actual specimens remain open; do not cite nonexistent evidence or claim completed review. See [source map](STORY-PLAY-SOURCE-MAP.md) for anchors.

## 9. Implementation and acceptance boundary (future)

Before commission: complete the decision set, compare the simple in-package alternative, settle the source map and public contracts, reconcile counterpart owners, and obtain independent formal architecture defense and explicit owner ratification. Present before/after tree, actual dependency graph, size and complexity changes, exact table ownership, retained guarantees, risks and permission boundary in the visual owner briefing. Then create bounded implementation instructions under the existing lifecycle; owner preference is Claude Code with Sonnet. No implementation packet yet.

Required final evidence includes: frozen baseline/diff; all original intended operations and callers retained; no unapproved new runtime dependencies or package cycles; browser and Temporal workflow closure checks, native build/bundle and replay; exact migration/registry/snapshot/schema equivalence and preserved SQL/transaction/lock behavior; focused funded admission (provider-free synthetic), authority, tool effects, working documents, erasure, publication, status and recovery witnesses; developer access/preview concealment and audited-read behavior; no duplicate legacy route/dispatcher or broad new bypass exports; production builds/typechecks and affected tests. Existing unrun Wave V/VI native/browser/funded activation obligations remain explicit and separately owned. Use established proof and resource authority. No provider spending or deployment. Distinguish source checks, native qualification and acceptance. A human must be able to find each representative operation from a package README and understand its important steps without reconstructing the design history.

The owner has authorized recording this design and ordinary language convention, not ratifying the proposed package boundaries. All unresolved design choices remain open. No source was changed or tested in this workshop.
