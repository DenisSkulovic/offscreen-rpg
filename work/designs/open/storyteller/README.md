# STO-D01 | Storyteller

**Standing:** stub, opened 2026-12-03. Not ratified, ready or commissioned; no source, schema or deletion is authorized. **Package direction:** `packages/domain/storyteller` (new, from scratch). Starting point: [VISION](VISION.md) (low-resolution, owner-agreed, not a defended architecture).

## Target

The AI writer's domain: missions (open, continue), context selection, agent definitions and prompts, domain tools, creative direction and proposal interpretation. Proposes; Campaign decides. Reuses generic Agents/Models; rebuilds none of their lifecycle, retries, accounting or workflow runtime.

## Depends on / owned elsewhere

Library/Workbench, Campaign, `@offscreen/agents`, `@offscreen/models`, Commerce, worker/Temporal composition.

## Existing material to reconcile (inputs, not blueprints)

- Product intent: [behavior and quality](../../../../docs/product/storyteller/behavior-and-quality.md), [memory and continuity](../../../../docs/product/storyteller/memory-and-continuity.md), [profiles and settings](../../../../docs/product/storyteller/profiles-and-settings.md). Archived [Storyteller Mission E1](../../archive/storyteller-mission/README.md) is historical evidence only.
- Package convention: [package architecture](../../../undertakings/open/human-ownership-renewal/PACKAGE-ARCHITECTURE.md). Reset context: [RESET-RECORD](../../../undertakings/open/human-ownership-renewal/RESET-RECORD.md).
- Pre-demolition dossiers recoverable at `8e337b2eeac313f990cd15f4e53374b700c7523d` under `work/designs/open/` (historical input only).

- Carried-over industry guidance: [GUIDANCE](GUIDANCE.md) (advisory, from the owner's ChatGPT notes); cross-cutting: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md).

## To decide in this design

1. Mission model and first slice (open + continue). 2. Context assembly. 3. Tool surface and delegation. 4. Proposal schema and validation. 5. Missing generic Agents/Models capabilities. 6. Dependency direction (no cycles).

## Status log

- 2026-12-03 — folder created; vision moved here from the Human Ownership Renewal undertaking.
