# CAM-D01 | Campaign

**Standing:** stub, opened 2026-12-03. Not ratified, ready or commissioned; no source, schema or deletion is authorized. **Package direction:** `packages/domain/campaign` (new, from scratch). Starting point: [VISION](VISION.md) (low-resolution, owner-agreed, not a defended architecture).

## Target

The core game domain: campaign lifecycle and configuration, scenes and exact history, decisions (stale/duplicate-safe), authoritative state, and publication/admission of proposals with Library changes as one coherent outcome. First slice: narrative-only solo play. Not a workflow engine, scheduler or second Library.

## Depends on / owned elsewhere

Storyteller (proposes), Library/Workbench, Database/Documents/Storage, application/worker/Temporal for orchestration.

## Existing material to reconcile (inputs, not blueprints)

- Product intent: [vision](../../../../docs/product/foundations/vision.md), [play and decisions](../../../../docs/product/experience/play-and-decisions.md), [continuity](../../../../docs/product/gameplay/continuity.md), [rules](../../../../docs/product/gameplay/rules.md), [actions and commitments](../../../../docs/product/gameplay/actions-and-commitments.md), [time and autonomy](../../../../docs/product/gameplay/time-and-autonomy.md). Existing [`packages/domain/story-persistence`](../../../../packages/domain/story-persistence) and `content-packages` need a keep/replace disposition.
- Package convention: [package architecture](../../../undertakings/open/human-ownership-renewal/PACKAGE-ARCHITECTURE.md). Reset context: [RESET-RECORD](../../../undertakings/open/human-ownership-renewal/RESET-RECORD.md).
- Pre-demolition dossiers recoverable at `8e337b2eeac313f990cd15f4e53374b700c7523d` under `work/designs/open/` (historical input only).

- Carried-over industry guidance: [GUIDANCE](GUIDANCE.md) (advisory, from the owner's ChatGPT notes); cross-cutting: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md).

## To decide in this design

1. Entities and ownership. 2. Decision and admission protocol (idempotency, terminal rejection). 3. Publication atomicity and history reconstruction. 4. Disposition of existing domain packages. 5. First playable narrative-only slice. 6. What mechanics are deferred.

## Status log

- 2026-12-03 — folder created; vision moved here from the Human Ownership Renewal undertaking.
