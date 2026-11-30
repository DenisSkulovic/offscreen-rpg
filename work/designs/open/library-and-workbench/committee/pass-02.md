# **Independent Architecture Committee | FPC-D02 Library and Workbench E1**

**Pass 02 · 30 November 2026 · Focused corrective review**

Overall architecture verdict

# **DEFENDED**

Selected isolated Library and Workbench E1 component architecture.

Critical open

# **0**

High open

# **0**

Medium retained

# **5**

Low retained

# **2**

H01 · Invocation authorization and stage initialization

CLOSED

H02 · Final private artifact authorization

CLOSED

H03 · Durable namespace continuity

CLOSED

All three original blocking findings are satisfactorily corrected in the governing contracts, physical schema candidate and discriminating proof assignments.

No new Critical or High architectural finding was identified within the corrective impact scope. The original component-first architectural direction, independent design-for-change assessment and deferred integration boundaries remain supported.

**A third architecture committee pass is not required.** Owner ratification remains a separate decision.

## **1. Review identity and repository authority**

| Attribute          | Verified value                               |
| ------------------ | -------------------------------------------- |
| Repository         | `DenisSkulovic/offscreen-rpg`                |
| Integration branch | `main`                                       |
| Design branch      | `main`                                       |
| Committee pass     | `02`                                         |
| Role               | Independent architecture reviewer            |
| Permissions        | Read-only                                    |
| Local worktree     | Unobserved                                   |
| Review scope       | LIB-E1-AC-H01–H03 and corrective regressions |

**Exact corrected candidate and current remote main HEAD:**

[569841a32c7db72fb5f033e7d5916f56961b9d35](https://github.com/DenisSkulovic/offscreen-rpg/commit/569841a32c7db72fb5f033e7d5916f56961b9d35?utm_source=chatgpt.com)

**Original reviewed candidate:**

[5f9238109043683c0e02a40e8280cd1b09f0e91c](https://github.com/DenisSkulovic/offscreen-rpg/commit/5f9238109043683c0e02a40e8280cd1b09f0e91c?utm_source=chatgpt.com)

The corrected candidate is three commits ahead of the original candidate, with zero commits behind. Remote main was resolved again after the substantive inspection and remained at the corrected candidate.

The [complete persisted pass 01 verdict](https://github.com/DenisSkulovic/offscreen-rpg/blob/569841a32c7db72fb5f033e7d5916f56961b9d35/work/designs/open/library-and-workbench/committee/pass-01.md?utm_source=chatgpt.com) was recovered and reused.

### **Affected-file drift**

The comparison identifies six modified D02 artifacts and the newly persisted original verdict. Other intervening changes concern historical packet retirement, diagnostic maintenance and inference-readiness review.

No intervening change invalidates the previously inspected D01 contract, managed database interface, neighboring Design assumptions or original architectural evidence.

| Reviewed artifact      | Git blob SHA                               |
| ---------------------- | ------------------------------------------ |
| `CONTRACTS.md`         | `9bf1c6f331974303f519716dd4b87d17385d5900` |
| `SCHEMA.md`            | `fa27d195bb2c67e43bbf8844a8f424fb657fec3e` |
| `PROOF.md`             | `ad6ff4859250791e4f993e1ee9a83261554f079a` |
| `DEFENSE.md`           | `446e54cc608f6eddc43eccbe9496df20a3bfebe5` |
| `schema-lab.py`        | `8457f487017957f032cd1c1df9c775da41a0bf4f` |
| `committee/pass-01.md` | `9312d7a39eefb0089f67583f5f858ec72310dc6a` |

The review applied current AGENTS.md, CHATGPT.md, independent review and corrective-review standards, parallel Design evolution policy, artifact-quality requirements, and applicable durable-operations and security engineering knowledge.

## **2. LIB-E1-AC-H01 | Exact invocation authorization**

CLOSED

**Original severity: High**

**Inspected:** [CONTRACTS §§4–5](https://github.com/DenisSkulovic/offscreen-rpg/blob/569841a32c7db72fb5f033e7d5916f56961b9d35/work/designs/open/library-and-workbench/CONTRACTS.md?utm_source=chatgpt.com), SCHEMA §§2, 4–6, PROOF fixture invocation custody and LIB-A1/A4, schema specimen.

### **2.1 Stage initialization**

The designer selected admission-time stage initialization rather than introducing a separate pre-stage commitment format. This satisfactorily resolves the original circular identity dependency.

**Admission transaction**

Operation admission + capacity reservation + unique stage initialization, fence 0

**Confirmed SQL commit**

**Trusted invocation issuer**

Read existing stage. Allocate invocation ID. Compute and persist exact authorized request commitment.

**D02 mutation reservation**

Independently recompute commitment. Verify authorization, current fence, target and capacity.

**Confirmed effect permit → D01 → settlement**

Original durable identities retained across recovery and replay.

The stage now exists before any invocation or body commitment can be issued. The unique operation and mission constraints, atomic admission and prohibition against lazy stage creation remove the bootstrap ambiguity.

A missing stage after confirmed admission is an integrity failure, not permission to reconstruct the stage or reset its fence.

### **2.2 Exact canonical request binding**

The selected mutation commitment remains:

```
[
  "library.mutation.v1",
  scope,
  stageId,
  invocationId,
  expectedFence,
  operationTuple
]
```

The correction establishes two distinct authorities:

| Authority                 | Responsibility                                                      |
| ------------------------- | ------------------------------------------------------------------- |
| Trusted invocation issuer | Authorize the exact immutable request before invocation             |
| D02                       | Recompute and verify that authorization before accepting a mutation |
| Durable mutation receipt  | Preserve original canonical bytes, reserved identities and outcome  |
| Current stage fence       | Determine whether a new effect remains eligible                     |

The trusted issuer cannot merely authorize an invocation identifier and allow D02 to bind whichever payload arrives first.

The pure server-side `mutationCommitment` export provides one selected codec without moving infrastructure into the portable contracts surface.

### **2.3 Independent counterexample assessment**

| Discriminator                                   | Corrected contractual outcome                             |
| ----------------------------------------------- | --------------------------------------------------------- |
| First legitimate mutation                       | Accepted against existing stage                           |
| Invocation authorized for A, first payload B    | Refused before reservation or effect                      |
| Changed expected fence                          | Authorization mismatch                                    |
| Correctly authorized but stale fence            | Current stage eligibility refusal                         |
| Same invocation, changed body after reservation | Conflict                                                  |
| Concurrent initial requests                     | One stable stage; serialized mutation custody             |
| Admission replay                                | Original admission receipt; no fence reset                |
| Exact settled mutation replay                   | Original receipt, subject to current disclosure authority |
| Recovery of pending effect                      | Original request, digest and reserved identities          |
| Terminal operation                              | No new authorization or effect permit                     |

The correction also separates the original expected fence used for replay identity from the mutable current fence used for new effect eligibility.

This distinction is essential. Comparing every replay against the latest stage fence would break legitimate idempotency; ignoring the current fence on a new reservation would break concurrency protection.

### **2.4 Proof adequacy and regression assessment**

LIB-A1/A4 now explicitly discriminate unauthorized first payloads, stale authorized fences, concurrent initial requests, admission replay, changed requests and exact recovery.

The schema specimen independently varies the scope, stage, invocation, expected fence and mutation body. Its tuple positions agree with the selected canonical format.

The correction introduces no second commitment protocol, runtime scheduler, additional stage authority or new package dependency.

**Disposition:** H01 closed at architecture resolution. Actual source and native concurrency proof remain assigned to construction and qualification.

## **3. LIB-E1-AC-H02 | Final private artifact authorization**

CLOSED

**Original severity: High**

**Inspected:** CONTRACTS §§3–5, [SCHEMA §§3 and 5](https://github.com/DenisSkulovic/offscreen-rpg/blob/569841a32c7db72fb5f033e7d5916f56961b9d35/work/designs/open/library-and-workbench/SCHEMA.md?utm_source=chatgpt.com), PROOF LIB-A2/A4.

### **3.1 Explicit final authorization predicate**

The correction specifies a new read-only `REPEATABLE READ` transaction snapshot after all D01 I/O.

For each private operand, the final check must establish:

- Current owner, running operation and exact mission authority.
- Exact captured view and current grant vector.
- Exact stage identity with `state = open`.
- Active artifact pointer selecting the requested version.
- Immutable artifact kind, target binding and scoped revision matching the initially authorized selection.

The check no longer relies solely on whether the mission itself remains authorized.

### **3.2 Concurrency and linearization**

### **Private artifact read race**

Discard before checkDiscard after check

The final snapshot observes the removed active pointer and suppresses the entire result.

The selected snapshot boundary is coherent and implementable using the existing database transaction interface.

I independently verified that `packages/db/src/transaction/policy.ts` supports both repeatable-read isolation and read-only transactions. No new transaction mechanism is required.

The architecture correctly avoids holding SQL locks during D01 I/O.

### **3.3 Comparison and receipt disclosure**

The amendment explicitly covers derived information, rather than protecting only the document body.

| Result information              | Refuse when either required operand loses eligibility |
| ------------------------------- | ----------------------------------------------------- |
| Artifact bytes                  | Yes                                                   |
| Revision/content equality flags | Yes                                                   |
| Digest or range information     | Yes                                                   |
| Consultation record             | Yes                                                   |
| Eligible artifact handle        | Yes                                                   |

Both comparison operands must satisfy their respective predicates within **one common final snapshot**.

Separate final snapshots could authorize operands against mutually inconsistent states. The corrected contract avoids this ambiguity.

For mutation receipt replay, the distinction between historical execution evidence and present artifact eligibility is also explicit. A superseded or discarded artifact may leave a safe opaque receipt disposition under current running authorization, but it cannot regain an eligible handle or expose its private body.

Terminal or revoked mission authority cannot obtain the protected receipt.

### **3.4 Regression assessment**

The correction does not introduce unnecessary invalidation of unrelated artifacts. An unrelated stage mutation is not grounds to reject an unchanged exact active pointer.

Pending edits do not replace the active selection until settlement. Internal sealed-result verification remains a distinct trusted capability rather than a bypass of ordinary private-read restrictions.

LIB-A2/A4 now assign discriminating tests for discard, revision, seal and termination during I/O, both comparison operands, receipt replay and successful unchanged selections.

**Disposition:** H02 closed. The selected authorization linearization point and private disclosure boundary are sufficiently precise.

## **4. LIB-E1-AC-H03 | Durable namespace continuity**

CLOSED

**Original severity: High**

**Inspected:** CONTRACTS §§4–6, SCHEMA §§2, 4–6, PROOF LIB-A1/A3/A8, schema specimen, actual S3 adapter and D01 implementation interface.

### **4.1 Durable binding before any effect**

The original defect concerned the possibility that two separately valid resolver configurations could route the same reserved scope into different namespaces across executor restarts.

The correction establishes the namespace binding before the first origin effect, in the same transaction as the charged preparation.

**Durable SQL reservation**

Scope identity

**Scope S**

Original binding

**Descriptor A**

Original intent + namespace digest + preparation + capacity charge

Executor restart

**Descriptor A**

Exact retained target and configuration

Original D01 service

Recover original effect

**Descriptor B**

Different otherwise valid namespace

Refuse before I/O

No foreign origin probe

The selected canonical descriptor is:

```
[
  "library.namespace.v1",
  deploymentId,
  endpoint,
  region,
  bucket,
  true,
  ""
]
```

The final two fields bind path-style addressing and an empty storage prefix.

The exact descriptor and digest are persisted in `library_scope`, which can now exist before its associated collection is admitted. Opening and reference preparations retain the original binding. Admission verifies it instead of creating or remapping it.

The scoped uniqueness constraints and immutable original reservation identity are appropriate.

### **4.2 Actual service construction**

I independently inspected the actual implementation interfaces:

| Source                                                                                                                                                                                                       | Verified property                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| [S3ObjectStorage](https://github.com/DenisSkulovic/offscreen-rpg/blob/569841a32c7db72fb5f033e7d5916f56961b9d35/packages/object-storage/src/s3-object-storage.ts?utm_source=chatgpt.com)                      | Routing depends on configured client, bucket and prefix                   |
| [DocumentVersioning](https://github.com/DenisSkulovic/offscreen-rpg/blob/c9216b2cd91ca466f033334b61a69f89b960ec99/packages/foundation/document-versioning/src/document-versioning.ts?utm_source=chatgpt.com) | Accepts an injected scoped `ObjectStorage`                                |
| [Ratified D01 contract](https://github.com/DenisSkulovic/offscreen-rpg/blob/569841a32c7db72fb5f033e7d5916f56961b9d35/packages/foundation/document-versioning/CONTRACT.md?utm_source=chatgpt.com)             | No cross-namespace lookup, fallback or authorization by revision identity |

The corrected architecture does more than compare arbitrary resolver labels. Trusted composition must construct the actual service from the same validated descriptor used for durable verification.

The provisioning manifest survives executor lifetime and binds the retained deployment identity, including cluster, storage namespace and persistent-volume identities.

This is sufficient for the selected controlled fixture threat model.

**Construction clarification:** the prohibition on an alternate injected client must not be interpreted as permission to use an unbounded default S3 client. D01's existing requirement for a bounded, explicitly configured client remains binding. The client must be constructed from the verified descriptor with the applicable transport limits. This is compatible with the corrected D02 contract and does not constitute a new architectural finding.

### **4.3 Recovery and refusal**

| Discriminator                              | Corrected contractual outcome        |
| ------------------------------------------ | ------------------------------------ |
| Restart using original configuration       | Exact recovery permitted             |
| Swapped mappings for valid scopes          | Refusal before foreign origin access |
| Missing original configuration             | Held or unavailable                  |
| Changed deployment identity                | Refusal                              |
| Changed endpoint or bucket                 | Refusal                              |
| Partial genesis completed before restart   | Original verified refs preserved     |
| Identical revision tuple in another bucket | No substitute read or reconciliation |
| Reference successor                        | Original genesis binding retained    |
| Opening admission after preparation        | Original binding reverified          |
| Unknown reservation acknowledgement        | Original SQL identity reconciled     |

The correction applies beyond opening genesis. Subsequent reads, evidence verification, mutation effects, reference successors, recovery and admission must resolve the authorized durable binding.

No automatic bucket provisioning, cross-namespace search, fallback or late namespace remapping is permitted.

### **4.4 Proof and threat-model assessment**

LIB-A3/A8 now require actual retained-target restart, partial genesis recovery, swapped valid mappings and zero foreign origin probes, including a discriminating case where the foreign namespace contains an otherwise identical revision tuple.

This is substantially stronger than a test that merely makes an incorrectly configured namespace empty.

The schema specimen adds descriptor and opening commitment vectors and binds the namespace digest into reference preparation commitments.

The architecture does not claim resistance to malicious trusted in-process code, arbitrary infrastructure replacement, production relocation or disaster recovery. Those are legitimately outside the selected component scope.

**Disposition:** H03 closed. No new D01 API, routing service or storage architecture is required.

## **5. Corrective regression and conservation assessment**

The coordinated corrections preserve the significant guarantees and economic bounds established in pass 01.

Maximum D02 group allocation

# **256 MiB**

Unchanged

Maximum distinct write units

# **652**

Unchanged

New SQL relations from corrections

# **0**

Maximum attempts per effect

# **2**

Unchanged

| Regression concern                                           | Independent disposition                  |
| ------------------------------------------------------------ | ---------------------------------------- |
| Stage initialization consumes unreserved capacity            | Existing stage allocation retained       |
| Replayed admission double-charges capacity                   | Explicitly prohibited                    |
| Namespace reservation creates uncharged records              | Existing scope allocation retained       |
| Expanded invocation binding changes fixture row-count bounds | Existing bounded row allocation retained |
| Read authorization introduces network-under-lock behavior    | No                                       |
| New request commitment creates package cycle                 | No                                       |
| Namespace verification changes D01 logical identity          | No                                       |
| Corrections introduce a competing campaign selector          | No                                       |
| Existing legacy runtime requires modification                | No                                       |
| Actual D04/D05/D06 activation becomes necessary              | No                                       |

The logical arithmetic and allocation structure remain consistent. Actual maximum-row serialization and native resource measurements remain LIB-A6/A7 obligations.

The corrective author defense accurately describes the significant contract changes. It does not substitute its conclusions for independent evidence.

## **6. Proof disposition**

The [revised proof matrix](https://github.com/DenisSkulovic/offscreen-rpg/blob/569841a32c7db72fb5f033e7d5916f56961b9d35/work/designs/open/library-and-workbench/PROOF.md?utm_source=chatgpt.com) is sufficient for architecture acceptance.

A1

DTOs, commitments and dependency closure

Corrective discriminators verified

NOT RUN

A2

Historical selection and scoped reads

Corrective discriminators verified

NOT RUN

A3

Opening and reference custody

Corrective discriminators verified

NOT RUN

A4

Mutation, seal and recovery

Corrective discriminators verified

NOT RUN

A5

Atomic adoption and concurrency

Original obligation retained

NOT RUN

A6

Capacity conservation

Original obligation retained

NOT RUN

A7

Migration, locks and query plans

Original obligation retained

NOT RUN

A8

Joint isolated component

Corrective discriminators verified

NOT RUN

All executable component proofs remain **NOT RUN**.

The committee accepts their architectural adequacy and assignment, not their execution results.

The revised `schema-lab.py` was source-inspected. Its six representative commitment vectors, mutation and namespace discriminators, and retained-capacity arithmetic are consistent with the affected contracts. The committee did not independently execute the specimen in this pass.

Actual D01 source compatibility and applicable DV-A6 native qualification remain genuine downstream prerequisites.

## **7. Preserved architectural dispositions**

The complete original independent assessment remains applicable outside the corrective impact scope.

| Architecture area                          | Final disposition |
| ------------------------------------------ | ----------------- |
| Component-first evolution                  | Supported         |
| Library and Workbench ownership            | Supported         |
| `@offscreen/library` package boundary      | Supported         |
| Sparse relational membership history       | Supported         |
| D01 immutable revision dependency          | Supported         |
| Governed reference editions                | Supported         |
| Private mutation custody and fencing       | Supported         |
| Bounded explicit recovery                  | Supported         |
| Acyclic body/seal/result/preparation graph | Supported         |
| Transaction-local adoption                 | Supported         |
| Sole campaign publication authority        | Supported         |
| Isolated contract-faithful SQL fixture     | Supported         |
| Independent design-for-change assessment   | Supported         |
| Parallel Design evolution policy           | Supported         |

The corrections strengthen enforcement of existing architectural decisions. They do not materially change the selected architecture or invalidate the original analysis of future search, branching, export, rights evolution, parallel assistants or non-text media.

No comprehensive re-review is justified.

## **8. Preserved nonblocking findings**

All five Medium and two Low findings from pass 01 retain their original identities, severity and disposition.

| Finding       | Severity | Preserved disposition and owner                                                                                |
| ------------- | -------- | -------------------------------------------------------------------------------------------------------------- |
| LIB-E1-AC-M01 | Medium   | Future branching representation. Library technical owner before actual fork design.                            |
| LIB-E1-AC-M02 | Medium   | Aggregate preparation workload and cancellation. Library and D05/D06 before real mission integration.          |
| LIB-E1-AC-M03 | Medium   | Conservative retention accounting. Library and D01 lifecycle owners before reclaim optimization.               |
| LIB-E1-AC-M04 | Medium   | Exhausted-effect, pending-pointer and quarantine disposition. Resolve explicitly during construction planning. |
| LIB-E1-AC-M05 | Medium   | External fixture admission bounds, including failed and losing reservations. Construction and LIB-A6.          |
| LIB-E1-AC-L01 | Low      | Historical checkpoint verbosity. Reconcile during canonical promotion.                                         |
| LIB-E1-AC-L02 | Low      | Future-facing release reissue language and illustrative aliases. Mechanical promotion/planning reconciliation. |

Durable destinations remain the future `packages/domain/library/README.md`, canonical Library technical owner, Document Versioning lifecycle successor and relevant integration Designs.

The original author limitations are also preserved. No additional corrective architecture pass is required for these dispositions.

## **9. Deferred real integration obligations**

RECONCILIATION R01–R05 remain held at their actual integration boundaries.

**D02 Library & Workbench E1**

Architecture independently DEFENDED

Ratification and construction remain separate

**D04**

Campaign authority

Integration held

**D05**

Storyteller mission

Integration held

**D06**

Durable execution

Integration held

| Obligation                                 | Receiving owner     | Required trigger                     |
| ------------------------------------------ | ------------------- | ------------------------------------ |
| Funded mission profile                     | D05/D06/D07         | Before funded activation             |
| Real durable opening and grant issuer      | D04                 | Before affected admission            |
| Actual eligibility, execution and recovery | D04/D06             | Before mutation/adoption integration |
| Consultation and result schemas            | D05/D06/D04         | Before real mission integration      |
| Resource, role and deployment composition  | D04/D06/D07/D08/D09 | Before integrated qualification      |

The ratified D03 funded inference recipes remain unchanged.

Fixture acceptance will not certify actual neighboring implementations. The later integrator must refresh counterpart contracts and source, reconcile semantic drift and prove the real joint path.

None of these deferred obligations blocks independent D02 architecture acceptance.

## **10. Evidence and review limitations**

| Evidence category                            | Status               |
| -------------------------------------------- | -------------------- |
| Exact corrected candidate and current main   | Verified             |
| Ancestry and affected-file drift             | Verified             |
| Persisted original verdict                   | Inspected and reused |
| Corrective contract and schema changes       | Verified             |
| Corrective author defense                    | Inspected            |
| Revised schema specimen                      | Source-inspected     |
| Actual S3 configuration interface            | Verified             |
| Relevant actual D01 implementation interface | Verified             |
| Managed transaction policy and interface     | Verified             |
| Corrected proof assignments                  | Verified             |
| Fresh specimen execution                     | NOT RUN              |
| Native PostgreSQL qualification              | NOT RUN              |
| Native storage and restart qualification     | NOT RUN              |
| Local uncommitted changes                    | Unobserved           |

The indexed daily session file `work/sessions/2026-11-30.md` again returned HTTP 404. This is a continuity limitation, not missing indispensable architectural evidence. The custodian should append the proposed minutes entry to the actual local file.

No source changes, repository writes, migrations, deployment, provider calls, financial operations or live qualification were performed.

## **11. Complete corrective committee verdict**

SHA-bound final disposition

# **DEFENDED**

569841a32c7db72fb5f033e7d5916f56961b9d35

LIB-E1-AC-H01

CLOSED

LIB-E1-AC-H02

CLOSED

LIB-E1-AC-H03

CLOSED

**Selected isolated component architecture independently defended.**

No remaining Critical or High findings. No additional architecture committee pass required.

The committee affirmatively concludes that the corrected candidate establishes sufficiently precise, internally coherent and falsifiable guarantees for its selected architecture.

The committee recommends proceeding to owner ratification, canonical promotion and source-grounded construction planning, preserving all downstream proof and dependency gates.

### **Review lifecycle standing**

Independent corrective analysis

Complete

Independent corrective verdict

Delivered

Persistence as committee/pass-02.md

Pending custodian

Owner architecture ratification

Pending owner

Canonical promotion

Pending

Implementation-readiness review

Not yet performed

Implementation commission

Not granted

Native qualification and integration

Not performed

### **Custodian persistence**

**Intended path:**

`work/designs/open/library-and-workbench/committee/pass-02.md`

Preserve `committee/pass-01.md` unchanged. Verify affected-file drift against the exact reviewed candidate before persisting this complete verdict. Do not bind it to a materially different subsequent candidate.

### **Proposed session-minutes entry**

> Independent corrective architecture committee pass 02 reviewed FPC-D02 Library and Workbench E1 at `569841a32c7db72fb5f033e7d5916f56961b9d35`. Verdict DEFENDED. LIB-E1-AC-H01–H03 closed through admission-time stage initialization and exact invocation authorization, fresh final private artifact selection authorization, and durable original namespace binding with verified scoped service construction. Zero Critical or High findings remain; original five Medium and two Low findings retained. Original architecture, component-first policy, design-for-change assessment and R01–R05 integration holds preserved. Actual D01 dependency and LIB-A1–A8 qualification remain binding. No runtime tests, source changes or live operations performed. Next: persist pass 02, obtain separate owner ratification, promote accepted contracts and prepare source-grounded construction planning.

This entry and the verdict have not been persisted by the reviewer.

## **Final engineering judgment**

The three corrections are substantive, proportionate and sufficient. They settle the enforcement details without burdening the Library with additional architectural machinery.

**The architecture committee gate is passed.** D02 can proceed toward ratification and implementation planning without interrupting the parallel neighboring Design workstreams.