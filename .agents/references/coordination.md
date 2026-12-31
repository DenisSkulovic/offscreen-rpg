# Coordination | running a selected issue with delegated subtasks

**Owns:** how a coordinator builds a selected issue or batch: dispatching independent subtasks, concurrent-write custody, integrating results, the gate at checkpoints and merges, and closing the issue. **Does not own:** selection, permissions and stop conditions ([decision rights](../rules/decision-rights.md)), branches, locks and merges ([Git lifecycle](../rules/git-lifecycle.md)), what is verified ([verification](../rules/verification.md)), or what a developer receives and returns ([planning](planning.md#subtasks)).

This procedure does not select work or grant live-resource permission.

## Parallel dispatch

**Build independent mechanisms in parallel by default.** Dispatch every Ready subtask whose mechanism and shared resources are independent of the running ones, within the client's limit and machine capacity, and leave broad checks to the end. Put critical-path source first; a pending check or review never holds up the next independent subtask. Refill slots as subtasks finish. If safe parallel work stays serial, name the concrete reason.

**Never split one mechanism across developers by file.** If two subtasks turn out to touch the same mechanism, run them as one or in sequence and tell the tech lead.

One session may coordinate a named batch of several issues, keeping separate subtask queues, worktrees, verification records and closure for each. Prefer this flat topology: the coordinator dispatches developers directly. **No nested delegation:** a developer never spawns developers, and no agent coordinates an issue for another coordinator. An issue that is one pull request may go to one developer whole when it is one goal of the [size a helper gets](#before-dispatch). How a session of several issues is prepared, kept busy and judged is in [delivery](delivery.md).

When several subtasks need the same unsettled factual answer (current paths, command syntax, a baseline failure), establish it once and pass each affected developer only the finding and its revision. Material contract or architecture questions go back to the tech lead. When a repeated pattern is new and getting it wrong would mean redoing many subtasks, run one representative subtask first while unrelated ones proceed, correct a shared misunderstanding once, then dispatch the rest.

## Before dispatch

Follow the [issue branch procedure](../rules/git-lifecycle.md#issue-branch-procedure) for the target, worktree, pre-edit checks and locked merge; the coordinator owns staging, commits and the merge. Read the issue, its list of subtasks, the branch and worktree, and the first Ready subtask. Return a plan that is incoherent, unsafe or forces architectural invention, naming the exact gap; a size signal alone is not a reason. Do not repeat the tech lead's investigation.

The coordinator edits directly only for a mechanical, locally understood change cheaper than delegation, and records why. A client without native subagents runs the same subtasks directly and says so. Model choice belongs to the client's policy: [Cursor](../../.cursor/MODEL-POLICY.md), [Claude Code](../../.claude/MODEL-POLICY.md). A helper gets one goal that takes it about 10 to 20 minutes; a longer one is split, so that a wrong turn costs little (the owner's own rule). Delegate a deterministic chore (status and ref summaries, link collection, decided documentation edits, test counts) to the client's utility route when its output would crowd the coordinator; never an architectural, security or transaction decision.

## Concurrent-write custody

- Each subtask owns its mechanism. Each shared resource named in the subtasks has exactly one owning subtask at a time; serialize everything else that touches it.
- Use separate worktrees, or demonstrably disjoint work in one checkout with no shared test output, build output or Git index. Developers in a shared checkout never stage or commit.
- Never parallelize an atomic mutation, conflicting migration or lockfile work.
- Parallel issues must not take the same requirement number: each developer's brief gives the numbers it may use. Only one open pull request at a time holds a migration.
- **Commit a developer's result on its branch before you do anything else with it,** and only when the developer has stopped. Splitting, moving or correcting starts from that commit.
- If ownership or staged state becomes uncertain, stop new writes and recover the exact state first.

## Integrating results

For each subtask verification record:

1. Read the **resulting mechanism**, not the summary: the diff plus the unchanged code needed to understand it. Check that what the subtask said would disappear did, that removals are listed and justified, that nothing crossed into another mechanism, and that kept machinery has a stated reason.
2. Compare tests and negatives with the subtask. Return a record that lacks the failing run of a new or changed specification test ([test-driven development](../rules/test-driven-development.md#evidence)); never accept it this once. An unrun check is NOT RUN. An expected failure from declared unfinished downstream work is a recorded limitation, not a new defect.
3. For documentation, inspect the changed headings and check the old meaning is gone; a label or appended paragraph is not the decided change.
4. Correct unjustified accumulation before dependent construction continues. Give a bounded correction to the same developer when useful.
5. If a developer was interrupted, take exclusive custody, inspect its committed and partial output, keep usable work and reassign only what remains.

## Gate at checkpoints and merges

- **Checkpoint** (after about five subtasks, a risky integration or an ownership transition): run the [structure gate](../project/PROJECT.md#commands) on the combined tree and the tests that point owns. Commit the coherent milestone, not one commit per developer. Give the owner the [checkpoint report](checkpoint-report.md), then continue without another approval.
- **Merge:** before the pull request to `main`, or under the lock of an epic branch, the integrator runs the target's copy of the gate ([structure gate at merge](../rules/git-lifecycle.md#structure-gate-at-merge)).
- Run broader suites only at the point that owns them; reuse trustworthy unchanged evidence.

## Closing the issue

When the issue's own gate passes, transfer outstanding epic obligations to the epic plan without marking them passed, reconcile inbound links, and merge into the recorded target under [closing an issue](../rules/git-lifecycle.md#closing-an-issue). That target is `main`, through a [pull request](../rules/pull-requests.md), unless the epic has an epic branch. Before starting, check that the issue is still open. If indispensable issue-level verification is pending, record **In verification**, keep the worktree and do not merge. When a merge releases a dependent, prioritize it. Retire the clean merged worktree afterwards. The next issue starts by itself only when the owner chose it for this [work session](delivery.md#before-the-session).

Never claim Done from a structural check, a developer's completion or a commit count. Guards detect structural defects, not semantic correctness.

## Issue verification record

```text
Issue / target / starting HEAD / committed SHA
Subtasks: completed; failed or NOT RUN with reason
Removed: mechanisms, state and tests removed across the issue
Gate: check:structure result at checkpoint; target-copy gate at merge; authorized control revision or none
Verification: commands, results, negatives, or NOT RUN; test level
State: Done | In verification; Blocked flag: by what, owned by whom
Resources/Git: uncommitted paths, worktree, final target SHA if merged
Next: exact acceptance, planning or permission condition
Usage: measured cost and time, or unknown
```

Leave a [hand-over comment](../rules/github-issues.md#handing-over-unfinished-work) when work stops unfinished.
