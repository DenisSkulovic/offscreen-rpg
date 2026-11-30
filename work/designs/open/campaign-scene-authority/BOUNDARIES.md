# Cross-Design contract offer | D04 to D02 and D05

**Standing:** Proposed concrete interface, not an accepted shared contract. D02/D05/D06 remain backlog launch stubs at refreshed main `47fed995d1675d039b637aa99e9c4f26d63b614c`. D01 is an open, unratified storage design with a compatible logical revision contract; see below. No counterpart approval is inferred. Acknowledge or correct this interface in their respective dossiers and bind the exact revisions before D04 formal defense. No writes to their dossiers, no circular construction prerequisite, no global queue change.

## D02: one selected root and atomic adoption

D04 owns the only campaign publication selector. D02 owns root identity, membership, immutable revisions, private staging, provenance, access and preparation/validation of root changes. D01 owns representation and durable immutable revision reads. No second writable current-root head (including a cache, object-store manifest key, or D02 SQL selector); if D02 requires a current root, resolve D04's committed scene selector, or pass its exact root explicitly. D02 can own historical root metadata and independently managed reference-library heads; a later reference-library edit cannot mutate a campaign pin. The application DB is shared; package boundaries do not introduce distributed transactions. D04 does not import object-store internals or define document revision semantics.

Logical TypeScript specimen (types are semantic placeholders for D01/D02 negotiated codecs, not executable API):

```ts
type Scope = { ownerId: AccountId; campaignId: UUID; operationId: UUID; missionId: UUID };
type ExactRoot = RootRef; // opaque immutable identity, revision/version, integrity digest
// D01 proposed RevisionRef = {documentId: UUIDv4; revisionId: lowercase SHA256; generation: positive safe integer}.
// generation is lineage depth, never unique revision identity.
// Identity cannot be a path, latest pointer, or model-supplied hash alone.
type Pins = { baseRoot: ExactRoot; authorizedSourceRoots: readonly RootRef[];
  profileRevision: RevisionRef; policyRevision: RevisionRef };
type PreparedAdoption = {
  scope: Scope; baseRoot: ExactRoot; resultRoot: ExactRoot;
  sealedStage: StageRef; acceptedChangeSet: ChangeSetRef;
  passage: RevisionRef; resultDigest: Sha256; preparedRef: PreparedRef;
};
interface LibraryPublicationPort {
  // Opening: prepare private initial root and exact pins, before admission.
  prepareOpening(scope: Scope, source: CapturedSource): Promise<OpeningPreparation>;
  // Admission: SQL-only authorization and identity checks, no object IO.
  verifyOpening(tx: Transaction, expected: { scope: Scope; source: CapturedSource },
    opening: OpeningPreparation): Promise<void>;
  // Outside SQL: read/validate bytes, cite membership, seal stage, add authority-authored passage.
  prepareAdoption(input: { scope: Scope; pins: Pins; sealedResult: ResultRef;
    resultDigest: Sha256; acceptedChangeSet: ChangeSetRef;
    sourceEvidence: readonly EvidenceRef[]; passage: ValidatedPassage }): Promise<PreparedAdoption>;
  // Inside caller tx: scope/identity, exact base, grants, stage seal and candidate checks;
  // persist admitted membership/revision metadata; never independently select live head.
  adoptPrepared(tx: Transaction, expected: { scope: Scope; pins: Pins;
    resultDigest: Sha256; sealedResult: ResultRef }, prepared: PreparedAdoption): Promise<{
    root: ExactRoot; passage: RevisionRef; adoptionReceipt: AdoptionRef }>;
}
```

`PreparedRef`, `StageRef`, `ResultRef`, `ChangeSetRef`, and `AdoptionRef` must be typed immutable or transaction-fenced identities, not trusted bearer capabilities. A private stage is writable only by its mission before seal; seal binds exact manifest/revision/digest and accepted change set, with no later edits or discard while eligible adoption or retention requires it. D02 should make preparation idempotent on scope + sealed result, with a stable candidate identity or a collision-refusing receipt. An empty change set is explicit; even then publication includes the server-authored passage and a complete root. Authority accepts no loose object hashes or arbitrary paths as changes. Stage remains private until adopted. Verify the exact selected membership, roles, permitted paths, source grants, base revisions, immutable byte availability and no conflict with the authority-owned passage. Changing a document cannot retroactively edit an earlier passage. Source evidence must be from pinned permitted roots; a private possibility is not objective fact. D02 defines typed roles and private/player-safe projection, not a generic mechanical effect channel.

Atomicity: D02 adoption and D04 scene/head/receipt commit use the same existing managed `Transaction`. D02 may write candidate metadata before scene insertion within that transaction; rollback removes any logical adoption. No network inside it. Prior verification alone is insufficient if mutable grants/stage can change: lock or compare-and-set the authoritative SQL records during adoption, using agreed lock order. If those records are not SQL-accessible, choose a transaction-fenced immutable authorization grant with explicit revocation semantics consistent with product/identity canon; do not treat a signed assertion or timestamp as irrevocable authorization by default. If D02 cannot provide this, revise the architecture before acceptance. Bytes staged outside the transaction are protected against deletion/overwrite for all in-flight and historically selected references. E1 has no destructive garbage collection; private unselected candidates remain invisible and are not counted as published. Define retention owner and storage integrity proof with D01. No expectation of distributed object-storage/SQL 2PC.

Opening preparation occurs only after D04 reserves the candidate scope following an exact owner/key replay miss. D02 must preserve exact captured source and scope, and the SQL-only check must reject mismatched candidate or revoked grant. An opening candidate that loses admission is never authorized for mission dispatch. A stored passage uses the reserved scene UUID as its stable document identity within the authorized D01 namespace; D02 binds the passage role and chooses its exact encoding. It must not infer visibility from possession of a revision hash.

**Required joint decisions:** D02 confirms root/ref and membership representation, opening pin resolution, visibility, stage seal and grant recheck authority, exact SQL-only adoption semantics, retention and lock ordering. D04 retains one selector and one public receipt. No independent current-root mutation. If no agreement, only nondependent pure discovery may proceed; do not promote or dispatch the publication portion.

## D05: captured mission and complete terminal proposal

D04 supplies immutable domain purpose and fence, not a full prompt or provider request. D05 compiles the bounded context and tool registry using D02, calls Agent Core/inference according to D03 and D06, persists private output and returns a terminal result. No D05 function writes scene/head or generates an authoritative ID. Mission may not silently change captured inputs to bypass staleness. D05 can discover knowledge within pins; D04 validates references before publication. D05 chooses exact context and model step bounds, not D04.

```ts
type NarrativeMissionV1 = { version: 'narrative.mission.v1'; scope: Scope;
  reservedSceneId: UUID; profile: 'narrative.v1'; pins: Pins;
  purpose: { kind: 'opening'; premise: CapturedPremise } |
    { kind: 'decision'; baseSequence: number; baseSceneId: UUID;
      baseOfferId: UUID; selectedChoice: CapturedIntent; passage: RevisionRef };
  inputDigest: Sha256 };
type SceneProposalV1 = { version: 'narrative.scene-proposal.v1';
  scene: { title: string; paragraphs: readonly string[];
    prompt: string; choices: readonly { localKey: string; label: string;
      intent: string; description?: string }[] };
  changes: ChangeSetRef; evidence: readonly EvidenceRef[] };
type SealedMissionResultV1 = { missionId: UUID; operationId: UUID;
  inputDigest: Sha256; resultDigest: Sha256; sealedStage: StageRef;
  result: ResultRef; disposition: 'complete' };
```

The result envelope is produced by trusted mission custody, not model-authored scope/digest fields. Proposal is strict complete schema; no partial stream becomes canon, no nullable offer, no mechanical effects, time, hidden free action or arbitrary code. The explicit empty change set and evidence list are permitted; passage still publishes. Citation/role requirements for newly established canon and evidence limits must be agreed with D02/D05; no unsupported claim of automated semantic truth. D04 enforces shape, supported profile, bound sizes, exact input/output and staging identities, current authorization, and adoption. D05 enforces creative instructions and quality and can refuse invalid output; server assigns offered ids. Model failure/invalid/refusal returns a separately typed execution outcome; never fake a complete scene. No generic agent implementation or provider choice here.

**Required joint decisions:** D05 confirms exact mission/result contract, canonical digest and saved-result custody, strict scene/choice semantics, typed change/evidence refs and size bounds. D06 supplies verifiable binding of operation to mission/result, active execution, delivery and eligibility; a mere workflow callback carrying JSON does not prove custody. D04 does not need D03 provider acceptance for offline fixture construction after architecture acceptance. Funded paths remain gated by actual D03 usage and D06 execution policies, not a flag sent by a model.

## D01 reconciliation and cross-Design handoff (2026-11-29)

Refreshed [`main`](https://github.com/DenisSkulovic/offscreen-rpg/commit/47fed995d1675d039b637aa99e9c4f26d63b614c): [D01 ARCHITECTURE](../../archive/document-versioning-foundation/ARCHITECTURE.md) §§1–4 and README describe exact `RevisionRef`, no mutable head, namespace isolation, immutable snapshots/anchor deltas and no GC. D04 consumes the logical tuple only; no physical keys, compression, patch chain traversal or raw blob grants. D02 must preserve physical anchor reachability as part of D01 retention, as well as the selected logical revisions. A new root need not duplicate every document; root membership representation and bounded scaling remain D02's decision. This is candidate compatibility, not ratification or native storage proof. D01 representation changes that preserve logical identity do not require D04 redesign.

At this checkpoint D04 has a concrete contract offer, not signed-off interfaces. The next owner-selected D02 investigation should answer: (1) exact root and historical membership representation, (2) private preparation/seal/revision and grant predicates, including opening candidate identity, (3) SQL-only same-transaction adoption and lock order, (4) durable retention including physical anchors and (5) exact passage encoding and visibility. D05 should answer: (1) captured mission and canonical input/result digest, (2) saved complete result/proposal and scope identity, (3) allowed changes/evidence and bounded output and (4) stable local choice keys and creative semantics. D06 must eventually provide exact settlement/eligibility verification, not author scene or root. D04 can accept a specified host-independent custody port whose producer is implemented later; actual consumer selection and native qualification stay dependency-gated. Record accepted counterparts by exact SHA and reconcile any contradictions here. Do not treat the backlog stubs as agreement or start another Design without owner selection.

## Other dependencies and lane ownership

| Owner | Interface obligation | What D04 must not do |
| --- | --- | --- |
| D01 Document Versioning | Exact revision identity, integrity, historical immutable read and retention | Define a second store or revision algorithm |
| D02 Library/Workbench | Shared SQL adoption, rooted source/role visibility, private seal and change validation | Own membership, paths, Workbench grants or source import |
| D03 Inference | Guarded attempts, settlement/uncertain-send semantics | Call providers or infer financial eligibility |
| D05 Storyteller | Exact capture and sealed complete proposal; creative policy | Implement prompts, tool execution or agent loops |
| D06 Durable Story Execution | Stable outbox operation, exact durable mission identity, private invocation/settlement and repeat delivery reconciliation | Author Temporal workflow or generic retries, permit uncertain paid resend |
| D07 Playable Integration | Session-derived principal, versioned command/status/history transport, reader compatibility and route isolation | Rewrite API/Next foundation or UI; expose domain SQL to client |

An accepted interface permits independent fixture construction and domain proofs; actual integration requires the real boundary rather than mock stand-ins. Any change affecting authority, identity, adoption or exposure returns to the owning Designs for reconciliation, not an executor improvisation. Native Worker/DER/host gates are on D06/D07 paths; not a requirement to prove model calls before D04 domain qualification.
