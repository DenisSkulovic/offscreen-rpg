# **Independent Implementation-Readiness Committee**

**FPC-D06 | Durable Story Execution E1**

Pass 01 · 30 November 2026 · Independent, read-only review

## **1. Verified review identity**

| Item                            | Verified value                                                                                                                      |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Repository                      | `DenisSkulovic/offscreen-rpg`                                                                                                       |
| Integration branch              | `main`                                                                                                                              |
| Frozen construction candidate   | [`9c327058`](https://github.com/DenisSkulovic/offscreen-rpg/commit/9c3270582f2618e2141fae6d918fedf382e8ab57?utm_source=chatgpt.com) |
| Observed remote main HEAD       | `9c3270582f2618e2141fae6d918fedf382e8ab57`                                                                                          |
| Ratified architecture reference | [`46ced04f`](https://github.com/DenisSkulovic/offscreen-rpg/commit/46ced04f1a68f4238a55e8223a0a68fdb48d0e38?utm_source=chatgpt.com) |
| Candidate ancestry              | 6 commits ahead, 0 behind architecture reference                                                                                    |
| Candidate versus main           | Identical                                                                                                                           |
| Local worktree state            | Unobserved                                                                                                                          |
| Review authority                | Read-only; no implementation or operational commission                                                                              |

The [candidate comparison](https://github.com/DenisSkulovic/offscreen-rpg/compare/46ced04f1a68f4238a55e8223a0a68fdb48d0e38...9c3270582f2618e2141fae6d918fedf382e8ab57?utm_source=chatgpt.com) confirms the construction candidate descends from the specified architecture. The changed-file inventory contains all sixteen D6 Changes, each with a front door, task cards, source map and proof document.

Current [AGENTS.md](https://github.com/DenisSkulovic/offscreen-rpg/blob/9c3270582f2618e2141fae6d918fedf382e8ab57/AGENTS.md?utm_source=chatgpt.com) and [CHATGPT.md](https://github.com/DenisSkulovic/offscreen-rpg/blob/9c3270582f2618e2141fae6d918fedf382e8ab57/CHATGPT.md?utm_source=chatgpt.com) establish the applicable review authority and the distinction between construction readiness, dependency release, qualification permission and owner commission.

The committee will not treat an unexecuted native proof, by itself, as a planning defect. It will treat an indispensable but unspecified proof mechanism or transaction decision as a potential planner blocker.

## **2. Authority and scope verification**

**The architecture ratification is valid.** The persisted independent pass 02 establishes DEFENDED at the specified architectural revision, with all three original High findings closed. The owner acceptance and permanent package documentation carry that decision forward.

| Architectural finding | Construction obligation                                                                |
| --------------------- | -------------------------------------------------------------------------------------- |
| D6-AC-H01             | Separate local and native identity domains throughout codecs, SQL and native transport |
| D6-AC-H02             | Prior durable start reservation, positive observation fencing and permanent binding    |
| D6-AC-H03             | Authentic invocation provenance before historical publication disclosure               |

These decisions are binding inputs to this review. Their architectural validity is not being reconsidered.

The selected component remains an isolated, provider-free PostgreSQL and Temporal execution fixture. It does not activate the actual game, Storyteller, Library, inference provider or ordinary Worker deployment.

Construction Changes

# **16**

All four packet documents inspected per Change

Actual task cards

# **40**

One to three tasks per Change

Component acceptance obligations

# **A1–A8**

NOT RUN

Joint integration obligations

# **J1–J4**

HELD

The decomposition is fundamentally sensible. In particular, the separation of schema declarations, generated migrations, transactional custody, native transport and disposable qualification avoids several expensive forms of implementation coupling.

The material readiness problems are concentrated at the interfaces between these Changes. A correct architectural requirement is not necessarily a sufficiently determined implementation instruction.

## **3. Overall committee verdict**

# **REVISE**

Construction candidate `9c3270582f2618e2141fae6d918fedf382e8ab57`

Critical

# **0**

High

# **9**

Medium

# **3**

Low

# **1**

4 READY

12 PLANNER-BLOCKED

Includes two dependency-gated Ready Changes. No Changes commissioned.

**The defended architecture stands.** The construction submission requires a coordinated corrective pass, primarily to settle executable interfaces and proof composition before delegating transactional implementation.

The nine High findings do not represent nine new architectural problems. They are places where the selected architecture has not yet been translated into sufficiently determined source instructions.

## **4. Individual Change verdicts**

R = READY. D = READY, dependency-gated. B = PLANNER-BLOCKED.

The verdict assesses each Change's own obligations, rather than automatically marking every descendant of a blocked Change defective.

| Change                         | Tasks | Verdict | Blocking findings |
| ------------------------------ | ----- | ------- | ----------------- |
| D6-E1-01 Package contracts     | 3     | R       | None              |
| D6-E1-02 Managed outbox        | 1     | R       | None              |
| D6-E1-03 Custody schema        | 2     | D       | None              |
| D6-E1-04 Registry migration    | 2     | D       | None              |
| D6-E1-05 Fixture admission     | 2     | B       | H01               |
| D6-E1-06 Fixture authority     | 3     | B       | H01, H02, H06     |
| D6-E1-07 Execution kernel      | 3     | B       | H01, H03, H04     |
| D6-E1-08 Dispatch custody      | 3     | B       | H03, H04          |
| D6-E1-09 Invocation custody    | 2     | B       | H02, H03          |
| D6-E1-10 Terminal chain        | 2     | B       | H03               |
| D6-E1-11 Publication recovery  | 3     | B       | H03, H05          |
| D6-E1-12 Native dispatch       | 2     | B       | H04, H05          |
| D6-E1-13 Workflow profile      | 3     | B       | H03, H08          |
| D6-E1-14 Qualification harness | 3     | B       | H06–H09           |
| D6-E1-15 SQL proof             | 3     | B       | H04–H06           |
| D6-E1-16 Native joint proof    | 3     | B       | H06, H08, H09     |

The four Ready Changes constitute an independently useful foundation of ten tasks. They may become available for separate owner commission without waiting for correction of unrelated downstream contracts.

D6-E1-03 and 04 remain subject to their ordinary predecessor and shared-migration ownership requirements.

## **5. Material blocking findings**

### **D6-E1-IR-H01 | Owner status replay lacks an exact evidence representation**



High

&#x20;Affected: 05 T01, 06 T01, 07 T01/T03, downstream status transitions.



**Evidence**

`CONTRACT.md §3` requires `FixtureAuthorityPort.mark` to consume exact `StatusEvidence`, including a native Run or a reason, with expected-version CAS, exact replay without increment and no terminal regression.

`SCHEMA.md §1` and `CONSTRUCTION.md §8` give `fixture_operation` a phase, version, capture and publication fields, but no retained status evidence distinguishing the exact previously accepted Run or reason.

06 T01 instructs the agent to implement exact replay. The proposed schema does not establish how that comparison is performed.

Consider:

**First transition:** `parked(unreserved-native)`

Owner becomes held, version increments.

Exact replay

Same evidence, no increment.

Crossed evidence

Different reason or identity, not necessarily replay.

The proposed owner row cannot independently distinguish these histories using phase and version alone.

The same issue applies to repeated `bound` evidence for different native Run identities.

**Consequence:** The implementation agent must choose whether phase equality, D06's private execution evidence or additional retained owner evidence determines idempotency. Those alternatives produce different transaction predicates and version behavior.

**Required planner correction**

Specify the exact evidence comparison owner, storage or transactional lookup, legal status transition matrix, CAS behavior and same-evidence versus changed-evidence outcomes. Preserve publication as absorbing and do not duplicate authoritative facts unnecessarily.

Freeze that decision before 05 declares the fixture schema. Assign actual SQL discriminators for same-phase/different-evidence transitions.

This is a construction-resolution finding, not a requirement for a new production status subsystem.

### **D6-E1-IR-H02 | The owner stage-effect interface cannot prove the required prior presentation**



High

&#x20;Affected: 06 T02, 09 T01/T02.



**Evidence**

06 T02 requires:

> settle fixed read or stage, require exact prior presented read binding

But the accepted `FixtureAuthorityPort.settleEffect(tx, binding, reservation)` receives only the binding and exact reservation. The reservation contains the invocation ID, request digest and owner receipt ID.

The fixture's owner-effect relation retains its own request and value evidence. D06's presentation evidence belongs to `story_execution_invocation`.

The owner implementation is assigned before the D06 invocation implementation and is not given a frozen source dependency, exact presentation parameter or explicit prior-presentation lookup contract.

**Consequence:** A worker can silently weaken the requirement to checking a settled read, invent a new parameter, or acquire a D06 invocation lock from the wrong position in the lock hierarchy.

**Required planner correction**

Decide precisely which layer validates presentation and which independently validates the owner-issued read receipt and value. Freeze the applicable parameters, original request comparison, transaction ownership and lock position.

The downstream agent must know exactly how the stage reservation binds to the preceding presented read without inventing another authority protocol.

Assign a negative with a correctly settled but unpresented read, as distinct from a missing or malformed read.

### **D6-E1-IR-H03 | Refusal propagation and phase-changing replay are underdetermined**



High

&#x20;Affected: 07 T01/T02, 08 T03, 09, 10, 11, 13 T01/T02.



There are two connected defects in the shared execution/error contract.

**Actual managed DB behavior**

The existing `packages/db/src/transaction/execute.ts` and `transaction/errors.ts::classifyDatabaseError` establish that ordinary application exceptions raised inside a managed transaction can emerge as `DatabaseTransactionError` with category `application` and the original error in `cause`.

The packets specify `CustodyRefusal`, safe reason codes, retryable pending binding, retryable DB categories and native nonretryable Activity failures. They do not settle the translation at the actual managed transaction boundary.

A direct `instanceof CustodyRefusal` check outside that boundary is insufficient.

**Replay after the mutation's own phase transition**

`CONSTRUCTION.md §2` requires `lockNative` to enforce the current phase. `SCHEMA.md §3.5` also requires exact immutable-stage replay, including after an unknown commit.

| Activity        | Successful mutation changes                 | Lost response retry must establish                   |
| --------------- | ------------------------------------------- | ---------------------------------------------------- |
| Freeze terminal | Executing → sealing or terminal disposition | Original delivery, not a second freeze               |
| Save result     | Sealing → result-ready                      | Original result, not fresh result mutation           |
| Prepare/present | Immutable saved evidence                    | Exact original evidence subject to current authority |

The universal phase predicate and exact replay obligations lack a sufficiently explicit per-method ordering.

**Consequence:** A valid native retry may become a permanent application failure, or a worker may loosen phase predicates generally to make replay work. Either breaks a selected guarantee.

**Required planner correction**

Freeze the managed-transaction-to-Activity refusal mapping, including exact recognition of wrapped trusted refusals, bounded safe error content, pending-binding retry, transient DB errors and unknown generic failures.

For every phase-changing method, specify immutable identity checks, replay lookup, current disclosure/authority/deadline predicates, fresh-mutation predicate and returned receipt. Include non-success terminal classification and Workflow return/stop semantics.

Publication's separately defended historical disclosure path must remain distinct.

Required proof includes a real managed transaction that emits the intended typed refusal, a committed phase-changing mutation whose response is lost, and a crossed retry that must not benefit from exact replay.

### **D6-E1-IR-H04 | Dispatch and transport lack one executable observation-to-reservation protocol**



High

&#x20;Affected: 07 T03, 08 T01–T03, 12 T01/T02, 15 dispatch proof.



`CONSTRUCTION.md §3` provides the intended method names:

`recordObservation`, `reserveStart`, `snapshot`, `parkExpired`, `handoff`, `acknowledge`.

It provides the evidence variants and much of the correct algorithm. However, the actual cross-Change output types, evidence association and transition results remain underdetermined.

In particular, `reserveStart(snapshot, notice)` does not express how the server knows that this snapshot is associated with a qualifying negative observation. An initialized snapshot with no recorded positive fact is not itself a negative observation.

The contract also requires positive evidence to become sticky **before additional native RPCs**, but the boundary between discovery, durable recording and exact verification is not frozen as callable transport operations.

The existing Temporal client and outbox source support the intended mechanism. Neither supplies this D06-specific protocol automatically.

**Required planner correction**

Freeze the exact trusted dispatch and transport interfaces, including:

- Detached snapshot identity, version, reservation and deadline fields.
- Negative observation association, exact operation/notice correspondence and stale-evidence rejection.
- Initial discovery versus candidate verification, including the sticky-positive commit between them.
- Zero-snapshot positive behavior even when a later reserved snapshot exists.
- Postreservation permit consumption, clock/budget interpretation, actual settlement and returned outcome.
- Handoff and conditional ACK result types.

These must be sufficient for 08 and 12 to implement independently without either designing the other's protocol.

15 must distinguish an arbitrary current snapshot from a valid negative observation and verify that neither a crossed notice nor stale negative can mint an unauthorized permit.

### **D6-E1-IR-H05 | Observation and publication recovery share an unresolved scheduling contract**



High

&#x20;Affected: 11 T03, 12 T02, 15 reconciliation proof.



The selected schema has one `due_at` field together with separate observation and publication counters, deadlines and reservation coordinates.

`CONSTRUCTION.md §4` defines `reserveObservation`, `applyBoundObservation`, `reservePublication` and `publish`. The latter requires an exact saved `Result`.

What remains insufficiently specified is the complete mapping between the due-row selector, observation results, publication-only eligibility, acquisition of the exact result reference and the next due action.

A particularly important counterexample occurs when the observation horizon expires while an eligible publication-only recovery window remains open.

If the executor clears `due_at` because observation expired, valid publication work can be stranded. If it continues acquiring observation reservations because publication is due, it can violate the observation bound.

**Required planner correction**

Define the exact reconciliation action/result discriminants and a transition table for `due_at`, observation count/horizon, publication count/horizon/token and current phase.

Cover terminal evidence, unavailable history, incomplete result, eligible complete result, consumed permit, unknown reservation commit, confirmed publication rollback, historical success, revocation and budget exhaustion.

Specify which transaction selects the exact immutable result for publication-only work and how the relay distinguishes that from native observation work.

No second queue or replacement scheduler is requested. The accepted single-row bounded mechanism is sufficient once its construction semantics are explicit.

### **D6-E1-IR-H06 | Indispensable fault injection is not connected to an executable fixture interface**



High

&#x20;Affected: 06 T03, 14 T03, 15 T03, 16 T01/T02.



The proof allocation correctly demands real transaction and native failure-boundary evidence. `CONSTRUCTION.md §5` selects postcommit response suppression, test-only fault barriers and actual rollback after scene insertion.

The available write routes do not establish how all these injections are reached.

For example, wrapping `Database.transaction` and throwing after its returned promise resolves demonstrates lost acknowledgement. It cannot demonstrate rollback **after the real scene insertion but before the encompassing transaction commits**.

That insertion belongs to `owner-publication.mjs`, constructed in 06. The later fault controller belongs to 14. The SQL proof owner in 15 cannot rewrite the already constructed fixture publication implementation under its permitted paths.

Similarly, the native A-after-later-head case requires the actual retry attempt to remain controllable while the continuation completes. Suppressing the first Activity response is necessary but does not itself provide control over the next scheduled attempt.

**Required planner correction**

Freeze a test-only composition and fault-control interface with explicit injection owners, scenario identity, original operation/Activity coordinates, one-shot matching, awaited barrier behavior, release and failure cleanup.

Distinguish these proof edges:

| Injection edge                  | Required real evidence                            |
| ------------------------------- | ------------------------------------------------- |
| Before transaction              | No transaction mutation                           |
| After insert, before commit     | Actual rollback of owner and D06 changes          |
| After confirmed commit          | Durable state exists despite caller failure       |
| After accepted native start     | Actual native Run exists despite lost response    |
| Before a later Activity attempt | Controlled exact retry without deadline extension |

Assign any indispensable fixture-side hook or adapter integration to its actual earlier owner. Freeze the scenario-module interface consumed by 15/16.

Do not introduce a production fault-injection surface.

### **D6-E1-IR-H07 | Exact port-forward admission requires a decided verification algorithm**



High

&#x20;Affected: 14 T01.



The proposed manifest and disposable DB custody are substantially better specified than ordinary local integration tests.

However, `CONSTRUCTION.md §6` and 14 T01 require verification that an existing PID/start-ticks/loopback forward is the owned forward to the exact dev Temporal service.

The supplied actual source anchor, `infra/platform/common/commands.mjs::assertPlatformTarget`, verifies the platform target. It is not by itself proof that the listener on port 7233 belongs to that process and forwards to that service.

The existing Temporal endpoint namespace verification provides important subsequent corroboration, but it does not replace the required pre-mutation forward admission predicate.

**Consequence:** The implementation agent must invent a security-sensitive resource identification procedure, or reduce verification to a manifest assertion and port reachability.

**Required planner correction**

Identify the applicable actual forward ownership source or freeze the local verification procedure, including expected process command/arguments, explicit cluster context, service target, process incarnation, loopback listener ownership and refusal on ambiguous evidence.

Map the checks to their order relative to namespace creation and DB setup. Define exactly which explicit disposable authorization permits the fixed runtime-role grants.

Missing operator-provisioned resources remain a later qualification gate. Missing decisions about how to admit those resources are the present blocker.

### **D6-E1-IR-H08 | Normal and proof-only Worker profiles lack a complete artifact/admission handoff**



High

&#x20;Affected: 13 T03, 14 T03, 16 T01/T03.



The existing build-bundle source is oriented toward the synthetic Worker, including its specific package composition and resource assertions. The new isolated builder correctly cannot simply inherit those acceptance assumptions.

The packets establish two distinct future native profiles:

**Ordinary E1 fixture**

Fixed opening/continuation Workflow, complete registered fixture Activity set, admitted normal bundle.

**Negative proof only**

Separate Workflow bundle and queue, actual publish Activity only, intentionally wrong native origin.

14 constructs the fixed host and admission composition before 16 constructs the proof-only bundle. Yet 16 must launch that separate profile through an admitted lifecycle, reuse the genuine custody publication wrapper against the saved normal route and preserve normal profile isolation.

The common artifact receipt, verifier and test-only alternate profile entrypoint are not frozen sufficiently for the assigned file ownership.

**Required planner correction**

Specify the exact receipt format, artifact paths, resource closure checks, pinned resolution evidence, verifier ownership and host admission interface for both explicitly allowed profiles.

Determine how the negative-only Worker receives the actual publish adapter without acquiring the normal fixture's full effect surface. Preserve the same admitted namespace and original saved result route while changing only the native origin under test.

Ensure the required earlier interfaces are owned by 13/14, and the proof-only consumer by 16. The normal host must not acquire an arbitrary profile switch.

The proof must establish that an exact valid result reaches the intended provenance check. Independently vary Run, namespace, Workflow type and Activity coordinates at the applicable native/adapter tier, rather than counting a generic malformed-input rejection as all four discriminators.

### **D6-E1-IR-H09 | Native Run custody is incomplete at qualification shutdown**



High

&#x20;Affected: 14 T03, 16 T01–T03.



The proposed host correctly tracks RPC and database borrowers, stops new claims, awaits actual settlement and avoids closing connections under active borrowers.

However, process-local quiescence and native execution settlement are different facts.

A successful native start whose response was lost can leave an actual Workflow execution present after the local Worker generation has stopped. An intentionally unbound test Run may also remain live in the owned namespace.

The existing native qualification source distinguishes owned Runs and ambiguous submissions. The new proof runner does not completely specify the corresponding Run custody and cleanup outcomes.

**Local Worker stopped**

Process and generation settlement

**Client RPC settled**

Local request/connection custody

**Remote Run settled?**

Requires separate exact native evidence

**Required planner correction**

Freeze the qualification-only owned Run and ambiguous-start inventory, actual terminal verification, permitted exact-Run interruption operations and cleanup order.

If a native submission cannot be reconciled or an owned Run cannot be established as settled within the applicable cleanup boundary, retain an unresolved journal disposition and fail qualification rather than claiming success.

Do not delete namespace/history, terminate foreign Runs, manufacture terminal evidence or add a public cancellation capability.

## **6. Task-level paper execution**

The following records the result for all 40 actual cards. A satisfactory individual card may remain undispatchable because its Change contains another blocker.

| Change | Task | Paper-execution result                                                                                             |
| ------ | ---- | ------------------------------------------------------------------------------------------------------------------ |
| 01     | T01  | Private package scaffold, three exports and dependency boundaries determined.                                      |
| 01     | T02  | Exact pure identity and tuple parsing determined.                                                                  |
| 01     | T03  | Canonical byte/digest codec and independent golden vectors determined.                                             |
| 02     | T01  | Managed claim/current/ACK/defer implementation determined against existing outbox.                                 |
| 03     | T01  | Physical columns, execution constraints and native identity distinction determined.                                |
| 03     | T02  | Invocation/delivery relationships, pair constraints and composite FKs determined.                                  |
| 04     | T01  | Registry composition and dependency ownership determined.                                                          |
| 04     | T02  | Additive generation, history preservation and no-op verification determined.                                       |
| 05     | T01  | Fixture declaration must await exact owner status evidence decision, H01.                                          |
| 05     | T02  | Opening/choice admission algorithm substantially determined; verify corrected schema predecessor.                  |
| 06     | T01  | Exact status replay and version semantics unresolved, H01.                                                         |
| 06     | T02  | Prior presented-read authority mapping unresolved, H02.                                                            |
| 06     | T03  | Publication algorithm determined; indispensable rollback injection seam missing, H06.                              |
| 07     | T01  | Typed refusal propagation through actual managed DB unresolved, H03.                                               |
| 07     | T02  | Fresh phase versus immutable replay predicate unresolved, H03.                                                     |
| 07     | T03  | Initialization mostly determined; exact snapshot and evidence handoff missing, H04.                                |
| 08     | T01  | Reservation algorithm selected; qualifying negative evidence interface missing, H04.                               |
| 08     | T02  | Sticky observation algorithm selected; exact cross-call evidence custody unresolved, H04.                          |
| 08     | T03  | Binding invariant sound; exact callable handoff and pending-refusal propagation unresolved, H03/H04.               |
| 09     | T01  | Preparation and reservation selected; owner/read-presentation seam unresolved, H02.                                |
| 09     | T02  | Settlement and presentation selected; replay/refusal and stage-authority mapping unresolved, H02/H03.              |
| 10     | T01  | Immutable delivery selected; exact phase-changing replay and refusal disposition unresolved, H03.                  |
| 10     | T02  | Body/seal/result progression selected; result-ready replay unresolved, H03.                                        |
| 11     | T01  | Historical provenance and disclosure ordering determined; shared refusal contract required.                        |
| 11     | T02  | Atomic publication and confirmed permit semantics substantially determined.                                        |
| 11     | T03  | Due-work and recovery-action scheduling unresolved, H05.                                                           |
| 12     | T01  | Native SDK mechanism supported; discovery/verification/settlement interface unresolved, H04.                       |
| 12     | T02  | One-iteration relay/reconciler depends on unresolved executable contracts, H04/H05.                                |
| 13     | T01  | Fixed deterministic Workflow sequence selected; exact failure/replay path unresolved, H03.                         |
| 13     | T02  | Actual Activity-context provenance supported; refusal translation unresolved, H03.                                 |
| 13     | T03  | Separate bundle selected; artifact admission handoff unresolved, H08.                                              |
| 14     | T01  | Manifest and exclusive DB identity design substantially determined; forward admission unresolved, H07.             |
| 14     | T02  | Disposable migration/role setup determined subject to explicit permission mapping, H07.                            |
| 14     | T03  | Composition, fault controls, alternate proof profile and native shutdown interfaces incomplete, H06/H08/H09.       |
| 15     | T01  | Actual migration/catalog/outbox proof construction sufficiently specified.                                         |
| 15     | T02  | Dispatch and reservation tests depend on correction of exact evidence/fault interfaces, H04/H06.                   |
| 15     | T03  | Invocation/publication/recovery proof requires corrected scheduler and injection seams, H05/H06.                   |
| 16     | T01  | Physical stream observation supported; native historical replay and proof-profile composition incomplete, H06/H08. |
| 16     | T02  | Same-Run replacement selected; controlled interruption and remote settlement contracts incomplete, H06/H09.        |
| 16     | T03  | Integrated journey and closure checks allocated; corrected profile/custody required, H08/H09.                      |

### **Findings explicitly not raised**

Several potentially concerning matters survived paper execution and source inspection.

The pure codec's use of `TextEncoder` is supported by the pinned Temporal SDK's `packages/worker/src/workflow/vm-shared.ts::injectGlobals`. It is not an unsupported Node-only Workflow dependency.

The fixed Activity IDs are feasible in SDK 1.24.0: the actual Workflow scheduling implementation uses `options.activityId` when provided.

The actual managed database API supports the selected worker/read-committed/no-automatic-retry policy and the required transaction callback model.

The existing outbox can retain its legacy relay unchanged while adding a dedicated managed subpath. No destructive outbox redesign is necessary.

The three custody table families and composite FK structure do not require the real D04 domain schema to exist.

## **7. Source and pinned dependency review**

The planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427` is three commits behind the construction candidate, with zero reverse divergence. The comparison returned no changed non-document source paths outside `work/`.

Relevant inspected source owners include:

| Actual source                                                                 | Established fact                                                      |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `packages/outbox/src/relay.ts`, `schema.ts`, `enqueue.ts`, manifest           | Existing lease and legacy ACK behavior; additive managed API feasible |
| `packages/db/src/database.ts` and transaction policy/execute/attempt/errors   | Managed SQL ownership, rollback and error classification              |
| `packages/db/src/migrate.ts`, `config.ts`                                     | Existing migration and DB configuration entrypoints                   |
| `tools/db-migrations` registry/config/manifest                                | Existing declaration registry and generation ownership                |
| `packages/domain/storyteller-developer/src/client-primitives.ts`              | Actual native Run identity handling                                   |
| Temporal Runtime `host.ts`, `client.ts`                                       | Existing lifecycle and client-only connection composition             |
| Worker `src/build-bundle.ts`, synthetic Workflow/profile and client execution | Existing bundle specialization and runtime isolation                  |
| `infra/platform/temporal/namespaces.mjs`                                      | Strict fresh namespace creation and process-local admission           |
| Platform target commands and native qualification sources                     | Actual target verification and existing qualification precedents      |

### **Physical native transport discriminator**

The selected diagnostics-channel strategy is technically supported by independently inspected pinned external source.

**Temporal SDK v1.24.0**

Actual start request construction, default retry interceptor selection, Activity context and explicit Activity ID behavior inspected.

[Workflow client](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/client/src/workflow-client.ts?utm_source=chatgpt.com) · [Connection](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/client/src/connection.ts?utm_source=chatgpt.com)

**grpc-js 1.14.4**

Transport uses HTTP/2 session.request. grpc.enable_retries=0 selects NO_RETRY and maximum one attempt.

Verified transport blob `a1cca59e` and retrying-call blob `61ff58fa`.

**Node v24.19.0**

Actual HTTP/2 stream start notification follows native stream initialization. Created and started notifications are distinct.

[Node HTTP/2 implementation](https://github.com/nodejs/node/blob/v24.19.0/lib/internal/http2/core.js?utm_source=chatgpt.com#L838-L846) · blob `9fc16d41`

This supports counting actual locally started HTTP/2 streams rather than merely counting high-level SDK calls.

It does **not** prove that the local installed dependency graph matches the reviewed pins, that diagnostics are emitted as expected in the qualification environment, or that a started stream was accepted remotely.

Actual server history and durable SQL evidence remain indispensable.

## **8. Cross-Change scheduling analysis**

The recorded dependency graph is acyclic. Its critical path is primarily the execution kernel, dispatch, invocation, publication, native composition and qualification chain.

Simplified current dependency graph

Ready or dependency-gated

Planner-blocked

The table below and repository register own exact edges; the diagram simplifies redundant dependencies.

### **Exact predecessor audit**

| Change | Recorded predecessors | Assessment                                         |
| ------ | --------------------- | -------------------------------------------------- |
| 01, 02 | None                  | Valid independent roots                            |
| 03     | 01                    | Actual package/schema dependency                   |
| 04     | 03                    | Actual declaration dependency                      |
| 05     | 01, 02                | Actual fixture/transaction dependency              |
| 06     | 05                    | Actual fixture schema dependency                   |
| 07     | 01, 02, 03            | Actual shared kernel prerequisites                 |
| 08     | 07, 02                | Actual execution/outbox prerequisites              |
| 09     | 07, 06, 08            | Actual custody and authority prerequisites         |
| 10     | 09                    | Actual invocation evidence prerequisite            |
| 11     | 10, 08, 06            | Actual complete chain and authority prerequisites  |
| 12     | 11, 05, 02            | Actual dispatch/recovery composition prerequisites |
| 13     | 11, 12, 05            | Actual native adapter composition prerequisites    |
| 14     | 04, 06, 11, 13        | Actual harness dependencies                        |
| 15     | 14                    | Actual disposable fixture harness                  |
| 16     | 15, 14                | Reasonable final suite assembly; see M02           |

### **Safe scheduling after explicit commission**

01 and 02 are independently dispatchable. Following 01's verified join, 03 may proceed. Following 03, 04 may proceed.

Do not wait for the fixture-authority correction merely to construct the independent portable package or private SQL declarations.

The later 04/05 lockfile collision is genuine. It must remain serialized even though neither necessarily needs the other's functional source.

06 and 07 have potentially independent file ownership once their corrected contracts and prerequisites are frozen. No parallel child execution inside a Change is currently authorized by the packet.

**Shared migration coordination requires special attention.** Other Designs are constructing migrations concurrently. D6-E1-04 must use the actual applicable registry, journal and snapshot state at its owned generation boundary. A migration ordinal or snapshot generated on a stale divergent registry is not automatically safe merely because its Git diff merges.

No constituent Change may join `main` directly.

## **9. A1–A8 proof allocation audit**

The acceptance matrix itself is complete at the selected component scope. The material issue is executability of several assigned proofs, not disappearance of their architectural requirements.

| Gate                     | Assigned proof owners | Allocation judgment                                                  | Execution |
| ------------------------ | --------------------- | -------------------------------------------------------------------- | --------- |
| A1 Contracts/scope       | 01, 13, 16            | Complete; artifact closure affected by H08                           | NOT RUN   |
| A2 Outbox/migration      | 02–04, 15             | Complete                                                             | NOT RUN   |
| A3 Execution SQL         | 07, 08, 15, 16        | Allocated; exact observation/fault protocol requires correction      | NOT RUN   |
| A4 Effects/terminal      | 05, 06, 09, 10, 15    | Allocated; owner presentation/replay seams require correction        | NOT RUN   |
| A5 Publication           | 06, 10, 11, 15, 16    | Allocated; fault and recovery execution routes require correction    | NOT RUN   |
| A6 Native transport/host | 12–14, 16             | Physical counter feasible; admission/profile/fault routes incomplete | NOT RUN   |
| A7 Native recovery       | 11, 12, 14, 16        | Allocated; reconciliation and Run custody require correction         | NOT RUN   |
| A8 Integrated fixture    | 14, 16                | Allocated; actual safe composition requires correction               | NOT RUN   |

### **Required discriminating evidence**

The corrective planner should preserve the following distinctions rather than merely adding more tests.

A1

**Native v7 versus local v4**

A valid native identity must survive exact tuple and SQL roundtrip; the same identity is invalid in a local-ID field.

A3

**Matching native Run without reservation**

Actual matching start, zero durable reservation, sticky park, null bound Run, zero effects and conditional ACK.

A4

**Settled but unpresented evidence**

Correct owner read receipt exists; stage eligibility must still honor the selected presentation predicate.

A5

**Historical exact result with crossed provenance**

Valid original result reaches genuine authority check; denial does not alter published scene, version or receipt.

A6

**Physical submission versus accepted Run**

Count actual started streams independently of SDK method calls and actual server acceptance.

A7

**Incomplete versus complete immutable envelope**

Incomplete execution holds. Complete eligible result permits only publication recovery, never a new invocation.

Proof construction and actual qualification execution must remain distinct. The required SQL and native evidence cannot be replaced by mock tests, successful compilation or favorable source review.

The 30-minute suite ceiling, 12-minute scenario ceiling, actual 10-minute native horizon and 60-second cleanup observation remain binding. If a native timing discriminator cannot be achieved within those bounds, record failed evidence rather than extending the runtime contract opportunistically.

## **10. Deferred findings**

These are new construction-readiness dispositions, separate from the six retained architectural Medium findings and one Low finding.

| ID           | Severity | Finding and disposition                                                                                                                                                                                                                                                                                                                  |
| ------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D6-E1-IR-M01 | Medium   | Several late task reading routes are large relative to the repository's bounded-worker target. Shared `CONSTRUCTION.md` alone is approximately 3,900 words. Refine materially affected routes during the High correction, without manufacturing another documentation layer. Owner: construction planner.                                |
| D6-E1-IR-M02 | Medium   | 16 depends on the entire 15 Change. The complete assembled suite needs both, but not every native proof source edit necessarily consumes every SQL proof module. Reconsider only where an actual safe cost reduction exists. No mandatory rescheduling. Owner: construction register.                                                    |
| D6-E1-IR-M03 | Medium   | The larger qualification cards combine several substantial executable outcomes. Their task count is low, but actual implementation effort may be much larger than the normal Change guideline suggests. After settling H06–H09, reconsider bounded assignments without splitting atomic safety mechanisms. Owner: qualification planner. |
| D6-E1-IR-L01 | Low      | Repeated lifecycle boilerplate increases packet length without adding per-task engineering information. Future packet hygiene improvement; no current blocking consequence. Owner: packet authoring standards.                                                                                                                           |

The committee does not require the Medium or Low findings to be eliminated before correction acceptance.

## **11. Execution economics**

The construction strategy is directionally aligned with the repository's November 27 owner decision.

Tasks per Change

# **2.5**

Average, calculated from 40 / 16

Maximum task count

# **3**

Below the repository's strong default limit

The problem is not excessive task fragmentation. It is that several small-looking cards contain consequential cross-component decisions that would become expensive investigations when attempted by a cheap implementation worker.

The qualification cards are particularly exposed.

An inexpensive agent should be able to implement a previously selected fault controller, not discover what a valid fault controller would have to expose after six predecessor Changes have already landed.

Likewise, the relay agent should consume a frozen server protocol, not negotiate the semantics of negative evidence and postcommit permits with the SQL implementation agent.

Correct the shared contracts once, propagate the precise postconditions to the affected cards, and retain the existing serial bounded-worker strategy. Do not solve these findings by asking the coordinator to conduct a second architecture review.

No credible implementation-duration, token-consumption or financial savings measurement exists yet.

## **12. G0–G7 readiness receipt**

| Dimension                   | Verdict                         | Diagnostic                                                                                                          |
| --------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| G0 Repository and authority | PASS                            | Exact remote candidate and ratified architecture resolved; commission remains absent                                |
| G1 Source truth             | FAIL                            | High-impact existing mechanisms inspected; qualification forward and cross-Change source mappings remain incomplete |
| G2 Decisions closed         | FAIL                            | H01–H05 establish unresolved executable decisions                                                                   |
| G3 Child context            | FAIL                            | Material interface and proof-control decisions remain delegated implicitly                                          |
| G4 Parent dispatch          | FAIL, partial Ready             | 01–04 have a legal readiness route; affected Changes require correction                                             |
| G5 Dependencies/concurrency | PASS with deferred observation  | Acyclic graph, genuine dependencies and named shared writers                                                        |
| G6 Assigned proof           | FAIL                            | Acceptance gates retained, but indispensable proof construction routes remain unresolved                            |
| G7 Economics/closure        | PASS with deferred observations | Isolated joins, bounded workers and staged proof appropriate; late cards warrant bounded refinement                 |

Local worktree ownership, installed dependency identity, generated migration output and actual runtime availability were not observed.

Source examination does not establish those facts. The committee has not independently executed PostgreSQL, Temporal, migration generation, bundle compilation or tests, and has not performed an exhaustive local installed-dependency audit.

Those limitations prohibit runtime acceptance, but do not invalidate the source-grounded findings above.

## **13. Retained architectural dispositions and exclusions**

All original six Medium and one Low dispositions remain active.

| Architecture disposition                       | Retained owner/boundary                      |
| ---------------------------------------------- | -------------------------------------------- |
| M01 Fixture ABI is not agent ABI               | CONTRACT, J1/J2                              |
| M02 Raw native payload and artifact            | RECOVERY, A6                                 |
| M03 Public status mapping                      | Real D04/D09, J1                             |
| M04 Limits of interruption and recovery proof  | A3/A6/A7 and future Worker/DER qualification |
| M05 Actual generated SQL                       | SCHEMA, A2                                   |
| M06 Identical choice key across distinct bases | A4/A8, J1                                    |
| L01 Historical superseded wording              | Frozen dossier and normal archival           |

The construction correction must not reopen these as architectural blockers solely because they remain deferred.

### **Joint obligations remain held**

J1

Real domain and Library authority

HELD

J2

Real Storyteller and Core composition

HELD

J3

Authenticated browser integration

HELD

J4

Funded inference and financial custody

HELD

No new provider integration, financial operation, production adapter, ordinary Worker profile, deployment, actual application activation or public cancellation is authorized by this verdict.

## **14. Corrective review boundary**

The next planner correction should resolve all nine High findings in one coherent construction revision.

The preferred correction owners are the existing shared `CONSTRUCTION.md`, permanent contracts where materially necessary, affected `TASKS.md` and `SOURCE-MAP.md` routes, proof assignments and the existing construction register.

Do not create a shadow construction plan or a second scheduling ledger.

The focused corrective committee should:

1. Verify the corrected SHA and affected diff.
2. Repeat the affected task-level simulations against the frozen interfaces.
3. Verify status, invocation, reservation, replay and recovery consistency across all affected owners.
4. Verify that fault, artifact, admission and native cleanup interfaces are executable through the assigned paths.
5. Check directly introduced regressions while preserving valid unaffected readiness evidence.

No new comprehensive architecture defense is required unless the corrective planner materially changes the ratified architecture itself.

## **15. Final SHA-bound decision and persistence**

# **REVISE**

D6-E1 construction readiness · Pass 01

Architecture

DEFENDED / RATIFIED

Whole construction batch

REVISE

Independently Ready

**01–04**

Planner-blocked

**05–16**

Commission

**NOT AUTHORIZED**

A1–A8

**NOT RUN**

J1–J4

**HELD**

Reviewed construction SHA:

`9c3270582f2618e2141fae6d918fedf382e8ab57`

Retained architectural authority:

`46ced04f1a68f4238a55e8223a0a68fdb48d0e38`

**Custodian persistence destination:**

`work/changes/open/durable-story-execution/committee/readiness-01.md`

The complete verdict is delivered inline for persistence. Repository files were not modified.

Proposed session-minutes entry, also not persisted:

> FPC-D06 E1 independent construction-readiness pass 01 at 9c327058: REVISE, 0 Critical/9 High/3 Medium/1 Low. Changes 01–04 independently Ready, including dependency-gated 03/04; 05–16 planner-blocked. Ratified architecture unchanged. Coordinated correction of executable custody, recovery and qualification interfaces required. A1–A8 NOT RUN; J1–J4 HELD. No implementation or operational commission.

**Committee conclusion:** the architecture is sufficiently defended. The independent foundational construction is ready. The remaining batch is not yet sufficiently resolved to delegate safely and economically to implementation agents.