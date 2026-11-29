# First Playable Campaign | post-POC convergence programme

**State:** Active outcome programme, owner direction 2026-11-29. **Outcome target:** `main`; no Undertaking branch. **Kickoff evidence baseline:** [`59c1e2cb88f7e85c714250a37c3ea8239c496c78`](https://github.com/DenisSkulovic/offscreen-rpg/commit/59c1e2cb88f7e85c714250a37c3ea8239c496c78). **Supervisor:** repository owner; planning/coordination: ChatGPT or other owner-assigned capable client; integration custodian: authorized local operator. [Human overview](OVERVIEW.md) · [global roadmap](../../../IMPLEMENTATION-ROADMAP.md) · [work authority](../../../QUEUE.md).

## Goal and posture

One authenticated player starts a single narrative-only campaign and plays a continuing fictional life through the renewed distributed system. The Storyteller uses a real versioned Library and private mission Workbench, reads relevant knowledge, proposes a coherent scene and offered choices, and evolves the same world in response to admitted player selections. The browser can be closed and reopened without losing committed history, current scene or canonical knowledge. Run on the real supported local kind deployment, with renewed Next/Nest presentation/admission, native Temporal, Agent Core and Agent Worker, durable PostgreSQL and object storage where selected by the actual designs. This is a **first playable engineering slice**, not the old vibecoded POC, production certification or a claim that legacy source is uniformly defective.

Use the accepted product/technical canon as constraints. Treat legacy app/domain code as exploratory; retain proven narrow mechanisms where the new design establishes suitability. Replace unsafe or incoherent internals rather than extending a disposable POC just to pass a demo. Do not rewrite sound components or defer all delivery until ideal architecture. A low-resolution narrative-only profile must still satisfy privacy, authority, data integrity, concurrency, idempotency, recovery and spend guarantees. No public launch, real customer data or provider calls without explicit permission.

## Included and excluded

| Included now | Explicitly later / not a gate |
| --- | --- |
| Single player, one selected prepared start or freeform prompt, one campaign continuity | Multiplayer, external onboarding, production scale, hosted release |
| Committed scenes, structured offered options, admitted decisions and persistent read/history | Full mechanics, dice/D&D, combat, inventories, spatial/time simulation, autonomy, lifecourse |
| Stable document identity, immutable revisions, pinned Library view, mission-private staging and coherent publication | Player-facing fork/merge, general branching UI, advanced collaborative document editing, broad indexing |
| Bounded Storyteller mission, curated context/hints, domain tools, structured terminal proposal, one configured provider/model route | Multi-agent orchestration, provider marketplace, enterprise routing, generalized retrieval or advanced caching optimization |
| Guarded inference and usage custody, durable orchestration, authoritative transactions, truthful failure/recovery | Commercial billing/subscriptions, broad chaos/load/HA beyond required selected guarantees |
| Existing compatible UI with real new path and bounded session/read/write states | Visual design overhaul; legacy route removal beyond specifically selected cutover |

Optional features are absent or explicitly disabled in the selected campaign profile, not silently simulated. Historical revision identity and isolation are retained where required even though a player-facing fork feature is excluded. Use original or authorized fixture content for local proof; no third-party distribution grant. Preserve data rights, player privacy, identity and separate staff authority.

## Foundation convergence (existing work; do not recreate)

Use [STATUS](../../../../STATUS.md), the [Design catalog](../../../designs/README.md), [open Changes](../../../changes/open/README.md) and actual target branch receipts at each review. The following is a conservative kickoff map, not a live claim about parallel worktrees. Later status belongs to those records.

| Capability | Kickoff reality / required relation to this programme |
| --- | --- |
| Kubernetes/local platform, developer observability | Established local engineering foundations with bounded observability acceptance; only selected runtime/profile and diagnostic gaps are programme dependencies. |
| Agent Core E1 + Durable Execution E1 | Initial Core source foundation accepted; bounded native Temporal host and Agent Core fixture replay/recovery passed at recorded evidence scope. Adopt real domain consumers, do not reopen E1 by default or imply production qualification. |
| Agent Worker E1 + developer reliability | Worker initial source accepted, native matrix failed before completion. [DER](../../../designs/open/developer-environment-reliability/README.md) source correction batch (01/04 READY, 02 dependency-gated, 03 targeted H03 confirmation pending) and [deferred Worker native Task](../../../tasks/open/2026-11-29--wr-e1-native-qualification-matrix/TASK.md) gate affected native adoption, with exact dependencies and artifact/history custody owned by their records. Do not gate unrelated offline construction on native proof or optional performance work. |
| Database Foundation | Bounded component and G1 recovery evidence; remaining credential/maintenance/wider proof owned by [DB Foundation](../../../designs/open/database-foundation/README.md) and its canonical contracts. Reuse safe transaction/pool/migration facilities; identify exact adoption gates, do not assume full E1 acceptance. |
| API Foundation and Next.js Foundation E1 | [API](../../../designs/open/api-foundation/README.md) is owner-ratified private synthetic/operator composition; [18-Change batch](../../../changes/open/api-foundation/README.md) proposed, independent readiness pending. [Next.js](../../../designs/open/nextjs-foundation/README.md) is ratified; [20/20 Changes READY](../../../changes/open/nextjs-foundation/committee/readiness-02.md), 01/06 first eligible and the other 18 dependency-gated, no native proof or commission inferred. Neither is a real new campaign API. Preserve actual session and transport isolation; the subsequent player slice owns domain admission/query and cutover. |
| Agent engineering harness and wiki refoundation | Harness E1 and E4 documentation are accepted; [E4 receipt](../../../designs/archive/technical-knowledge-refoundation/implementation-record/committee/acceptance-01.md) at `14461bef299bcfb4f374754a9a24a8a9f63372a0`; no gameplay proof upgrade. Keep engineering standards current; no documentation-only programme gate unless a concrete unresolved contract blocks the selected slice. |

Existing dossiers may move to archive or be pruned on closure. Refresh this map to actual receipts and canonical routes at meaningful joins, without copying stale statuses into an independent ledger.

## Candidate Design horizon

Backlog entries below are **unratified launch stubs**; open dossiers record their actual Design standing. This map is not a mandatory total order or implementation commission. Stable `FPC-Dxx` labels are coordination references, not Change IDs or permissions. Activate an individual dossier by explicit owner selection, inspecting actual main, applicable instructions, canonical owners and affected source; move it from backlog to open using existing lifecycle. Prefer a single bounded E1 outcome; split, merge, remove or add Designs where consequential evidence demands it. Reuse accepted architecture and scope-specific evidence. Focused work does not require a Design simply because this map contains a topic.

| ID / investigation | Bounded outcome | Design start / real integration dependencies |
| --- | --- | --- |
| FPC-D01 [Document Versioning Foundation](../../../designs/open/document-versioning-foundation/README.md) | Versioned Markdown/structured documents, stable identity and exact reconstruction | Owner-selected 2026-11-29; proposed E1 dossier, independent review next after persistence. D02 discovery may overlap; dependent construction requires ratified revision interface. Native adoption requires applicable D01 proof. |
| FPC-D02 [Library and Workbench](../../../designs/backlog/library-and-workbench/README.md) | Governed Library roots, source visibility, campaign overlay and private mission staging | Discovery may overlap D01; freeze the document/revision contract before dependent implementation. Co-design publication interface with D04. |
| FPC-D03 [Inference Foundation](../../../designs/open/inference-foundation/README.md) | Guarded real provider execution for generic missions with typed output, tool call compatibility and usage/attempt custody | Owner-selected E1 investigation active; exact SDK and shared financial custody decisions before defense. Real calls separately gated; no provider spend implied. |
| FPC-D04 [Campaign and Scene Authority](../../../designs/open/campaign-scene-authority/README.md) | Narrative-only start, decision admission, history, scene/Library publication and recovery | Owner-selected investigation active; proposed target is evidence-gated. Agree the Library publication/root and mission input/result boundaries with D02/D05 before affected contracts freeze; build fixture-driven slices without live inference. |
| FPC-D05 [Storyteller Mission](../../../designs/backlog/storyteller-mission/README.md) | Curated cache-aware context, domain tool composition and typed complete scene proposal | Start once D02/D04 interface direction is sufficiently clear; can use offline model fixtures before D03 real provider acceptance. Freeze actual tool/result and mission contracts with domain owners. |
| FPC-D06 [Durable Story Execution](../../../designs/backlog/durable-story-execution/README.md) | Production-shaped local consumer of existing Temporal, Core and Worker; exact operation/attempt identity and recovery | Discovery can overlap domain work; actual native consumer joins depend on accepted D02/D04/D05 contracts, D03 for funded inference, and exact Worker/DER/native compatibility prerequisites. No new generic orchestration engine. |
| FPC-D07 [Playable Campaign Integration](../../../designs/backlog/playable-campaign-integration/README.md) | Real authenticated player start/read/choice/status/history/resume on renewed backend, existing UI where compatible | API and Next.js accepted host boundaries plus campaign/read interfaces enable independent adapter construction; end-to-end native proof needs D06; funded proof additionally needs D03. No public access or visual redesign. |

```mermaid
flowchart TD
    D01[Document versioning] --> D02[Library and Workbench]
    D02 <-->|shared publication contract| D04[Campaign and scene authority]
    D02 --> D05[Storyteller mission]
    D04 --> D05
    D03[Guarded inference] -.->|funded path| D05
    D04 --> D06[Durable story execution]
    D05 --> D06
    D03 -.->|funded path| D06
    HOST[Temporal / Core / Worker + DER] --> D06
    D04 --> D07[Playable campaign integration]
    EDGE[Next / API host + identity] --> D07
    D06 --> D07
    D07 --> M1[Deterministic distributed campaign]
    M1 --> M2[Guarded real Storyteller scene]
    M2 --> M3[Continuing playable campaign]
```

Edges describe material contracts/proof prerequisites, not a requirement to serialize design conversations or all construction. D02/D04's shared boundary is a coordination point, not a circular implementation gate. Resolve a small shared interface first, then independent owned work can proceed. No separate default execution selector; the existing Design group owns actual source dependency edges, batch and resource schedule. The first independent investigations recommended are D01, D03 and D04; use one or more according to available planner capacity and actual open work. If source shows a better decomposition, update this map and the affected stubs rather than fabricate work. No promised date or fixed seven-Design count.

## Acceptance ladder (programme outcome, not yet detailed test packets)

All gates are **NOT RUN** at kickoff. Each successor Design selects discriminating concrete proofs against current source; this ladder states the observable outcome to which they contribute. Use actual integrated artifact, runtime identities and a disposable owner-authorized local target. No legacy scripted path or proxy qualifies the new route. Maintain fixture/native/real-provider proof distinctions.

| Gate | Observable finish line | Minimum evidence intent |
| --- | --- | --- |
| M1 — Deterministic distributed campaign | An ordinary authorized browser session starts a supported narrative campaign; a fixture model through the new Storyteller mission produces an opening and at least two selected-option continuations. Reload and history show the same published content. | Actual Next/API, domain authority, Temporal and Agent Worker path plus exact Library revisions/staging and publication. Zero paid calls. Demonstrate same-input duplicate decision/retry gives one admitted outcome; stale/wrong-owner command refused; failed/unvalidated proposal leaves prior committed scene/root intact; controlled recovery preserves coherent state. Record runtime/version and scene/operation/revision correlation. Existing selected native gates remain applicable. |
| M2 — Real Storyteller scene | One explicitly authorized funded mission traverses that same guarded path, reads a permitted pinned Library source via a tool, returns a validated complete scene proposal, publishes with its admitted canonical changes and records usage. | Preflight M1 and the specific funded-path controls, exact provider/model/grant/cap and run identity, bounded steps, safe uncertain-send/settlement semantics; no automatic paid retry after uncertain send. Evidence records usage or truthful unknown liability and the exact published revision. No live consent from this programme. |
| M3 — First continuing campaign | On the selected real distributed path, one campaign reaches at least five committed model-authored scenes (aim for ten), with earlier player decisions and at least one newly established Library fact affecting later scenes. Close/reopen the browser and resume; inspect history and canonical revision lineage. | Use actual separately authorized bounded spend and model calls; at least one demonstrable cross-scene continuity dependency and a discriminating different player selection test (fixture or separately approved real run), not just sequential generated prose. Reconcile accepted source, runtime, native gates, privacy/data integrity, recovery and usage evidence. Owner accepts outcome. |

M1 must precede M2's funded application demonstration, and M2 must precede the multi-scene funded M3. Source construction, isolated authorized experiments and design investigation can overlap where safe. Exact model, provider, budget, operational target, failure-injection permission and implementation contracts are not yet selected here. Programme closure does not waive a child Design's mandatory qualification; failures are scoped to affected work. No need for unrelated enterprise hardening or unrelated deferred optional features.

## Supervision and closure

The [overview](OVERVIEW.md) is the human progress page. Reconcile it and this map at meaningful joins or scope/risk changes, using actual persisted receipts, not optimistic chat status. Keep percentages coarse, not deadlines. A new planner loads current governing files and its selected Design; this Undertaking does not replace its investigation. Separate worktrees, target joins, design review, permissions and ownership remain governed by the current repository rules. No automatic next commission.

When M3 and applicable child acceptance are demonstrated on the recorded integrated target, obtain owner acceptance, give a before/after summary, reconcile canonical docs/STATUS and all remaining relevant proof owners, record exact SHA and disposition, retire the active programme. Exclusions remain future candidates, not failure. If the goal changes materially, explicitly revise or supersede the Undertaking; never relabel an unproven result as accepted.
