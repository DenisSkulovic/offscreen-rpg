# Git lifecycle | branch custody, integration and recovery

**Owns:** integration targets, linked worktrees, locked joins, the structure gate at the join, source closure and coherent revision custody. [Work authority](work-authority.md) owns commission; [verification](verification.md) owns proof requirements; [repository structure](../../REPOSITORY-STRUCTURE.md) owns placement and retirement records.

## Integration targets and branch custody

- **Main is the integration trunk.** Design dossiers, reviews and Change packets are normally prepared on main. Material candidate review stays bound to its exact revision; a change to reviewed content invalidates the affected evidence.
- An [Undertaking](../../work/undertakings/README.md) coordinates outcomes. It is not a second trunk or an implicit implementation branch.
- Storyteller Workshop is retired historical coordination: no new joins to its old branch.
- Preserve in-flight work. Do not force-push or delete an old branch before a verified migration.
- **Design implementation branches.** A Design commission authorizes creating the recorded implementation target from verified main with the accepted design and packets. Record the target, base revision, scope and dependency schedule in the existing design implementation plan or catalog; no separate confirmation is needed for branch creation. Keep explicitly authorized grandfathered refs; do not rename or recreate them. No Undertaking is required. Constituent Changes join only the recorded Design branch.

## Mandatory Change branch policy

1. **Identify the target.** Check the repository, the recorded integration target and HEAD, and inspect `git worktree list --porcelain`. A commissioned Design uses `implementation/<design-slug>`, created from the verified main revision that contains the accepted design, unless an authorized branch is grandfathered; record that choice in the design-group README. A standalone Change uses main or its explicitly recorded target.
2. **Create a linked worktree.** Before edits, create a dedicated sibling worktree from the latest verified target: `git worktree add -b change/<id>-<slug> <sibling-directory> <reference-branch>`, or reuse only the correctly assigned existing worktree. All writes, tests and commits for the Change happen there. One branch per Change, not per task.
   - Never switch the primary checkout, take over another worktree or discard changes.
   - Shared-checkout children do not stage or commit.
   - If direct work already began, preserve it and isolate later writes at a safe checkpoint.
3. **Check before the first edit or dispatch.** In that worktree, `git branch --show-current` is the Change branch, `git status --porcelain` shows only your own work, and `git merge-base --is-ancestor <reference-branch> HEAD` succeeds (when resuming, inspect the drift first). This is not permission or proof; never force-reset to satisfy it.
4. **Join under the lock.** The commissioned Change's coordinator owns delivery through the join, using one linked integration checkout of the recorded target.
   1. Concurrent joins to the same ref take one exclusive lock. Nothing enforces it for you, so run the whole join as one locked command: `mkdir -p "$(git rev-parse --git-common-dir)/offscreen-joins" && flock -w 60 "$(git rev-parse --git-common-dir)/offscreen-joins/<target with / replaced by _>.lock" bash -euc '<every join command>'`. Separate shell calls do not hold the lock. The ChatGPT handoff helper takes the same lock. The lock covers the target index, the merge, and shared ledger or closure edits in that join.
   2. Under the lock: refresh the target and record its tip, verify predecessor postconditions, reconcile safe drift and merge. A design-branch join is an ordinary `--no-ff` merge. A standalone join to its recorded direct target keeps the established squash.
   3. In the merged tree, run the [structure gate](#structure-gate-at-the-join), then the proportionate affected checks, and verify the new SHA.
   4. A material semantic conflict, an ownership contradiction, a refused structure gate or a failed indispensable check stops the join.
   5. Update a shared group README or catalog from the target checkout under the lock, never from a stale branch copy. A conflict in that shared file aborts the join; do not merge it by hand from an old schedule.
   6. Never force-reset, force-push, overwrite another agent's work, switch the primary checkout, or remove a dirty or unintegrated worktree.
5. **Retire the worktree.** After a successful Change-level join, verify the target SHA, confirm the archived packet is on the target and the open packet is not, and stop only owned temporary resources. Confirm the target contains the Change (`git merge-base --is-ancestor <change-branch> <target>`, or for a squash that the landed tree matches the Change), then run `git worktree remove <path>`, which refuses a dirty tree. Design-level acceptance that the Design allowed to remain pending does not keep the worktree; indispensable Change-level acceptance does. Do not build cleanup automation that guesses ownership.

The Undertaking custodian reconciles the accepted receipt, STATUS and technical ledger with `OVERVIEW.md` at the same serialized **material** join. Re-estimate overall and major-track completion only when milestones, risk or priorities actually changed. Construction children and ordinary status updates do not rewrite programme-wide estimates.

## Structure gate at the join

Every join judges the candidate against the target. The owner-controlled quality controls, and what the gate blocks, are listed under the [structure gate](code-quality.md#structure-gate).

Under the join lock, in the candidate worktree with dependencies installed from its lockfile:

1. Run the **target's** copy of the gate, never the candidate's command, so a candidate cannot weaken the check that judges it:
   `git show <target>:scripts/repo-tools/check-structure.mjs | node --input-type=module - --target <target>`
   It refuses unauthorized control changes before it changes anything, then blocks new structural violations, more violations per file, Knip findings outside `knip-inherited.json` and a growing allowance in either inherited-debt file. It prints the magnitude report and unused code in the touched files of inherited workspaces for judgment.
2. **A product Change that changes a quality control is refused.** Fix the code, not the controls. Do not bypass the gate or edit the controls in the integration checkout to make it pass.
3. **A commissioned tooling or harness Change** whose commission covers the controls adds `--allow-control-change <reviewed revision>`. The custodian takes that revision from the Change's commission and its review record, never from commit text. Authority comes from that verified identity; what may change is bound by content: the controls in the tree being joined must equal those at the reviewed revision, and the allowances may only be smaller. Ancestry is not required, so this works for a squash join and for the push that publishes it (`CHECK_STRUCTURE_FLAGS="--allow-control-change <reviewed revision>"`). If the target moved after review and the merged tree needs different control content, that is a new revision to review. The custodian records the revision in the join receipt. While the gate is not yet on the target, the first tooling Change runs the reviewed revision's copy under the same rule.

**Prevention and detection are different.**

- **Enforcing:** only the locked join run by the custodian. It is the one run that uses the target's gate and the commissioned authorization.
- **Early local check:** the `pre-push` hook runs `origin/main`'s copy of the gate. It lives in the candidate and can be bypassed with `--no-verify`; never do that.
- **Detection only:** CI. It runs the base revision's copy of the gate, but the workflow file comes from the candidate, and a `Quality-controls: declared` commit trailer is only the author's claim: CI passes it on as a diagnostic and states that it is not verified authorization. Main has no remote branch protection, so CI reports after the push. Absolute bypass prevention would need remote branch protection, which is an owner decision and is not in place.

## Shared work-management file custody

- **Owned current state:** the Design dossier, Change or group register and evidence keep exact standing, commission and dependencies, receipts and proof. Workers edit only their assigned mechanism; the group coordinator updates the operational register under the target join lock. No shadow registry, and no permission inferred from a summary.
- **Shared navigation:** `work/designs/README.md`, `work/changes/README.md` and other catalog indexes keep required current routes and placement; maintenance checks still require the links. At admission, move or archive, or a material Design-level disposition, the target custodian reconciles the exact row or link under the join lock. Ordinary task, review, readiness or branch progress does not copy counts or status into global summaries. Catalog prose is a summary; for exact status read the packet, group register, dossier, actual target and evidence. Do not append contradictory status rows or silently drop missing routes.
- **Global truth and priority:** `STATUS.md` changes when demonstrated capabilities or material proof limits change; `work/IMPLEMENTATION-ROADMAP.md` and `ROADMAP.md` when priorities change; Undertaking `OVERVIEW.md` and `UNDERTAKING.md` at material supervisor checkpoints. The acceptance lead, planner, supervisor or local custodian makes narrow edits against the current committed target under the lock, not broad snapshots from parallel branches. Distinguish a pending nonessential summary refresh from a mandatory correction to an inaccurate claim. Do not close a Change while its affected canonical claims, required routes or indispensable evidence remain materially stale.
- **History:** [session entries](session-minutes.md) are new files, never a shared daily rewrite. Monthly archive ledgers are compact, serialized appends at their owning join; retirement tooling consumes their rows. No union merge driver, automatic last-writer-wins or blanket append mode. Exact duplicate dispositions are no-ops; contradictory records need reconciliation.
- **Shared writes:** a real mutable authority or required navigation or ledger change stays guarded and serialized. `QUEUE.md` is the only default selector and changes only for an authorized selection. Migration journal, snapshot and workspace lockfile ownership stay exclusive across affected integrations. Do not add these shared paths to unrelated assignments as incidental bookkeeping. Optional history contention does not block an otherwise valid handoff. Preserve dirty unrelated files and defer optional summary work explicitly.

Existing compatible frozen assignments keep their approved contracts. Revalidate affected policy at new assignments and joins; do not merge policy commits into old worktrees or bypass a frozen helper's semantic guard.

## Change-level closure and Design integration

**Closure on the Change branch.** Complete the required reconciliation and archive the packet on the Change branch before joining; reconcile references, catalog and transferred Design obligations. Honor any expressly selected pre-merge review. After the join, verify archive-present and open-absent at the target, stop only owned temporary resources, retire only a clean integrated worktree and return a factual receipt.

**Source completion.** The coordinator commits and reports the exact SHA, paths, tests, known failures, remaining acceptance and resource state.

- If indispensable Change-level acceptance is pending or failed, stop at **IMPLEMENTED — ACCEPTANCE PENDING**, keep the worktree and do not join.
- A Design may allow the source join after the Change-level gate while joint acceptance is still pending. That join is not runtime certification, live activation or a waiver of joint proof. Before archiving, record the remaining joint obligations on the Design and do not mark them passed. Then verify the archived packet is on the implementation branch and the open packet is absent there, record the target SHA and retire the clean worktree. Do not report completion while the open packet remains on that target.
- Main may keep the open packet until the design branch lands. Commission lookup reads the implementation branch, so an archived Change is not started again.
- The exact source, join, tests and unresolved joint obligations stay recorded on the implementation branch and are reconciled on main at an authorized source checkpoint. The acceptance lead and owner certify joint proof. Cheap standalone Changes close on their own when their required proof passes.

**Design source checkpoints.** The Design custodian owns frequent coherent main source checkpoints under [staged verification](verification.md#frequent-main-source-checkpoints-and-dependency-release), and final integration and closure after required joint acceptance. Constituent Changes still join only their recorded target; a checkpoint neither closes the Design nor archives unpassed qualification.

1. **Authority.** The owner may authorize an exact checkpoint or a bounded checkpoint schedule within the Design commission; the custodian then executes eligible checkpoints promptly without per-join approval. Otherwise obtain the existing scope-bound integration approval.
2. **Mechanics.** Use an ordinary Git merge in an isolated candidate worktree based on current main, under the main join lock (`<git-common-dir>/offscreen-joins/main.lock`), with the exact source SHA, conflict and custody checks, the [structure gate](#structure-gate-at-the-join), assigned proportionate merged-tree evidence and a normal non-force fast-forward publication to remote main.
3. **Reconciliation.** Reconcile shared registers against current main, record released and held consumer edges, and keep incomplete qualification out of the checkpoint unless specifically authorized and compatible with the trunk gate. If main moves, refresh, reconcile and revalidate affected evidence; never force or overwrite.
4. **Preservation.** Keep the implementation target, open qualification Changes and their worktrees. Refresh active branches only by ordinary merges at safe ownership boundaries; never rebase or overwrite their dirty work. Do not switch or mutate the owner's primary checkout when another writer owns it; synchronize clean checkouts only by safe fast-forward, and report actual main and source SHAs.
5. Final Design closure still needs passed acceptance; never present a pending-proof checkpoint as closure. A checkpoint integrates already authorized source; it is not a way around review, checks or branch protection.

Before requesting owner source or final acceptance, or an explicitly selected integration approval, deliver the [owner decision briefing](../references/owner-decision-briefing.md) with the actual diff, paths, source and target SHAs, proof and remaining gates. Distinguish source-only acceptance from full native acceptance. Do not request a new decision for a routine join the commission already authorized.

## Concurrent joins and revision recovery

**Parallel work.** Before splitting a Design, map its Change dependency graph. Prefer independently useful Changes built around independent mechanisms. Serialize only for a real source dependency, a safety boundary or a shared write; an ownership collision is not a directional dependency. Never split an atomic transaction, authority, migration or safety boundary to create parallelism. A multi-Change Design keeps one group directory, `work/changes/open/<design-slug>/`, whose README is the execution index; standalone Changes stay directly under `open/`. The group is not a Change and has no branch of its own. See [named multi-Change dispatch](../references/bounded-parent-orchestration.md#named-multi-change-dispatch).

**Commits and hooks.** Inspect status before broad editing and before committing; do not push silently when the handoff is unclear. [Commit policy](git-commits.md) owns commit messages, including API-authored commits. `pnpm repo:hooks:install` installs the existing local hooks (commit-msg and pre-push); check first that no custom hooks path is set. [Repository structure](../../REPOSITORY-STRUCTURE.md) owns the seven-day archive review; age is not deletion authorization.

**Instruction migrations.** A coherent instruction migration is one governing set: freeze the pre-cutover revision and the complete delta, reconcile affected drift and publish under existing integration custody. Never activate a partial policy set. On regression, stop new affected commissions and either restore the whole prior meaning or correct it in a new forward commit, preserving unrelated work and history. No reset or force-push. Do not merge new policy into every old worktree. Compatible frozen commissions keep their contracts and receipts until their next safe checkpoint; verify the current target at join and reconcile affected owner and anchor drift without reviving stale policy. A new assignment or changed governing revision requires reloading one coherent instruction set; stop incompatible work for planner resolution.
