# Undertakings | outcome programmes

An **Undertaking** is a finite, named, owner-directed development programme: a flexible sequence of Design–implementation–qualification cycles and focused Changes or Tasks converging on a concrete, observable system state. It is larger than a Design or Change, narrower than the product roadmap, and can span several intensive working days or longer. It is outcome-bounded, not a fixed-duration sprint or a fixed list of deliverables.

This page owns Undertaking-specific coordination. [Workflow](../../WORKFLOW.md), [repository structure](../../REPOSITORY-STRUCTURE.md#4-work-is-temporary-coordination-not-product-truth), [work authority](../../.agents/rules/work-authority.md) and [Git lifecycle](../../.agents/rules/git-lifecycle.md) own the general lifecycle and permission boundaries.

## Active undertaking

| Undertaking | Outcome target | State |
| --- | --- | --- |
| [First Playable Campaign · human overview](first-playable-campaign/OVERVIEW.md) · [programme and Design map](first-playable-campaign/UNDERTAKING.md) | `main`, renewed distributed narrative campaign | **Active** |

Prefer one active Undertaking unless genuinely independent outcome programmes justify more. Independent Designs and Changes do not need Undertaking membership to proceed.

## The working contract

Create two linked front doors at kickoff, directly under `work/undertakings/<slug>/`:

- **`OVERVIEW.md`**, using [the human-first template](OVERVIEW-TEMPLATE.md): why, demonstrated reality, in-flight work, remaining outcomes, immediate focus, risks, rough overall and major-track complete/remaining percentages. Read it first in a supervision session.
- **`UNDERTAKING.md`**: entry baseline, outcome and exclusions, constituent roadmap, real dependencies, integration target, milestone acceptance and exit. Link existing active Designs and their actual group records rather than copy their task schedules. Record future investigations compactly; create separate unratified [Design backlog](../designs/backlog/README.md) stubs only when useful as independent launchable work. Stubs are neither active dossiers nor decisions; owner selection, current source refresh and the normal Design method precede promotion to `open/`.

**Progressive planning:** settle the next necessary outcome, not the entire future architecture. The roadmap is a living hypothesis within the selected outcome. Reorder, split, combine, add or remove investigations as actual dependencies and evidence emerge; document consequential scope/priority changes in the existing dossier. A selected Design may yield several Changes. A focused settled-contract fix need not become a Design. No additional committee, per-Design permission or programme-level batch gate is introduced. Owner commission, existing review and acceptance rules remain applicable. The supervisor tracks the whole, specialist chats investigate and deliver the parts.

**Authority:** [implementation roadmap](../IMPLEMENTATION-ROADMAP.md) owns global short-term direction; the Undertaking owns its constituent outcome map and local priorities within that direction. [QUEUE](../QUEUE.md) remains the sole default work selector. Product and technical docs own accepted requirements; child packets own their dependencies and proof; [STATUS](../../STATUS.md) and evidence own demonstrated reality. Neither the Undertaking nor a stub grants implementation, deployment, destructive access or paid inference authorization. No new execution queue.

**Integration:** `main` is the trunk and default Undertaking outcome target. Follow current [Git lifecycle](../../.agents/rules/git-lifecycle.md): commissioned Designs normally use `implementation/<design-slug>`; their Changes use dedicated branches/worktrees from that target and join it under its lock. Accepted Design closure joins main. Standalone Changes follow their recorded target. The Undertaking does not imply a branch, an extra merge or a requirement to delay independently ready work. Any exceptional programme branch needs explicit authorization. Preserve grandfathered refs and unrelated in-flight work; no new joins to the old Storyteller Workshop branch and no unverified retirement of branches/worktrees.

**Upkeep:** Reconcile `OVERVIEW.md` and the technical map from actual target HEAD, scoped receipts and STATUS at kickoff, meaningful Change/Design joins, changed priorities/risks, next-wave commission and before closure. Maintain 5%-rounded complete/remaining estimates for the whole and major tracks, with rationale, uncertainty and visible bars. Estimates describe effort/risk, not packet counts or certification. They may fall. If unchanged, check accuracy rather than rewrite cosmetically. The integration custodian serializes shared updates; the planner shares the human summary and link at meaningful checkpoints. No background monitoring or extra reporting machinery.

## Lifecycle

**Active → Landing → Closed** (accepted, superseded or abandoned).

- **Active:** programme outcome is selected; constituent scope and order evolve under ordinary work authority.
- **Landing:** validate the integrated observable outcome on its recorded target; no scope growth by default. Child acceptance remains real; no extra merge for already integrated Designs.
- **Closed:** record reason, before/after summary, full immutable provenance, canonical successors and residual proof owners. Retire the active dossier, reconcile live navigation and archive/prune only after the repository retirement checks. No false acceptance for a superseded programme. Retire a separate branch only if present and safely reconciled. Retained historical path caches are explicitly nonactive, do not receive new dispatches, and may be pruned after backlink/evidence review.

## Retired historical dossiers

| Undertaking | Disposition | Provenance and successor |
| --- | --- | --- |
| [Storyteller Workshop](storyteller-workshop/UNDERTAKING.md) | **Closed — superseded**, 2026-11-29. Earlier foundational source work retains scoped evidence; legacy gameplay/fork and old topology finish line not accepted. | [Original dossier](https://github.com/DenisSkulovic/offscreen-rpg/tree/59c1e2cb88f7e85c714250a37c3ea8239c496c78/work/undertakings/storyteller-workshop); [First Playable Campaign](first-playable-campaign/UNDERTAKING.md) replaces programme coordination; [STATUS](../../STATUS.md), [technical owners](../../docs/technical/README.md) and existing packets own continuing evidence and independent obligations. |
| [Modular Monolith](modular-monolith/UNDERTAKING.md) | **Closed — superseded**, 2026-11-29. No independent programme was activated; earlier MA work retains its exact receipts. | [Original dossier](https://github.com/DenisSkulovic/offscreen-rpg/tree/59c1e2cb88f7e85c714250a37c3ea8239c496c78/work/undertakings/modular-monolith); [package organization](../../packages/README.md) and current Designs own subsequent boundaries. |

Both original directory paths are retained as explicitly retired, frozen historical caches to conserve existing backlinks and unique material pending a separate verified prune. Their prior status tables, estimates, dispatch, branch instructions and acceptance schedules are historical only. No child proof is waived or cancelled by coordination retirement. See the [disposition](storyteller-workshop/RETIREMENT.md) for the residual ownership map. There is no active `open/` directory under this lane; active membership is this catalog, not folder existence.
