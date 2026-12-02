# **D08 E1 | Independent corrective readiness review | Pass 02**

## **1. Candidate verification**

Remote HEAD matches submitted candidate

**DenisSkulovic/offscreen-rpg**

implementation/authenticated-api-web-integration

[d28ddebe9abe8af477eeed6a3d60d3e43abd0363](https://github.com/DenisSkulovic/offscreen-rpg/commit/d28ddebe9abe8af477eeed6a3d60d3e43abd0363?utm_source=chatgpt.com)

# **1**

Commit ahead

# **0**

Commits behind

# **12**

Changed files

The [candidate comparison](https://github.com/DenisSkulovic/offscreen-rpg/compare/5f1ff25656b9398c96553b8887841982989ea7ab...d28ddebe9abe8af477eeed6a3d60d3e43abd0363?utm_source=chatgpt.com) establishes a direct, documentation-only successor to Pass 01. No production source changed.

The persisted independent Pass 01 verdict and current `AGENTS.md` and `CHATGPT.md` have been retrieved from the exact candidate.

Review scope is restricted to the five residual High findings, their affected task and proof contracts, and consequential cross-Change dependencies. The previously closed serving-target finding and ratified architecture remain outside the reopened scope.

## **2. Independent verdict**

# **READY**

Corrective implementation-readiness · Pass 02

# **5/5**

High findings closed

# **0**

Remaining blockers

# **12/12**

Task cards ready

H01 · Session custody CAS

CLOSED

H02 · Absolute deadline propagation

CLOSED

H03 · Shutdown settlement and lock handoff

CLOSED

H04 · Actual compiled-helper proof

CLOSED

H05 · Direct Service response ABI

CLOSED

All five residual High findings are sufficiently resolved at construction-packet level. I found no new material contradiction requiring another planner iteration.

**R01 and R02 are ready for commissioning. R03 is ready, dependency-gated on both.**

## **3. Findings closure**

### **H01 | Stale authority overwriting session custody**

CLOSED · R01 T02 · C2

The revised contract resolves the actual failure in [`parkSelectedEnvironment`](https://github.com/DenisSkulovic/offscreen-rpg/blob/1990a421c2070db107f3428483692e1a27386fed/tools/dev-environments/src/domain/dev-environment-session.mjs?utm_source=chatgpt.com#L1641-L1695) and the insufficient prior-record comparison in `writeEnvironmentSessionVerified`.

The packet now specifies exact prior-session comparison under the held lock, distinguishes owned operational failure from authority loss, covers existing failure writers, and assigns actual lifecycle negative tests.

Importantly, it does not pretend that cooperative locking provides filesystem CAS against a noncooperating external writer.

### **H02 | Absolute deadline propagation**

CLOSED · R02 T03 + R03 T01/T04 · C4/C6

The actual nested timeout problem in [`readCapacity`](https://github.com/DenisSkulovic/offscreen-rpg/blob/1990a421c2070db107f3428483692e1a27386fed/tools/api-integration/scripts/d08-native-owner.mjs?utm_source=chatgpt.com#L1185-L1328), inventory collection and Docker image resolution is now addressed by an explicit shared deadline ABI.

Ordinary operation budget

# **30 seconds maximum**

Nested windows cannot extend the original deadline.

Post-open admission

**≤ 15s**

Fault settlement

**≤ 10s**

\\[ t\_{command}=\min(t\_{local\ cap},t\_{remaining}) \\]

The clock starts before initial scope observation. Every nested physical command receives the remaining budget, including previously uncapped Docker resolution. Late successful returns cannot authorize further effects.

Fake-clock tests are assigned to both the host contract and physical adapter implementation. No material timeout decision remains delegated to the worker.

### **H03 | Shutdown settlement and replacement lock**

CLOSED · R02 T02/T03 + R03 T02/T03/T04 · C4/C7

This was the most consequential residual finding. The revised contract now resolves it rather than merely restating the desired outcome.

**Original lock A**

1. Persist exact fault-uncertain intent.
2. Observe original blocked borrower.
3. Release A and initiate owned stop CLI.

**Stage 1: fault transport**

≤ 10s fault window

4. Observe actual occupied drain start.
5. Terminate original borrower and release transaction.
6. Host verifies clean helper transport completion.

**Stage 2: owner settlement**

Separate 180s stop budget

7. Verify actual drain order, CLI exit and parked S2.
8. Acquire replacement lock B.
9. Compare exact durable uncertain receipt.

**Replacement lock B**

fault-uncertain → disabled

One verified final receipt CAS

I checked the proposed sequence against the actual [`runNative`](https://github.com/DenisSkulovic/offscreen-rpg/blob/1990a421c2070db107f3428483692e1a27386fed/tools/api-integration/scripts/d08-native.mjs?utm_source=chatgpt.com#L76-L169), receipt writer and [`acquireSlotOperationLock`](https://github.com/DenisSkulovic/offscreen-rpg/blob/1990a421c2070db107f3428483692e1a27386fed/tools/dev-environments/src/domain/dev-worktree-registry.mjs?utm_source=chatgpt.com#L207-L249) interfaces.

The replacement-lock identity, held-state validation, ticket binding, receipt equality and failure dispositions are explicitly determined.

The composed offline discriminator is particularly important: R03 must exercise the actual runner, host operation, receipt writer and physical adapter logic together, rather than injecting successful settlement booleans.

Actual shutdown timing remains a native qualification question. The packet correctly requires a non-PASS result if the necessary evidence cannot be observed in time.

### **H04 | Actual child-side settlement proof**

CLOSED · R02 T03 · C4

The correction reaches the actual defects in [`runFault`](https://github.com/DenisSkulovic/offscreen-rpg/blob/1990a421c2070db107f3428483692e1a27386fed/tools/api-integration/test/helpers/d08-native-fixture.ts?utm_source=chatgpt.com#L864-L970) and `runFixtureCommand`, not merely the host frame validator.

The required success ordering is now:

ROLLBACK

Client release

Pool close

released

Any failed step prevents positive terminal settlement.

Actual compiled-helper tests enter the real admitted command state machine through a private resource seam. Replacement borrowers, failed rollback, failed resource closure, watchdog expiry and invalid command ordering all have assigned negative evidence.

No new production execution surface or live database permission is needed.

### **H05 | Direct Service producer-consumer ABI**

CLOSED · R02 T03/T04 · C4/C5

The revised closed observation schema addresses the actual shortcomings of [`runHttp`](https://github.com/DenisSkulovic/offscreen-rpg/blob/1990a421c2070db107f3428483692e1a27386fed/tools/api-integration/test/helpers/d08-native-fixture.ts?utm_source=chatgpt.com#L343-L396) and the weak browser-side Service discriminator.

| Responsibility                        | Assigned owner |
| ------------------------------------- | -------------- |
| Actual bounded response observation   | T03            |
| Exact host envelope validation        | T03            |
| Strict UTF-8 and 4096-byte body limit | T03            |
| Header and byte-count negative tests  | T03            |
| Canonical response classification     | T04            |
| Mandatory direct Service contrasts    | T04            |

The consumer no longer has to invent missing header evidence, accept truncated response text or treat any non-200 response as successful authorization proof.

The producer, validator and consumer contracts are aligned.

## **4. Per-Change dispositions**

**D08-E1-R01**

READY

Lifecycle custody · 4 tasks

**D08-E1-R02**

READY

Native proof custody · 4 tasks

**D08-E1-R03**

READY

Physical composition · 4 tasks · Dependency-gated

**Native qualification**

HELD

Separate source acceptance and live-operation authorization required.

### **Task-card dispositions**

| Task    | Readiness                |
| ------- | ------------------------ |
| R01 T01 | READY · preserved        |
| R01 T02 | READY · H01 closed       |
| R01 T03 | READY                    |
| R01 T04 | READY                    |
| R02 T01 | READY · preserved        |
| R02 T02 | READY · H03 closed       |
| R02 T03 | READY · H02–H05 closed   |
| R02 T04 | READY · H05 closed       |
| R03 T01 | READY · dependency-gated |
| R03 T02 | READY · dependency-gated |
| R03 T03 | READY · dependency-gated |
| R03 T04 | READY · dependency-gated |

All intra-Change task dependencies remain serial. R01 and R02 retain disjoint lasting write scopes.

## **5. Original finding reconciliation**

| Original defect                       | Packet disposition |
| ------------------------------------- | ------------------ |
| R-H01 Lifecycle fences                | CLOSED             |
| R-H02 Owner and inventory custody     | CLOSED             |
| R-H03 Native serving target           | CLOSED · preserved |
| R-H04 Transport and fault settlement  | CLOSED             |
| R-H05 Browser and HTTP discriminators | CLOSED             |
| R-H06 Physical native composition     | CLOSED             |

The previous Low finding `D08-R-IR-L01`, concerning interchanged proof-table headings, is also corrected in all three `PROOF.md` files.

All unrelated historical deferred findings remain unchanged.

## **6. Review worksheet**

| Gate                        | Result |
| --------------------------- | ------ |
| G0 Repository and authority | PASS   |
| G1 Source truth             | PASS   |
| G2 Decisions closed         | PASS   |
| G3 Child dispatchability    | PASS   |
| G4 Parent dispatch          | PASS   |
| G5 Dependency and isolation | PASS   |
| G6 Assigned proof           | PASS   |
| G7 Cost and closure         | PASS   |

The primary reviewed [corrective contract](https://github.com/DenisSkulovic/offscreen-rpg/blob/d28ddebe9abe8af477eeed6a3d60d3e43abd0363/work/designs/archive/authenticated-api-web-integration/implementation-record/CORRECTIVE-CONSTRUCTION.md?utm_source=chatgpt.com), revised task cards, source maps and proof assignments provide sufficiently determined implementation routes.

No further architectural or readiness committee is warranted on this candidate.

## **7. Recommended execution sequence**

After verdict persistence and explicit commission

**R01**

T01 → T02 → T03 → T04

**R02**

T01 → T02 → T03 → T04

**Serialized source joins**

Verify both predecessor receipts

**R03**

T01 → T02 → T03 → T04Composed offline proof

**Independent source acceptance**

Two independent implementation tracks are appropriate, subject to actual worktree and cross-Design collision checks. There is no need to delay R02 until R01 finishes.

## **8. SHA-bound review receipt**

| Field                                                         | Value                                      |
| ------------------------------------------------------------- | ------------------------------------------ |
| Review date                                                   | 2026-12-01                                 |
| Role                                                          | Independent corrective readiness reviewer  |
| Candidate                                                     | `d28ddebe9abe8af477eeed6a3d60d3e43abd0363` |
| Source baseline                                               | `1990a421c2070db107f3428483692e1a27386fed` |
| Architectural authority                                       | `eaa59a7a5f9b4115a1289283255fab1fb45142a5` |
| Verdict                                                       | **READY**                                  |
| Critical / High / Medium / Low remaining in corrective review | **0 / 0 / 0 / 0**                          |
| Repository writes                                             | None                                       |
| Offline tests                                                 | NOT RUN                                    |
| Native execution                                              | NOT RUN                                    |
| Commission                                                    | Not granted                                |
| Verdict persistence                                           | Pending                                    |

**Evidence limitations:** This is an impact-based review, not a fresh audit of the original 37 cards. Local dirty paths, concurrent local writers, installed dependency behavior and live runtime timing remain unobserved. The session continuity index was accessible, but its linked December 1 minutes file returned HTTP 404. That does not invalidate the inspected candidate or persisted independent verdict.

Proposed minutes entry, not persisted: Independent corrective readiness Pass 02 at `d28ddebe9abe8af477eeed6a3d60d3e43abd0363` returns READY. H01–H05 and packet-local L01 closed. R01/R02 independently ready; R03 ready after both predecessor joins. Preserve ratified architecture. No implementation, native execution or repository mutation performed.

**Final recommendation: release the corrective batch for implementation after persisting this verdict and issuing the explicit commission.**