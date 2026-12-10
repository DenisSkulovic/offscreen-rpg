# Technical documentation restructure | design proposal

**Standing:** inventory stage, 2026-12-10. The owner chose to restructure the technical documentation into the shape of the [technical documentation rule](../../../.agents/rules/technical-documentation.md): shape first, refine package requirements later.

## Why

`docs/system/` holds 23 pages organized by technology and service, mixed with evidence, standing and retired designs, in the legacy player/game vocabulary. The rule requires ten technology-neutral concern documents, with unit guarantees in each unit's requirements, choices in decision records, design in the architecture description and procedures in runbooks.

## Approach

1. **Inventory.** Every section has a row in the [harvest ledger](HARVEST.md) with its proposed destination.
2. **Owner decisions** on the rows marked `OWNER:`.
3. **Draft** the ten concern documents and the unit requirement sets that receive content, directly in place; move the remaining content to its other homes.
4. **Cutover.** Remove `docs/system/platform/`, rewrite the router, repoint links, archive this item.

Requirement content moves with light edits only. Validating it against source is the later package-by-package refinement.
