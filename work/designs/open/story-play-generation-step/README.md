# SPG-D01 | Story Play generation-step simplification

**Standing:** compact design draft, 2026-12-09. Not ratified, not commissioned, and no source change is authorized. ChatGPT, as planner, selected the direction below. It still needs owner ratification, and coordination with the overlapping owners listed under [Ownership constraints](#ownership-constraints).
**Baseline:** `main` `731a4be875d551205be8565c52b47cf27d1a0a9f`. The generation-step evidence pass read `444f66b69`; since then, only `writing/run.ts` changed (one `scopeRef` line), so the anchors below hold on the baseline.
**Contract owners:** [Story Play requirements](../../../../packages/domain/story-play/REQUIREMENTS.md), [DUR-D01](../durable-agent-execution/README.md) §7.1–7.2 (step custody and recovery), [Models contract](../../../../packages/ai/models/CONTRACT.md) and the Usage package for financial authority. This draft changes none of those contracts.

## Direction

Story Play owns one direct, procedural generation-step orchestrator. Models owns guarded native invocation, native-result validation and provider-specific evidence qualification. Usage stays the only financial authority. Agents and Temporal keep their current execution responsibilities.

## Planner decisions recorded

1. Replace the callback-driven `stepOperation` orchestration. Retire `StepOperationPorts` once its consumers and proof have moved.
2. Keep exactly the current durable boundaries:
   - input capture;
   - T1 reservation;
   - T2 dispatch commitment, then `claimPermit` after commit;
   - synchronous permit consumption on the exact wire bytes;
   - result custody;
   - transaction B.
3. Keep native SDK invocation, exact wire binding, monotonic deadline handling, cancellation and bounded cleanup. No SDK retry and no second send.
4. Models produces the validated answer or proposal observation. Story Play consumes it and stops rebuilding it from the native result.
5. Move provider-specific metadata qualification and contradiction handling toward Models. Keep the stored-binding correlation and authenticated evidence.
6. Use Usage's authoritative disposition. The consumer does not invent its own financial truth.
7. Keep result and recovery semantics exactly, including unknown outcomes.
8. A T2 refusal that was acknowledged and already released its reservation must not start a second release or create commit uncertainty.
9. Keep the public gameplay APIs, persisted formats, workflow identity, Usage policy, and the isolation between live and scripted execution.

## Current source map

Story Play `writing/steps/` is 2,469 lines and Models `execution/` is 3,154.

| Stage | Current location | Transaction or effect |
| --- | --- | --- |
| Entry | `attempt.workflow.ts:73-118` `generate` loop (`maxStepTries` 2) → `generateStep` Activity `create-activities.ts:323` | Temporal Activity, `maximumAttempts: 1` |
| Input capture | `capture.ts:67` `captureBodies` | own transaction, shared content-scope lock |
| Wire stability | `reserve.ts:102` `prepareStableWire`, which calls Models `prepareWire` twice (`step-invoker.ts:331`) | records `failed/wire-unstable` on mismatch |
| T1 | `reserve.ts:203-355` `reserveStep`/`reserveIn` → Usage `reserveAttempt` (`composition/operations.ts:67`) | one finance transaction; on `commitUnknown`, rerun once |
| T2 | `authorize.ts:99-218` `authorizeStep` → Usage `authorizeDispatchIn`; then `claimPermit` (`dispatch.ts:333`) | one finance transaction; a refusal calls `releaseReserved` inside it |
| Orchestration | `generate-step.ts` (791 lines): closure state at L279-293, port adapters, then `stepOperation` (`execute-generation.ts:573`) at L775 | none of its own |
| Lane | `execute-generation.ts`: `localRefusal`, deadline budget (`SETTLE_MARGIN_MS` 1 s, L33, L592), `admit`, `sendOnce` (`CLEANUP_MS` 10 s, L35, L829), `classifyNative` (L398-518), `releaseUnsent` (L638), `settleSent`, `outcomeOf` | none of its own |
| Send | `step-invoker.ts` (`experimental_streamTextLowMemory`, `wrapLanguageModel` stream guard, `isStepCount(1)`, `maxRetries: 0`, SDK `timeout`, cleanup 2 s); `transport.ts:131` `fetchFor` calls `consume(wire)` → Usage `consumePermit` (`dispatch.ts:223`) | one provider call |
| Provider identity | `transport.ts:145-160` (header) and `step-invoker.ts:109` (stream metadata) → Story Play `onEffectId` (`generate-step.ts:440-490`) → `recordEffectId` (`settle.ts:320`) | an `uncertain` Usage observation, fire-and-forget |
| Accepted observation | lane `classifyNative`; rebuilt by Story Play `accepted()` (`generate-step.ts:143`) and `measured()` | none |
| Live metadata | `generate-step.ts:553-664` → `lookupOpenRouterGeneration` (`openrouter-generation.ts:453`), `streamContradictsMetadata`, `createLiveExchangeReceipt` (`live-receipt.ts:270`) | none |
| Result custody | `settle.ts:39` `storeResult` | own transaction, no finance lock |
| Transaction B | `settle.ts:249` `settleStep` → `observeStep` → Usage `observeAttempt` (`settlement.ts:903`); `financialDispositionOf` (`settle.ts:110`); content promotion | one finance transaction; on `commitUnknown`, rerun once |
| Disposition mapping | `generate-step.ts:747-781` (lane `FinancialDisposition`); lane `settlementFailure` and `outcomeOf` (L532, L846); `override`; `StepUnacknowledged` (L784) | none |
| Recovery | `recover.ts` `recoverStep` (read-only); `release.ts:37` `releaseUnsentStep` | finance transaction on release |
| Evidence authentication | `binding.ts`: `storedAttemptBinding`, `liveEvidenceSource` (L303), `scriptedEvidenceSource`, `settlementObservationKind` (L194), `registerObservationOnReceipt` (L216) | runs inside Usage `observeAttempt` |

## Proposed final responsibility map

| Responsibility | Today | Proposed owner |
| --- | --- | --- |
| Step sequence: capture, T1, T2, send, custody, transaction B | split between `generate-step.ts` closures and the Models lane | Story Play, one procedural orchestrator |
| Durable transactions, locks, participant anchor, erasure checks, executor fence | Story Play `reserve`/`authorize`/`settle`/`release` | Story Play (unchanged) |
| Money state, permit, disposition, effect-id conflict on recorded evidence | Usage | Usage (unchanged) |
| Native call, wire capture and binding, stream guard, deadline, cancellation, bounded cleanup | Models invoker and transport, plus lane timing | Models; exact split is open (I2) |
| Native-result validation into an answer or proposal observation | Models `classifyNative`, then rebuilt by Story Play | Models only (I1) |
| Provider metadata lookup, qualification, contradiction classification | Models helpers; decisions in Story Play `generate-step.ts:553-664` | Models (I3) |
| Stored T1 binding correlated with the receipt, authenticated evidence for Usage | Story Play `binding.ts` | Story Play correlation over a Models-qualified receipt (I3) |
| Retry and recovery across tries | Workflow loop and `recoverStep` | Workflow and Story Play (unchanged) |

## Retirement candidates

Each is retired only after its consumers and proof have moved; see the Proof section below.

- `stepOperation`, `StepOperationPorts`, `LaneObservation`, the lane's `FinancialDisposition`/`SettlementResult`/`HoldReason`/`UnresolvedReason` mapping, `localRefusal`, `admit`, `releaseUnsent`, `settleSent` and `outcomeOf`, insofar as they exist only for this orchestration. Production consumer: `generate-step.ts` only. Proof consumers inside Models: `test/unit/proposal-lane.test.mjs`, `test/integration/proposal-lane.test.ts`, `test/integration/agent-turn/fixtures.ts` and `test/integration/durable/activities.ts`. Their documentation is `CONTRACT.md:15-23,45` and `README.md:13`.
- In `generate-step.ts`: the closure state `native`, `override`, `unacknowledged`, `identityConflict` and `liveReceiptBuilder`; the rebuilt `accepted()` and `measured()`; the six `override` sites; the second disposition mapping (L747-781); and the dead `undefined` guards in `metadataMeasurements` (L170).
- `StepFacts` (`step-facts.ts`), if tracing can read the orchestrator's own result (I7).
- The release attempt after an acknowledged T2 refusal (`generate-step.ts:394-410, 504-519`, `release.ts:68`).
- Repeated checks inside one boundary: the receipt self-commitment and its reclassification (`registerObservationOnReceipt`, `settlementObservationKind`, `commitRuntimeObservation`), the double measurement building, and the unreachable `'unqualified'` branch.
- Test-only injection ports: `GenerateStepContext.custody`/`STEP_CUSTODY`, `ReserveStepDeps.reserveAttempt`, `AuthorizeStepDeps.usage`, `SettleStepDeps.observeAttempt`, and `ActivityDeps.operations`/`runtime`. Fault-injection proof must keep a seam or move to another witness (I6).
- The three canonical digests: Usage `canonicalDigest` (`schemas.ts:508`), Models `canonicalJson` (`live-receipt.ts`) and Story Play `usageDigest` (`binding.ts:42`). Whether their outputs are equal is unverified (I5).

Not candidates, because they are required:
- the double `prepareWire`: the permit binds exact bytes, and the SDK cannot send pre-built bytes;
- Usage's state machine and `withRun` checks;
- `consumePermit`;
- the participant anchor, erasure checks and executor fence;
- the Workflow's own retry loop in place of Temporal retries (DUR §9).

## Proof that must survive

"Real" means real Usage on disposable PostgreSQL. "Durable" needs the Temporal CLI. Lane proof that currently lives only in Models' `proposal-lane` tests moves to the new owner of each property.

| Case | Current witnesses |
| --- | --- |
| Live success with qualified final charge | `live-finality-qualification` L97, L410 (real) |
| Scripted success | `writer-joint` scenarios; durable `attempt.integration` L64; `execution-activities` L221 |
| Reservation refused | `step-custody` L878, L703; `steps.test` L670; `execution-activities` L448 |
| Lost T2 acknowledgement | durable `recovery` case 2 (L334); `execution-activities` L462; `steps.test` L787 |
| Unsent reservation released | `step-custody` L379, L431, L588; `steps.test` L410-448 |
| Possibly sent, outcome unknown, no second send | `step-custody` L494; durable `recovery` cases 1 (L286) and 11; `execution-activities` L421; `steps.test` L256-324 |
| Final charge contradicts metadata | `step-custody` L925; `live-finality-qualification` L155 |
| Accepted versus rejected result, deadline, stop, cleanup, hung call | Models `proposal-lane` unit (35 tests) and integration (24); `step-invoker` (26); `execution-activities` L527 |
| Erasure and revocation at T1 and T2 | `step-custody` L703-903; durable `recovery` case 9; `steps.test` L149, L854 |
| Unknown result or settlement commit | durable `recovery` case 11; `steps.test` L704, L871; `execution-activities` L462 |
| Conflicting provider id | `execution-activities` L430, L1518 (synthetic only) |
| Live receipt authenticity | `live-receipt` (4); `openrouter-generation` integration |
| **Not witnessed today, must be added** | missing provider id with lookup unconfigured; T2 refusal followed by no second release (decision 8) |

## Open interface decisions for ChatGPT

None is selected here.

- **I1 Validated result handoff.** What Models returns to Story Play for an accepted step:
  - the observation shape (answer text, proposals or tool calls, response messages, finish reason);
  - per-direction token counts and cost;
  - whether the rejected or errored classification (`result`, `code`, transient) is returned or thrown;
  - whether storage stays before transaction B, given that custody must precede settlement.
- **I2 Deadline and cleanup handoff.**
  - Who converts `deadlineAt` into the single monotonic budget, and who keeps the settlement margin (today `SETTLE_MARGIN_MS` sits in the lane).
  - Whether the 10 s lane cleanup bound and the invoker's 2 s cleanup collapse into one bound.
  - How cancellation, a stop cause, `hung`, and confirmed versus unconfirmed cleanup reach the orchestrator, and which of them settle as `possibly-dispatched` versus unknown.
- **I3 Authenticated evidence handoff.**
  - What Models hands back after the live call: a qualified receipt, the metadata outcome, contradiction, missing id, lookup unconfigured or failed.
  - How Story Play still correlates the stored T1 binding and builds the `TrustedEvidenceSource`, now that the in-process self-commitment check would go.
  - Whether `runtimeObservationAuthentic` survives or is replaced.
  - How the scripted evidence source stays isolated from the live one.
- **I4 Provider identity.**
  - Where the duplicate and conflicting effect id is detected (Models transport, the orchestrator, or only Usage's `effect_conflict`).
  - Whether the early `uncertain` observation stays fire-and-forget.
  - Whether the second report (header plus stream metadata) remains.
- **I5 Canonical digest.** Whether Usage exports `canonicalDigest` for Models and Story Play. This requires verifying that the three digests produce equal output first, because the stored bindings and `input_manifest` must not change.
- **I6 Fault-injection seams.** Which test-only ports stay, as the smallest seams the durable recovery and custody proof need, and which go.
- **I7 Outcome channel.** Whether `StepUnacknowledged` stays the one signal for unknown T2 or settlement commits; how `StepFacts` and TEMPORAL-OPS-01's `reportSettlement` read the outcome; and the exact status the refused-T2 path returns (decision 8).

## Ownership constraints

- **TEMPORAL-OPS-01** (`change/temporal-ops-01-operator-visibility`, `336eb6d38`, owner-commissioned 2026-12-08, awaiting independent review, unjoined) is treated as active. It adds `reportSettlement` and `settlement-report.ts` in `writing/steps`, reads the lane's `financialDisposition` and the OpenRouter lookup receipt inside `settleAttempt`, and changes `create-activities.ts`, `activities/types.ts`, `report.ts`, `runtime.ts`, `attempt.workflow.ts` and the durable recovery tests. Its capability (operator-visible settlement outcome and lookup diagnostics) must survive the rework. Construction ownership of the overlap is unresolved. This draft does not modify, merge or retire it.
- **Usage branches:** `change/live-activate-01` (`operations.ts`, `live-admission.ts`, `db/queries.ts`) and `change/usg-d01-02-released-hold-recovery` (`admin.ts`) touch Usage, but not the step functions this design consumes.
- **Owners outside Story Play:**
  - Models: invoker, transport, receipt, lookup;
  - Usage: state machine, disposition, any digest export;
  - DUR-D01: §7.1–7.2;
  - database owner: the CONVERGENCE §2.2 operating preconditions.
- **Not authorized:** source modification, the R5c work and any construction, until the owner ratifies and commissions.
