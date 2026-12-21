# Git lifecycle | branches, merges and the structure gate

**Owns:** integration targets, issue branches and linked worktrees, locked merges, the structure gate at merge, issue closure, epic integration to `main`, shared-record custody and recovery. **Does not own:** selection ([decision rights](decision-rights.md)), what must be verified ([verification](verification.md)), or placement and retention records ([repository structure](../../REPOSITORY-STRUCTURE.md)).

The model is trunk-based development with short-lived branches.

## Branches

- **`main` is the trunk.** Design proposals, reviews and issue records are normally prepared on `main`. A review stays bound to its exact revision; a change to reviewed content invalidates the affected evidence.
- **Epic branches.** Selecting an epic authorizes creating its integration branch from the verified `main` revision that holds the approved design and plan. Existing epic branches are named `implementation/<slug>`; do not rename or recreate an existing one. Record the branch, base revision, scope and dependency schedule in the epic plan. An epic's issues merge only into its epic branch.
- **Issue branches** are named `change/<id>-<slug>`, one per issue, never one per subtask. `infra/monitoring/operation-event.mjs` reads the issue ID from that prefix.
- An initiative is not a branch.
- Preserve in-flight work. Do not force-push or delete a branch with unmerged or unpushed work before a verified migration. A merged, abandoned or superseded issue's branch is deleted at once ([lifetime](#worktree-and-branch-lifetime)).

## Issue branch procedure

1. **Identify the target.** Check the repository, the recorded target and HEAD, and inspect `git worktree list --porcelain`. An epic's issue targets the epic branch; a standalone issue targets `main` or its recorded target.
2. **Create a linked worktree** from the latest verified target before editing: `git worktree add -b change/<id>-<slug> <sibling-directory> <target-branch>`, or reuse only the correctly assigned existing worktree. All writes, tests and commits for the issue happen there.
   - Never switch the primary checkout, take over another worktree or discard changes.
   - Developers working in a shared checkout do not stage or commit.
   - If direct work already began, preserve it and isolate later writes at a safe checkpoint.
3. **Check before the first edit or subtask.** In that worktree, `git branch --show-current` is the issue branch, `git status --porcelain` shows only your own work, and `git merge-base --is-ancestor <target-branch> HEAD` succeeds (when resuming, inspect the drift first). This is not permission or proof; never force-reset to satisfy it.
4. **Merge under the lock.** The coordinator of the selected issue owns delivery through the merge, using one linked integration checkout of the target.
   1. Concurrent merges to the same ref take one exclusive lock. Nothing enforces it for you, so run the whole merge as one locked command: `mkdir -p "$(git rev-parse --git-common-dir)/offscreen-joins" && flock -w 60 "$(git rev-parse --git-common-dir)/offscreen-joins/<target with / replaced by _>.lock" bash -euc '<every merge command>'`. Separate shell calls do not hold the lock. The ChatGPT handoff helper takes the same lock. The lock covers the target index, the merge, and shared record or closure edits in that merge.
   2. Under the lock: refresh the target and record its tip, verify predecessor postconditions, reconcile safe drift and merge. A merge into an epic branch is an ordinary `--no-ff` merge. A standalone issue merging into its direct target is rebased onto the target and lands as a fast-forward of its own commits, never squashed, so its [test-driven](test-driven-development.md#evidence) requirement, test and code commits and any permanent links to them stay on the target.
   3. In the merged tree, run the [structure gate](#structure-gate-at-merge), then the proportionate affected checks, and verify the new SHA.
   4. **Land only a green commit.** Push the merged commit to a new remote branch `land/<id>-<slug>` (`git push origin <sha>:refs/heads/land/<id>-<slug>`) and release the lock. The landed tip commit of a selected tooling issue carries the trailer `Quality-controls: declared`, or the Structure gate check refuses its control change and the commit can never land. Wait until every required workflow succeeded on that SHA: wait until `gh run list --commit <sha>` shows all three (Code checks, Documentation checks, Structure gate), then `gh run watch <run-id>` each. Then push the same SHA to the target (`git push origin <sha>:main`), which the remote accepts only as a fast-forward of a green commit, and delete the `land/` branch. A red required check stops the merge: fix it on the issue branch and merge again. If the target moved meanwhile, the push is refused: merge again from the new tip. The workflows run again on the target push; that run confirms the target and is not a second admission.
   5. A material semantic conflict, an ownership contradiction, a refused structure gate, a failed indispensable check, or requirements drift stops the merge. Requirements drift here means requirements for the issue that are missing, contradictory or materially stale, including changed behavior never baselined in its specifications.
   6. Update a shared epic plan or catalog from the target checkout under the lock, never from a stale branch copy. A conflict in that shared file aborts the merge; do not resolve it by hand from an old schedule.
   7. Never force-reset, force-push, overwrite another agent's work, switch the primary checkout, or remove a dirty or unmerged worktree.
5. **Retire the worktree and delete the branch, in the same step as the merge.** A merged issue leaves no worktree and no local branch behind. After a successful merge, verify the target SHA, confirm the issue record is Done on the target (archived when it is a top-level item, inside its open epic when it is nested), and stop only resources you own. Confirm the target contains the issue (`git merge-base --is-ancestor <issue-branch> <target>`), then run `git worktree remove <path>`, which refuses a dirty tree, and `git branch -D <issue-branch>` (a squash merge leaves the branch unmerged by Git's test; the landed-tree check above is the proof). Delete the pushed remote branch too unless the owner asked to keep it. Epic-level acceptance that the epic allows to remain pending does not keep the worktree; indispensable issue-level acceptance does. Do not build cleanup automation that guesses ownership.

## Worktree and branch lifetime

A worktree and its branch exist for one issue and end with it. Accumulated worktrees hide live work, hold stale dirty files and cost disk and attention.

- **The close is not complete until both are gone.** Report the removed worktree path and deleted branch in the closure record. A coordinator that closes an issue and leaves either has not closed it.
- **The only reasons to keep one** are indispensable acceptance still pending (**In verification**), an epic branch with open issues, and uncommitted work the owner has not yet disposed of. Each kept worktree is named with its reason and owner in the issue or epic record. "Might need it later" is not a reason: Git history and the pushed branch keep the work.
- **Abandoned, superseded or cancelled work is retired the same way.** Record the last SHA in the issue record or the closure ledger, then remove the worktree and branch. Do not park work in a worktree.
- **No new worktree while an earlier one for the same issue is unretired.** Reuse the assigned one or retire it first.
- **Check at every start and every handoff.** `git worktree list` shows only the primary checkout, the worktrees of selected issues in progress, and any named exceptions. Anything else is reported to the owner at that moment, not left for a later sweep.
- **Dirty and unpushed work is never deleted silently.** An agent does not remove a dirty or unpushed worktree on its own (rule 4.6); it reports the path, the SHA and the contents to the owner, who decides. The owner may order a bulk deletion by age.
- **Do not merge rule commits into old worktrees** (see rule migrations); retire them instead.

For an issue inside an initiative, the integrator reconciles the accepted verification record, STATUS and the technical specification with the initiative brief at the same merge when the merge materially changes the big picture. Re-estimate progress only when milestones, risk or priorities actually changed.

## Structure gate at merge

Every merge judges the candidate against the target. The owner-controlled quality controls, and what the gate blocks, are listed under the [structure gate](code-quality.md#structure-gate).

Under the merge lock, in the candidate worktree with dependencies installed from its lockfile:

1. Run the **target's** copy of the gate, never the candidate's command, so a candidate cannot weaken the check that judges it:
   `git show <target>:scripts/repo-tools/check-structure.mjs | node --input-type=module - --target <target>`
2. **A product issue that changes a quality control is refused.** Fix the code, not the controls. Do not bypass the gate or edit the controls in the integration checkout to make it pass.
3. **A selected tooling or harness issue** whose selection covers the controls adds `--allow-control-change <reviewed revision>`. The integrator takes that revision from the issue's selection and its review record, never from commit text. Authority comes from that verified identity; what may change is bound by content: the controls in the tree being merged must equal those at the reviewed revision, and the allowances may only be smaller. Ancestry is not required, so this works for a squash merge and for the push that publishes it (`CHECK_STRUCTURE_FLAGS="--allow-control-change <reviewed revision>"`). If the target moved after review and the merged tree needs different control content, that is a new revision to review. The integrator records the revision in the merge's verification record. The squash commit message carries `Quality-controls: declared` so the required Structure gate check on the landed commit passes the control change on as declared, not as verified authorization ([landing](#issue-branch-procedure)). While the gate is not yet on the target, the first tooling issue runs the reviewed revision's copy under the same rule.

**Prevention and detection are different.**

- **Enforcing:** only the locked merge run by the integrator. It is the one run that uses the target's gate and the selected authorization.
- **Early local check:** the `pre-push` hook runs `origin/main`'s copy of the gate. It lives in the candidate and can be bypassed with `--no-verify`; never do that.
- **Required checks:** CI. `main` is branch-protected: a push lands only a commit on which Code checks, Documentation checks and Structure gate succeeded. CI runs the base revision's copy of the structure gate, but the workflow file comes from the candidate, so a candidate's changed workflow is caught by review and the locked merge, not by CI. A `Quality-controls: declared` commit trailer is only the author's claim: CI passes it on as a diagnostic and states that it is not verified authorization.

## Shared records

- **Owned current state:** the design proposal, issue record, epic plan and evidence hold the exact standing, selection, dependencies, verification records and results. Developers edit only their assigned mechanism; the coordinator updates the epic plan under the target's merge lock. No shadow registry, and no permission inferred from a summary.
- **Shared navigation:** the [work catalog](../../work/README.md), the [backlog](../../work/backlog/README.md) and initiative briefs keep the required current routes. At admission, archive, or a material epic-level disposition, the integrator reconciles the exact row or link under the merge lock. Ordinary subtask, review or branch progress does not copy counts or status into catalogs. For exact status read the issue record, epic plan, actual target and evidence.
- **Global truth and priority:** `STATUS.md` changes when demonstrated capabilities or material verification limits change, and its `**As of:**` date is renewed at least every 30 days (`pnpm check:work`); `ROADMAP.md` when priorities change; initiative briefs at material checkpoints. Make narrow edits against the current committed target under the lock, not broad snapshots from parallel branches. Do not close an issue while its affected specifications, required routes or indispensable evidence remain materially stale.
- **History:** [session entries](session-minutes.md) are new files, never a shared daily rewrite. The monthly [ledger](../../work/ledger/) is a compact, serialized append at the owning merge. No union merge driver, automatic last-writer-wins or blanket append mode.
- **Shared writes:** a real mutable authority or a required navigation or ledger change stays guarded and serialized. `QUEUE.md` changes only for an authorized selection. Migration journal, snapshot and workspace lockfile ownership stay exclusive across affected merges. Do not add shared paths to unrelated work as incidental bookkeeping. Preserve dirty unrelated files.

Existing compatible assignments keep their approved contracts. Revalidate affected rules at new assignments and merges; do not merge rule commits into old worktrees or bypass a frozen helper's semantic guard.

## Closing an issue

**On the issue branch,** complete the required reconciliation and mark the issue record Done before merging (a top-level item is also archived); reconcile references, catalogs and transferred epic obligations. Honor any explicitly requested pre-merge review. After the merge, verify at the target that the record is Done and, for a top-level item, archived and absent from `work/open/`, stop only resources you own, retire the clean merged worktree, delete its branch ([lifetime](#worktree-and-branch-lifetime)) and return a factual verification record.

**Source completion.** The coordinator commits and reports the exact SHA, paths, tests, known failures, remaining acceptance and resource state.

- If indispensable issue-level acceptance is pending or failed, stop at **In verification**, keep the worktree and do not merge.
- An epic may allow its issues to merge after their own gate while epic-level acceptance is still pending. That merge is not runtime certification, live activation or a waiver of joint verification. Record the remaining epic obligations in the epic plan without marking them passed; then verify the issue record is Done on the epic branch, record the SHA and retire the clean worktree.
- `main` may keep the open record until the epic branch lands. Lookups read the epic branch, so a Done issue is not started again.
- The exact source, merge, tests and unresolved epic obligations stay recorded on the epic branch and are reconciled on `main` at an authorized checkpoint. The test lead and owner certify joint verification. Standalone issues close on their own when their required verification passes.

## Epic integration to main

The integrator owns frequent coherent [main checkpoints](verification.md#main-checkpoints-and-dependent-release), and final integration and closure after required acceptance. An epic's issues still merge only into the epic branch; a checkpoint neither closes the epic nor archives unpassed qualification.

1. **Authority.** The owner may authorize an exact checkpoint or a bounded checkpoint schedule within the epic's selection; the integrator then performs eligible checkpoints promptly without per-merge approval. Otherwise obtain scoped integration approval.
2. **Mechanics.** An ordinary Git merge in an isolated candidate worktree based on current `main`, under the main merge lock (`<git-common-dir>/offscreen-joins/main.lock`), with the exact source SHA, conflict and custody checks, the [structure gate](#structure-gate-at-merge), the assigned merged-tree evidence and a normal non-force fast-forward push to remote `main`.
3. **Reconciliation.** Reconcile shared records against current `main`, record released and held dependents, and keep incomplete qualification out of the checkpoint unless specifically authorized and compatible with the trunk gate. If `main` moves, refresh, reconcile and revalidate affected evidence; never force or overwrite.
4. **Preservation.** Keep the epic branch, open qualification issues and their worktrees. Refresh active branches only by ordinary merges at safe ownership points; never rebase or overwrite their dirty work. Do not switch or mutate the owner's primary checkout when another writer owns it; synchronize clean checkouts only by safe fast-forward, and report actual `main` and source SHAs.
5. Final epic closure needs passed acceptance; never present a pending-verification checkpoint as closure. A checkpoint integrates already authorized source; it is not a way around review, checks or branch protection.

Before requesting owner acceptance or an explicitly requested integration approval, deliver the [decision briefing](../references/decision-briefing.md) with the actual diff, paths, source and target SHAs, verification and remaining gates. Distinguish source acceptance from full system acceptance. Do not request a new decision for a routine merge the selection already authorized.

## Parallel work and recovery

**Parallel work.** Before splitting an epic, map its issue dependency graph. Prefer independently useful issues built around independent mechanisms. Serialize only for a real source dependency, a safety boundary or a shared write; an ownership collision is not a directional dependency. Never split an atomic transaction, authority, migration or safety boundary to create parallelism. An epic keeps one folder under `work/open/`, whose `EPIC.md` is its plan ([planning](../references/planning.md)); standalone issues stay directly under `work/open/`. See [coordination](../references/coordination.md#parallel-dispatch).

**Commits and hooks.** Inspect status before broad editing and before committing; do not push silently when the handoff is unclear. [Commit policy](git-commits.md) owns commit messages. `pnpm repo:hooks:install` installs the local hooks (commit-msg and pre-push); check first that no custom hooks path is set.

**Rule migrations.** A coherent change to these rules is one governing set: freeze the prior revision and the complete delta, reconcile affected drift and publish under existing integration custody. Never activate a partial rule set. On regression, stop new affected selections and either restore the whole prior meaning or correct it in a new forward commit. No reset or force-push. Do not merge new rules into every old worktree. Compatible frozen assignments keep their contracts until their next safe checkpoint; a new assignment or changed governing revision reloads one coherent rule set.
