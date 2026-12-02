# Storyteller contracts and adapters

**Isolated narrative-v1 component (accepted 2026-11-30):** [component contract](NARRATIVE-V1.md), [profession content](NARRATIVE-CONTENT.md), [mission semantics](NARRATIVE-MISSIONS.md), [integration holds](NARRATIVE-INTEGRATION.md). The additive `narrative-v1` export is implemented and fixture-proven at `7763ad3e6185810e7ad457daa917828b6b09405e`. ST-J1–J4 remain held. The realization described below remains the legacy route. No caller changes, real Storyteller execution, provider eligibility, or production activation are claimed.

**HOR-DOM-05 (present day):** The modern `narrative-v1` component remains the supported Storyteller surface. The legacy diagnostic CLI (`scripts/repo-tools/storyteller-request-audit.mjs`) and diagnostic reporting modules under `src/providers/` (request audit, operation trace, evidence lineage, model route capabilities and their fixture packs) were retired in HOR-DOM-05. A small set of provider and task modules remain as temporary legacy remnants until consumer and financial-qualification reconciliation completes. The historical descriptions below document the former implementation; they do not establish current executable availability.

This package prepares bounded tasks, projects provider requests and validates results. It does not own story transactions, dice, publication or durable retry; those belong to the [Story Engine package](../story-engine/README.md). The former application package is deleted; do not look for it. A creative profile is data, not a running agent.

[Concepts](../../docs/product/foundations/concepts.md) distinguishes a Storyteller turn, model round, published passage and contextual scene. The field `result.scene` is an output envelope, not a scene lifecycle. Historical reports do not open decisions or advance time. The technical realization record for these storage names is [Execution and storage concepts](../../docs/technical/storyteller/operation-and-controller.md#execution-and-storage-concepts-dated-realization-of-the-vocabulary).

## Follow one request

| Stage | Owner | Boundary to inspect |
| --- | --- | --- |
| Load committed evidence | Story Engine [context.ts](../story-engine/src/storyteller/context.ts) | Story/root-scoped storage reads |
| Bound context | [context/index.ts](src/context/index.ts) | Required sources, complete bodies, recent window and overflow |
| Task/result contracts | [task-contracts.ts](src/tasks/task-contracts.ts) | Stored task/result schemas, task versions, task-specific provider opening schemas and normalization |
| Construct and capture request | [tasks/index.ts](src/tasks/index.ts) | `prepareStorytellerTask`, exact profile/context request, bounded immutable task |
| Validate result and repair evidence | [result-validation.ts](src/tasks/result-validation.ts) | Semantic admission, historical evidence/provenance validation, diagnostic and explicit correction packet |
| Bound work and route | [resources.ts](src/tasks/resources.ts), [policy.ts](src/tasks/policy.ts) | Recipe/envelope versus provider policy; application admission supplies authority |
| Produce output | [fixtures](src/fixtures/index.ts) or [OpenRouter adapter](src/providers/openrouter.ts) | Offline data versus explicit provider transport |
| Publish | Story Engine [publication.ts](../story-engine/src/storyteller/publication.ts) | Independent state fence and atomic commit |
| Recovery and retry | Story Engine [recovery.ts](../story-engine/src/storyteller/recovery.ts) (re-exports `retryStoryteller` from [stories/storyteller-retry.ts](../story-engine/src/stories/storyteller-retry.ts)) | Explicit retry of the same admitted intention; no resend of an uncertain dispatch |

Internal `contextInputSchema` and provider `contextRequestSections` are different projections. Narrative evidence uses task-local handles; some resolution data deliberately retains internal receipt identity. Inspect the exact packet before claiming which IDs or evidence the model sees. The [worked request trace](../../research/authored-scenarios/storyteller.md) illustrates the boundary.

## Implemented tasks and limits

- **Opening:** produces a reviewable beginning. Mechanical openings return compact content/plan proposals; code derives fixed envelope fields and substitutes captured authorized plans by reference. Fresh plans must pass state/evidence admission.
- **Continuation:** resolves narrative selection into immediate narration or a prepared timed arrival; it does not execute arbitrary mechanical effects.
- **Consequence:** narrates a saved mechanical result and proposes fresh possibilities. It cannot change the receipt or reroll. A **pending consequence** captures an immutable projected outcome and remains private until matching application settlement.
- **Report:** narrates a frozen historical result without replacing the current passage, offer or continuity state.

Continuation/consequence may propose an active-scene restart, committed only with the validated passage under the publication fence. Mechanical plans may describe only supported effects; structural validity alone does not establish prose truth or enjoyment. See [runtime](../../docs/technical/storyteller/operation-and-controller.md).

## Schema and transport

Task preparation currently captures `storyteller.v17` / `inputVersion: 17`; a saved task keeps its captured version (v10–v16 remain readable for replay). Mechanical schemas constrain nonzero quantity deltas, satisfied prerequisites and allowed references from captured state. Compact opening compilation removes derivable fields. Semantic admission remains authoritative; stricter JSON decoding does not prove that an intention was fulfilled.

[Provider-schema projection](src/tasks/provider-schema-projection.ts) owns the **pure, state-bounded JSON Schema transforms** for fresh offers, evidence handles, allowed prerequisites, typed transitions and captured document handles. [Task assembly](src/tasks/index.ts) owns their order, task-specific prompt rules and immutable request capture. [Result validation](src/tasks/result-validation.ts) owns local admission and bounded repair diagnostics. This separation does not authorize inference, change any stored schema or replace local semantic validation. Read the projection file only for provider-visible schema issues; read the validator for rejected or inconsistent results.

The OpenRouter packet builder and inspector use the same body as live serialization. [Request audit](src/providers/request-audit.ts) reports packet/schema bytes, hashes, sections and omitted evidence without I/O. Bytes are not verified tokenizer counts, cache hits or savings. [Model route capabilities](src/providers/model-route-capabilities.ts) (SA08) declare reasoning-off, provider-reported-only cache billing and fail closed on unknown price; packet reports never treat reusable prefix bytes as hits. [Operation trace](src/providers/operation-trace.ts) (SA01) composes those inspections into a redacted cause→packet→round→publication→cost timeline with explicit null/unknown usage fields. [Evidence lineage](src/providers/evidence-lineage.ts) (SA05) records stored→loaded→final-packet→cited→published checkpoints without claiming prose faithfulness. `pnpm --filter @offscreen/chamber storyteller-packet-audit` writes the request manifest, operation traces, evidence-lineage and route-capability fixtures.

Captured policy chooses native JSON schema or evaluation-only JSON-object validation, plus buffered or bounded streaming response framing. Strict-provider projection handles nullable placeholders against the original schema; it does not repair arbitrary bad values. A partial stream is not settled. Inspect [providers/openrouter.ts](src/providers/openrouter.ts) and its called adapter modules only for transport questions. Dispatch/reconciliation belongs to [Story Engine recovery](../story-engine/README.md) (`recovery.ts`).

## Context and memory

Notes are source-backed reminders: their referenced non-current passages are mandatory context, while the current body is not duplicated in the evidence array. Retiring a note removes that automatic loading path, not the chronology itself. Canonical catalogues identify unloaded documents explicitly. [Descriptive materialization](src/tasks/descriptive-materialization.ts) (SA09) decides when a gift/relationship/identity patch is warranted versus omitted or rejected; it is not an automatic noun extractor.

The application already selects exact world/rule sections and campaign documents, including narrative-choice dependencies and recall cues. Selection, whole-body byte limits and whole-request pruning must agree; the omission trace distinguishes unavailable material from supplied evidence. Mechanical dependency carriage and progressive identity materialization remain Continuity work selected via [work/changes](../../work/changes/README.md). Semantic retrieval and automatic long-history synthesis are not demonstrated capabilities.

Ordinary tasks default to one shot. A captured memory recipe can use a bounded multi-round controller: decision rounds request `ask_memory` or `read_memory`, and a protected final round uses the original result schema. Read handles (`m#`/`x#`) differ from provenance citations (`s#`). The application owns retrieval and shared round/read/retained-byte/input/output/cost bounds. Existing retrieval experiments do not establish a reliable default for sustained gameplay.

Read [what source enters a task](../../docs/technical/storyteller/context-selection-and-recall.md#what-source-enters-this-task) for selection, [canonical documents and packages](../../docs/technical/storyteller/canonical-documents-and-packages.md) for revision and import authority, and [context/cost](../../docs/technical/storyteller/request-context-and-cost.md) for packing and headroom. The [storyteller route](../../docs/technical/storyteller/context-and-memory.md) still resolves the old headings.

## Content and creative ownership

[Profile definitions](src/profiles/definitions) own creative defaults; [profiles/index.ts](src/profiles/index.ts) validates revisions. [Fixture content](src/fixtures/content) contains authored offline responses. Scenario-specific fake behavior stays in that adapter; shared application policy does not branch on world names.

Shared task instructions own authority/evidence/output invariants. Tone, pace, initiative and choice style belong to the captured profile/campaign. Follow the [tuning procedure](../../.agents/rules/storyteller.md) before changing these layers; a failed schema, absent mechanic or lost document cannot be repaired by a style preference.

## Working safely and economically

[Policy](src/tasks/policy.ts) prices a conservative request reservation including applicable cache-write premiums. [Resources](src/tasks/resources.ts) defines the captured cumulative envelope; application budget/window accounting enforces it across attempts. Do not mistake this package's request-size check for the whole spending system.

Live transport requires explicit opt-in, resolved authority and [spending-rule](../../.agents/rules/spending.md) reconciliation. Deliberate local live runs have occurred; ordinary tests/CI remain provider-free. The [connected proof](../../research/legacy-engineering/connected-poc-proof.md#latest-evidence--2026-09-24) (routing to [evidence/](../../evidence/README.md)) owns their evidence and limits, not this guide.

Tests under `test/` use compiled output and injected fake providers. Read [verification policy](../../.agents/rules/verification.md) before selecting checks; package commands/exports are in [package.json](package.json).
