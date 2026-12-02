# Evidence graph | Typed, durable, historically faithful data

**Authority:** this page owns the selected evidence-graph target (selected 2026-11-15): which identities, envelopes, artifact references and derivations a forensic reconstruction may rely on. It is a target contract, not a proposal for debate, and it grants no code, schema or migration authority.

**Current realization (source-inspected on this branch):** the selected typed evidence-graph target is not implemented as a forensic sidecar store. `EvidenceEnvelopeV1`, `ArtifactRefV1`, `EvidenceDerivationV1`, `GameCommitEvidenceV1` and `story_evidence_cursor` appear nowhere in `packages/`, `apps/` or `scripts/`, and no migration creates an evidence table. What exists in the assigned anchors is ordinary game and Storyteller persistence in `packages/domain/story-persistence/src/stories.ts` (for example `story`, `story_passage`, `story_document_commit`, `story_resolution`) and the Storyteller capture, funding and execution tables re-exported from `packages/domain/story-persistence/src/storyteller.ts` (for example `storyteller_attempt`, `storyteller_context_capture`, `storyteller_publication`). Those rows remain authoritative for whether an action happened, as named in [section 1](#1-decision-no-mega-gamedata-blob-no-telemetry-as-history). The only landed read in those anchors is the redacted operation and campaign metadata projection in `packages/domain/admin/src/diagnostics-reads.ts`, with explicit `incomplete-evidence` limitations and no raw prompt or artifact disclosure—the shape named on [the forensic contract](investigation-and-reconstruction.md). [Turn Evidence Capsule](#turn-evidence-capsule), [reconstruction](#7-read-and-reconstruction) and [proposed transition capture](capture-and-provenance.md) remain proposals, not landed stores or APIs.

**Neighbours.** Product journeys: [Admin investigation](../../product/admin/ai-engineering-and-investigation.md). Ownership: [Engine](../engine/authority-and-transitions.md), [Storyteller](../../product/storyteller/behavior-and-quality.md), [Admin](../admin/topology-and-authorization.md). The 2026-11-15 observability run writer-closure inventory is a **historical** source observation (2026-11-15 scope); it is evidence of that audit, not fresh proof of today's tree. Current branch facts above come from the named source anchors only.

| Part of this page | Standing |
| --- | --- |
| [Decision](#1-decision-no-mega-gamedata-blob-no-telemetry-as-history), [identity graph](#2-core-identity-graph), [envelope](#3-evidenceenvelopev1-small-indexable-purpose-scoped), [artifact reference](#4-artifactrefv1-byte-precise-typed-inputoutput), [derivation](#5-every-node-must-carry-an-explanation-of-where-did-this-come-from) and [capture matrix](#6-data-capture-checkpoint-matrix) | Selected target; not implemented |
| [Turn Evidence Capsule](#turn-evidence-capsule) and [reconstruction](#7-read-and-reconstruction) | Proposed read; not implemented |
| [Folded invariants](#folded-invariants-from-the-2026-11-essays) | Proposed, not landed |
| [Open technical decisions](#8-open-technical-decisions-before-execution) | Unresolved; block execution |

## Owner map

Evidence identity stays on this page. Durable forensic evidence and provenance stay distinct from lossy telemetry.

| Record | Owner | Standing |
| --- | --- | --- |
| Evidence identity | This page | Selected target. Not a landed store. |
| Capture and causal identity | [Committed transition capture](capture-and-provenance.md#owner-map) | Proposal. |
| Investigation and reconstruction | [Forensic read contract](investigation-and-reconstruction.md#owner-map) | Proposed read. |
| Retention and access | [Replay, retention and privacy](retention-and-access.md#owner-map) | Unratified where that page already says so. |
| Telemetry | [Runtime telemetry](telemetry-and-diagnostics.md#owner-map) | Proposed bounded application enrollment only; not universal. Bounded native E1 qualification traces are owned separately on [runtime telemetry](telemetry-and-diagnostics.md#durable-execution-e1-qualification-traces) and [native observability](../platform/observability-native-infrastructure.md). |

The [Turn Evidence Capsule](#turn-evidence-capsule) stays a proposed read.

**Negative:** Telemetry is not the canonical replay source and cannot reconstruct a commit that was never captured. A lossy summary does not replace original evidence identity. An analyst read does not grant forbidden prompts. Candidate retention figures stay unratified. Proposed capture is not an authorized writer. This map does not settle a legal, privacy, or access policy, and it does not authorize a new forensic read.

## 1. Decision: no mega-GameData blob, no telemetry-as-history

Use **three cooperating contracts**, each with its own reliability and retention:

1. **Authoritative source records:** the game’s persisted story, command, execution, activity, roll, receipt, generation, publication, document root and outbox rows remain owners of *whether the action happened*. Immutable business evidence committed in the same SQL transaction protects causal identity and state changes that are otherwise overwritten.
2. **Versioned evidence envelope + artifact graph:** small SQL-indexed envelopes tell us what work happened and reference immutable, typed CAS artifacts containing the **actual frozen application-level values** consumed/produced. Capture only at meaningful boundaries. This is an append-only *forensic sidecar*, **not** a second command bus or alternate source of game authority.
3. **OpenTelemetry spans / process logs / metrics:** timings, health and troubleshooting signals, linked by operation/generation/artifact IDs. Traces may be sampled and retained briefly; the durable evidence graph must not depend on their existence.

The numbered shape above is the indexed evidence target. Two siblings stay in this folder because the documentation architecture names them here. They are **proposals**, not selected contracts and not landed systems:

- [Proposed transition capture](capture-and-provenance.md) describes one finite-action writer. That page authorizes no code, schema or test.
- [Proposed runtime telemetry](telemetry-and-diagnostics.md) recommends bounded OpenTelemetry and Grafana application enrollment; it is **not** a mandate for universal span coverage across every service path. The optional native platform stack is owned by [native observability](../platform/observability-native-infrastructure.md). Bounded native E1 qualification traces are a separate, scoped route on [runtime telemetry](telemetry-and-diagnostics.md#durable-execution-e1-qualification-traces); the historical 2026-11-15 inventory observed broad application spans were not wired at that audit and must not be read as proof that no trace evidence exists anywhere today. Losing a sampled or best-effort trace is not missing game evidence, and telemetry or a lossy summary must not become the authoritative forensic record.

The envelope may point to zero, one or many artifacts. Every edge has an explicit relationship, timestamp/source and recorded coverage. **The same data type that code consumes can be serialized and rehydrated** when versioned stable codecs exist; no production object containing sockets, closures, secrets or nonportable handles should be archived blindly.

## Turn Evidence Capsule

**Status: proposed read contract, 2026-11-15. No table, API or code is authorized by this section.** It is the investigation shape a staff reader should expect. It is not a second game database.

A forensic turn is not one language-model call. One accepted action can include fictional time, several activity boundaries, an interruption, a consequence, memory rounds, a rejected output, a resumed generation, a historical report and a published passage. Some of those steps have no provider call.

A **Turn Evidence Capsule** is a read-only composed view of one causal episode, normally anchored by an accepted operation, a selected generation, or a published passage. It is not a mutable table that replaces `campaign`, `story_passage`, `generation`, `storyteller_attempt` or canonical document source. Its identity is deterministic and scoped. It is never a fresh random id on each GET.

The capsule navigates:

- admission, actual mechanics and state delta, with before and after digests when recorded
- source scene and the exact historical root and configuration
- provisional capture, materialization and hold
- prompt assembly and which sources were chosen
- the actual prepared and sent provider packet and the visible rounds
- validation, charges and uncertainty
- publication and the committed result
- the subsequent player-visible scene
- every missing, expired or redacted item marked as such

The capsule references original validated source objects by stable id, hash, version, access class and field pointer. It does not flatten them into generic diagnostics and it does not embed raw content. Each protected artifact is fetched separately after its own authorization. When an original object was never archived, the capsule says `not-recorded` or `unknown`. It does not reconstruct that object from today's game state. When a packet has legally expired, metadata and the `expired` state remain. The body does not survive under another name.

Do not persist the entire assembled capsule on every turn. Indexable relationships and genuinely missing immutable source decisions are persistent. The readable capsule is a composable read model.

**Negative:** a staff worker cannot treat this contract as permission to read any player's complete raw prompt. Access tiers and production grants are separate, and production Support grants are absent. See [retention and access](retention-and-access.md) and [admin authority](../../product/admin/authority-and-governance.md). A synthetic OBS07 Situation screenshot is not this capsule and is not a production grant.

## 2. Core identity graph

~~~mermaid
flowchart TD
  P[Player/case subject] --> S[Story and authorized viewer]
  S --> B[Published passage and source revision]
  B --> C[Accepted command and offer]
  C --> X[Mechanical execution and receipt]
  X --> T[Storyteller task G]
  T --> R[Context build and selected artifacts]
  R --> Q[Exact provider dispatch packet]
  Q --> M[Provider attempt and model rounds]
  M --> V[Validation and publication]
  V --> N[New published passage or historical report]
  X --> E[Append-only game events]
  T --> O[Outbox and Temporal workflow/activity]
  O --> M
  S --> D[Canonical root and documents]
  D --> R
  P --> A[Staff case and access audit]
  A --> S
~~~

The drawing is **logical causality**, not an assertion every path exists for every purpose. A quiet activity can have receipt/events but **no model call**. A captured task can be held before dispatch. A valid generation can fail publication. A report can be historical, not controlling. A workflow's own replay is not the player's story replay.

### Required stable IDs

| Identity | Source/meaning | Rule |
| --- | --- | --- |
| `storyId` and current/frozen `passageId` | Owner/campaign/published source | Never use current story revision as a proxy for a historical passage |
| `operationId` | Immutable accepted user/mechanical command or follow-up | Deduplicates business effects; repeated transport may link to same ID |
| `executionId` and execution revision | Finite-action lifecycle | Separate start, pause, interrupted, settled events |
| `activityId` + boundary/segment | Work/routine progress | One segment result/roll/effect exactly once |
| `generationId` (G) | Storyteller task/capture/publication | Preserve same G from provisional capture through promotion where implemented |
| `attemptId` / `modelRoundId` | Provider budget and actual request | Several rounds can belong to one G; uncertain send is not free retry |
| `temporalWorkflowId/runId` + activity attempt | Durable orchestration | Correlation separate from game result identity and possible Temporal Continue-As-New |
| `traceId/spanId` | OpenTelemetry transient timing context | Non-authoritative; might be missing/sampled, can change on async re-entry |
| `artifactId/hash` + `evidenceId` | Immutable frozen values, provenance and schema | Stable content-addressed bytes plus indexed fact about their existence |
| `configRevision/promptPartRevision` | Effective creator/editable instruction at time | Code origin/git hash or DB immutable revision, never mutable “latest” |
| `caseId/purposeGrantId` | Support investigation and access purpose | Links incident and authorized viewer without conferring game authority |

**Time axes are explicitly separate:** DB commit order or event sequence; narrative `revision`; fictional `gameSecond`; real UTC wall timestamps; model/worker monotonic duration; source document revision. A “later” fictional report may be **committed today** about an earlier fictional time. Do not merge them into one sortable “turn number.” The seek key for instrumented mechanical history is `(storyId, storyTransitionSeq)`; wall-clock `created_at` only finds a nearby frontier and must say when that match is ambiguous. Passage sequence, fictional `gameSecond`, provider attempt time and trace ids are different axes.

## 3. EvidenceEnvelopeV1: small, indexable, purpose-scoped

The following is an illustrative **contract sketch**, not executable schema code. Names should converge with actual package owners before implementation. No runtime import of a generic catch-all object is authorized.

~~~ts
type EvidenceEnvelopeV1 = Readonly<{
  version: 1;
  id: UUID;
  storyId: UUID | null;
  subject: { kind: 'story' | 'draft' | 'generation' | 'activity' | 'admin-case'; id: string };
  kind:
    | 'game.command.admitted'
    | 'game.transition.committed'
    | 'game.passage.published'
    | 'ai.task.captured'
    | 'ai.context.assembled'
    | 'ai.round.prepared'
    | 'ai.round.dispatched'
    | 'ai.round.settled'
    | 'ai.validation.completed'
    | 'ai.publication.decided'
    | 'admin.evidence.accessed';
  causal: {
    operationId: UUID | null;
    generationId: UUID | null;
    attemptId: UUID | null;
    parentEvidenceId: UUID | null;
    traceId: string | null;
    temporalWorkflowId: string | null;
    temporalRunId: string | null;
  };
  boundary: {
    passageId: UUID | null;
    narrativeRevision: number | null;
    gameSecond: number | null;
    storyViewVersion: number | null;
    documentRootHash: SHA256 | null;
    settingsRevision: number | null;
  };
  observedAt: ISODateTime;       // wall time, not authoritative commit order
  committedSequence: number | null; // only if committed under authoritative writer
  outcome: 'completed' | 'failed' | 'held' | 'uncertain' | 'not-run';
  visibility: 'player' | 'support-safe' | 'engineering-restricted' | 'trust-only';
  artifactRefs: readonly ArtifactRefV1[];
  completeness: {
    expected: readonly string[];
    recorded: readonly string[];
    unavailable: readonly { kind: string; reason: string }[];
  };
  producer: {
    service: string; buildId: string; schemaVersion: string;
    environment: 'local' | 'staging' | 'production';
  };
}>;
~~~

**Do not replicate all story input in this SQL row.** The row is a search/index/correlation handle with fixed typed fields. A separate edge table carries many-to-many relationships such as `derived-from`, `selected-from`, `loaded-from`, `omitted-due-to`, `validated-against`, `supersedes`, `published-as` and `replayed-from`; each edge must point to a valid source/target or an explicitly recorded unavailable external reference. Unknown edge types fail closed instead of giving a generic untrusted graph scripting surface.

**Integrity:** envelope is append-only once committed except tightly defined terminal state receipts. If one lifecycle needs updates, use a minimal identity row plus ordered immutable state transitions, not overwrite the only evidence of earlier states. Prefer the **existing** operation/attempt state owner for current status; evidence transitions explain how it got there.

## 4. ArtifactRefV1: byte-precise typed input/output

~~~ts
type ArtifactRefV1 = Readonly<{
  artifactId: UUID;
  type:
    | 'game.pre-state.v1'
    | 'game.transition-input.v1'
    | 'game.transition-result.v1'
    | 'storyteller.task-input.v17'
    | 'storyteller.context.v1'
    | 'storyteller.context-manifest.v1'
    | 'storyteller.provider-packet.v1'
    | 'storyteller.provider-output.v1'
    | 'storyteller.validation-report.v1'
    | 'storyteller.prompt-provenance.v1'
    | 'replay.checkpoint.v1';
  codec: 'canonical-json.v1' | 'raw-provider-bytes.v1';
  schemaRef: string; // exact immutable schema version / validation owner
  sha256: SHA256;      // checksum of canonical stored plaintext bytes
  byteLength: number;
  storageRef: string;  // server-only opaque CAS pointer
  sensitivity: 'public-story' | 'player-private' | 'staff-restricted' | 'secret-forbidden';
  createdAt: ISODateTime;
  expiresAt: ISODateTime | null; // null only when a specific policy allows it
  availability: 'ready' | 'pending' | 'missing' | 'deleted' | 'quarantined';
}>;
~~~

**Principle:** capture **the value as the corresponding runtime contract sees it**, before mutation or pruning, at the named stage; no field renaming to arbitrary diagnostic key-value bags. Preserve fields, order where semantic, schema version and binary/JSON encoding rules. The evidence envelope and provenance records are **additive**, not invasive mutations of that source value.

- For provider sends, archive the **actual serialized request bytes** after policy/format projection, not a re-created JSON object that might reorder messages or silently omit a model parameter. Record request schema, route/model/endpoint policy, content hash, exact byte length and dispatch attempt identity. Secrets such as API tokens and auth headers are never archived. Byte identity is the hash at the last serialization boundary, checked before send. `dispatched` means the app attempted a send; it does not prove the provider received or charged it.
- A task admitted under build B may still be in flight under B+1. Keep the captured packet parseable and never recompile it with a newer compiler to send different text under the old attempt id; retention must not delete raw bytes still required for that recovery.
- For in-memory Zod objects, persist validated canonical serializable values with a **versioned lossless codec** for JSON-safe type semantics. Define explicit handling for Date/BigInt, undefined vs absent, byte buffers and ordered map/list; do not pretend vanilla JSON stringify always preserves runtime meaning. Store an independent `schemaRef`/reader version and test archival round trips. An upcaster is only a read adapter: it verifies the original hash, decodes the pinned schema and may project a current read DTO. It never re-runs effects, dice, prompts or providers; a missing old codec is `legacy-codec-unavailable`, not today's schema; a semantic change is described, not silently rewritten; decoder errors do not echo private JSON to Support or telemetry.
- For mutable campaign state, use **before/after typed projections and field-level transition evidence** at authoritative commits, not full 200-KB state copies after every clock tick. The saved transition should contain original intended effect, actual admitted effect, changed keys, prior/new values where permitted and applied rule version. Stable item/character IDs remain in the original game schema.
- For encrypted or redacted fields, store a **protected artifact** or a typed omission marker, not a blank value that implies the user submitted nothing. A ciphertext cannot be used as a directly readable support projection.
- Content-addressing can deduplicate identical immutable blocks across turns, but **sharing bytes must never share authorization**. Artifacts require subject-level access/reference ownership; a guessed hash must not grant content access.

## 5. Every node must carry an explanation of “where did this come from?”

For meaningful field/source assembly, record separate structured `EvidenceDerivationV1`:

~~~ts
type EvidenceDerivationV1 = Readonly<{
  targetEvidenceId: UUID;
  targetPath: string;  // JSON Pointer into typed artifact, e.g. /context/profile/tone
  source: {
    kind: 'sql-record' | 'canonical-cas' | 'prompt-registry'
      | 'code-constant' | 'player-config' | 'experiment-assignment'
      | 'validator-result' | 'model-visible-output' | 'derived';
    logicalId: string;
    revision: string;
    artifactId: UUID | null;
    sourcePath: string | null;
    originBuildId: string | null; // code/static content provenance
  };
  transform: {
    ruleId: string;
    ruleVersion: string;
    transformBuildId: string;
    reasonCode: string;
    parametersArtifactId: UUID | null;
  };
  decision: 'used' | 'selected' | 'fetched' | 'pruned' | 'rejected' | 'not-applicable';
  reason: string | null; // bounded, closed vocabulary + safe human summary
}>;
~~~

Three kinds of statement stay distinct: a **recorded observation**, a **validated derivation** and a **hypothesis**. A dashboard must not put a fake confidence number on a recorded fact, and a hypothesis must not be rendered as a receipt. Prompt text that lives in code is not copied into a second prompt registry; provenance names the compiler build. Effective configuration is what this turn used, an edit history is not that configuration, and experiment assignment is future-only until a product experiment exists.

This record is the crucial difference between **“prompt text retained”** and **“we can explain exactly how the prompt existed.”** A nested field can have more than one provenance parent (e.g. default config overridden by a player setting). A source with no stable revision is **not proven reproducible** and must be labelled as such.

Record **ineligible** and **not-selected** items only where the selector actually considered them and bounded candidate metadata exists. Do not fabricate negative evidence for every possible document in the universe: "not selected" is not provable for a source nobody listed. For each required source, capture its inclusion/exclusion decision.

## 6. Data-capture checkpoint matrix

| Boundary | Capture before/after | Atomicity | Durable source |
| --- | --- | --- | --- |
| HTTP command acceptance | user intent digest, actor/offer/revision, admitted command ID; separate request trace | Acceptance outcome inside game transaction, request timing telemetry best-effort | `campaign_command` / `story_resolution` + compact evidence |
| Mechanical admission and settlement | selected plan + rules/entropy/time input; actual receipt, changed mechanics, event IDs, holds | **same SQL commit** as effects; do not add provider I/O to story lock | `game_action_execution` / `game_action_receipt` / `game_activity_event` / `game_roll` plus transition provenance |
| Time/interrupt | chosen boundary, pace/revision, required-item holder and controlled obligation, interrupt cause | same transaction as state change | existing game/action/world events + typed delta |
| Task/context capture | exact G, frozen actor/world/story/scene/root/config/selection; eligible source hashes | short authoritative SQL stage; immutable CAS materialized after lock | `generation`/`storyteller_context_capture` + provenance |
| Context assembly | each source selected/loaded/omitted/final-included, prompt blocks and reasons | protected artifact prepared **before** potential provider dispatch | immutable evidence artifact + structured derivation graph |
| Provider dispatch | **actual** packet bytes, model/output schema, route, attempt and budget ceiling | attempt/intention and packet reference durable before send; dispatch status separately settled | `storyteller_attempt`/`dispatch_review` and protected packet artifact |
| Model/tool round | externally visible request/output, tool call/observation, tokens/latency reported, error/unknown | separate committed lifecycle receipts; never treat uncertain as free repeat | `storyteller_memory_exploration`/`attempt` + new evidence artifacts |
| Output validation | exact candidate, diagnostics, acceptance/rejection and schema versions | persist outcome before publication; never fabricate success | `generation.output`/repair diagnostics + validation report |
| Publication | source fence and plan/document validation outcome, new passage/offer/root, stale refusal | **same SQL commit** as published source and story revision | `storyteller_publication` / `story_passage` / `story_document_commit` |
| Admin/private evidence access | actor, purpose, resource, fields disclosed, result, approval/expiry | secure durable audit before disclosure, no generic response-body dump | `admin_audit_event` or governed evidence-access record |

For **production paid dispatch**, the complete exact provider request and the identity/metadata needed to explain it should be durable **before** transmitting it. If protected artifact storage is unavailable, fail/hold new paid dispatch (not an already committed mechanical outcome) rather than perform an untraceable spend. The model request can still fail after dispatch, leaving a truthful uncertain status.

For **ordinary gameplay**, losing a best-effort OpenTelemetry exporter must not change business behavior. Keep the critical compact evidence in the owning SQL transaction; never introduce a remote telemetry RPC inside a story `FOR UPDATE` lock. CAS must be staged outside the lock, content-verified and referred to atomically when promoting/publishing.

## 7. Read and reconstruction

**Reconstruction request:** `reconstruct({storyId,asOf:passageId|eventSequence|operationId, mode:'published'|'mechanical'|'ai-execution',viewerPurpose})` is a **read-only, source-validated service**. It resolves graph, typed artifacts, historically pinned versions, missing/retained flags and access control, yielding a human-display projection rather than handing raw tables to React.

Reconstruction output must show:
- `coverage`: complete / partial / cannot-replay, specific missing node and why.
- `authority`: committed game facts vs candidate/projection vs model output vs derived presentation.
- `asOf`: exact committed frontier and fictional time, not newest source mixed into an older turn.
- `diff`: actual changed fields/events, links to before/after artifacts where retained.
- `evidence`: unique source IDs and schema/build revision; no “likely” inference disguised as source.

**Forbidden:** interpreting a log line as authority; re-running dice to fill missing receipts; using current profile `latest` to explain an older task; treating provider request hash as proof the provider was billed; exposing contents from a different story just because a CAS hash matches; letting a sampled trace make an otherwise complete operation appear to never exist. Hidden model chain-of-thought the API did not return cannot be reconstructed, and a later self-explanation is not that computation; the honest label is "recorded decision path and available evidence."

That cross-story refusal follows [Relationship semantics and current single-owner source](../admin/investigation-and-privacy.md#3-relationship-semantics-and-current-single-owner-source): normal story reads are owner-scoped, and a shared hash is not a shared owner. The viewer still has to pass [Authentication and sessions](../platform/identities-and-access.md#authentication-and-sessions), which checks membership on every snapshot read.

### Contract dependencies

| This claim | Relation | Governing claim | Why a change triggers review |
| --- | --- | --- | --- |
| 7. Read and reconstruction | constrained-by | [Relationship semantics and current single-owner source](../admin/investigation-and-privacy.md#3-relationship-semantics-and-current-single-owner-source) | If owner scope is replaced by content-hash equality, reconstruction could show another story's artifact when the bytes match, which this section forbids |
| 7. Read and reconstruction | constrained-by | [Authentication and sessions](../platform/identities-and-access.md#authentication-and-sessions) | If a reconstruction read no longer checks membership, this service could return another viewer's story while still looking source-validated |

## Folded invariants from the 2026-11 essays

**Proposed, not landed.** These clauses formerly lived only in the essay folder and now sit in the section they govern:

| Invariant | Now stated in |
| --- | --- |
| Recorded observation vs validated derivation vs hypothesis; code-resident prompt text; effective configuration; future-only experiment assignment; unlisted sources are not provably "not selected" | [5. Derivation](#5-every-node-must-carry-an-explanation-of-where-did-this-come-from) |
| Seek key `(storyId, storyTransitionSeq)` and separate time axes | [2. Required stable IDs](#required-stable-ids) |
| Upcaster as read adapter; build B+1 in-flight packets; request byte identity; `dispatched` is not proof of receipt or charge | [4. ArtifactRefV1](#4-artifactrefv1-byte-precise-typed-inputoutput) |
| Hidden chain-of-thought is not reconstructable | [7. Read and reconstruction](#7-read-and-reconstruction) |

## 8. Open technical decisions before execution

- Physical schema placement: reuse some existing rows vs additive `evidence_*` tables. Maintain one owner and avoid pointless double ledgers.
- Stable codec/upcaster versioning for current Zod task/input/output/compiled OpenRouter packets, with binary safety.
- Minimal consistent state delta and checkpoint data; which transitions currently overwrite facts without recording prior values?
- How to stage immutable protected evidence CAS without remote calls under a story lock; transactional references and orphan cleanup.
- How to govern recoverability of raw provider text, tenant erasure and access without making a POC into a compliance mirage.
- What exact DB indexes/cardinality will satisfy common forensic lookups at thousands of stories?
- Required capture budget and overload behavior by event class, proven in a source-grounded load experiment.

**Exit gate:** an injected failure between every capture stage must leave no false published story, no unaccounted provider attempt, no duplicate game effect and an explicit evidence-coverage state. Do not claim **complete retrospective fidelity** until that exact negative matrix is tested against disposable SQL/CAS/Temporal.
