# Work authority | roles, selection and commission

**Owns:** portable decision responsibilities, permissions, readiness, commission and dependency release. The [queue](../../work/QUEUE.md) owns actual default selection; [taxonomy](../../work/WORK-TAXONOMY.md) owns classification; [Git lifecycle](git-lifecycle.md) owns branch and integration custody. No policy grants unavailable access.

## Engineering roles

Roles name responsibilities, never a required client, vendor or model. **There is no repository-wide default coding agent.** The owner chooses the implementation client per Change or named batch (for example, Cursor, Claude Code or another capable authorized environment). A commission issued in the chosen client establishes that choice; do not demand a separate selection ceremony. A planner handoff without a named client stays portable and does not select a model or vendor. The owner may assign any capable client to any role, including design, planning, review and implementation; client-specific model routing and tool mechanics belong only in the applicable adapter. A historical tool name is provenance, not a dispatch constraint. One agent may combine them. Independence is required when a review must not reuse the author's context: the independent reviewer is not the author of the reviewed candidate. A fresh chat is one valid independent review context.

| Responsibility | Owns |
| --- | --- |
| Designer | Product or technical target, alternatives and selected meaning |
| Planner | Source investigation, packets, batches and proof plans |
| Independent reviewer | Verdict on a candidate the reviewer did not author |
| Implementation agent or coordinator | Commissioned edits, focused checks and receipts; sequences bounded tasks when the tool has them |
| Acceptance lead | Required heavy or designated acceptance of an exact revision |
| Owner or operator | Commission, ratification and live-operation permission |
| Integration custodian | Shared joins and authorized persistence of delivered artifacts |

Access and explicit authorization determine permissible mutations. A role name or client brand does not. A read-only agent delivers artifacts. A write-authorized local custodian persists them. Never attempt an unavailable or disabled write as a ritual. The [artifact handoff](../references/planner-investigation-standard.md#artifact-handoff) is the ordinary route when the assigned role cannot write.

## Selection, commission and permissions

A scoped redesign request authorizes non-destructive investigation, specimens and dossier work, not accepted-policy promotion, implementation, deployment, provider spend or destructive operations. Owner acceptance of material architecture is separate from implementation commission. The [design procedure](target-driven-renewal.md) owns the design gate. The sole global selector is `work/QUEUE.md`; an explicit owner-named Change or batch may coexist with it. A standalone Task uses that selector, not a T-ID, and needs exact operation authority. A Change commission authorizes the routine assigned lifecycle, not unlisted successors or unassigned heavy/live proof.

## Informed owner decisions

**Owner direction (2026-12-01):** Every requester of material owner ratification, commission, acceptance or exceptional permission must first present the [owner decision briefing](../references/owner-decision-briefing.md). It defines the exact decision meanings and mandatory visual TLDR, including a source-grounded current versus proposed/actual filesystem map, change scale, impact, alternatives, evidence and residual gates. This is a presentation obligation at existing authority boundaries, not a new approval ceremony. An explicit prior commission remains valid; no repeated approval for routine tasks or Change joins. Record the actual scope-bound decision in the existing lifecycle record. A review verdict, publication of an artifact or generic acknowledgement is not owner authorization.

## Dependency readiness is not a planner blocker

Fully settled work may be Ready (dependency-gated) before predecessors land. Explicitly commissioned tasks may dispatch after verified prerequisite receipts and source postconditions; mechanical reconciliation is allowed, architecture invention is not. PLANNER-BLOCKED means a Critical or High defect: a named material decision, authority, safety, source or semantic contradiction, or a submission whose consequences meet that severity. It does not mean ordinary dependency order, separately owned heavy proof, or deferred Medium or Low findings. Verify commission, source and the relevant branch before dispatch.

Across Designs, apply [parallel Design evolution and seam convergence](target-driven-renewal.md#parallel-design-evolution-and-seam-convergence-owner-direction-2026-11-30): accept independently complete bounded foundations, record real integration obligations, and stop only the affected unsafe or unresolved scope. Ordinary seam drift is not a global dependency gate; all existing commission, proof and join rules still apply.

The planner's delivery unit is the complete authorized assignment. Continue through internal checkpoints until that assignment is complete or a genuine stop applies: a consequential unresolved product or architecture decision, a necessary permission boundary, unavailable indispensable source, runtime or evidence, a blocker that prevents further useful work, a material contradiction that needs owner judgment, or completion. When one part is blocked, continue unaffected authorized work. Batch owner questions and owner-operated experiments. Do not ask the owner to reauthorize work already commissioned, and do not treat a routine checkpoint, a single edit or an intermediate commit as a new decision. Do not claim background progress the current environment cannot perform.

A Ready Change is not commissioned. An explicit owner commission may name a batch. Within that batch, eligible Changes proceed on the established dependency and ownership schedule without repeated approval of each task or routine checkpoint. Dependencies are individual edges. Release an eligible commissioned Change when its own prerequisites hold; do not hold it for an unrelated Change or a whole wave. A blocked Change does not stop unrelated ready or commissioned work. Preserve separate worktrees, branch ownership, shared-file serialization, resource isolation and one serialized join at a time for each target. Architectural authority, planning readiness, dependency readiness, commission, execution, live permission, integration and final acceptance remain separate.

## Commission completion and stops

An unambiguous named commission authorizes the full routine lifecycle of that Change, not another scope or test campaign. Resolve packet, target, prerequisites and permissions; complete the tasks and assigned checks; then perform the [Change-level closure and Design integration](git-lifecycle.md#change-level-closure-and-design-integration) and return the factual receipt. Do not stop at an intermediate result while safe commissioned steps remain, or request another approval for those steps. No uncommissioned successor. Client changes never alter accepted scope, proof or permissions: resume only from a verified handoff with exclusive worktree ownership. Tools without native subagents use the same bounded task contract as a direct execution route.

### What is *not* a legitimate reason to linger or stop

A completed child, clean intermediate commit, passing focused test, finished source diff, optional future improvement, different global selector after explicit commission, ordinary docs/Git/cheap-test work, or desire for another planner opinion is not a blocker. Pending design-level acceptance is not a blocker when the Design already permits the isolated source join. Close through that join and the clean retirement when the Change-level evidence exists. Separately owned joint proof stays recorded on the implementation branch. Do not relabel a required Change-level gate as optional or inflate scope.

### Genuine early-stop conditions

Stop the affected work for actual unresolved design/authority/transaction or safety contradiction, ungranted paid/destructive/live permission, missing indispensable prerequisite/environment, unsafe collision, failing required proof, or repeated unexplained failure. A compiler, import or fixture failure that the packet already declared as unfinished downstream work is not a debugging campaign. An unexpected local compiler, import or fixture error gets one focused diagnosis and one materially changed retry, not a global two-error quota. If still failing, return T-ID, file:symbol, failed assumption, smallest reproducer and concrete planner/owner question. No repeated timeout tuning or expensive-model upgrade. A dirty or uncertain ownership state stops further writes until reconciled.

## Resource authority and live operations

**Dev resources:** Change/worktree does not require running stack. Verify current commands/prerequisites in [owned dev stacks](../../docs/runbooks/dev-worktree-stacks.md) and [environment contract](../../docs/technical/platform/developer-environments.md). Source-only first; acquire only needed capacity, never bypass admission/seize foreign environment. On partial startup/pressure/OOM park only own attempted workloads; preserve reservations and SQL/S3/Temporal tenants; confirm own replicas/processes/ports parked, report contention/back off. Never kill foreign processes/remove release or infer tenant destruction authority from stopped process. Registry/lease state machine-local, not Git evidence. Tilt sole active dev Deployment image writer. No invented commands or stale status.

A missing authorized disposable prerequisite is not automatically a blocker: use normal repo scripts to start/repair it only when assigned, preserving the exact lease, target, context and custody. Never generalize disposable permission to external/user-owned data. Paid calls, deployment, secrets and protected mutation require applicable explicit authority. [Spending](spending.md) and [verification](verification.md) retain their own contracts.

## Current work and lifecycle status

[Repository structure](../../REPOSITORY-STRUCTURE.md) owns placement and retention; [Design catalog](../../work/designs/README.md) and [Change catalog](../../work/changes/README.md) own current placement/navigation; exact standing and execution status come from the scoped Design, Change/group register, actual target and evidence. Follow [shared-file custody](git-lifecycle.md#shared-work-management-file-custody) for required catalog reconciliation, not routine duplicated status writes. Open is the current sprint/execution horizon, including every owner-intended current Change (proposed, planner-blocked, dependency-gated, Ready, commissioned, in progress or acceptance-pending). No arbitrary sprint-size cap. Backlog is genuinely deferred work outside that horizon; move work into open when it becomes current, before readiness or commission if necessary; do not move current blockers to backlog. Open does not mean Ready or commissioned. Medium/Low findings do not automatically create backlog work. Placement, readiness, selection, commission and live permission remain separate. The [Git closure contract](git-lifecycle.md#change-level-closure-and-design-integration) owns the archive/join order and transfer of joint proof; [verification](verification.md) owns truthful evidence.
