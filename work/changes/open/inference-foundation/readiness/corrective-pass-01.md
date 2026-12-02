<!-- Independent committee receipt supplied by the owner; original reviewed candidate and verdict retained verbatim. Historical evidence, not the current execution contract. -->

# **Independent Implementation-Readiness Committee | D03 Inference Foundation E1**

IF-E1-18 · IF-E1-19 | Pass 01 · 1 December 2026

# **PLANNER-BLOCKED**

Retain the ratified architecture. Correct the implementation packets before commission.

Changes reviewed

# **2**

Task cards examined

# **9/9**

Dispatch authorized

# **0/9**

The selected corrective direction is sound: independently witnessed historical facts, original selector attribution, outstanding rather than original commitment at dispatch, and permanent retirement identities.

However, several proposed corrections do not yet reconcile with the actual production implementation. In particular, moving the admission headroom check alone cannot repair replay after partial execution, and the proposed historical threshold fixture encounters an existing policy-composition constraint.

These are bounded planning defects. They do not justify another architecture committee or reopening unrelated completed Changes.

## **1. Repository custody**

| Item                  | Independently verified                                                                                                                                              |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository            | [DenisSkulovic/offscreen-rpg](https://github.com/DenisSkulovic/offscreen-rpg?utm_source=chatgpt.com)                                                                |
| Planning branch       | `change/if-e1-17-qualification-harness-correction`                                                                                                                  |
| Frozen candidate      | [`30bc1db6c615be5bd32a66d309f0ceceb97fa5eb`](https://github.com/DenisSkulovic/offscreen-rpg/commit/30bc1db6c615be5bd32a66d309f0ceceb97fa5eb?utm_source=chatgpt.com) |
| Remote planning HEAD  | Identical to candidate                                                                                                                                              |
| Implementation target | `implementation/inference-foundation`                                                                                                                               |
| Actual target HEAD    | [`1d22f142ff27b5eb56a3773f1d7a93a0fcfc2103`](https://github.com/DenisSkulovic/offscreen-rpg/commit/1d22f142ff27b5eb56a3773f1d7a93a0fcfc2103?utm_source=chatgpt.com) |
| Candidate ancestry    | 9 commits ahead, 0 behind                                                                                                                                           |
| Ratified architecture | `54718c9bf7fd12dec1b4ce768d927915d4f03d19`                                                                                                                          |
| Local worktree        | Unobserved                                                                                                                                                          |
| Execution authority   | Read-only review                                                                                                                                                    |

The proposed predecessor ordering is legitimate. IF-E1-17 has not yet joined the observed implementation target. That dependency is not itself a planning defect.

Preserve the serialized source integration graph. Native and SQL qualification remain separately held.

## **2. Findings summary**

Critical

# **0**

High

# **5**

Medium

# **1**

| Finding                                                                                | Severity | Affected scope     |
| -------------------------------------------------------------------------------------- | -------- | ------------------ |
| H01. Replay compares mutable accounting against initial state                          | High     | 18 T03             |
| H02. Historical threshold fixture has incompatible policy revisions                    | High     | 18 T06             |
| H03. Historical receipt validation does not establish exact metered facts              | High     | 18 T02–T04, 19 T02 |
| H04. Dispatch clock and attribution boundary remain inconsistent                       | High     | 18 T04             |
| H05. Retirement weakens ratified quiescence and platform safeguards                    | High     | 19 T01–T03         |
| M01. Retirement fixture clock helper measures elapsed time rather than absolute cutoff | Medium   | 19 T03             |

## **3. Blocking findings**

HIGH · H01

### **Admission replay still rejects a legitimately progressing operation**

**Affected:** IF-E1-18 T03, EXECUTION §3.

The packet correctly identifies that `verifyPlanHeadroom` must move after the existing-operation return. However, that return is itself governed by an incompatible predicate.

In actual source, [`admission.ts::operationMatchesImmutableSnapshot`](https://github.com/DenisSkulovic/offscreen-rpg/blob/30bc1db6c615be5bd32a66d309f0ceceb97fa5eb/packages/commerce/usage-custody/src/admission.ts?utm_source=chatgpt.com#L527-L585) compares the persisted operation's mutable accounting partition against the freshly initialized envelope partition.

Counterexample · money accounting in µUSD

**Initial open**

E = 39,630

A = 0 · U = 39,630 · P = 0

**First attempt reserved**

E = 39,630

A = 0 · U = 19,815 · P = 19,815

**First attempt settled**

E = 39,630

A = 12,000 · U = 27,630 · P = 0

Actual

Unallocated

Pending

Both progressing states fail the existing immutable-snapshot comparison.

Moving the headroom check does not change this predicate. Consequently, the exact replay required by T03 would still return `receipt-conflict`.

There is a second distinction: `buildOpenReceipt` includes the current operation revision and DB time. The existing receipt is therefore not necessarily byte-identical across successful reads.

**Required correction:**

- Separate immutable intent and envelope equality from mutable accounting validity.
- Preserve exact owner, payer, grant, route, native Run, admission hash, plan hash, deadline and authority-vector checks.
- Validate the persisted evolving accounting partition independently rather than comparing it with the original partition.
- Specify which receipt fields represent stable identity and which represent the current observation.
- Require behavioral replay tests after reservation, after first settlement and after immutable identity mismatch, with zero additional financial writes.

The planner must explicitly select these semantics. T03 must not be left to discover them while implementing its tests.

HIGH · H02

### **The 40,029 / 40,030 historical discriminator cannot execute as specified**

**Affected:** IF-E1-18 T06, EXECUTION §4, SQL proof assignments.

The arithmetic selected by the planner is correct.

Correct second-dispatch commitment

Legacy actual

# **400**

## **+**

New actual

# **12,000**

## **+**

Remaining U + P

# **27,630**

Total applicable commitment

# **40,030 µUSD**

| Cap 40,029 | Refuse |
| ---------- | ------ |
| Cap 40,030 | Allow  |

But the actual fixture uses the same `platformDefs(cap)` for both:

- Inherited platform entitlement-profile windows.
- Independently published platform scope definitions.

See [`fixture-db.mjs::ensurePlatform`, `publish`, `publishCap`](https://github.com/DenisSkulovic/offscreen-rpg/blob/30bc1db6c615be5bd32a66d309f0ceceb97fa5eb/tools/verification/suites/packages/inference/fixture-db.mjs?utm_source=chatgpt.com#L860-L935).

The fixture increments the scope definition version when the limit changes. The inherited profile definition does not receive that corresponding version change.

Actual [`allocation-plan.ts::mergeCandidates`](https://github.com/DenisSkulovic/offscreen-rpg/blob/30bc1db6c615be5bd32a66d309f0ceceb97fa5eb/packages/usage-policy/src/allocation-plan.ts?utm_source=chatgpt.com#L379-L425) requires identical definition revisions for overlapping stable keys.

Actual policy evolution under the proposed test

| Policy source          | Initial | Lowered cap | Restored cap |
| ---------------------- | ------- | ----------- | ------------ |
| Inherited `plat-money` | v1      | v1          | v1           |
| Scope `plat-money`     | v1      | v2          | v3           |
| Composition            | Valid   | Conflict    | Conflict     |

Refusal occurs during plan composition, before historical headroom is tested.

The intended negative cannot discriminate historical consumption. The positive restoration also remains incompatible.

**Required correction:** Give the historical threshold fixture a distinct, independently versioned platform budget ID, while retaining a compatible inherited platform safety profile with sufficient headroom. Specify the exact fixture initialization and revision sequence.

Preserve the accepted resolver. Do not relax revision compatibility merely to make qualification pass.

The final SQL proof must demonstrate both the exact `insufficient-allowance` refusal and successful admission after restoration through a valid resolved plan.

HIGH · H03

### **New historical attempts require stronger receipt-to-fact correspondence**

**Affected:** IF-E1-18 EXECUTION §2, T02–T04; IF-E1-19 T02.

The proposed shared classification and historical projection are appropriate. The weakness is the selected validation boundary for settled generic attempts.

The packet requires:

1. `validateStoredTerminalCommitment`.
2. Recomputed dispatch receipt hash.
3. Matching operation and attempt IDs.
4. Nonnegative actual metric values.

That is insufficient to establish that the projected metric values and dispatch timestamp belong to the validated receipt.

Actual [`observation-validation.ts::validateStoredTerminalCommitment`](https://github.com/DenisSkulovic/offscreen-rpg/blob/30bc1db6c615be5bd32a66d309f0ceceb97fa5eb/packages/commerce/usage-custody/src/observation-validation.ts?utm_source=chatgpt.com#L604-L666) validates terminal receipt and result consistency. It does not independently establish the correspondence of every accounting column to the receipt's committed metering.

Actual [`settlement.ts`](https://github.com/DenisSkulovic/offscreen-rpg/blob/30bc1db6c615be5bd32a66d309f0ceceb97fa5eb/packages/commerce/usage-custody/src/settlement.ts?utm_source=chatgpt.com#L328-L363) commits a facts digest. The actual metric columns are persisted separately in the settlement transaction.

Valid hashes alone do not prove that separately persisted facts agree.

Credible counterexamples within the packet's intended fail-closed history-validation boundary include a settled row with a different nonnegative charge, or a valid dispatch receipt associated with a contradictory `dispatchAt` column. Both can change historical headroom or permit premature retirement.

**Required correction:** Select one exact private new-attempt historical validator that verifies:

- Dispatch receipt identity, plan hash, original dispatch instant and wire identity against persisted columns.
- Settlement receipt against the persisted committed metering representation.
- Exact actual vector correspondence, including one request and the E1 background-job invariant.
- Existing claim ownership and committed evidence wherever required to establish the original fact.
- Refusal before selector or period filtering when attribution or metering is contradictory.

The actual `partialEvidence`, claim and settlement receipt representations must be reconciled in the packet. Do not introduce a new schema unless source inspection establishes that existing representations cannot satisfy the contract.

Assign negative tests for changed actual charge, changed dispatch time and crossed plan identity. Reuse the same validator in retirement; do not construct a weaker retirement-specific interpretation.

HIGH · H04

### **The dispatch-time clock boundary is not closed**

**Affected:** IF-E1-18 T04, EXECUTION §3.

The packet correctly eliminates process-clock fallback and selects the database clock.

However, actual [`dispatch.ts::createDispatchPort`](https://github.com/DenisSkulovic/offscreen-rpg/blob/30bc1db6c615be5bd32a66d309f0ceceb97fa5eb/packages/commerce/usage-custody/src/dispatch.ts?utm_source=chatgpt.com#L1082-L1128) samples DB time before entering the substantial dispatch validation sequence.

That value subsequently determines the historical period, deadline eligibility and persisted dispatch timestamp.

The accepted `CUSTODY-CONSTRUCTION.md` §1 requires a DB-time recheck immediately before the dispatch CAS.

This matters directly to IF-E1-18: the correction adds linked-row reads, provenance verification, historical classification and claim correspondence before the dispatch write.

A dispatch attributed to an earlier period can disappear prematurely from subsequent capacity calculations.

**Required correction:** Define the final DB-time validation sequence under the existing financial lock. Revalidate the deadline and ensure that the headroom calculation and persisted dispatch instant remain consistent with the final clock observation. If a relevant boundary changed, use a bounded recalculation or fail closed before CAS.

Assign a controlled clock-crossing behavioral test. No permit may be minted on refusal.

This is not a request to change the locking architecture.

HIGH · H05

### **Retirement permits behavior excluded by the ratified contract**

**Affected:** IF-E1-19 EXECUTION §§1–3, T01–T03.

The permanent tombstone mechanism is sound. Two selected retirement eligibility rules are not.

The authoritative [`packages/usage-policy/CONTRACT.md`](https://github.com/DenisSkulovic/offscreen-rpg/blob/30bc1db6c615be5bd32a66d309f0ceceb97fa5eb/packages/usage-policy/CONTRACT.md?utm_source=chatgpt.com#L29) requires:

- No open operation or unresolved exposure in the lane when retiring a finite-window key.
- Preservation of platform safety and funding caps, which the operator cannot retire through this seam.

The proposed packet instead checks active generic operations in the affected scope and provides a general active-to-retired transition without an explicit protected-platform-cap restriction.

| Situation                                                                | Ratified E1 | Proposed packet         |
| ------------------------------------------------------------------------ | ----------- | ----------------------- |
| Retire unused account budget while another account has an open operation | Refuse      | Potentially allows      |
| Retire protected platform safety cap                                     | Refuse      | No explicit prohibition |
| Retain existing tombstone while publishing unrelated cap revision        | Allow       | Allow                   |
| Reuse retired ID after expiry                                            | Refuse      | Refuse                  |

The last two proposed behaviors are correct and should remain.

**Required correction:** Restore lane-wide quiescence for a **new retirement transition** and the applicable equivalent-replacement gate. Preserve scope-specific historical attribution for the actual expiry determination.

Explicitly identify the nonretirable platform restrictions. A conservative E1 prohibition on platform retirement is a reasonable bounded alternative if no finer protected-budget distinction has been selected.

Require negative proofs for a retirement attempt during another account's active operation and an attempt to retire a protected platform restriction. Retaining an already-established tombstone must not trigger those retirement-only checks.

## **4. Deferred finding**

MEDIUM · M01

### **Retirement proof should use an absolute DB cutoff**

Actual [`fixture-db.mjs::pollDbClockPast`](https://github.com/DenisSkulovic/offscreen-rpg/blob/30bc1db6c615be5bd32a66d309f0ceceb97fa5eb/tools/verification/suites/packages/inference/fixture-db.mjs?utm_source=chatgpt.com#L1135-L1140) measures elapsed DB time since invocation. It does not use the original dispatch timestamp.

IF-E1-19 T03 already requires capturing the original dispatch instant and proving actual expiry, so the intended behavior is sufficiently determined. Nevertheless, an absolute-cutoff helper would reduce unnecessary waiting and make the discriminator more precise.

**Disposition:** Nonblocking refinement. Owner: IF-E1-19 T03 and the maintained qualification harness. Preserve the existing 120-second cumulative group allowance.

## **5. Accepted portions of the corrective approach**

The following decisions should survive the corrective review without redesign.

| Boundary                                                  | Assessment             |
| --------------------------------------------------------- | ---------------------- |
| Single synchronous legacy verification port               | Sound                  |
| Full linked legacy row digest                             | Sound                  |
| Positive independent fixture witness                      | Sound                  |
| No null-to-zero metering inference                        | Required and preserved |
| Zero-cost payable identity retains claim                  | Correct                |
| Historical selector evaluated from original facts         | Correct direction      |
| Unresolved exposure never expires                         | Required and preserved |
| Dispatch uses remaining U + P                             | Correct                |
| Validate allocation correspondence before headroom        | Correct                |
| Immutable tombstones and permanent ID nonreuse            | Correct                |
| Existing tombstones do not freeze subsequent publications | Correct                |
| Protected CLI cannot manufacture historical provenance    | Correct                |
| Owned disposable fixture-only activation                  | Correct                |
| No additional migration or financial ledger               | Appropriate            |

The dispatch commitment correction is particularly important.

Second round without the 400 µUSD legacy contribution

Existing incorrect calculation

**51,630**

12,000 actual + 39,630 original envelope

Selected correction

**39,630**

12,000 actual + 27,630 remaining commitment

Duplicate commitment eliminated

## **12,000 µUSD**

I independently checked the selected arithmetic against `accounting.ts`, `dispatch.ts` and `allocation-correspondence.ts`. The money commitment model should be retained, including checked arithmetic, exact window ownership and the existing post-commit permit boundary.

## **6. Per-task readiness dispositions**

These are task-level assessments within the blocked Changes, not independent permission to dispatch individual workers.

### **IF-E1-18 | Historical projection correction**

| Task | Responsibility                     | Disposition           |
| ---- | ---------------------------------- | --------------------- |
| T01  | Exact legacy verifier and cutover  | No blocker identified |
| T02  | Shared historical projection       | Correct H03           |
| T03  | Publication and admission          | Correct H01, H03      |
| T04  | Remaining dispatch commitment      | Correct H03, H04      |
| T05  | Owned seed and witness composition | No blocker identified |
| T06  | Actual SQL threshold proof         | Correct H02           |

**Change verdict: PLANNER-BLOCKED.**

T01 and T05 have credible selected construction directions. The review does not require unnecessary intermediate builds between deliberately coupled typed interfaces. Retain the combined T04 compile gate and T06 closure gate.

### **IF-E1-19 | Retirement integrity correction**

| Task | Responsibility                  | Disposition                 |
| ---- | ------------------------------- | --------------------------- |
| T01  | Permanent tombstone transition  | Correct H05                 |
| T02  | Transition-specific quiescence  | Correct H03 dependency, H05 |
| T03  | Actual retirement discriminator | Correct H05                 |

**Change verdict: PLANNER-BLOCKED.**

IF-E1-19 also remains dependency-gated behind the accepted IF-E1-18 source join. That ordinary dependency would remain even after its planning defects are corrected.

## **7. Repository readiness gates**

| Gate                                | Result | Reason                                                    |
| ----------------------------------- | ------ | --------------------------------------------------------- |
| G0. Identity and custody            | PASS   | Exact candidate, target and ancestry verified             |
| G1. Source truth                    | FAIL   | Actual replay and fixture composition contradict packets  |
| G2. Decisions closed                | FAIL   | Receipt correspondence, clock and retirement rules        |
| G3. Child context                   | FAIL   | Affected workers would need to resolve material contracts |
| G4. Parent dispatch                 | FAIL   | No safe release of the complete Changes                   |
| G5. Dependencies and concurrency    | PASS   | Correct serial source dependencies and shared ownership   |
| G6. Assigned proof                  | FAIL   | Threshold proof invalid; indispensable negatives missing  |
| G7. Execution economics and closure | PASS   | Appropriate staged checks and bounded source ownership    |

The packet decomposition is generally efficient. Five planning documents per Change, nine ordered cards, explicitly assigned combined builds and one heavy qualification owner are proportionate to the financial-integrity risks. There is no reason to split this into additional Designs.

## **8. Qualification and acceptance boundary**

**Architecture**

Previously ratified; retained

**IF-E1-17 offline harness tests**

101/101 reported in the existing receipt, not rerun here

**IF-E1-17 final closure and join**

Pending on the observed target

**IF-E1-18 / IF-E1-19 readiness**

Five High findings require correction

Planned SQL segments

# **0 / 25**

NOT RUN

Native groups

# **0 / 5**

NOT RUN

Preserve the IF-E1-17 closure obligation rather than silently substituting the narrower IF-E1-18 or IF-E1-19 test battery.

The positive fixture provenance producer remains limited to owned disposable resources. Neither corrective Change establishes actual retained production provenance, authorizes funded inference, or qualifies a production environment.

## **9. Evidence receipt and limitations**

Reviewed the frozen candidate's `AGENTS.md`, `CHATGPT.md`, review policy, independent readiness manual, applicable planning, work-authority, verification and Git lifecycle sections, all ten corrective packet documents, all nine actual task cards, the existing IF-E1-17 proof receipt and the ratified custody and usage-policy contracts.

Independent engineering considerations were drawn from the repository's durable-operations and testing-evidence knowledge packs: stable intent versus mutable execution state, transactional identity, committed evidence correspondence and discriminating negative proof.

Source inspection covered the consequential admission, dispatch, accounting, allocation, history, legacy-cutover, scope-publication, settlement, claim, schema and qualification fixture mechanisms. It was targeted rather than an exhaustive re-audit of every private caller and existing test body. The absence of further identified findings is therefore not a certification of all unaffected production source.

No repository files were modified. No local worktrees were inspected. No build, test, SQL, Temporal, migration, deployment or provider operation was performed.

The verdict is delivered inline and has not been persisted in the repository. The authorized custodian should preserve it as the independent Pass 01 receipt and record the outcome in the current session minutes.

## **10. Committee direction**

### **Required next action**

1. Correct H01–H05 together in the existing two packets.
2. Preserve the ratified architecture, accepted IF-E1-17 work and unrelated completed Changes.
3. Publish one frozen corrective planning candidate.
4. Perform a focused Pass 02 review of the five findings and affected task cards.
5. Commission and release the Changes only after readiness and their individual predecessor gates are satisfied.

**Final verdict:** `PLANNER-BLOCKED — 0 Critical / 5 High / 1 Medium`.

Bound to candidate `30bc1db6c615be5bd32a66d309f0ceceb97fa5eb` and observed integration baseline `1d22f142ff27b5eb56a3773f1d7a93a0fcfc2103`.

No architecture re-defense required. No implementation commission granted.
