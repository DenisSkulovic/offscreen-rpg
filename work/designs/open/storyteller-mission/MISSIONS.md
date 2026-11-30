# Storyteller E1 | mission preparation and private proposal

**Standing:** proposed component contract checkpoint, not a frozen shared ABI, implementation packet or real Core registration. Baseline `87f104402c991c915605f234c37bd6407fc0a262`; [embodiment](EMBODIMENT.md), [seams](BOUNDARIES.md). Adopt the exact D02 [selected contract](../../../../packages/domain/library/CONTRACT.md) and [schema](../../../../packages/domain/library/SCHEMA.md) as upstream semantics. D04's [mission offer](../campaign-scene-authority/BOUNDARIES.md#d05-captured-mission-and-complete-terminal-proposal) is still proposed. No counterpart approval inferred.

## 1. Component result and boundary

D05 E1 should yield two small independently callable transformations: prepare a narrative mission from trusted captured inputs and interpret a candidate response against that prepared mission and trusted execution observations. Do not build an `executeStoryteller` loop, simulated production runtime, generic agent registry, context store, tool dispatcher or receipt store to bridge missing dependencies. Tests call preparation, supply explicit scripted candidate/observations and call interpretation. [COMPONENT](COMPONENT.md) specifies the proposed physical API, exact local projections and commitment encoding; interpretation re-prepares original inputs and verifies exact preparation commitment, rather than trusting an edited prepared description. Future Core executes the actual recipe; future D06 composes the services and owns durable delivery. A component result is never itself an eligible domain result.

```mermaid
flowchart TD
    C[Captured admitted mission] --> P[Prepare narrative mission]
    A[Exact release and profile] --> P
    K[Trusted authorized projections] --> P
    G[Granted capability descriptors] --> P
    P --> M[Prepared description and private manifest]
    M -. future Core execution .-> R[Candidate terminal object]
    E[Trusted consultation / active artifact observations] --> V[Interpret candidate]
    M --> V
    R --> V
    V -->|complete candidate| B[Validated private body and selection intent]
    V -->|refused| X[Named non-success]
    B -. future custody and seal .-> D[D06 / D02 / D04]
```

Only two purposes in E1:

| Purpose | Mandatory narrative input | Task guidance specimen |
| --- | --- | --- |
| Opening | Admitted premise (verbatim prompt or exact authorized prepared-start projection), resolved orientation and creative direction | Establish a concrete initial situation consistent with the admitted premise. Do not treat unadmitted player claims as already established canon. Make the perspective and immediately available intentions intelligible. |
| Continuation | Exact prior committed passage, admitted selected intention, its scene/offer identity, captured view and effective direction | Continue from that publication boundary. Honor the selected intention and existing facts; an intent is not guaranteed success. Establish the next situation and genuinely available intentions without replaying or choosing a different player action. |

Same profession constitution and proposal meaning; separate purpose instructions and validation of required context. Opening is not continuation with an empty previous passage. Continuation does not accept a replacement arbitrary player prompt. No independent scene ID or authoritative decision choice is generated here.

## 2. Trusted capture and prepared description

The following names describe the candidate D05 component boundary, not already-exported TypeScript. Reuse accepted owner types when they land; do not make lookalike DTOs a second canonical contract. Fixture representations remain private test data. Full shared ABI and versioned codec must be agreed before real integration.

```ts
// Semantic specimen, not executable API.
type NarrativeCapture = {
  scope: MissionScope; // D02 exact owner/campaign/operation/mission tuple
  reservedSceneId: UUID;
  view: KnowledgeView; // D02 exact story root + attachment set
  grants: CapturedGrantVector; // exact current grant IDs/epochs; never model data
  profileRef: ScopedRevision;
  policyRef: ScopedRevision; // captured invention settings revision
  inventionPolicy: CapturedInventionPolicy; // mandatory P in COMPONENT §2
  definition: ProfessionReleaseRef;
  purpose: OpeningCapture | AdmittedChoiceCapture;
  inputDigest: Sha256; // authority-issued exact commitment, not made by model
};
// private counterpart values, no provider/storage/SQL imports in the eventual pure surface
prepare(capture, resolvedContent, permittedProjections, eligibleCapabilities)
  -> PreparedNarrative | PreparationRefusal
interpret(originalPrepareInput, preparedCommitment, terminalDelivery, trustedObservations)
  -> ValidatedNarrativeBody | ProposalRefusal
```

D04 capture holds the authoritative operation and purpose; D06 verifies its binding, including exact input commitment. D05 cannot derive the grant vector from the source selection, refresh it, invent a profile revision or accept IDs in candidate text. Validate exact scope/view/pin and provenance consistency of every supplied material projection. Trusted input does not imply that it is still authorized at disclosure: actual pre-send reauthorization and current grant checks remain required at D06/domain boundaries. A pure component cannot certify a live grant. Never emit sensitive scope/epoch/physical storage identities to the model. The prepared description holds separate model-visible blocks and a private manifest of exact identities/aliases and ranges. It contains no executable server handle, credential, provider route or financial grant.

The component may return a deterministic versioned preparation commitment over its explicit validated tuple (release identities, input digest, exact block bytes/order, capability selection and private projection/alias mapping). This is not a replacement for D04 admission digest or D06 custody. Use the explicit local tuple order, byte caps and digest specimen in [COMPONENT](COMPONENT.md); no generic JSON-object hashing, locale sorting, implicit newline, default normalization or malformed Unicode replacement. A stale input is refused, not repaired by recapturing a different head. The future runtime verifies the exact approved recipe and payload; preparation does not imply route eligibility.

## 3. Initial orientation: story policy, not context engine

Use a deterministic ordered initial pack; no history dump, embedding index or LLM summarizer. Keep data separate from trusted authored instructions. Labels alone are not authorization. Do not rely on prompt hierarchy to implement a permission check.

| Order | Block | Mandatory rule |
| --- | --- | --- |
| 1 | Profession constitution + selected purpose guidance + static craft skill content | Exact release, fixed ordered assets |
| 2 | Applicable capability guidance | Only for selected eligible capability, exact descriptor revision, supplied by owner |
| 3 | Captured invention policy, then resolved creative direction | Mandatory typed five-domain policy with exact pinned provenance in private P; stable visible policy before taste. Prose cannot widen permission. |
| 4 | Purpose and situation | Verbatim opening intent or exact prior passage and admitted choice, supported orientation |
| 5 | Optional contextual sources | Exact permitted source projections, selected under a finite policy budget |

Mandatory values cannot be silently truncated. If the selected component limit is exceeded, refuse preparation. Optional context is considered in explicit trusted relevance order supplied by campaign-specific policy: current orientation/cues, controlling facts, then history texture. No model or search hit can confer eligibility. Use complete bounded projections supplied by the trusted adapter, retain exact source and range, and skip optional projections that do not fit; never cut a required controlling fact. Duplicate identical source/range may be included once; conflicting bytes or trusted semantic labels for the same exact projection refuse. Distinct current and historical material keep explicit labels. D05 selects narrative relevance; generic runtime owns future rolling context, message compaction, tool-result tail, accounting and transport framing. Model-specific token checks and wire bounds remain inference/host obligations.

Proposed component ceilings (not final provider capacities; exact framing in COMPONENT): 32 KiB UTF-8 total serialized model-visible initial pack including its framing, 8 KiB for reviewed guidance, at most eight supplied projections of <= 2 KiB each, required or optional, 16 KiB for verbatim premise, and mandatory continuation content fitting the total without loss. Preserve mandatory content first; no artificial promise that every D04-size passage can fit. A stricter accepted integrated cap may require a smaller narrative profile or an explicitly designed projection; do not truncate input and call it exact. Representative opening, continuation and large multilingual framing were measured in COMPONENT; extend to full component proof before acceptance. D03's existing 32 KiB wire cap includes different framing, and its 1024 generated-token limit is not established by this component. No cache-hit claim.

### Accessible, consulted, selected, committed

- Accessible means the captured view and current rights permit the exact source, not that it was retrieved.
- Consulted means trusted composition actually obtained a bounded projection under the exact captured scope and can bind its returned bytes/range. A preloaded permitted projection is a real consultation, not a fictional tool call. A search result remains a lead.
- Selected for context means a particular bounded projection is deliberately presented. E1 evidence referenced by the candidate must be from bytes actually presented to the model (initial pack or verified delivered result), not simply read by a host.
- Committed means D04 admitted the scene and D02 adoption. Neither consultation nor selection commits a fact.

A future D06 disclosure gate verifies exact current rights and transfer policy for the whole outgoing packet, including retained earlier results. Revocation after disclosure cannot recall bytes; D05 must not imply otherwise. The component fixture validates exact binding and inclusion but cannot prove actual provider disclosure.

## 4. Capability composition

Select a fixed purpose-specific eligible set by intersection of the recipe's declared capability needs and the trusted eligible descriptors. A profile, model, premise or asset cannot add tools. Both E1 purposes have only optional capabilities (zero valid); a future recipe with an actual mandatory capability must refuse if absent. Optional absent capabilities are omitted. Fixed logical ID allowlist and descriptor projection are in COMPONENT. The component permits the two purposes to use discovery/read and private prepare/revise/discard when separately granted. This is a logical recipe family, not a claim that D03 already permits those calls. No publication, seal, privileged recovery, direct origin, arbitrary filesystem, general execution, funding or direct provider tools.

Domain integration owns model-facing operation names, request/result schema, semantic validation and guidance; generic Core owns runtime registry/dispatch and invocation protocol. D05 selects descriptors and may render short mission-local aliases for exact sources and active candidates. Alias mapping is private; only known typed alias entries and matching scope/view/version are accepted. Do not use alias allocation to grant access. D06/D02 enforce fresh authorization, stage fence, original invocation identity and exact-request binding. D05 requires later presented aliases to bind the exact preparation and selected descriptor ref; a stage with mutations or a selected candidate cannot contradict the selected Workbench capabilities. See COMPONENT §4; no terminal edit materialization is selected in this slice. No D05 `mutate` or `read` implementation in the isolated component. Test fixtures can provide observations; they do not execute or impersonate authorized domain calls. A model's own assertion that it read a page or created an artifact has no evidence standing.

## 5. Terminal proposal and output policy

Use a strict narrative-only model-facing object with complete scene and offered intentions, plus explicit lists of evidence aliases and selected active candidate aliases. No owner, mission, operation, reserved scene, hash, global choice ID, receipt, arbitrary effect, path or raw storage fields in model output. A complete empty selection is valid; missing selection is invalid. No automatic selection of every Workbench artifact. Proposed model projection (names subject to D04 shared schema agreement):

```ts
type WriterCandidateV1 = {
  scene: { title: string; paragraphs: readonly string[]; prompt: string;
    choices: readonly { localKey: string; label: string; intent: string;
      description?: string }[] };
  evidence: readonly { alias: string; relation: EvidenceRelation }[];
  selectedCandidates: readonly string[];
};
```

This is not the D04 terminal envelope. D05 validates and maps the object to a private typed body with exact candidate/evidence selections, using trusted observations. The eventual shared domain schema must be singly owned (or a strictly tested projection) and used by D04 too; no independent definition of canonical scene validity. The D02 seal binds the validated body and selection, then D06 constructs the final envelope; D05 never mints a seal or asserts eligibility.

Candidate component bounds (narrower than D04's provisional fixture/storage maxima, to verify with representative specimens): title <= 160 Unicode scalar values and <= 200 UTF-8 bytes (D02 passage cap); 1–12 nonblank paragraphs each <= 2 KiB UTF-8 and <= 12 KiB combined; nonblank prompt <= 500 scalars; 1–6 choices with nonblank label <= 120 scalars, intent <= 500 scalars, optional description <= 500 scalars; local key matches `^[a-z][a-z0-9_-]{0,31}$` and is unique; max eight evidence selections and four artifact selections; whole candidate <= 20 KiB UTF-8 with framing. Treat malformed Unicode, unknown keys, duplicate local keys, unknown/duplicate aliases and unrecognized relation as refusals. Compare choice labels and intents independently for exact duplicate after trim, whitespace collapse and locale-independent lowercase; this is a coarse structural guard, not a semantic distinctness oracle. Preserve original valid text, no normalization of fiction. Require finite safe integer values for any trusted coordinates. Reject over-limit response whole; no silent paragraph truncation or coercion. Exact local canonical encoding is offered in COMPONENT; full schema/encoding proof remains to be implemented; component sizes neither license paid output nor supersede upstream stricter caps.

Interpretation checks:

1. Require successful candidate delivery input, exact prepared identity, matching trusted terminal deliveryId on delivery and observations, and trusted scope; non-success or unknown custody cannot be converted into a candidate. At this component boundary a success status is only a fixture/runtime observation, never financial evidence.
2. Validate complete strict response against the selected recipe; reject unsupported mechanics/effects and all extra fields. Prose may still contain incorrect fiction; do not claim structural checks detect every semantic violation.
3. Resolve evidence only through exact known presented consultation records from that delivery, after global initial/late consultation uniqueness and metadata consistency checks and applicable D02 relation/role constraints. A private possibility cannot support settled fact, an attributed report is not proof of its asserted claim, and a reserved-scene development is a separate typed provenance tag, not a pre-existing source. No source receipt fabricated from a mere alias.
4. Resolve selected candidate aliases only against an exact active open-stage observation with no pending mutation, same scope/view/stage, matching current fence and exact active artifact version. Scratch, discarded, superseded or foreign candidates refuse; a reference candidate or unsupported target role cannot be selected. Every selected artifact’s non-scene provenance E tuple must appear exactly in the selected evidence; reserved-scene development must bind the exact reserved scene. If the evidence cap cannot cover it, refuse the selection. D02 independently verifies provenance and selected identity at seal. For empty selection still require the admitted stage snapshot in real integration; the future D02 seal independently verifies current authority.
5. Return private validated body and selected exact refs, never a scene/global offer ID, grant, seal, publication or committed knowledge. Preserve body bytes/digest ordering for D06; no circular digest or model-authored custody fields.

Local refusal codes and validation order are in COMPONENT §4; public/error mapping remains D04/D06-owned. Expose sanitized categories, not private prompt/tool content. No repair call, alternate route, retry or automatic empty-scene fallback in D05. Any retry/hold or terminal transition belongs to the actual execution/admission owner.

## 6. Shared integration offer and proof obligations

Follow D02's accepted exact view, active-stage and evidence semantics rather than D04's older root-list placeholder. D04 and D06 must agree the actual capture and body/result codecs, known settlement/eligibility, reserved scene and publication identity. Proposed order: validated private body -> durable exact body reference/commitment -> D02 seal of that body and selected exact evidence/artifacts -> final result commitment -> prepared adoption -> D04 scene/root transaction. D06 owns storage and delivery of the body and consultation observations; D02 checks actual state and seal; D04 revalidates the domain result and adopts. No read I/O inside SQL publication locks and no circular seal/result digest. D05's transformations need neither a database nor a new durable log.

| Component discriminator | Expected observation |
| --- | --- |
| Opening vs continuation | Same profession, distinct purpose; missing or cross-purpose required material refuses |
| Stable release and exact prepared pack | Same exact bytes/order; changed pin or mandatory overflow refuses; optional projection omitted without mislabelling |
| Capability intersection | Hostile content cannot add tools; absence of optional tool is valid; malformed or duplicate descriptor refuses |
| Strict output | Full scene with explicit empty selection accepted as candidate; missing/extra/mechanical fields, duplicate choices or over-limit content refuse |
| Consultation evidence | Presented exact source succeeds; guessed, foreign, merely accessible or wrong-role evidence refuses |
| Artifact selection | Exact active eligible candidate succeeds; scratch, superseded, foreign, pending or stale selection refuses |
| Failure | No success body on failed/denied/uncertain observation; no publication side effect in any component test |

Do not add a scripted loop to make these tests resemble real gameplay. Use fixed inputs, observed counterpart values and terminal candidates to prove deterministic component semantics. Actual domain adapter, generic loop, durable invocation identity, provider transfer, spending, result custody and publication each require their own real proof. The local physical/encoding proposal and representative design specimen are in COMPONENT. Full import/closure validation, full implementation tests and independent proof/defense remain next. No native or paid operations run or commissioned here.
