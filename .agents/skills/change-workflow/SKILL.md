---
name: change-workflow
description: Plan and carry out one bounded documentation or implementation Change from approved product/technical authority to scoped execution, verification and retirement. Legacy skill path retained. Not for unratified design-only or evaluation-only tasks.
---

# Documentation and implementation Change workflow

**Use:** one selected lasting documentation or executable outcome. [Workflow](../../../WORKFLOW.md) routes other work; [work-unit standard](../../references/change-work-unit-standard.md) owns admission, kind, lifecycle and reconciliation. No design-only or pure evaluation packet.

## Dedicated parent commission shorthand

A direct named Change assignment authorizes that Change's routine lifecycle, not sibling Changes or unassigned live, spend, or destructive proof. Follow [parent commission and branch policy](../../references/bounded-parent-orchestration.md#0-dedicated-change-commission-owner-shorthand). One coordinator per Change. Continue through the authorized tasks, the Change-level join, and clean retirement. Stop for indispensable Change-level acceptance or an actual blocker. A permitted isolated source join is not design certification and is not a merge to main.

## 1. Select a measurable documentation or code outcome

Check [QUEUE](../../../work/QUEUE.md), the [Change catalog](../../../work/changes/README.md), existing work and the actual target and HEAD. Use the [review policy](../../rules/review-policy.md#investigation-depth): default to a compact direct Change for agreed behavior under established architecture. The [submission standard](../../references/planning-artifact-quality.md) gives delegated size signals, not a time or task quota for direct work. Consolidate, simplify or split work whose size prevents reliable execution. Do not split a coherent bounded Change merely to satisfy a count. A tiny settled edit needs no invented packet. Do not create a duplicate active folder.

## 2. Resolve intent and authority before implementation

Material new architecture passes [design defense and owner ratification](../../rules/target-driven-renewal.md) for the selected evolution before implementation planning. Do not wait for a comprehensive final architecture of the wider subsystem. Evolutionary subsystem work uses proportionate review and does not manufacture that committee. For new behavior or guarantees, promote selected meaning to the canonical product and technical owners. An existing settled contract may be cited. Use [planner source investigation](../../references/planner-investigation-standard.md) against real source, callers, authority and negative paths. Separate proposed, selected, implemented and proven.

Use `planned-impact.v1`: Product, Technical, Code, Related rows, each changed with owner or unchanged because with concrete reason. Documentation kind names exact before/after claim, dependents and semantic negative; Code explicitly unchanged. See [work-unit standard](../../references/change-work-unit-standard.md#documentation-only-change-admission-and-proof). Do not ratify new requirements through editorial edits.

## 3. Write a self-contained executor handoff

Use the [CHANGE template](assets/CHANGE.md) at `work/changes/open/<leaf>/` or, inside a multi-Change Design, `work/changes/open/<design-slug>/<leaf>/`. Material delegated work requires TASKS, SOURCE-MAP, PROOF and exact execution contracts where necessary. An optional [PLAN](assets/PLAN.md) is only a current resumable checkpoint. [Packet construction](../../references/packet-design-manual.md) and [submission roles](../../references/planning-artifact-quality.md#3-execution-packet-shape) own the details. The planner writes source-grounded decisions. The implementation agent does not invent them. For the material/delegated route, independently review the [readiness dimensions](../../references/packet-readiness-review.md) on the actual candidate; [implementation handoff](../implementation-handoff/SKILL.md) formats the launch. For compact direct work, record a concise CHANGE.md and the existing impact fields; one agent proceeds under the explicit owner commission without a separate packet audit or handoff. Only Critical and High findings block affected scope.

### Bundle scheduling and parallel execution

Use [parallel Change standard](../../references/change-work-unit-standard.md#batch-execution-and-parallel-change-orchestration-2026-11-19). Map the Design's Change edges before task cards. Each commissioned Change has its own coordinator, branch and linked worktree and joins the recorded design implementation branch. No whole Change as a child assignment. Internal checkpoints follow the parent procedure. They are not new approvals.

## 4. Implement only when authorized

For delegated work follow [parent procedure](../../references/bounded-parent-orchestration.md) and [implementation slice](../implementation-slice/SKILL.md). For compact direct work use ordinary source inspection, implementation and focused checks in the assigned Change worktree; the same agent owns custody. Obtain the focused independent actual-diff/evidence review before join, not an extra formal packet review. Edit only scoped owners, inspect the diff, and run the checks [staged verification](../../rules/verification.md) assigns. A construction Change may have none. Documentation scope does not authorize executable edits. Preserve existing work and safety and authority boundaries. A material contradiction returns to the planner; no silent new selected behavior.

## 5. Converge, record evidence and retire

Before archiving, reconcile [durable engineering knowledge](../../../REPOSITORY-STRUCTURE.md#durable-engineering-knowledge): persist still-relevant findings, limitations, low-resolution areas and deferred/remaining assurance in the affected technical owner or source-adjacent README; link the destination in the closure receipt. Preserve pending Design-level proof in the designated integration boundary as well. Do not invent an extra review or rerun joint proof to close a construction Change. Documentation persistence is not resolution of the finding.

Record the actual [footprint](../../rules/review-policy.md#what-every-review-checks-owner-direction-2026-12-08) beside the estimate and any legacy found along the way. When this Change completes its Design's accepted evolution, archive the Design too.

Commit the source and the checks that actually ran. No merge or archive while the Change's own assigned gate is pending. Do not record an unrun check as passed. When that gate passes, archive the packet in the same commission. Design-level proof that the Design still owns does not delay that archive: record those obligations on the Design and do not mark them passed. At closure complete reconciliation for every affected authority heading and known dependent: changed or unchanged with concrete reason, actual source/document revision, evidence tier, negative, owner update or N/A. Apply [documentation reconciliation](../documentation-reconciliation/SKILL.md) only to affected owners; docs-only changes require semantic/status preservation, not just links.

Run applicable `pnpm wiki:change-guard --mode close`, link/maintenance and assigned join checks. Guard checks shape and known dependents, not normative truth. A guard defect needs separate authorized tooling repair, not waiver. Archive actual Done/Cancelled through [retirement procedure](../../../REPOSITORY-STRUCTURE.md#promotion-and-deletion-gate): move to work/changes/archive/YYYY-MM/<program>/<leaf>/, repair links/catalog/QUEUE if selected, compact ledger/full SHA. Batch moves may use scripts/repo-tools/archive-changes.mjs after checking actual scope. Preserve owner-retained legacy material and unique decisions/evidence. The coordinator joins the recorded target with `--leaf` and retires a clean integrated worktree only after that target has the archived packet and not the open packet. `lookup` on that target is the commission check. A constituent Change does not join main. No auto-next and no separate archival assignment.
