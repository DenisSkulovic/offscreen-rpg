# FPC-D04 | Campaign and Scene Authority E1

**Standing:** Active owner-selected investigation; proposed E1 target, **EVIDENCE-GATED**, not independently defended, ratified, promoted, implementation-ready or commissioned. **Owner:** repository owner; designer: owner-assigned ChatGPT session (read-only). **Source baseline:** [`401316275c5f4641bbd5448cd7f4f903c8acd3c6`](https://github.com/DenisSkulovic/offscreen-rpg/commit/401316275c5f4641bbd5448cd7f4f903c8acd3c6), main, 2026-11-29. [Original backlog stub at kickoff](https://github.com/DenisSkulovic/offscreen-rpg/blob/401316275c5f4641bbd5448cd7f4f903c8acd3c6/work/designs/backlog/campaign-scene-authority/README.md). [Programme](../../../undertakings/open/first-playable-campaign/UNDERTAKING.md#candidate-design-horizon).

## Target and boundary

One authorized player creates a narrative-only campaign from a captured prepared-start revision or a verbatim prompt. A pending opening becomes playable only on publication. A current published passage has a small, complete set of offered intentions. One admitted decision per published boundary causes at most one successor; its operation and exact historical root survive process loss, reload and retry. A failed proposal never advances history or canon. The authority works with provider-free fixtures and a real database, independently of model selection. A sequence number represents publication order, **not fictional time**. One passage per committed scene boundary in E1 is a profile restriction, not a redefinition of the in-fiction scene.

**Provisional posture: evolutionary authority spine, additive isolated realization.** Preserve the accepted owner/revision/receipt/outbox and immutable passage/root/checkpoint invariants. Retain narrow compatible pure validation and platform primitives; do not transplant legacy mechanics, generation/task state machines, fork reconstruction, or mutable continuity notes. Create a fresh narrative profile and tables; leave legacy rows and routes intact. This is evolutionary because the design explicitly investigates and preserves proven mechanisms and existing authority contracts; no source subtree was declared clean-slate excluded. See [source and alternatives](INVESTIGATION.md).

| Included | Excluded or deferred safely |
| --- | --- |
| Owner-scoped launch, current snapshot, offered choice, admission/status, ordered immutable history | D&D, rolls, clocks, economy, possession changes, activities, autonomous defaults, multiplayer, free-text continuation, player-facing forks, reports, editing canon outside publication |
| One SQL authority, immutable scene and Library selector, exact mission identity, typed proposal validation, outbox | A generic game engine, generalized event sourcing, new broker, direct model writes, provider policy, tool design, workflow implementation, UI redesign |
| Explicit hold/uncertainty, status/reconciliation of the same operation, historical read isolation | Player-facing regeneration/rerolls, broad legacy migration, public launch, destructive retention or paid calls |

## Current route

- [PHYSICAL](PHYSICAL.md): current physical proposal, exact request framing, relation/FK map, admission/publication and receipt lifecycle, remaining fixture resolution and proof. Read first.
- [CONVERGENCE](CONVERGENCE.md): resumed 2026-12-01 checkpoint; refreshed counterpart contracts, durable opening reservation, phase/transaction and receipt decisions, component-first proposal, new joint obligations. Read with PHYSICAL; explicitly superseded details in the earlier proposals remain historical until consolidated.
- [ARCHITECTURE](ARCHITECTURE.md): domain, storage/transactions, contracts, failure and read behavior.
- [BOUNDARIES](BOUNDARIES.md): concrete D02/D05 interface offer, D01/D06/D07 obligations and cross-Design freeze condition.
- [INVESTIGATION](INVESTIGATION.md): actual baseline source, canonical constraints, decisions, external evidence, migration/cutover.
- [PROOF](PROOF.md): discriminating specimens, qualification matrix and evidence custody.
- [DEFENSE](DEFENSE.md): skeptical self-review, unresolved gates and next action.

**Current checkpoint (2026-12-01):** prior convergence delivery verified on main `c09bc4eaf6d4716b238a0d99386c3f1ea3db604f`; [PHYSICAL](PHYSICAL.md) proposes grouped package, three SQL relations with scoped FKs, distinct request/setup/capture commitments, full-range opening/preset/hints, managed authority transactions, public receipt and private phase lifecycle. SQLite checkpoint rerun 7/7 PASS; separate Node decoded-DTO request framing specimen 8/8 PASS. Production, PostgreSQL and joint proof NOT RUN. D04-G01/G02 real integration remains held, not a global hold on design; actual D02 genesis and D05 premise caps require targeted successor reconciliation before full-range exposure. **Next:** finalize exact fixture binding/seed/setup, origin/mark/recovery codec, passage handle and bounded read DTO, consolidate proposal/defense/proof and self-defend. Next review trigger: that physical resolution checkpoint (2026-12-01 target, not deadline). No independent review, ratification, promotion, construction commission or live/spend authorization. Local checkout unobserved.

**Freeze criteria:** unambiguous owner, operation and source identity; coherent publication under one SQL transaction with no network IO in it; stable historical tuple and explicit refusal/recovery; coherent component interfaces and explicit held real D02/D05/D06 integration obligations; additive compatibility and migration route; no unresolved High/Critical objections. Native proof belongs to the selected acceptance boundary, not a claim made by this dossier.
