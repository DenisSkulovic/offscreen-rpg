# Git lifecycle | branches, merges and the structure gate

**Owns:** integration targets, issue branches and linked worktrees, locked merges, the structure gate at merge, issue closure, epic integration to `main`, shared-record custody and recovery. **Does not own:** selection ([decision rights](decision-rights.md)), what must be verified ([verification](verification.md)), or placement and retention records ([repository structure](../project/PROJECT.md#places)).

The model is trunk-based development with short-lived branches. **`main` changes only through a pull request that the owner merges by hand on GitHub.** GitHub refuses direct pushes to it, from administrators too. An agent opens the pull request and stops there: it never merges one, enables auto-merge or changes the protection, by any tool, even when every check is green.

## Branches

- **`main` is the trunk.** Specifications and rules reach it like code, through a pull request; plans and design proposals are GitHub issues. A review stays bound to its exact revision; a change to reviewed content invalidates the affected evidence.
- **An epic lands on `main` issue by issue,** each through its own [pull request](pull-requests.md#splitting-larger-work), in the order of its plan. It has no branch of its own.
- **An epic branch is the exception,** for an epic whose steps cannot each leave `main` working. The owner agrees to it when selecting the epic, because its checkpoints are harder to review; the plan records that reason, the branch, base revision, scope and dependency schedule. It is named `implementation/<slug>` and created from the verified `main` revision that holds the approved design and plan. That epic's issues merge only into it. Existing epic branches keep their names.
- **Issue branches** are named `change/<id>-<slug>`, one per issue, never one per subtask. Tools read the issue ID from that prefix.
- **A batch branch,** `batch/<date>-<n>`, is thrown away after its [checks](#several-open-pull-requests), here and on GitHub.
- An initiative is not a branch.
- Preserve in-flight work. Do not force-push or delete a branch with unmerged or unpushed work before a verified migration. A merged, abandoned or superseded issue's branch is deleted at once ([lifetime](#worktree-and-branch-lifetime)).

## Issue branch procedure

1. **Identify the target.** Check the repository, the recorded target and HEAD, and inspect `git worktree list --porcelain`. An issue targets `main`, unless its epic has an epic branch.
2. **Create a linked worktree** from the latest verified target before editing: `git worktree add -b change/<id>-<slug> <sibling-directory> <target-branch>`, or reuse only the correctly assigned existing worktree. All writes, tests and commits for the issue happen there.
   - Never switch the primary checkout, take over another worktree or discard changes.
   - Developers working in a shared checkout do not stage or commit.
   - If direct work already began, preserve it and isolate later writes at a safe checkpoint.
3. **Check before the first edit or subtask.** In that worktree, `git branch --show-current` is the issue branch, `git status --porcelain` shows only your own work, and `git merge-base --is-ancestor <target-branch> HEAD` succeeds (when resuming, inspect the drift first). This is not permission or proof; never force-reset to satisfy it.
4. **Merge into the target.** The coordinator of the selected issue owns delivery up to the merge. An issue whose target is `main` goes through a [pull request](#pull-request-to-main), and the rest of this step does not apply. An issue of an epic with an epic branch merges into that branch under the lock, using one linked integration checkout of that branch:
   1. Concurrent merges to the same ref take one exclusive lock. Nothing enforces it for you, so run the whole merge as one locked command: `mkdir -p "$(git rev-parse --git-common-dir)/<lock folder>" && flock -w 1800 "$(git rev-parse --git-common-dir)/<lock folder>/<target with / replaced by _>.lock" bash -euc '<every merge command>'`. The [project page](../project/PROJECT.md#tracker) names the lock folder; every tool that merges uses the same one. Separate shell calls do not hold the lock. The push runs under the lock, so a second join waits for the first. The ChatGPT handoff helper takes the same lock. The lock covers the target index, the merge, and shared record or closure edits in that merge.
   2. Under the lock: refresh the target and record its tip, verify predecessor postconditions, reconcile safe drift and merge. The merge is an ordinary `--no-ff` merge.
   3. In the merged tree, verify the new SHA, [install and build](../project/PROJECT.md#commands), and then the [structure gate](#structure-gate-at-merge), the [document check](../project/PROJECT.md#commands), the [unit tests](../project/PROJECT.md#commands) of the units and of the root, and the [dependency rules](../project/PROJECT.md#commands): no CI runs on a push to an epic branch, so nothing else would. Coverage is compared on the epic's pull request to `main`.
   4. Push the merged commit to the epic branch, then release the lock. The `pre-push` hook runs the [quick checks](../project/PROJECT.md#commands) on it.
   5. A material semantic conflict, an ownership contradiction, a refused structure gate, a failed indispensable check, or requirements drift stops the merge. Requirements drift here means requirements for the issue that are missing, contradictory or materially stale, including changed behavior never baselined in its specifications.
   6. Update a shared epic plan from the target checkout under the lock, never from a stale branch copy. A conflict in that shared file aborts the merge; do not resolve it by hand from an old schedule.
   7. Never force-reset, force-push, overwrite another agent's work, switch the primary checkout, or remove a dirty or unmerged worktree.
5. **Retire the worktree and delete the branch as soon as it is merged.** A merged issue leaves no worktree and no local branch behind. For a pull request that is the first thing done once the owner has merged it: check `gh pr view <number> --json state,mergeCommit` when you resume or start other work, then `git fetch`. After a successful merge, verify the target SHA, confirm the issue is Done on the target (archived when it is a top-level item, inside its open epic when it is nested), and stop only resources you own. Confirm the target contains the issue: `git merge-base --is-ancestor <issue-branch> <target>` succeeds. Then run `git worktree remove <path>`, which refuses a dirty tree, and `git branch -D <issue-branch>` (the check above is the proof). GitHub deletes the remote branch of a merged pull request; delete any other pushed branch yourself unless the owner asked to keep it. Epic-level acceptance that the epic allows to remain pending does not keep the worktree; indispensable issue-level acceptance does. Do not build cleanup automation that guesses ownership.

## Pull request to main

1. **Prepare the branch.** The issue is reviewed, reconciled and marked Done on the branch ([closing](#closing-an-issue)). Refresh it from `origin/main`: rebase before the first push; after it, merge `origin/main` into the branch, because a pushed branch is never force-pushed.
2. **Push the branch** (`git push -u origin <issue-branch>`), the first time after the [checks of a first push](verification.md#check-cadence-when-a-check-is-assigned). The hook runs the [quick checks](../project/PROJECT.md#commands); CI runs the rest on the pull request. For an authorized change of a quality control, see the [structure gate](#structure-gate-at-merge).
3. **Open the pull request as a draft** (`gh pr create --draft --base main --body-file <file>`), one per issue, so that GitHub refuses to merge it before it is handed over; one that needs an unmerged pull request is a [draft on that branch](pull-requests.md#order-and-number-waiting). The [pull request rule](pull-requests.md) owns its kind, its size and its [description](pull-requests.md#the-description), written from the [template](../../.github/pull_request_template.md). Check its [size](pull-requests.md#size) before you open it.
4. **Bring CI to green, then hand over.** Fix a red job on the same branch. Do not idle while CI runs: continue with other selected work and come back to it. When it is green, and the [batch](#several-open-pull-requests) with it, and its review is done, mark it ready (`gh pr ready <number>`) and give the owner the link.
5. **The owner merges with a merge commit,** the only way that GitHub offers here. The pull request's title is its subject, so the title has the form of a [commit subject](git-commits.md#format). A squash would give the same changes a new commit that Git does not know in the branches built on this one, and each of them would conflict with its own content. A change of a [quality control](#structure-gate-at-merge) has the line `Quality-controls: declared` in its description and in the message of the commit that makes it.
6. **Several open pull requests** are [tested together](#several-open-pull-requests). [How many wait, and in what order](pull-requests.md#order-and-number-waiting), is the pull request rule's. When one lands and another that is ready conflicts with it, its agent merges `origin/main` into that branch. In a chain only [the first](pull-requests.md#order-and-number-waiting) is brought up to date.
7. **After the merge,** retire the worktree and branch, and bring the primary checkout up to date with `git pull --ff-only` when it is clean. When CI on `main` is red, [that comes first](#when-main-is-red).

### Several open pull requests

CI tests each pull request with the `main` of that moment, not with the others that wait. Two that are green alone can break `main` together: one adds a field that the other's test lacks, or both take the same requirement number. So **what is handed over together is tested together**, once for the whole batch:

1. In a worktree of its own, make the branch `batch/<date>-<n>` from `origin/main` and merge into it every open pull request that is ready or about to be. During a session, about once an hour, take the drafts of the chains too, so that a clash shows before their turn comes. Of two that conflict, the later one is left out: it waits until the first has landed and takes in `main`.
2. [Install](../project/PROJECT.md#commands) and push the branch. The hook checks types and lint of the whole. Then start the three workflows that also run on `main`: `for w in code docs structure; do gh workflow run $w.yml --ref <branch>; done`. They run every suite. Do this while the pull requests' own CI runs, so that nobody waits longer.
3. When all are green, hand over exactly these pull requests together, and say so. The owner merges independent ones in any order.
4. Delete the batch branch, also on GitHub, and its worktree. Nobody merges it; it only answers whether its parts fit.

Make a new batch when its set changes: a pull request in it gets a commit, is left out or joins, or something else lands on `main`. A single pull request needs one only when `main` has moved since its CI ran.

### When main is red

**A red `main` is an emergency:** every branch that starts from it, and every CI run after it, tells less.

1. Tell the owner at once and ask them to merge nothing but the repair. Hand over nothing else until `main` is green.
2. Repair the cause on a branch of its own. When it is not clear within 15 minutes, open a pull request that reverts the merge instead (`git revert -m 1 <merge commit>`), and repair without hurry. A merge with a migration is never reverted: it is [repaired forward](../project/PROJECT.md#what-to-load).
3. A test that failed by chance is a red `main` too: it is repaired, not run again until it passes.
4. When it is green, say what let it through, and close that hole when it can come back.

## Worktree and branch lifetime

A worktree and its branch exist for one issue and end with it. Accumulated worktrees hide live work, hold stale dirty files and cost disk and attention.

- **The close is not complete until both are gone.** Report the removed worktree path and deleted branch in the closure record. A coordinator that closes an issue and leaves either has not closed it.
- **The only reasons to keep one** are indispensable acceptance still pending (**In verification**), an open pull request, an epic branch with open issues, and uncommitted work the owner has not yet disposed of. Each kept worktree is named with its reason and owner in the issue or epic record. "Might need it later" is not a reason: Git history and the pushed branch keep the work.
- **Abandoned, superseded or cancelled work is retired the same way.** Record the last SHA in the issue, then remove the worktree and branch. Do not park work in a worktree.
- **No new worktree while an earlier one for the same issue is unretired.** Reuse the assigned one or retire it first.
- **Check at every start and every handoff.** `git worktree list` shows only the primary checkout, the worktrees of selected issues in progress, and any named exceptions. Anything else is reported to the owner at that moment, not left for a later sweep.
- **Dirty and unpushed work is never deleted silently.** An agent does not remove a dirty or unpushed worktree on its own (rule 4.6); it reports the path, the SHA and the contents to the owner, who decides. The owner may order a bulk deletion by age.
- **Do not merge rule commits into old worktrees** (see rule migrations); retire them instead.

For an issue inside an initiative, the integrator reconciles the status in the README and the technical specification with the issue of the initiative at the same merge when the merge materially changes the big picture. Re-estimate progress only when milestones, risk or priorities actually changed.

## Structure gate at merge

Every merge judges the candidate against the target. The owner-controlled quality controls, and what the gate blocks, are listed beside its [command](../project/PROJECT.md#commands).

In the candidate worktree with dependencies installed from its lockfile, for an epic branch under the merge lock; for `main`, CI does step 1 on the pull request:

1. Run the **target's** copy of the gate, never the candidate's command, so a candidate cannot weaken the check that judges it:
   `git show <target>:<gate script> | node --input-type=module - --target <target>`; the script is beside the [gate's command](../project/PROJECT.md#commands)
2. **A product issue that changes a quality control is refused.** Fix the code, not the controls. Do not bypass the gate or edit the controls in the integration checkout to make it pass.
3. **A selected tooling or harness issue** whose selection covers the controls adds `--allow-control-change <reviewed revision>`. The integrator takes that revision from the issue's selection and its review record, never from commit text. Authority comes from that verified identity; what may change is bound by content: the controls in the tree being merged must equal those at the reviewed revision, and the allowances may only be smaller. Ancestry is not required, so this works after a rebase. If the target moved after review and the merged tree needs different control content, that is a new revision to review. The integrator records the revision in the merge's verification record. The commit that changes the control carries the trailer `Quality-controls: declared`, so CI passes the control change on as declared, not as verified authorization, and the pull request names the reviewed revision for the owner. While the gate is not yet on the target, the first tooling issue runs the reviewed revision's copy under the same rule.

**Prevention and detection are different.**

- **Enforcing:** GitHub's protection of `main` (a pull request, no force-push, no deletion, administrators included) and the owner's merge.
- **Before the pull request:** every push runs the [quick checks](../project/PROJECT.md#commands) in the `pre-push` hook. It can be bypassed with `--no-verify`; never do that.
- **On the pull request:** CI judges the change as merged with `main`, by [its list of jobs](../project/PROJECT.md#commands), with the base revision's copy of the structure gate. GitHub shows a red check but does not refuse the merge for it, so the agent does not hand over a red pull request. A `Quality-controls: declared` commit trailer is only the author's claim: CI passes it on as a diagnostic and states that it is not verified authorization.
- **After the merge:** CI runs every job again on `main`.

## Shared records

- **Owned current state:** the issue, its epic and the pull request hold the exact standing, selection, dependencies, verification records and results. Developers edit only their assigned mechanism; the coordinator updates the epic's text when a part lands. No shadow registry, and no permission inferred from a summary.
- **Status:** the [status section of the README](../project/PROJECT.md#places) changes in the same pull request that changes what is demonstrated. Make narrow edits against the current committed target, not broad snapshots from parallel branches. Do not close an issue while its affected specifications, required routes or indispensable evidence remain materially stale.
- **Shared writes:** a real mutable authority or a required navigation change stays guarded and serialized. Migration journal, snapshot and workspace lockfile ownership stay exclusive across affected merges. Do not add shared paths to unrelated work as incidental bookkeeping. Preserve dirty unrelated files.

Existing compatible assignments keep their approved contracts. Revalidate affected rules at new assignments and merges; do not merge rule commits into old worktrees or bypass a frozen helper's semantic guard.

## Closing an issue

**On the issue branch,** complete the required reconciliation before merging, and let the pull request close the issue (`Closes #<number>`); reconcile references and transferred epic obligations. Honor any explicitly requested pre-merge review. After the merge, check that the issue is closed and its line in the epic is checked, stop only resources you own, retire the clean merged worktree, delete its branch ([lifetime](#worktree-and-branch-lifetime)) and return a factual verification record.

**Source completion.** The coordinator commits and reports the exact SHA, paths, tests, known failures, remaining acceptance and resource state.

- If indispensable issue-level acceptance is pending or failed, stop at **In verification**, keep the worktree and do not merge.
- An epic may allow its issues to merge after their own gate while epic-level acceptance is still pending. That merge is not runtime certification, live activation or a waiver of joint verification. Record the remaining epic obligations in the epic plan without marking them passed; then verify that the issue is closed and retire the clean worktree.
- With an epic branch, a pull request into it closes no issue by itself: close the issue by hand when it lands there, so that it is not started again.
- The exact source, merge, tests and unresolved epic obligations stay recorded in the epic plan, and with an epic branch are reconciled on `main` at an authorized checkpoint. The test lead and owner certify joint verification. Standalone issues close on their own when their required verification passes.

## Epic integration to main

This section applies to an epic that has an [epic branch](#branches). The integrator owns frequent coherent [main checkpoints](verification.md#main-checkpoints-and-dependent-release), and final integration and closure after required acceptance. An epic's issues still merge only into the epic branch; a checkpoint neither closes the epic nor archives unpassed qualification. A checkpoint may hold several issues, which its description lists. Keep it to the [size](pull-requests.md#size) of a pull request by making checkpoints often; the owner agrees to a larger one beforehand.

1. **Authority.** The owner may authorize an exact checkpoint or a bounded checkpoint schedule within the epic's selection; the integrator then prepares eligible checkpoints promptly. The owner's merge of the pull request is the approval of each one.
2. **Mechanics.** An ordinary Git merge in an isolated candidate worktree based on current `main`, on a branch `change/<epic>-checkpoint-<n>`, with the exact source SHA, conflict and custody checks, the [structure gate](#structure-gate-at-merge), the assigned merged-tree evidence and a [pull request to `main`](#pull-request-to-main).
3. **Reconciliation.** Reconcile shared records against current `main`, record released and held dependents, and keep incomplete qualification out of the checkpoint unless specifically authorized and compatible with the trunk gate. If `main` moves, refresh, reconcile and revalidate affected evidence; never force or overwrite.
4. **Preservation.** Keep the epic branch, open qualification issues and their worktrees. Refresh active branches only by ordinary merges at safe ownership points; never rebase or overwrite their dirty work. Do not switch or mutate the owner's primary checkout when another writer owns it; synchronize clean checkouts only by safe fast-forward, and report actual `main` and source SHAs.
5. Final epic closure needs passed acceptance; never present a pending-verification checkpoint as closure. A checkpoint integrates already authorized source; it is not a way around review, checks or branch protection.

Before requesting owner acceptance or an explicitly requested integration approval, deliver the [decision briefing](../references/decision-briefing.md) with the actual diff, paths, source and target SHAs, verification and remaining gates. Distinguish source acceptance from full system acceptance. For a routine change the pull request's description is enough; it needs no separate briefing.

## Parallel work and recovery

**Parallel work.** Before splitting an epic, map its issue dependency graph. Prefer independently useful issues built around independent mechanisms. Serialize only for a real source dependency, a safety boundary or a shared write; an ownership collision is not a directional dependency. Never split an atomic transaction, authority, migration or safety boundary to create parallelism. The text of an epic is its plan ([planning](../references/planning.md)). See [coordination](../references/coordination.md#parallel-dispatch).

**Safe work in shared folders** (the owner's own rule).

- Never stash to compare with another state: `git stash` and `pop` can lose what was staged. Use `git show`, `git diff` or a scratch worktree.
- Format only the files you edited, never a folder.
- Before a command that changes something, check that the folder is the one you mean, and do not chain it behind a step that may fail to get there.
- Stop only the processes you started ([resources](decision-rights.md#resource-authority-and-live-operations)), and remove your own scratch files when the work ends.

**Commits and hooks.** Inspect status before broad editing and before committing; do not push silently when the handoff is unclear. [Commit policy](git-commits.md) owns commit messages. The [hook command](../project/PROJECT.md#commands) installs the [local hooks](git-commits.md#enforcement-and-its-limits); check first that no custom hooks path is set, because it is replaced.

**Rule migrations.** A coherent change to these rules is one governing set: freeze the prior revision and the complete delta, reconcile affected drift and publish under existing integration custody. Never activate a partial rule set. On regression, stop new affected selections and either restore the whole prior meaning or correct it in a new forward commit. No reset or force-push. Do not merge new rules into every old worktree. Compatible frozen assignments keep their contracts until their next safe checkpoint; a new assignment or changed governing revision reloads one coherent rule set.
