# DOM-E3-03 | Task queue

Base SHA `0822bd20fe1022a635a397c7f6e84bd9a0838d1f`; actual branch/HEAD must be refreshed. State: draft; selected task: none. Shared path custody and cross-Change dependencies: [group register](../EPIC.md). Cards use current paths; final structural integration is 06. No child staging/commit, no unassigned tests or independent architecture research. Contract anchors: [source map](SOURCE-MAP.md), [proof](VERIFICATION.md).

| Task | Result                                                                      | Source prerequisites (not a blanket Change wait)                            |
| ---- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| T01  | Locked forward fences and bind denial                                       | none                                                                        |
| T02  | T1/T2 and readback use marker without corrupting recovery                   | T01 contract; write ownership independent of fence files                    |
| T03  | Marker-aware input and late-result capture, transaction B and actual caller | T01/T02; T05 signature postcondition (may author against settled interface) |
| T04  | Keep erasure marker until forward authority is gone                         | none                                                                        |
| T05  | Narrow existing Models step operation contract                              | none; exact current caller census before affected commission                |
| T06  | Extend actual step and recovery witnesses                                   | T01–T05 source contracts; author test source independently                  |

## T01 | Locked forward fences and bind denial | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** none. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/attempts/fence.ts, src/effects/read-fence.ts, src/attempts/bind.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** createFence:33–74; createReadFence:15–56; bindAttempt:59–83; content/content.ts:eraseContent; E3 H01.

**Algorithm:** Select marker with same locked attempt row. require null with existing running/executor and member check, no extra lock or altered order. Bind refuses marked before binding/returning mission, `content-erased`; existing abandonment owns funds. Keep control identity checks separate. Use existing authority-denied result, no new public exposure.

**Test:** source gate only; G-E.

**Negative:** Marked or foreign/stale/revoked denies new edit/read/T1/bind, already authorized settlement unaffected.

**Stop:** Caller uses forward fence for financial recovery; return exact source; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T02 | T1/T2 and readback use marker without corrupting recovery | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** T01 contract; write ownership independent of fence files. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/steps/reserve.ts, src/steps/authorize.ts, src/steps/recover.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** reserve.ts:lockStepAttempt/reserveIn; authorize.ts:authorizeStep/release; recover.ts:recoverStep; E3 H01 Paid work.

**Algorithm:** Project erasurePendingAt in identity-only lockStepAttempt; keep it usable on terminal/recovery. Existing reserveIn uses new forward fence; no new reserve. After T2 locked reserved check use existing release(content-erased) if marker or input not live, never Usage authorization/permit. No new T2 after marker; earlier committed T2 remains possible send and existing permit/cancel semantics. recoverStep shared scope exact executor, reserved/unknown unchanged, marked terminal result body returns content-erased (metadata-only recovery remains). No new financial state or lock key.

**Test:** source gate only; G-E/G-M.

**Negative:** Reserved unsent released exactly once, no new dispatch; already dispatched/unknown never converted to released by marker.

**Stop:** T2 authorization or receipt semantics differ from current source; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T03 | Marker-aware input and late-result capture, transaction B and actual caller | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** T01/T02; T05 signature postcondition (may author against settled interface). Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/steps/capture.ts, src/steps/settle.ts, src/activities/generate-step.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** capture.ts:captureBodies; settle.ts:storeResult/observeStep/settleStep/recordEffectId; generate-step.ts:127–198,331–447; E3 H01 content and already-authorized work.

**Algorithm:** Extract only existing private encoding/insertion body. Fresh capture accepts trusted FenceIdentity; under shared scope then forward fence store prepared inputs (before T1), no stale body capture after marker. Already-authorized storeResult accepts exact identity and checks locked attempt under scope; marked skips body, returns distinct no-result to generateStep, B receives failed/content-erased and actual cost/effect. B passes locked marker to terminal callback: still-dispatched successful result + marker -> no promote, failed/content-erased null digest; terminal rows untouched; handle marker between storage/B. Keep erased result override; real settle and recordEffectId remain identity-only. Update actual generateStep Models call per T05, remove ignored argument and dummy lifecycle ports, preserve recorded policy and exact one-send implementation.

**Test:** source gate only; G-E/G-M.

**Negative:** Result-only erasure with same working revision, late result store and B race cannot deliver/promote body; charges/unknown remain recorded.

**Stop:** Unexpected existing caller or marker would prevent late financial evidence; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T04 | Keep erasure marker until forward authority is gone | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** none. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/reconcile/executions.ts, src/reconcile/reconcile.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** executions.ts:advanceErasure/deleteStoryExecutions; reconcile.ts:unclosedAttemptsQuery/erasurePendingQuery/reconcile; execution/start.ts:startAttempt; attempts/close.ts:closeUnboundAttempt; content/content.ts:eraseContent.

**Algorithm:** For marked running open Run request cancellation, not terminate. Running absent/closed never clear: pending-start metadata-only start may reach bind refusal and abandon; marked unbound positively closed use existing finance-owned closeUnboundAttempt exact null executor. Bound ended existing closure precedes erasure. Sealed path retains publication/clearance and fail-closed disposition. Verify actual closed/absent even held; open held never delete. Only after owned history operation succeeds clear exact marker with locked/non-running predicate, no stale clear. Marker-only deleteStoryExecutions takes same exclusive scope and ordered attempt update as eraseContent; Temporal call outside transaction. No recovery selection optimization.

**Test:** source gate only; G-E.

**Negative:** Running absent/closed/held-open marker retained, exact marker compare survives later erase, no fake clearance.

**Stop:** Need new permanent-refusal or retry state (out of scope); any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T05 | Narrow existing Models step operation contract | SOURCE ON MAIN (`5a4b1a33b`, 2026-12-08)

**Realized:** `StepOperationPorts` is the Pick below and `stepOperation` has no policy argument. Nothing remains to construct here. The remaining Models retirement is owned by [RH08-05](../../../../2026-12-09--rh08-05-models-execution-retirement/ISSUE.md).

DEPTH=PATCH

**Requires:** none; exact current caller census before affected commission. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** repository-relative packages/ai/models/src/execution/execute-generation.ts, packages/ai/models/src/execution/index.ts, packages/ai/models/test/integration/proposal-lane.test.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** execute-generation.ts:ProposalLanePorts/stepOperation/openProposalLane; execution/index.ts; proposal-lane.test.ts:1022; Play activities/generate-step.ts:433+.

**Algorithm:** Define StepOperationPorts Pick of clock/selectTools/outputSpec/bindStep/reserveAttempt/authorizeDispatch/invokeNative/settleAttempt; remove ignored policy argument and void, update openProposalLane and direct test caller. Keep lifecycle ports on ProposalLanePorts, recorded bound.policy checks, exact deadlines/ordinals/permit/quantity/classification; T03 updates Play only. No algorithm replacement, no broad Models cleanup. Planner verifies complete tracked callsite census before release; any extra caller requires named reconciliation.

**Test:** source gate only; G-M typecheck:proposal and test:proposal.

**Negative:** Same actual native one-send and unknown/settlement witnesses, no dummy lifecycle ports on step-only caller.

**Stop:** Nonmechanical counterpart change or unexpected consumer; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T06 | Extend actual step and recovery witnesses | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** T01–T05 source contracts; author test source independently. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** test/integration/step-custody.integration.ts, test/unit/execution-activities.test.ts, test/unit/reconcile.test.ts, test/integration/attempt-control.integration.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** step-custody.integration.ts:248,337,439,638,663,706; execution-activities.test.ts:149,267,279,327; reconcile.test.ts:210–260,350+; E3 H01 Safety/proof gate.

**Algorithm:** Use real synthetic funded step harness and explicit barrier marker commit; verify no fresh T1/T2, unsent release, late authorized charge/unknown, no capture or promotion and readback suppression. Keep known/unknown commit and release witnesses. Correct stale reconcile tests that assumed held closed or missing means immediately clear; verify actual status/marker, no delete open, finance closure via existing operation. Update actual StepCustody/ActivityRuntime test fixtures for 04 trusted finite deadline fields and changed capture result only in this test file. Do not remove prior safety assertions.

**Test:** source gate only; essential G-E/G-M at assembled repair.

**Negative:** All H01 discriminators, exact fee and no repeat send; old tests must not be weakened to accept changed behavior.

**Stop:** Actual native result contradicts selected marker/settlement design; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.
