# SPG-D01 | Story Play generation-step simplification

**Standing:** compact design candidate, 2026-12-09, for independent design review. Not ratified or commissioned, and no source change is authorized. ChatGPT, as planner, selected the direction and resolved the interface questions I1–I7 below as proposed planner decisions. No owner direction has been supplied, so the following remain **pending**:

- owner ratification;
- construction ownership of the TEMPORAL-OPS-01 overlap (see [Ownership constraints](#ownership-constraints)).

**Baseline:** verified `main` `c359f5b92010e4893e3f38dfdd6b3d80ea34ffd1`. Since the evidence pass at `444f66b69`, the only change in Story Play `src`, Models, Usage `src`, the Worker role and DUR-D01 is one `scopeRef` line in `writing/run.ts`, so every anchor below holds on the baseline.
**Contract owners:**

- [Story Play requirements](../../../../packages/domain/story-play/REQUIREMENTS.md);
- [DUR-D01](../durable-agent-execution/README.md) §7.1–7.2 (step custody and recovery);
- the [Models contract](../../../../packages/ai/models/CONTRACT.md);
- the Usage package, for financial authority.

This design changes none of those contracts.

## Direction

Story Play owns one direct, procedural generation-step orchestrator. Models owns guarded native invocation, native-result validation and provider-specific evidence qualification. Usage stays the only financial authority. Agents and Temporal keep their current execution responsibilities. The design keeps the current native SDK approach (`ai` with `@openrouter/ai-sdk-provider`), adds no dependency and creates no package.

## Planner decisions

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
8. A T2 refusal that was acknowledged and already released its reservation does not start a second release or create commit uncertainty.
9. Keep the public gameplay APIs, persisted formats, workflow identity, Usage policy, and the isolation between live and scripted execution.

### Interface resolutions

- **I1 Validated result.**
  - Models validates the native result and returns the observation for an answer or proposals (decision 4), together with the token counts and cost that transaction B reports to Usage.
  - Story Play stores exactly that observation (custody before transaction B, as today).
  - `accepted()` and `measured()` in `generate-step.ts` disappear.
- **I2 Deadline and cleanup.** The cleanup bounds stay distinct and the settlement margin stays:
  - the outer bound for the send to return after a stop, 10 s (`CLEANUP_MS`);
  - the invoker's bound for confirming that the source stream was cancelled, 2 s (`step-invoker.ts` `CLEANUP_MS`);
  - the 1 s settlement margin (`SETTLE_MARGIN_MS`), kept out of the send budget;
  - the deadline is turned into one monotonic budget, once per step.

  The values and their semantics are unchanged. The outer bound and the margin move with the orchestration loop. The invoker's bound stays in Models.
- **I3 Authenticated evidence.** This evolution keeps:
  - receipt authentication (`runtimeObservationAuthentic`);
  - the receipt's commitment map;
  - the check of the binding stored at T1 against the receipt binding (`storedAttemptBinding`, `liveEvidenceSource`).

  Provider metadata lookup, qualification and contradiction classification move toward Models. The live and scripted evidence sources stay separate.
- **I4 Provider identity.** Early identity observation is kept: the first effect id is recorded as an `uncertain` Usage observation before settlement. Conflicting-identity handling is kept and sticky: a second, different id marks the step conflicted and is never recorded as a competing observation.
- **I5 Canonical digest.** Consolidating the three digests (Usage `canonicalDigest`, Models `canonicalJson`, Story Play `usageDigest`) is **deferred**. No digest, stored binding or `input_manifest` changes in this evolution.
- **I6 Fault-injection seams.** The existing seams that indispensable proof depends on stay, chiefly the step-custody injection used by durable recovery and custody tests. A seam goes only when no retained proof uses it.
- **I7 Outcomes and recovery.**
  - Every stage returns an explicit outcome. The lane's result being overwritten by Story Play's `override`, alongside a separate `unacknowledged` flag and throw, is replaced.
  - An unknown T1, T2 or transaction-B commit goes to the existing durable recovery (`recoverStep`, then `releaseUnsentStep` only for a proven-unsent reservation) and never to a resend.
  - An acknowledged T2 refusal, which `authorizeStep` already released in its own transaction, ends as an explicit refusal, with no second release and no `StepUnacknowledged`.

## Resulting file and interface map

| File | Becomes |
| --- | --- |
| Story Play `writing/steps/generate-step.ts` | The procedural orchestrator. In order: `captureBodies`, `prepareStableWire`, `reserveStep`, `authorizeStep` plus `claimPermit`, a single invoker call (with `consumePermit` and early identity), the Models validated result, Models evidence qualification for live sends, `storeResult`, `settleStep`, then an explicit outcome. It owns the deadline budget, the outer cleanup bound and the settlement margin. |
| Story Play `reserve.ts`, `authorize.ts`, `settle.ts`, `release.ts`, `recover.ts`, `capture.ts` | Unchanged boundaries. `authorize.ts`'s refusal stays the only release on the refused-T2 path. |
| Story Play `binding.ts` | Keeps the binding built at T1, the stored-binding correlation, the evidence sources and receipt registration (I3). Drops whatever qualification moves to Models. |
| Story Play `step-facts.ts`, `activities/trace.ts` | Remain; fed from the explicit outcome. |
| Models `execution/execute-generation.ts` | Keeps native-result validation (today's `readResult` and `classifyNative`, L398–518) as the I1 producer. The orchestration and the port types go. |
| Models `step-invoker.ts`, `transport.ts`, `stream-guard.ts` | Remain: native invocation, wire capture, permit consumption on exact bytes, identity reporting and the 2 s cleanup bound. |
| Models `live-receipt.ts`, `openrouter-generation.ts` | Remain. They take over the metadata outcome and contradiction classification now at `generate-step.ts:553-664`. |
| Usage | Unchanged. |
| `activities/create-activities.ts`, `workflows/attempt.workflow.ts`, `apps/worker/src/roles/story-play.ts` | Unchanged, apart from consuming the explicit outcome (I7). |

**Disappears:**

- From Models `execute-generation.ts`: `stepOperation` (L573), `StepOperationPorts` (L180), `LaneObservation` (L164), `localRefusal`, `admit`, `releaseUnsent` (L638), `sendOnce`'s port wiring, `settleSent`, `outcomeOf`, `settlementFailure`, and the lane's `FinancialDisposition`, `SettlementResult`, `HoldReason` and `UnresolvedReason`.
- From `generate-step.ts`:
  - the closure state `native`, `override` and `unacknowledged`;
  - the port adapters;
  - the second disposition mapping (L747–781) and the six `override` sites;
  - `accepted()` and `measured()`;
  - the dead guards in `metadataMeasurements` (L170);
  - the release attempt after an acknowledged T2 refusal (L394–410, L504–519, reaching `release.ts:68`).
- The Models documentation of the lane: `CONTRACT.md:15-23,45` and `README.md:13`.

**Remains**, because it is required:

- the double `prepareWire`: the permit binds exact bytes, and the SDK cannot send pre-built bytes;
- Usage's state machine, `withRun` checks, `consumePermit` and `effect_conflict`;
- the participant anchor, the erasure checks at T1 and T2, and the executor fence;
- the Workflow's own retry loop in place of Temporal retries (DUR §9);
- the authenticated-evidence chain (I3), early and sticky identity (I4), the three digests (I5) and the indispensable seams (I6).

## Proof allocation

| Property | Owner after replacement | Witness |
| --- | --- | --- |
| Native result validation: accepted, rejected, error, interrupted | Models | `proposal-lane` unit and integration validation cases, moved to the validation function |
| Deadline budget, stop, hung call, outer cleanup bound, margin | Story Play orchestrator | Corresponding `proposal-lane` cases, moved to Story Play unit tests; `execution-activities` L527 |
| Stream guard, source cancellation, 2 s cleanup, one send | Models | `step-invoker` (26) |
| Metadata qualification and contradiction | Models | `openrouter-generation` integration; `live-receipt` (4); `live-finality-qualification` L155 |
| Stored-binding correlation and receipt authentication | Story Play `binding.ts` over the Models receipt | `live-finality-qualification` L97, L410; `step-custody` L925 |
| T1, T2, release, transaction B, erasure, participant | Story Play over Usage | `step-custody` L379–903; `steps.test` L149–871 |
| Unknown commit leads to recovery, no second send | Story Play and Workflow | durable `recovery` cases 1, 2, 9 and 11 (Temporal CLI); `execution-activities` L421, L462 |
| Early and sticky conflicting identity | Story Play | `execution-activities` L430, L1518 |
| **New regression:** missing provider id with lookup unconfigured | Models classification, Story Play settlement | One provider-free case: the id is absent, the lookup is unconfigured, and the step settles as unresolved and never final |
| **New regression:** acknowledged T2 refusal, no double release | Story Play | One real-Usage case: T2 refused, then exactly one release and an explicit refusal, with no `StepUnacknowledged` |

**Migrating Models' test-only consumers of `stepOperation`:**

- `test/integration/agent-turn/fixtures.ts:80,854`: the AGF-05 E1-A specimen's `generateStep` adapter.
- `test/integration/durable/activities.ts:34,526`: the AGF-06 E1-B durable specimen.

Both use the lane only as the Agents step adapter over a modeled, non-money Usage port. They move to the invoker plus the Models validation function, behind a fixture-local adapter. What they prove about Agents turn composition, the real adapter and durable executor identity stays with them, and the lane-specific cases go to the owners above. The agent-foundation group is told before they change.

## Transition conditions

1. Owner ratification of this direction, and a commission naming who owns the construction that overlaps TEMPORAL-OPS-01.
2. Independent design review of this candidate with no Critical or High findings.
3. Each retired element is removed only once:
   - its production consumer (only `generate-step.ts`) and its test consumers have moved;
   - its proof is reallocated as above;
   - both new regression witnesses pass.
4. At the join:
   - Story Play unit, real-Usage custody and `live-finality` suites pass;
   - Models unit and integration suites pass;
   - durable recovery passes with the Temporal CLI;
   - the target's structure gate passes;
   - persisted formats, digests, workflow identity and public APIs are shown unchanged.
5. No coexistence period: the orchestration and the lane are replaced in one Change, because their only production consumer is replaced at the same time.

## Ownership constraints

- **TEMPORAL-OPS-01** (`change/temporal-ops-01-operator-visibility`, `336eb6d38`, owner-commissioned 2026-12-08, awaiting independent review, unjoined) is treated as active.
  - **What it changes:** it adds `reportSettlement` and `writing/steps/settlement-report.ts`, and reads the lane's `financialDisposition` and the OpenRouter lookup receipt inside `settleAttempt`. It also changes `create-activities.ts`, `activities/types.ts`, `report.ts`, `runtime.ts`, `attempt.workflow.ts` and the durable recovery tests.
  - **What must survive:** its capability, an operator-visible settlement outcome and lookup diagnostics, has to be fed from the explicit outcome.
  - **Pending:** construction ownership of the overlap. This design does not modify, merge or retire the branch.
- **Usage branches:** `change/live-activate-01` and `change/usg-d01-02-released-hold-recovery` touch Usage, but not the functions this design consumes.
- **Owners outside Story Play keep their contracts:**
  - Models: invoker, transport, validation, receipt and lookup;
  - Usage;
  - DUR-D01 §7.1–7.2;
  - the agent-foundation specimens;
  - the database owner: the CONVERGENCE §2.2 operating preconditions.
