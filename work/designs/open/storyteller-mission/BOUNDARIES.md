# Storyteller E1 | seams and successor obligations

**Standing:** direction checkpoint, not a jointly frozen ABI. Refreshed main [`20d9adcc20c2c0755ff39b57a5ced09b4a6280b4`](https://github.com/DenisSkulovic/offscreen-rpg/commit/20d9adcc20c2c0755ff39b57a5ced09b4a6280b4). Apply [parallel Design evolution](../../../../.agents/rules/target-driven-renewal.md#parallel-design-evolution-and-seam-convergence-owner-direction-2026-11-30): own the seam, not the neighbor. No counterpart rewrite, new Design commission, live activation or promotion here.

## 1. Current counterpart reality

| Owner | Observed state and relevant contract | D05 consequence |
| --- | --- | --- |
| D01 revision engine | Accepted source and bounded component qualification; `packages/foundation/document-versioning/package.json` exists on main | Consume exact revision identity through domain contracts, not origin storage |
| D02 Library & Workbench | [Selected contract](../../../../packages/domain/library/CONTRACT.md), [schema](../../../../packages/domain/library/SCHEMA.md), [DEFENDED pass 02](../library-and-workbench/committee/pass-02.md) at `569841a32c7db72fb5f033e7d5916f56961b9d35`. Owner ratification and canonical promotion persisted; construction proposed | Both Library and mission-private Workbench are in E1, including scratch/candidates, selection and seal. No model adapter or real D05 integration included |
| Agent Core E1 | `packages/ai/agent-core/src/missions/contracts.ts`, `workflow.ts`: string input, text outcome, static capability bindings | No arbitrary typed domain recipes, dynamic capability bundles, skill loader or generic context lifecycle inferred |
| D03 Inference | [Ratified contract](../../../../docs/technical/platform/inference.md), [typed Core construction](../../../changes/open/inference-foundation/CORE-CONSTRUCTION.md), IF-E1-13/14/16; corrected packet planning observed, not implementation | Exact fixture direct typed result or one required static read then typed result; not a general Storyteller runtime |
| D04 authority | [Mission/result offer](../campaign-scene-authority/BOUNDARIES.md#d05-captured-mission-and-complete-terminal-proposal), still proposed | D05 must reconcile with current exact knowledge view and shared proposal/custody semantics before integrated activation |
| D06 durable execution | [Backlog candidate](../../backlog/durable-story-execution/README.md) | Trusted host, Activity bindings, invocation identity, durable result and eligibility; no duplicate D05 execution state machine |

## 2. D02 boundary: capability provider, not agent framework

D02's selected package `@offscreen/library` has `./contracts`, `./server`, `./persistence`; it deliberately excludes model tool registration and real consumer activation. Its scope includes Workbench under the same package, so no additional foundational Workbench Design is required solely for mission-private staging. Long-lived private author memory across missions, broader working-set semantics and advanced editing remain potential later capabilities.

A reusable model-facing tool descriptor/adapter and operating guide should have a domain-owned integration surface (e.g. a future `./agent-tools` export, not selected now). Keep D02's portable DTOs and server implementation independent of Agent Core, SDK and Temporal. A thin adapter could depend on an eventual generic capability protocol; avoid a reverse import into domain internals. Exact placement and shared protocol need a later integration decision. D05 composes eligible descriptors and validates explicit fixture observations; it must not implement an alternative Library service or claim D02 accepts raw model arguments. See [MISSIONS](MISSIONS.md).

Separate three responsibilities:

| Layer | Responsibility |
| --- | --- |
| Domain | Operations, request/result semantics, scoped authorization, effect identity, private artifact lifecycle, tool-use guidance |
| Generic execution | Tool registry, schema binding, deterministic dispatch, limits, invocation lifecycle, transport to trusted Activity bindings |
| Storyteller | Select eligible capabilities for a narrative purpose; story-specific context cues, alias presentation and creative guidance |

A local model alias is not a grant. Resolve it to exact captured identity, validate request data and pass only permitted inputs to a trusted scoped binding. D02 reauthorizes at invocation and final disclosure; D05 does not weaken this check or expose raw DB/origin handles. Invocation IDs and exact-request commitment come from trusted custody, not provider tool IDs. No publication or privileged recovery tools exposed to the writer. Actual mutations require D02/D06 contracts and real grant enforcement, not an in-memory fixture receipt.

## 3. D04 boundary: mission purpose and candidate proposal

D04 owns admission and exact campaign state, selects the trusted purpose (opening or admitted choice) and ultimately validates and publishes. D05 owns creative mission preparation and the writer-facing terminal response; shared domain proposal schema and encoding require agreement with D04. Do not create two competing definitions of a valid scene. Prefer a single shared domain contract or exact mechanically tested projection; determine import direction after inspecting actual package owners.

Reconcile D04's older `authorizedSourceRoots` offer with D02's effective `KnowledgeView = {storyRoot, attachments}` and captured grant vector. Preserve profile/policy pins separately. The proposed trusted result sequence, from D02 [reconciliation](../library-and-workbench/RECONCILIATION.md), is validated candidate body commitment -> D02 selection/evidence seal -> terminal result envelope commitment -> prepared adoption -> D04 atomic publication. No circular digest of a result inside its own seal. D06 owns durable result custody and verifiable operation/mission/settlement eligibility; D05 owns candidate body semantics, not persisted receipt authority. Model-generated scope, digest, IDs, financial eligibility or raw evidence handles cannot establish those identities.

The proposed component shape, narrower bounds, evidence and explicit empty-selection semantics are in [MISSIONS](MISSIONS.md); the exact local projections and versioned preparation/body commitment offer are in [COMPONENT](COMPONENT.md). Shared ABI, final result codec, real bindings and failure mapping still require counterpart agreement before activation. Component tests may inject exact scoped values and assert refusal/mapping. Do not infer publication, semantic truth of fiction, or runtime authorization from these tests.

## 4. Core and inference gaps are real

D03's typed extension is intentionally narrow. [CORE-CONSTRUCTION](../../../changes/open/inference-foundation/CORE-CONSTRUCTION.md) pins `direct.v1` and `read-then-result.v1`, exact instructions/model/tool/result schemas (`{answer:string}`), at most one read and exact terminal phase. This is a fixed fixture registry, not a general registration facility. D03's [contract](../../../../docs/technical/platform/inference.md) and D02 [R01](../library-and-workbench/RECONCILIATION.md#3-material-conflict-r01-funded-mission-scope-vs-creative-workbench) also constrain paid tool phases and wire bounds. D05 cannot attach a scene schema, arbitrary instructions, mutation tool or extra round to that funded route without selected successor authority. Domain document bounds are not provider request limits.

| Candidate future owner | Missing capability | Required before |
| --- | --- | --- |
| Agent Core E2 (or scoped generic extension) | Composable trusted definition/recipe, static typed domain capability descriptors, generic execution and context/skill mechanisms required by actual consumer | Real execution of the D05 recipe through Core |
| Library agent integration (D02 successor or jointly owned integration) | Reusable tool projection and operational guidance over actual scoped D02 services | Real model-facing Library/Workbench calls |
| Inference successor | Exact approved domain recipe and broader guarded tool/result phases only as needed; budget and response validation remain fail-closed | Real funded D05 recipe, especially multi-read or mutating tools |
| D06 integration | Durable exact invocation/result custody, eligibility, native activation and recovery | Actual domain mutations and player operation completion |

These are successor obligations/candidates, not four mandatory separate Designs or commissions. Do not reopen accepted isolated foundations simply because their successor is missing. Component discovery can proceed in parallel; actual execution stays absent or denied until the exact applicable contracts exist. No workaround via legacy paid path, direct provider call, unguarded mutation or fake authorization. Do not write a generic loop in D05 to cover the gap. A minimal real recipe may eventually use terminal descriptive change proposals materialized by trusted composition instead of model mutation tools; decide against actual D02/D03/D04/D06 semantics, not as an implicit bypass.

## 5. Proof ladder and next freeze conditions

| Level | Discriminating evidence | Owner |
| --- | --- | --- |
| D05 component | Opening/continuation map distinct admitted purposes to correct versioned definition, pinned context, capability selection and strict proposal; malformed/mismatched values fail before eligible result; fixture use explicitly marked | D05 |
| Generic and domain adapter | Actual typed execution, schema/identity binding, scoped access and tool refusal; real D02 operations and no privilege expansion | Core and Library integration owners |
| Provider-free durable application (M1) | Real authorized campaign operation through actual runtime and Library, candidate publication or refusal, history and recovery | D04/D06/D07/D09 joint integration |
| Funded operation and continuing play (M2/M3) | Separately authorized exact guarded recipe, usage and settlement, actual domain evidence and publication, continuity | Inference and joint integration owners |

Before D05 formal defense: use COMPONENT and the existing content/mission owners; verify outstanding legacy source imports/closure or retain explicit proof assignment, refine full component proof matrix and address material contradictions. The local representation/asset/recipe offer and isolated test boundary are specified; shared real activation is excluded. Record any semantic seam contradiction requiring early coordination; do not make safe unimplemented counterpart capabilities a component acceptance gate. Real adoption remains dependency-gated. Standalone representative design specimen PASS (see COMPONENT); actual runtime tests NOT RUN.
