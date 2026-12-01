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
| Agent Worker E1 + developer reliability | Worker initial source accepted, native matrix failed before completion. [DER](../../../designs/archive/developer-environment-reliability/implementation-record/README.md) 01–04 Done at source scope, owner-accepted bounded 2026-11-30 (native 17-case oracle NOT PASSED); verify the actual main source and [deferred Worker native Task](../../../tasks/open/2026-11-29--wr-e1-native-qualification-matrix/TASK.md) before affected native adoption. Exact dependencies and artifact/history custody remain with their records; no unobserved local join or native PASS inferred. Do not gate unrelated offline construction on native proof or optional performance work. |
| Database Foundation | Bounded component and G1 recovery evidence; remaining credential/maintenance/wider proof owned by [DB Foundation](../../../designs/open/database-foundation/README.md) and its canonical contracts. Reuse safe transaction/pool/migration facilities; identify exact adoption gates, do not assume full E1 acceptance. |
| API Foundation and Next.js Foundation E1 | [API](../../../designs/archive/api-foundation/README.md) is owner-ratified private synthetic/operator composition; [18/18 Changes joined and accepted at bounded source scope](../../../designs/archive/api-foundation/ACCEPTANCE.md), native proof NOT RUN. [Next.js](../../../designs/archive/nextjs-foundation/README.md): [28/28 Changes joined and accepted at bounded source scope](../../../designs/archive/nextjs-foundation/ACCEPTANCE.md); native incomplete, C2 open ([deferred proof](../../../../docs/technical/platform/verification-programmes.md#nextjs-foundation-e1-deferred-native-qualification)). Both are **intermediate evolutions**, not an integrated renewed campaign edge. D08/D09 below own the missing shared integration obligations; D07 consumes them for play. Preserve E1 isolation and guarded legacy compatibility until separately selected cutover. No native proof or commission inferred from source acceptance. |
| Agent engineering harness and wiki refoundation | Harness E1 and E4 documentation are accepted; [E4 receipt](../../../designs/archive/technical-knowledge-refoundation/implementation-record/committee/acceptance-01.md) at `14461bef299bcfb4f374754a9a24a8a9f63372a0`; no gameplay proof upgrade. Keep engineering standards current; no documentation-only programme gate unless a concrete unresolved contract blocks the selected slice. |

Existing dossiers may move to archive or be pruned on closure. Refresh this map to actual receipts and canonical routes at meaningful joins, without copying stale statuses into an independent ledger.

## Intermediate evolution obligations: the application edge

The E1 Nest API is an actual HTTP-to-Temporal foundation, but its loopback-only operator CLI/helper, synthetic direct-start exception and local execution journal are qualification scaffolding for a trusted development slot, not the player-facing API, authentication strategy or durable product admission store. Next.js E1 proves its own host and guarded legacy compatibility, not connectivity to the renewed Nest capability. Neither E1 acceptance nor a closed dossier satisfies the application-edge track. Preserve their approved implementation scope and proof, then resolve the following outstanding obligations at programme level:

| Evolution candidate | Required outcome toward the playable campaign | Exit evidence / dependency |
| --- | --- | --- |
| D08 (API E2 candidate) | Authenticated Next.js-to-renewed-Nest integration, intentional service reachability, trusted actor/session and separate staff/developer authority, safe versioned routing and deployment cutover boundary. A small provider-free browser developer playground is the preferred first integration specimen, not a mandatory separate product feature. | Actual authorized browser/SSR request reaches the renewed Nest capability; wrong actor/unauthenticated/unsupported routes fail without effect. Legacy consumers remain compatible; E1 operator-only endpoint stays private or is explicitly retired, never exposed as-is. |
| D09 (API E3 candidate) | Reusable application operation admission and delivery: durable operation IDs/receipts, bounded reads, uncertainty/recovery, owner-scoped status and progress. Resolve streaming versus bounded polling against existing GET truth/SSE hint rules. Real inference uses D03 financial/provider authority, and game-changing operations use D04/D06 durable domain admission, never E1 operator journal/direct-start semantics. | Provider-free durable command/read/recovery path before M1; funded admission/usage proof before M2, under separate authorization. D09 owns transport and application composition, not a second workflow engine, domain state or billing system. |
| D07 (player vertical slice) | Wire the selected campaign start/read/choice/status/history/resume routes and existing compatible UI to those shared contracts, with authoritative publication and actual supported deployment. | M1 browser-to-domain-to-Worker proof; M2 and M3 use the same guarded path with explicit spend permission. |

These are outcome obligations, not a fixed number of committees. D08/D09 may be combined with each other or D07 where current evidence makes one bounded evolution sufficient; an independent playground or SSE is not a mandatory milestone if its underlying guarantees are proved through the player slice. Native E1 prerequisites still bind at their assigned boundary. Design discovery may overlap E1 construction, but dependent implementation must use settled interfaces and verify predecessor receipts. Resolve the exact service/routing, auth, operation and cutover mechanisms in the successor Designs, not in this Undertaking.

## Candidate Design horizon

Backlog entries below are **unratified launch stubs**; open dossiers record their actual Design standing. This map is not a mandatory total order or implementation commission. Stable `FPC-Dxx` labels are coordination references, not Change IDs or permissions. Activate an individual dossier by explicit owner selection, inspecting actual main, applicable instructions, canonical owners and affected source; move it from backlog to open using existing lifecycle. Prefer a single bounded E1 outcome; split, merge, remove or add Designs where consequential evidence demands it. Reuse accepted architecture and scope-specific evidence. Focused work does not require a Design simply because this map contains a topic.

| ID / investigation | Bounded outcome | Design start / real integration dependencies |
| --- | --- | --- |
| FPC-D01 [Document Versioning Foundation](../../../designs/archive/document-versioning-foundation/README.md) | Immutable exact logical Markdown/JSON revisions, adaptive bounded reconstruction | Owner-accepted E1 at `c9216b2cd91ca466f033334b61a69f89b960ec99`; all 4 Changes / 13 tasks Done, DV-A1–A7 PASS, cleanup PASS; [qualification evidence](../../../../evidence/runs/2026-11-30-document-versioning-e1.md). D02/D04 consumer adoption and joint proof remain separate. E2/E3 deferred. |
| FPC-D02 [Library and Workbench](../../../designs/open/library-and-workbench/README.md) | Governed Library roots, source visibility, campaign overlay and private mission staging | Owner-ratified architecture `569841a32c7db72fb5f033e7d5916f56961b9d35`; [construction proposed](../../../changes/open/library-and-workbench/README.md), independent readiness/commission and LIB-A1–A8 pending. D01 E1 accepted including DV-A6 at its own scope. Real D04/D05/D06 seams remain held until actual reconciliation and combined proof. |
| FPC-D03 [Inference Foundation](../../../designs/open/inference-foundation/README.md) | Guarded real provider execution for generic missions with typed output, tool call compatibility and usage/attempt custody | Owner-ratified E1 at `54718c9bf7fd12dec1b4ce768d927915d4f03d19`, DEFENDED pass 02; [construction batch](../../../changes/open/inference-foundation/README.md) all 16 READY (59 tasks), independent corrective review closed H01–H05. No source commission. Real calls separately gated; no provider spend implied. |
| FPC-D04 [Campaign and Scene Authority](../../../designs/open/campaign-scene-authority/README.md) | Narrative-only start, decision admission, history, scene/Library publication and recovery | Owner-ratified isolated E1 `d393d956244753659401d019780fb7005a36d4c4`; DEFENDED pass 03, 0 Critical/High; [proposed construction](../../../changes/open/campaign-scene-authority/README.md), independent readiness/commission and native P01–P07 pending. Real D01/D02/D05/D06 and D07/D08/D09 composition, D03 funded proof held. |
| FPC-D05 [Storyteller Mission](../../../designs/archive/storyteller-mission/README.md) | Curated cache-aware context, domain tool composition and typed complete scene proposal | Owner-accepted qualified isolated component at `7763ad3e6185810e7ad457daa917828b6b09405e`. ST-A1–A9 satisfied. ST-J1–J4, real execution, provider eligibility and production activation remain held. |
| FPC-D06 [Durable Story Execution](../../../designs/open/durable-story-execution/README.md) | Provider-free isolated native SQL/Temporal execution custody component; no real Storyteller/Core/product activation | Architecture owner-ratified `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`; [construction](../../../changes/open/durable-story-execution/README.md) pass 03: 16/16 READY (01/02 roots, 03–16 dependency-gated) at `410edccc8b91853f9cc0c6ca9bf1a350bc57abae`; no commission. A1–A8 NOT RUN; J1–J4 real authority/Core/product/funded integration held. |
| FPC-D07 [Playable Campaign Integration](../../../designs/open/playable-campaign-integration/README.md) | Real authenticated player start/read/choice/status/history/resume on renewed backend, existing UI where compatible | Owner-selected joint D07/D09 design discovery 2026-12-01; D04 player seam offered; joint route/recovery proposal under review, D08 trusted edge and real D04/D06/D02/D05 bindings must settle at affected boundaries; native proof needs D06; funded proof additionally needs D03 and D09 funded-path admission/delivery. No public access or visual redesign. |
| FPC-D08 [Authenticated API and Web Integration](../../../designs/open/authenticated-api-web-integration/README.md) | API Foundation E2 candidate: real authenticated application edge on renewed Next/Nest, safe provider-free browser specimen | Architecture independently DEFENDED and owner-ratified 2026-11-30; canonical promotion and [12 Changes / 37 cards READY](../../../changes/open/authenticated-api-web-integration/readiness/pass-02.md); native qualification indispensable, no commission. No direct browser access to E1 operator routes. |
| FPC-D09 [API Operation Admission and Delivery](../../../designs/open/api-operation-admission-delivery/README.md) | API Foundation E3 candidate: durable product operation transport, recovery, bounded observation and guarded inference adoption | Owner-selected investigation active 2026-11-30; polling-first proposal and D04/D06/D08 seam offers, no frozen contract or commission. Provider-free M1; D03 and funded controls before M2/M3; joint integration may combine with D07. |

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
    EDGE[Next / API E1 hosts] --> D08[Authenticated application edge]
    D08 --> D09[API operation admission and delivery]
    D04 --> D09
    D06 --> D09
    D04 --> D07[Playable campaign integration]
    D08 --> D07
    D09 -->|provider-free subset| D07
    D06 --> D07
    D07 --> M1[Deterministic distributed campaign]
    D03 -.->|funded admission| M2[Guarded real Storyteller scene]
    D09 -.->|funded delivery| M2
    M1 --> M2
    M2 --> M3[Continuing playable campaign]
```

Edges describe material contracts/proof prerequisites, not a requirement to serialize design conversations or all construction. D02/D04's shared boundary is a coordination point, not a circular implementation gate; D08/D09/D07 may co-design a frozen interface. Resolve a small shared interface first, then independent owned work can proceed. No separate default execution selector; the existing Design group owns actual source dependency edges, batch and resource schedule. D01 E1 is accepted; D02 architecture is ratified with proposed construction and independent readiness pending; D03 is ratified and independently construction-ready, commission separate; D04 and D05 remain selected investigations; D08 is owner-ratified and independently construction-ready (12/12); native path proof and commission remain separate. If source shows a better decomposition, update this map and the affected stubs rather than fabricate work. No promised date or fixed Design count.

### Document storage successors (beyond bounded first playable)

The million-active-user horizon is a design stress scenario, not a capacity forecast. D01 E1 intentionally leaves one loose object per revision, no deletion or production admission guarantees. Retain the following explicitly rather than treating E1 as a terminal architecture:

| Candidate | Why and release trigger |
| --- | --- |
| [D01 E2 Physical Storage Lifecycle](../../../designs/backlog/document-storage-lifecycle/README.md) | Packing/location authority, verified migration/rollback, physical anchor reachability, retention/erasure and recovery with D02; before real retained-user data/deletion or expected object-count pressure and before large external scale. Coordinate player data lifecycle; no shared production data before applicable policies/proof. |
| [D01 E3 Storage at Scale](../../../designs/backlog/document-storage-scale/README.md) | Actual workload economics, partition/quotas, cache, fleet admission, performance/capacity and operational proof; before large external scale or when representative evidence warrants. Coordinate E2 physical layout; no forced serial discovery. |

These are deferred Design candidates, not first-playable source dependencies or new commissions. Carry existing committee M01–M07/L01 in the package/technical owner, D02 and proof planning. Before real external adoption, separately qualify applicable lifecycle, privacy and capacity gates. No change to playable milestone exit contract.

## Acceptance ladder (programme outcome, not yet detailed test packets)

All gates are **NOT RUN** at kickoff. Each successor Design selects discriminating concrete proofs against current source; this ladder states the observable outcome to which they contribute. Use actual integrated artifact, runtime identities and a disposable owner-authorized local target. No legacy scripted path or proxy qualifies the new route. Maintain fixture/native/real-provider proof distinctions.

| Gate | Observable finish line | Minimum evidence intent |
| --- | --- | --- |
| M1 — Deterministic distributed campaign | An ordinary authorized browser session starts a supported narrative campaign; a fixture model through the new Storyteller mission produces an opening and at least two selected-option continuations. Reload and history show the same published content. | Actual renewed Next/Nest path with D08 trusted edge and D09 durable provider-free operation delivery, domain authority, Temporal and Agent Worker plus exact Library revisions/staging and publication. Zero paid calls. Demonstrate same-input duplicate decision/retry gives one admitted outcome; stale/wrong-owner command refused; failed/unvalidated proposal leaves prior committed scene/root intact; controlled recovery preserves coherent state. Record runtime/version and scene/operation/revision correlation. Existing selected native gates remain applicable. E1 synthetic CLI/loopback success cannot substitute for the authenticated product path. |
| M2 — Real Storyteller scene | One explicitly authorized funded mission traverses that same guarded path, reads a permitted pinned Library source via a tool, returns a validated complete scene proposal, publishes with its admitted canonical changes and records usage. | Preflight M1 and the specific D03/D09 funded-path controls, exact provider/model/grant/cap and run identity, bounded steps, safe uncertain-send/settlement semantics; no automatic paid retry after uncertain send. Evidence records usage or truthful unknown liability and the exact published revision. No live consent from this programme. |
| M3 — First continuing campaign | On the selected real distributed path, one campaign reaches at least five committed model-authored scenes (aim for ten), with earlier player decisions and at least one newly established Library fact affecting later scenes. Close/reopen the browser and resume; inspect history and canonical revision lineage. | Use actual separately authorized bounded spend and model calls; at least one demonstrable cross-scene continuity dependency and a discriminating different player selection test (fixture or separately approved real run), not just sequential generated prose. Reconcile accepted source, runtime, native gates, privacy/data integrity, recovery and usage evidence. Owner accepts outcome. |

M1 must precede M2's funded application demonstration, and M2 must precede the multi-scene funded M3. Source construction, isolated authorized experiments and design investigation can overlap where safe. Exact model, provider, budget, operational target, failure-injection permission and implementation contracts are not yet selected here. Programme closure does not waive a child Design's mandatory qualification; failures are scoped to affected work. No need for unrelated enterprise hardening or unrelated deferred optional features.

## Supervision and closure

The [overview](OVERVIEW.md) is the human progress page. Reconcile it and this map at meaningful joins or scope/risk changes, using actual persisted receipts, not optimistic chat status. Keep percentages coarse, not deadlines. When selecting or freezing a non-terminal evolution, explicitly record what its accepted outcome will and will not establish, successor obligations necessary for the programme finish line, their named owner/candidate, contract or proof trigger, and which milestone they block. Keep independently launchable investigations in the existing Design backlog; when closing a child Design, transfer unresolved programme obligations to those successors rather than lose them in archived prose. Change the horizon when evidence changes, not the accepted child scope. A new planner loads current governing files and its selected Design; this Undertaking does not replace its investigation. Separate worktrees, target joins, design review, permissions and ownership remain governed by the current repository rules. No automatic next commission.

When M3 and applicable child acceptance are demonstrated on the recorded integrated target, obtain owner acceptance, give a before/after summary, reconcile canonical docs/STATUS and all remaining relevant proof owners, record exact SHA and disposition, retire the active programme. Exclusions remain future candidates, not failure. If the goal changes materially, explicitly revise or supersede the Undertaking; never relabel an unproven result as accepted.
