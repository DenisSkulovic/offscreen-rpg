# Undertakings | outcome programmes

An **Undertaking** is a finite, named, owner-directed development programme: a flexible sequence of Design–implementation–qualification cycles and focused Changes or Tasks converging on a concrete, observable system state. It is larger than a Design or Change, narrower than the product roadmap, and can span several intensive working days or longer. It is outcome-bounded, not a fixed-duration sprint or a fixed list of deliverables.

This page owns Undertaking-specific coordination. [Workflow](../../WORKFLOW.md), [repository structure](../../REPOSITORY-STRUCTURE.md#4-work-is-temporary-coordination-not-product-truth), [work authority](../../.agents/rules/decision-rights.md) and [Git lifecycle](../../.agents/rules/git-lifecycle.md) own the general lifecycle and permission boundaries.

## Lifecycle catalog

| Lane | Meaning |
| --- | --- |
| [open/](open/README.md) | Selected active or landing Undertakings; one preferred |
| [backlog/](backlog/README.md) | Worthwhile deferred programme proposals; not active or commissioned |
| [archive/](archive/README.md) | Terminal dossiers retained as a browsable review cache |
| [ledger/](ledger/2026-11.md) | Durable dated dispositions and immutable Git recovery |

Prefer one active Undertaking unless genuinely independent outcome programmes justify more. Independent Designs and Changes do not need Undertaking membership to proceed. The root is a router and shared template only; every dossier belongs in exactly one lifecycle lane.

## The working contract

Create two linked front doors at kickoff, under `work/undertakings/open/<slug>/`:

- **`OVERVIEW.md`**, using [the human-first template](OVERVIEW-TEMPLATE.md): why, demonstrated reality, in-flight work, remaining outcomes, immediate focus, risks, rough overall and major-track complete/remaining percentages. Read it first in a supervision session.
- **`UNDERTAKING.md`**: entry baseline, outcome and exclusions, constituent roadmap, real dependencies, integration target, milestone acceptance and exit. Link existing active Designs and their actual group records rather than copy their task schedules. Record future investigations compactly; create separate unratified [Design backlog](../designs/backlog/README.md) stubs only when useful as independent launchable work. Stubs are neither active dossiers nor decisions; owner selection, current source refresh and the normal Design method precede promotion to `open/`.

**Progressive planning:** settle the next necessary outcome, not the entire future architecture. The roadmap is a living hypothesis within the selected outcome. Reorder, split, combine, add or remove investigations as actual dependencies and evidence emerge; document consequential scope/priority changes in the existing dossier. A selected Design may yield several Changes. A focused settled-contract fix need not become a Design. No additional committee, per-Design permission or programme-level batch gate is introduced. Owner commission, existing review and acceptance rules remain applicable. The supervisor tracks the whole, specialist chats investigate and deliver the parts.

**Non-terminal evolutions:** when a selected child Design intentionally delivers an intermediate state, at selection/freeze and acceptance reconcile its bounded outcome against the Undertaking's finish line. Record necessary successor obligations, named owners or launchable Design candidates, concrete entry triggers, relevant interface/proof dependencies and affected milestones in the existing technical map; reflect them in the human overview and use backlog stubs for independently launchable work. Distinguish temporary qualification scaffolding from intended product mechanisms. Closing an intermediate Design never closes the wider capability merely because its own proof passed. Transfer the remaining obligations on archival; safely combine, split or retire candidates as evidence warrants. This is existing supervisor reconciliation, not a new review gate, execution queue, premature detailed architecture or reason to reopen a coherent accepted evolution.

**Authority:** [implementation roadmap](../IMPLEMENTATION-ROADMAP.md) owns global short-term direction; the Undertaking owns its constituent outcome map and local priorities within that direction. [QUEUE](../QUEUE.md) remains the sole default work selector. Product and technical docs own accepted requirements; child packets own their dependencies and proof; [STATUS](../../STATUS.md) and evidence own demonstrated reality. Neither the Undertaking nor a stub grants implementation, deployment, destructive access or paid inference authorization. No new execution queue.

**Integration:** `main` is the trunk and default Undertaking outcome target. Follow current [Git lifecycle](../../.agents/rules/git-lifecycle.md): commissioned Designs normally use `implementation/<design-slug>`; their Changes use dedicated branches/worktrees from that target and join it under its lock. Accepted Design closure joins main. Standalone Changes follow their recorded target. The Undertaking does not imply a branch, an extra merge or a requirement to delay independently ready work. Any exceptional programme branch needs explicit authorization. Preserve grandfathered refs and unrelated in-flight work; no new joins to the old Storyteller Workshop branch and no unverified retirement of branches/worktrees.

**Upkeep:** Reconcile `OVERVIEW.md` and the technical map from actual target HEAD, scoped receipts and STATUS at kickoff, meaningful Change/Design joins, changed priorities/risks, next-wave commission and before closure. Maintain 5%-rounded complete/remaining estimates for the whole and major tracks, with rationale, uncertainty and visible bars. Estimates describe effort/risk, not packet counts or certification. They may fall. If unchanged, check accuracy rather than rewrite cosmetically. The integration custodian serializes shared updates; the planner shares the human summary and link at meaningful checkpoints. No background monitoring or extra reporting machinery.

## Lifecycle

**Deferred (optional) → Active → Landing → Closed** (accepted, superseded or abandoned).

- **Deferred:** `backlog/<slug>/UNDERTAKING.md` records a candidate outcome, owner, reason for deferral and reactivation trigger. No overview or estimated progress is required until activation. Owner selection and current-context refresh move the dossier to `open/`, create the overview and update indexes.
- **Active:** programme outcome is selected; constituent scope and order evolve under ordinary work authority.
- **Landing:** validate the integrated observable outcome on its recorded target; no scope growth by default. Child acceptance remains real; no extra merge for already integrated Designs.
- **Closed:** record the reason, final before/after summary (or honest pre-activation disposition), full immutable provenance, canonical successors and residual proof owners. Move the entire dossier to `archive/<slug>/`, remove its open/backlog entry, update the archive index and dated ledger, and repair backlinks. No false acceptance for supersession or abandonment. Retire a separately authorized branch only after safe reconciliation. Review archive retention after seven days by default; prune only after authorized owner, evidence and backlink review. Git remains permanent recovery; the ledger remains even after archive pruning.

## Retirement

See the [archive index](archive/README.md) and [dated ledger](ledger/2026-11.md) for terminal dossiers, including the superseded Storyteller Workshop and Modular Monolith. Archived work is never a current selector, implementation instruction or proof waiver.
