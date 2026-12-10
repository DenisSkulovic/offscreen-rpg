# Review policy | review types, severity and what every review checks

**Owns:** the review types we use, finding severity and blocking, review cadence, what every review checks, the plan review procedure and reviewer independence. The [design review](design.md#independent-design-review) procedure applies these rules to design proposals. Terms follow IEEE 1028: a **technical review** judges whether an artifact is fit for its purpose; an **inspection** checks it line by line against rules.

## Review types

| Review                | Of what                                          | When                                                                   | Procedure                                                       |
| --------------------- | ------------------------------------------------ | ---------------------------------------------------------------------- | --------------------------------------------------------------- |
| Design review         | A design proposal at an exact revision           | Rigor level 3, before baseline approval                                | [Design practice](design.md#independent-design-review)         |
| Plan review           | An issue or epic plan with delegated subtasks    | Level 3 epics and significant multi-subtask delegation, before selection | [Below](#plan-review)                                          |
| Code review           | The built result: diff plus the mechanism around it | Every issue, before merge                                            | [What every review checks](#what-every-review-checks)           |

Rigor level 1 work gets one code review. Level 3 work gets three: the design, the plan and the built result. Any further pass needs a stated reason.

## Finding severity and blocking

Report every substantive finding, including Medium and Low. Classify each by its material consequence, not by rhetoric or document size. **The author's stated reason never lowers a finding's severity.** A guideline breach without material consequence does not block, and a preference for another design is not a finding. Never lower a real safety or correctness defect to go faster. Several minor deficiencies may together be High when their combined effect prevents reliable execution; explain how. A finding blocks only the scope it affects and the work that depends on it.

| Severity     | Meaning | Effect |
| ------------ | ------- | ------ |
| **CRITICAL** | Could invalidate the selected architecture, or cause serious security exposure, unauthorized operations, loss or corruption of durable data, or substantial financial-integrity failure. | Blocks the affected scope and dependent work until corrected, validly resolved or explicitly excluded. |
| **HIGH**     | Prevents safe, correct, maintainable or sufficiently determined implementation. Examples: contradictory architecture; an unresolved material decision; missing essential caller or migration mapping; unsafe concurrency or ordering; missing essential correctness or safety verification; a credible failure of required behavior; instructions that force the developer to invent architecture or a consequential contract; **material avoidable complexity that the change introduces or keeps in its own scope** (unneeded generality, modes, layers, duplicated state, repeated checks within one boundary, a parallel old path); **an unmet replacement obligation** (old code left without a named obligation, owner and removal trigger); a maintained document that needs correction notes to be understood; changed code a [tired engineer](code-quality.md#the-tired-engineer-test-owner-direction-2026-12-08) would likely misread or could not change safely; an [architecture law](architecture-boundaries.md) violation; materially absent, contradictory or stale requirements affecting the scope, including changed behavior whose target is not yet baselined. | Blocks the affected scope until resolved, even when the code works. |
| **MEDIUM**   | A worthwhile improvement not needed for safe, correct and maintainable execution: inherited complexity outside the change's scope, bounded maintainability issues elsewhere, nonessential extra tests or diagnostics, a correct but suboptimal mechanism, helpful but non-required documentation. | Record and defer. Does not block readiness, selection, merge or acceptance. |
| **LOW**      | Minor imperfections: editorial issues, an awkward but understandable name, optional examples, small redundancies. | Record; fix in the same pass when local. Never starts another review iteration. |

- **Deferred findings** go in the review record; still-relevant ones are written into the owning package README or technical specification ([durable engineering knowledge](../../REPOSITORY-STRUCTURE.md#durable-engineering-knowledge)). Do not open an issue per finding.
- **A missing future capability** is not a defect when the increment is coherent and the exclusion is safe ([incremental delivery](design.md#incremental-delivery)). An exclusion never excuses a broken existing guarantee, an unsafe partial state or ambiguous authority.
- **Missing indispensable evidence** keeps the affected scope blocked or evidence-gated; call it unverified, not a confirmed defect. Missing optional assurance does not block.
- **Requirements integrity blocks.** Missing, contradictory or materially stale requirements affecting the scope are High, whether or not tests pass. An editorial defect, an outdated optional illustration or a stale non-normative note is Medium or Low.
- **A favorable review grants no authority.** Implementation, deployment, spending, mutation and live permission are separate.

## Review cadence

One substantive review, one coordinated correction of the blocking findings, then a focused confirmation of only the affected changes. Proceed as soon as acceptance is met. A third substantive pass on the same scope needs a reason in the verdict: a remaining Critical or High issue, indispensable missing evidence, or a materially changed target. Do not split a review into artificial passes, inflate severity to earn another pass, or waive required verification to fit the cadence.

## What every review checks

**Read the resulting mechanism, not just the diff,** including the unchanged code needed to understand it. Do not rely on the author's summary.

**Establish the requirement set first** from its owners ([requirement sets](documentation.md#requirement-sets)), not from the author's summary or the code. Then report separately on four things:

- **Requirements:** the target set is clear, complete, minimal, coherent and classified by strength; nothing protected was dropped or invented without its owner; the specifications are current after the change.
- **Completeness:** each required property is met, violated, partial or unverified.
- **Necessity:** how much of the retained code, state, interfaces and flow the requirements need, compared with a credible simplest sufficient alternative. Machinery that serves no requirement is a finding.
- **Transition:** data, external contracts, permissions, financial integrity, durability and necessary compatibility are preserved on the way.

A mechanism can be both incomplete and overbuilt; report both. For a significant simplification, show before and after requirement coverage, complexity and footprint.

| Question               | Design                                                                                                                                                                                                   | Plan                                                                                              | Built result                                                                                                                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Necessity**          | Is each mechanism needed by a consumer in this increment or by an intent the owner expressed? Is it the ordinary industry solution ([standard-first](architecture-boundaries.md#standard-first-procedure-before-writing-any-new-structure))? | Does each subtask own one whole mechanism, cite the requirements it serves and say what disappears? | Does every abstraction hide real complexity, establish a necessary boundary or serve actual consumers? Is every fact owned in one place?                                     |
| **Replaced code**      | Does it replace, build beside or add? If old code stays: why, who removes it, when?                                                                                                                      | Are deletions of code, callers, flags, tests, dependencies and docs assigned?                     | Is the old path gone, or is each survivor justified by a named obligation?                                                                                                   |
| **Footprint and gate** | Is the expected final shape no larger than a direct alternative, or is the difference justified?                                                                                                         | Does every construction subtask run `pnpm check:structure`?                                       | Is `pnpm check:structure` green? Do its magnitude report and `pnpm repo:footprint --base <ref>` show growth the outcome does not need? Did the change touch a quality control? |
| **Placement**          | Are package and folder choices justified, with a target tree?                                                                                                                                            | Does every new file have a home under the [architecture laws](architecture-boundaries.md)?        | Did files land there? Is anything business-like in `apps/`?                                                                                                                  |
| **Readability**        | Would the proposed names and shape pass the [tired-engineer test](code-quality.md#the-tired-engineer-test-owner-direction-2026-12-08)?                                                                  | Same for prescribed names.                                                                        | Same for the actual code.                                                                                                                                                    |
| **Tests**              | Are the normal paths and sensible failures named, with [priority](verification.md#what-to-build-and-test-first)?                                                                                        | Do Critical and High risks have an owner?                                                         | Too few, too many or noisy? Did test code grow more than the behavior needs? Were old tests retired by the guarantee they prove ([verification](verification.md#retiring-code-and-its-tests))? |
| **Documentation**      | Which specifications change or become wrong?                                                                                                                                                             | Are the edits assigned?                                                                           | Specifications current, edited in place, with no correction layers?                                                                                                          |
| **Closing**            | —                                                                                                                                                                                                        | Are the archive steps named?                                                                      | Is the issue archived, and the design proposal once its increment is accepted?                                                                                               |

**How to judge what you find**

- **Prefer removing a mechanism over adding a guard.** When a concern is speculative, remove what causes it. Before recommending more machinery, consider deletion, native behavior, a maintained dependency and small direct composition. Credible required failure paths still get handled.
- **Judge the structure behind the diagnostics; do not repeat lint output.** The gate blocks only what it can count. The rest is the reviewer's: duplicated state ownership, repeated checks within one boundary, shallow or speculative abstractions, change amplification, cohesive code split to escape a limit ([structure gate](code-quality.md#structure-gate)). A **Knip finding is a lead**: check consumers, runtime discovery, intended library interfaces and protected capabilities before calling it dead.
- **Necessary sophistication is not overengineering.** Do not approve a simplification only because current use is small or the code is shorter. Several plausible wrappers can still add up to an unjustified framework.
- **Material decisions** need the strongest competing approach, the strongest evidence against the preferred one, and the observation that would change the recommendation; without that, the selection is blocked. For workload-sensitive decisions, check the [workload envelope](design.md#workload-and-capacity) and whether a PASS was against a strawman. Failing required scale, or silently downgrading an intended non-functional requirement, is High.
- **Who adopts a simplification.** Engineers adopt implementation simplifications inside the approved outcome and list the removals. A finding that would change a protected outcome goes to the owner, and the existing direction holds until the owner decides.
- **Readability findings** name the lines, what a reader would assume and the plainer alternative. Personal taste is not a finding.
- **Legacy found along the way.** Report dead or superseded code, tests and docs you pass, with the path and why it looks dead. Remove it when inside scope and safe; otherwise note it in the owning package README. "Nothing calls it today" is not enough to remove infrastructure or a planned capability; ask the owner.
- **Redundant or noisy tests** the change added are removed in its correction pass.

## Plan review

**Applies to** level 3 epic plans, significant multi-subtask delegation and explicitly requested formal reviews. Routine work instead gets one code review before merge. The reviewer is an independent context that did not author the plan; if the author's session must review, do a separate cold pass reading the subtasks before the deeper notes.

**Question:** can a coordinator and developers holding these [subtasks](../references/planning.md#subtasks) build the issue correctly without inventing architecture, and does the planned result deserve to exist in that form? This is a Definition of Ready check. Review a batch together where feasible, with one verdict per issue. A previous conversation calling a plan ready proves nothing: try to falsify readiness and cite the exact file, symbol or missing entry.

**Verdicts**

- **READY:** no unresolved Critical or High finding; a first subtask or wave can start now or after named predecessor postconditions (`READY (dependency-gated)`); each parallel wave is safe. Ready is not selection.
- **READY WITH LIMITS:** a real, bounded execution or acceptance limitation remains, with an executable fallback. Never for an uncertain permission, contract, transaction or indispensable verification.
- **BLOCKED BY PLANNING:** a Critical or High defect remains with the tech lead. Do not select the affected scope.
- **UNVERIFIED:** the target, HEAD or indispensable source could not be inspected.
- **NOT AUTHORIZED:** scope, branch, permissions or baseline forbid execution regardless of quality.

**What to check.** Classify every substantive finding; record unreviewed areas as NOT REVIEWED.

1. **Authority and baseline.** Actual repository, branch, HEAD, active work, selection and permissions. Absent, unbaselined, contradictory or stale requirements for behavior this issue would build are High. A subtask summary is not the requirement set.
2. **Source truth.** Open high-impact symbols, callers, exports and representative tests at the verified HEAD. A path existing is not enough.
3. **Necessity and decisions.** Does the mechanism map say what disappears? Does each kept abstraction earn its place, and each fact have one owner? Is the conventional path used? Are the consequential semantics (input, output, state, authorization, failure, retry, idempotency, migration, compatibility, transaction, rollback, replay) decided?
4. **Subtask simulation.** Read each subtask with only its stated contracts. Can the developer find the whole mechanism, see what must disappear and know its boundaries, shared-resource owners and stop conditions? A subtask that splits one mechanism by file or leaves a consequential algorithm unstated is High.
5. **First start.** Can the coordinator launch an eligible subtask or wave from the issue record without another architecture survey?
6. **Dependencies and concurrency.** Edges are real source predecessors, acceptance dependencies or named collisions. Parallel subtasks are independent mechanisms with disjoint shared resources. Challenge needless serial edges as well as false parallelism.
7. **Verification.** Every construction subtask runs `pnpm check:structure`. Behavioral verification has an owner and a point; missing indispensable acceptance, unsafe intermediate exposure or an unowned obligation is material.
8. **Cost and closure.** Compare the number of issues, subtasks and documents with the actual outcome and challenge ceremony that adds no confidence. Confirm the Definition of Done, the Git target, the documentation updates and that no successor starts automatically.
9. **Presentation.** Contradictory or hidden normative text, an append-only correction layer, obsolete instructions presented as current, an architecture choice disguised as a subtask or size that prevents reliable review is a finding by its consequence. Scale signals live in [planning](../references/planning.md#issue-record-files-and-scale).

**Record**, in the review reply or the issue's existing review notes:

```text
Target: issue ID / repository / candidate SHA / baseline / date
Authority: selection and permissions, separate from readiness
Inspected: source symbols and tests; uninspected indispensable surface; limits
Checks 1–9: PASS / FAIL / UNVERIFIED / NOT REVIEWED + one evidence line each
Subtasks: ID / mechanism / shared resources owned / depends on / verification owner / parallel status
Findings: ID / severity / scope / evidence / consequence / correction or deferral
Verdict and first start: branch check plus first eligible subtask or wave
Not run by the reviewer: verification cited but not executed
```

**Correction.** Record the initial verdict and the complete finding set before editing. Fix every Critical and High finding in its owning section, in place. Re-review by impact and verify each fix in the text, not on the author's word. A decision found missing during implementation goes back to the tech lead for that scope; it is not a reason for a new process.

## Review identity and evidence reuse

- **Independence.** A formal reviewer is not the author and has independent context, source access and the review procedure. A short consultation is not a formal review.
- **Binding.** Bind the verdict to the full candidate SHA, baseline, branch, scope, role, date, evidence, findings and limits. An authorized reviewer or the integrator records it unchanged before any decision relies on it. Owner approval is separate.
- **Re-review.** On a changed candidate, re-review only the affected scope and keep valid evidence outside it. Prefer the original reviewer if still independent; give them both revisions, the diff and the prior findings. Use a fresh reviewer when anchoring, missing expertise or a material scope change warrants it.
