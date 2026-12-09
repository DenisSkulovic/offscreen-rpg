# SPG-D01 | Story Play generation-step simplification

**Standing:** compact design candidate, 2026-12-09, for independent design review. Not ratified or commissioned, and no source change is authorized. ChatGPT, as planner, selected the direction and settled I1–I7 below as complete planner decisions. No owner direction has been supplied, so the following remain **pending**:

- owner ratification;
- construction ownership of the TEMPORAL-OPS-01 overlap (see [Ownership constraints](#ownership-constraints)).

**Baseline:** verified `main` `c359f5b92010e4893e3f38dfdd6b3d80ea34ffd1`. Since the evidence pass at `444f66b69`, the only change in Story Play `src`, Models, Usage `src`, the Worker role and DUR-D01 is one `scopeRef` line in `writing/run.ts`, so every anchor below holds on the baseline.

**Contracts:**

- [Story Play requirements](../../../../packages/domain/story-play/REQUIREMENTS.md);
- DUR-D01 [E2 candidate §7.1–7.2](../durable-agent-execution/E2-CANDIDATE.md#71-generation-step) (generation step; failure windows and the Usage attempt as the fence);
- the [Models contract](../../../../packages/ai/models/CONTRACT.md);
- the Usage package, for financial authority.

The Models execution interface changes deliberately: the callback lane is replaced by a bounded native invocation that returns a typed result, plus provider evidence qualification. Protected behavior, financial authority, and persisted and external contracts do not change. That covers the stored result representation, `input_manifest` and bindings, the digests, workflow identity, the Workflow-facing `StepObservation`, Usage policy and the public gameplay APIs.

## Direction

Story Play owns one direct, procedural generation-step orchestrator. Models owns:

- bounded native invocation;
- native-result validation;
- provider identity reconciliation;
- provider-specific evidence qualification.

Usage stays the only financial authority. Agents and Temporal keep their current execution responsibilities. The design keeps the current native SDK approach (`ai` with `@openrouter/ai-sdk-provider`), with no new dependency, test framework or package.

### Alternatives

| Option | What stays | Assessment |
| --- | --- | --- |
| Incumbent callback lane (`stepOperation` + `StepOperationPorts`) | Everything | Story Play fills six financial ports from closures, rebuilds the accepted observation, maps the disposition a second time and overrides the lane's outcome. Its only production consumer is Story Play. The double-release defect after an acknowledged T2 refusal lives in this interplay. |
| Lane kept, with a narrower correction | Lane and ports, plus a release guard and an observation field on `LaneObservation` | Fixes the defect and the rebuild, but keeps the duplicated state, the dual outcome channel and a port abstraction that serves one consumer. |
| **Selected:** direct orchestrator | Story Play's durable boundaries; Models invocation, validation and qualification | One sequence in one place, with each fact owned once. It removes the port layer, the closure state and the repeated mappings. |

Expected footprint, qualitative: a net reduction in Models `execute-generation.ts` (financial port orchestration and its types removed; bounded invocation and validation kept) and in `generate-step.ts` (closure state, adapters, rebuilt observation, `override` sites and the second mapping removed). Story Play's durable modules do not change materially. Lane tests that exercised the financial ports move to the owners below or are retired. No line count is promised.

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
4. Models produces the validated observation. Story Play consumes it and does not rebuild it.
5. Models owns provider-specific qualification. The stored-binding correlation and authenticated evidence stay where they are.
6. Usage's disposition is authoritative. The consumer invents no financial truth.
7. Keep result and recovery semantics exactly, including unknown outcomes.
8. A T2 refusal that was acknowledged and already released its reservation does not start a second release or create commit uncertainty.
9. Keep the public gameplay APIs, persisted formats, workflow identity, Usage policy, and the isolation between live and scripted execution.

### I1 Validated result

Models returns one typed generation result:

- **Verdict:**
  - accepted, carrying the exact validated answer or proposal observation;
  - rejected, carrying `refused` or `failed` and its code;
  - error, carrying its code;
  - unknown, carrying its code.
- **Quantity:** known, absent or unresolved.
- **Token counts:** optional, per direction, native.
- **Cost:** known, absent or unresolved, in exact decimal form.
- **Cleanup:** confirmed or unconfirmed.
- **Stop cause:** optional.

**Types to reuse:**

- `LaneStepObservation` (`execute-generation.ts:92`) for the accepted and rejected observation;
- `LaneQuantity` (L109), `LaneCost` (L113) and `LaneTokens` (L142).

There is no `LaneVerdict` type on the baseline. The verdict discriminant currently exists only as `LaneObservation.result` (L164) and inside `LaneStepObservation`. The result reuses those shapes and adds no parallel hierarchy.

**What stays exactly as today:**

- all three terminals (text, object and tool) and the complete validated response messages;
- expected provider failures return typed outcomes;
- unexpected failures are handled conservatively according to the last acknowledged durable boundary;
- a transient classification never authorizes another send.

**What Story Play does with the result:**

- It consumes the accepted observation directly, never rebuilding it from tool calls or text.
- Only an accepted result enters result custody, and only with no stop cause, the required quantity valid, confirmed cleanup and provider evidence consistent with its identity.
- It stores that result before transaction B, as today.
- B promotes the result only with a compatible financial disposition and live content.
- The committed result is what is delivered.
- If B meets an already-terminal step whose stored result was not established by this invocation, the step goes to durable recovery and no newly assembled result is returned.
- The persisted result representation and the Workflow-facing `StepObservation` are unchanged.

### I2 Deadline and cleanup

**Story Play owns:**

- the effective step deadline;
- the single monotonic budget, set up before reservation;
- the 1 s settlement margin (today `SETTLE_MARGIN_MS`), which is reserved time, not a guarantee that a transaction completes.

The same absolute deadline holds across a T1 replay and authorization. Remaining time and cancellation are checked again before T1, after T1, after T2 and before invocation.

**Models owns** the bounded native invocation. It keeps `sendOnce`'s abort and return behavior and its 10 s outer cleanup bound (`CLEANUP_MS`, L35), without the financial port orchestration. It also keeps the separate 2 s source-cancellation acknowledgement bound in `step-invoker.ts`. Models receives the remaining budget and the cancellation signal and starts no fresh step clock.

**Behavior that must survive:**

- the caller's abort takes precedence;
- expiry checks are monotonic;
- timers and listeners are cleaned up;
- an accepted result that arrives late is refused;
- unconfirmed local cleanup stays distinct from remote provider finality.

Cancellation or timeout never proves that a provider did not execute.

### I3 Authenticated evidence

Models owns the whole provider-specific qualification decision:

- metadata lookup;
- comparison of identity and measurements;
- contradiction;
- missing identity;
- lookup unconfigured or failed;
- qualified supplier metadata.

It returns the existing exchange-bound receipt and the evidence that one qualification result produced. Story Play does not rebuild token measurements or repeat any qualification.

**Unchanged in this evolution, inside the financial observation boundary:**

- `runtimeObservationAuthentic`;
- the commitment map;
- the registration of runtime observations;
- the check against the binding stored at T1.

Qualified metadata yields candidate final-charge evidence. Everything else stays uncertain:

- identity only;
- missing identity;
- unconfigured or failed lookup;
- a contradiction;
- conflicting identities.

Usage decides whether evidence is accepted and which financial transition follows. The scripted evidence source stays separate and never authenticates a live final charge.

### I4 Provider identity

**Reconciliation (Models):**

- Models reconciles the identities from the response header (`transport.ts:145-160`) and from stream metadata (`step-invoker.ts:109`). Both sources stay.
- A repeated identical identity is deduplicated.
- A different identity is a sticky conflict, held in Models. Both identities are kept in the existing bounded conflict evidence, and the second is never submitted as a competing financial observation.

**Early observation (Story Play):**

- The first valid identity triggers Story Play's existing early `uncertain` Usage observation (`settle.ts:320`).
- That write stays asynchronous to stream consumption, and is awaited before the ordinary final settlement.

**Effects of a conflict:**

- It prevents an accepted result and any qualified final-charge evidence.
- A late callback cannot revise a result already emitted, clear a conflict, or produce a final charge from a timed-out invocation.

Usage's durable `effect_conflict` handling stays, because it protects a different boundary.

### I5 Canonical digest and I6 seams

All three digest implementations are kept: Usage `canonicalDigest` (`schemas.ts:508`), Models `canonicalJson` (`live-receipt.ts`) and Story Play `usageDigest` (`binding.ts:42`). Consolidation is deferred. The fault-injection seams that required proof depends on are also kept, chiefly the step-custody injection used by durable recovery and custody tests. A seam goes only when no retained proof uses it.

### I7 Outcome mapping

`StepUnacknowledged` and the existing Workflow recovery interface (`recoverStep`, `releaseUnsentStep`) are retained.

| Point | Branch |
| --- | --- |
| Before reservation | A known local refusal or cancellation returns directly. |
| T1 refused, acknowledged | Return its actual refusal. |
| T1 returns a try that has already ended | No send. The stored disposition is resolved through recovery. |
| T1 acknowledgement unknown | Throw for durable recovery. |
| Cancellation or expiry after T1, before T2 | Release through the existing safe release protocol. A release is never claimed without acknowledgement. |
| T2 refused, acknowledged, release committed | Return the actual refusal. No second release and no made-up acknowledgement uncertainty. |
| T2 denied without a release | Existing safe release protocol. |
| T2 `not_reserved`, or acknowledgement unknown | Recover; no send. |
| T2 committed but no permit | No send. Conservative unresolved exposure is kept. |
| Stop after T2 commitment | No unsafe release and no resend. |
| Invocation possibly sent | Settle with whatever qualified evidence exists, even after cancellation, erasure or lost play authority. |
| B committed and compatible | Return the committed accepted result or terminal failure, subject to every result-validity and cleanup requirement (I1). |
| B held or unresolved | No accepted output and no further generation. |
| B acknowledgement unknown, or a refused settlement without authoritative completion | Throw for durable recovery. |

The distinction between unresolved expense, an unknown execution outcome and a known failure is kept. A compatible financial result alone establishes neither a successful native result nor confirmed cleanup. The Workflow moves to another physical try only through its existing durable path for proven-unsent releases, within the remaining authority and budget.

A small `StepFacts` snapshot is kept for diagnostics. It is filled from acknowledged transition results and native facts, and nothing decides from it. Operator-visible settlement diagnostics remain an obligation (see TEMPORAL-OPS-01), without adding decoder access that has not been approved.

## Resulting file and interface map

| File | Becomes |
| --- | --- |
| Story Play `writing/steps/generate-step.ts` | The procedural orchestrator. It owns the deadline budget, the margin, the checks between stages and the I7 branches. In order: `captureBodies`, `prepareStableWire`, `reserveStep`, `authorizeStep` plus `claimPermit`, one Models invocation (with `consumePermit` and the early identity observation), Models qualification for a live send, `storeResult`, `settleStep`. |
| Story Play `reserve.ts`, `authorize.ts`, `settle.ts`, `release.ts`, `recover.ts`, `capture.ts` | Unchanged boundaries. `authorize.ts`'s refusal stays the only release on the refused-T2 path. |
| Story Play `binding.ts` | Keeps the binding built at T1, the stored-binding checks, the evidence sources, receipt registration and the authentication chain (I3). Provider qualification moves out. |
| Story Play `step-facts.ts`, `activities/trace.ts` | Remain, as a diagnostic snapshot only. |
| Models `execution/execute-generation.ts` | Keeps the bounded native invocation (`sendOnce` with the 10 s bound), `readResult` and `classifyNative` (L398–518), and returns the I1 typed result. The financial port orchestration and its types go. |
| Models `step-invoker.ts`, `transport.ts`, `stream-guard.ts` | Remain: native call, wire capture, exact-byte permit consumption and the 2 s cancellation bound. They also hold identity reconciliation and the sticky conflict (I4). |
| Models `live-receipt.ts`, `openrouter-generation.ts` | Remain. They take over the whole qualification decision now at `generate-step.ts:553-664`. |
| Usage | Unchanged. |
| `activities/create-activities.ts`, `workflows/attempt.workflow.ts`, `apps/worker/src/roles/story-play.ts` | Unchanged interfaces. `StepUnacknowledged` and recovery are retained. |

**Disappears:**

- From Models: `stepOperation` (L573), `StepOperationPorts` (L180), `LaneObservation` as the port payload (L164), `localRefusal`'s port use, `admit`, `releaseUnsent` (L638), `settleSent`, `outcomeOf`, `settlementFailure`, and the lane's `FinancialDisposition`, `SettlementResult`, `HoldReason` and `UnresolvedReason`.
- From `generate-step.ts`:
  - the closure state `native`, `override` and `unacknowledged`;
  - the port adapters;
  - the second disposition mapping (L747–781) and the six `override` sites;
  - `accepted()` and `measured()`;
  - Story Play's own identity deduplication and conflict detection (L440–490);
  - the qualification decisions (L553–664) and `metadataMeasurements` (L170);
  - the release attempt after an acknowledged T2 refusal (L394–410, L504–519, reaching `release.ts:68`).
- Models documentation of the lane: `CONTRACT.md:15-23,45` and `README.md:13`. These are rewritten to the new interface.

**Remains**, because it is required:

- the double `prepareWire`: the permit binds exact bytes, and the SDK cannot send pre-built bytes;
- Usage's state machine, `withRun` checks, `consumePermit` and `effect_conflict`;
- the participant anchor, the erasure checks at T1 and T2, and the executor fence;
- the Workflow's own retry loop in place of Temporal retries (DUR §9);
- the authentication chain (I3), the three digests (I5) and the seams (I6).

## Proof allocation

Existing witnesses are reused where they already cover a property. A test of the old lane is not duplicated just because it existed.

| Property | Owner | Witness |
| --- | --- | --- |
| Validation into accepted, rejected, error or unknown; all three terminals; response messages | Models | `proposal-lane` unit and integration validation cases, moved to the typed-result function |
| Bounded invocation: abort precedence, 10 s bound, `hung`, late result refused, timer cleanup | Models | Corresponding `proposal-lane` send cases |
| Stream guard, 2 s cancellation acknowledgement, one send, no SDK retry | Models | `step-invoker` (26) |
| Step deadline, margin, checks between stages, same absolute deadline across T1 replay | Story Play | `proposal-lane` deadline cases, moved to Story Play unit tests; `execution-activities` L527 |
| Qualification, contradiction, qualified metadata | Models | `openrouter-generation` integration; `live-receipt` (4); `live-finality-qualification` L155 |
| Authentication chain and stored-binding checks | Story Play over Usage | `live-finality-qualification` L97, L410; `step-custody` L925 |
| T1, T2, release, transaction B, erasure, participant | Story Play over Usage | `step-custody` L379–903; `steps.test` L149–871 |
| I7 recovery branches, no second send | Story Play and Workflow | durable `recovery` cases 1, 2, 9 and 11 (Temporal CLI); `execution-activities` L421, L448, L462 |
| Identity deduplication and sticky conflict | Models; Story Play's early observation | `execution-activities` L430, L1518, moved in part to Models |

**New regression cases**, each separate:

1. **Missing provider identity:** stays uncertain, never a final charge.
2. **Known identity with lookup unconfigured:** stays uncertain.
3. **Acknowledged T2 refusal:** exactly one release, the actual refusal returned, no `StepUnacknowledged`. Real Usage.
4. **Late or conflicting identity after interruption:** no accepted output and no upgraded financial evidence.
5. **Native rejection, cancellation or unconfirmed cleanup with a compatible financial settlement:** no accepted output.

**Migrating Models' test-only consumers of `stepOperation`:**

- `test/integration/agent-turn/fixtures.ts:80,854`: the AGF-05 E1-A specimen's `generateStep` adapter.
- `test/integration/durable/activities.ts:34,526`: the AGF-06 E1-B durable specimen.

Both use the lane only as the Agents step adapter over a modeled, non-money Usage port. They move to the bounded invocation and its typed result, behind a fixture-local adapter. What they prove about Agents turn composition, the real adapter and durable executor identity stays with them. The agent-foundation group is told before they change.

## Transition conditions

1. Owner ratification, and a commission that names who owns the construction overlapping TEMPORAL-OPS-01.
2. Independent design review of this candidate with no Critical or High findings.
3. Each retired element is removed only once:
   - its production consumer (only `generate-step.ts`) and its test consumers have moved;
   - its proof is reallocated as above;
   - the five regression cases pass.
4. At the join:
   - Story Play unit, real-Usage custody and `live-finality` suites pass;
   - Models unit and integration suites pass;
   - durable recovery passes with the Temporal CLI;
   - the target's structure gate passes;
   - persisted formats, digests, workflow identity and public APIs are shown unchanged.
5. No coexistence period: the lane and its only production consumer are replaced in one Change.

## Ownership constraints

- **TEMPORAL-OPS-01** (`change/temporal-ops-01-operator-visibility`, `336eb6d38`, owner-commissioned 2026-12-08, awaiting independent review, unjoined) is treated as active.
  - **What it changes:** it adds `reportSettlement` and `writing/steps/settlement-report.ts`, and reads the lane's `financialDisposition` and the OpenRouter lookup receipt inside `settleAttempt`. It also changes `create-activities.ts`, `activities/types.ts`, `report.ts`, `runtime.ts`, `attempt.workflow.ts` and the durable recovery tests.
  - **What must survive:** its capability, operator-visible settlement and lookup diagnostics, has to be fed from acknowledged results and the I3 qualification result.
  - **Pending:** construction ownership of the overlap. This design does not modify, merge or retire the branch.
- **Usage branches:** `change/live-activate-01` and `change/usg-d01-02-released-hold-recovery` touch Usage, but not the functions this design consumes.
- **Owners outside Story Play keep their contracts:**
  - Models: under the deliberate interface change above;
  - Usage;
  - DUR-D01 §7.1–7.2;
  - the agent-foundation specimens;
  - the database owner: the CONVERGENCE §2.2 operating preconditions.
