# Coordination | dispatch, integrate and join one commissioned Change

**Owns:** how a coordinator builds a commissioned Change: dispatching independent mechanisms, concurrent-write custody, integrating results, running the structure gate at checkpoints and joins, and closing the Change. [Work authority](../rules/work-authority.md) owns commission, permissions and stop conditions; [Git lifecycle](../rules/git-lifecycle.md) owns branches, locks and joins; [verification](../rules/verification.md) owns proof; [review policy](../rules/review-policy.md) owns severity; the [task card](task-execution-standard.md) owns what a worker receives and returns. This procedure does not select work or grant live-resource permission.

## Named multi-Change dispatch

**Build independent mechanisms in parallel by default.** Dispatch every ready card whose mechanism and shared resources are independent of the running ones, within the client's limit and machine capacity, and leave broad checks to the end ([verification](../rules/verification.md#construction-integration-and-qualification)). Put critical-path source first; a pending check or review never holds up the next independent card. Refill slots as cards finish. If safe parallel work stays serial, name the concrete resource, ownership, prerequisite or cost reason.

**Never split one mechanism across workers by file.** If two cards turn out to touch the same mechanism, run them as one card or in sequence and tell the planner.

One session may coordinate a named batch of several Changes, keeping separate card queues, worktrees, receipts and closure for each. Prefer this flat topology: the coordinator dispatches workers directly. A separate coordinator per Change is justified only for substantial independent scope or context isolation. **No nested swarms:** a worker never spawns workers, and no coordinator dispatches a whole other Change as a child. Each commissioned Change still has one accountable coordinator, its own branch and worktree.

When several cards need the same unsettled _factual_ answer (current paths, command syntax, a baseline failure), establish it once with a focused read or one bounded factual worker, and pass each affected worker only the finding and its revision. Material contract or architecture questions go back to the planner.

When a repeated pattern is new and getting it wrong would mean redoing many cards, run one representative card first while unrelated cards proceed. Compare its actual diff with the card, correct a shared misunderstanding once, then dispatch the rest.

## Mandatory Change branch policy

Before edits, follow the [Git lifecycle](../rules/git-lifecycle.md#mandatory-change-branch-policy) for the exact target, worktree, pre-edit checks and locked join. The coordinator owns staging, commits and the join.

## Dispatcher contract

Read `CHANGE.md`, the TASKS index, the branch and worktree, and the first ready card. Return a packet that is incoherent, unsafe or forces architectural invention, naming the exact gap; a count or size signal alone is not a reason to return it. Do not repeat the planner's investigation.

The coordinator edits directly only for a mechanical, locally understood change that is cheaper than delegation, and records why; one file can still hold substantive authorization or transaction work. A client without native subagents runs the same cards directly and says so. Model choice belongs to the client's policy: [Cursor](../../.cursor/MODEL-POLICY.md), [Claude Code](../../.claude/MODEL-POLICY.md).

Delegate a deterministic chore (status and ref summaries, occurrence or link collection, decided documentation edits, test counts) to the client's utility route when noisy output would crowd the coordinator. No worker for a two-command task, and no architectural, security or transaction decision in a chore.

## Concurrent-write custody

- Each card owns its mechanism. Each shared resource named on the cards (migrations, lockfile, package exports, generated outputs, workflow and Game Authority files, fixtures, ports, databases, cluster resources) has exactly one owning card at a time; serialize everything else that touches it.
- Use separate worktrees, or demonstrably disjoint work in one checkout with no shared test output, build output or Git index. Workers in a shared checkout never stage or commit.
- Never parallelize an atomic mutation or conflicting migration or lockfile work to reach a target.
- If ownership or staged state becomes uncertain, stop new writes and recover the exact state first.

## Integrating results

For each receipt:

1. Read the **resulting mechanism**, not the summary: the diff plus the unchanged code needed to understand it. Check that what the card said would disappear did, that removals are listed and justified, that nothing crossed into another mechanism, and that kept machinery has a stated reason.
2. Compare tests and negatives with the card. An unrun check is NOT RUN. An expected failure from declared unfinished downstream work is a recorded limitation, not a new defect.
3. For documentation, inspect the changed headings and the semantic negative; a label or added paragraph is not the decided transformation.
4. Correct unjustified accumulation before dependent construction continues. Give a bounded correction to the same worker when useful; no full replay, review swarm or model upgrade.
5. If a worker was interrupted, take exclusive custody, inspect its committed and partial output, keep usable work and reassign only what remains.

## Gate at checkpoints and joins

- **Checkpoint** (after about five dispatches, a risky integration or an ownership transition): run `pnpm check:structure` on the combined tree and the tests that boundary owns. Commit the coherent milestone, not one commit per worker. Then continue the remaining authorized cards without another approval.
- **Join:** under the target lock, the join runs `pnpm check:structure --target <ref>` with the target's own quality controls. A product Change that edits quality controls is refused; only an explicitly authorized tooling or harness Change uses `--allow-control-change`, and the custodian records that in the join receipt. After inherited debt is fixed, run `pnpm check:structure --prune` so the baseline only shrinks. The [Git lifecycle](../rules/git-lifecycle.md#change-level-closure-and-design-integration) owns the join steps.
- Run broader suites only at the boundary that owns them; reuse trustworthy unchanged evidence; do not add builds, typechecks or tests the packet left to a later boundary.

## Closing the Change

When the Change's own gate passes, archive the packet in the same commission, transfer outstanding Design-level obligations to the Design without marking them passed, reconcile the catalog and inbound links, and join the recorded target under the [Git lifecycle](../rules/git-lifecycle.md#change-level-closure-and-design-integration). A constituent Change joins its Design implementation branch, never main. Before starting, check the target (`git ls-tree -r --name-only <target> work/changes/`) so an archived Change is not rerun. If indispensable Change-level proof is pending, record IMPLEMENTED — ACCEPTANCE PENDING, keep the worktree and do not join. When a join releases a downstream dependency, prioritize it. Retire the clean integrated worktree afterwards. No automatic next Change.

Never claim Done from a structural check, a worker completion or a commit count. Existing guards detect structural defects, not semantic correctness.

## Batch receipt

```text
Change / target / starting HEAD / committed SHA
Cards: completed; failed or NOT RUN with reason
Removed: mechanisms, state and tests removed across the Change
Gate: pnpm check:structure result at checkpoint/join; control change authorized? yes/no
Proof: commands, results, negatives, or NOT RUN; evidence tier
Disposition: Done + archived | IMPLEMENTED — ACCEPTANCE PENDING | blocker
Resources/Git: uncommitted paths, worktree, final target SHA if joined
Next: exact acceptance, planner or permission condition
Usage: measured cost and time, or unknown
```

Write a [session entry](../../work/sessions/README.md) only when recovery needs it.
