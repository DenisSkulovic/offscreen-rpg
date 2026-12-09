# Bounded implementation coordination | integration batches, truthful closure, economical Git

**Purpose:** implement one commissioned, predesigned Change with minimum parent context and safe ownership. [Work authority](../rules/work-authority.md) owns permissions; [Git lifecycle](../rules/git-lifecycle.md) owns integration; [review policy](../rules/review-policy.md) owns severity; [verification](../rules/verification.md) owns proof. [Submission standard](planning-artifact-quality.md) owns scale: one preferred outcome, normally 5–10 minutes of active implementation and 1–5 tasks. Seven actual assignments is a strong default. This procedure does not select work or grant live-resource permission. When the owner commissions a named batch, each Change keeps its own accountable coordinator responsibility, branch and worktree. One session may hold several such responsibilities under the batch-dispatch rule below. Eligible Changes proceed without a fresh owner confirmation at each task or routine checkpoint. A blocked sibling is not this parent's stop condition.

## Dependency readiness is not a planner blocker

Apply [work authority](../rules/work-authority.md#dependency-readiness-is-not-a-planner-blocker). Before dispatch verify exact prerequisite receipts and source postconditions; send material contradiction back to the planner. A specified future test harness does not have to exist already.

## Named multi-Change dispatch

**Build in parallel by default** (owner direction 2026-12-08): the work is planned precisely so that it can be generated quickly. Dispatch every independently ready task at once, within the client's limit and machine capacity, and leave tests and checks to the end under [staged verification](../rules/verification.md#what-to-build-and-check-first-owner-direction-2026-12-08). The coordinator actively identifies and refills safe independent work slots across source, test authorship, verification and review; do not sit idle waiting for unrelated tasks, checks, receipts or reviews. Put critical-path source first; a check or review never holds up the next independent source task. When safe parallel work exists but remains serial, identify the concrete resource, ownership, prerequisite or cost constraint in the ordinary handoff, not a new report. Preserve client limits and avoid worker swarms. A single session may supervise a named batch and act as the coordinator of several Changes, retaining separate T-ID queues, worktrees, receipts and acceptance/closure responsibilities. Prefer this flat topology for small or related Changes: dispatch bounded task workers directly, not a full autonomous coordinator per Change plus its own workers. A separate Change coordinator/session is useful for genuinely substantial independent scope or context isolation; justify the extra layer before dispatch, preserve the same ownership rules and use the active client policy. A worker does not spawn workers. No new program folder or approval gate.

Before dispatch, reuse the current group register and planner source maps. Check actual refs, custody, prerequisites and assigned proof. If two or more tasks need the same unsettled *factual* execution-time question (e.g. current source paths, existing transfer headings, command syntax or baseline check failures), establish it once by a focused command/read or one bounded factual worker. Pass only the relevant finding, path/symbol, SHA or observed revision and any uncertainty to each affected worker; recheck only when relevant source changes. Do not survey the repository, repeat settled planning, or broadcast the whole preflight. Independent local facts and ordinary debugging stay with the task worker. Material contract or architecture decisions go back to the planner. No shared investigation ritual if no duplicated question exists.

When a repeated pattern is new and getting it wrong would mean redoing many tasks, check one representative task first while unrelated tasks proceed. Compare its actual diff and required proof to the assigned positive/negative postconditions, not its completion message. Correct a common misunderstanding once before dispatching more similar work; unrelated eligible work may continue under its own safe schedule. Refill available slots as accepted tasks finish, within client limits. A pilot is ordinary implementation, not throwaway work or another owner gate. For a small sequential assignment, skip this extra scheduling machinery.

## Mandatory Change branch policy

Before edits and dispatch, follow [Git lifecycle](../rules/git-lifecycle.md#integration-targets-and-branch-custody) for exact target/worktree, pre-edit checks, locked integration and retirement. Use its [mandatory branch procedure](../rules/git-lifecycle.md#mandatory-change-branch-policy). The coordinator owns the assigned join; children never stage or commit in shared checkouts.

## 0a. Budget-first implementation dispatcher contract (2026-11-21)

Read CHANGE.md, the TASKS dispatch index when present, the current branch and worktree, and the first ready T-ID's named anchors. Check [submission scale](planning-artifact-quality.md#4-submission-scale-and-measurement). Return a newly commissioned packet that is incoherent, unsafe or forces architectural invention, and name the exact gap. A count or size signal alone is not that return. Do not audit architecture, preload every source and contract file, enumerate callers or design tests from scratch. Consult the precise linked sections as needed.

**Default:** one implementation coordinator with a bounded pool of useful independent workers where the client supports them. For multiple substantive PATCH tasks, dispatch all ready disjoint work together. Keep assignments small and use the permitted model/agent for the actual work. A single worker is appropriate for a genuinely serial or small assignment, not a mandatory default for the whole batch. The coordinator edits directly only for a truly mechanical, locally understood change that is cheaper than delegation. One file can still contain substantive authorization, transaction or state work. Record a brief reason for a direct edit. No delegation ritual for routine Git, closure, pure VERIFY or a tiny single edit. A client without native subagents executes the same bounded task directly and says so. Model choice belongs to that client's execution policy. Cursor's policy is [.cursor/MODEL-POLICY.md](../../.cursor/MODEL-POLICY.md). Claude Code's policy is [.claude/MODEL-POLICY.md](../../.claude/MODEL-POLICY.md).

Within a Change and across the batch, run as many ready tasks as the dependency and ownership matrix shows to be disjoint (writes, read contracts, generated/build outputs, test fixtures, resources and Git index), up to the active client cap and actual machine capacity. A task waiting for a shared write, review or assigned check does not reserve a worker slot or stop independent tasks. The parent may sequence a narrow correction to the schedule with the planner when needed; no new architecture or scope. Use separate worktrees or demonstrably disjoint shared-checkout work; children never stage/commit in a shared checkout. Never parallelize an atomic mutation or conflicting generated migration/lockfile work merely to meet a target. Combining adjacent tiny tasks requires the same frozen contract, write ownership and assigned proof boundary. Count actual assignments. The seven-task default is a planning boundary, not a reason to hide scope in subcards.

Parent validates receipts/diffs, integrates dependency results, then selects next ready task. If a child is interrupted by a turn, time or usage limit, establish exclusive write/resource custody and inspect its actual committed and partial output before redispatch. Preserve usable work and assign only unresolved outcomes. If the card exceeded the worker's practical capacity, split its remaining work into bounded execution slices within the same commissioned scope, with explicit remaining coverage and proof ownership. Do not replay a whole card merely because its completion receipt is absent. Give a bounded correction to the existing worker when useful; do not launch an automatic full Change replay, general review swarm or duplicate investigation. If the correction still fails, localize the specific remaining gap and apply the genuine stop conditions. Child cannot spawn children. No alternate implementations, broad quality sweeps, model comparisons, excessive tuning or unapproved expensive-model escalation. Follow the active client’s model-budget policy. [Task format](task-execution-standard.md).

## 0. Dedicated Change commission owner shorthand

Apply [commission and permission](../rules/work-authority.md#selection-commission-and-permissions) and [completion and stops](../rules/work-authority.md#commission-completion-and-stops). Follow the assigned Change through its [integration checkpoint](#3-integration-checkpoint-do-this-once-per-batch-not-per-child), not just one child result.

### Finish-to-reference-branch responsibility

[Git lifecycle](../rules/git-lifecycle.md#change-level-closure-and-design-integration) owns the closure contract; explicitly selected pre-merge review must pass first.

### What is *not* a legitimate reason to linger or stop

[Work authority](../rules/work-authority.md#what-is-not-a-legitimate-reason-to-linger-or-stop) owns the distinction.

### Genuine early-stop conditions

[Work authority](../rules/work-authority.md#genuine-early-stop-conditions) owns the stop rule. Return the precise T-ID, source contradiction and smallest reproducer; no architecture invention or escalation.

## Diagnosis and end-state

One parent delivers a coherent source diff, focused proof and recoverable commit for one Change, or a truthful blocker. Acceptance and Done are distinct. Optimize total accepted outcome cost including rework, not child utilization or number of closed folders.

## 1. Declare a finite batch before dispatch

A batch is only an internal scheduling envelope within one Change, not another folder, selector or approval. Keep in chat: Change and T-IDs, HEAD, outcome, write and resource owners, allowed checks and stop conditions. Checkpoint after at most five dispatches or one risky join, then continue the remaining authorized tasks without another approval. Never expand into unrelated uncommissioned work.

### Context-isolation delegation

Delegate a bounded deterministic chore when noisy reads or repetitive edits would crowd the coordinator: Git status and ref summaries, exact occurrence or link collection, already decided documentation edits, test counts. Use the client's mechanical utility route when it has one. The active client adapter owns the utility worker and model choice. A client without that route does the chore directly. No worker for a trivial two-command operation. No ambiguous bug hunt, architectural, security or transaction decision, and no nested agents. Return concise facts and stop at a nonmechanical contradiction. This does not authorize additional independent task scope.

## 2. Cheap children; parent owns reconciliation

Give one T-ID, 2–5 real source or test anchors, exact mandatory contract sections, permitted write paths, the decided edit, the assigned checks or an explicit source-only gate, and the stop condition. Child verifies nearby source, implements, runs only assigned checks and returns:

```text
<ID> | PATCH/VERIFY/INVESTIGATE | PASS/FAIL/NOT-RUN | achieved outcome
Files: owned changed paths; worktree/commit or none; +/−/net, required growth and retention reasons
Proof: exact command/result/exit, source inspection, or NOT RUN; evidence tier
Negative: observed refusal, none assigned, or NOT RUN with reason
Docs: affected canonical owner or none
Blocker/next: precise missing condition or none
```

INVESTIGATE is only a precisely bounded factual assignment, not design. Six lines normally; details only for material failure/contradiction. Keep raw logs in terminal/evidence. Completion notification and return are one event; acknowledge decision, not repeat receipt. Shared-checkout children must not stage/commit; isolated child may commit locally only when needed for clean join. Parent owns staging, final receipt, documentation, acceptance handoff and closure. No full suite, ledger, archive or commit ceremony per child.

## 3. Integration checkpoint: do this once per batch, not per child

1. Inspect HEAD, status, relevant diff and receipts; identify unrelated changes/collisions. Stage exact owned paths only; inspect staged diff, whitespace and obvious secrets. No blind add -A, reset, clean, forced stash, amend or force-push.
2. Inspect the complete resulting affected code against [code craftsmanship](../rules/code-quality.md): meaningful responsibilities, trust-boundary validation, safe types, readable phases and invariant comments. Enforce [growth control](../rules/code-quality.md#structural-growth-review-make-code-debt-observable) at this checkpoint, independently measuring the combined owned delta and verifying each positive growth and retained old path against the planned direct replacement. Correct unjustified accumulation before further dependent construction or join; keep independent eligible work moving. Refresh binding instructions at the next safe checkpoint of already-running work. Run changed-file Prettier and eslint only when the gate assigns them or the files are expected to pass. Run assigned normal and diagnostic negative tests. Do not add a build, typecheck, lint or test the packet left to a later boundary. Broader suites run at their assigned qualification boundary; a main source checkpoint runs its proportionate indispensable merged-tree checks and applicable maintenance guards, not automatically the full final qualification suite. Do not run these after every child. Reuse trustworthy unchanged evidence. An unassigned or skipped check is NOT RUN. An expected failure from unfinished downstream work is a recorded limitation, not a new defect.
For documentation, inspect the actual changed headings/paragraphs and assigned semantic negatives before accepting the task or archiving the Change. A rewrite must achieve the packet's decided transformation, not simply add a maturity label or duplicate a paragraph. Keep valid unchanged material; no arbitrary line-count target. Compare known in-scope source/anchor defects against the assigned postconditions, not just the count of new link failures. Reuse a verified shared structural-check baseline while its relevant inputs remain unchanged; run the assigned Change-level and joint checks at their proper boundaries. A required semantic outcome that fails is not Done, even if structural checks pass. Correct only the affected text, preserve valid work and do not turn polish into a new gate.

3. Commit the coherent source milestone, not one commit per child. If remaining commissioned tasks are ready, continue. If indispensable Change-level proof is still pending, record IMPLEMENTED — ACCEPTANCE PENDING and keep the worktree. Do not join or archive. If the Change-level gate passed, archive this packet in the same commission even when design-level acceptance remains. When that join releases a downstream dependency, give its ready closure priority in the coordinator's schedule; independently eligible work may continue. Do not turn unrelated checks or explicitly downstream proof into additional join gates. Transfer outstanding obligations onto the Design first in accordance with the verification rule and do not mark them passed. Reconcile the catalog, inbound references and ledger, then commit that closure on the Change branch. If blocked, keep the work open, preserve safe work, and record the specific residual test, permission, or decision. Never claim Done from a structural proof alone.
4. Join under the [target lock](../rules/git-lifecycle.md#mandatory-change-branch-policy); when design acceptance is still pending, transfer its obligations to the Design first. Refresh the recorded target, check predecessor postconditions, merge without rewriting history, rerun the smallest affected checks, and verify the new target SHA. The join is complete only when the archived packet is on the target and the open packet is absent. Use a merge commit on a design implementation branch and squash on a standalone direct join. A constituent Change cannot name main. Before starting a constituent, look at that target (`git ls-tree -r --name-only <target> work/changes/`) so an already archived Change is not executed again. Main may still show the open packet. If the source changed after the accepted proof, rerun the affected proof before claiming acceptance.
5. Then retire the clean integrated worktree with `--leaf`. The Design custodian, not an individual constituent Change, integrates coherent source checkpoints and final closure into main under [Git lifecycle](../rules/git-lifecycle.md#change-level-closure-and-design-integration). Prioritize an eligible checkpoint that releases dependent construction; keep the receiving qualification open and active. New independent ambitions belong in a separately selected Change, not appended to this one.

## 4. Parent stop conditions and context budget

Checkpoint after five dispatches, risky join or ownership transition; these are internal continuation points. Stop at completion, heavy-acceptance handoff or genuine blocker for the affected assignment; continue other independently eligible commissioned work. Keep required heavy proof with its assigned acceptance owner and do not infer completion from an outstanding asynchronous worker. If context no longer establishes ownership/staged state, stop new writes and recover exact state. Never skip safety to hit the time target. No hidden cross-Change auto-next. Repository text cannot cap model runtime/UI or prove compliance.

## 5. Minimal batch receipt (parent, not children)

```text
Change / target / starting HEAD / committed SHA
Tasks: completed; failed/NOT-RUN + reason
Proof: assigned commands/cwd/results, source inspection, or NOT RUN; evidence tier
Disposition: Done+archive | IMPLEMENTED — ACCEPTANCE PENDING | open blocker
Docs/guards: owners and run/pass/fail/not-run
Resources/Git: ownership, uncommitted paths, worktree/branch, final target SHA if integrated
Next: exact acceptance or planner/permission condition; no auto-next
Usage: measured cost/time if known, otherwise unknown
```

One concise final receipt. Persist a small [session handoff](../../work/sessions/README.md) only when recovery genuinely needs it; no shadow status or private transcript. Parent/child task assignments remain within the [work taxonomy](../../work/WORK-TAXONOMY.md).

## 6. What can and cannot be automated

Existing guards detect structural defects, not semantic correctness or runtime success. Compare actual proof to accepted outcome; never infer Done from child completion or commit count, auto-archive unproven work, or defer required acceptance just to close a packet. Automate demonstrated mechanical gaps only via bounded tested work.
