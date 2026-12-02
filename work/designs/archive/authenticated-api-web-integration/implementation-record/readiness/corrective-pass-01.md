# **Independent implementation-readiness review | D08 E1 corrective construction**

**Scope:** D08-E1-R01, R02 and R03 only.

## **1. Candidate identity**

Repository identity and revision

Verified

**DenisSkulovic/offscreen-rpg**

Integration branch

`implementation/authenticated-api-web-integration`

Observed remote HEAD and submitted candidate (identical)

[5f1ff25656b9398c96553b8887841982989ea7ab](https://github.com/DenisSkulovic/offscreen-rpg/commit/5f1ff25656b9398c96553b8887841982989ea7ab?utm_source=chatgpt.com)

Source baseline and verified merge base

[1990a421c2070db107f3428483692e1a27386fed](https://github.com/DenisSkulovic/offscreen-rpg/commit/1990a421c2070db107f3428483692e1a27386fed?utm_source=chatgpt.com)

# **1**

Commit ahead

# **0**

Commits behind

# **17**

Changed files

The [candidate comparison](https://github.com/DenisSkulovic/offscreen-rpg/compare/1990a421c2070db107f3428483692e1a27386fed...5f1ff25656b9398c96553b8887841982989ea7ab?utm_source=chatgpt.com) confirms that this is a documentation-only construction candidate. All three corrective Changes have their four required packet artifacts. Production source has not changed between the two revisions.

Current `AGENTS.md` and `CHATGPT.md` have been retrieved from the exact candidate. The review is read-only, with local dirty paths and active local writers unobservable.

## **2. Scope and authority assessment**

# **3**

Corrective Changes

# **12 / 12**

Task cards examined

# **6**

Original High findings in scope

The [persisted owner ratification](https://github.com/DenisSkulovic/offscreen-rpg/blob/5f1ff25656b9398c96553b8887841982989ea7ab/work/designs/archive/authenticated-api-web-integration/OWNER-ACCEPTANCE.md?utm_source=chatgpt.com) confirms the architectural authority at `eaa59a7a5f9b4115a1289283255fab1fb45142a5`.

I accept that authority as settled. The original 12 implemented Changes and 37 archived task cards are not being reopened.

The corrective decomposition is fundamentally sensible:

**Existing D08 implementation**

1990a421 • delivered, not accepted

**R01**

Lifecycle custody

R-H01, R-H024 serial tasks

**R02**

Native proof custody

R-H03, R-H04, R-H054 serial tasks

**R03: Physical native composition**

R-H06 • consumes R01 and R02 • 4 serial tasks

**Separate native qualification**

Explicit owner permission required

R01 and R02 have disjoint permitted source writes. R03 legitimately depends on both. There is no reason to introduce an additional architecture cycle, migration, production feature or permission boundary.

## **3. Independent confirmation of the original defects**

These are genuine implementation defects or missing essential proof mechanisms, not merely documentation preferences.

| Finding | Baseline evidence                                                                                    | Confirmed |
| ------- | ---------------------------------------------------------------------------------------------------- | --------- |
| R-H01   | `dev-lifecycle.mjs:2186` conditional inventory admission; `:1806` synthetic absence                  | Yes       |
| R-H02   | `dev-tilt.mjs:320` metadata-dependent status; optional exec verifiers omit D08 inventory custody     | Yes       |
| R-H03   | Native serving selection calls a classifier that explicitly refuses nonzero desired replicas         | Yes       |
| R-H04   | Native transport returns results without complete settlement; fault termination can count as release | Yes       |
| R-H05   | Opaque identity coerced to integer; retained-shell proof uses logically insufficient OR conditions   | Yes       |
| R-H06   | Direct `main()` refuses without an injected factory; actual default factory absent                   | Yes       |

The corrective planner correctly promoted these from historical nonblocking observations into material acceptance blockers.

## **4. Independent verdict**

# **PLANNER-BLOCKED**

Candidate 5f1ff25656b9398c96553b8887841982989ea7ab

# **0**

Critical

# **5**

High

# **1**

Low

**R01**

BLOCKED

**R02**

BLOCKED

**R03**

BLOCKED

The corrective approach is sound, but several consequential implementation decisions remain unresolved at the boundaries between lifecycle ownership, subprocess deadlines, fault settlement and native proof.

These require **focused packet corrections, not another architecture review**.

## **5. Material findings**

### **D08-R-IR-H01 | Stale authority can overwrite current session custody**

High

R01 · T02 · C2 · R-H01/R-H02

**Evidence:** [dev-environment-session.mjs:1641–1695](https://github.com/DenisSkulovic/offscreen-rpg/blob/1990a421c2070db107f3428483692e1a27386fed/tools/dev-environments/src/domain/dev-environment-session.mjs?utm_source=chatgpt.com#L1641-L1695), [writeEnvironmentSessionVerified:1083–1125](https://github.com/DenisSkulovic/offscreen-rpg/blob/1990a421c2070db107f3428483692e1a27386fed/tools/dev-environments/src/domain/dev-environment-session.mjs?utm_source=chatgpt.com#L1083-L1125).

The new C2 contract correctly requires fresh owner and session observations before lifecycle operations. However, the existing `d08BarrierFailure` path attempts to persist a park-incomplete record using the previously captured session.

The existing verified session writer does not establish exact prior-record equality. In particular, same-launch changes to custody metadata are not universally prevented by its current guards.

Capture session A

Fresh observation discovers changed session B

Correctly refuse lifecycle operation

Failure handler writes stale session A

Custody regression despite correct refusal

**Consequence:** The proposed safety guard can correctly discover authority loss, yet the subsequent failure-recording operation can overwrite newer custody evidence.

**Required correction:** C2 and T02 must distinguish:

- Authority loss or observation ambiguity: refuse without changing session metadata.
- Operational failure under positively retained authority: persist incomplete custody only under the held lock and exact prior-session comparison.
- Successful settlement: revalidate authority before durable transition, cleanup and release.

Assign a negative test that changes same-launch session metadata between capture and the fresh observation. Assert unchanged current session bytes and no signal, scale, cleanup or release after the refusal.

### **D08-R-IR-H02 | Absolute deadline is not carried through the physical adapter ABI**

High

R02 T03 · R03 T01 · C4/C6 · R-H04

C4 correctly specifies one absolute ordinary-operation deadline of 30 seconds, with a tighter post-open admission deadline.

However, several actual source dependencies currently operate with independent timeouts.

| Source dependency          | Existing behavior                                                                         |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| `execNativeFixture`        | Calls observation and capacity dependencies without an explicit remaining-budget argument |
| `readD08Inventory`         | Multiple subprocesses reuse a per-call timeout                                            |
| `selectNativeApiTarget`    | Runtime receipt probe has its own fixed timeout                                           |
| `readCapacity`             | Multiple independently bounded subprocess calls                                           |
| `resolveDevImageConfigIds` | Docker subprocess adapter receives no explicit timeout                                    |

Relevant source: [native-owner](https://github.com/DenisSkulovic/offscreen-rpg/blob/1990a421c2070db107f3428483692e1a27386fed/tools/api-integration/scripts/d08-native-owner.mjs?utm_source=chatgpt.com#L1185-L1328), [zero barrier](https://github.com/DenisSkulovic/offscreen-rpg/blob/1990a421c2070db107f3428483692e1a27386fed/tools/dev-environments/src/application/d08-zero-barrier.mjs?utm_source=chatgpt.com#L530-L631), [image resolver](https://github.com/DenisSkulovic/offscreen-rpg/blob/1990a421c2070db107f3428483692e1a27386fed/tools/dev-environments/src/application/dev-status.mjs?utm_source=chatgpt.com#L226-L244).

C6 maps the physical subprocess adapter using caller-supplied timeout options without specifying how the absolute deadline reaches these nested operations.

**Consequence:** Individually bounded subprocesses do not necessarily constitute a bounded operation. Capacity observations or target validation can consume the admission window while subsequent commands remain eligible to run.

**Required correction:** Specify one shared absolute monotonic deadline contract across `execNativeFixture`, its observation and capacity callbacks, and the physical subprocess adapters. Every nested command must use the lesser of its own cap and the remaining operation budget. Exhausted budget must prevent dispatch.

Require fake-clock tests where preceding subprocesses consume the remaining window, proving that no later command or `proceed` frame is issued.

### **D08-R-IR-H03 | Shutdown settlement has an unresolved lock and completion dependency**

High

R02 T02/T03 · R03 T02/T03/T04 · R-H04/R-H06

**Evidence:**

- [d08-native.mjs:134–169](https://github.com/DenisSkulovic/offscreen-rpg/blob/1990a421c2070db107f3428483692e1a27386fed/tools/api-integration/scripts/d08-native.mjs?utm_source=chatgpt.com#L134-L169)
- [d08-native.mjs:289–300](https://github.com/DenisSkulovic/offscreen-rpg/blob/1990a421c2070db107f3428483692e1a27386fed/tools/api-integration/scripts/d08-native.mjs?utm_source=chatgpt.com#L289-L300)
- [d08-native-owner.mjs:1764–1822](https://github.com/DenisSkulovic/offscreen-rpg/blob/1990a421c2070db107f3428483692e1a27386fed/tools/api-integration/scripts/d08-native-owner.mjs?utm_source=chatgpt.com#L1764-L1822)

The existing orchestration releases the original slot lock around owner CLI operations and subsequently acquires another lock. The original lock handle is permanently released.

Meanwhile, C7 requires the shutdown callback to establish positive release, clean transport completion and parked-owner evidence before returning. C4 assigns terminal transport completion to the surrounding host operation.

There is no sufficiently precise staged ABI establishing which component completes the transport, when the callback may return, and how the replacement lock becomes authoritative for the final receipt CAS.

There is also a timing boundary: the 10-second fault-lock watchdog cannot simply be extended to accommodate the existing owner-stop and S2 verification budgets.

**Consequence:** A worker must invent consequential lock-rebinding and fault-settlement semantics, or weaken one of the proposed proof predicates to make the shutdown path executable.

**Required correction:** Freeze an explicit shutdown settlement sequence covering:

1. Durable fault intent under the original lock.
2. Actual borrower observation and controlled owner stop.
3. Positive fault rollback, client release and helper transport completion within the applicable fault budget.
4. Separately bounded positive park and disabled-state verification.
5. Exact same-owner lock reacquisition and receipt comparison.
6. Final durable settlement under that actual replacement lock.

Choose the precise callback/transport interface in the planner packet. Do not leave the choice to the implementer.

R03 must own a composed offline test exercising the real host operation and runner across this lock handoff, including failed reacquisition, failed transport completion and missing park evidence.

### **D08-R-IR-H04 | Host protocol tests do not establish child-side settlement correctness**

High

R02 · T03 · C4 · R-H04

**Evidence:** [d08-native-fixture.ts:864–970](https://github.com/DenisSkulovic/offscreen-rpg/blob/1990a421c2070db107f3428483692e1a27386fed/tools/api-integration/test/helpers/d08-native-fixture.ts?utm_source=chatgpt.com#L864-L970) and [runFixtureCommand:1016–1125](https://github.com/DenisSkulovic/offscreen-rpg/blob/1990a421c2070db107f3428483692e1a27386fed/tools/api-integration/test/helpers/d08-native-fixture.ts?utm_source=chatgpt.com#L1016-L1125).

The corrective contract appropriately requires the helper to retain the original borrower identity, reject replacement borrowers and withhold terminal success until rollback, client release and pool closure have succeeded.

The assigned proof does not sufficiently establish that these properties are exercised through the **actual helper implementation**.

| Proposed proof                                                         | What it establishes                  |
| ---------------------------------------------------------------------- | ------------------------------------ |
| In-memory host frame tests                                             | Host protocol acceptance and refusal |
| Real bootstrap with benign module                                      | Bootstrap and module execution       |
| Actual compiled helper with malformed request                          | Pre-admission helper refusal         |
| TypeScript build                                                       | Compilation                          |
| Actual helper after admitted `proceed`, with rollback/release failures | Insufficiently assigned              |

A host receiving a fabricated `released` frame cannot demonstrate that the real helper would withhold that frame after a failed rollback.

**Required correction:** Assign bounded compiled-helper tests through a private, provider-free resource seam. Exercise the actual admitted command state machine, including changed borrower identity, failed rollback, failed client/pool closure, watchdog expiry and terminal ordering.

No live PostgreSQL operation or new production execution surface is required for these tests.

### **D08-R-IR-H05 | Direct Service response proof lacks a closed producer-consumer ABI**

High

R02 · T03/T04 · C4/C5 · R-H05

**Evidence:** [d08-native-fixture.ts:343–396](https://github.com/DenisSkulovic/offscreen-rpg/blob/1990a421c2070db107f3428483692e1a27386fed/tools/api-integration/test/helpers/d08-native-fixture.ts?utm_source=chatgpt.com#L343-L396).

The actual direct Service helper currently returns:

```
{
  status,
  marked,
  tag,
  code,
  bytes,
  text
}
```

Its current response reader does not establish the proposed complete bounded observation contract, including actual relevant header evidence. It also permits a larger body before truncating text.

C5 requires precise response discrimination and normalization into a bounded safe observation. However, T04 owns only the browser proof module and tests, while the actual response producer belongs to T03.

The existing host-side HTTP result validator is also insufficient to establish the stronger response shape.

**Consequence:** The browser-proof worker may need to infer absent header information, accept truncation or invent a new producer ABI. Any of these undermines the exact native proof.

**Required correction:** Specify the closed direct Service result schema in C4/C5, assign its producer and host validator to T03, and assign its consumer to T04. Enumerate actual observed status, marker, owner tag, content type, relevant forbidden headers, bounded body and decoding predicates.

Require negative cases for missing observation fields, oversized or malformed UTF-8 responses and unexpected headers. Normalization must preserve actual observations, not synthesize success predicates.

## **6. Closure of the original findings**

## **1 of 6**

Fully closed at packet level

The remaining five have substantive corrective coverage but retain blocking gaps.

| Original finding                      | Packet disposition | Residual blocker |
| ------------------------------------- | ------------------ | ---------------- |
| R-H01 Lifecycle fences                | Partial closure    | H01              |
| R-H02 Owner and inventory custody     | Partial closure    | H01              |
| R-H03 Native serving target           | CLOSED             | None identified  |
| R-H04 Transport and fault settlement  | Partial closure    | H02, H03, H04    |
| R-H05 Browser and HTTP discriminators | Partial closure    | H05              |
| R-H06 Physical native composition     | Partial closure    | H02, H03         |

These are packet-level dispositions only. No original implementation defect has yet been corrected in executable source by this documentation commit.

Several important decisions should be preserved unchanged:

- Separation of desired-one serving layout inspection from strict zero-replica S2 verification.
- Actual renderer-compatible launch annotations and reserved environment fields.
- Opaque string identity instead of numeric coercion.
- Positive retained-document C2 evidence instead of indirect OR predicates.
- Actual direct Service authorization contrasts rather than blanket denial.
- Explicit separation of complete native PASS, partial qualification and repeated read-only absence verification.

## **7. All 12 task-card dispositions**

| Task    | Assigned outcome                  | Readiness         |
| ------- | --------------------------------- | ----------------- |
| R01 T01 | Inventory classifier and zero CAS | READY             |
| R01 T02 | Lifecycle ownership fences        | BLOCKED · H01     |
| R01 T03 | Status and optional exec fencing  | Dependency-gated  |
| R01 T04 | Actual selected readiness probes  | Dependency-gated  |
| R02 T01 | Exact serving-target observation  | READY             |
| R02 T02 | Private plan, receipt, bootstrap  | BLOCKED · H03     |
| R02 T03 | Wire, capacity and settlement     | BLOCKED · H02–H05 |
| R02 T04 | Browser and HTTP proof            | BLOCKED · H05     |
| R03 T01 | Real physical adapters            | BLOCKED · H02     |
| R03 T02 | CLI lifecycle and cancellation    | BLOCKED · H03     |
| R03 T03 | Native callbacks                  | BLOCKED · H03     |
| R03 T04 | Default entrypoint and closure    | BLOCKED · H03     |

R01 T01 and R02 T01 are individually sufficiently determined from the inspected source and packet contracts. This does not constitute a READY verdict for either complete Change or permission to commission partial work independently.

### **Dependency and ownership assessment**

The existing Change-level graph is correct. Keep R01 and R02 independently constructible after their packet corrections, then R03.

The cross-Change settlement and deadline contracts must be frozen before either affected worker begins. This does not require introducing a new runtime dependency between R01 and R02.

At actual dispatch, verify local worktree ownership and serialize any real collisions with other in-flight Designs touching developer-environment source.

## **8. Review worksheet**

| Gate                        | Result | Diagnostic                                                          |
| --------------------------- | ------ | ------------------------------------------------------------------- |
| G0 Repository and authority | PASS   | Exact candidate, ancestry, branch and ratification established      |
| G1 Source truth             | FAIL   | Material source-interface mismatches identified                     |
| G2 Decisions closed         | FAIL   | Settlement, deadline and response ABI unresolved                    |
| G3 Child dispatchability    | FAIL   | Affected workers would need to make material decisions              |
| G4 Parent dispatch          | FAIL   | Complete corrective Changes not yet Ready                           |
| G5 Dependency and isolation | PASS   | Declared Change ordering and write separation are sound             |
| G6 Assigned proof           | FAIL   | Actual helper and composed shutdown discriminators insufficient     |
| G7 Cost and closure         | PASS   | Three Changes, four bounded cards each; no unnecessary design cycle |

### **Deferred finding**

**D08-R-IR-L01 (Low):** The `PROOF.md` table headers interchange the assigned-command and discriminator columns. The actual command remains identifiable, particularly through `TASKS.md`, so this does not block execution. Correct the packet-local presentation during the focused repair.

No separate Change is warranted.

## **9. Minimum next planner action**

**Corrective planner checklist**

0/5

**C2 / R01 T02**

Freeze authority-loss versus owned-failure persistence.

**C4 + C6 / R02 T03 + R03 T01**

Freeze the absolute-deadline adapter contract.

**C4 + C7 / R02 + R03**

Freeze shutdown transport completion and replacement-lock settlement.

**R02 T03 / PROOF.md**

Assign actual compiled-helper negative proof.

**C4 + C5 / R02 T03–T04**

Close the direct Service observation ABI.

After correction, commission a narrowly focused independent readiness pass against the new SHA. Reuse this review's unaffected evidence. Do not repeat the original architectural defense or the 37-card construction audit.

## **10. Evidence and authority boundaries**

This review inspected all 12 corrective task cards, their Change declarations, source maps, proof assignments, the common corrective contract and the material baseline source interfaces and callers. It was not an exhaustive audit of every referenced legacy test, installed dependency or unrelated canonical contract. Actual local worktrees and concurrent writers were not observable.

| Operation                      | Status        |
| ------------------------------ | ------------- |
| Remote candidate verification  | PASS          |
| Corrective packet review       | Completed     |
| Source implementation          | Not performed |
| Offline tests                  | NOT RUN       |
| Native A2/C2, A4/A5            | NOT RUN       |
| Kubernetes/PostgreSQL mutation | None          |
| Repository writes              | None          |
| Implementation commission      | Not granted   |
| Verdict persistence            | Pending       |

Proposed session-minutes entry, not persisted: Independent corrective readiness review at `5f1ff25656b9398c96553b8887841982989ea7ab` against source baseline `1990a421c2070db107f3428483692e1a27386fed`. Verdict PLANNER-BLOCKED, five High and one Low findings. Preserve ratified architecture, repair affected packet contracts and re-review by impact. Native qualification remains separately gated.

**Final recommendation:** Return the five findings to the planner who prepared the corrective packets. The overall construction decomposition is good; the remaining work is concentrated around precise safety and proof interfaces. There is no justification for reopening D08 architecture or unaffected original Changes.