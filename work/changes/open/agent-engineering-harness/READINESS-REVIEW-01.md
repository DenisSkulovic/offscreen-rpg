# **Independent implementation-readiness review | AEH-E1-01**

## **1. Review identity**

| Field                                   | Verified target                                                                                                                                                     |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository                              | [DenisSkulovic/offscreen-rpg](https://github.com/DenisSkulovic/offscreen-rpg?utm_source=chatgpt.com)                                                                |
| Review date                             | 2026-11-29                                                                                                                                                          |
| Integration and planning branch         | `main`                                                                                                                                                              |
| Candidate and observed integration HEAD | [`3c991f342f0fd1720b64602349f53593a5ad5750`](https://github.com/DenisSkulovic/offscreen-rpg/commit/3c991f342f0fd1720b64602349f53593a5ad5750?utm_source=chatgpt.com) |
| Accepted architecture revision          | `15b33b287b2f6a52d5b5a6a1d896c530fe1d0ba1`                                                                                                                          |
| Change                                  | AEH-E1-01                                                                                                                                                           |
| Intended execution target               | `implementation/agent-engineering-harness`                                                                                                                          |
| Execution authority                     | Not commissioned                                                                                                                                                    |
| Reviewer authority                      | Independent, read-only                                                                                                                                              |

The supplied candidate SHA was a placeholder. I resolved it against the actual pushed `main` HEAD, whose commit contains the frozen migration and AEH-E1-01 packet.

The review applies the existing `AGENTS.md`, `CHATGPT.md` and [packet readiness standard](https://github.com/DenisSkulovic/offscreen-rpg/blob/3c991f342f0fd1720b64602349f53593a5ad5750/.agents/references/packet-readiness-review.md?utm_source=chatgpt.com). The owner-ratified architecture remains the governing design decision.

## **2. Verdict**

# **READY**

**AEH-E1-01 may proceed to explicit owner commission.**

Critical

# **0**

High

# **0**

Inherited Medium

# **5**

Inherited Low

# **1**

**Execution route:** direct owner/local custodian.

**Architecture reconsideration:** not required.

**Paid implementation agents:** not required.

**Activation:** prohibited until the assigned qualification and acceptance gates pass.

The packet provides a sufficiently determined migration rather than an assignment to design one. Its substantive policy replacements, ownership boundaries, execution sequence, failure conditions and acceptance obligations are authored in advance.

No unresolved Critical or High defect was established in the inspected readiness scope. The remaining installed-checkout verification belongs to the expressly assigned execution and qualification procedure.

This is a readiness verdict, not certification of the migrated harness.

## **3. Frozen migration integrity**

The actual [candidate.patch](https://github.com/DenisSkulovic/offscreen-rpg/blob/3c991f342f0fd1720b64602349f53593a5ad5750/work/designs/open/agent-engineering-harness/migration/candidate.patch?utm_source=chatgpt.com) was retrieved and inspected directly.

Affected paths

# **60**

56 existing, 4 new

Lines added

# **324**

Lines removed

# **302**

| Integrity check                             | Independent result                   |
| ------------------------------------------- | ------------------------------------ |
| Patch path count                            | 60 confirmed                         |
| Blob manifest entries                       | 60 confirmed                         |
| Patch index versus manifest                 | 60/60 match                          |
| Patch Git blob identity                     | Independently recomputed and matched |
| High-impact candidate reconstruction        | 10/10 exact resulting blob matches   |
| Affected source drift since export baseline | None in committed comparison         |
| Executable source modifications             | None                                 |
| Runtime or dependency modifications         | None                                 |

Verified patch Git blob:

`1b3b0cfad7c6aae3deb80ce8f9a5c1399dfc5c92`

Packet-declared payload SHA-256, to be checked by the custodian:

`226d085d80f2ea7272124fb4ffa9541f15bb62dd26770431754671eae8b4803d`

The independent in-memory reconstruction included:

- `AGENTS.md` and `CHATGPT.md`.
- All three new shared policy owners.
- The parent orchestration procedure.
- Working-agreement and role-orchestration compatibility pages.
- Cursor's conditional construction adapter.
- The new Claude standalone Task wrapper.

Each reconstructed candidate produced its declared post-migration Git blob. The four declared new paths were also confirmed absent from current `main`.

The remaining 50 candidate blobs were checked at manifest/diff-index level, not independently reconstructed byte for byte. The planner's isolated-export application and reverse-application results remain attributed evidence. The custodian's mandatory all-path verification remains intact.

## **4. G0–G7 readiness assessment**

| Gate                          | Result | Diagnostic conclusion                                                                                                                                      |
| ----------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G0 Repository and authority   | PASS   | Actual repository and current main verified. Architecture ratified; commission remains separate.                                                           |
| G1 Source truth               | PASS   | Concrete migration inspected, manifest reconciled, high-impact blobs independently reconstructed, relevant executable guards and test scenarios inspected. |
| G2 Decisions closed           | PASS   | Authority owners, compatibility dispositions, native adaptation and coherent cutover selected.                                                             |
| G3 Executor context           | PASS   | One deterministic direct execution route. No architectural discovery or delegated source authoring required.                                               |
| G4 First dispatch             | PASS   | Named target, branch guard, exact payload, operation order and stop conditions established.                                                                |
| G5 Dependencies and isolation | PASS   | Exclusive custodian, isolated Change worktree, serialized integration and affected-drift reconciliation.                                                   |
| G6 Proof boundary             | PASS   | Assigned P1–P6 proof is sufficient at readiness level. Actual qualification remains pending.                                                               |
| G7 Cost and closure           | PASS   | Direct application avoids unnecessary delegation, repeated investigation and partial policy publication.                                                   |

These passes concern **implementation readiness**. They do not imply that P1–P6 have already passed on an installed candidate.

Machine-local worktrees, effective client settings and complete checkout qualification were not observable in this review. Their verification remains assigned before the corresponding operations.

## **5. Semantic conservation and authority**

The conservation inventory contains 136 entries.

Transfers and selected reconciliation

67

In-place normalization

54

Additive material

11

New files

4

Independently counted from conservation.tsv. Classification counts are not themselves proof of semantic equivalence.

### **5.1 Canonical authority**

The concrete candidate establishes the intended concern-owned architecture.

**AGENTS.md**

Universal constitution and role entrypoint

**Work authority**

Selection, roles, permissions

**Review policy**

Severity, depth, independence

**Git lifecycle**

Custody, integration, recovery

**Specialist procedures**

Planning, proof, construction, documentation

**Professional knowledge**

Advisory recognition and selective depth

**Client-native adapters**

ChatGPT · Cursor · Claude Code

The new owners contain substantive receiving policy, not merely promises that policy will subsequently be written.

`WORKFLOW.md` becomes predominantly explanatory and navigational. The former working agreement and role-orchestration research retain navigation and provenance without remaining competing independent policy owners.

The compatibility headings in `AGENTS.md` are particularly useful: they preserve historical and active inbound routes without reproducing the former long-form policies.

### **5.2 Material obligations**

| Obligation                               | Receiving authority                      | Assessment |
| ---------------------------------------- | ---------------------------------------- | ---------- |
| Ready versus commissioned                | Work authority                           | Conserved  |
| Dependency-gated release                 | Work authority                           | Conserved  |
| Completion without repetitive approval   | Work authority                           | Conserved  |
| Independent formal review                | Review policy                            | Conserved  |
| Consequence-based severity               | Review policy                            | Conserved  |
| Dedicated Change worktree                | Git lifecycle                            | Conserved  |
| Serialized integration                   | Git lifecycle                            | Conserved  |
| Failed own-gate prohibition              | Git lifecycle                            | Conserved  |
| Joint acceptance before main integration | Git lifecycle                            | Conserved  |
| Resource and tenant custody              | Work authority                           | Conserved  |
| Product and technical primacy            | Root and documentation rules             | Conserved  |
| Creative and mechanical authority        | Domain design and Storyteller rules      | Conserved  |
| Truthful evidence distinctions           | Verification                             | Conserved  |
| Commit provenance                        | Git lifecycle and commit policy          | Conserved  |
| Cross-session continuity                 | Session minutes and checkpoint routes    | Conserved  |
| Provider-spending restrictions           | Root, work authority and spending policy | Conserved  |

The removal of exaggerated automatic severity language from the working agreement is consistent with the previously accepted consequence-based severity policy. It does not remove the underlying documentation correctness requirement.

The obsolete single-baseline database migration sentence receives an explicit historical disposition. It is not promoted into reset authority and does not supersede current ordered migration history.

**Disposition:** no material authority loss established in the inspected transfers.

## **6. Role routes and context economics**

The candidate provides separate routes for design, planning, review, coordination, implementation, qualification, operational Tasks, undertaking supervision and infrastructure work.

In particular, the worker route no longer requires the complete planner corpus to recover an already decided implementation contract. The reviewer route does not become a construction route solely because Cursor or Claude Code is the selected client.

### **Authored mandatory-route comparison**

Before

Candidate

**Focused Cursor edit**

−37%

47.8 KiB

30.2 KiB

**Cursor coordinator**

−11%

84.0 KiB

75.0 KiB

**Cursor worker**

−48%

49.8 KiB

26.0 KiB

**ChatGPT readiness reviewer**

−26%

46.2 KiB

34.0 KiB

**ChatGPT qualification lead**

−33%

51.8 KiB

34.6 KiB

Planner-authored route measurements from migration/routes.tsv. Variable assignment, source and knowledge reads are excluded. These are not measured prompt tokens or billing savings.

The most significant intended improvement concerns the implementation worker: approximately 48% less selected instruction text.

The coordinator reduction is comparatively modest. That is reasonable because the coordinator still owns meaningful lifecycle, integration and proof responsibilities. Further compression must not remove those obligations.

The selected-route measurements are sufficient to carry the committee's M01 disposition forward. No empirical efficiency claim is accepted.

## **7. Professional knowledge activation**

The candidate introduces recognition before depth rather than making every manual mandatory.

I examined the new recognition map against three consequential decision classes:

| Scenario                                             | Relevant recognition                                | Required engineering concern                                         |
| ---------------------------------------------------- | --------------------------------------------------- | -------------------------------------------------------------------- |
| Scheduled document update against a changing root    | Concurrent writers, durable state, external effects | Stale-write prevention, authoritative identity, ambiguous completion |
| Reconnecting event stream after authority revocation | Streaming, trust boundary, retry and ordering       | Reauthorization, resume semantics, ordering and stale entitlement    |
| Small settled CSS correction                         | Focused edit                                        | No unnecessary distributed-systems or architecture manual loading    |

The recognition map supplies useful entry questions and directs the reader into relevant existing manual sections. The knowledge receipt and negative-case reasoning remain explicit.

The candidate does not equate successful retrieval with successful reasoning. It does not introduce a new knowledge platform, mandatory manual expansion or empirical trial prerequisite.

**Disposition:** sufficiently specified for P4 qualification. Actual model reasoning improvement remains unverified and is not an E1 readiness dependency.

## **8. Client adaptation and executable safeguards**

### **Cursor**

The actual `model-budget-guard.cjs` and hook configuration remain unchanged.

The inspected guard retains:

- Fail-closed handling of missing or malformed model declarations.
- Exact Composer 2.5 Standard matching.
- Auto restricted by the surrounding task policy.
- Explicit local approval requirements for the permitted Grok variants.
- Refusal of unsupported model strings.

The proposed model-policy wording also makes the prohibition on Inherit categorical, rather than merely prohibiting automatic invocation.

The move from unconditional construction and infrastructure rules to explicitly loaded conditional routes is consistent with the accepted client architecture. Root routing retains direct references to those adapters.

The candidate does not represent the cost guard as an authentication or billing boundary.

### **Claude Code**

The root shared instruction import is preserved. The candidate adds an explicit canonical-skill fallback when native discovery is absent or ambiguous.

I independently compared all 22 changed or newly created wrapper descriptions against their canonical skill descriptions, accounting for the simultaneous canonical `implementation-slice` description change.

# **22/22**

**Affected wrapper metadata matches**

Matching canonical descriptions, names and target references

The existing unchanged wrapper and the full 23-wrapper installed qualification remain within P5.

The new Task wrapper is a thin navigation adapter, not a second Task policy. The candidate also correctly distinguishes Bash-capable evidence agents from an enforced read-only sandbox, and bounded critics from formal independent committees.

### **ChatGPT and local custody**

The exact Windows Downloads to WSL Bash transport has been transferred into the actual client adapter.

The candidate preserves:

- Unambiguous file discovery.
- Explicit Bash invocation.
- Refusal of missing or multiple matching files.
- Conditional `git apply --check` before application.
- Preview and post-application inspection.
- Existing read-only ChatGPT custody boundaries.

No paid coding agent is necessary to translate the already authored migration into filesystem edits.

## **9. Consumer reconciliation and concurrent engineering**

The independently counted consumer inventory is:

References

# **913**

Consumer files

# **203**

Pre-existing missing anchors

# **3**

The inventory classifies 910 references as retaining their path or anchor and three as pre-existing missing anchors.

The committed comparison from `2566bfcd4910adb6250fb757a8364c1c12355e35` to the reviewed candidate contains four intervening commits, including Technical Knowledge Refoundation E4 planning, the Next.js committee receipt, shared catalog changes and AEH migration preparation.

None modifies an inner payload path.

That supports the frozen migration's source compatibility at the reviewed HEAD. It does not establish that every newly added consumer is already reflected in the earlier export-derived inventory.

The existing P6 cutover obligation therefore remains material: reconcile affected references introduced by concurrent engineering against the actual pre-application and publication targets. Mechanical reference verification is appropriate custodian work. A material semantic contradiction must return to the planner.

Historical research remains recoverable at the original exact Git revision. Conditional retirement of the old Repository Agent Workbench remains outside the critical cutover path.

**No mass rebase, historical rewrite or unrelated documentation cleanup is required.**

## **10. Assigned qualification boundary**

The actual [PROOF.md](https://github.com/DenisSkulovic/offscreen-rpg/blob/3c991f342f0fd1720b64602349f53593a5ad5750/work/changes/open/agent-engineering-harness/2026-11-29--aeh-e1-01-policy-cutover/PROOF.md?utm_source=chatgpt.com) establishes the following executable and manual acceptance boundaries.

| Proof                                        | Readiness assessment | Execution status |
| -------------------------------------------- | -------------------- | ---------------- |
| P1 Semantic conservation and exact inventory | Sufficient           | NOT RUN          |
| P2 Authority and lifecycle counterexamples   | Sufficient           | NOT RUN          |
| P3 Role and native-route reachability        | Sufficient           | NOT RUN          |
| P4 Knowledge activation counterexamples      | Sufficient           | NOT RUN          |
| P5 Client and model-policy integrity         | Sufficient           | NOT RUN          |
| P6 Joint cutover and consumer reconciliation | Sufficient           | NOT RUN          |

The existing executable guards and representative fixture definitions were inspected, including `change-branch-guard`, `change-lifecycle` and Cursor model-budget tests.

The assigned three test files contain 23 tests covering wrong targets, stale baselines, primary-checkout refusal, failed proof, premature main integration, competing joins, archive custody, dirty worktree retirement and model restrictions.

The qualification procedure also properly distinguishes clean baseline, dirty candidate and clean committed-candidate evidence.

The actual wiki report implementation derives report directories from repository SHA and dirty status. Consequently, the specified clean baseline and dirty candidate normally have distinct report directories. The packet additionally requires evidence preservation before any conflicting execution overwrites reports.

The close guard owns reconciliation and shape-receipt checking. It is not mistaken for semantic proof.

No essential proof is transferred to an unspecified future agent or silently waived.

## **11. Execution and publication route**

One atomic policy migration is the correct construction unit. There is no justification for dividing its 60 paths into separately published Changes.

**Architecture defended and owner-ratified**

Existing accepted decision

**Independent readiness review**

READY at the reviewed candidate SHA

**Persist verdict and explicitly commission**

Owner decision remains required

**Establish isolated target and Change worktree**

Exclusive custody, branch guard, current source checks

**Apply exact frozen migration**

All 60 paths, no partial application

**Qualify P1–P6**

Required semantic, executable and route evidence

**Archive, integrate and coherently publish**

Existing lifecycle, separate owner acceptance

### **Dispatch assignment**

| Assignment               | Contract                                    |
| ------------------------ | ------------------------------------------- |
| Direct custodian route   | AEH-E1-01, one authored migration           |
| Required front door      | `CHANGE.md` and `PROOF.md`                  |
| Exact construction input | `migration/candidate.patch` and `blobs.tsv` |
| Integration target       | `implementation/agent-engineering-harness`  |
| Change branch            | `change/aeh-e1-01-policy-cutover`           |
| Writer                   | Exclusive authorized local custodian        |
| Acceptance               | Acceptance lead and owner                   |
| Parallel writers         | None within the migration                   |
| Live or paid operations  | Excluded                                    |

After persistence and explicit commission, the first required execution guard is:

```
node scripts/repo-tools/change-branch-guard.mjs \
  --change AEH-E1-01 \
  --target implementation/agent-engineering-harness \
  --design agent-engineering-harness
```

Run it only in the correctly established linked Change worktree, followed by the exact qualification procedure.

No implementation agent should be commissioned to rewrite, interpret or redesign the candidate payload.

## **12. Findings and inherited dispositions**

### **Blocking findings**

**None established.**

No planner correction cycle or additional architecture committee is required on the reviewed evidence.

### **Preserved architecture committee dispositions**

| ID  | Severity | Disposition and durable owner                                                                                                                                |
| --- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| M01 | Medium   | Static route measurement supplied. Empirical context and cost results remain unclaimed. HARNESS and context-economics own future evidence.                   |
| M02 | Medium   | Categorical Inherit prohibition and formal reviewer distinction represented in candidate. Native model policies and review-policy retain ownership.          |
| M03 | Medium   | Old-branch join and stale-session counterexamples assigned under P2/P6. Git lifecycle and HARNESS retain ownership.                                          |
| M04 | Medium   | Recognition map and held-out qualification assigned. Knowledge index and pack-standard retain evidence limitations.                                          |
| M05 | Medium   | Historical research and normative routing separated. Actual wiki classification remains assigned to P6. Documentation-navigation-standard retains ownership. |
| L01 | Low      | Current candidate identity established here. Preserve historical baseline labels and final ledger provenance.                                                |

Do not create six follow-up Changes for these dispositions. Reconcile them in the existing qualification and closure records.

## **13. Evidence limitations**

The following distinctions are mandatory when persisting this verdict:

| Evidence                                                               | Standing                                          |
| ---------------------------------------------------------------------- | ------------------------------------------------- |
| Remote `main` identity and scoped committed comparison                 | Independently verified                            |
| Actual persisted migration diff and blob manifest                      | Independently inspected                           |
| Ten high-impact before/after file reconstructions                      | Independently verified                            |
| All 60 post-migration blobs from actual local Git application          | Planner evidence; custodian verification pending  |
| Affected wrapper descriptions and canonical targets                    | Independently checked for 22 changed/new wrappers |
| Complete consumer-map semantic revalidation against every current file | Not independently rerun                           |
| Existing guard source and fixture definitions                          | Inspected                                         |
| Planner-reported 23 passing tests                                      | Attributed evidence, not rerun here               |
| Installed wiki plan/close guards                                       | NOT RUN                                           |
| Machine-local branch/worktree and dirty-state inventory                | Unobserved                                        |
| Actual migration application                                           | NOT RUN                                           |
| Native client discovery, effective permissions and model behavior      | NOT RUN                                           |
| Empirical prompt consumption, reasoning quality and billing            | NOT RUN                                           |
| P1–P6 final acceptance                                                 | Pending                                           |

A full independent 60-file byte reconstruction was attempted but exceeded the connector invocation limit. The successful narrower reconstruction, exact manifest comparison and committed source-drift verification are reported separately rather than presenting the attempted exhaustive reconstruction as completed.

The actual all-path application, consumer reconciliation and installed-checkout proof remain explicit execution gates. This verdict does not waive them.

No repository mutations, active policy application, branch creation, implementation commission, live operation or paid experiment occurred during this review.

## **14. Final disposition**

**Readiness verdict**

READY

Blocking planner corrections

None established

Architecture reconsideration

Not required

Verdict delivered

Persistence

Pending

Implementation commission

Not granted

Migration qualification

Pending

Main activation

Not authorized

**Persistence destination:**

`work/changes/open/agent-engineering-harness/READINESS-REVIEW-01.md`

**Reviewed candidate:**

`3c991f342f0fd1720b64602349f53593a5ad5750`

The independent readiness review supports releasing AEH-E1-01 for direct custodian execution following persistence and explicit commission.

The architecture is sufficiently settled. The replacement content exists. The execution route is determined. The remaining work is application, qualification and controlled publication, not another design exercise.