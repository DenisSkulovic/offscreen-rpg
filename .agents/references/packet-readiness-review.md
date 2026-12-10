# Packet readiness review | can this Change be built correctly by independent mechanisms?

**Applies to** material architecture implementation packets, material multi-card delegation and explicitly selected formal reviews. [Compact direct work](../rules/review-policy.md#investigation-depth) instead gets one focused independent review of the actual diff before integration. [Review policy](../rules/review-policy.md#finding-severity-and-blocking) owns severity; [work authority](../rules/work-authority.md#dependency-readiness-is-not-a-planner-blocker) owns readiness versus commission.

**Reviewer:** an independent context that did not author the packet; a fresh chat is valid. If the author's session must review, do a separate cold pass and read the cards before the deep notes. **Goal:** judge whether a coordinator and workers holding [mechanism cards](task-execution-standard.md) can build the Change correctly without inventing architecture, and whether the planned result deserves to exist in that form. Review a batch together where feasible, with one verdict per Change.

## Verdicts

- **READY:** no unresolved Critical or High finding; a legal first dispatch exists now, or after named predecessor postconditions (`READY (dependency-gated)`); each parallel wave is safe. Medium and Low findings may remain. READY is not commission.
- **READY WITH EXPLICIT LIMITS:** a real bounded execution or acceptance limitation remains, with an executable fallback. Not for ordinary Medium or Low findings, and never for an uncertain permission, contract, transaction or indispensable proof.
- **PLANNER-BLOCKED:** a Critical or High defect remains with the planner. Do not commission the affected scope.
- **UNVERIFIED:** the target, HEAD or indispensable source could not be inspected. Absence of evidence is never READY.
- **NOT AUTHORIZED:** scope, branch, permissions or ratification forbid execution regardless of quality.

A previous chat calling a packet ready proves nothing. Try to falsify readiness and cite the exact file, symbol or missing entry.

## Audit dimensions

G0–G7 are dimensions of one review, not separate procedures. Classify every substantive finding; only Critical and High block, and only the affected scope. Stop early only when missing access or incoherent instructions make the rest unreliable; record unreviewed dimensions as NOT REVIEWED.

- **Submission quality.** Open the front door, check file roles and follow the actual mandatory reading route. Block only on consequence: contradictory or hidden normative text, an append-only correction layer the worker must reconstruct, obsolete instructions presented as current, an architecture choice disguised as a card, an unresolvable starting point, evidence presented as authority, or size or task count that causes unreliable review or unbounded worker context. Scale signals live in the [planner standard](planner-investigation-standard.md#packet-files-and-submission-scale).
- **G0. Repository and authority.** Actual repository, branch, HEAD, active work, commission and permissions. Proposed designs do not silently become accepted architecture. Absent, unpromoted, materially contradictory or materially stale authoritative requirements for behavior this Change would build or change are High and PLANNER-BLOCKED. A card summary is not the requirement set. Judge against the [selected evolution](../rules/target-driven-renewal.md#review-the-selected-evolution); an exclusion that breaks a guarantee or leaves unsafe partial state still blocks.
- **G1. Source truth.** Open high-impact symbols, callers, exports and representative tests at the verified HEAD. A path existing is not enough. Name uninspected indispensable source as UNVERIFIED.
- **G2. Necessity and decisions.** First ask whether each planned mechanism is necessary: does the mechanism map say what disappears, does every kept abstraction hide real complexity, establish a needed boundary or serve an actual consumer, and does each fact have one owner? A capability with no consumer in this evolution and no owner intent, or material avoidable complexity the plan introduces or keeps, is High. Then check the conventional framework path and the consequential semantics: input, output, state, authorization, failure, retry, idempotency, migration, compatibility, and for stateful work transaction, fence, rollback and replay. An unresolved material decision is PLANNER-BLOCKED.
- **G3. Card simulation.** Read each card with only its stated contracts. Can the worker find the whole mechanism from its starting points, see what must disappear, and know its boundaries, shared-resource owners and stop conditions? Is every consequential algorithm stated in full? A card that splits one mechanism by file, lists files instead of a mechanism, or forces the worker to invent consequential semantics is High for that card. Validate every card on the initial review; on a correction pass, repeat the affected ones.
- **G4. First dispatch.** Can the coordinator launch an eligible card or wave from CHANGE.md and TASKS.md without another architecture survey?
- **G5. Dependencies and concurrency.** Change edges are real source predecessors, acceptance dependencies or named collisions, mapped in the group README before the cards. Parallel cards must be independent mechanisms with disjoint shared resources: write paths, generated outputs, lockfiles, migrations, fixtures, ports, databases, providers and Git index. Challenge needless serial edges as well as false parallelism. A blocked predecessor does not block independent work.
- **G6. Proof boundary.** Every construction card runs `pnpm check:structure`. Behavioral proof has an owner and a boundary; proof disposition follows guarantees, not old test counts ([verification](../rules/verification.md)). Missing indispensable acceptance, unsafe intermediate exposure or an unowned obligation is material; absence of an unnecessary intermediate test is not.
- **G7. Cost and closure.** Compare the number of Changes, cards and documents with the actual source outcome and challenge ceremony that adds no confidence. Confirm Done and archive criteria, the Git target, documentation reconciliation and no automatic next Change.

**Defer as Medium or Low:** wording, a redundant example, an optional extra test, extra diagrams, slightly oversized but coherent artifacts. For a substantive deferred finding name its durable owner, disposition and trigger under [durable engineering knowledge](../../REPOSITORY-STRUCTURE.md#durable-engineering-knowledge). Do not repair deferred findings just to improve the verdict.

## Receipt

Write the receipt in the review reply or existing review notes, not as a new file per patch:

```text
Target: Change ID / repository / candidate SHA / baseline / date
Authority: commission and permissions, separate from readiness
Inspected: source symbols and tests; uninspected indispensable surface; evidence limits
Dimensions: submission, G0–G7 → PASS / FAIL / UNVERIFIED / NOT REVIEWED + one evidence line
Cards: T-ID / mechanism / shared resources owned / depends on / proof owner / parallel status
Findings: ID / severity / scope / evidence / consequence / correction or deferred disposition
Verdict and first dispatch: branch guard plus first eligible card or wave
Not executed by reviewer: proofs cited but not run
```

Useful prompts: Which parallel cards share a mechanism or resource? Which consequential choice would the worker be tempted to make? Would the verdict stand after forgetting who wrote the packet?

## Correction loop

1. Record the real initial verdict and the complete known finding set before editing.
2. If correction is authorized, fix every known Critical and High finding in the owning sections, in place; no shadow packet or appended repair history.
3. Re-review by impact: former blockers, changed contracts and cards, affected dependencies and proof, regression risk. Reuse unaffected evidence. A claimed fix is verified in the text, not accepted on the author's word.
4. Update readiness only for scopes with no open Critical or High finding, with a narrow launch for each commissioned Change.
5. A missing planner decision exposed during implementation is a planner escape for that scope, not a reason for a new process.
