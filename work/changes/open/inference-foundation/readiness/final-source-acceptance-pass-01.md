# **FPC-D03 | Inference Foundation E1**

## **Final independent source acceptance**

**Review boundary:** IF-E1-01–IF-E1-20, including joined financial custody, protected operator authority and qualification integrity.

Repository verification

**Frozen candidate matches remote branch HEAD**

implementation/inference-foundation

Qualification status

# **0 / 25**

SQL segments executed

NOT RUN

# **0 / 5**

Native groups executed

NOT RUN

### **1. Candidate and authority**

| Item                                                                                                                                          | Verified state                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Repository                                                                                                                                    | `DenisSkulovic/offscreen-rpg`                    |
| [Acceptance candidate](https://github.com/DenisSkulovic/offscreen-rpg/commit/71dd72206117f5e2bc02784994660e946798f7ad?utm_source=chatgpt.com) | `71dd72206117f5e2bc02784994660e946798f7ad`       |
| Remote implementation HEAD                                                                                                                    | Exact candidate match                            |
| [Current main](https://github.com/DenisSkulovic/offscreen-rpg/commit/44ff99472f8e40df1f1ee92a2d081ae1c500798a?utm_source=chatgpt.com)         | `44ff99472f8e40df1f1ee92a2d081ae1c500798a`       |
| Ratified architecture                                                                                                                         | `54718c9bf7fd12dec1b4ce768d927915d4f03d19`       |
| Architecture ancestry                                                                                                                         | Confirmed ancestor, 295 commits behind candidate |
| Local worktree                                                                                                                                | Unobserved                                       |
| Review permissions                                                                                                                            | Read-only                                        |

The candidate's `AGENTS.md` and `CHATGPT.md` explicitly distinguish source integration, qualification, owner acceptance and activation. Those distinctions govern this review.

### **2. Material qualification blockers discovered**

**The exact candidate must not yet be released for owner-operated qualification.** I found two concrete contradictions at the protected PostgreSQL authorization boundary. Both are detectable by source inspection without starting a database.

High

**IF-SA-H01 · Protected-session validator rejects legitimate effective privileges**

Production-source defect.

The validator requires table-level SELECT and, for designated tables, INSERT. PostgreSQL consequently reports effective SELECT and INSERT privileges on their columns.

However, `validateProtectedSession` rejects **any** column privilege on columns outside the mutable UPDATE allowlist, including those required SELECT and INSERT privileges.

**Exact anchors:** [`storage.ts:428–514`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/storage.ts?utm_source=chatgpt.com#L428-L514), [`hasAnyColumnPrivilege:531–535`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/storage.ts?utm_source=chatgpt.com#L531-L535), [`loadSessionCatalog:676–708`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/storage.ts?utm_source=chatgpt.com#L676-L708).

**Consequence:** Even after correcting the fixture's grants, properly authorized financial transactions would be refused before their business logic executes.

High

**IF-SA-H02 · Qualification fixture grants forbidden identity-table privileges**

Maintained qualification-source defect.

`buildRoleGrantStatements` includes `story` and `user` in `LEGACY_READ` and grants unrestricted table-level SELECT on both.

The ratified construction contract and production validator explicitly forbid that.

| Relation | Required privilege      | Fixture grants      |
| -------- | ----------------------- | ------------------- |
| `story`  | SELECT `id`, `owner_id` | SELECT entire table |
| `user`   | SELECT `id`             | SELECT entire table |

**Exact anchors:** [`fixture-db.mjs:76–87,118–140`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/tools/verification/suites/packages/inference/fixture-db.mjs?utm_source=chatgpt.com#L76-L140), [`storage.ts:433–455`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/storage.ts?utm_source=chatgpt.com#L433-L455), construction contract §1.2.

**Consequence:** The qualification runner constructs roles that its own production authority checker is required to reject.

These are independent defects. Fixing either one alone is insufficient. Neither warrants weakening the protected authority boundary or granting broader privileges.

### **3. Additional protected-authority defects**

High · H03

**Normal PostgreSQL sessions are mistaken for sessions with temporary schemas.**

`pg_my_temp_schema()` returns OID `0` when the session has no temporary schema. The catalog query casts this to text, producing `"0"`, while the validator expects `null`.

This independently prevents legitimate protected sessions from passing authorization.

[Catalog query and validator, storage.ts](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/storage.ts?utm_source=chatgpt.com#L380)

High · H04

**The protected-role privilege census does not enforce the complete ratified security contract.**

The membership query detects direct membership between the two designated roles, but not membership involving a third role. The privilege checks also incompletely cover column-only privileges on unrelated relations, column grant options and ownership outside the public schema.

Correcting the false refusals in H01–H03 without correcting these omissions risks exposing an inadequately protected authorization path.

[Membership and ownership checks, storage.ts](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/storage.ts?utm_source=chatgpt.com#L578-L631) · [Privilege validation](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/storage.ts?utm_source=chatgpt.com#L428-L535)

**Why the offline tests did not expose the principal authorization problem:** the catalog model in [`authority.test.ts:258–303`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/test/authority.test.ts?utm_source=chatgpt.com#L258-L303) does not faithfully represent the effective privileges PostgreSQL returns for immutable columns of tables with table-level SELECT.

This is missing indispensable offline evidence, not merely another desirable test. The next correction must establish both legitimate-role acceptance and excess-privilege refusal using realistically shaped catalog results.

### **4. Qualification runner defect**

High · H05

**Deadline enforcement can accept work completed outside its assigned time budget.**

The runner's cooperative timeout wrapper invokes the underlying function before arming its timer. The live command adapter uses synchronous subprocess execution, which can prevent the JavaScript timeout callback from running.

A completed promise is accepted based on the timer state without independently checking its actual completion time against the deadline.

**Source evidence:**

- [`qualify.mjs:383–420`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/tools/verification/suites/packages/inference/qualify.mjs?utm_source=chatgpt.com#L383-L420): time budget and cooperative timeout implementation.
- [`qualify.mjs:566–596`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/tools/verification/suites/packages/inference/qualify.mjs?utm_source=chatgpt.com#L566-L596): final verdict and synchronous command adapter.
- [`fixture-db.mjs:333–335`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/tools/verification/suites/packages/inference/fixture-db.mjs?utm_source=chatgpt.com#L333-L335): fixture checkpoint checks cancellation but not the stored absolute deadline.

The final verdict also does not independently establish that the overall ceiling was respected.

The correction must distinguish expiration from successful completion, account for subprocess blocking and preserve safe cleanup after expiration. It must not forcibly destroy a resource while underlying work remains unsettled.

The existing decision to permit a partial qualification when the remaining budget cannot accommodate all groups is sound and should be preserved.

## **5. Final source acceptance verdict**

# **BLOCKED**

Final independent source acceptance

71dd72206117f5e2bc02784994660e946798f7ad

Critical findings identified

# **0**

High findings confirmed

# **5**

Ratified architecture

PRESERVED

Qualification release

WITHHELD

The findings are concentrated in two existing architectural boundaries: protected PostgreSQL authority and qualification orchestration.

I have not identified a reason to reopen the ratified financial custody architecture, replace the accounting model or redesign the inference foundation.

| Finding | Defect location                       | Severity | Classification      |
| ------- | ------------------------------------- | -------- | ------------------- |
| H01     | Effective column privilege validation | High     | Production          |
| H02     | Fixture role provisioning             | High     | Qualification       |
| H03     | Temporary schema OID interpretation   | High     | Production          |
| H04     | Incomplete protected-role census      | High     | Production security |
| H05     | Qualification deadline enforcement    | High     | Qualification       |

**H01–H04 should be corrected together.** H05 can be handled independently, with both corrections required before qualification release.

## **6. Joined financial-integrity assessment**

The following dispositions concern the inspected source boundaries. They do not constitute executed SQL or native acceptance.

The inspected financial transitions remain coherent at source level, but their shared authorization prerequisite is defective.

| Boundary                            | Independent disposition           |
| ----------------------------------- | --------------------------------- |
| Immutable operation identity        | No new blocking defect identified |
| Admission replay                    | Prior correction preserved        |
| Envelope conservation               | Prior correction preserved        |
| Remaining commitment                | Prior correction preserved        |
| Dispatch authorization              | Prior correction preserved        |
| Unknown COMMIT and permit custody   | Prior correction preserved        |
| Settlement and generation claims    | No new blocking defect identified |
| Historical evidence reconstruction  | No new blocking defect identified |
| Permanent retirement and quiescence | Prior correction preserved        |
| Protected database authority        | **BLOCKED**                       |
| Qualification orchestration         | **BLOCKED**                       |

### **Admission, replay and commitment**

[`admission.ts:351–464`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/admission.ts?utm_source=chatgpt.com#L351-L464) retains immutable identity comparisons separately from the mutable accounting partition. The existing-operation replay path does not reinterpret an already admitted operation as a fresh financial commitment.

The accounting distinction remains important:

### **Commitment conservation**

Illustrative quantities, not runtime measurements

Original envelope

**100**

25

45

30

Settled

Unallocated

Pending

Remaining commitment\
**75**

Unallocated + pending. The settled portion is not reserved twice.

The inspected dispatch headroom calculation maintains this distinction, includes historical consumption and refuses conflicting unresolved exposure.

Source: [`accounting.ts`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/accounting.ts?utm_source=chatgpt.com), [`dispatch.ts:363–456`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/dispatch.ts?utm_source=chatgpt.com#L363-L456).

### **Dispatch, concurrency and unknown COMMIT**

The intended transaction boundary is preserved:

The final clock check follows the headroom computation, rather than relying solely on an earlier timestamp. The dispatch path checks the relevant authority and validity bounds before durable transition.

Permit minting remains downstream of successful transaction acknowledgment. An unknown COMMIT does not authorize an external request.

Relevant anchors:

[`dispatch.ts:881–1075`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/dispatch.ts?utm_source=chatgpt.com#L881-L1075) · [`storage.ts:933–963`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/storage.ts?utm_source=chatgpt.com#L933-L963) · [`permits.ts:109–149`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/permits.ts?utm_source=chatgpt.com#L109-L149).

### **Settlement and historical evidence**

The inspected new-history reconstruction checks settled dispatch identity, generation-claim correspondence, provenance, lookup evidence, known metering and delivery shape. It does not simply accept an independently asserted aggregate.

Legacy reconstruction retains its bounded candidate scan, original evidence verification and refusal of unresolved or unproved history. I found no regression in these inspected paths that warrants reversing the previously accepted dispositions.

Sources: [`new-history.ts:190–361`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/new-history.ts?utm_source=chatgpt.com#L190-L361), [`legacy-history.ts:176–312`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/legacy-history.ts?utm_source=chatgpt.com#L176-L312).

### **Publication and retirement**

The protected operator retains the history verifier inside the locked publication operation, before publication writes.

Permanent retirement markers, lane-wide quiescence checks and exclusion of retained historical consumption remain represented in the joined implementation.

Sources: [`operator.ts:322–360`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/operator.ts?utm_source=chatgpt.com#L322-L360), [`scope-policies.ts`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/scope-policies.ts?utm_source=chatgpt.com), [`history.ts:398–540`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/src/history.ts?utm_source=chatgpt.com#L398-L540).

The remaining blocker here is the shared protected-session authority implementation, not a newly identified defect in the retirement model.

## **7. IF-E1-20 focused acceptance**

**Correction 1: foreign active-operation discriminator**

Source correction accepted within its assigned offline proof boundary.

| Foreign operation state | Test expectation                          |
| ----------------------- | ----------------------------------------- |
| Open                    | Conflict, no writes, no permit            |
| Held                    | Conflict, no writes, no permit            |
| Uncertain               | Conflict, no writes, no permit            |
| Closed                  | Does not trigger active-operation refusal |

The additional fixture operations are visible to the actual dispatch query. The test exercises the global guard in production dispatch logic rather than an independently reimplemented guard.

[`dispatch.test.ts:819–847`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/test/dispatch.test.ts?utm_source=chatgpt.com#L819-L847) · [`settlement-harness.ts:738–759`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/packages/commerce/usage-custody/test/fixture/settlement-harness.ts?utm_source=chatgpt.com#L738-L759)

**Correction 2: unproved legacy publication crossing**

Source correction accepted. Real SQL discriminator remains NOT RUN.

The case constructs an actual operator with an independently refusing historical verifier. It asserts the exact refusal and preservation of the observed state before proceeding to subsequent valid publication cases.

[`fixture-db.mjs:1081–1096`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/tools/verification/suites/packages/inference/fixture-db.mjs?utm_source=chatgpt.com#L1081-L1096) · [`sql-cases.mjs:267–280`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/tools/verification/suites/packages/inference/sql-cases.mjs?utm_source=chatgpt.com#L267-L280)

**Both IF20 corrections are structurally sound.** I would not reopen them for redesign. However, the second discriminator cannot yet establish its intended behavior against real PostgreSQL because protected-role admission is defective upstream.

## **8. Review of the actual qualification machinery**

| Concern                                                  | Disposition       |
| -------------------------------------------------------- | ----------------- |
| Frozen SHA and clean checkout admission                  | Present           |
| Explicit live authorization                              | Present           |
| Disposable PostgreSQL ownership                          | Present           |
| Historical prefix and migration composition              | Present           |
| Sequential independent SQL fixtures                      | Present           |
| Native fixture composition                               | Present           |
| Production credential exclusion and fake provider wiring | Present           |
| Resource intent before acquisition                       | Present           |
| Owner-receipt-based disposal                             | Present           |
| Journal hash chain and result correspondence             | Present           |
| Refusal to reuse unresolved fixtures                     | Present           |
| Protected-role grant compatibility                       | **H02**           |
| Protected-session execution compatibility                | **H01, H03, H04** |
| Time-bound enforcement                                   | **H05**           |

The maintained runner is substantially more than a collection of happy-path scripts. In particular, its journal verifier checks segment ordering, complete segment evidence before group PASS, resource lifecycle correspondence and the native custody file hash.

The separate native fixture owns its SQL resource, Temporal namespace, worker, host/client and acknowledged workflow runs through an ordered disposal mechanism.

These are useful, coherent controls that should be retained.

Source: [`qualify.mjs:133–265`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/tools/verification/suites/packages/inference/qualify.mjs?utm_source=chatgpt.com#L133-L265), [`qualify.mjs:603–705`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/tools/verification/suites/packages/inference/qualify.mjs?utm_source=chatgpt.com#L603-L705), [`native-cases.mjs:38–135`](https://github.com/DenisSkulovic/offscreen-rpg/blob/71dd72206117f5e2bc02784994660e946798f7ad/tools/verification/suites/packages/inference/native-cases.mjs?utm_source=chatgpt.com#L38-L135).

### **Frozen qualification obligations**

SQL qualification

# **0 / 25**

NOT RUN

Migrations and roles

1 segments

Historical import

2 segments

Composite budgets

4 segments

Reservation and dispatch

4 segments

Settlement and claims

6 segments

Legacy exclusion

2 segments

Crash and deadline

6 segments

Native qualification

# **0 / 5**

NOT RUN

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

No segment may be converted to PASS on the basis of its offline model, source review or archived implementation receipt.

## **9. Integration drift and acceptance scope**

The implementation branch and current main have diverged.

The frozen candidate is correctly descended from the ratified architecture, but source acceptance of that candidate cannot automatically become acceptance of a later merged main tree.

[Repository comparison](https://github.com/DenisSkulovic/offscreen-rpg/compare/71dd72206117f5e2bc02784994660e946798f7ad...44ff99472f8e40df1f1ee92a2d081ae1c500798a?utm_source=chatgpt.com)

The retrieved main-side changed-path inventory was capped at 300 files. I therefore cannot certify exhaustive integration-drift compatibility. A later integration review must inspect the actual merge result, particularly shared migrations, package dependencies and Temporal composition.

That is a separate integration obligation, not a reason to mechanically repeat the entire D03 architecture committee.

## **10. Required corrective scope**

I recommend **two bounded corrective Changes**, using provisional identifiers IF-E1-21 and IF-E1-22. These identifiers and the split are my proposed planning decisions, not owner-authorized implementation.

### **IF-E1-21 · Protected PostgreSQL authority correction**

Closes H01–H04

packages/commerce/usage-custody/\
├── src/\
│   └── storage.ts                       MODIFY\
└── test/\
&#x20;   └── authority.test.ts                MODIFY\
\
tools/verification/suites/packages/inference/\
├── fixture-db.mjs                       MODIFY\
└── qualify.test.mjs                     MODIFY

**Required proof**

Legitimate runtime and operator roles are accepted using realistic effective catalog privileges. Unexpected column privileges, grant options, role membership, temporary schema use and forbidden ownership are refused. Fixture grants match the existing ratified authority matrix exactly.

### **IF-E1-22 · Qualification deadline correction**

Closes H05

tools/verification/suites/packages/inference/\
├── qualify.mjs                          MODIFY\
├── fixture-db.mjs                       MODIFY\
├── native-cases.mjs                     MODIFY\
└── qualify.test.mjs                     MODIFY

**Required proof**

Late successful completion cannot become PASS. Blocking command execution cannot evade the applicable deadline. Expired work prevents subsequent effects, unresolved work retains ownership evidence, and safe acknowledged cleanup remains possible.

The file maps are indicative source boundaries, not fully commissioned implementation packets. Existing schemas, financial models, public interfaces, provider behavior and accepted successor boundaries should remain unchanged.

### **Affected proof obligations**

| Correction | Mandatory focused offline evidence                                  | Subsequently qualified in                        |
| ---------- | ------------------------------------------------------------------- | ------------------------------------------------ |
| H01        | Effective table/column privilege positive and negative cases        | Migrations and roles; all protected transactions |
| H02        | Exact generated fixture grant matrix                                | Migrations and roles                             |
| H03        | Zero and nonzero temporary schema OID cases                         | Migrations and roles                             |
| H04        | Membership, ownership, excess privileges and grant-option negatives | Protected operator/runtime authority             |
| H05        | Late resolution, blocking work, ceiling and cleanup discriminators  | SQL and native runner acceptance                 |

Reuse the existing qualification manifest. Do not remove difficult cases or weaken discriminators merely to obtain a successful run.

## **11. Qualification release path**

**Architecture ratification**

Preserved

**Final source acceptance**

Current gate: five blocking findings

**Focused corrective construction**

Two proposed Changes

**Independent corrective source review**

New frozen SHA, H01–H05 closure

**Owner-operated qualification**

25 SQL segments + 5 native groups

**Independent qualification acceptance**

Actual evidence and cleanup reconciliation

**Owner Design acceptance**

Separate explicit decision

## **12. Evidence limitations and final disposition**

This was a focused independent source investigation reusing the persisted readiness verdicts, implementation records and earlier accepted dispositions. It was not a fresh exhaustive review of every line and every individual archived Change receipt.

Repository access was remote and SHA-bound. I did not inspect the owner's local installed dependencies, execute offline tests, start infrastructure or independently reproduce previously reported test counts. The referenced latest session-minutes file was unavailable at the frozen candidate, and the final additional main-drift inspection encountered the connector call limit.

These limitations do not invalidate the five demonstrated source contradictions. They do prevent a broader unconditional certification of the remainder.

All previous safely scheduled joint proofs and deferred successor capabilities remain preserved. No production activation, funded eligibility, provider execution, deployment or final Design acceptance is inferred. No repository files were modified, including session minutes.

SHA-bound acceptance receipt

**FPC-D03 Inference Foundation E1**

71dd72206117f5e2bc02784994660e946798f7ad

Source acceptance

BLOCKED

IF20 source corrections

ACCEPTED

Architecture ratification

Preserved

Qualification release

WITHHELD

SQL / native execution\
**NOT RUN**

Final Design acceptance\
**Not granted**

&#x20;Copy acceptance verdict

**Recommendation:** repair these two localized boundaries before spending owner time on disposable infrastructure. Running the current candidate would risk discovering deterministic authorization failures through expensive qualification rather than through the considerably cheaper focused corrective cycle.
