# **USG-D01 E2 | Independent design defense | Committee pass 04**

REVISE AND RE-DEFEND

10 December 2026

# **Retain the architecture. Correct the custody boundaries.**

The protected snapshot successor is materially simpler than the previous online-maintenance design. Its fundamental accounting and reconstruction strategy is defensible. The remaining deficiencies concern financial transition integrity, maintenance permissions, incident classification and administrative integration.

Critical

# **0**

High

# **5**

Medium

# **1**

Low

# **1**

&#x20;Architectural direction retained

&#x20;Design acceptance blocked by five findings

&#x20;Construction, integration and activation remain unauthorized

**Do not return to the five-relation online-maintenance protocol. Do not commission another broad specimen campaign.** Neither is necessary to resolve the findings below.

## **1. Review identity and authority**

| Item                      | Independently observed                                                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Repository                | `DenisSkulovic/offscreen-rpg`                                                                                                           |
| Integration branch        | `main`                                                                                                                                  |
| Current main              | [`9532c743442c`](https://github.com/DenisSkulovic/offscreen-rpg/commit/9532c743442cf44a1e0e8dd57d4d655a760731ed?utm_source=chatgpt.com) |
| Design branch             | `design/usg-d01-e2-simplified`                                                                                                          |
| Reviewed candidate        | [`8612861fa97f`](https://github.com/DenisSkulovic/offscreen-rpg/commit/8612861fa97f46e4a0482b533aac83f3a0d13c91?utm_source=chatgpt.com) |
| Candidate source baseline | `a9e0b20a762e`                                                                                                                          |
| Dossier blob              | `2044aeb7413070ececafcefc1f7af15bc85c2b91`                                                                                              |
| Review role               | Independent architecture reviewer                                                                                                       |
| Repository mutations      | None                                                                                                                                    |

**Full reviewed candidate SHA:**

`8612861fa97f46e4a0482b533aac83f3a0d13c91`

The remote branch resolves to this exact commit. Its commit message and dossier explicitly identify the final reconciliation, including the four owner decisions, receipt permission changes, narrow initialization function and convergence obligations.

**Identity limitation:** the separate final reconciliation conversation receipt was not retrievable. I independently established the published reconciliation commit from GitHub instead. This verdict applies exclusively to `8612861fa97f…`; if your separate receipt names a different SHA, the verdict must not be transferred to that revision. I did not substitute `fbf1cbb6b4dd`.

### **Repository instructions and baseline drift**

I refreshed the current [AGENTS.md](https://github.com/DenisSkulovic/offscreen-rpg/blob/9532c743442cf44a1e0e8dd57d4d655a760731ed/AGENTS.md?utm_source=chatgpt.com), CHATGPT.md, review policy and design method, and examined the authoritative requirements and relevant current source paths.

Main is four commits ahead of the candidate's declared source baseline. The intervening changes concern Story Play content simplification and native authentication, including Admin's AuthN import and API problem-details handling.

No intervening Usage source change was identified. The actual Admin/API response mapping must nevertheless be refreshed at implementation readiness. I found no baseline drift that invalidates the central accounting mechanism.

This is a design defense with focused source inspection and reuse of the previous committee evidence, not an exhaustive fresh repository-wide writer audit or native implementation qualification.

## **2. Four independent review dimensions**

**Requirements integrity**

Correction required

All four owner policy decisions are substantially reconciled. The new incident reason and escalation contract remain insufficiently established.

**Completeness**

Correction required

Accounting algebra is sound. Exact transition maintenance, native session termination and competing-claim clearance have remaining defects.

**Necessity**

Architectural direction defended

Two derived relations, durable scope epochs and protected snapshot activation are proportionate to the accepted requirements.

**Transition**

Conditional and evidence-gated

The migration direction is credible. Actual role compatibility, complete writer exclusion, historical preservation and joint qualification remain mandatory.

### **Owner decisions**

| Ratified outcome                          | Review disposition                                           |
| ----------------------------------------- | ------------------------------------------------------------ |
| Operation-local incident isolation        | Accepted; classification implementation needs correction     |
| No automatic financial-history expiry     | Accepted                                                     |
| Initial growth and qualification envelope | Accepted                                                     |
| Variable-duration protected maintenance   | Accepted                                                     |
| Historical allowance preparation refusal  | Accepted; permission and publication details need correction |

The review does not reopen these product decisions.

# **3. Blocking findings**

All dossier references below refer to the [exact reviewed E2-CANDIDATE.md](https://github.com/DenisSkulovic/offscreen-rpg/blob/8612861fa97f46e4a0482b533aac83f3a0d13c91/work/designs/open/usage/E2-CANDIDATE.md?utm_source=chatgpt.com).

## **USG-E2-R04-H01 | HIGH**

### **Exact-once projection maintenance is not sufficiently determined**

Financial integrity

**Anchors:** Dossier §4, `maintain_rule_projections`; §5 A2 writer table; §6 writer map. Current source: `operations.ts` `openIn`, `reserveIn`, `releaseReservedAttempt`, `closeIn`; `settlement.ts` `applyObservation`; `dispatch.ts` `authorizeIn`.

The candidate correctly requires projection changes to occur atomically with authoritative fact transitions. It does not sufficiently specify how the protected function obtains the exact before-state, after-state and transition identity, or how it prevents applying the same transition twice.

This matters because the function is called after the authoritative transition. At that point, the previous state may no longer be recoverable from the current mutable attempt or operation row alone.

Consider an ordinary operation:

Illustrative accounting counterexample, micro-USD

|                 | Before | After settlement |
| --------------- | ------ | ---------------- |
| Operation cap   | 100    | 100              |
| Booked actual A | 0      | 30               |
| Pending P       | 40     | 0                |
| Unused U        | 60     | 70               |
| Total held H    | 100    | 70               |

Correct held delta

**−30**

Accidentally repeated delta

**−60**

A repeated delta can create false headroom without producing a negative projection or a semantics mismatch. The ordinary admission checks would not necessarily detect it.

There is also a real multi-transition source path: current `closeIn` changes the operation's closure state and then releases its reserved attempts through `releaseReservedAttempt`. The design needs to establish exactly how those changes are accounted for without overlapping deltas.

**Concrete consequence:** undercounted exposure, double-counted expense, or a valid-looking but incorrect active projection.

**Necessary correction:**

Establish a single, determinate transition-maintenance contract covering preimage, postimage, transition identity, finance-lock participation, exact-once application and compound transitions. Explicitly specify whether the protected function relies on trusted conditional fact transitions or independently verifies their occurrence and uniqueness. Do not claim stronger database enforcement than the chosen mechanism supplies.

Closure must account for the complete reserved-attempt inventory, not merely a successful bounded prefix of `listAttempts`.

**Closure criterion:** the design explains why duplicate settlement, duplicate close, compound close/release, direct invocation outside the expected transition and ambiguous commit cannot create an incorrect valid projection. Add the corresponding focused native witnesses.

This finding does **not** require another ledger, generic event framework or additional permanent relation.

## **USG-E2-R04-H02 | HIGH**

### **Native maintenance termination can bypass verified activation**

Permission and transaction integrity

**Anchors:** Dossier §4 protected-function table; §5 A1, A4 and Receipt integrity; §6 Roles; §8 direct SQL witnesses.

The allowance-login correction is directionally sound. Denying access to `maintenance_id` and `projection_target_id`, combined with explicit NULL-safe CHECKs, prevents the newly restricted allowance role from manufacturing the protected receipt kinds.

However, the proposed maintenance lifecycle gives the protected operator direct INSERT rights on those columns, while defining an active session by the absence of a terminal receipt.

The CHECK and self-referencing FK verify identity shape, not the occurrence of successful activation.

#### **Intended terminal path**

Valid active session

Verify stage, epoch, revision and authority

Atomic projection switch + terminal receipt

#### **Unexcluded direct SQL path**

Protected operator inserts terminal receipt

Session appears terminated without verified activation

A terminal referencing a non-start action or a foreign scope is not rejected merely because the application normally invokes a function that checks those conditions. A direct INSERT does not invoke that function.

The design also contains an ordering contradiction:

- The §4 function contract requires the terminal receipt to have been written by the current transaction before activation.
- §5 A4 verifies that the session is active, switches the projections and inserts the terminal receipt afterward.

Under the stated session predicate, inserting the terminal first makes the session inactive.

**Concrete consequence:** fabricated completion, premature restriction removal, false recovery receipts, or an activation procedure whose preconditions cannot simultaneously hold.

**Necessary correction:** establish one unambiguous native transaction boundary for terminal receipt creation and the protected state transition. The protected operator must not be able to bypass the claimed native lifecycle enforcement with an ordinary receipt INSERT.

Abandonment remains an authorized operation, but its exact session identity and scope must be enforced. Activation must not become abandonment by accidentally inserting a valid-shaped terminal.

**Closure criterion:** native direct-SQL witnesses reject a fabricated completion without activation, wrong-kind reference, foreign-scope termination and second terminal, while legitimate activation and explicit abandonment remain atomic and replayable.

This is the principal remaining correction to pass-03 H03.

## **USG-E2-R04-H03 | HIGH**

### **Same-lane competing claims can leave one operation falsely clear**

Effect custody and publication

**Anchor:** Dossier §3, Cross-claim fence; Protected clearance and resume; Complete authorization predicates.

The revised attribution-before-claim ordering is substantially correct. An uncorroborated allegation must not stop another namespace simply because the report contains that namespace's identifier.

The remaining defect is narrower.

The cross-claim paragraph explicitly requires paired systemic holds when the claimants' lanes differ, or when an initially mismatching report is corroborated by independent evidence. It does not establish the same mandatory paired fence for a compatible, authenticated contradictory claim involving two attempts on the **same lane**.

Stopping the lane is not equivalent to fencing both operations' publication and retry clearance.

Current `publicationClearance` in `composition/clearance.ts` reasons about the exact operation, its attempts, pending money and its unresolved incidents. It does not simply declare every operation on a stopped lane unpublishable.

Therefore, the original claimant could retain an apparently clear operation while the new contradictory claimant receives the only incident.

**Concrete consequence:** disputed supplier custody does not necessarily block both affected operations from future publication or retry decisions.

**Necessary correction:** require paired exact-attempt fencing for every established competing claim, regardless of whether the two authoritative lane IDs are equal. Preserve the existing distinction between an established conflict and an unverified allegation.

No debit transfer, automatic reassignment or broad lane-wide publication ban is necessary.

**Closure criterion:** include both same-lane and cross-lane collisions, an already-settled original claimant, and an uncorroborated allegation control. Both established claimants must be blocked by their own unresolved custody evidence.

This is a residual pass-03 H01/H02 interaction.

## **USG-E2-R04-H04 | HIGH**

### **Incident escalation and the new reason contract are incomplete**

Requirements integrity

**Anchors:** Dossier §3, classification table and Protected clearance; [Usage REQUIREMENTS.md](https://github.com/DenisSkulovic/offscreen-rpg/blob/8612861fa97f46e4a0482b533aac83f3a0d13c91/packages/commerce/usage/REQUIREMENTS.md?utm_source=chatgpt.com), Required behavior, Incidents and recovery.

The owner has resolved the policy question. An ordinary attributable unknown is operation-local. Payer-wide and systemic escalation are required where narrower isolation is not demonstrably safe.

The candidate introduces `unknown_execution` as a new persisted runtime hold reason. The canonical Usage requirement set still enumerates the existing reasons without it.

More importantly, the classification table leaves payer-wide escalation dependent on an abstract judgment that the uncertainty affects payer authority or allowance integrity. It does not establish a sufficiently determinate evidence-to-reason-to-class contract. Its systemic row also includes integrity anomalies, creating overlap with the payer-class example.

| Evidence                                  | Desired restriction | Status                    |
| ----------------------------------------- | ------------------- | ------------------------- |
| Compatible early effect ID                | Slot only           | Determinate               |
| Attributable terminal unknown             | Operation           | Determinate in dossier    |
| Exact settled charge, missing metering    | Operation           | Determinate               |
| Payer-wide integrity uncertainty          | Payer               | Insufficiently determined |
| Conflicting attribution or shared custody | Systemic            | Substantially determined  |

**Concrete consequence:** different writers could classify equivalent payer-integrity events differently, either unnecessarily stopping unrelated operations or allowing work where the payer's financial integrity cannot be established.

A new persisted reason also lacks a fully reconciled requirements and recovery contract.

**Necessary correction:** establish the exact trusted evidence and reason-specific predicates for each supported escalation. Explain which path produces payer-class incidents and what evidence can resolve them. Reconcile `unknown_execution` across the canonical requirement and affected observation/recovery contracts, or retain an existing reason if it fully expresses the required behavior.

A caller must never choose the hold class as an unrestricted input.

**Closure criterion:** deterministic classification and acknowledgement contracts, including operation, payer and systemic cases, their precedence and incomplete-evidence controls.

No further owner policy decision is required unless the designer discovers a genuine change to the already ratified outcome.

## **USG-E2-R04-H05 | HIGH**

### **The allowance successor lacks complete read-role and protected preparation integration**

Administrative integration

**Anchors:** Dossier §5 B, `initialize_empty_sponsored_projection`; §6 Roles and Admin startup permission checks.

Actual source inspected:

| Source                                         | Relevant anchor                       |
| ---------------------------------------------- | ------------------------------------- |
| `usage/src/account-administration.ts`          | `projectPolicy`, lines 254–295        |
| Same file                                      | `readLifetimeUsage`, lines 297 onward |
| Same file                                      | `readAccountUsage`, lines 606 onward  |
| `infra/development/admin-allowance-grants.sql` | Lines 10–19                           |
| `admin/src/db/permissions.ts`                  | `ALLOWANCE_RIGHTS`, lines 87–146      |

There are two related deficiencies.

**First, the administrative read path.** The current dedicated allowance database handle performs both account usage reads and allowance mutations. `projectPolicy` currently uses raw `projectRule` reads.

The candidate requires existing effective rules to read through valid projections and to report unavailable if their projections are missing or faulted. Yet the role map gives projection SELECT privileges to the composed runtime role and grants the allowance role only its existing column privileges plus the narrow initialization function.

The current allowance grant file cannot read either new projection relation. It also does not possess the successor's new hold-class columns.

Consequently, a literal implementation of the proposed role map cannot perform the required administrative read while passing the exact startup permission inventory.

**Second, protected preparation.** The canonical owner decision requires historical first-time allowance preparation at zero, preserving all other rules. The general protected additive-publication path must explicitly enforce that special preparation contract, rather than leaving it solely as an instruction to the operator.

The empty-history initialization function must also establish that the current-transaction receipt binds the exact account-scope publication, not merely a matching result revision.

**Concrete consequence:** an unusable administrative read under the exact intended login, or an underspecified protected route that bypasses the intended preparation workflow.

**Necessary correction:** settle the least-privilege read path, its exact required columns or equivalent narrow read boundary, and corresponding startup inventory. Preserve the prohibition on general projection mutation and maintenance authority.

Make protected zero-limit preparation an enforced publication contract for the applicable historical-account path, with exact previous-rule preservation and receipt identity.

**Closure criterion:** the real allowance login can read existing valid rules, refuses missing or faulted ones, performs the approved empty-history initialization, definitely refuses historical accounts, and cannot bypass zero-limit preparation or acquire general maintenance permissions.

The Usage → Admin → API → Web refusal mapping itself is satisfactory.

# **4. Nonblocking findings**

| ID      | Severity | Finding and disposition                                                                                                                                                                                                                                                                                                                                                                               |
| ------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R04-M01 | Medium   | **Retained complexity footprint.** §§6–7 establish the structural reduction from five derived/build relations to two, but do not quantify the resulting SQL/function and TypeScript footprint. Record the current and estimated successor footprint at packet preparation, including retired paths. Verify actual size at built-result review. Do not manufacture abstractions to meet a line target. |
| R04-L01 | Low      | **Convergence evidence wording.** Discriminator 10 case 4 does demonstrate synthetic reconstruction and successful activation after the preceding settlement. §7 should distinguish that measured recovery from the unexecuted integrated convergence obligation involving admission restrictions, real roles, writers and unknown exposure.                                                          |

Neither warrants another review pass by itself.

# **5. Accounting and monetary custody assessment**

## **5.1 Exact arithmetic**

The candidate's fundamental monetary algebra is correct.

\\[ A=\sum_i \left\lceil USD_i \times 10^6\right\rceil \\]

\\[ P=\sum\_{\text{pending attempts}} bound_i \\]

\\[ U= \begin{cases} \max(0,cap-A-P), & \text{open}\\\ 0, & \text{closed} \end{cases} \\]

\\[ H=P+U \\]

For each matching rule, the charged quantity is:

\\[ \text{WindowDebit}+\sum H \\]

The distinction between the authoritative facts and derived aggregates is preserved. Limits come from the trusted current policy; stored projection semantics are not another policy authority.

### **Independent arithmetic illustration**

Illustrative values in micro-USD, not measured product data

Operation cap

### **100**

Booked actual

### **30**

Pending bound

### **40**

Operation openOperation closed

Booked

Pending

Unused

Unused U

# **30**

Total held H

# **70**

Total exposure

# **100**

The unused envelope remains held while the operation is open.&#x20;

The design preserves per-attempt ceiling, exact decimal custody, original authorization time, whole-task reservation and independent overlapping rules. I found no fundamental mathematical error in the proposed window decomposition.

The important caveat is H01: correct algebra does not establish that every actual writer applies it correctly.

## **5.2 Settlement independence**

| Situation                         | Required behavior preserved by design              |
| --------------------------------- | -------------------------------------------------- |
| Policy revoked or malformed       | Settlement remains available                       |
| Allowance lowered below liability | Exact charge remains payable                       |
| Maintenance active                | Settlement, release and closure proceed            |
| Logical projection fault          | Fault derived row; retain monetary truth           |
| Unexpected SQL/storage failure    | Roll back transaction; preserve original liability |
| Late supplier charge              | Book exact attributable amount                     |
| Epoch exhausted                   | Deny admission and activation, not settlement      |

This separation is correct. A derived projection is an admission accelerator, not the financial ledger.

## **5.3 Fact-epoch completeness**

The choice of scope epochs over per-rule epochs is justified. A newly introduced rule does not have a pre-existing projection row whose epoch could protect its reconstruction.

#### **Mutation of account A on the live transport**

The current writer paths identified in `operations.ts`, `dispatch.ts`, `settlement.ts` and protected reconciliation correspond substantially to the dossier's writer table. Money-neutral effect assignment and Run binding need not independently advance the monetary fence.

The nonwrapping exhaustion rule is also appropriate. A practically unreachable counter-exhaustion event may stop fresh admission, but must never sacrifice actual liability custody.

**Disposition:** the fence architecture is retained. The exact transition-maintenance contract and native complete-writer proof remain necessary.

# **6. Snapshot maintenance and convergence**

The selected mechanism is conceptually sound.

The intended lifecycle is acceptable, subject to correcting the native terminal-receipt boundary in H02.

### **Why it converges**

The critical change is the owner's acceptance that fresh funded transitions may remain unavailable during maintenance.

The affected scope stops admitting new financial activity. Already authorized effects can settle. Reserved exposure can be released. Unknown exposure remains held without needing to resolve.

An unchanged unknown attempt does not invalidate a snapshot merely by existing. A later monetary mutation does invalidate it.

Therefore, after the last relevant mutation, an exact reconstruction can activate successfully. There is deliberately no promise that the last mutation will occur within a particular time.

The atomic abandonment-and-replacement transaction is appropriate. It prevents a momentary admission gap between two maintenance sessions of the same scope.

### **Remaining proof boundaries**

Native lock compatibility during staging, lost acknowledgements, epoch exhaustion, explicit replacement and actual admission restrictions remain unproved. These are focused qualification obligations. They do not justify another general reconstruction benchmark.

# **7. Independent necessity defense**

## **The architectural simplification is substantial**

#### **Proposed derived accounting and maintenance relations**

Previous online protocol

5 relations

Protected snapshot successor

2

Derived/build relations

# **−60%**

Total financial relations

# **12 → 9**

Comparison between design proposals, not measured production source reduction. Seven existing authoritative relations remain.

The more important simplification is not the table count.

| Responsibility           | Previous protocol                          | Current successor                |
| ------------------------ | ------------------------------------------ | -------------------------------- |
| Changes during build     | Capture and accumulate deltas              | Invalidate stale snapshot        |
| Build registration       | Dedicated machinery                        | Existing admin action history    |
| Completion evidence      | Separate build-result custody              | Verified staged rows             |
| Activation               | Reconcile baseline and accumulated changes | Verify epoch and switch rows     |
| Maintenance availability | Uninterrupted admission                    | Explicitly restricted scope      |
| Recovery from stale work | More lifecycle coordination                | Explicit abandonment and rebuild |

The previous design paid substantial complexity to maintain availability during reconstruction. The owner has removed that requirement.

Keeping the old complexity now would be difficult to justify.

## **Conventional alternatives**

**Raw-fact accounting on every gate**

Rejected on workload evidence

Simple storage, but history-dependent work occurs on the ordinary financial critical path.

**Reconstruction inside one finance transaction**

Rejected by discriminator 09

Platform reconstruction fails the existing transaction budget at the qualification history.

**Online incremental generation protocol**

Unnecessary under the revised availability requirement

Technically credible, but retains delta and completion machinery the selected product no longer requires.

**Protected snapshot reconstruction**

Retain selected architecture

Native PostgreSQL transactions, consistent snapshots, advisory locks, exact freshness checks and short atomic activation.

### **Why the retained mechanisms earn their existence**

`usage_rule_total` owns the derived rule identity, held total, semantics and readiness. `usage_rule_bucket` owns the variable-cardinality time-window amounts.

Collapsing these into a large mutable JSON balance would make individual bucket updates and integrity checks less direct. Introducing a separate mutable generation framework would restore unnecessary lifecycle machinery.

Durable epochs protect reconstruction for rules that may not yet exist. Protected functions enforce meaningful write boundaries. Existing administrative actions provide replayable lifecycle custody.

I would retain all of those responsibilities, while allowing the designer to adjust the exact protected-function boundary to resolve H01 and H02.

**Necessity conclusion: no material architectural overengineering established in the selected two-relation successor.** This is an affirmative judgment, not simply the absence of an objection.

# **8. Evidence assessment**

I inspected the actual [snapshot reconstruction specimen](https://github.com/DenisSkulovic/offscreen-rpg/blob/8612861fa97f46e4a0482b533aac83f3a0d13c91/work/designs/open/usage/specimens/e2/snapshot-reconstruction-discriminator.py?utm_source=chatgpt.com) and [raw JSON receipt](https://github.com/DenisSkulovic/offscreen-rpg/blob/8612861fa97f46e4a0482b533aac83f3a0d13c91/work/designs/open/usage/specimens/e2/receipts/2026-12-10-pg18-snapshot-reconstruction-1m.json?utm_source=chatgpt.com).

Specimen checks

# **23/23**

Historical operations

# **1,000,000**

Heavy account

# **100,000**

operations

Peak sampled memory

# **977 MiB**

2 GiB container limit

PostgreSQL 18.7 · 2 CPUs · isolated synthetic fixture

### **Reconstruction and activation measurements**

#### **Off-lock reconstruction, including independent verification**

Platform, 2 rules

8.85 s

Platform, 20 rules

25.06 s

Fresh rebuild after settlement

25.18 s

Heavy account, 20 rules

1.64 s

#### **Measured finance-lock occupancy during activation**

Platform initialization

5.99 ms

Platform repair

5.63 ms

Fresh platform rebuild

5.62 ms

Typical account

7.59 ms

These are compelling discriminators for separating reconstruction from activation.

The 20-rule platform build spent approximately 19.75 seconds on its independent oracle. That expensive verification belongs outside the finance lock, and the proposed design puts it there.

### **Qualification distinction**

| Evidence                                  | Status   |
| ----------------------------------------- | -------- |
| Discriminator 10, 23 assertions           | PASS     |
| Snapshot staleness under settlement       | Measured |
| Fresh rebuild after settlement            | Measured |
| Account-specific epoch isolation          | Measured |
| Actual protected function privileges      | NOT RUN  |
| Complete production writer participation  | NOT RUN  |
| Native maintenance admission restrictions | NOT RUN  |
| Real global resume                        | NOT RUN  |
| Story Play/DUR/Models composition         | NOT RUN  |
| Combined capacity qualification           | NOT RUN  |

The receipt reports all 23 specimen checks passing. I verified that reported result directly from its JSON content. I did not independently recompute the published SHA-256 values or rerun the specimen.

**There is sufficient mechanism feasibility evidence to continue design correction without another benchmark campaign.**

# **9. Remaining focused scope assessments**

| Scope                                             | Independent judgment                  |
| ------------------------------------------------- | ------------------------------------- |
| Whole-task combined admission                     | Retain                                |
| Platform/account scope separation                 | Retain                                |
| Exact transport-pooled historical attribution     | Retain                                |
| One finance lock                                  | Retain                                |
| Partial unique per-operation possible-send index  | Retain                                |
| Complete lane possible-send count                 | Retain                                |
| One-use permit following acknowledged commit      | Retain                                |
| No remint after uncertain commit or replay        | Retain                                |
| Attribution before claim or classification        | Retain, with H03/H04 corrections      |
| Reason-specific incident acknowledgement          | Retain, with H04 correction           |
| Historical systemic hold compatibility            | Retain                                |
| Complete incident predicates beyond bounded lists | Retain                                |
| Policy-independent settlement                     | Retain, with H01 correction           |
| Immediate limit-only policy publication           | Retain                                |
| Projection fault fencing                          | Retain                                |
| Protected snapshot repair                         | Retain, with H02 correction           |
| Explicit session replacement                      | Retain                                |
| Definite historical allowance refusal             | Retain, with H05 correction           |
| Global resume with complete monetary evaluation   | Retain; native capacity evidence owed |

I found no justification for introducing a reaper, lease-based liability expiry, separate slot counter, per-story monetary scope, external financial service, delta stream or automatic maintenance retry.

The conservative historical recovery exclusions remain legitimate. An amount-conflict case needing invoice correction does not become safely resolvable merely because E2 is more concurrent.

# **10. Migration and transition**

The migration direction preserves the required financial continuity.

1

**Historical preflight**

Inventory migration history, rules, story liabilities, unresolved effects, duplicate lanes and actual roles.

2

**Exclude incompatible writers**

Establish quiescence. Preserve authoritative facts and existing recovery obligations.

3

**Initialize and independently verify projections**

Retain historical vectors, digests, timestamps, IDs and hold semantics.

4

**Qualify successor against real source**

Native roles, writer census, settlement races, recovery, composed execution and the capacity envelope.

**Separately authorized cutover**

No mixed writers, destructive downgrade or implicit funded activation.

The implementation packet must make the mixed-writer exclusion operationally enforceable. A rollback to old unmaintaining writers before final cutover must invalidate any accounting stages or initial projections that could subsequently be mistaken for fresh E2 state.

I accept the direction at design resolution. I do not interpret the proposed preflight and rollback descriptions as proof that an actual migration is safe to execute.

C01, H01, H02, DBF-H03/G2, G03, G04, exclusive credential custody and all applicable DUR and supplier gates remain unchanged.

# **11. Previous committee finding dispositions**

| Pass-03 finding                                  | Current disposition                                                                              |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| H01: incomplete incident inventory               | Substantially corrected; residual paired-claim clearance issue in R04-H03                        |
| H02: attribution before classification and claim | Fundamental ordering corrected; residual classification and same-lane interaction in R04-H03/H04 |
| H03: protected write separation                  | Improved materially; R04-H01/H02/H05 remain                                                      |
| H04: fault fence and independent reconstruction  | Design correction accepted; native proof owed                                                    |
| M01: growth and retention                        | Owner decision reconciled                                                                        |
| M02: unknown restriction policy                  | Owner decision reconciled                                                                        |
| M03: expensive predicates and command namespace  | Design direction retained; actual native proof owed                                              |
| M04: online maintenance availability             | Owner decision reconciled; simpler successor justified                                           |
| L01: evidence wording and exclusions             | Retained, with minor wording correction                                                          |

The prior evidence remains valid within its original scope. No previous successful result has been discarded merely because the architecture evolved.

# **12. Required next action**

Return the five High findings together to the existing design owner for **one coordinated correction**.

H01

Exact-once monetary transition maintenance

H02

Native maintenance terminal custody

H03

Same-lane paired claim fencing

H04

Determinate incident classification and requirements

H05

Allowance role and preparation integration

Correct the existing owning sections in place. Preserve the evidence receipt and historical committee findings.

The subsequent independent confirmation should be limited to these corrections, their interactions and consequential baseline drift. It should not reopen accepted owner policy, rerun the broad investigation or demand implementation-stage proof prematurely.

## **Final committee disposition**

## **REVISE AND RE-DEFEND**

Candidate: 8612861fa97f46e4a0482b533aac83f3a0d13c91

Architecture

Retain

Owner policy decisions

Retain

Blocking design findings

5 High

Another broad experiment programme

Unnecessary

Implementation readiness

Blocked

Production activation

Not authorized

**My engineering judgment:** this design is worth completing. The outstanding problems are specific correctness and authority-boundary problems, not evidence that the underlying architecture should be replaced again. The owner-approved maintenance trade-off has eliminated a substantial amount of otherwise necessary complexity.

Persistence destination: `work/designs/open/usage/committee/pass-04.md`, subject to confirmation of the candidate identity against the separate reconciliation receipt and the custodian's verification of the available review path.

This verdict is delivered read-only. No corrections were authored, no repository files were changed, no integration was performed, no specimen was rerun, and no paid calls, migration, production grants or activation occurred.