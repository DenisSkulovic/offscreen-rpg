# Narrative Storyteller E1 | integration holds and future proof

**Implemented isolated component, not activated:** Owner accepted the qualified isolated component at `7763ad3e6185810e7ad457daa917828b6b09405e` on 2026-11-30. The local component exists. The joint obligations below are not implemented or qualified. [Pass 02](../../work/designs/archive/storyteller-mission/committee/pass-02.md) remains DEFENDED. ST-J1–J4 stay held. This is not real Storyteller execution, native qualification, provider eligibility, or production activation. The legacy route is unchanged.

These are local obligations/offers, not acceptance of another subsystem or permission to build/activate it. Refresh counterpart revisions before the affected joint work. The initial local component has no actual runtime consumer.

## 1. Current counterpart reality

| Owner | Observed state and relevant contract | D05 consequence |
| --- | --- | --- |
| D01 revision engine | Accepted source and bounded component qualification; `packages/foundation/document-versioning/package.json` exists on main | Consume exact revision identity through domain contracts, not origin storage |
| D02 Library & Workbench | [Selected contract](../domain/library/CONTRACT.md), [schema](../domain/library/SCHEMA.md), [DEFENDED pass 02](https://github.com/DenisSkulovic/offscreen-rpg/blob/37eb5d7a5dc8170a297913686c510122262cee92/work/designs/open/library-and-workbench/committee/pass-02.md) at `569841a32c7db72fb5f033e7d5916f56961b9d35`. Owner ratification and canonical promotion persisted; construction proposed | Both Library and mission-private Workbench are in E1, including scratch/candidates, selection and seal. No model adapter or real D05 integration included |
| Agent Core E1 | `packages/ai/agent-core/src/missions/contracts.ts`, `packages/ai/agent-core/src/workflow.ts`: string input, text outcome, static capability bindings | No arbitrary typed domain recipes, dynamic capability bundles, skill loader or generic context lifecycle inferred |
| D03 Inference | [Ratified contract](../../docs/technical/platform/inference.md), [typed Core construction](https://github.com/DenisSkulovic/offscreen-rpg/blob/37eb5d7a5dc8170a297913686c510122262cee92/work/changes/open/inference-foundation/CORE-CONSTRUCTION.md), IF-E1-13/14/16; corrected packet planning observed, not implementation | Exact fixture direct typed result or one required static read then typed result; not a general Storyteller runtime |
| D04 authority | [Mission/result offer](https://github.com/DenisSkulovic/offscreen-rpg/blob/37eb5d7a5dc8170a297913686c510122262cee92/work/designs/open/campaign-scene-authority/BOUNDARIES.md#d05-captured-mission-and-complete-terminal-proposal), still proposed | D05 must reconcile with current exact knowledge view and shared proposal/custody semantics before integrated activation |
| D06 durable execution | [Backlog candidate](https://github.com/DenisSkulovic/offscreen-rpg/blob/37eb5d7a5dc8170a297913686c510122262cee92/work/designs/backlog/durable-story-execution/README.md) | Trusted host, Activity bindings, invocation identity, durable result and eligibility; no duplicate D05 execution state machine |

## 2. D02 boundary: capability provider, not agent framework

D02's selected package `@offscreen/library` has `./contracts`, `./server`, `./persistence`; it deliberately excludes model tool registration and real consumer activation. Its scope includes Workbench under the same package, so no additional foundational Workbench Design is required solely for mission-private staging. Long-lived private author memory across missions, broader working-set semantics and advanced editing remain potential later capabilities.

A reusable model-facing tool descriptor/adapter and operating guide should have a domain-owned integration surface (e.g. a future `./agent-tools` export, not selected now). Keep D02's portable DTOs and server implementation independent of Agent Core, SDK and Temporal. A thin adapter could depend on an eventual generic capability protocol; avoid a reverse import into domain internals. Exact placement and shared protocol need a later integration decision. D05 composes eligible descriptors and validates explicit fixture observations; it must not implement an alternative Library service or claim D02 accepts raw model arguments. See [MISSIONS](NARRATIVE-MISSIONS.md).

Separate three responsibilities:

| Layer | Responsibility |
| --- | --- |
| Domain | Operations, request/result semantics, scoped authorization, effect identity, private artifact lifecycle, tool-use guidance |
| Generic execution | Tool registry, schema binding, deterministic dispatch, limits, invocation lifecycle, transport to trusted Activity bindings |
| Storyteller | Select eligible capabilities for a narrative purpose; story-specific context cues, alias presentation and creative guidance |

A local model alias is not a grant. The local component now requires all later alias observations to bind the exact prepared commitment, terminal delivery identity and selected capability descriptor; D06 verifies the actual invocation and presentation before supplying those observations. Resolve it to exact captured identity, validate request data and pass only permitted inputs to a trusted scoped binding. D02 reauthorizes at invocation and final disclosure; D05 does not weaken this check or expose raw DB/origin handles. Invocation IDs and exact-request commitment come from trusted custody, not provider tool IDs. No publication or privileged recovery tools exposed to the writer. Actual mutations require D02/D06 contracts and real grant enforcement, not an in-memory fixture receipt.

## 3. D04 boundary: mission purpose and candidate proposal

D04 owns admission and exact campaign state, including the resolved five-domain invention matrix and exact original settings/world/start provenance (NARRATIVE-V1 §2). Before actual activation D04/D02/D06 must agree typed invention-domain/declaration admission for new descriptive records, sourced promotion versus compatible/broad invention and cross-domain intersection; D02 positive descriptive permission alone is insufficient. ST-J2/J4 prove actual policy contrast. D06 durably binds the exact terminal candidate and observation history under one immutable deliveryId, with exact replay and no reassignment; D05 compares IDs, not authentication. ST-J2/J3 prove the real producer. D04 selects the trusted purpose (opening or admitted choice) and ultimately validates and publishes. D05 owns creative mission preparation and the writer-facing terminal response; shared domain proposal schema and encoding require agreement with D04. Do not create two competing definitions of a valid scene. Prefer a single shared domain contract or exact mechanically tested projection; determine import direction after inspecting actual package owners.

Reconcile D04's older `authorizedSourceRoots` offer with D02's effective `KnowledgeView = {storyRoot, attachments}` and captured grant vector. Preserve profile/policy pins separately. The proposed trusted result sequence, from D02 [reconciliation](https://github.com/DenisSkulovic/offscreen-rpg/blob/37eb5d7a5dc8170a297913686c510122262cee92/work/designs/open/library-and-workbench/RECONCILIATION.md), is validated candidate body commitment -> D02 selection/evidence seal -> terminal result envelope commitment -> prepared adoption -> D04 atomic publication. No circular digest of a result inside its own seal. D06 owns durable result custody and verifiable operation/mission/settlement eligibility; D05 owns candidate body semantics, not persisted receipt authority. Model-generated scope, digest, IDs, financial eligibility or raw evidence handles cannot establish those identities.

The proposed component shape, narrower bounds, evidence and explicit empty-selection semantics are in [MISSIONS](NARRATIVE-MISSIONS.md); the exact local projections and versioned preparation/body commitment offer are in [COMPONENT](NARRATIVE-V1.md). Shared ABI, final result codec, real bindings and failure mapping still require counterpart agreement before activation. Component tests may inject exact scoped values and assert refusal/mapping. Do not infer publication, semantic truth of fiction, or runtime authorization from these tests.

## 4. Core and inference gaps are real

D03's typed extension is intentionally narrow. [CORE-CONSTRUCTION](https://github.com/DenisSkulovic/offscreen-rpg/blob/37eb5d7a5dc8170a297913686c510122262cee92/work/changes/open/inference-foundation/CORE-CONSTRUCTION.md) pins `direct.v1` and `read-then-result.v1`, exact instructions/model/tool/result schemas (`{answer:string}`), at most one read and exact terminal phase. This is a fixed fixture registry, not a general registration facility. D03's [contract](../../docs/technical/platform/inference.md) and D02 [R01](https://github.com/DenisSkulovic/offscreen-rpg/blob/37eb5d7a5dc8170a297913686c510122262cee92/work/designs/open/library-and-workbench/RECONCILIATION.md#3-material-conflict-r01-funded-mission-scope-vs-creative-workbench) also constrain paid tool phases and wire bounds. D05 cannot attach a scene schema, arbitrary instructions, mutation tool or extra round to that funded route without selected successor authority. Domain document bounds are not provider request limits.

| Candidate future owner | Missing capability | Required before |
| --- | --- | --- |
| Agent Core E2 (or scoped generic extension) | Composable trusted definition/recipe, static typed domain capability descriptors, generic execution and context/skill mechanisms required by actual consumer | Real execution of the D05 recipe through Core |
| Library agent integration (D02 successor or jointly owned integration) | Reusable tool projection and operational guidance over actual scoped D02 services | Real model-facing Library/Workbench calls |
| Inference successor | Exact approved domain recipe and broader guarded tool/result phases only as needed; budget and response validation remain fail-closed | Real funded D05 recipe, especially multi-read or mutating tools |
| D06 integration | Durable exact invocation/result custody, eligibility, native activation and recovery | Actual domain mutations and player operation completion |

These are successor obligations/candidates, not four mandatory separate Designs or commissions. Do not reopen accepted isolated foundations simply because their successor is missing. Isolated component construction can proceed in parallel; actual execution stays absent or denied until the exact applicable contracts exist. No workaround via legacy paid path, direct provider call, unguarded mutation or fake authorization. Do not write a generic loop in D05 to cover the gap. A minimal real recipe may eventually use terminal descriptive change proposals materialized by trusted composition instead of model mutation tools. This is excluded from the selected local v1 observation contract; a successor must explicitly change the recipe/adapter and prove D02/D03/D04/D06 semantics, not silently insert host-authored candidate mutations.


## 5. Joint proof assignments (ST-J1–J4)


| ID | Owning destination | Required before activation |
| --- | --- | --- |
| ST-J1 | Core successor + domain adapter | Actual typed definition/recipe execution and exact selected capability binding; logical descriptor to domain operation projection, schema validation, bounded tool iteration and refusal; no direct publication tool. |
| ST-J2 | D04/D02/D06 | Exact capture projection and accepted shared scene/body semantics; same transaction admission initializes stage; real consultation and candidate provenance/active stage; D06 verifies immutable exact terminal/observation pairing and invocation identity, replay cannot substitute observation history; actual typed invention declarations (including sourced promotion and cross-domain permission intersection) and canonical-bound versus permissible local additions enforced by accepted authority; D02 seal binds verified body then D06 envelope then D04 atomic publication; failure preserves prior view. |
| ST-J3 | D06 + inference successor | Actual authenticated delivery/observation custody and disclosure authorization immediately before sending retained/presented data, exact permitted context, approved recipe and budgets, settlement/recovery, old release availability; no paid retry or unguarded provider on ambiguity. |
| ST-J4 | First Playable Campaign D07/D09 joint route | Provider-free M1 opening and two decisions across actual supported stack, reload/history, duplicate/stale/foreign commands and failed publication; then separately authorized M2/M3 guarded real writing with exact evidence and continuity. |

Narrative quality is a separate evaluation, not deterministic schema success. Use representative quiet-life versus directed-adventure profiles, a nonhuman perspective, historical continuity and honest next intentions. Contrast reference-only famous but unloaded lore with permitted original-world local invention, including passage-only narration and actual descriptive-mutation admission; no prose-only oracle. Judge conformance to captured intent rather than reviewer taste; do not invent a universal dramatic or choice-quality scoring oracle. Real creative evaluation, funded recipes and production rollout remain explicitly unqualified.


## 6. Retained limitations and owner destinations

The full evidence, nuance and durable destinations in [pass 01 §9](https://github.com/DenisSkulovic/offscreen-rpg/blob/37eb5d7a5dc8170a297913686c510122262cee92/work/designs/open/storyteller-mission/committee/pass-01.md#9-nonblocking-findings-and-durable-destinations) remain binding review history. This table is the corrective carry-forward index, not a renumbered finding set or a new corrective gate. No new Critical/High or additional standalone Medium/Low finding is established by this pass.

| ID | Severity | Preserved disposition and owner |
| --- | --- | --- |
| ST-E1-AC-M01 | MEDIUM, isolated closure satisfied | Pre-freeze census reconciled at `225156314d87f14da76ec3c414ed7a469922b9b1` ([receipt](../../work/designs/archive/storyteller-mission/implementation-record/SOURCE-MAP.md#m01--pre-freeze-census-reconciled)). Compiled old/new export and lock/build compatibility passed at assembled acceptance and stayed valid at `7763ad3e6185810e7ad457daa917828b6b09405e` because executable source and the lockfile did not change afterward. Joint activation remains ST-J1–J4. |
| ST-E1-AC-M02 | MEDIUM local; affected activation gate | Independent maxima need supported consecutive-turn envelope or honest hold. Policy block consumes pack budget too. COMPONENT/PROOF ST-J1–J4, docs/technical/storyteller/context-selection-and-recall.md, actual D04/Core/D03/D06 admission and recipe owners. No truncation/paid resend. |
| ST-E1-AC-M03 | MEDIUM | Exact lower bounds, nonempty ordinary candidate provenance and aggregate observation framing; planner derives from owner contract; ST-A5/A7/A8. COMPONENT and code-adjacent local contract. |
| ST-E1-AC-M04 | MEDIUM | Subject-identifying context for exact presented excerpts, not a new index or blind pack expansion. docs/technical/storyteller/context-selection-and-recall.md, actual domain adapter and ST-J1/J4. |
| ST-E1-AC-M05 | MEDIUM | Proportionate strict plain-data shapes, early bounded traversal and exact visible/commitment framing, no generic hostile-object sandbox. Code-adjacent component contract, ST-A1/A3/A8; specimen not implementation. |
| ST-E1-AC-M06 | MEDIUM | Actual typed runtime must allow honest non-success when indispensable information missing, not compel fabricated scene; creative quality and intent evaluation remain separate. docs/product/storyteller/behavior-and-quality.md, docs/technical/storyteller/operation-and-controller.md, Core/D04/D06 ST-J1/J4. |
| ST-E1-AC-L01 | LOW | Correct historical Core source anchor in BOUNDARIES/technical route at ordinary documentation reconciliation (actual src/workflow.ts). |
| ST-E1-AC-L02 | LOW | Align EMBODIMENT manifest/recipe language, preserve independent asset vs executable identity; code-adjacent release contract. |
| ST-E1-AC-L03 | LOW | Mechanical names/ABI reconciliation before activation, preserve nominal refs; BOUNDARIES, D02/D04/D06 actual integration owners. |

Retain author AD-M01–M03/AD-L01 as previously accounted for in pass 01. Reconcile still-relevant observations and residual proof to existing durable owners before retirement; no new tracking document/committee for each observation. No further pass triggered solely by these findings.
