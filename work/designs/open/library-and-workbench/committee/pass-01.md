# **Independent Architecture Committee | FPC-D02 Library and Workbench E1**

**Pass 01 · 30 November 2026 · Independent review**

Overall architecture verdict

# **REVISE AND RE-DEFEND**

The architectural direction is supported. Three bounded corrections are required within the selected component contracts before independent defense can be granted.

Critical

# **0**

High

# **3**

Medium

# **5**

Low

# **2**

**Component-first evolution supported**

No requirement to wait for D04, D05 or D06 completion.

**Relational architecture supported**

No replacement storage architecture or package restructuring required.

**Local authority and identity corrections**

Invocation authorization, private artifact read linearization and durable namespace continuity.

The committee supports proceeding with the independently useful Library component rather than synchronizing every neighboring Design. None of the blocking findings requires changing the fundamental architecture, reopening D01 or D03, activating D06, or substantially expanding E1.

The corrections belong in the existing D02 contracts and proof matrix, followed by a focused corrective review.

## **1. Review identity and repository authority**

| Attribute          | Verified value                             |
| ------------------ | ------------------------------------------ |
| Repository         | `DenisSkulovic/offscreen-rpg`              |
| Integration branch | `main`                                     |
| Design branch      | `main`                                     |
| Committee pass     | `01`                                       |
| Role               | Independent architecture reviewer          |
| Date               | 2026-11-30                                 |
| Permissions        | Read-only                                  |
| Local worktree     | Unobserved                                 |
| Dossier            | `work/designs/open/library-and-workbench/` |

**Exact reviewed candidate and resolved main HEAD:**

[5f9238109043683c0e02a40e8280cd1b09f0e91c](https://github.com/DenisSkulovic/offscreen-rpg/commit/5f9238109043683c0e02a40e8280cd1b09f0e91c?utm_source=chatgpt.com)

Author-defense preimage:

[3945379c1c1417bf952847a0ed9e707dd5498cb5](https://github.com/DenisSkulovic/offscreen-rpg/commit/3945379c1c1417bf952847a0ed9e707dd5498cb5?utm_source=chatgpt.com)

The candidate commit actually introduces `DEFENSE.md` and `PROOF.md` and persists the revised component contracts. It is not merely the earlier physical-schema checkpoint.

The candidate is 21 commits ahead of the author-defense preimage. The intervening range includes concurrent inference planning and whole-wiki integration changes. These were not automatically classified as D02 drift.

Main was resolved again during the review and remained at the exact candidate SHA.

### **Governing standards**

The review applied the current versions of:

- [AGENTS.md](https://github.com/DenisSkulovic/offscreen-rpg/blob/5f9238109043683c0e02a40e8280cd1b09f0e91c/AGENTS.md?utm_source=chatgpt.com) and [CHATGPT.md](https://github.com/DenisSkulovic/offscreen-rpg/blob/5f9238109043683c0e02a40e8280cd1b09f0e91c/CHATGPT.md?utm_source=chatgpt.com).
- Review severity, investigation depth and independent review identity.
- Mandatory architecture committee and design-for-change standards.
- Parallel Design evolution and seam convergence, selected on 2026-11-30.
- Independent submission-quality requirements.
- Relevant professional knowledge concerning architecture, durable operations, relational modeling, migrations, authorization and resource governance.

The sessions index was accessible, but the indexed `work/sessions/2026-11-30.md` returned HTTP 404. This does not invalidate the persisted design authority.

### **Candidate artifact identity**

| Artifact            | Verified Git blob                          |
| ------------------- | ------------------------------------------ |
| `README.md`         | `225fc883698755e6e8113d361abcd1f3e37603a7` |
| `DEFENSE.md`        | `16581517b149c89b31dfd74d895359c74d81eadf` |
| `VISION.md`         | `2d922552c962dba7b107b02e651d2b034e82b4d7` |
| `MODEL.md`          | `cbfb556e647d83b3b0a164d921f488fcfb65d66a` |
| `WORKBENCH.md`      | `a59d8a855e7be4c9e1604f8f28bd635f5624db02` |
| `AUTHORITY.md`      | `45eae9d289dfb489cf13afd317c151fa36b50720` |
| `PERSISTENCE.md`    | `088dcdbf72ba42f285a0aed56d1e2c7bb06682d9` |
| `membership-lab.py` | `40f20ae9e218a999f2feb84b998a7585ceb95f46` |
| `schema-lab.py`     | `1a3dff95892aa953587abdae088f1508137e05f0` |

The governing selected contracts were inspected directly at the frozen SHA: [CONTRACTS.md](https://github.com/DenisSkulovic/offscreen-rpg/blob/5f9238109043683c0e02a40e8280cd1b09f0e91c/work/designs/open/library-and-workbench/CONTRACTS.md?utm_source=chatgpt.com), [SCHEMA.md](https://github.com/DenisSkulovic/offscreen-rpg/blob/5f9238109043683c0e02a40e8280cd1b09f0e91c/work/designs/open/library-and-workbench/SCHEMA.md?utm_source=chatgpt.com), [PROOF.md](https://github.com/DenisSkulovic/offscreen-rpg/blob/5f9238109043683c0e02a40e8280cd1b09f0e91c/work/designs/open/library-and-workbench/PROOF.md?utm_source=chatgpt.com) and [RECONCILIATION.md](https://github.com/DenisSkulovic/offscreen-rpg/blob/5f9238109043683c0e02a40e8280cd1b09f0e91c/work/designs/open/library-and-workbench/RECONCILIATION.md?utm_source=chatgpt.com).

The selected contract files received detailed review. Earlier investigative documents were examined through their relevant sections, decisions and source anchors rather than treated as competing normative specifications.

## **2. Scope-specific verdicts**

| Architecture area                                  | Committee disposition             |
| -------------------------------------------------- | --------------------------------- |
| Product purpose and subsystem necessity            | Supported                         |
| Library and Workbench ownership                    | Supported                         |
| Sparse relational membership history               | Supported                         |
| Immutable editions and captured shelves            | Supported                         |
| D01 revision-service boundary                      | Supported                         |
| Durable namespace resolution                       | H03                               |
| Rooted authorization and role separation           | Supported                         |
| Private artifact read concurrency                  | H02                               |
| Invocation authorization and mutation identity     | H01                               |
| External-effect reservation and recovery direction | Supported                         |
| Seal, result and publication transaction           | Supported                         |
| Bounded retained-resource accounting               | Supported                         |
| Package and migration direction                    | Supported                         |
| Isolated test authority                            | Supported, subject to corrections |
| Design-for-change assessment                       | Supported                         |
| Actual D04/D05/D06 integration                     | Excluded and held                 |
| Native component qualification                     | Assigned; NOT RUN                 |

Supported dispositions are substantive affirmative architectural conclusions, not claims that the proposed source already exists.

## **3. Independent challenge of the architectural direction**

### **3.1 Does the product actually need D02?**

**Yes.** It needs substantially more than document versioning and substantially less than a general-purpose versioned filesystem.

The decisive product requirement is not merely storing prose. It is knowing which information was available, authorized, relevant and committed at a particular point in a story's history.

D01 answers:

> What exact immutable revision is this?

D02 answers:

> In which governed collection, historical view and semantic capacity does this revision participate, and what may this consumer do with it?

D04 answers:

> Which coherent narrative outcome was actually admitted?

Those questions have different authorities and independent reasons for change.

Real D05 and D04 composition remains excluded from the selected D02 component acceptance.

The accepted product direction in [Library and Workbench](https://github.com/DenisSkulovic/offscreen-rpg/blob/5f9238109043683c0e02a40e8280cd1b09f0e91c/docs/product/storyteller/library-and-workbench.md?utm_source=chatgpt.com) requires this distinction. Neither an immortal provider conversation nor a mutable folder tree satisfies it.

### **3.2 Alternative architectures**

| Alternative                          | Benefit                                                | Material disadvantage                                                     | Judgment                                  |
| ------------------------------------ | ------------------------------------------------------ | ------------------------------------------------------------------------- | ----------------------------------------- |
| D01 plus ordinary folders            | Minimal implementation                                 | No independent historical membership, scoped metadata or adoption custody | Reject                                    |
| Full immutable manifest per root     | Simple reconstruction                                  | Repeated membership copies, increasing write amplification                | Reject for selected profile               |
| Retain legacy content-addressed trie | Structural sharing and established historical identity | Custom index persistence, traversal and custody complexity                | Preserve legacy; do not extend by default |
| Sparse relational history            | Indexed historical selection and atomic SQL adoption   | Linear lineage restriction; future branch evolution                       | **Select**                                |
| General event sourcing               | Flexible event history                                 | Projection, replay and lifecycle complexity beyond requirements           | Reject                                    |
| Separate Library microservice        | Operational independence                               | Distributed consistency across scene and membership publication           | Reject                                    |

The SQL representation follows the required consistency boundary rather than a fashionable infrastructure choice. Keeping the two publication participants in one database transaction is a particularly strong reason not to introduce an independent Library service.

### **3.3 Is moving Workbench custody into Library justified?**

Yes, provided creative policy and durable execution remain separate.

Durable staged artifact identity, revision targets, private visibility, collision checks and adoption all concern the same knowledge domain. Keeping those operations in D05 would force the Storyteller implementation to own Library invariants indirectly.

D05 should decide what to investigate and write. D02 should decide whether a particular knowledge operation is valid. D06 should own when and under which durable execution identity it occurs.

This is a justified ownership refinement, not a transfer of the entire Storyteller subsystem into Library.

## **4. Actual source and dependency verification**

### **4.1 D01 is a real predecessor**

The current `main` contains the ratified [Document Versioning contract](https://github.com/DenisSkulovic/offscreen-rpg/blob/5f9238109043683c0e02a40e8280cd1b09f0e91c/packages/foundation/document-versioning/CONTRACT.md?utm_source=chatgpt.com).

Its blob is `6f09ce93e77e9c22d77b7b459a0de506362c572c`.

The actual D01 implementation branch resolved to:

[`implementation/document-versioning-foundation` at c9216b2cd91ca466f033334b61a69f89b960ec99](https://github.com/DenisSkulovic/offscreen-rpg/commit/c9216b2cd91ca466f033334b61a69f89b960ec99?utm_source=chatgpt.com)

Independent source inspection confirmed:

| Required capability   | Actual source observation                                 |
| --------------------- | --------------------------------------------------------- |
| `RevisionRef`         | Exported public type                                      |
| `Content`             | Exported public type                                      |
| `DocumentVersioning`  | Exported server class                                     |
| `create`              | Stable document identity and verified conditional genesis |
| `revise`              | Exact verified parent; no-op returns parent               |
| `read`                | Exact verified immutable revision                         |
| `compare`             | Same-document exact comparison                            |
| Namespace composition | Constructor accepts injected `ObjectStorage`              |
| Resource admission    | Four top-level operations per instance                    |
| Physical write        | `putIfAbsent`, not unconditional overwrite                |

Sources: [index.ts](https://github.com/DenisSkulovic/offscreen-rpg/blob/c9216b2cd91ca466f033334b61a69f89b960ec99/packages/foundation/document-versioning/src/index.ts?utm_source=chatgpt.com), [document-versioning.ts](https://github.com/DenisSkulovic/offscreen-rpg/blob/c9216b2cd91ca466f033334b61a69f89b960ec99/packages/foundation/document-versioning/src/document-versioning.ts?utm_source=chatgpt.com), [origin.ts](https://github.com/DenisSkulovic/offscreen-rpg/blob/c9216b2cd91ca466f033334b61a69f89b960ec99/packages/foundation/document-versioning/src/origin.ts?utm_source=chatgpt.com), [package.json](https://github.com/DenisSkulovic/offscreen-rpg/blob/c9216b2cd91ca466f033334b61a69f89b960ec99/packages/foundation/document-versioning/package.json?utm_source=chatgpt.com).

The D01 package manifest remains absent from the reviewed `main`.

Consequently:

- D02 can be designed and planned against the ratified D01 contract.
- Actual D01-dependent construction must use the correctly joined source and public interface.
- D01 native DV-A6 remains mandatory at the assigned D02 native acceptance boundary.
- Source existence on an implementation branch is not native acceptance.

The committee found no requirement for another D01 API, an exposed physical anchor or a second revision engine.

### **4.2 Managed database and migration interfaces**

| Interface                              | Verified observation                                    |
| -------------------------------------- | ------------------------------------------------------- |
| `packages/db/src/database.ts`          | Existing managed `transaction(policy, run)`             |
| `packages/db/src/transaction/types.ts` | Existing typed Drizzle `Transaction`                    |
| `transaction/policy.ts`                | Required workload, isolation, retry and timeout fields  |
| `transaction/validate-policy.ts`       | Transaction-name and budget validation                  |
| `packages/db/package.json`             | Drizzle ORM 0.45.2                                      |
| `infra/platform/postgres/operator.pin` | PostgreSQL 18.7, CNPG 1.30.2                            |
| Migration registry                     | Explicit domain partitions                              |
| Registry identity test                 | Exact terminal table inventory and declaration identity |

Sources: [managed database](https://github.com/DenisSkulovic/offscreen-rpg/blob/5f9238109043683c0e02a40e8280cd1b09f0e91c/packages/db/src/database.ts?utm_source=chatgpt.com), [transaction policy](https://github.com/DenisSkulovic/offscreen-rpg/blob/5f9238109043683c0e02a40e8280cd1b09f0e91c/packages/db/src/transaction/policy.ts?utm_source=chatgpt.com), [registry](https://github.com/DenisSkulovic/offscreen-rpg/blob/5f9238109043683c0e02a40e8280cd1b09f0e91c/tools/db-migrations/src/registry/index.ts?utm_source=chatgpt.com), [registry identity test](https://github.com/DenisSkulovic/offscreen-rpg/blob/5f9238109043683c0e02a40e8280cd1b09f0e91c/tools/db-migrations/test/schema-registry-identity.test.ts?utm_source=chatgpt.com).

The proposed SQL locking, compound indexes, uniqueness constraints and shared transaction are supported by the actual platform interfaces. PostgreSQL's row-lock conflict semantics support the proposed serialization between authorization checks and grant updates, provided the actual writers acquire the specified conflicting locks.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://www.postgresql.org\&sz=32)

postgresql.org+3



This establishes architectural feasibility, not measured native behavior.

### **4.3 Existing realization and preservation**

Independent inspection of relevant legacy source confirmed the material reasons for the additive architecture.

| Existing source                                  | Observation                                                              |
| ------------------------------------------------ | ------------------------------------------------------------------------ |
| `documents/src/library-index.ts`                 | Recursively traverses both trie indexes and validates their relationship |
| `documents/src/library-trie.ts`                  | Immutable overlay and structural-sharing mechanisms                      |
| `storyteller/library-navigation.ts`              | Root-pinned navigation and authorization callback                        |
| `storyteller/writer-workdesk.ts`                 | Existing receipt/CAS pattern, identity generated before later settlement |
| `storyteller/writer-scene-proposal.ts`           | Staged hash membership and citation-role checks                          |
| `storyteller/writer-continuation-publication.ts` | Existing mission/generation-coupled publication                          |

The selected design preserves useful guarantees while declining to inherit the existing physical representation and Writer coupling.

No legacy defect remediation or migration is commissioned by this review. The observations are source evidence for the architectural choice, not a comprehensive vulnerability assessment of legacy code.

## **5. Relational history and historical truth**

### **Disposition: supported**

The proposed representation correctly separates stable membership identity from its historical versions.

### **Illustrative sparse membership history**

Three documents; only changed memberships create new version rows.

Unchanged historical selection

New member version

The material correctness properties are sound at the selected resolution:

| Invariant                | Assessment                                                 |
| ------------------------ | ---------------------------------------------------------- |
| Exact root identity      | Scoped opaque identity and digest, not ordinal alone       |
| Historical metadata      | Pinned with the exact selected revision                    |
| Same-generation siblings | Distinct through exact D01 revision ID                     |
| Path identity            | Navigation only; not authority                             |
| Membership selection     | Latest version within the exact historical root            |
| Visibility               | Evaluated after membership selection                       |
| Candidate roots          | Never inserted into admitted history prematurely           |
| Publication              | Sparse rows and adoption committed atomically              |
| Reference releases       | Immutable selected edition, separately mutable eligibility |

The visibility ordering is particularly important. Filtering for visible versions before selecting the applicable version would permit fallback to an obsolete visible revision.

The chosen lateral lookup and selected-version query avoid that error.

### **5.1 Economic contrast**

The submitted experiment compares full copied membership with sparse history over an illustrative 2,000-member collection and 1,000 turns.

Logical membership rows in the submitted scenario

# **417×**

fewer rows, approximately

**Full manifests**

2,502,500

**Sparse versions**

6,000

Logical row-count contrast only. Excludes slots, roots, indexes, physical storage, WAL and actual query costs.

The contrast supports the representation choice. It does not prove that the proposed native queries meet their deadlines.

A delta root commitment also does not constitute a Merkle membership proof. The candidate correctly relies on cooperating SQL writers, scoped constraints and append-only history rather than claiming cryptographic verification of an arbitrary database.

## **6. Blocking findings**

All three findings affect the selected component itself. None depends on future real Storyteller integration.

HIGH

**LIB-E1-AC-H01**

Authorized invocation identity lacks an unambiguous initial-request commitment boundary.

**Affected scope:** mutation authorization, stage initialization, durable invocation binding and exact replay.

**Evidence:** CONTRACTS §§4–5; SCHEMA §§2, 4, 5.2; PROOF §1 `fixture_invocation`; LIB-A3/A4.

The candidate correctly requires an externally authorized invocation identity, rather than treating an invocation UUID as permission. However, two selected mechanisms are not completely reconciled:

The fixture authorizes an immutable canonical request digest before invoking D02. D02's canonical mutation commitment includes `stageId`. The stage may, according to SCHEMA, first be initialized by the mutation itself.

Consequently, a legitimate first mutation can reach an authority which must authorize its exact request before the stage identity included in the D02 commitment exists.

There is also a related distinction between authorizing an invocation identity and authorizing the exact request carried by that identity.

**Discriminating counterexample:** an invocation is validly allocated for request A. The first call supplies request B under the same invocation ID, before any D02 mutation receipt exists. A D02-local replay comparison cannot detect the substitution because it has not yet stored its own original request.

The fixture's intended exact-request restriction is correct, but the selected commitment and bootstrap boundary must make it enforceable without relying on an unstated encoder or ordering convention.

**Required correction:**

Define the exact authority-issued request identity and its relationship to the D02 mutation commitment. Settle the initial-stage ordering and require exact equality with the authorized invocation binding before the first reservation, budget-consuming mutation or origin permit.

The designer may choose pre-initialized stages or a distinct, precisely related pre-stage authorization commitment. The committee does not select that redesign on the designer's behalf.

**Closure criteria:**

| Required discriminator                          | Expected outcome                               |
| ----------------------------------------------- | ---------------------------------------------- |
| First legitimate mutation                       | Exact authorization and successful reservation |
| Valid invocation ID, unauthorized first payload | Refusal before origin                          |
| Wrong expected fence in authorized invocation   | Refusal                                        |
| Same invocation, changed body after reservation | Conflict without another effect                |
| Concurrent initial-stage requests               | One stable stage; no commitment ambiguity      |
| Exact recovery of authorized request            | Original identity retained                     |

Add these to LIB-A4 and the appropriate source contract proof. No native execution is required to close the architectural finding.

HIGH

**LIB-E1-AC-H02**

Final authorization after private artifact I/O does not explicitly revalidate mutable artifact eligibility.

**Affected scope:** `readArtifact`, candidate comparison, concurrent revise/discard and replay disclosure.

**Evidence:** CONTRACTS §3, particularly active-only private access and final fresh authorization; SCHEMA §§3, 5.2; PROOF LIB-A2/A4.

For immutable admitted membership, rechecking current owner, phase and grants after D01 I/O is generally sufficient when the exact historical selection is fixed.

Private Workbench selection differs: the active artifact pointer is mutable.

A final check limited to owner, operation phase and reference grants succeeds in this sequence. The discarded artifact, however, no longer satisfies the component's active-only access contract.

The same issue applies to an artifact superseded by a concurrent revision.

This is not a request for instantaneous recall of bytes already delivered. It concerns a change that commits before the selected final authorization point.

**Required correction:**

Define the final fresh authorization predicate for every private read and comparison. Include exact active artifact selection and applicable stage eligibility, in addition to the already selected owner, scope, phase and grant checks.

Both independently authorized sides of a comparison must satisfy their appropriate final predicates.

**Closure criteria:**

| Concurrent event                               | Expected result                   |
| ---------------------------------------------- | --------------------------------- |
| Discard before final authorization             | No discarded bytes disclosed      |
| Revision before final authorization            | Superseded selection refuses      |
| Terminal transition before final authorization | Refusal                           |
| Exact active artifact unchanged                | Successful read                   |
| Discard after successful final authorization   | No retroactive recall requirement |
| Comparison with one no-longer-active operand   | No partial successful comparison  |

Extend LIB-A2/A4. Preserve the existing no-network-under-SQL-lock rule.

HIGH

**LIB-E1-AC-H03**

Durable namespace continuity is insufficiently specified for pre-admission opening effects and restart recovery.

**Affected scope:** scoped D01 resolution, opening reservation, effect recovery and component restart.

**Evidence:** CONTRACTS §§4–6; SCHEMA §§2, 5.1, 5.2; `library_scope`, `library_opening_preparation`; PROOF LIB-A3/A8; ratified D01 namespace requirements.

The selected injective, trusted resolver is directionally correct. The persisted `library_scope` includes a composition mapping identity. However, opening preparation performs D01 writes before the corresponding admitted scope and collection rows exist.

The opening preparation persists the reserved scope ID. The exact durable association between that scope ID and the original physical namespace must already be established before the first effect and survive executor replacement.

Consider the following counterexample:

Before restart

**Scope S**

**Namespace A**

Genesis item written

After restart

**Scope S**

**Namespace B**

Remaining item or retry

Both in-memory resolvers can be individually injective while the durable association has changed.

D01 conditional-create convergence is namespace-local. It does not establish that the same logical request executed against two different namespaces has performed one properly scoped effect.

The architecture needs a falsifiable namespace-continuity invariant, particularly for the pre-admission period. Merely requiring the replacement process to supply a trusted resolver is not sufficiently explicit.

**Required correction:**

Specify where the immutable namespace-binding identity is established and durably retained before the first opening effect. Define how trusted composition verifies that identity on recovery, restart, admission and subsequent origin resolution.

An existing durable authority-owned resolver may satisfy the requirement. No new D01 API, physical-key disclosure or separate storage service is required.

The selected solution must refuse missing, mismatched or unavailable mappings before probing a different origin namespace.

**Closure criteria:**

| Discriminator                              | Expected result                                 |
| ------------------------------------------ | ----------------------------------------------- |
| Restart with exact original binding        | Original effect recovery permitted              |
| Swapped mappings for two valid scopes      | Refusal before foreign origin access            |
| Missing original mapping                   | Held/unavailable                                |
| Partial genesis completed before restart   | Original namespace and confirmed refs retained  |
| Identical revision tuple present elsewhere | No substitute read or successful reconciliation |
| Opening admission after preparation        | Exact original mapping verified                 |

Extend LIB-A3/A8 and the corresponding authorization negative proof.

## **7. External-effect custody and recovery**

### **Disposition: supported, subject to H01 and H03**

The proposed protocol addresses the essential distinction between an immutable intent, an external attempt and an admitted logical result.

The committee independently supports the following decisions:

| Failure condition                         | Selected disposition                                   |
| ----------------------------------------- | ------------------------------------------------------ |
| Lost reservation acknowledgement          | Reconcile exact durable intent                         |
| Lost dispatch acknowledgement             | No permission inferred from rereading the row          |
| Live original executor                    | No recovery takeover                                   |
| Returned call with unknown remote outcome | Retain effect identity and capacity                    |
| Explicit recovery                         | Same original request and reserved identities          |
| Stale attempt completion                  | Cannot settle a replacement attempt                    |
| Cancellation after issued permit          | Existing effect may complete privately                 |
| Terminal operation                        | No new permit or restored eligibility                  |
| Failed publication transaction            | Retain private immutable bytes; no logical publication |

This matches the actual D01 conditional-write mechanism. Importantly, the design does not mistake a timeout for proof that an external write never occurred.

The conservative recovery limit is appropriate for a disposable component. Autonomous retry scheduling and durable execution orchestration would be premature here.

A remaining state-disposition clarification is recorded as M04 below.

## **8. Authorization, evidence and publication custody**

### **8.1 Source authorization and narrative meaning**

The separation among discovery, access, interpretation and admission is supported.

| Example                     | May be readable?            | Establishes canonical fact by itself? |
| --------------------------- | --------------------------- | ------------------------------------- |
| World reference             | Yes, when granted           | No                                    |
| Rule reference              | Yes, when granted           | No mechanical effect                  |
| Attributed report           | Yes                         | No                                    |
| Private possibility         | Yes                         | No                                    |
| Scratch artifact            | Mission-private             | No                                    |
| Proposed descriptive change | Mission-private             | No, until admission                   |
| Committed passage           | Under applicable projection | Yes, as admitted narrative history    |

The role matrix is deliberately narrower than the legacy vocabulary. That is appropriate for the selected narrative-only profile.

The committee particularly supports the distinction between an exact authorized locator and evidence of an actual consultation. A source handle alone does not establish that the writer received those bytes.

The fixture's consultation record, exact projected scalar range, slice digest and captured grant vector provide the required procedural evidence without claiming to verify literary truth.

### **8.2 Seal and result identity**

1

**Validated body**

Exact selection, stage fence, evidence and passage

2

**Immutable D02 seal**

Binds body and current eligible selected artifacts

3

**Terminal fixture result**

Binds exact body and seal

4

**Prepared adoption**

Verified passage, sparse delta and reserved identities

5

**Atomic publication**

Adopted root, fixture scene and selector

This commitment graph is acyclic. The result does not participate in the hash of the seal that the result must subsequently reference.

The proposed structured passage also correctly avoids a second authoritative SQL prose representation.

### **8.3 Publication atomicity**

**The publication transaction direction is supported.**

The real D04 transaction remains a separately held integration obligation.

The candidate correctly avoids cross-store atomicity claims. Immutable objects may exist before publication, but their existence does not make them public or canonical.

A later storage failure makes an authorized historical read unavailable. It does not authorize replacing the committed revision with a newer version or a summary.

### **8.4 Lock order**

The selected lock hierarchy has a credible consistency argument:

1\.

Owner permission

2\.

Campaign / opening intent / author intent

3\.

Operation or issuer permission

4\.

Reference release

5\.

Attachment grant

6\.

Stage or local preparation custody

7\.

Receipt / affected rows

8\.

Cumulative budget

Reference authoring uses its separate collection-lock lane before applicable reference releases; it never acquires campaign locks.

The important property is not the diagram itself, but that every competing writer follows the same relevant ordering and actually acquires conflicting locks.

The candidate has assigned both serialization orders, late rollback and no-origin-under-transaction proof to LIB-A5/A7. These obligations remain mandatory at native acceptance.

No architectural requirement for distributed locks or a general transaction framework was found.

## **9. Resource conservation and retention**

### **Disposition: supported**

The committee independently recalculated the proposed logical retained-row accounting.

Maximum group row accounting versus reserved allocation

**Operation**

9.74 / 16 MiB

6.26 MiB reserved headroom

**Opening**

4.68 / 8 MiB

3.32 MiB reserved headroom

**Reference release**

4.64 / 8 MiB

3.36 MiB reserved headroom

Maximum D02 group allocation

# **256 MiB**

Maximum distinct write units

# **652**

Within 1,024-unit ceiling

Fixture metadata upper bound

# **63.19 MiB**

Within 64 MiB ceiling

Maximum exact effect attempts

# **1,304**

Two per possible distinct write unit

Arithmetic verified:

\\[ 4(32)+4(32)+12(33)=652 \\]

\\[ 4(8)+4(8)+12(16)=256\text{ MiB} \\]

The fixture metadata arithmetic independently reproduces 64,704 KiB.

The conservative allocation strategy has a substantial correctness benefit: already reserved effects do not require additional quota to settle or enter quarantine.

The accounting also retains failed, abandoned and potentially written immutable effects. It does not refund them merely because they failed to become active content.

These calculations establish internal arithmetic consistency. They do not prove that every legal persisted row fits its prospective canonical bound, or measure actual PostgreSQL, filesystem, index, WAL or replica consumption.

LIB-A6/A7 correctly retain those obligations.

### **Why not implement garbage collection now?**

Because collection would couple private and committed reachability, historical roots, in-flight reservations, exported references and D01 physical anchors.

That is a real lifecycle architecture, not routine deletion of old rows.

A bounded no-delete component is the correct choice for this evolution. Production retention, erasure and resource recovery remain separate successors.

## **10. Package architecture and dependency direction**

### **Disposition: supported**

The proposed package already has a candidate owner at `packages/domain/library/README.md`.

Selected package dependency architectureNo dependency from D02 into real D04, D05, D06, Temporal or a provider SDK.

The three export surfaces solve genuine dependency-closure problems:

- Portable contracts must remain usable without loading server infrastructure.
- Persistence declarations must be independently importable by the migration registry.
- Server use cases own authorization, queries and mutation custody.

The selected split does not require separate workspaces per internal responsibility. The proposed internal file organization is sufficiently cohesive and may be refined during source planning.

The injected `AuthorityPort` is justified dependency inversion. Its purpose is to let D02 participate in an existing consistency boundary without importing a future campaign implementation.

It is not a general-purpose plugin framework.

## **11. Independent design-for-change assessment**

The committee independently examined likely future changes rather than merely accepting the scenarios in the author defense.

### **11.1 Change propagation**

Estimated architectural change impact, not measured implementation effort

Future change

D01

D02

D04

D05/06

Search engine

·

M

·

M

Campaign forks

L

H

H

L

Library export

L

H

L

·

Rights changes

·

H

M

M

Long missions

·

M

L

H

Non-text media

H

M

L

M

Workspace reuse

·

H

M

H

· StableL LocalM ModerateH Substantial evolution

These are independent reviewer judgments concerning likely change locality, not delivery estimates or accepted future requirements.

### **11.2 Scenario: search infrastructure becomes substantially more sophisticated**

A mature Storyteller may search millions of knowledge artifacts using full-text indexing, semantic retrieval, entity relationships or hybrid ranking.

The stable invariant should be:

> A retrieval engine proposes candidates; the authoritative Library resolves exact selected membership and current access.

The existing bounded metadata query can later be supplemented or replaced by a derived candidate index without changing D01 revision identity or D04 publication.

No search-engine abstraction is necessary now. What matters is preserving the distinction between candidate discovery and authoritative resolution.

**Disposition:** the selected seam is justified.

### **11.3 Scenario: campaigns fork from old scenes and develop independently**

This is a credible product evolution, not a speculative corner case.

The current relational model cannot support branching simply by adding another root ordinal. Its one-lane representation, fixed path uniqueness and collection-local scope restrictions will require evolution.

A future fork implementation may introduce explicit lineage ownership, inherited membership or structurally shared historical selections. D01 must continue to preserve exact inherited revisions and namespaces without unnecessary copying.

The current opaque root identities and immutable historical semantics make that evolution possible without rewriting already admitted root meaning.

However, the restriction is significant enough that the future designer must not pretend branching is already supported.

**Disposition:** safe deferral. No generic branching engine is required in E1.

### **11.4 Scenario: users export a complete story and move it to another environment**

Export changes the operational meaning of namespace resolution and retention.

An export must distinguish references to independently governed content from content the exporting principal is entitled to copy. It may also need to preserve D01 physical dependencies or materialize an explicitly governed logical representation.

The current separation among scoped revision identity, membership and live access is beneficial. A global digest-only export would undermine it.

The H03 correction will also improve this later evolution by making namespace continuity a durable, testable property.

**Disposition:** future export and lifecycle Design required; present architecture need not implement it.

### **11.5 Scenario: a publisher changes rights or introduces derivative-use restrictions**

Present E1 distinguishes immutable source selection from mutable eligibility.

That permits withdrawal without rewriting previously captured roots.

A future licensing model could introduce per-document access, permitted audiences, restrictions on derivative content, or explicit edition-upgrade operations. Those changes would affect D02 policy, D04 admission and D05 disclosure, but should not require D01 to understand commercial licensing.

The selected simple release/grant model avoids prematurely inventing a generic entitlement language.

**Disposition:** justified bounded policy, with production rights evolution explicitly deferred.

### **11.6 Scenario: long-running missions use multiple assistants or parallel investigations**

The one-stage, one-pending-mutation rule intentionally favors determinism and cheap custody.

Parallel assistants could later require sub-stages, independent draft lanes, coordinated candidate selection or optimistic conflict resolution.

The stable kernel is not the present stage state machine in every detail. It is the separation between private preparation, exact selected changes and authoritative adoption.

D02 should evolve its concurrency model only when actual D05/D06 workloads justify it. D05 must not bypass domain fences merely to make assistants faster.

**Disposition:** safe deferral; no speculative orchestration abstraction.

### **11.7 Scenario: the Library expands beyond textual knowledge**

Maps, illustrations, audio recordings and other binary media may become relevant to an RPG.

D01's selected logical content contract is Markdown and structured JSON. General media would require its own content representation and possibly separate immutable asset custody.

D02's role and membership semantics can survive this change, but its present content assumptions will evolve. This is preferable to forcing all future media through Markdown or inventing a generic blob system today.

**Disposition:** defer until a real media requirement is selected.

### **11.8 SOLID and change locality**

| Principle             | Independent assessment                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------ |
| Single responsibility | Strong separation of revision, membership, creativity, execution and admission                   |
| Open/closed           | Versioned identities and narrow ports preserve options without pretending contracts never evolve |
| Liskov substitution   | Fixture authority must honor actual semantics, not merely implement matching signatures          |
| Interface segregation | Portable, server and persistence surfaces are justified                                          |
| Dependency inversion  | Transaction-local authority injection avoids reverse package coupling                            |

The proposed architecture has credible evolution seams. Its important restrictions are visible rather than concealed behind supposedly universal abstractions.

## **12. Parallel Design evolution and neighboring boundaries**

### **Disposition: selected component-first policy supported**

The current repository policy explicitly permits independently useful foundations to reach acceptance before their future consumers exist.

The reviewed D02 candidate adheres to that direction.

### **12.1 Neighboring Design status**

| Neighbor | Verified position                                       | D02 consequence                         |
| -------- | ------------------------------------------------------- | --------------------------------------- |
| D01      | Ratified; actual implementation-branch source inspected | Genuine source/native predecessor       |
| D03      | Ratified guarded inference contract                     | Preserve existing funded recipe limits  |
| D04      | Concrete proposed authority and publication boundary    | Real adapter and integration held       |
| D05      | Open direction, unratified                              | Actual mission/result schemas held      |
| D06      | Backlog launch stub                                     | No actual execution integration assumed |

D04's current source-bound design preserves one scene/root selector and a shared managed transaction. The new D02 fixture architecture does not contradict that direction.

Some actual interfaces remain incompatible or unfinished. They are correctly recorded as integration obligations rather than disguised as accepted contracts.

### **12.2 D03 must not be silently expanded**

Independent inspection of the [ratified inference contract](https://github.com/DenisSkulovic/offscreen-rpg/blob/5f9238109043683c0e02a40e8280cd1b09f0e91c/packages/ai/inference/CONTRACT.md?utm_source=chatgpt.com) confirms the narrow funded recipes.

| Capability             | D02 component                     | Accepted funded D03 E1          |
| ---------------------- | --------------------------------- | ------------------------------- |
| Multiple Library reads | Supported within component bounds | Not a general funded recipe     |
| Scratch mutation       | Supported                         | Not permitted funded tool       |
| Candidate revision     | Supported                         | Not permitted funded tool       |
| Discard                | Supported                         | Not permitted funded tool       |
| Terminal typed output  | Fixture-owned                     | Supported under selected recipe |
| Financial settlement   | Absent                            | Mandatory D03 custody           |

This is a capability gap between independently scoped evolutions, not a defect in either selected architecture.

D02 must not require reopening D03 before its own component acceptance.

### **12.3 Real seam obligations remain held**

The committee preserves RECONCILIATION R01–R05.

| Obligation                                 | Durable receiving owner | Required trigger                             |
| ------------------------------------------ | ----------------------- | -------------------------------------------- |
| Funded mission profile                     | D05/D06/D07             | Before actual funded activation              |
| Real opening reservation and grant issuer  | D04                     | Before affected durable admission            |
| Actual eligibility, execution and recovery | D04/D06                 | Before real mutation or adoption integration |
| Consultation and result schema             | D05/D06/D04             | Before actual mission integration            |
| Resource, role and deployment composition  | D04/D06/D07/D08/D09     | Before integrated qualification              |

No additional global coordination mechanism is required.

## **13. Isolated fixture authority**

### **Disposition: supported, subject to the blocking corrections**

The proposed fixture is materially different from an allow-all mock.

It uses durable owner, permission, intent, campaign, operation, invocation, consultation, body, result and scene relations. Those relations participate in actual managed database transactions and conflicting locks.

The fixture is therefore capable of proving the relevant component behavior without pretending that D04 or D06 has been implemented.

| Required isolation property       | Candidate disposition             |
| --------------------------------- | --------------------------------- |
| Fixture location under tests      | Selected                          |
| No production fixture exports     | Selected                          |
| No fixture production migrations  | Selected                          |
| No permissive default authority   | Selected                          |
| Actual owner and grant predicates | Selected                          |
| Actual invocation authorization   | Selected; H01 correction required |
| Actual immutable D01 content      | Required                          |
| Actual shared SQL rollback        | Required                          |
| No paid or real user data         | Explicitly excluded               |
| No real campaign acceptance claim | Explicitly excluded               |

The fixture's authority is trusted composition, not a sandbox against malicious in-process code. That threat-model boundary is legitimate for this E1.

Successful fixture qualification would establish that D02 can participate in an appropriate authority-owned transaction. It would not establish that a future D04 adapter supplies the required semantics.

## **14. Proof feasibility and acceptance obligations**

### **Component proof matrix**

A1

**DTOs, commitments and dependency closure**

Source / offline · H01 additions

NOT RUN

A2

**Historical selection and scoped reads**

Native DB + D01 · H02 additions

NOT RUN

A3

**Opening and reference custody**

Native DB + D01 · H03 additions

NOT RUN

A4

**Mutation, seal and recovery**

Source + native · H01/H02 additions

NOT RUN

A5

**Atomic adoption and concurrency**

Native shared SQL · Retain

NOT RUN

A6

**Capacity conservation**

Offline + native · Retain

NOT RUN

A7

**Migration, locks and query plans**

Native PostgreSQL · Retain

NOT RUN

A8

**Joint isolated component**

Qualified D01 + DB · H03 additions

NOT RUN

The proof programme is proportionate to a new durable knowledge component.

It includes the necessary distinctions between exact successful operations, refusal, uncertain effects, logical settlement and actual publication. It also distinguishes source-only logical evidence from native PostgreSQL behavior and distributed persistence.

The selected native stress case may reach 1,048,576 reference member-version rows. This is an explicit stress specimen, not evidence that the disposable retention budget admits such a production dataset.

The reviewer supports the prescribed response to native feasibility failure: correct the internal query or narrow the selected structural capacity through an impact-reviewed correction. Do not silently substitute an incomplete or permissive query.

### **Correct acceptance sequence**

**Correct local architecture findings**

H01–H03

**Focused independent re-review**

Affected contracts and proof only

**Owner ratification and canonical promotion**

Separate decision

**Source-grounded implementation planning**

Actual D01 and migration dependencies

**Commissioned source construction**

Isolated implementation branch

**Component qualification**

A1–A8 + applicable DV-A6

**D02 component acceptance and main integration**

No real consumer activation implied

The committee does not require executing any of these native proofs before architecture acceptance. It requires the proof assignments to discriminate the selected guarantees.

## **15. Nonblocking findings**

These findings must be preserved through the existing durable-owner procedure. They do not require a separate corrective committee pass.

| ID            | Severity | Finding and disposition                                                                                                                                                                                                                                                                                                         |
| ------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LIB-E1-AC-M01 | Medium   | **Future branch representation.** The one-collection/one-scope and fixed-lineage constraints will require substantive evolution for forked inherited memberships. Record the migration implications in the Library technical owner before actual fork design.                                                                   |
| LIB-E1-AC-M02 | Medium   | **Aggregate preparation workload.** Individual D01 operations, item counts and SQL deadlines are bounded, but a full evidence-heavy preparation may perform numerous sequential origin reads. Preserve an explicit aggregate workload and cancellation investigation before real mission integration.                           |
| LIB-E1-AC-M03 | Medium   | **Conservative retention accounting.** The fixed group charges provide safety but can waste significant capacity. Preserve the measured-versus-reserved distinction and defer reclaim/economic optimization to Library and D01 lifecycle owners.                                                                                |
| LIB-E1-AC-M04 | Medium   | **Exhausted-effect disposition.** Make the exact relationship between quarantined receipts, pending pointers and abandoned stage state explicit during construction planning. Preserve the existing prohibition on new effects while unresolved; quarantine must never become candidate eligibility or an implicit retry reset. |
| LIB-E1-AC-M05 | Medium   | **External fixture admission bounds.** The fixture record arithmetic is sound. Construction must make record-count enforcement cover failed or losing externally reserved intents and consultations, rather than merely bound successful D02 admissions. Preserve this in A6 and fixture custody.                               |
| LIB-E1-AC-L01 | Low      | The front door contains substantial historical checkpoint prose. Its precedence is sufficiently explicit, but future promotion should leave a concise current route and preserve unique rationale without duplicating normative instructions.                                                                                   |
| LIB-E1-AC-L02 | Low      | Some future-facing language, such as release reissue and illustrative type aliases, exceeds the exact selected E1 operation set. Reconcile naming and wording mechanically during promotion and planning. No reissue implementation is requested.                                                                               |

### **Durable destinations**

The Library-specific findings belong in the future `packages/domain/library/README.md` and canonical technical Library owner.

D01 retention and lifecycle implications belong with the existing Document Versioning lifecycle successor. Actual execution, aggregate mission deadlines and deployment implications belong with D05/D06 and the applicable integration owners.

The author's existing deferred limitations remain relevant. This review does not discard them merely because some overlap with independent findings.

## **16. Evidence and review limitations**

| Evidence category                             | Status                                          |
| --------------------------------------------- | ----------------------------------------------- |
| Exact remote main and candidate identity      | Verified                                        |
| Governing selected component contracts        | Inspected                                       |
| Relevant earlier design rationale             | Inspected through relevant sections and anchors |
| D01 actual implementation interface           | Verified on implementation branch               |
| D01 native acceptance                         | Not established                                 |
| Managed transaction interface                 | Verified                                        |
| Migration registry and inventory mechanism    | Verified                                        |
| Neighboring Design standing and contracts     | Inspected                                       |
| Logical retained-row arithmetic               | Independently recalculated                      |
| Author offline membership and codec specimens | Source inspected; author-reported PASS retained |
| Fresh execution of submitted Python specimens | NOT RUN by committee                            |
| PostgreSQL native qualification               | NOT RUN                                         |
| Distributed storage qualification             | NOT RUN                                         |
| Local dirty paths and unpushed changes        | Unobserved                                      |
| Actual D02 implementation                     | Not established or required for this review     |

The committee did not independently execute the submitted specimens or claim native validation from their existence. Its assessment relies on the selected contracts, inspected source, independent arithmetic, documented native primitives and explicit failure-sequence reasoning.

The three High findings are architectural contract findings, not claims of reproduced defects in a D02 implementation that has yet to be constructed.

No implementation, migration, deployment, provider call, financial mutation or live operation was performed.

## **17. Complete committee verdict**

# **REVISE AND RE-DEFEND**

Bound to 5f9238109043683c0e02a40e8280cd1b09f0e91c

**H01**

Exact invocation authorization and first-stage commitment

**H02**

Final private artifact eligibility check

**H03**

Durable namespace continuity before opening effects

**Preserve the selected architecture.**

Correct the three findings together in the existing contract, schema and proof owners. Return the corrected candidate for an impact-based pass 02.

The committee affirmatively supports:

- The independently useful component-first E1.
- The `@offscreen/library` package boundary.
- Sparse relational historical membership.
- D01-backed immutable content and scoped revisions.
- Governed reference editions and exact captured shelves.
- Private Workbench custody and monotonic fencing.
- Explicit bounded external-effect recovery.
- Acyclic body, seal, result and preparation commitments.
- Shared SQL publication without a competing D02 campaign head.
- A real, isolated, contract-faithful SQL authority fixture.
- Safe deferral of real neighboring integration.

The committee requires no comprehensive redesign, additional architecture framework, production retention system or global synchronization of neighboring Designs.

The focused corrective review should examine H01–H03, their affected contracts and negative proof assignments, and any newly introduced material regression. Previously supported architecture need not undergo another comprehensive review unless the correction changes it materially.

### **Review lifecycle standing**

| Step                                             | State             |
| ------------------------------------------------ | ----------------- |
| Independent analysis                             | Complete          |
| Committee verdict                                | Delivered         |
| Persistence as `committee/pass-01.md`            | Pending custodian |
| Independent architecture defense                 | Not yet granted   |
| Owner ratification                               | Pending           |
| Construction planning authorization from verdict | Not granted       |
| Implementation commission                        | Not granted       |
| Native operations permission                     | Not granted       |

**Intended persistence path:**

`work/designs/open/library-and-workbench/committee/pass-01.md`

The authorized custodian must verify candidate identity and affected-file drift, persist this verdict unchanged, and preserve the original pass when the corrective candidate is submitted.

### **Proposed session-minutes entry**

Independent committee pass 01 reviewed FPC-D02 Library and Workbench E1 at `5f9238109043683c0e02a40e8280cd1b09f0e91c`. Verdict REVISE AND RE-DEFEND, zero Critical and three High findings concerning exact invocation authorization/stage initialization, final private artifact read eligibility, and durable namespace continuity during opening preparation and recovery. The committee supports the component-first architecture, sparse relational membership, D01 dependency, bounded custody, isolated authority fixture and future seam convergence. Five Medium and two Low findings are nonblocking. Actual D01 implementation branch inspected at `c9216b2cd91ca466f033334b61a69f89b960ec99`; applicable native qualification remains required. No runtime tests, source changes or live operations performed. Next: coordinated bounded correction and focused pass 02, followed separately by owner ratification and source-grounded planning. This entry has not been persisted.

## **Final engineering judgment**

The significant conclusion is that **D02 does not need another round of architectural exploration**.

Its fundamental decomposition, data representation, transaction ownership and component-first development strategy are sound. The remaining issues concern precise enforcement of guarantees that the design has already chosen.

In particular, none of these findings justifies interrupting the parallel D01, D03, D04 or D05 workstreams. Correct D02 locally, preserve the held real integration boundaries, and continue toward construction once the focused review closes.