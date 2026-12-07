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
| Writing | What is the assignment, what can the writer read or edit, and how is the work run and completed? | `story-play/src/writing/` (current planner recommendation; physical extraction reconsidered below) |
| Inspection | Who may inspect private execution details, and what evidence can they see? | `story-inspection` (working proposal) |
| Generic document operations | How do collections, editions, sharing and retrieval work? | `document-collections` (retain) |
| Generic model/agent and finance operations | How do reusable model execution, agent turns and Usage work? | Existing Agents, Models, Usage and Entitlements (retain) |

A normal action is quoted and accepted, a generation attempt is started, the writer reads and edits documents and submits a proposal, the proposal is checked and published, and the player reads the result. A prepared opening publishes without a generated attempt. A retry is another execution of the same accepted work, not a new progression slot. These distinctions explain the data and the code better than an inventory of technical layers.

## 4. Options and working recommendation

**Current planner recommendation:** retain the writing job and its durable execution as a cohesive internal area of Story Play; extract developer inspection into a separate package if its narrow read and preview boundary is confirmed. Workspace ownership remains open. This is a material refinement of the earlier three-package proposal, for owner discussion and eventual independent defense, not a ratification or a direction to implement. The source does not establish that a writing package is impossible. It establishes a real cost that the earlier proposal understated.

All options keep the existing deployable API, Web and Worker, ordinary in-process TypeScript calls, one PostgreSQL database and native SDKs. Compare actual code and call boundaries, not names on a diagram.

| Option | Real benefit | Cost / concern | Current disposition |
| --- | --- | --- | --- |
| One reorganized Story Play, including inspection | Fewest cross-package APIs; all transactions private | Diagnostic grant/audit ownership and preview delivery remain mixed with gameplay; less explicit dependency boundary | Viable fallback if inspection extraction fails its own boundary check |
| Story Play + Story Writing + Story Inspection | Potential removal of four Temporal SDK dependencies from Play; separate creative-work source | Existing writer and Activity code directly uses Play state, financial operations and many private helpers; extracting intact would violate ownership or expose internals | Not preferred for E3; reopen only for a stronger concrete boundary, not file size |
| Story Play with internal writing + Story Inspection | Keeps the whole writing job, authority and transaction helpers close; separates independent developer audience and two diagnostic tables | Does not remove Temporal/Mastra from Play's package manifest; retained Play is still large, so meaningful internal reorganization and workspace analysis are essential | Preferred planner recommendation, owner confirmation and exact inspection proof pending |
| Separate only the native writing execution host | Clear runtime dependency boundary; relatively little code | The writer's actual composition/tools stay in Play; native start/recovery still needs owner operations; a separate runtime package would not by itself solve the main readability problem | Credible alternative if build/runtime closure warrants it; no selected new runtime package |
| Separate writing from generation | Distinguishes creative composition from durable execution | Same actual job, extra package and shared policy | Rejected; use native folders |
| Separate story workspace | Could isolate a real document capability | Current workspace tied to attempt authority, publication and erasure; generic Collections already exists | E3-02 open; compare actual generic and story-specific responsibilities |
| Separate publication, generic evidence, shared tables/core, or new service | Superficially smaller packages | Mutual foreign keys, atomic writes and shared state; likely cyclic edges or duplicate abstractions | Reject for E3 |

### Why the writing package costs more than its name suggests

On frozen `34c0418f8`, `writer/compose.ts` has two levels, `composeWriter()` and `composeWriterMission()`. The former is not a pure creative function: its `WriterParts` still includes `Db`, story/set identity, write/read fences, filesystem factories, grep, research and submission. It builds the native Mastra Workspace, binds settled reads and recorded writes and supplies the agent manifest. The latter directly selects the attempt, admission and working set, creates the authority checks, loads active drafts, assembles reference mounts and resolves actual working documents. Moving these intact would transfer direct database access or expose multiple private operations.

| Actual caller | What it needs from the same game state | Consequence of extraction |
| --- | --- | --- |
| `activities/index.ts`: `facts()`, `owned()`, `mission()` | Attempt, admission, workspace, Usage actor and actual executor identity; per-process mission cache | A cohesive owner query is possible; cannot export broad SQL access or let the caller choose authority |
| `writer/compose.ts`: `composeWriterMission()` | `createFence`, `createReadFence`, `workingFilesystem`, `effectiveDocuments`, `loadActiveDrafts`, `readUnerasedTexts`, pinned editions and mount authorization | Requires real owner-level tool/mission operations or many private exports; merely moving the file is not a boundary |
| `writer/file-reads.ts`, `file-writes.ts`, `search-overlay.ts`, `grep.ts`, `research-tools.ts` | Settled reads, disclosure evidence, refusal recording, file revisions and actual edit authority | Keep the existing transaction and tool-effect behavior together; a generic file API or callback-per-query is not a solution |
| `activities/generate-step.ts` | `captureBodies`, `prepareStableWire`, `reserveStep`, `authorizeStep`, `consumePermit`, `releaseUnsentStep`, `storeResult`, `settleStep`, `recordEffectId`; Models owns the actual send | Existing trusted Usage composition is Play-only. Move no trusted financial API to a new package just for layout |
| `activities/index.ts`: `bind`, `abandon`, `recoverStep`, `releaseStep`, `recordNotInvoked`, `closeFinance`, `publish`, `admitOpening` | Attempt lifecycle, model-step outcomes, skipped tools, settlement, publication and continuation; opening uses `financeTransaction` | Existing meaningful domain functions, currently private or narrowly exported. A new package would need a deliberately larger execution API |
| `execution/start.ts`, `reconcile/reconcile.ts`, `reconcile/executions.ts` | Pending-start query, five recovery query classes, finance-first opening, close/publication, exact run state and erasure marker | Native Temporal calls can be distinguished from DB operations internally; extracting requires new query/transition entrypoints or a broader read contract |
| `writer/policy.ts`, `writer/run.ts`, `execution/writer-policy.ts` | Shared writer purposes, step limits and deterministic execution policy; quote and funding must use the same definitions | Avoid reverse imports and duplicated policy; no `core` or `contracts` package |

The existing `createActivities` already uses twelve named operation dependencies (`OPERATIONS`), including `financeTransaction`, the native start and recovery calls and the writer mission factory. This is not a measurement of twelve required new public APIs: several operations could remain private behind a cohesive owner call. It does show the actual breadth of the writing job's dependence on accepted gameplay state. An earlier rough 19-file extraction (~103 KiB) did not account for these responsibilities. Moving only the Temporal host would address runtime dependencies, not the bulk of writing and workspace code. Do not equate files moved with coupling removed.

**Conventionality evidence:** Temporal's maintained [production Worker sample](https://github.com/temporalio/samples-typescript/blob/main/production/src/worker.ts) uses native Worker registration with workflow path/bundle and Activities, and the [hello-world Workflow](https://github.com/temporalio/samples-typescript/blob/main/hello-world/src/workflows.ts) uses a type-only Activity import and native `proxyActivities`. The [sample catalog](https://github.com/temporalio/samples-typescript/blob/main/README.md) also describes a monorepo variant; both physical layouts are possible. Node's [v24 package documentation](https://nodejs.org/download/release/v24.20.0/docs/api/packages.html#subpath-exports) describes explicit subpath exports without a new package. These are native structure references, not proof of Offscreen's pinned Temporal 1.24.0 build or replay. Offscreen already has eight explicit subpaths; organizing the job internally and curating them is an ordinary solution. No external dependency change selected. A complete compiler graph and native proof remain future work.

The owner challenged turning writing and generation into separate packages; the same reasoning applies to writing and gameplay when the actual writes and authority are intertwined. Separation should reduce the number of things a reader must understand, not replace relative imports with an elaborate set of adapters.

## 5. Proposed destination (not frozen)

```text
packages/domain/
  content-packages/          existing starter/world/rule material
  stories/                   identity, membership, configuration
  storyteller/               reusable writer profiles and skills
  story-play/                gameplay, writing jobs and authoritative state
  story-inspection/          developer inspection and audit (proposed)
```

```mermaid
flowchart TD
  API[API] --> Play[Story Play]
  API --> Inspect[Story Inspection]
  Worker[Worker] --> Play
  Worker --> Inspect
  Inspect --> Play
  Play --> Stories[Stories]
  Play --> Collections[Document Collections]
  Play --> Usage[Usage / Models as required]
  Play --> Agents[Agents]
  Play --> Profiles[Storyteller as required]
```

This is the current recommended package direction, not a compiled dependency graph. No reverse import from Play to Inspection; no cycle. Apps assemble the real capabilities using their existing ordinary composition mechanisms, not business logic or a service locator. Preserve current native host extraction (`apps/worker/src/transports/temporal.ts`) and role composition. Developer preview capability may be supplied by the existing narrow callback/port in the host; writing must not gain diagnostic grant authority. The broader WRK-D01 transport expansion remains separate and uncommissioned.

### Story Play: clear neighborhoods for one story lifecycle

Proposed layout to resolve against the exact file map and E3-02 workspace analysis. Folders are navigation, not new service interfaces. Group related operations at a useful granularity.

```text
story-play/src/
  commands/                    launch, decisions, opening, retry, quotes, status
  writing/                     one writing job from start to finish
    attempts/                  attempt lifecycle, executor checks
    steps/                     financially authorized model calls and outcomes
    tool-effects/              recorded tool actions, including refused/skipped actions
    context/                   mission and context assembly
    tools/                     story-specific bindings, search and submission tool
    workflows/                 native Temporal workflows
    activities/                native Activity registration and dispatch
    recovery/                  pending starts and interrupted work
    policy.ts                  shared writer purpose and limits
    run.ts                     actual Agents turn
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

Exact placement of the native start functions, recovery queries, compose factory, proposal validation and shared limits is to be resolved in the file map; do not make an empty folder for a future feature. The existing deterministic Workflow import graph must remain valid, including path-based enforcement that currently recognizes `src/workflows/` and `*.workflow.ts`. If nested Workflow files are selected, update enforcement and its negative fixtures, not the safety guarantee. Maintain the existing `@offscreen/story-play/workflows` and `/worker` entrypoint roles, with relocated targets. Use existing `/admission` or a deliberately renamed `/commands` API only after actual caller reconciliation; no new public package API for ordinary internal writing/Play calls. Keep `/schemas` browser-safe. No broad export of private table writes, `Fence` creation, paid-step custody or unchecked publication. The owner-facing naming contract will be decided with the full map.

One writer policy remains reachable from quote/funding and from deterministic workflow code. Keep common limits pure and do not duplicate them. Preserve the existing native Activity and Workflow registered names, task queues, IDs, retries, deadlines, encrypted payloads, and native Worker lifecycle. Keep financially sensitive model-step operations and all Play mutations in their existing authority, with clearer internal modules. Writing-specific tools still use the real owner operations, and no new transport or job framework is introduced.

### Story Inspection: a window into the work

Developer-specific authorization, designation, audited reads, workbench metadata, dev stream and live preview belong together. It owns its two diagnostic tables; it reads authoritative execution records, but does not own those records or model/working-file mutations. Existing designation callback runs inside launch's transaction; retain this atomicity and default-deny behavior. Existing audited read returns only after its access record commits; preserve concealment and independent denial audit.

The existing actual interfaces make this a stronger physical separation than writing:

- `inspection/providers.ts:inspectionLaunchDeps()` returns only the launch's `designate` and `holdPermitted` functions. `apps/api/src/modules/story-play/command-dependencies.ts` already composes them into `LaunchDeps`. Preserve this narrow interface and same transaction, move the provider to Inspection, and keep the existing refusal semantics. No Play import of Inspection implementation.
- `progress/preview-publisher.ts` defines `PreviewPublisher.forStep(target) -> publish(text)`. `activities/generate-step.ts` and `activities/index.ts` need the structural publishing contract, not the developer authorization implementation. Keep the small consumer-owned `PreviewPublisher`/`PreviewTarget` contract with Play's optional preview input; the Inspection implementation returns it using a type-only import. Worker already calls `installPreviewPublisher`. Preserve default-off behavior and per-piece authorization, freshness, sequence, bounds and failure suppression. Do not introduce a generic event system.
- `inspection/manifest.ts` and `inspection/events.ts` use read-only queries over Play admission/attempt/step/effect/publication records and the player-phase helper. Decide the exact documented read-only joins versus coherent Play read helpers under E3-04. Do not give Inspection write authority or export an unchecked read of private bodies. `progress/dev-stream.ts` already uses player hint channel and `PlayerStreamDeps`; keep genuine shared types/helpers on their proper existing owner, avoid a reverse import. Browser inspection schema consumers must move without expanding server closure.

The proposed two-table extraction is still subject to E3-04's exact source/consumer and migration-registry proof. If it needs a broad new interface or changes diagnostic behavior, revise the design before commission.

## 6. Database ownership and atomic work

Sixteen actual tables are inventoried in [source map §2](STORY-PLAY-SOURCE-MAP.md#2-table-ownership). Working direction: Play retains fourteen authoritative tables (including the internal writing job’s stored records); Inspection gets the two diagnostic designation/access tables. No separate writing persistence owner or schema is proposed. Table declarations are moved, not copied. Keep current physical database names, columns, constraints, FKs, indexes, grants, journal, applied migrations and data. A code relocation is expected to need zero SQL migrations; prove that rather than assume it. Existing migration registry and canonical snapshot/identity tests are the proof route.

Three transactions are particularly important to this boundary:

- Accept the player's action: preserve the finance-first transaction, story creation where applicable, command receipt, captured configuration, admitted slot, Usage reservation and pending attempt. The launch's optional diagnostic designation remains in this same transaction. No separate commit or asynchronous synchronization just because a package changes.
- Edit/submit/publish: binding creates one working set per attempt; edits record revisions and receipts under the current authority; submission freezes selected changes. Publication checks financial clearance and commits the managed edition, publication rows, retained/released drafts, attempt and working-set state together. Keep the private publication write body behind its existing predicates, not a new public unrestricted write API.
- Erase content: preserve the exclusive story content lock, affected attempt/working-set ordering, bounded content re-encoding, tombstone and durable pending-history-erasure marker. The Temporal history cancellation/deletion call belongs in internal writing recovery, but Play-owned persistence and existing ordering/commit boundaries must remain. No direct writes to another owner's tables.

The accepted contracts own the exact algorithms; the source map anchors the present implementation. The design is intentionally not an opportunity to redesign lock orders, change financial classification, merge read and write authority checks, or claim recovery correctness without proof.

## 7. Make the remaining code understandable

Prefer concrete local responsibility names over vague buckets. `launch.ts` should launch a story, not be the common home of quote and finance helpers. `decision.ts` should implement the decision rather than also own general command execution. A content lock used by storage, file tools and publication belongs with content. `activities/index.ts` is an implementation, not merely exports; give its substantial factory a descriptive filename. Keep model steps and tool effects together as attempt records, not under workspace solely because some tool calls edit files.

Candidate local names (decide after reading the real functions): `commands/` instead of top-level `admission/`, `workspace/` instead of `working/`, `recovery/` instead of `reconcile/`, `activities/create-activities.ts` rather than a large index, `publication/writer-references.ts` instead of `at-hand/convert.ts`. Examples `createAttemptWriteCheck`, `createAttemptReadCheck`, `lockContentAgainstErasure`, `saveSubmittedProposal` must still make their transaction/locking/freeze semantics explicit. Keep terms such as admission, attempt, publication and fence where they genuinely distinguish meaning; no automatic renaming campaign. Internal naming decisions do not rename persisted discriminants, public tool names, URLs, Workflow/Activity names or database identifiers.

Group table definitions into a few coherent modules (`gameplay`, `workspace`, `execution-records`, `content`), keeping mutually referencing declarations together and avoiding module initialization cycles. Inspection has a separate `db/tables.ts`. Prefer a few useful modules to a file per helper; keep code comments scan-first and accurate. No technical-layer dumping grounds, unnecessary service classes, generic repositories, wrapper frameworks, event buses or registries.

Investigate retiring `admission/admit.ts`'s old provider-free dispatcher. It is not safe to delete wholesale: funded commands use helpers from it and existing provider-free integration tests use `admitInTransaction`. Establish complete current caller inventory and map every meaningful test guarantee to maintained production-path tests or a narrowly justified test fixture. Remove obsolete executable behavior and old exports only after the replacement is established. Do not silently drop product capability or financial/authority/replay proof. This is a separate decided part of the future reconstruction, not authorized by publishing E3.

## 8. Open decisions and next milestone

| ID | Decision that still needs to be made | Evidence / acceptance criterion |
| --- | --- | --- |
| E3-01 | Physical package count | Planner recommends Play + Inspection with internal writing, after the source comparison in §4; owner confirmation and independent defense pending. A source-size reduction alone does not justify another package. |
| E3-02 | Workspace ownership: remain in Play or extract genuine independent document behavior | Next: trace file edits, drafts, content and publication; compare current WSP/Collections/Play owners; no generic duplication, no new cycles, no cross-owner writes or split transaction. A material concrete boundary may change the recommended package count. |
| E3-03 | Writing/Play interface | Planner recommends no new cross-package writing API. Internal native job organization and curated host subpaths as in §5; exact internal modules, types and deterministic entrypoint map remain to be settled with E3-06. |
| E3-04 | Inspection boundary | Move two table declarations and audit/designation owner; exact read-only query ownership, host wiring, browser schemas and hint/preview imports; keep existing transactional authorization. Existing narrow launch and preview interfaces support the recommendation, but full caller/schema proof remains open. |
| E3-05 | Legacy provider-free path | Complete reachable caller and coverage map; preserve witnesses and choose retirement or precisely bounded retention |
| E3-06 | Physical source, exports and proof map | Full current-to-target file/function/test map; actual manifests, dependency/retirement rules, registry, build/runtime paths and unchanged durable contracts; size/coupling trade-off and no obsolete copies |

Planner owns these decisions. Next work is E3-02 and E3-04: examine workspace/content ownership as a potentially more useful physical split, then settle the actual Inspection contract. Do not defend the current Play size by assumption, nor force the rejected writing package back into the plan to make the package smaller. Compare actual ownership and state transitions; then complete E3-05 and E3-06 on one target. The owner has not ratified the revised recommendation. The source-level investigation in §4 does not prove a compiled graph; an attempted bulk import inventory exceeded the connector call limit and was not completed. No native specimen or runtime proof was run. See [source map](STORY-PLAY-SOURCE-MAP.md).

## 9. Implementation and acceptance boundary (future)

Before commission: complete the decision set, compare the simple in-package alternative, settle the source map and public contracts, reconcile counterpart owners, and obtain independent formal architecture defense and explicit owner ratification. Present before/after tree, actual dependency graph, size and complexity changes, exact table ownership, retained guarantees, risks and permission boundary in the visual owner briefing. Then create bounded implementation instructions under the existing lifecycle; owner preference is Claude Code with Sonnet. No implementation packet yet.

Required final evidence includes: frozen baseline/diff; all original intended operations and callers retained; no unapproved new runtime dependencies or package cycles; browser and Temporal workflow closure checks, native build/bundle and replay; exact migration/registry/snapshot/schema equivalence and preserved SQL/transaction/lock behavior; focused funded admission (provider-free synthetic), authority, tool effects, working documents, erasure, publication, status and recovery witnesses; developer access/preview concealment and audited-read behavior; no duplicate legacy route/dispatcher or broad new bypass exports; production builds/typechecks and affected tests. Existing unrun Wave V/VI native/browser/funded activation obligations remain explicit and separately owned. Use established proof and resource authority. No provider spending or deployment. Distinguish source checks, native qualification and acceptance. A human must be able to find each representative operation from a package README and understand its important steps without reconstructing the design history.

The owner has authorized recording this design and ordinary language convention, not ratifying the proposed package boundaries. All unresolved design choices remain open. No source was changed or tested in this workshop.
