## **IF-E1-10 | Independent pre-merge source review**

**Scope:** settlement, accounting, generation claims and affected IF-E1-09 dispatch behavior. Review date: 30 November 2026.

### **1. Candidate identity**

All three remote branch heads have been independently resolved.

| Reference                             | Verified HEAD                                                                                                                       |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `main`                                | [`0607e7dd`](https://github.com/DenisSkulovic/offscreen-rpg/commit/0607e7ddf77cd8c861667281bf9253ad3222a07c?utm_source=chatgpt.com) |
| `implementation/inference-foundation` | [`bf3eaee9`](https://github.com/DenisSkulovic/offscreen-rpg/commit/bf3eaee9910aff0cdf3cc3056e0caa7e9c726b73?utm_source=chatgpt.com) |
| `change/if-e1-10-settlement-claims`   | [`b42257c4`](https://github.com/DenisSkulovic/offscreen-rpg/commit/b42257c48d839d58c07598b97de10c79ccb15b63?utm_source=chatgpt.com) |

# **3**

Commits ahead

# **0**

Commits behind

# **14**

Changed files

The [full candidate comparison](https://github.com/DenisSkulovic/offscreen-rpg/compare/bf3eaee9910aff0cdf3cc3056e0caa7e9c726b73...b42257c48d839d58c07598b97de10c79ccb15b63?utm_source=chatgpt.com) has the specified integration target as its exact merge base. The [corrective comparison](https://github.com/DenisSkulovic/offscreen-rpg/compare/b2014e89edda34650d918f24f8fb25701d980367...b42257c48d839d58c07598b97de10c79ccb15b63?utm_source=chatgpt.com) is one commit affecting 11 files.

The candidate identity and ancestry gates are satisfied. Local worktree status is unobservable through read-only GitHub access.

### **2. Verdict**

REVISE

**Source integration blocked**

The corrective candidate is materially better than the defective checkpoint. However, the remaining defects concern financial correspondence, the actual provider-to-custody ABI and recovery authority. These are source-level problems, not missing native PostgreSQL certification.

**Do not join&#x20;**`b42257c48d839d58c07598b97de10c79ccb15b63`**.**

### **3. What the correction successfully resolves**

| Reviewed behavior                                        | Disposition                     |
| -------------------------------------------------------- | ------------------------------- |
| Request window consumes one request at settlement        | PASS                            |
| Operation request not charged twice                      | PASS                            |
| Normal money and token settlement arithmetic             | PASS                            |
| Overlapping windows do not multiply supplier expense     | PASS                            |
| Representable consumption over reservation retained      | PASS, normal representable case |
| Allocation set cardinality and structural identity       | Partial correction              |
| Main financial-write CAS failures throw                  | PASS                            |
| Native dispatch identity and original receipt commitment | Substantially corrected         |
| Exclusive generation ownership lookup on both axes       | PASS, core mechanism            |
| Complete observation and recovery boundary               | REVISE                          |

The first-charge test is no longer merely an accounting simulation. It invokes `createSettlementPort().finishAttempt()` and examines the mutated transaction fixture, including account, run, operation, window and allocation records.

**First-charge conservation**

Operation money envelope: 39,630 µUSD

Before settlement

19,815

19,815

After settlement

37,230

Unallocated

Pending

Actual: 2,400

Operation requests actual**1 → 1**

Request window actual**0 → 1**

Request window pending**1 → 0**

Source-inspected fixture assertions, not independently executed SQL evidence.

The core accounting algorithm should be preserved. Another wholesale settlement rewrite is unnecessary.

### **4. Blocking findings**

All source anchors below refer to the frozen corrective candidate. Paths are relative to `packages/commerce/usage-custody/` unless otherwise specified.

#### **IF-E1-10-SR-H01 | HIGH · Incomplete reservation correspondence**

**Anchors:** [allocation-correspondence.ts:137–183](https://github.com/DenisSkulovic/offscreen-rpg/blob/b42257c48d839d58c07598b97de10c79ccb15b63/packages/commerce/usage-custody/src/allocation-correspondence.ts?utm_source=chatgpt.com#L137-L183), `dispatch.ts:978–986`, `settlement.ts:640–648`, `attempts.ts:893–967`.

The validator still lacks the actual attempt reservation vector.

| Quantity                         | Example |
| -------------------------------- | ------- |
| Plan operation envelope          | 39,630  |
| Attempt reservation              | 19,815  |
| Incorrect allocation reservation | 10,000  |
| Incorrect window pending         | 10,000  |

This combination passes the settlement correspondence validator. It also passes dispatch validation, which does not check window pending equality at all.

The joined predecessor explicitly persists `reservationMicrousd` and the other four attempt reservation metrics. These are available authoritative values, not quantities that need to be inferred.

**Required correction:** Validate all four relationships:

- Window envelope equals the plan entry envelope.
- Allocation reservation equals the attempt reservation for its metric.
- Window pending equals that same reservation at dispatch and settlement.
- Operation pending equals the outstanding attempt reservation, except the already-consumed request quantity following dispatch.

Maintain the distinction between envelope and child reservation.

**Proof:** Reject independently corrupted and jointly corrupted allocation/window quantities. Include the real dispatch and settlement paths, with no permit or financial mutation on rejection.

#### **IF-E1-10-SR-H02 | HIGH · Actual provider ABI incompatibility**

**Anchors:** [settlement.ts:262–271](https://github.com/DenisSkulovic/offscreen-rpg/blob/b42257c48d839d58c07598b97de10c79ccb15b63/packages/commerce/usage-custody/src/settlement.ts?utm_source=chatgpt.com#L262-L271), `authority.ts:246–257`, `contracts.ts:143–157`, `generation-claims.ts:312–342`, and `packages/ai/inference/src/providers/openrouter/normalize.ts:16–18,51–63`.

Two concrete incompatibilities exist at the already-joined IF-E1-05 boundary.

| Field                 | Registered / custody    | Actual adapter |
| --------------------- | ----------------------- | -------------- |
| Provider identity     | `openai`                | `OpenAI`       |
| Partial issuer        | Required nullable field | Absent         |
| Partial generation ID | Required nullable field | Absent         |

`routeAnomaly()` directly compares the reported provider against the base provider used by the authority registry. Consequently, a legitimate E1 response can become a charged failure and stop the lane.

For an unknown observation carrying a valid generation ID, the missing partial identity fields are `undefined`. The claim validator treats these as contradictory rather than absent.

**Required correction:** Implement the exact registered base-provider-to-returned-provider mapping without weakening provider matching. Reconcile the adapter's partial-facts ABI to the accepted explicit-null contract. Preserve identical canonical digest preimages across both owners.

**Proof:** Feed actual `normalizeCompletion()` output into the real settlement port for one valid E1 response and one incomplete-metering response with a valid ID. The former delivers; the latter establishes the exclusive claim and retains exposure.

Synthetic matching strings are insufficient here.

#### **IF-E1-10-SR-H03 | HIGH · Invalid or incomplete evidence can acquire durable ownership**

**Anchors:** `settlement.ts:657–743`, [generation-claims.ts:194–253,312–342](https://github.com/DenisSkulovic/offscreen-rpg/blob/b42257c48d839d58c07598b97de10c79ccb15b63/packages/commerce/usage-custody/src/generation-claims.ts?utm_source=chatgpt.com#L312-L342), `observation-validation.ts:182–243`.

Claim insertion and partial-evidence persistence happen before complete known-usage validation.

For example, an observation with input 10, generated 5 and total 16 can persist its contradictory metering as first-known evidence. A subsequent correctly normalized observation with total 15 then conflicts with that immutable known field.

Additionally, an unknown observation without an external ID bypasses the partial-evidence persistence path entirely. This is a real adapter case: `normalizeCompletion()` preserves metering when header/body identity cannot be reconciled.

An unexpected issuer can also acquire ownership before the route-anomaly check.

**Required correction:** Validate and bound identity and independently trustworthy fields before ownership establishment. Never persist invalid required metering as established facts. Preserve valid partial evidence even when no generation ID is claimable. Require the registered issuer before claim acquisition.

Validate normalized decimal representation and bounded static codes. Supplier cost conversion remains owned by IF-E1-05.

**Proof:** Real-port cases for invalid totals followed by compatible evidence, wrong issuer, missing ID with valid partial metering, malformed cost representation and noncanonical or oversized evidence.

#### **IF-E1-10-SR-H04 | HIGH · Recovery and runtime settlement authority are not separated**

**Anchors:** `settlement.ts:623–624,772–844,925–973,1195–1223`, `storage.ts:78–94`, IF-E1-11 `CHANGE.md` and T02.

The runtime settlement method accepts both completion and lookup evidence. It also accepts an uncertain attempt into the normal delivery path.

A concrete sequence:

Dispatched attempt

**Unknown outcome**

Operation uncertain; account/lane stopped

Later known-valid completion

Delivered; operation reopened

Forbidden transition

Furthermore, `finishAttemptLocked()` is private and inaccessible to the planned IF-E1-11 recovery owner. The existing public settlement port uses a runtime-only method gate.

IF-E1-11 cannot implement its assigned protected settlement using the existing seam without editing outside its packet ownership or duplicating financial logic.

**Required correction:** Expose the private shared transaction implementation to the authorized recovery owner, not to the public package consumer. Enforce completion-only runtime authority and existing-claim-only protected reconciliation. Reconciliation must never establish new ownership, deliver successful content or reopen the operation.

**Proof:** Reject runtime lookup, lookup without an existing claim, and uncertain-to-delivered transitions. Demonstrate protected known-charge reconciliation without a new claim or successful result.

#### **IF-E1-10-SR-H05 | HIGH · Remaining post-mutation refusal and protective-write gaps**

**Anchors:** `settlement.ts:657–676,730–743,870–888,384–404,911–919`, `storage.ts:933–963`.

After claim insertion or partial-evidence mutation, settlement arithmetic failure still returns a normal refusal at line 742.

`runLocked()` commits normally returned callback values. It does not interpret a nested refusal as a rollback instruction.

Thus an invalid accounting partition can commit claim/evidence changes without completing either settlement or the explicit uncertain transition.

Cumulative representational overflow is also not handled according to the accepted custody contract: a representable individual charge that overflows cumulative actual counters needs bounded retained evidence and a protective hold where those writes remain possible.

The protective funding, lane and operation updates additionally omit the prescribed affected-row checks in several branches.

**Required correction:** Precompute financial updates before irreversible settlement mutations. Make unexpected post-write failures throw. Treat intentional uncertainty and representational overflow as explicit, internally consistent protective transitions. Apply exact affected-row assertions to those transitions too.

Do not globally change `runLocked()` to roll back all refusals.

**Proof:** Inject a post-claim accounting failure and a cumulative bigint overflow. Distinguish thrown rollback from committed protection. Assert that an unsuccessful protective update cannot be reported as a successful uncertain transition.

Actual PostgreSQL rollback remains IF-E1-16.

#### **IF-E1-10-SR-H06 | HIGH · Historical replay is not complete across the guarded-consumer seam**

**Anchors:** `settlement.ts:518–520,565–620`, `observation-validation.ts:460–529`, `attempts.ts:609–658,703–735`.

Direct settlement replay correctly prefers the stored charged-failure outcome over a known-valid incoming observation. That correction should remain.

However:

- Closed operations are refused before exact settled replay is examined.
- The joined `reserveAttempt()` path requires an open operation before examining the existing attempt's terminal outcome.
- A charged failure moves the operation to `held`, making that exact saved outcome unreachable through the normal guarded replay sequence.
- Settled replay checks stored result hashes against each other, but does not compare the incoming known-valid result against the persisted delivered result or fully reconcile the stored failure code with its receipt.

The second issue is a predecessor seam contradiction exposed by IF-E1-10's new held settlement state, not grounds for reopening an unrelated predecessor audit.

**Required correction:** Separate exact historical receipt retrieval from fresh-effect eligibility. Verify the complete immutable terminal commitment before returning the saved outcome. Never mint a reservation or dispatch permit through this path.

**Proof:** Settle a known-valid observation as an overrun failure, then replay through both settlement and the predecessor's terminal-reservation path. Require the same stored failure, zero new financial writes and no permit. Include closed historical replay and contradictory persisted receipt/result fields.

### **5. Test evidence assessment**

The reported **98/98 passing tests are credible as an agent execution receipt**, but their coverage is narrower than the accompanying proof description.

| Test evidence                             | Assessment                                   |
| ----------------------------------------- | -------------------------------------------- |
| First-charge settlement fixture           | Meaningful                                   |
| Request and overlapping-window arithmetic | Meaningful                                   |
| Known-invalid charge settlement           | Meaningful                                   |
| Delivered duplicate write neutrality      | Meaningful                                   |
| Exclusive claim collisions                | Meaningful                                   |
| Complete allocation correspondence        | Missing discriminators                       |
| Actual locked dispatch correspondence     | Not established by existing dispatch doubles |
| Known-valid charged-failure replay        | Pure helper proof only                       |
| SQL locking and rollback                  | Deferred correctly                           |

In particular, `test/dispatch.test.ts:187–252` supplies predetermined `runLocked()` results without executing the actual locked dispatch callback. These tests are useful for permit lifecycle behavior but cannot demonstrate the newly corrected allocation validation.

`test/observation-validation.test.ts:216–232` tests the replay decision helper. It does not establish that the real settlement port returns the stored charged failure. The proof receipt overstates this particular coverage.

### **6. Non-blocking findings**

| ID     | Severity | Finding and durable owner                                                                                                                                                            |
| ------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SR-M01 | Medium   | `settlement.test.ts:1293–1334` manually constructs a settled replay record without complete corresponding financial state. Improve fixture realism under IF-E1-16's replay proof.    |
| SR-L01 | Low      | `settlement.test.ts:1412–1417` checks only initial fixture values, not actual pre-settlement result accessibility. Replace or rename under IF-E1-14's guarded-consumer verification. |

Record these in the affected technical or code-adjacent owner. Neither requires another review iteration by itself.

### **7. Integration disposition**

Critical findings

# **0**

High findings

# **6**

Medium findings

# **1**

Low findings

# **1**

IF-E1-09: remains joined

IF-E1-10: correction required

IF-E1-11 and dependent consumers

IF-E1-16: existing native proof boundary preserved

Keep the next correction focused on the six findings. The selected architecture and accounting equations do not require reconsideration. Unrelated eligible Changes need not stop.

**Review limitations:** This was a read-only, SHA-bound source inspection using GitHub file retrieval and commit comparison. I inspected the changed production modules and relevant test paths and contracts; I did not independently execute the suite or perform a local exhaustive diff/test run. Local worktree state remains unobserved. No Git mutation, SQL/native execution, provider request or spending occurred. This verdict has not been persisted in the repository.

**Final verdict: REVISE.** The accounting core is now substantially sound, but its correspondence, receipt and recovery boundaries are not yet safe enough to release to dependent implementation Changes.