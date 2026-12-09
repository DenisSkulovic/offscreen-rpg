# SPG-D01 | Independent design review | Committee pass 01

**Verdict: REVISE AND RE-DEFEND**

| Binding | Value |
| --- | --- |
| Repository | `DenisSkulovic/offscreen-rpg` |
| Integration branch | `main` |
| Verified integration baseline | `c359f5b92010e4893e3f38dfdd6b3d80ea34ffd1` |
| Design branch | `design/story-play-generation-step` |
| Reviewed candidate | `43fb5d2a01092b22f7fdcca313cc1ba85cc85208` |
| Dossier | `work/designs/open/story-play-generation-step/README.md` |
| Dossier blob | `51e845b7d950e0d793345af504b020d07abf3e89` |
| Date | 2026-12-09 |
| Review scope | Focused evolutionary design; no ratification or construction authority |

## 1. Review basis and evidence limits

Read current integration-branch `AGENTS.md`, `CHATGPT.md`, `.agents/rules/review-policy.md`, `.agents/rules/target-driven-renewal.md` (including independent design committee procedure), and `.agents/references/planner-investigation-standard.md`. Verified that `main` equals the supplied baseline and the named design branch equals the candidate. Candidate is four commits ahead, zero behind, and changes only the dossier and a session entry. Source evidence below is at the baseline unless another revision is named. The dossier is reviewed at the exact candidate. TEMPORAL-OPS-01 is independently inspected at its own current candidate, not treated as landed source.

This is source and design inspection, not implementation qualification. No tests, builds, live requests, paid experiments, repository mutations, merges or commissions were performed. Existing test source establishes the available witnesses and their intent, not a new PASS. GitHub code search returned no matches even for known symbols; direct file inspection established the known production and fixture consumers, but an exhaustive whole-tree reference census could not be established through that search. That census remains an explicit pre-retirement obligation, not a claim that no other consumer exists. No local worktree was available. These limitations do not prevent identifying the concrete design defects below.

## 2. Requirements assessment

Independent requirement basis:

- `packages/domain/story-play/REQUIREMENTS.md`, Execution modes, Writing execution, Recovery and erasure requirements: fixed execution mode per story, genuine admission/dispatch/settlement in both modes, isolated lanes, no substitution, exact executor, captured inputs/configuration, one authorized physical send, settled expense and result custody, cancellation stops fresh work while allowing incurred expense to settle, fresh physical try only after proven unsent and released predecessor, conservative recovery and erasure safety.
- `work/designs/open/durable-agent-execution/E2-CANDIDATE.md` §7.1, §7.2 and §7.4: input custody, T1, T2, post-ack permit, guarded native invocation, optional result storage followed by atomic B, authoritative recovery, late authenticated settlement without resurrection of a finished workflow, cancellation and bounded draining. These are retained architectural requirements, not discretionary lane behavior.
- `packages/ai/models/CONTRACT.md`: guarded native invocation, native text/object/tool capabilities and complete response messages, no retry after possible dispatch, monotonic generation cutoff and settlement margin, bounded cleanup, quantity/cost uncertainty and exact continuation semantics. The existing financial-port implementation is not itself a required capability.
- `docs/technical/platform/inference.md:13-19,24,45-53,59-61`: wire identity, no retries, route/provider/privacy constraints, conservative supplier evidence and separate qualification boundaries.
- `docs/technical/platform/spending-and-entitlements.md:21-31,50,56,61-64` and `packages/commerce/usage/REQUIREMENTS.md:30-45,53-58,99-106,136`: Usage remains the sole financial/physical-attempt authority; single-use dispatch permission bound to exact durable reservation and wire; no release after dispatch commitment; late valid observations may settle; unknown is not zero; monetary settlement, metering, incident status and publication are distinct. The Usage requirements consolidation is a restatement of accepted intent; this review does not ratify a successor Usage architecture.

No product requirement, public API, Story Play persisted format, Agents turn contract, or Temporal Workflow identity change is needed for the evolution. Deadline and proof requirements must survive the move; native model result classification and financial authorization must not collapse into one outcome. Scripted and live evidence sources stay isolated, and neither synthetic nor offline qualification establishes real-provider billing truth. No new capability or provider qualification is commissioned.

**Requirements judgment:** substantially established. Correct I1's statement about the existing private `LaneVerdict`; close the operational implications in the findings. The proposed ownership split is compatible with the governing requirements.

## 3. Necessity assessment

Baseline `packages/ai/models/src/execution/execute-generation.ts:8-24,59-199,638-825` owns financial-port/result abstractions and the sequencing of reserve, authorization, release, send and settlement. `packages/domain/story-play/src/writing/steps/generate-step.ts:144-164,338-451,529-550,662-790` adapts its durable operations into those ports, reconstructs the native accepted result, maintains mutable override/acknowledgement state, and reinterprets the financial outcome. The approximately 927-line and 791-line files are current source sizes, not promised savings.

A narrower incumbent correction could distinguish acknowledged T2 refusal from denial, expose the exact native verdict, and improve outcome precedence. It is credible and lower-risk in immediate edit scope. It would still leave financial orchestration in Models and require Story Play to translate its own durable custody protocol into that abstraction. A more elaborate generic lane contract might remove the current override, but would preserve an unnecessary cross-package financial state protocol. No independent production requirement for such a reusable financial lane was established. The two known additional consumers are test fixtures whose protected Agents/native/Temporal proofs do not require preserving the lane abstraction itself.

The direct design therefore has a sound structural advantage: Story Play owns the actual durable sequence, Models owns native execution and supplier evidence, Usage owns money and permits. Do not confuse necessary transaction sequencing with accidental complexity. Preserve input and wire custody, the exact-byte permit fence, immutable bindings/digests, financial disposition distinctions, and the two different cleanup bounds. In particular, keep the separate wire-stability serialization and final wire comparison unless a later evidence-based change establishes their redundancy; one checks preparation stability, the other protects the physical send. No speculative digest consolidation or unrelated subsystem redesign is required here.

**Necessity judgment:** justified, subject to the successor being one direct mechanism rather than a relocated generic callback framework. Actual code reduction remains a built-result obligation.

## 4. Completeness findings

Five High findings block defense. The finding identifiers are stable for the correction and focused re-defense. A Low correction and transition notes follow. No Critical finding is established by this design review; the issues are credible design omissions or contract ambiguities, not a claim that a proposed implementation has already caused financial loss.

### SPG-H01 | HIGH | Authoritative result delivery is not established by the retained B contract

**Candidate:** I1, I7, transaction B and atomic replacement discussion.

**Evidence:** `packages/domain/story-play/src/writing/steps/reserve.ts:46-49` defines `StoredStep` as status/reason only. `settle.ts:93-100` adds financial disposition but neither stored result digest nor whether this invocation applied the terminal result. `settle.ts:169-218` observes Usage before deciding what to record; `:263-265` returns an existing non-dispatched step unchanged; `:270-309` only promotes the supplied result in the applicable compatible branch; `:312-313` reruns B once following commitUnknown. Thus a repeated B after a lost acknowledgement and a B encountering an independently existing terminal result can both return a terminal status without identifying the authoritative body. `generate-step.ts:736-771,775-790` currently interprets B and can return locally constructed output rather than the stored authoritative body. The design's proposed terminal recovery is directionally correct, but it does not close the distinction using the stated retained interface.

There is a second important interaction: `recover.ts:42-111` reads the newest durable try and any surviving result body; it does not itself assess a newly observed Usage conflict. `packages/domain/story-play/src/workflows/attempt.workflow.ts:73-119` catches generation exceptions, performs recovery and returns a recovered terminal body to the turn. Simply throwing into recovery whenever B encounters an already-terminal row can therefore return a body even when the new B disposition is held or otherwise incompatible. The old durable result and the new financial observation have separate meanings. Also, `reserve.ts:57-85,97-118` can return a pre-existing terminal row while recording a pre-T1 wire failure: a newly proposed wire failure must not be reported as if it replaced the existing outcome.

**Consequence:** wrong-body delivery or continuation despite an incompatible financial result; or the inverse, losing a legitimately committed result after an acknowledgement failure. The candidate must not rely on status/reason alone to prove body custody.

**Closure criteria:** specify a source-compatible contract by which the orchestrator establishes the exact authoritative result, including a same-input B replay after lost acknowledgement, a pre-existing different terminal body, erased content, and held/unresolved/refused financial results. Define when direct return is valid, when authoritative readback is needed, and when recovery must not yield accepted output. Preserve atomic B, existing persisted representation and Workflow-facing StepObservation; the review does not prescribe a particular implementation. A refusal or incompatible disposition cannot be converted into success by recovering an older body. Add focused real-custody witnesses for an existing different result, lost B ACK and incompatible settlement against an already-terminal row; retain erasure and recovery coverage. Include the pre-T1 existing-row case in the branch mapping.

### SPG-H02 | HIGH | The monotonic generation cutoff is not bound to the final physical-send fence

**Candidate:** I2 and I7, deadline ownership, cancellation and permit sequence.

**Evidence:** `execute-generation.ts:557-635,712-749,832-878` currently establishes the lane's monotonic cutoff, checks stages and performs bounded native cleanup. `generate-step.ts:333-336` derives the step deadline; `reserve.ts:180-181,276-298` and `binding.ts:117-145` constrain the durable quote/binding to the operation deadline. `authorize.ts:197-217` claims the permit after acknowledged T2. Usage `dispatch.ts:136-205,223-230,285-336` provides its separate one-use, signal-aware, expiring, exact-wire authorization. But `packages/ai/models/src/execution/transport.ts:123-135` awaits request serialization before `consume`, then invokes the sender synchronously. The baseline `generate-step.ts:466-468` passes the caller signal to permit consumption; the native deadline signal is not itself the same proof as a monotonic check at that final boundary.

The dossier specifies deadline checks before T1, after T1, after T2 and before invocation. None establishes that asynchronous serialization and a delayed timer callback cannot take the actual wire send past the generation cutoff. The Usage permit's own expiry is not necessarily the earlier generation cutoff incorporating the settlement margin. This is a credible inherited edge that the replacement must not leave unspecified. Separately, a durable deadline clamped by the reservation must not be extended by starting a new relative clock after T1 or replay.

**Consequence:** a physical POST can be initiated after the effective generation cutoff, despite a correct earlier admission check. A refused send after committed T2 must not then be treated as an ordinary released reservation.

**Closure criteria:** specify one effective absolute deadline and its monotonic execution cutoff, the relationship to the operation clamp and reserved settlement margin, and how the actual synchronous permit-consumption/send boundary enforces the same stop decision with caller-abort precedence. No extra clock reset, second permit, network attempt, or unsafe release. Preserve bounded native abort/cleanup and separate financial settlement lifetime. Require a deterministic witness with delayed serialization/timer execution crossing the cutoff, and cancellation at the boundary, asserting zero physical POSTs, no replacement permit, and correct durable disposition. Existing stage checks and fake-clock witnesses are reused; no repeat of unrelated SDK experiments.

### SPG-H03 | HIGH | Identity reconciliation and late callbacks lack a closed evidence lifecycle

**Candidate:** I3/I4 and I7, identity observation, qualification and interruption.

**Evidence:** `packages/ai/models/src/execution/transport.ts:143-169` captures the first configured nonempty header identity and queues the callback, including on an aborted response. `step-invoker.ts:109-132` separately reports only the first nonempty response-metadata identity via a queued callback. The incumbent `generate-step.ts:469-512` asynchronously records the first identity and tracks a conflicting pair; `:553-660` awaits the known early write and performs lookup. `execute-generation.ts:832-878` can return from its outer cleanup race before the native invocation/callback producer has finished. `packages/ai/models/src/execution/live-receipt.ts:270-353` uses a mutable builder: `withIdentity`, `withMetadata`, and `withUnresolved` replace classification; the builder by itself does not enforce a sticky conflict or irrevocable completion.

Moving the reconciliation owner into Models is appropriate. But the design does not sufficiently define the handoff from asynchronous identity observations to a final qualification result. A conflict observed while lookup is outstanding must not be overwritten by later qualified metadata. A callback after the native result/cleanup timeout must not mutate evidence already issued to Story Play or become a second competing final financial observation. A late first identity can still be useful as an uncertain observation, subject to the existing durable rules. The two source adapters currently have distinct filtering behavior: the metadata reporter suppresses every later metadata ID. State which identities constitute the protected observation contract, and ensure the actual reporter does not discard a conflict that the new contract requires it to recognize. Do not infer additional provider guarantees from offline witnesses.

**Consequence:** false qualification, inconsistent identity/receipt snapshots, or suppression of a useful late uncertain identity. A native failure or timeout does not establish zero expense or non-execution.

**Closure criteria:** define the lifecycle/ordering of identity collection, sticky conflict, early uncertain write, lookup, qualification, and immutable final handoff, including callbacks arriving after cleanup timeout or while lookup/settlement is in flight. Preserve the bounded conflict evidence pair, the early durable identity opportunity, no second send, and no late upgrade of an already emitted result. Resolve the first-header/first-stream reporter semantics against the required conflict contract. Require focused deterministic witnesses for header-versus-stream disagreement, conflict during outstanding lookup, timeout followed by late identity/callback, and repeated identical identity. Assert no qualified charge/output on conflicting evidence and no duplicate or competing final observation.

### SPG-H04 | HIGH | The qualified evidence handoff does not yet close receipt authentication and cancellation semantics

**Candidate:** I3/I4/I7, Models returns qualification and exchange-bound receipt while Story Play retains observation registration and Usage settlement.

**Evidence:** `live-receipt.ts:154-173,235-267,270-353` separates mutable receipt building and registration from immutable receipt snapshots and verification. `packages/domain/story-play/src/writing/steps/binding.ts:193-232` determines observation kind from qualified classification and registers runtime commitments on a builder, not an already-built receipt. `binding.ts:260-284,286-342` authenticates against the stored T1 binding and selects live or scripted evidence source. `settle.ts:187-198` hands the selected evidence source to Usage. The existing orchestrator registers early evidence at `generate-step.ts:469-499`, qualifies metadata at `:553-660`, maps the qualified measurements at `:617-630`, and registers final observation at `:662-735`. Returning an already-built receipt from Models while leaving registration in Story Play is insufficiently specified: a snapshot produced before registration does not carry the new commitment. Recreating or independently deriving receipt/evidence facts in two places would defeat authentication and the claimed simplification.

The cancellation distinction also needs exact scope. `packages/ai/models/src/execution/openrouter-generation.ts:282-314,340-347,453-509` bounds lookup and returns lookup-cancelled when its supplied signal is already aborted; a completed valid lookup can yield qualified evidence. `generate-step.ts:590-596` supplies the caller signal. Existing DUR §7.1/§7.4 and Usage settlement permit an incurred charge to settle even when native output is invalid, cancelled or too late. I4's prohibition on final charge from a timed-out invocation must be scoped to late unqualified callback promotion, not a blanket veto of independently qualified evidence already available to the authorized settlement. There is no requirement to invent a new unbounded lookup or to guarantee remote completion after cancellation.

**Consequence:** valid live evidence may fail authentication or be silently downgraded; conversely a mutable/unbound receipt may be accepted in a path that should remain uncertain. Cancellation could accidentally prevent legitimate settlement, or scripted evidence could be substituted for live evidence.

**Closure criteria:** specify the single authoritative source of identity, supplier qualification, monetary lexeme, measurements, and exchange-bound commitments; identify the registration and snapshot order for both early uncertain and final observation, with stored-binding checks intact. Models must not acquire Usage financial authority or an upward dependency on Story Play. Clarify handling of lookup cancellation/failure/unconfigured/contradictory results versus qualified evidence already obtained after output interruption; settle available authenticated evidence without treating it as output permission. Preserve fixed transport mode from the persisted attempt, mandatory live evidence authentication, scripted isolation, explicit zero versus absent, and no reconstruction from diagnostic facts. Require a real-Usage live-finality witness using synthetic authenticated supplier evidence for the actual successor handoff, mismatch negatives, and cancellation/invalid-output with known qualified charge versus unresolved evidence. No live provider call is requested.

### SPG-H05 | HIGH | The typed native verdict and durable outcome mapping need a complete successor contract

**Candidate:** I1, I2, I7 and proof allocation.

**Evidence:** `execute-generation.ts:92-107,142-161,385-396,398-518,880-926` already separates native payload from a private LaneVerdict, accepted `answer`/`proposals` observations, refused/failed outcomes and error/unknown states. Accepted classification preserves object/text/proposals and complete response messages; quantity and cost sanitization are distinct. `:557-635` performs local request/exposure/output-spec/deadline validation before reservation. `:740-825` combines interruption, quantity, cleanup, native verdict and financial disposition. `generate-step.ts:261-264` adapts the Story Play tool terminal so its submission tool remains exposed; `:662-735,775-790` maps native/financial facts to durable status and returned StepObservation. Existing `test/unit/execution-activities.test.ts:527-549` explicitly checks a known charge with missing quantity or unconfirmed cleanup, no stored output, direct unknown and durable failed. `test/integration/durable/recovery.integration.ts:304-331` checks charged unconfirmed cleanup with lost B acknowledgement. `attempt.workflow.ts:73-119` derives the recovery output from durable state and only advances to a new physical try after confirmed unsent release.

The dossier correctly wants a typed native result and no reconstruction, but its result contract and I7 do not fully allocate the old preflight, terminal validation and the direct-versus-recovered outcome precedence. A compatible charge cannot imply successful native output, missing quantity cannot become zero, and unconfirmed cleanup cannot establish release or retry authority. A typed native `accepted` shape must represent only accepted observations, not the broad failure-bearing StepObservation union. For object and text terminals outside Story Play's production tool terminal, the successor must preserve native output specification selection and refusal of missing/unknown exposure where applicable. These are actual fixture consumers, not hypothetical generality.

**Consequence:** unsafe acceptance or regression of object/text/tool capability, inconsistent direct/recovery meaning, or loss of indispensable proof when the lane tests are removed. A cancellation after invocation but during qualification/custody must have a defined output/settlement treatment; a result completed within generation cutoff is not automatically late merely because legitimate settlement takes longer.

**Closure criteria:** correct the existing LaneVerdict premise, then settle the typed accepted/rejected/error/unknown contract and retained pre-send local validation responsibilities, including all three terminal capabilities and complete native continuation messages. Explicitly map the independent native, quantity, cleanup, interruption and financial dispositions to durable row and returned/recovered outcomes, without requiring identical labels where a genuine acknowledgement distinction exists. Define output eligibility across post-native cancellation, storage failure, erasure and B; known attributable expense must still reach settlement when possible. Confirm that non-acceptance never grants a replacement physical try except through the existing durable unsent/released protocol. Preserve the exact Agents-facing interface and current production tool-terminal adaptation. Require focused transferred witnesses for text/object/tool, invalid/missing output spec, unknown exposure as applicable, continuation, missing quantity, known charge on invalid/aborted output, cleanup-unconfirmed, held/unresolved/ack-unknown and direct/recovered terminal decisions. Preserve the native-invocation bounded cleanup and late-result rejection independently of the financial result.

### SPG-L01 | LOW | Incorrect statement about LaneVerdict and stale realization references

`packages/ai/models/src/execution/execute-generation.ts:385-396` already defines private `LaneVerdict`. Correct I1 in place; do not introduce a parallel vocabulary merely because the type is private. The accepted observation variant needs to be constrained as part of H05, rather than inferred from the name of the current type. The false premise alone is not a reason to reject the direction. At atomic retirement, update the Models contract, execution exports and technical realization references (`docs/technical/platform/inference.md:30`) that name the retired lane. No separate correction appendix.

## 5. Custody trace: affirmative conclusions and remaining decisions

| Boundary | Review conclusion |
| --- | --- |
| T1 | Existing exact reservation identity and same-input retry after commitUnknown are retained (`reserve.ts:180-181,225-259,276-298,344-355`). No fresh try merely because acknowledgement is lost. Distinguish an existing terminal row from a newly recorded refusal. |
| T2 | Existing `authorizeStep` owns the post-ACK claim. Do not claim again in the orchestrator. (`authorize.ts:114-188,197-217`). |
| Acknowledged T2 refusal | A real defect in the incumbent is established. `authorize.ts:139-155` already releases and marks the reserved step failed in the same committed transaction. `generate-step.ts:435-441` turns that into denied, followed by `execute-generation.ts:638-709` and `generate-step.ts:529-550` attempting release again. `release.ts:66-82` returns dispatched for that non-reserved row, creating false unacknowledged state. The proposed direct distinction is correct; no repeat release or fabricated ambiguity. Retain the actual reason. |
| T2 unknown / committed without permit | No replacement permit, no physical send; retain conservative durable custody and use the existing recovery path. Do not collapse into an acknowledged refusal. |
| Physical invocation | Existing single-use exact-wire permit and SDK `maxRetries: 0` / one-step behavior remain appropriate (`dispatch.ts:136-205,223-230`; `step-invoker.ts:137-149`). H02 closes final cutoff. |
| Result custody | Optional content storage, erased tombstones, and promotion in B are appropriate (`settle.ts:39-54,270-309`; `capture.ts:36-55`). Optional stored content is not yet authoritative output. H01/H05 close delivery and failure paths. |
| Transaction B | Existing atomic settlement and applicable result promotion is retained. The source supports same-input idempotent B retry, not a new provider execution. H01 closes terminal/provenance handling. |
| Recovery | Read-only authoritative readback; release only reserved/unsent, new physical try only after acknowledged release. Preserve existing Temporal orchestration and completed-workflow behavior. H01/H05 close interaction with new B results. |

The existing two cleanup bounds serve different purposes: the native invocation's source cancellation acknowledgement is bounded separately from the outer lane cleanup wait. The design must preserve both (not treat one as a replacement for the other). Diagnostic StepFacts remain derived facts; they do not authorize a send or settlement. An expected lookup failure, missing result, and a process dying before B are different cases. The review does not demand that a dead process settle an unavailable observation.

## 6. Transition and proof transfer

Atomic replacement is appropriate. Do not introduce a permanent compatibility lane, speculative shared financial state machine, or dual production path. Migrate the protected consumers and delete the superseded source/export/test scaffolding in the same integrated replacement, subject to proof and ownership gates.

Known source consumers and evidence:

| Protected behavior / consumer | Current source witness and required transfer |
| --- | --- |
| Models accepted/rejected native verdict, preflight, interruption, timing and cleanup | `packages/ai/models/test/unit/proposal-lane.test.mjs:142,157,262,314-423,450,460,478-674,699-744,764-887,895-946`. Retire lane-specific port assertions only after preserving the relevant successor boundary witnesses. |
| Pinned native adapter, exact wire, structured object and complete messages, one POST, no retry or download | `packages/ai/models/test/integration/proposal-lane.test.ts:440,522-539,645,670-689,716-819,844-891,916-975`. Preserve indispensable native witnesses, not every former callback assertion. |
| Agents E1-A | `packages/ai/models/test/integration/agent-turn/fixtures.ts:33-39,80,382-457,845-863`; `agent-turn.test.ts:157-241,469-552,600-673`. Migrate fixture to retained native and turn behavior, retaining terminal/continuation, bounded failure, actual wire-count evidence. |
| Agents E1-B | `packages/ai/models/test/integration/durable/activities.ts:33-34,505-532`; `agent-turn-durable.test.ts:691,829,861-906,966,996,1166,1227-1410,1469-1656,1745-1884`. Preserve real Worker/Temporal identity, history/replay, no extra POST, uncertainty, late settlement and cancellation evidence. Synthetic Usage fixture is not real-finance proof. |
| Story Play execution mapping | `packages/domain/story-play/test/unit/execution-activities.test.ts:221-245,304-350,368-407,421-516,527-549,1530-1544,1599-1613,1653-1677`. Replace the test asserting false ambiguity after committed T2 refusal (`1530-1544`), rather than preserving that defect. |
| Actual durable custody | `packages/domain/story-play/test/unit/steps.test.ts:149,210,256-324,410-448,477-486,656-718,755-787,840-894,921,955`; `test/integration/step-custody.integration.ts:286,379,431,472,494,560,588,607,661,703,744-903,925`. Real Usage witnesses, including late contradictory settlement, must survive. |
| Authenticated supplier evidence | `packages/domain/story-play/test/integration/live-finality-qualification.integration.ts:34,97,135,155-218,221,301,410`. Preserve live/scripted negatives, exact charge, contradictions, zero vs absent, bounded lookup retry and decimal equivalence; extend for H03/H04. |
| Durable failure and recovery | `packages/domain/story-play/test/integration/durable/recovery.integration.ts:286,304-331,334,488-545,714-747`. Preserve cases 1, 2, 6, 9 and 11, including in-flight cancellation/erasure (case 6, not individually named in candidate proof allocation). Run the affected suite; do not drop a protected case simply because the dossier names selected witnesses. |

Before retirement, perform complete repository reference census of `stepOperation`, `StepOperationPorts`, `LaneObservation`, `AttemptRef`, financial disposition types and remaining lane-specific exports, including test, source, docs and generated declaration consumers. `packages/ai/models/src/execution/index.ts:1-18` is an actual public package export surface, although the monorepo package is private. Keep genuinely shared native types; retire only obsolete abstractions. Update active documentation in place. The code search limitation above means a comprehensive negative consumer claim is not yet proved.

Require package build/typechecks and exact affected suite targets in the construction packet, explicitly including Models `typecheck:agent-turn`, `test:agent-turn`, `typecheck:agent-durable`, `test:agent-durable` (with the existing Temporal CLI requirement), native proposal/adapter proof, Story Play real custody/live-finality and durable recovery. Inspect test script definitions at planning time. Models E1-B is not interchangeable with Story Play durable recovery. Preserve already-qualified independent native experiments without rerunning unrelated qualification. Qualification after the change proves the transferred production/fixture paths, not new supplier billing authority.

**Transition judgment:** credible atomic approach, with proof transfer and owner overlap gates. No separate High is assigned solely because the design defers construction details; the necessary proof closures are attached to the High findings above. No construction until the corrected design is defended, ratified and commissioned under the repository procedure.

## 7. TEMPORAL-OPS-01 ownership

Verified active, owner-commissioned candidate `change/temporal-ops-01-operator-visibility` at `336eb6d3856c826b56b2ac06a2a9607167ae8815`, unjoined relative to the reviewed baseline. Compared to baseline, four commits ahead and 419 behind, merge base `e534f856ed92e3b4d066d9871c14b1cf4271aa28`. Divergence is a coordination fact, not authority to supersede the work.

At that candidate: `work/changes/open/temporal-ops-01/CHANGE.md:3-17` establishes commissioned scope; `packages/domain/story-play/src/writing/steps/settlement-report.ts:5-12,20-42` defines sanitized financial disposition/identity/lookup diagnostics; its `generate-step.ts:102-103,716-725` wires reporting from the actual settlement and lookup. SPG-D01 overlaps that same generation mechanism. I7 recognizes the operator visibility obligation. Preserve the semantics and actual report emission, derived from one authoritative financial/evidence result. Do not replace it with inference from StepFacts, duplicate observation logic, or a second diagnostic authority. No decoder or unrelated TEMPORAL-OPS-01 review is performed here.

Owner must determine one integration/ownership sequence before SPG construction authority exists. An explicit handoff or coordinated join must account for the actual later source and proof; neither planner nor reviewer silently cancels the existing commission. If TEMPORAL-OPS-01 lands first, rebase the SPG implementation evidence on the resulting accepted interface; if ownership is transferred, preserve the commissioned capability and its applicable tests. No branch or worktree mutation is authorized by this verdict. This is a recognized pre-construction gate, not a design rejection merely for lack of an owner decision at this stage.

## 8. Verdict and re-defense scope

| Dimension | Disposition |
| --- | --- |
| Requirements | Substantially established; correction of I1 premise and explicit operational semantics required. |
| Completeness | Not defended: SPG-H01 through H05. |
| Necessity | Direct orchestration justified over narrower incumbent repair; no demand for broader redesign. |
| Transition | Atomic approach credible; transfer indispensable proof, verify consumers/exports and obtain explicit overlap ownership before commission. |

**REVISE AND RE-DEFEND**, bound only to `43fb5d2a01092b22f7fdcca313cc1ba85cc85208` against `c359f5b92010e4893e3f38dfdd6b3d80ea34ffd1`.

The planner should close the five High findings together in the owning dossier sections, correct SPG-L01, and submit a new exact candidate for focused re-defense. Retain the architectural direction unless new evidence contradicts its necessity. Do not reopen unrelated subsystem designs, repeat already-qualified native experiments, or commission a speculative general-purpose execution system. The subsequent review need only examine these corrections, their interaction and material new changes. Owner ratification and construction commission remain separate and absent.

### Immutable evidence navigation

- [Reviewed dossier](https://github.com/DenisSkulovic/offscreen-rpg/blob/43fb5d2a01092b22f7fdcca313cc1ba85cc85208/work/designs/open/story-play-generation-step/README.md)
- [Baseline source tree](https://github.com/DenisSkulovic/offscreen-rpg/tree/c359f5b92010e4893e3f38dfdd6b3d80ea34ffd1)
- [Models native execution and incumbent lane](https://github.com/DenisSkulovic/offscreen-rpg/blob/c359f5b92010e4893e3f38dfdd6b3d80ea34ffd1/packages/ai/models/src/execution/execute-generation.ts)
- [Story Play generation orchestrator](https://github.com/DenisSkulovic/offscreen-rpg/blob/c359f5b92010e4893e3f38dfdd6b3d80ea34ffd1/packages/domain/story-play/src/writing/steps/generate-step.ts)
- [Story Play settlement](https://github.com/DenisSkulovic/offscreen-rpg/blob/c359f5b92010e4893e3f38dfdd6b3d80ea34ffd1/packages/domain/story-play/src/writing/steps/settle.ts)
- [Models receipt](https://github.com/DenisSkulovic/offscreen-rpg/blob/c359f5b92010e4893e3f38dfdd6b3d80ea34ffd1/packages/ai/models/src/execution/live-receipt.ts)
- [TEMPORAL-OPS-01 candidate](https://github.com/DenisSkulovic/offscreen-rpg/tree/336eb6d3856c826b56b2ac06a2a9607167ae8815)
