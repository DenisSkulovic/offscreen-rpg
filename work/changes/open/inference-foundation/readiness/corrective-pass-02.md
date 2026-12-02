# **Independent Implementation-Readiness Committee**

**D03 Inference Foundation E1 | IF-E1-18 · IF-E1-19 | Pass 02**

1 December 2026 · Focused corrective review

## **1. Repository custody**

**Candidate identity and ancestry verified**

Planning branch

`change/if-e1-17-qualification-harness-correction`

Actual remote HEAD and corrected candidate

`38a757b0209c47bcbcb5396b0bc818898d78e3b9`

Actual implementation target HEAD

`1d22f142ff27b5eb56a3773f1d7a93a0fcfc2103`

Exact HEAD match

Ancestry verified

The [corrective delta](https://github.com/DenisSkulovic/offscreen-rpg/compare/30bc1db6c615be5bd32a66d309f0ceceb97fa5eb...38a757b0209c47bcbcb5396b0bc818898d78e3b9?utm_source=chatgpt.com) contains 13 changed files, including both corrective packets, the persisted independent Pass 01 verdict and session documentation. No production implementation changes are included in this corrective commit.

The implementation target has not diverged. The predecessor source-join dependency remains outstanding.

## **2. Independent verdict**

# **READY (dependency-gated)**

Critical

# **0**

High

# **0**

Medium outstanding

# **0**

**Previous findings closed**

**6/6**

**Task cards ready**

**9/9**

Both corrective packets now sufficiently determine the implementation, transaction boundaries, historical evidence validation and assigned behavioral proofs.

The corrections address the actual causes identified in Pass 01 rather than merely adjusting the expected test outcomes. I found no remaining material planning contradiction requiring another corrective iteration.

| Change   | Pass 01 | Pass 02 |
| -------- | ------- | ------- |
| IF-E1-18 | BLOCKED | READY   |
| IF-E1-19 | BLOCKED | READY   |

Both remain subject to predecessor integration and explicit owner commission.

## **3. Finding closure matrix**

| Finding | Selected correction                                             | Verdict |
| ------- | --------------------------------------------------------------- | ------- |
| H01     | Immutable admission identity separated from evolving accounting | Closed  |
| H02     | Independent historical platform budget identity and revisions   | Closed  |
| H03     | Exact dispatch, claim, receipt and metering correspondence      | Closed  |
| H04     | Final DB clock and bounded headroom validity interval           | Closed  |
| H05     | Lane-wide retirement quiescence and platform protection         | Closed  |
| M01     | Absolute original-dispatch expiry cutoff                        | Closed  |

## **4. Independent technical assessment**

H01 CLOSED

**Admission replay**

The corrected contract now separates immutable admission intent from mutable execution state.

I independently checked [admission.ts:510–585](https://github.com/DenisSkulovic/offscreen-rpg/blob/38a757b0209c47bcbcb5396b0bc818898d78e3b9/packages/commerce/usage-custody/src/admission.ts?utm_source=chatgpt.com#L510-L585), the existing-operation return at lines 782–800, and the actual accounting partition functions.

Valid evolution of the same operation · µUSD

**Initial admission**

39,630

39,630

**First reservation**

39,630

19,815

19,815

**First settlement**

39,630

12,000

27,630

Actual

Unallocated

Pending

All three states support valid immutable replay.

The selected implementation correctly preserves original envelope equality while validating the evolving partition independently.

| Immutable identity        | Current observation    |
| ------------------------- | ---------------------- |
| Operation ID              | Operation revision     |
| Admission hash            | DB time                |
| Plan and authority hashes | Actual consumption     |
| Native Run and deadline   | Outstanding commitment |
| Original envelope         | Round counters         |

Moving fresh headroom verification after the existing-operation return is now coherent with the revised equality predicate.

The required actual-port tests after reservation and settlement, changed immutable hash and corrupt partition distinguish the original defect from its correction.

**Disposition:** IF18 T03 ready. Replay must not replenish the envelope or perform additional financial writes.

H02 CLOSED

**Independent platform budget revisions**

The former fixture composition contradiction is resolved.

Actual [allocation-plan.ts::mergeCandidates](https://github.com/DenisSkulovic/offscreen-rpg/blob/38a757b0209c47bcbcb5396b0bc818898d78e3b9/packages/usage-policy/src/allocation-plan.ts?utm_source=chatgpt.com#L379-L425) groups rules by scope, scope key and budget ID. Incompatible revisions or periods under the same identity deny resolution.

The corrected fixture no longer attempts to revise the inherited policy definition through a conflicting scope snapshot.

**Inherited platform restriction**\
`plat-money` · v1

Rolling window

**1 day**

Limit

**100,000 µUSD**

Independent intersecting restriction

**Historical scope restriction**\
`plat-history-money`

3-day rolling window

| v1 | 40,030 | Initial |
| -- | ------ | ------- |
| v2 | 40,029 | Deny    |
| v3 | 40,030 | Admit   |

I also verified the existing grant-binding retry path in [operator.ts:249–290](https://github.com/DenisSkulovic/offscreen-rpg/blob/38a757b0209c47bcbcb5396b0bc818898d78e3b9/packages/commerce/usage-custody/src/operator.ts?utm_source=chatgpt.com#L249-L290). The same binding can be recognized when the refused admission has not created an operation.

The revised proof therefore has a feasible path through the real operator, resolver and runtime ports.

### **Historical usage discriminator**

Illustration of the assigned threshold proof, not an executed SQL result.

Platform cap

### **40,029 µUSD**

40,02940,030

Legacy ignored

39,630

Admit

Legacy counted once

40,030

Refuse

Legacy counted twice

40,430

Refuse

The paired negative and positive results genuinely distinguish zero, single and double historical counting. The additional resolver proof rules out an incompatible-policy denial masquerading as a successful historical threshold test.

**Disposition:** IF18 T06 ready.

H03 CLOSED

**Exact historical metering reconstruction**

This is the most technically consequential correction in Pass 02.

I independently traced the actual settlement producer, retained claim provenance and recovery merge through:

- [settlement.ts:220–242, 325–363](https://github.com/DenisSkulovic/offscreen-rpg/blob/38a757b0209c47bcbcb5396b0bc818898d78e3b9/packages/commerce/usage-custody/src/settlement.ts?utm_source=chatgpt.com#L325-L363): final facts digest.
- [generation-claims.ts:270–308](https://github.com/DenisSkulovic/offscreen-rpg/blob/38a757b0209c47bcbcb5396b0bc818898d78e3b9/packages/commerce/usage-custody/src/generation-claims.ts?utm_source=chatgpt.com#L270-L308): compatible monotonic partial-fact merge.
- [settlement.ts:1320–1523](https://github.com/DenisSkulovic/offscreen-rpg/blob/38a757b0209c47bcbcb5396b0bc818898d78e3b9/packages/commerce/usage-custody/src/settlement.ts?utm_source=chatgpt.com#L1320-L1523): claimed-attempt recovery.
- [observation-validation.ts](https://github.com/DenisSkulovic/offscreen-rpg/blob/38a757b0209c47bcbcb5396b0bc818898d78e3b9/packages/commerce/usage-custody/src/observation-validation.ts?utm_source=chatgpt.com): known usage, terminal commitment and delivered result validation.

The bounded reconstruction is supported by the actual retained data representation.

### **Historical evidence chain**

**Original operation plan**

Immutable classification and plan hash

**Original dispatch receipt**

Operation, attempt, wire, revisions and dispatch instant

**Generation claim**

Original owner and observation provenance

**Partial evidence**

Retained compatible metering fields

**Reconstruct final facts**

Exact digest correspondence

**Compare persisted actual vector**

Requests, input, generated tokens, money, background jobs

**Verified historical contribution**

Only now apply selector and period filtering.

### **Why the 16-candidate reconstruction works**

The committed facts representation contains thirteen fields. Nine are required for known observations. Four are nullable.

Total fields

# **13**

Nullable fields

# **4**

Maximum candidates

# **16**

| Nullable field       | Permitted reconstruction |
| -------------------- | ------------------------ |
| `reasoningTokens`    | Retained value or null   |
| `cachedRead`         | Retained value or null   |
| `cachedWrite`        | Retained value or null   |
| `calculatedMicrousd` | Retained value or null   |

The actual merge preserves earlier nonnull values and refuses conflicting replacements. Consequently, a later lookup's final known observation can differ from the merged record through nullable-field enrichment.

\\[ 2^4=16 \\]

The algorithm searches a small, precisely bounded space of already-retained facts. It does not invent metering values or attempt to recreate arbitrary missing provider data.

The settlement digest selects the exact final representation, subject to strict known-usage validation and claim correspondence.

| Independent counterexample                    | Corrected disposition         |
| --------------------------------------------- | ----------------------------- |
| Changed charge column with unchanged receipt  | Refuse                        |
| Changed dispatch timestamp                    | Refuse                        |
| Valid receipt crossed with another plan       | Refuse                        |
| Missing or crossed generation claim           | Refuse                        |
| Legitimately enriched lookup evidence         | Reconstruct exact final facts |
| Unsupported historical representation         | Refuse                        |
| Corrupt fact excluded by the current selector | Refuse before filtering       |

I accept the decision not to introduce another persisted receipt version or schema relation. The existing representation is sufficient for the selected E1 correction, with unsupported historical representations safely refused.

The shared validator is also explicitly reused by retirement, eliminating a second, potentially weaker historical interpretation.

**Disposition:** IF18 T02–T04 and IF19 T02 ready on H03.

H04 CLOSED

**Final database clock boundary**

The revised packet does more than move the clock read. It establishes an explicit interval during which the already-computed commitment remains valid.

This is compatible with actual [window-semantics.ts](https://github.com/DenisSkulovic/offscreen-rpg/blob/38a757b0209c47bcbcb5396b0bc818898d78e3b9/packages/usage-policy/src/window-semantics.ts?utm_source=chatgpt.com) and the existing [dispatch authorization transaction](https://github.com/DenisSkulovic/offscreen-rpg/blob/38a757b0209c47bcbcb5396b0bc818898d78e3b9/packages/commerce/usage-custody/src/dispatch.ts?utm_source=chatgpt.com#L880-L1133).

### **Corrected dispatch sequence**

Final time within interval: persist using t₁.

Boundary crossed: refuse, retain custody, mint nothing.

The selected interval is conservative and sufficient:

| Window type                      | First possible membership change            |
| -------------------------------- | ------------------------------------------- |
| Fixed                            | Current period end                          |
| Rolling                          | Earliest applicable settled dispatch expiry |
| Rolling without matching history | No historical expiry boundary               |
| Outstanding unresolved exposure  | Never ages out                              |

The final DB read also rechecks operation and Activity margins, binding expiry, grant expiry, frozen route validity and elapsed monotonic budget.

The current authority recheck already establishes that dispatch platform and grant revisions equal the original operation's pinned revisions. This supports both the new historical identity validator and the final dispatch boundary.

I specifically accept **refusal rather than recalculation** when a relevant boundary is crossed. It preserves safety, avoids a repeated history query inside the lock and leaves the existing reservation/recovery model intact.

The assigned proof correctly uses successive controlled DB clock readings through the actual dispatch port, rather than mocking the final authorization result.

**Disposition:** IF18 T04 ready.

H05 CLOSED

**Lane-wide retirement quiescence**

The corrected contract now matches the ratified [usage-policy CONTRACT.md §29](https://github.com/DenisSkulovic/offscreen-rpg/blob/38a757b0209c47bcbcb5396b0bc818898d78e3b9/packages/usage-policy/CONTRACT.md?utm_source=chatgpt.com#L29).

The selected global probes are grounded in actual [legacy-cutover.ts::verifyQuiescence](https://github.com/DenisSkulovic/offscreen-rpg/blob/38a757b0209c47bcbcb5396b0bc818898d78e3b9/packages/commerce/usage-custody/src/legacy-cutover.ts?utm_source=chatgpt.com#L430-L489), with the necessary additional operation-window exposure check.

**Account A**

Retirement requested

No open operation

No unresolved exposure

**Account B**

Active operation

Outstanding commitment

**Shared lane quiescence check**

Both accounts are inside the same retirement safety boundary.

Retirement refused

The correction now distinguishes global safety from scope-specific historical expiry.

| Transition                         | Global quiescence required? |
| ---------------------------------- | --------------------------- |
| New account/story retirement       | Yes                         |
| Later equivalent replacement ID    | Yes                         |
| Retaining an existing tombstone    | No                          |
| Ordinary compatible limit revision | No retirement-specific gate |
| New platform retirement            | Prohibited                  |

Permanent identity, unchanged old markers, database-stamped retirement time and no immediate equivalent reset are preserved.

The conservative prohibition on **all new platform retirement transitions in E1** is an acceptable bounded choice. It avoids introducing an unratified distinction between ordinary platform definitions and protected safety restrictions.

The actual SQL discriminator now includes the indispensable foreign-account active-operation case and an equivalent-replacement case under foreign exposure.

**Disposition:** IF19 T01–T03 ready.

M01 CLOSED

**Absolute expiry proof**

The previous helper in [fixture-db.mjs:1135–1140](https://github.com/DenisSkulovic/offscreen-rpg/blob/38a757b0209c47bcbcb5396b0bc818898d78e3b9/tools/verification/suites/packages/inference/fixture-db.mjs?utm_source=chatgpt.com#L1135-L1140) measures elapsed DB time since invocation.

The new assigned helper instead proves the actual expiry of the original attributable dispatch.

\\[ t\_{\text{cutoff}}=t\_{\text{dispatch}}+15{,}000\text{ ms} \\]

Rolling-window membership excludes the dispatch at equality, as confirmed in the actual window semantics.

The bounded 20-second poll, monotonic wait budget and final DB recheck are appropriate. The existing 120-second cumulative SQL group allowance remains unchanged.

Actual timing feasibility still belongs to qualification. An unexpected timing failure must not be converted into PASS.

**Disposition:** IF19 T03 ready. M01 no longer needs a deferred finding.

## **5. Per-task readiness**

### **IF-E1-18**

6/6 ready

1. **T01 · Exact legacy verifier and cutover**

   Pass 01 accepted disposition retained.
2. **T02 · Shared historical projection**

   H03 closed. Exact receipt, claim and metering reconstruction.
3. **T03 · Publication and admission**

   H01/H03 closed. Correct immutable replay and mutable accounting.
4. **T04 · Dispatch remaining commitment**

   H03/H04 closed. Own-window U+P and final DB clock.
5. **T05 · Owned seed and verifier composition**

   Pass 01 accepted disposition retained.
6. **T06 · Actual threshold proof**

   H02 closed. Independent platform budget revisions.

### **IF-E1-19**

3/3 ready

1. **T01 · Permanent tombstone transition**

   H05 closed. Permanent identity and platform protection.
2. **T02 · Transition-specific quiescence**

   H03/H05 closed. Shared validator and lane-wide exposure checks.
3. **T03 · Actual retirement discriminator**

   H05/M01 closed. Foreign exposure, replacement and absolute expiry proofs.

The existing nine-card decomposition remains appropriate. No additional Changes or architecture review are necessary.

The deliberately combined typed build gates should remain in place. There is no benefit in forcing intermediate builds across temporarily incomplete private interfaces.

## **6. Repository readiness gates**

| Gate                      | Result | Assessment                                        |
| ------------------------- | ------ | ------------------------------------------------- |
| G0. Identity and custody  | PASS   | Candidate and target ancestry verified            |
| G1. Source truth          | PASS   | Corrected algorithms reconcile with actual source |
| G2. Decisions closed      | PASS   | Material contracts explicitly selected            |
| G3. Child context         | PASS   | Affected tasks have bounded implementation routes |
| G4. Parent dispatch       | PASS   | Legal dispatch after named predecessor receipts   |
| G5. Dependencies          | PASS   | Shared ownership correctly serialized             |
| G6. Assigned proof        | PASS   | Essential discriminators assigned                 |
| G7. Economics and closure | PASS   | Proportionate builds and focused verification     |

G6 is a judgment of **proof readiness**, not a claim that the assigned tests have passed.

## **7. Recommended construction sequence**

**IF-E1-17**

Acceptance pending

Complete assigned closure battery and source join.

**IF-E1-18**

READY

Six ordered cards · historical projection, replay, dispatch and proof construction.

T01

T02

T03

T04

T05

T06

**IF-E1-19**

READY

Three ordered cards · retirement identity and qualification discriminator.

T01

T02

T03

**Joint offline closure**

Reconcile exact joined source and predecessor proof obligations.

**Joint SQL/native qualification**

Separately authorized owner-operated proof.

The first eligible successor dispatch is IF18 T01, after IF17's assigned closure and verified source join, subject to explicit commission. IF19 T01 follows the accepted IF18 source join.

No blanket dependency on unrelated Designs is introduced.

## **8. Qualification status**

Planned SQL segments

# **0 / 25**

NOT RUN

Native groups

# **0 / 5**

NOT RUN

Preserve the 101 reported IF17 offline harness tests and its remaining assigned closure battery. These tests were not rerun by this review.

The P01 qualification blocker remains operative until IF19's actual retirement discriminator has been constructed and the resulting source accepted. Readiness alone does not remove that blocker.

Real retained production provenance, funded inference, native execution and final Design acceptance remain separately held.

## **9. Evidence receipt and limitations**

Reviewed the corrected execution contracts, affected task cards, source maps, assigned proofs, current `AGENTS.md`, `CHATGPT.md`, applicable readiness, review, artifact-quality, work-authority and verification standards. Reused the persisted [Pass 01 independent verdict](https://github.com/DenisSkulovic/offscreen-rpg/blob/38a757b0209c47bcbcb5396b0bc818898d78e3b9/work/changes/open/inference-foundation/readiness/corrective-pass-01.md?utm_source=chatgpt.com).

Activated the repository's durable-operations and testing-evidence guidance for the affected transaction, replay and proof boundaries.

Limitations and decisions:

- Remote GitHub source inspection only. Local worktrees and dirty paths were not observable.
- The sessions index was accessible, but its linked `work/sessions/2026-12-01.md` returned HTTP 404. This did not prevent the technical review because the current packets and persisted Pass 01 verdict were available.
- Unaffected Pass 01 dispositions were deliberately preserved rather than independently re-audited.
- No repository modifications, builds, tests, SQL, Temporal, migrations, deployment or provider operations were performed.
- No implementation or live-operation authority is inferred from this verdict.

The authorized custodian should persist this receipt as `work/changes/open/inference-foundation/readiness/corrective-pass-02.md` and reconcile the session index. This has not been performed remotely.

## **10. Final committee disposition**

# **READY · 0C / 0H / 0M**

IF-E1-18

Ready, dependency-gated

IF-E1-19

Ready, dependency-gated

Reviewed candidate

`38a757b0209c47bcbcb5396b0bc818898d78e3b9`

Observed integration baseline

`1d22f142ff27b5eb56a3773f1d7a93a0fcfc2103`

**No Pass 03 required.** Preserve the ratified architecture, close IF17's existing acceptance obligations, and proceed to owner commission and ordered construction of IF18 and IF19.
