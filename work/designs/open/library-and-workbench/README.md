# Superseded | combined Library and Workbench vision

**Disposition (2026-12-05):** Owner-directed Wave V split. The active successor investigations are [LIB-D01 Generic Library](../library/README.md) and [WSP-D01 Generic Workspace](../workspace/README.md), provisionally platform-family capabilities. This path is retained only as an inbound-link compatibility and historical-input location; it is not an active Design, not an assignment and must not be dispatched. Exact original: `737b5d7c877486ce3d47834652d766c94ab58e00:work/designs/open/library-and-workbench/`. Preserve the vision, guidance and API expectations below as historical consumer requirements, not a joint package blueprint. The new designers must reconcile canonical contracts and carry safety requirements forward; no prior accepted product requirement is silently revoked.

## Historical entrypoint (before split)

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
