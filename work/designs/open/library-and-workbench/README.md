# LIB-D01 | Library and Workbench

**Standing:** stub, opened 2026-12-03. Not ratified, ready or commissioned; no source, schema or deletion is authorized. **Package direction:** `packages/domain/library` (new, from scratch). Starting point: [VISION](VISION.md) (low-resolution, owner-agreed, not a defended architecture).

## Target

Versioned document collections (Story Library plus pinned read-only reference libraries) and the private, durable Workbench for provisional changes. Independent of LLMs, prompts, agents, spend and game mechanics; usable from a CLI without an agent.

## Depends on / owned elsewhere

Document versioning, Database, Storage (generic capabilities). Consumed by Storyteller and Campaign.

## Existing material to reconcile (inputs, not blueprints)

- Product intent: [library and workbench](../../../../docs/product/storyteller/library-and-workbench.md), [concepts](../../../../docs/product/foundations/concepts.md).
- Package convention: [package architecture](../../../undertakings/open/human-ownership-renewal/PACKAGE-ARCHITECTURE.md). Reset context: [RESET-RECORD](../../../undertakings/open/human-ownership-renewal/RESET-RECORD.md).
- Pre-demolition dossiers recoverable at `8e337b2eeac313f990cd15f4e53374b700c7523d` under `work/designs/open/` (historical input only).

- Carried-over industry guidance: [GUIDANCE](GUIDANCE.md) (advisory, from the owner's ChatGPT notes); cross-cutting: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md).

## To decide in this design

1. Data model: documents, metadata, collections, pins. 2. Access and authorization. 3. Workbench lifecycle and durability. 4. Publication handshake with Campaign (atomic, uncertain-outcome resolution). 5. Search/retrieval minimum. 6. Public surface and first playable slice.

## Status log

- 2026-12-03 — folder created; vision moved here from the Human Ownership Renewal undertaking.
