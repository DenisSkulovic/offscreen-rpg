# SPG-D01 | Story Play generation-step simplification

**State:** Superseded
**Standing:** Superseded by the Story Play renewal (owner decision D6, 2026-12-18): the semantics live in Story Play SP-65 to SP-69 and SP-115, Models MOD-35 and MOD-36, and Usage USG-56 and USG-57.

**Standing:** owner-ratified 2026-12-09 at the defended architecture; **implementation planning authorized**, not construction, commission, expanded Temporal decoder permissions or live spending. Independent [committee pass 03](reviews/design-review-03.md) **DEFENDED** the ratified reviewed candidate `8b7208fd99d44caf1ff12c040bba083968975122` (dossier blob `afbf017df02a1be2c46d21fa3bab2d957509684d`, integration baseline `d332844823a96e523e76d755a2adc92ea528e52a`, pass-03 blob bound at persistence). [Pass 01](reviews/design-review-01.md) (blob `55e28cfc591b1d329020c96583540387a8d82657`) and [pass 02](reviews/design-review-02.md) (blob `253672040d963f48ee96515dbaaf64ff84c7fe9d`) preserved unchanged. All seven findings closed at design level (see [Closure map](#committee-closure-map)); architectural direction not reopened.

- Ratification records the exact defended candidate above, not a later design-branch tip. No source change is authorized by ratification or planning alone.
- Generation-step overlap with [TEMPORAL-OPS-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/336eb6d3856c826b56b2ac06a2a9607167ae8815/work/changes/open/temporal-ops-01/CHANGE.md) transfers to this design; the prior combined construction candidate on `change/temporal-ops-01-operator-visibility` is superseded for that overlap while the branch, proof table and evidence are preserved (see [construction group](implementation/EPIC.md)).
- Owner direction 2026-12-10: record the expected Usage interfaces in the Story Play package README for later repository-level convergence, not separate-chat consent. Actual counterpart availability and canonical contract reconciliation remain outstanding for the integrated replacement; no authority or implementation is inferred.
- Pass 02 drift notes remain binding: the read must not depend on current payer allowance, a new policy revision or the allowance login's projections (ADM-02). Planning refreshes construction evidence against the landed Usage correction stream.

**Baseline:** verified integration baseline `d332844823a96e523e76d755a2adc92ea528e52a` (pass 03 binding). Observed `main` at pass-03 persistence refresh: `d451115475a97449c3948ff8f68ba9356891cf6d`. Drift since pass 01's baseline `c359f5b92`:

- USG-SIMP-01 (`d444af6db`) and ADM-02 (`85c436a01`) changed Usage `dispatch.ts`, `operations.ts`, `db/queries.ts` and `composition/clearance.ts`.
- USG-SIMP-02 (`e1753344e`) moved Story Play's direct `usage_operation` and `usage_lane` queries behind Usage composition reads (`readOperationIdentity`, `findUsageLane`). The new read and recovery use composition reads only, and no retired direct persistence read is revived.
- DC-REQ-01 (`11fcc4cc7`): Document Collections requirements consolidation only; no affected Story Play execution or financial source for this design.
- ENT-SIMP-01 (`3d1acf53e`): legacy Entitlements source and exports retired; sponsored allowance check consolidated under Usage. Story Play's `@offscreen/entitlements` dependency removed on main; this design's Usage-only finance boundary is unchanged.
- MONO-KNIP-01 (`446682d09`): structure gate Knip enforcement on non-inherited workspaces; planning and retirement proof must satisfy the gate without weakening required witnesses.

Current anchors:

- `consumePermit` `dispatch.ts:218`, `claimPermit` L328, `authorizeDispatchIn` L665;
- `reserveAttempt` `operations.ts:737`, `dispositionOf` L1173, `inspectIn` L1246;
- `findAttemptByKey` `db/queries.ts:148`, `readOperationIdentity` L206, and `readAttemptHolds` L763 (the exact incident read);
- `publicationClearance` and `clearanceOf` `composition/clearance.ts:58,41`;
- `requireRun` `composition/run.ts:108`;
- `financeTransaction` `composition/finance.ts:115`, with the finance advisory lock and its 1 s `lock_timeout` (`db/queries.ts:33-42`).

What did not move:

- The state machine, the dispatch semantics and `settlement.ts`'s historical `Applied.held` are unchanged. The read uses current exact incident facts, not that flag.
- In Story Play, only `writing/steps/reserve.ts` changed among the step files (its Usage read, through composition). `recover.ts`, `settle.ts`, `content/read.ts` and `content/write.ts` are unchanged.
- Models did not change.

**Contracts:**

- [Story Play requirements](../../../../../packages/domain/story-play/REQUIREMENTS.md);
- DUR-D01 [E2 candidate §7.1–7.2](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--first-playable/durable-agent-execution/E2-CANDIDATE.md#71-generation-step);
- the [Models contract](../../../../../packages/ai/models/CONTRACT.md);
- the Usage package.

**Deliberate interface changes:**

- The Models execution interface: the callback lane becomes a bounded native invocation that returns a typed result, plus provider evidence qualification.
- One narrow, transaction-scoped Usage composition read (`stepResultClearance`, H01).
- Story Play's internal `StoredStep` and `SettledStep` return facts.

**Unchanged:** protected behavior, financial authority, the Usage state machine, `publicationClearance`, and persisted and external contracts. The last covers the stored schema and result representation, `input_manifest` and bindings, the digests, workflow identity, Activity names and arguments, the Workflow-facing `StepObservation`, the retry policy, Usage policy and the public gameplay APIs.

## Direction

Story Play owns one direct, procedural generation-step orchestrator. Models owns:

- bounded native invocation, including the final send fence;
- native-result validation;
- provider identity reconciliation;
- provider-specific evidence qualification.

Usage stays the only financial authority. Agents and Temporal keep their current execution responsibilities. The design keeps the current native SDK approach (`ai` with `@openrouter/ai-sdk-provider`). It adds no package, dependency, persistent schema, second production path, digest redesign, Usage state-machine rewrite or general execution framework.

| Option                                                           | Assessment                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Incumbent callback lane (`stepOperation` + `StepOperationPorts`) | Story Play fills six financial ports from closures, rebuilds the accepted observation, maps the disposition a second time and overrides the lane's outcome. Its only production consumer is Story Play. The confirmed double release after an acknowledged T2 refusal lives in this interplay: `authorize.ts:139-155`, `generate-step.ts:435-441` and `529-550`, `release.ts:66-82`. |
| Lane kept, with a narrower correction                            | Fixes the defect and the rebuild, but keeps duplicated state, the dual outcome channel and a port layer serving one consumer.                                                                                                                                                                                                                                                        |
| **Selected:** direct orchestrator                                | One sequence in one place, with each fact owned once. Pass 01 found it justified over the narrower repair.                                                                                                                                                                                                                                                                           |

Expected footprint, qualitative: a net reduction in Models `execute-generation.ts` (financial port orchestration and its types go; bounded invocation and validation stay) and in `generate-step.ts` (closure state, adapters, rebuilt observation, `override` sites and the second mapping go). Usage gains one small read. The H01–H04 witnesses add focused tests while lane-only port tests retire. No line count is promised.

## Planner decisions

1. Replace the callback-driven `stepOperation` orchestration. Retire `StepOperationPorts` and the obsolete lane exports in one atomic replacement, once consumers and proof have moved.
2. Keep exactly the current durable boundaries:
   - input capture;
   - T1 reservation;
   - T2 dispatch commitment, with the claim after acknowledgement made by `authorizeStep` only (`authorize.ts:114-188,197-217`);
   - synchronous permit consumption on the exact wire bytes;
   - result custody;
   - transaction B.
3. Keep native SDK invocation, exact wire binding, the monotonic deadline, cancellation and bounded cleanup. No SDK retry (`maxRetries: 0`, `isStepCount(1)`, `step-invoker.ts:137-149`) and no second send.
4. Models produces the validated observation; Story Play consumes it.
5. Models owns provider-specific qualification. The authentication chain stays inside the financial observation boundary.
6. Usage's disposition is authoritative.
7. Keep result and recovery semantics exactly, including unknown outcomes.
8. An acknowledged T2 refusal that already released its reservation returns its actual reason, with exactly one release.
9. Keep the public APIs, persisted formats, workflow identity, Usage policy, and the isolation between live and scripted execution.

### I1 / H05 Typed verdict, preflight and output precedence

**Verdict.** Reuse and refine the private `LaneVerdict` union in `execute-generation.ts:385-396`, not a parallel vocabulary:

- **accepted**, constrained to the `answer` and `proposals` variants of `LaneStepObservation` (L92) only, not the broad union that also carries failures;
- **rejected**, with `refused` or `failed` and a code;
- **error**, with a code;
- **unknown**, with a code.

**The typed generation result** carries that verdict plus:

- the sanitized `LaneQuantity` (L109): known, absent or unresolved;
- the optional native per-direction `LaneTokens` (L142);
- the exact `LaneCost` (L113), as a decimal;
- confirmed or unconfirmed cleanup;
- an optional stop cause.

**Kept exactly:**

- the text, object and tool terminals, including the native output spec for an object terminal;
- the complete validated response messages;
- expected failures are typed results;
- an unexpected exception never authorizes a resend.

**Preflight**, all before reservation and never followed by a send:

- Story Play validates the admitted request's identity, deadline and execution context.
- Models validates that the native request, exposure and output spec are compatible.
- The tool-terminal adaptation stays (`generate-step.ts:261-263`): the final submission tool stays exposed.
- An invalid exposure, a missing required output spec, a malformed request or an inadmissible continuation is refused without a send.

No generic financial lane is kept just to host these checks.

**Output precedence:**

- **A. Financial state decides whether output may be delivered at all.**
  - Held, unresolved or refused settlement never produces accepted output.
  - An unknown B acknowledgement goes to the strengthened durable recovery (H01).
- **B. Compatible settlement does not make the native result valid.** None of these can enter accepted delivery:
  - an unknown native outcome;
  - an invalid or absent required quantity;
  - unconfirmed cleanup;
  - an interruption;
  - a native rejection or error;
  - an identity conflict;
  - an erased result.
- **C. Storage eligibility.** An accepted observation can be stored only when all of these hold:
  - the invocation completed within its generation cutoff (H02);
  - the required quantity is valid;
  - cleanup is confirmed;
  - identity is consistent (H03);
  - no caller cancellation forbids output.
- **D. Completion is not made late by settlement work.** A completed native result does not become late because legitimate qualification, custody or settlement outlasts the generation cutoff.
  - Caller cancellation is checked again after qualification, before storage and promotion, and before returning output.
  - Cancellation stops new work but never suppresses available authenticated settlement.
  - If cancellation races a result already committed, the durable result is kept, but the cancelled turn does not continue.
- **E. Storage failure or erasure does not suppress evidence.** When optional result storage fails or the content is erased, B is still attempted with a non-accepting outcome when that is safe. If acknowledgement stays uncertain, the step goes to recovery. No result body is delivered without authoritative promotion.
- **F. Existing failure reasons and distinctions stay.** These are kept in `execution-activities.test.ts:527-549` and `recovery.integration.ts:304-331`. A compatible charge with an invalid quantity or unconfirmed cleanup has a durable non-success state and a conservative direct outcome. Neither maps to accepted output or grants a new try. A lost response is resolved by durable facts, never by re-creating the original transient verdict.
- **G. A cancelled turn never receives a recovered accepted body.** This holds through the Workflow's existing cancellation and recovery path. Activity names, arguments, `StepObservation`, the retry policy and wire formats stay. If a needed Workflow branch correction affects history replay, compatibility is proved with the retained histories: no new commands and no gratuitous versioning.
- **H. Acknowledged T2 refusal.** It returns the actual reason after exactly one release. The test asserting false ambiguity (`execution-activities.test.ts:1530-1544`) is replaced, not kept.

### I2 / H02 Deadline at the actual send

**Story Play:**

- Before T1, it fixes one wall-clock and monotonic anchor pair and the effective absolute deadline.
- The execution cutoff is that deadline minus the existing 1 s margin. After T1 it is clamped to the actual durable binding deadline if that is earlier. The clamp is converted through the original anchor, so the budget is never restarted or extended.
- The same absolute deadline holds across a reservation replay.
- One stop decision, with caller abort taking precedence, governs the checks before T1, after T1, after T2, at native invocation and at physical dispatch.
- The 1 s margin is reserved time, not a guarantee that a transaction completes.

**Models**, in the guarded transport (`transport.ts`), after asynchronous request serialization (`request.arrayBuffer()`, L123):

1. Check caller and request cancellation and the supplied monotonic cutoff.
2. Consume the exact-byte Usage permit synchronously (L131), with the combined abort signal.
3. Check cancellation and the cutoff again immediately before invoking the sender, because permit validation itself takes time.
4. Invoke the sender (L135) at once, with no intervening `await`.

If the final check fails after the permit was consumed, nothing is sent and the permit is not replaced. T2 stays committed, so there is no ordinary unsent release and no automatic retry.

The invocation and the transport share this one deadline decision: no second relative clock and no general deadline framework. Usage's own permit expiry and exact-byte checks stay. The bounds:

- the 10 s outer invocation cleanup (`CLEANUP_MS`, `execute-generation.ts:35`; `sendOnce` with its abort and return behavior) moves into the Models invocation;
- the 2 s source-cancellation acknowledgement in `step-invoker.ts` stays.

Both serve purposes different from the deadline and from supplier finality. Cancellation or timeout never proves that a provider did not execute.

**Behavior that must survive:** caller abort precedence, monotonic expiry checks, timer and listener cleanup, refusal of a late accepted result, and the distinction between unconfirmed local cleanup and remote provider finality.

### I3–I4 / H03 Identity lifecycle

**Accumulator.** Models owns one identity accumulator per invocation, fed from the response header (`transport.ts:145-160`) and from response metadata (`step-invoker.ts:109`).

- Facts are recorded synchronously at the observation point, before the asynchronous early-evidence sink is scheduled or invoked. Whether collection is complete never depends on queued callbacks.
- The first valid configured header identity is kept.
- Metadata identities are deduplicated within a bound: the first identity and, if different, the first conflicting one are kept. A later conflicting metadata identity is not suppressed just because an earlier metadata id was reported.
- The collection never grows beyond that.

**Early write and conflict:**

- The first identity starts Story Play's existing early `uncertain` write (`settle.ts:320`) without being awaited on the stream path. Its pending completion is awaited before ordinary final settlement.
- Identical repetitions do nothing.
- A conflict is sticky. It blocks output acceptance and qualified evidence, and its diagnostics stay bounded.

**Sealing:**

- When the native invocation ends with confirmed completion, collection is sealed and the facts are frozen before metadata qualification. A completed result cannot race pending identity classification.
- If completion is uncertain or the outer cleanup expires, the result is frozen as non-accepting. No final charge is qualified from an incomplete collection merely because one id is present.

**Late identities:**

- A first identity that arrives after that point may produce the existing authenticated `uncertain` observation for the original binding, if the durable Run and fence accept it.
- It cannot change the completed result or its qualification, authorize another send, or start a competing final observation.
- Further late evidence follows the existing Usage custody and reconciliation path.
- A receipt snapshot already handed to settlement is never mutated.

Usage's durable `effect_conflict` handling stays, because it protects a different boundary.

### I3 / H04 Registration and qualification

The existing live receipt builder and authentication chain stay; there is no second proof scheme. Every live observation follows this order:

1. Models establishes the exchange binding and the supplier classification.
2. The evidence fields are derived once from that classification.
3. Story Play builds the Usage observation and registers its exact correlation, kind, amount lexeme and measurements through the existing receipt builder.
4. The receipt snapshot is taken only after registration succeeds.
5. That snapshot and its observation go to the existing financial transaction.
6. Inside the transaction, the stored-T1-binding correlation and `runtimeObservationAuthentic` stay.

**Ownership:**

- The early identity uses its own immutable identity-only snapshot. Final settlement uses a separately frozen qualification result and a registered snapshot of the same exchange. The early snapshot is never modified.
- Models owns lookup, measurement construction, contradiction comparison and qualification. Story Play's remaining registration code only translates to the Usage observation contract.
- The commitment map, canonical digests and stored-binding checks stay.

**Output acceptance is separate from expense settlement:**

- Qualified authenticated evidence can settle even when the native output is invalid, cancelled or late.
- These stay uncertain:
  - identity only;
  - a missing id;
  - a contradiction;
  - a failed, unconfigured or cancelled lookup;
  - incomplete identity collection.
- Cancellation does not invalidate qualified evidence already obtained.
- A late unqualified identity cannot upgrade evidence into a final charge.
- No unbounded lookup work starts after cancellation, and no lookup deadline is reset. The existing bounded lookup and its cancellation semantics apply.
- No zero, amount, identity or measurement is invented.

**Mode isolation:** live mode is selected from the persisted attempt. The scripted evidence source stays structurally separate and can never authenticate a live final charge.

### H01 Authoritative result delivery and recovery

**Return facts.** The internal `StoredStep` (`reserve.ts:46`) and `SettledStep` (`settle.ts:93`) return contracts also carry the actual persisted result digest (nullable), status and reason. After B they return the authoritative row facts, including when B meets a row that is already terminal and when B repeats after `commitUnknown`. The stored schema and result representation do not change.

**Delivery from an acknowledged compatible B.** It may return the local validated observation only when all of these hold:

- the committed row is an accepted result;
- the actual persisted digest equals the digest of this invocation's stored validated observation;
- the content is not erased;
- the output is still eligible under I1, I2 and H05.

Otherwise, the existing result is resolved through recovery and never replaced by the newly assembled one.

**Non-acceptance and recovery:**

- A held, unresolved or refused B never enters a generic success-recovery branch just because an older terminal body exists. A known outcome returns its non-acceptance directly. An unknown acknowledgement goes to durable recovery.
- An acknowledged B refusal that writes nothing stops the current invocation. That is distinct from a later independent replay of an already valid committed result.
- After a lost Activity response, recovery uses only durable authoritative facts and never reconstructs the lost local refusal or success.
- A durably recorded conflict blocks readback.
- For pre-T1 wire instability and an ended T1 result, a newly recorded failure is distinguished from a row that already existed. A newly proposed wire failure is never reported as replacing an earlier durable result.

**`recoverStep` (`recover.ts:42-111`): two transactions (H06).** Recovery stays read-only: no send, release, settlement or financial mutation. Expensive body retrieval and codec work never run under the global finance lock.

_Transaction 1, candidate content retrieval._ This is the existing content-only transaction under the shared content scope; it takes no finance lock.

- Verify the executor and read the newest try.
- The existing absent, unsent, unknown, erased and non-accepting terminal branches stay as they are; they need no financial delivery check.
- For an accepted terminal candidate, capture:
  - the exact story, attempt and executor;
  - the step and physical try;
  - the Usage operation and attempt;
  - the stored binding;
  - the accepted status and result digest.
- Retrieve and digest-verify the body with the existing `readContentTexts` (`content/read.ts:71`), under the existing content custody.
- The outcome is a private in-memory delivery candidate, not an authorized response.
- The transaction ends and releases every lock before transaction 2 starts. Finance is never acquired while a content lock is held.

_Transaction 2, authoritative delivery validation._ It runs only for an accepted candidate whose content was retrieved.

- It is the existing Usage `financeTransaction`, locking finance first, then the shared content scope, then the applicable Story Play rows.
- The shared content scope is taken without waiting (the native non-blocking form of the existing shared advisory lock, `content/locks.ts`). An exclusive erasure in progress therefore makes the read fail closed instead of holding the global finance lock while it waits. Existing bounded lock behavior is otherwise unchanged.
- It re-reads metadata only:
  1. the same story, attempt, executor and actual native Run;
  2. the newest physical try is still the captured one;
  3. its Usage operation, attempt, immutable binding, accepted status and result digest still match;
  4. the attempt is not marked for erasure, and the exact content row still exists, is authoritative and is not erased;
  5. `stepResultClearance` passes for that exact physical attempt under the active finance transaction.
- The existing digest identity and no-resurrection semantics apply. The bytes were digest-verified in transaction 1, and physically re-encoding unchanged logical bytes needs no second decode.
- This transaction is SQL metadata only. It does no payload selection, recursive chain retrieval, decompression, encoding, body digest calculation, codec admission or network work.

_Delivery linearization._ Only an acknowledged, successful transaction 2 authorizes returning the candidate body. Any of these discards the candidate and returns the applicable existing non-accepting recovery outcome:

- missing or changed facts;
- a denied or unknown transaction outcome;
- unresolved finance;
- a lock refusal;
- unavailable authority.

The whole read is not retried indefinitely, and such a failure is never treated as proven unsent. Cancellation is checked again before delivery, and the Workflow cannot continue a cancelled turn. There is no persisted delivery receipt, lease, version counter, cache, generic transaction framework or alternate financial state machine.

The actual native Run is passed from the existing recovery Activity composition. The Workflow-facing recovery argument and result union stay.

**Direct settlement path.** The direct-B digest and liveness requirements above stay; digest equality alone does not show that an already-terminal body is live.

Inherited edge: `referenceContent` (`content/write.ts:263`) can call `reencodeIfOptionalBase` (L235, L280). That decodes and encodes when promoting a delta whose base is optional content, and on the generation-result path it would run inside B.

Proof obligation for the SQL-only finance boundary: construction reuses result preparation outside finance (`storeResult`, `settle.ts:39-54`). Any physical normalization the promotion needs happens before financial settlement. This is not a general content-store redesign, and no logical bytes change.

**Usage read (coordinated interface change).** A narrow, transaction-scoped composition read, provisionally `stepResultClearance`, implements this exact-attempt predicate. It reuses Usage's existing mechanisms:

- Run validation (`requireRun`);
- attempt correlation (`findAttemptByKey`, `db/queries.ts:147`);
- state, and the exact unresolved-incident read (`readAttemptHolds`), as `inspectIn` and `dispositionOf` already do;
- Usage composition reads only, not Story Play queries of Usage tables (USG-SIMP-02).

It is SQL-only and bounded. It must not depend on current payer allowance or policy revisions.

No financial policy is copied into Story Play. `publicationClearance` is not this predicate, because it requires the whole operation to be closed. It is not changed, and neither is the state machine. No persisted delivery receipt and no second financial state machine.

### I5 / I6

All three digest implementations are kept: Usage `canonicalDigest`, Models `canonicalJson` and Story Play `usageDigest`. The fault-injection seams that required proof needs are kept. No new dependency or test framework.

### I7 Outcome mapping

`StepUnacknowledged` and the Workflow recovery interface (`recoverStep`, `releaseUnsentStep`) are retained.

| Point                                                                  | Branch                                                                                                                |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Preflight (H05)                                                        | A known local refusal or cancellation returns directly, with no send.                                                 |
| Pre-T1 wire instability                                                | Recorded as a new failure only when no durable row exists. An existing row goes to recovery (H01).                    |
| T1 refused, acknowledged                                               | Return its actual refusal.                                                                                            |
| T1 returns a try that has already ended                                | No send. The stored disposition is resolved through recovery (H01).                                                   |
| T1 acknowledgement unknown                                             | Throw for durable recovery.                                                                                           |
| Cancellation or cutoff after T1, before T2                             | Existing safe release protocol. A release is never claimed without acknowledgement.                                   |
| T2 refused, acknowledged, release committed                            | Return the actual reason. Exactly one release and no made-up uncertainty (H05-H).                                     |
| T2 denied without a release                                            | Existing safe release protocol.                                                                                       |
| T2 `not_reserved`, or acknowledgement unknown                          | Recover; no send.                                                                                                     |
| T2 committed but no permit                                             | No send. Conservative unresolved exposure is kept.                                                                    |
| Stop or cutoff after T2 commitment, including after permit consumption | No send, no permit replacement, no unsafe release and no resend (H02).                                                |
| Invocation possibly sent                                               | Settle with whatever qualified evidence exists, even after cancellation, erasure or lost play authority (H04).        |
| B committed and compatible                                             | Deliver only under the H01 conditions and H05 B–D. Otherwise go to authoritative recovery or a non-accepting outcome. |
| B held, unresolved or refused                                          | No accepted output and no further generation (H05-A).                                                                 |
| B acknowledgement unknown                                              | Throw for durable recovery (H01).                                                                                     |

The distinction between unresolved expense, an unknown execution outcome and a known failure is kept. The Workflow moves to another physical try only through its existing durable path for proven-unsent releases, within the remaining authority and budget.

A small `StepFacts` snapshot is kept for diagnostics only. It is filled from acknowledged transition results and native facts, and nothing decides from it. Operator-visible settlement and lookup reporting remains an obligation; see TEMPORAL-OPS-01 below.

## Resulting file and interface map

| File                                                                          | Becomes                                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Story Play `writing/steps/generate-step.ts`                                   | The procedural orchestrator. It owns the deadline anchor, cutoff and margin, the stop decision, preflight of the admitted context, the I7 branches, H05 precedence and H01 delivery. It also translates registrations into Usage observations.                                                |
| Story Play `reserve.ts`, `settle.ts`                                          | Unchanged transactions. `StoredStep` and `SettledStep` also return the persisted digest, status and reason (H01).                                                                                                                                                                             |
| Story Play `recover.ts`                                                       | Read-only recovery in two transactions (H06). Transaction 1 retrieves and digest-verifies the candidate under the content scope only. Transaction 2 is a metadata-only, finance-first validation with a non-waiting shared content scope and `stepResultClearance`; it is the delivery point. |
| Story Play `content/write.ts`                                                 | Unchanged API. On the generation-result path, any `reencodeIfOptionalBase` normalization happens before B, not under finance (H06 obligation).                                                                                                                                                |
| Story Play `authorize.ts`, `release.ts`, `capture.ts`                         | Unchanged. `authorize.ts`'s refusal stays the only release on the refused-T2 path.                                                                                                                                                                                                            |
| Story Play `binding.ts`                                                       | Keeps the binding built at T1, the stored-binding check, the evidence sources, receipt registration and `runtimeObservationAuthentic`. Supplier qualification moves out.                                                                                                                      |
| Story Play `step-facts.ts`, `activities/trace.ts`                             | Diagnostic snapshot only.                                                                                                                                                                                                                                                                     |
| Story Play `activities/create-activities.ts`, `workflows/attempt.workflow.ts` | The recovery Activity passes the actual native Run. Activity names, arguments and `StepObservation` are unchanged. Any Workflow branch correction is proved replay-compatible (H05-G).                                                                                                        |
| Models `execution/execute-generation.ts`                                      | Native request preflight, the bounded invocation (`sendOnce`, 10 s), `readResult` and `classifyNative` (L398–518), and the refined `LaneVerdict` typed result. The financial ports go.                                                                                                        |
| Models `transport.ts`                                                         | The H02 final send fence; header identity into the accumulator.                                                                                                                                                                                                                               |
| Models `step-invoker.ts`, `stream-guard.ts`                                   | Native call, wire capture, the 2 s cancellation bound, metadata identity into the accumulator, sealing (H03).                                                                                                                                                                                 |
| Models `live-receipt.ts`, `openrouter-generation.ts`                          | Remain, and take over the whole qualification decision now at `generate-step.ts:589-680`.                                                                                                                                                                                                     |
| Usage `composition/`                                                          | Adds only `stepResultClearance` (H01). Nothing else changes.                                                                                                                                                                                                                                  |

**Disappears**, in the same atomic replacement:

- From Models: `stepOperation` (L573), `StepOperationPorts` (L180), `LaneObservation` as the port payload (L164), `AttemptRef` if it is lane-only, `admit`, `releaseUnsent` (L638), `settleSent`, `outcomeOf`, `settlementFailure`, the lane's `FinancialDisposition`, `SettlementResult`, `HoldReason` and `UnresolvedReason`, and the matching exports in `execution/index.ts:1-18`.
- From `generate-step.ts`:
  - the closure state `native`, `override` and `unacknowledged`;
  - the port adapters;
  - the `override` sites (L401–447, L556, L681, L747) and the second disposition mapping (L744–760);
  - `accepted()` (L144) and `metadataMeasurements` (L170);
  - Story Play's own identity handling (from L469);
  - the qualification decisions (L589–680);
  - the second release after an acknowledged T2 refusal (L529–550).
- The test asserting false ambiguity (`execution-activities.test.ts:1530-1544`), which is replaced.

**Documentation corrected in place at retirement:** Models `CONTRACT.md:15-23,45`, `README.md:13`, [`docs/system/platform/inference.md:30`](https://github.com/DenisSkulovic/offscreen-rpg/blob/95ee240012257ed3c21e5df664e62678a5029407/docs/system/platform/inference.md) and [`docs/system/platform/agent-core.md:23`](https://github.com/DenisSkulovic/offscreen-rpg/blob/95ee240012257ed3c21e5df664e62678a5029407/docs/system/platform/agent-core.md).

**Before retirement**, a complete repository census of `stepOperation`, `StepOperationPorts`, `LaneObservation`, `AttemptRef`, the financial disposition types and any remaining lane exports. It covers source, tests, documentation and generated declarations. Genuinely shared native types stay.

## Proof allocation

Existing witnesses are reused where they cover a property. Lane-only port assertions retire only after their successor boundary witnesses exist.

| Property                                                                              | Owner                                         | Witness                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Verdict, preflight, interruption, timing, cleanup                                     | Models                                        | `proposal-lane.test.mjs:142,157,262,314-423,450,460,478-674,699-744,764-887,895-946`, moved to the typed-result invocation                                                                                          |
| Pinned adapter, exact wire, object terminal and complete messages, one POST, no retry | Models                                        | `proposal-lane.test.ts:440,522-539,645,670-689,716-819,844-891,916-975`                                                                                                                                             |
| Stream guard, 2 s acknowledgement                                                     | Models                                        | `step-invoker` (26)                                                                                                                                                                                                 |
| Agents E1-A turn composition                                                          | Models specimen                               | `agent-turn/fixtures.ts:33-39,80,382-457,845-863`; `agent-turn.test.ts:157-241,469-552,600-673`, migrated to the native invocation, keeping terminal, continuation, bounded failure and wire counts                 |
| Agents E1-B durable specimen                                                          | Models specimen                               | `durable/activities.ts:33-34,505-532`; `agent-turn-durable.test.ts` (Worker and Temporal identity, replay, no extra POST, uncertainty, late settlement, cancellation). Not interchangeable with Story Play recovery |
| Execution mapping                                                                     | Story Play                                    | `execution-activities.test.ts:221-245,304-350,368-407,421-516,527-549,1599-1613,1653-1677` (L1530–1544 replaced)                                                                                                    |
| Durable custody with real Usage                                                       | Story Play over Usage                         | `steps.test.ts:149-955` (cited cases); `step-custody.integration.ts:286-925`, including late contradictory settlement                                                                                               |
| Authenticated supplier evidence                                                       | Models qualification; Story Play registration | `live-finality-qualification.integration.ts:34-410`: live and scripted negatives, exact charge, contradiction, zero versus absent, bounded lookup retry, decimal equivalence                                        |
| Durable failure and recovery                                                          | Story Play and Workflow                       | `recovery.integration.ts` cases 1, 2, 6 (in-flight cancellation and erasure), 9 and 11 (L286, L304–331, L334, L488–545, L714–747)                                                                                   |

**New witnesses**, provider-free, using the existing real-Usage custody and durable recovery fixtures:

- **H01:**
  - a newly committed matching digest;
  - B repeated after a lost acknowledgement;
  - an existing terminal row with a different result;
  - held or conflicting financial evidence against an existing terminal row, including recovery after a lost acknowledgement;
  - B refused;
  - erasure before promotion and before recovery;
  - a pre-T1 failure that meets an existing row.
- **H06**, with deterministic barriers, not sleeps:
  - a paused result decode while an unrelated financial transaction completes;
  - a successful decode that validates against the same committed digest;
  - a financial incident committed between transactions 1 and 2: no body;
  - an erasure, or the attempt marked for erasure, between them: no body;
  - a changed or mismatched try, digest, Run or binding: no body;
  - the exclusive content scope held at transaction 2: fail closed, never waiting on the codec under finance;
  - a finance transaction refused or with an unknown acknowledgement: no output and no retry authority;
  - cancellation before delivery: no continuation.

  The H01 and H05 witnesses for direct B, lost acknowledgement, incompatible settlement and erasure are kept.

- **H02:** delayed serialization crossing the cutoff while the timer callback is delayed; cancellation at the send boundary. In both, no physical POST and no re-minted permit, with the one-send and durable disposition checks kept.
- **H03:**
  - header and metadata agree;
  - a repeated identity;
  - disagreement;
  - a conflict while qualification is pending;
  - timeout followed by a late first identity, or a late conflicting one.

  Each asserts exact output, observation and physical-send counts.

- **H04**, Story Play with Usage integration:
  - the successor receipt handoff;
  - a binding, measurement or identity mismatch;
  - explicit zero versus absent;
  - interrupted output with a charge already qualified, versus unresolved evidence.
- **Regression cases:**
  1. missing provider identity;
  2. known identity with lookup unconfigured;
  3. acknowledged T2 refusal, exactly one release;
  4. a late or conflicting identity after interruption: no accepted output and no upgraded evidence;
  5. native rejection, cancellation or unconfirmed cleanup with a compatible settlement: no accepted output.

## Transition conditions

1. **Satisfied:** focused re-defense with no Critical or High findings (pass 03 DEFENDED).
2. **Partially satisfied:** owner ratification and SPG-D01 ownership of the TEMPORAL-OPS-01 generation-step overlap (2026-12-09). **Outstanding:** named construction commission; integration rebases the preserved TEMPORAL-OPS-01 branch for non-overlapping capabilities at dispatch.
3. **Outstanding:** actual Usage counterpart convergence for `stepResultClearance`; see the Story Play README dependency expectations. No separate conversation approval is required by the owner.
4. One atomic replacement: consumers migrated, the census complete, superseded source, exports and test scaffolding deleted, and documentation corrected. No compatibility lane and no dual production path.
5. Construction-packet targets, with script definitions checked at planning time:
   - Models: package build and typecheck, unit, `typecheck:agent-turn`, `test:agent-turn`, `typecheck:agent-durable`, `test:agent-durable` (Temporal CLI), and the native proposal and adapter proof;
   - Story Play: unit, real-Usage custody, `live-finality`, and durable recovery (Temporal CLI);
   - Usage: unit and native, for the new read;
   - the H06 source-level transaction trace: no codec, payload or encoding work inside any finance transaction on the generation path;
   - the target's structure gate;
   - persisted formats, digests, workflow identity and public APIs shown unchanged.

   Already-qualified independent native experiments are not rerun.

## Ownership constraints

- **TEMPORAL-OPS-01** (`change/temporal-ops-01-operator-visibility`, `336eb6d3856c826b56b2ac06a2a9607167ae8815`, owner-commissioned, unjoined): branch, proof table and evidence preserved; the combined construction candidate is **superseded** for generation-step overlap (owner direction 2026-12-09).
  - **Transferred to SPG-D01 (construction planning, not built):** `settlement-report.ts` and its `generate-step.ts` settlement-report wiring; overlapping durable-test and workflow touchpoints that exist only to host that reporting on the generation path.
  - **What must survive in the eventual implementation:** sanitized settlement diagnostics derived from the one authoritative settlement and the H04 qualification result, emitted once from the SPG orchestrator; not inferred from `StepFacts` or a second diagnostic authority.
  - **Explicitly outstanding on TEMPORAL-OPS-01:** attempt Search Attributes; Activity one-line Temporal summaries; replay `patched` marker; local `pnpm dev:codec` and the codec-server trust boundary (no expanded decoder permissions from SPG ratification); development registration health gate; `abandon` return shape; reconciliation cadence assessment; GAME-OBS-03 / visibility extensions outside the superseded overlap; join coordination with GAME-OBS-04 collector fields. Future TEMPORAL-OPS work rebases on `main` and reconciles against the SPG-built generation step rather than joining the superseded combined candidate as-is.
- **Usage:** the narrow `stepResultClearance` read remains an expected counterpart interface, not a realized contract. No separate-chat approval is required; actual convergence is outstanding. `change/live-activate-01` and `change/usg-d01-02-released-hold-recovery` remain separate Usage candidates.
- **Owners outside Story Play keep their contracts:**
  - Models, under the deliberate interface change;
  - DUR-D01 §7.1–7.2;
  - the agent-foundation specimens;
  - the database owner, for the CONVERGENCE §2.2 operating preconditions.

## Committee closure map

| Finding                                                        | Closed in                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SPG-H01 Authoritative result delivery                          | [H01](#h01-authoritative-result-delivery-and-recovery): return facts, digest-bound delivery, strengthened read-only `recoverStep`, `stepResultClearance`; I7 rows; H01 witnesses                                                                                                                                          |
| SPG-H02 Cutoff at the physical send                            | [I2 / H02](#i2--h02-deadline-at-the-actual-send): one anchor, binding clamp, four-step transport fence, no replacement permit; I7 row; H02 witnesses                                                                                                                                                                      |
| SPG-H03 Identity lifecycle                                     | [I3–I4 / H03](#i3i4--h03-identity-lifecycle): synchronous accumulator, bounded deduplication, sealing, late-identity rules; H03 witnesses                                                                                                                                                                                 |
| SPG-H04 Registration and qualification                         | [I3 / H04](#i3--h04-registration-and-qualification): six-step order, separate snapshots, acceptance separate from settlement; H04 witnesses                                                                                                                                                                               |
| SPG-H05 Verdict, preflight, precedence                         | [I1 / H05](#i1--h05-typed-verdict-preflight-and-output-precedence): refined `LaneVerdict`, preflight split, precedence A–H; I7 table                                                                                                                                                                                      |
| SPG-H06 Finance lock separated from content decoding (pass 02) | [H01](#h01-authoritative-result-delivery-and-recovery) recovery in two transactions: content retrieval outside finance; metadata-only, finance-first validation as the delivery point; non-waiting content scope; the `reencodeIfOptionalBase` obligation. Also the file map, the H06 witnesses and the transaction trace |
| SPG-L01 `LaneVerdict` and stale references                     | I1 now reuses `execute-generation.ts:385-396`; realization references listed under the file map                                                                                                                                                                                                                           |
