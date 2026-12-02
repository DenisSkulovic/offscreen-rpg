# **FPC-D03 | Corrective implementation-readiness review**

Frozen planning candidate

**3906f065e40ce6c0fda4676fe7bc0ddc0667387d**

Remote branch HEAD

Exact match

Production baseline ancestry

Verified

Production changes since baseline

**0**

Review scope

**2 Changes · 7 tasks**

The [candidate comparison](https://github.com/DenisSkulovic/offscreen-rpg/compare/71dd72206117f5e2bc02784994660e946798f7ad...3906f065e40ce6c0fda4676fe7bc0ddc0667387d?utm_source=chatgpt.com) confirms that the planning candidate is exactly one commit ahead of the specified production baseline, modifying only planning and review documentation.

The persisted final-source verdict is therefore applicable without reopening the accepted financial-integrity decisions.

## **1. Corrective scope**

**IF-E1-21 · PostgreSQL authority**

H01 · Effective privileges

H02 · Fixture grants

H03 · Temporary schema

H04 · Authority census

3 tasks · Production authority and qualification fixtures

Shared fixture ownership and accepted source join

**IF-E1-22 · Qualification deadlines**

H05 · Timing and resource custody

4 tasks · Runner, SQL and native adapters

**Independent final source acceptance Pass 02**

Separate from native qualification release

The selected split is justified. The changes address distinct mechanisms, with genuine write collisions in `fixture-db.mjs` and `qualify.test.mjs`. Serial integration is appropriate; no new architectural committee is necessary.

## **2. Readiness verdict**

# **PARTIAL READY**

IF-E1-21

# **READY**

IF-E1-22

# **BLOCKED**

Tasks in ready Change

**3 / 7**

Proceed with IF21 once commissioned. Return IF22's remaining deadline and resource-custody decisions to the planner while IF21 is constructed.

IF21 is a sufficiently determined correction of the protected PostgreSQL authority boundary. IF22 has the right overall design, but its implementation contract still leaves consequential edge cases unresolved.

Neither Change requires a redesign of the underlying inference foundation.

## **3. Original finding closure assessment**

These are **planning-level dispositions**, not claims that the production defects have already been repaired.

| Original finding | Corrective plan                               | Disposition      |
| ---------------- | --------------------------------------------- | ---------------- |
| IF-SA-H01        | Exact effective privilege matrix              | Satisfied        |
| IF-SA-H02        | Correct fixture grants and real role crossing | Satisfied        |
| IF-SA-H03        | Temporary schema OID normalization            | Satisfied        |
| IF-SA-H04        | Complete authority census and strict decoding | Satisfied        |
| IF-SA-H05        | Absolute deadlines and resource custody       | Residual defects |

## **4. IF-E1-21: Protected PostgreSQL authority**

## **READY**

3 / 3 task cards

### **Effective privilege matrix**

The selected correction properly distinguishes a PostgreSQL table grant from its effective column privileges.

Example: finance table with table SELECT and column-specific UPDATEImmutable does not mean unreadable. Each effective privilege must be evaluated independently.

The original validator incorrectly rejected legitimate effective column SELECT privileges on immutable fields. The proposed replacement eliminates that contradiction without granting additional write authority.

The exact required matrix is coherent:

| Privilege                       | Runtime               | Operator                               |
| ------------------------------- | --------------------- | -------------------------------------- |
| Full-table SELECT               | 17 relations          | 17 relations                           |
| Table INSERT                    | 5 designated tables   | 3 designated tables                    |
| Column UPDATE                   | Shared mutable fields | Shared fields + scope revision pointer |
| Story SELECT                    | `id`, `owner_id`      | `id`, `owner_id`                       |
| User SELECT                     | `id`                  | `id`                                   |
| Table UPDATE                    | Denied                | Denied                                 |
| DELETE / TRUNCATE               | Denied                | Denied                                 |
| REFERENCES / TRIGGER / MAINTAIN | Denied                | Denied                                 |
| Sequence privileges             | Denied                | Denied                                 |
| Grant options                   | Denied                | Denied                                 |

Sources: [owning authority contract](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/work/changes/open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md?utm_source=chatgpt.com), [existing validator](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/storage.ts?utm_source=chatgpt.com#L348-L535), [IF21 execution contract](https://github.com/DenisSkulovic/offscreen-rpg/blob/3906f065e40ce6c0fda4676fe7bc0ddc0667387d/work/changes/open/inference-foundation/2026-12-01--if-e1-21-protected-authority-correction/EXECUTION.md?utm_source=chatgpt.com).

### **Adversarial authority checks**

| Counterexample                                       | Required outcome     | Packet |
| ---------------------------------------------------- | -------------------- | ------ |
| Immutable column inherits table SELECT               | Accept               |        |
| Allowed SELECT column gains REFERENCES               | Refuse               |        |
| Unrelated relation has only a column grant           | Refuse               |        |
| Nonpublic relation shares an allowed name            | Refuse excess rights |        |
| Third role participates in protected-role membership | Refuse               |        |
| Role owns a nonpublic schema or function             | Refuse               |        |
| Normal session reports temporary schema OID zero     | Accept               |        |
| Missing or malformed catalog facts                   | Refuse               |        |
| Otherwise allowed column has a grant option          | Refuse               |        |

The selected catalog strategy is bounded, schema-qualified and based on effective rights rather than incomplete raw ACL interpretation.

### **Real positive role crossing**

The packet also resolves a particularly important weakness in the previous proof: testing actual production authorization, not merely checking role declarations.

Actual runtime or operator connection

`runLocked` → advisory lock → catalog verification

Legitimate role

Business callback reached

`invalid-binding` for absent operation

Excess privileges

Callback refused

`not-authorized`

I verified that [`inspectOperationLocked`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/recovery.ts?utm_source=chatgpt.com#L1220-L1255) actually returns `invalid-binding` for an absent operation. This is a legitimate positive discriminator of the preceding authorization boundary.

The proposed replacement for the wrong-database test is also preferable to connecting to an ambient `postgres` database and assuming a particular authentication error.

### **IF21 task dispositions**

| Task | Responsibility                                 | Readiness       |
| ---- | ---------------------------------------------- | --------------- |
| T01  | Effective matrix and realistic fixtures        | Ready           |
| T02  | Strict catalog producer and locked-entry tests | Ready after T01 |
| T03  | Role grants and qualification discriminators   | Ready after T02 |

The temporarily incomplete private snapshot ABI between T01 and T02 is acceptable within the guarded Change worktree. It must not be published independently as accepted production source.

## **5. IF-E1-22: Qualification deadline correction**

## **PLANNER-BLOCKED**

2 High findings

The following decisions are sound and should be retained:

| Selected mechanism                             | Disposition           |
| ---------------------------------------------- | --------------------- |
| Monotonic absolute deadlines                   | Accepted              |
| Timer armed before invocation                  | Accepted              |
| Completion-time validation                     | Accepted              |
| Cumulative SQL execution allowance             | Accepted              |
| Synchronous subprocess timeout clamping        | Accepted              |
| Docker create acknowledgment capture           | Accepted              |
| Strict Docker absence evidence                 | Accepted              |
| Temporal rich command result adapter           | Accepted              |
| Separate cleanup authority                     | Accepted in principle |
| Absolute grace and terminal custody fencing    | Correction required   |
| Effects inside PostgreSQL resource acquisition | Correction required   |

The remaining problems concern the precise enforcement boundary, rather than the choice of monotonic timing itself.

## **6. Blocking findings**

### **IF-CR-H01 · PostgreSQL owner performs effects outside the proposed deadline guard**

High

IF22 · T02 · T04 proof dependency

**Source evidence:** [`docker.mjs:900–1107`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/tools/verification/resources/postgres/docker.mjs?utm_source=chatgpt.com#L900-L1107), [`docker.mjs:225–303`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/tools/verification/resources/postgres/docker.mjs?utm_source=chatgpt.com#L225-L303).

The shared Docker resource owner does not perform all its work through the injected command adapter.

After Docker readiness, it opens PostgreSQL connections directly using the injected `Client` constructor and executes a bootstrap transaction containing role creation, database ownership changes, schema ownership changes and grants.

The proposed timeout-clamped Docker adapter cannot intercept these operations.

Counterexample · illustrative setup deadline: 60 seconds

The new bootstrap mutation can begin after expiry without consulting the qualification deadline.

The outer runner correctly refusing a late result would prevent a false PASS. It would not establish the additional promised guarantee that no new fixture effects begin after expiration.

Passing a reduced `startupTimeoutMs` alone does not solve this. That parameter bounds the readiness loop, not every subsequent connection and bootstrap statement.

**Required planner correction**

Define the actual protected boundary for the shared owner's internal PostgreSQL operations.

My preferred correction is to retain the existing shared owner and use its injected `Client` seam to implement a fixture-local, deadline-aware connection and query adapter. Explicitly specify:

- Guards before connection establishment and new SQL statements.
- Remaining-time handling for accepted connection options.
- Independent permission for rollback and connection disposal.
- Preservation of acknowledged container identity when bootstrap refuses or becomes unsettled.
- No destructive release while an underlying admitted operation remains unresolved.

Alternatively, explicitly select the entire owner acquisition as one indivisible admitted operation and narrow the deadline guarantee accordingly. That would be a contract decision, not something T02 should infer.

**Required proof:** exercise the actual shared-owner acquisition sequence with injected PostgreSQL clients and commands. Advance the clock after readiness or connection acknowledgment but before bootstrap DDL. Verify that no unauthorized subsequent operation starts and that the container receipt remains recoverable.

Testing only a replacement implementation of `createPostgresDockerResource` cannot establish this property.

### **IF-CR-H02 · Absolute grace expiry is not a complete custody fence**

High

IF22 · T01 · T02/T03 control consumers

**Source evidence:** [`qualify.mjs:341–420`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/tools/verification/suites/packages/inference/qualify.mjs?utm_source=chatgpt.com#L341-L420), [IF22 execution contract §1](https://github.com/DenisSkulovic/offscreen-rpg/blob/3906f065e40ce6c0fda4676fe7bc0ddc0667387d/work/changes/open/inference-foundation/2026-12-01--if-e1-22-qualification-deadline-correction/EXECUTION.md?utm_source=chatgpt.com).

The new completion-time check closes the original timer-starvation defect at the execution deadline. However, the proposed state machine does not completely resolve the equivalent race at the end of settlement grace.

Counterexample · synchronous work starves both timers

**Question left unresolved:** does the completion handler still own cleanup when the acknowledgment arrives after both absolute boundaries?

The contract currently says that a completion observed after the phase deadline transitions to expired and may run acknowledged late-acquisition cleanup. It also says that work unresolved after grace is no longer runner-owned.

Those instructions need an explicit precedence rule when timers have not executed, when an acknowledgment is observed after grace, and when callbacks arrive between the unsettled verdict and the final journal snapshot.

The current journal facade mutates custody state directly. A run-wide fence only after finalization does not define the earlier phase-level ownership transfer.

**Required planner correction**

Freeze the completion and custody transitions using actual monotonic observations, independently of timer callback order.

| Completion observed                       | Required disposition                                                         |
| ----------------------------------------- | ---------------------------------------------------------------------------- |
| Before execution deadline                 | Normal completion                                                            |
| At or after deadline, before grace expiry | Timeout; settled; preserve acknowledgment and use authorized bounded cleanup |
| At or after grace expiry                  | Timeout; no automatic continuation under expired phase authority             |
| After ownership fence                     | No mutation of finalized runner custody or verdict                           |

For the third row, explicitly decide how an acknowledgment already visible to the runner is recorded for reconciliation, without treating it as permission for detached cleanup.

Also define the fresh cleanup control passed to registry callbacks, including the owned-Run disposer, rather than accidentally reusing an aborted acquisition or execution control.

The phase transition must distinguish:

- Whether the original work settled.
- Whether its result was acknowledged.
- Whether cleanup remains authorized.
- Whether cleanup actually succeeded.
- Whether qualification was timely.

These are separate facts.

**Required proof:** use the real bounded runner with an injected clock to cross both deadlines without firing either timer. Include late acquisition acknowledgment, rejection, cleanup completion, obsolete journal callbacks and a backward/invalid clock during an active phase.

All cases must terminate with a coherent refusal or failure disposition. No orphaned promise, false release record or newly authorized destructive cleanup.

## **7. Actual command adapter compatibility**

The source-level integration approach is feasible. A replacement infrastructure architecture is unnecessary.

| Interface                    | Actual behavior                               | Review                         |
| ---------------------------- | --------------------------------------------- | ------------------------------ |
| Docker `runBounded`          | Calls injected `run(command,args)`            | Compatible                     |
| Docker resource planning     | Synchronous command results                   | Preserve                       |
| Docker resource creation     | Commands plus injected PG Client              | H01                            |
| Docker release               | Identity check, removal, absence verification | Compatible with strict adapter |
| Temporal namespace creation  | Synchronous injected rich `run` result        | Compatible                     |
| Temporal namespace admission | Rechecks target and exact namespace identity  | Compatible                     |

The particularly important Docker defect is real: [`verifyContainerAbsent`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/tools/verification/resources/postgres/docker.mjs?utm_source=chatgpt.com#L393-L406) interprets a failed inspection as evidence of absence. The proposed local cleanup adapter correctly prevents command timeout, refusal or unrelated inspection errors from becoming a successful deletion receipt.

The Temporal owner, by contrast, already distinguishes clean success from exact name-specific absence. Its existing parser should remain authoritative.

Sources: [Docker command seam](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/tools/verification/resources/postgres/docker.mjs?utm_source=chatgpt.com#L50-L71), [Docker release](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/tools/verification/resources/postgres/docker.mjs?utm_source=chatgpt.com#L596-L686), [Temporal namespace owner](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/infra/platform/temporal/namespaces.mjs?utm_source=chatgpt.com#L173-L283).

### **Nonblocking refinement**

**IF-CR-M01 · Preserve owner-specific command timeout defaults.**

The platform command owner defaults to 15 seconds, whereas the general qualification command adapter permits 60 seconds. Preserve the platform-specific default when injecting the native adapter, subject to the smaller remaining phase budget.

This is a bounded resource-governance refinement, not a separate architecture or readiness gate. Assign it to IF22 T02/T03 and the lasting qualification timing contract.

## **8. Complete task readiness**

| Change | Task                   | Disposition        |
| ------ | ---------------------- | ------------------ |
| IF21   | T01 · Effective matrix | READY              |
| IF21   | T02 · Catalog producer | READY              |
| IF21   | T03 · Role fixture     | READY              |
| IF22   | T01 · Runner deadlines | BLOCKED H02        |
| IF22   | T02 · SQL control      | BLOCKED H01/H02    |
| IF22   | T03 · Native control   | Dependency-blocked |
| IF22   | T04 · Joined proof     | Dependency-blocked |

I found no independent reason to redesign T03's native composition. Its construction nevertheless depends on the corrected shared deadline and cleanup-control ABI.

## **9. Qualification obligations preserved**

SQL segments

# **25 / 25**

Preserved in plan

0 executed

Native groups

# **5 / 5**

Preserved in plan

0 executed

Migrations and roles

1

Historical import

2

Composite budgets

4

Reservation and dispatch

4

Settlement and claims

6

Legacy exclusion

2

Crash and deadline

6

Native groups

native-direct

NOT RUN

native-read

NOT RUN

native-unbound

NOT RUN

native-replacement-replay

NOT RUN

native-cancel

NOT RUN

The actual [qualification registry](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/tools/verification/suites/packages/inference/qualify.mjs?utm_source=chatgpt.com#L25-L95) matches the proposed retained counts and grouping.

Neither packet removes a difficult discriminator. The scoped qualification semantics are also preserved: scoped success remains PARTIAL, never full qualification PASS.

### **Timing limits**

| Boundary                       | Preserved limit |
| ------------------------------ | --------------- |
| Overall suite                  | 1,800 s         |
| Cleanup reserve                | 60 s            |
| SQL setup                      | 60 s            |
| Cumulative SQL group execution | 120 s           |
| SQL release                    | 30 s            |
| Native setup                   | 90 s            |
| Native Run                     | 150 s           |
| Native cancellation group      | 300 s           |
| Native close                   | 60 s            |
| Settlement grace               | 10 s            |

There is no requirement that all worst-case phase durations must fit simultaneously within the suite ceiling. Actual measured execution and honest refusal to launch further work are the appropriate mechanisms.

## **10. Repository review worksheet**

| Dimension                         | IF21 | IF22 |
| --------------------------------- | ---- | ---- |
| G0 · Repository and authority     | PASS | PASS |
| G1 · Source and interface mapping | PASS | FAIL |
| G2 · Frozen decisions             | PASS | FAIL |
| G3 · Task executability           | PASS | FAIL |
| G4 · Parent dispatch              | PASS | FAIL |
| G5 · Dependencies and isolation   | PASS | PASS |
| G6 · Assigned proofs              | PASS | FAIL |
| G7 · Cost and closure             | PASS | PASS |

All seven actual task cards and both execution contracts, source maps and proof assignments were reviewed.

The investigation used the repository's review policy, readiness procedure, governing agent instructions and durable-operations engineering guidance. The chosen correction retains existing owners rather than introducing a new general-purpose deadline framework or rewriting shared infrastructure.

## **11. Recommended execution route**

#### **Construction lane**

**Commission IF21**

T01 → T02 → T03

Focused source review and join

#### **Planning lane**

**Correct IF22**

Resolve H01 + H02

Focused readiness Pass 02

IF22 construction and join

**Final independent source acceptance**

H01–H05 actual implementation closure

Separately authorized SQL and native qualification

There is no reason to idle IF21 while correcting IF22's planning documents. Their construction must remain serial, but planning and construction need not be.

## **12. SHA-bound review receipt**

Independent readiness · Pass 01

## **PARTIAL READY**

3906f065e40ce6c0fda4676fe7bc0ddc0667387d

Critical

# **0**

High

# **2**

Medium

# **1**

Architecture ratification

Preserved

Financial-integrity dispositions

Preserved

Qualification release

Withheld

Review persistence

Pending

&#x20;Copy readiness receipt

### **Evidence limitations**

This review used SHA-bound remote repository reads. Local dirty paths, installed dependency resolution and actual test execution were not observed. I verified the declared custody package dependencies and its nine schema exports, but did not independently resolve every story-persistence export. IF21's existing stop condition for unavailable schema imports remains applicable.

The legacy dated session-minutes path returned 404 at the baseline. No session entry or review document was written. Exhaustive compatibility with subsequent main integration is outside this focused review.

The two new High findings, their proposed corrections and the Medium refinement are independent reviewer judgments, not owner-approved implementation decisions.

**Suggested session entry, not persisted:** D03 corrective readiness Pass 01: IF21 READY; IF22 planner-blocked on internal PostgreSQL acquisition deadline enforcement and absolute grace custody fencing. Preserve all prior accepted financial dispositions and 25/5 qualification obligations. Correct IF22 planning in parallel with separately commissioned IF21 construction.

**Final recommendation:** authorize IF21 construction independently. Send only IF-CR-H01 and H02 back to the planner for a narrow corrective pass. Do not reopen the inference architecture or repeat the complete seven-card review.
