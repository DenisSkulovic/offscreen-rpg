# ENT-TOOL-01 | Entitlements may own its tables

**Type:** Improvement
**State:** Done
**Blocked:** no
**Parent:** [ENT-PRD-01](../../../../open/entitlements/PROPOSAL.md)
**Target branch:** `main`
**Selected by:** the owner, 2026-12-10 ("if this is necessary, sure. We need this merged"), for exactly the two quality-control entries below.

## Outcome

The dependency and lint rules no longer forbid `packages/commerce/entitlements/src` from reaching the database. Nothing else in the controls changes.

## Requirements

- **Kind of change:** maintenance (adaptive) of the quality controls. The rules being changed encoded the retired pure-evaluator design. The decided Entitlements requirements ([CONTRACT](../../../../../packages/commerce/entitlements/CONTRACT.md), ENT-11) make the package the owner of its own tables, which [stack data](../../../../../.agents/rules/stack-data.md#ownership) requires to live in the package.
- **Requirements built to:** ENT-11 and the data-ownership convention; every other rule unchanged.
- **Open questions:** none.

## Scope

- **In scope:**
  - `.dependency-cruiser.cjs`: remove `^packages/commerce/entitlements/src/` from the `sql-free` rule's sources, and its mention in the rule's comments.
  - `eslint.config.mjs`: remove the entitlements block that applied `interfaceLeafBackendPatterns`, and that pattern list, which has no other user.
- **Out of scope:** every other rule, threshold and allowance; the Entitlements code itself (ENT-REQ-02).
- **Removed or replaced:** the two entitlements purity rules and the then-unused `interfaceLeafBackendPatterns`.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                 |
| ------------- | ----------- | ------------------------------------------------------------------------------------ |
| Product       | unchanged   | Controls carry no product behavior                                                   |
| System        | unchanged   | No system requirement names entitlements purity                                       |
| Component     | unchanged   | ENT-11 already makes Entitlements the owner of its tables (ENT-REQ-02)                |
| Related pages | unchanged   | No rule page names the removed entries                                               |

## Verification plan

- **Acceptance criteria:** on the ENT-REQ-02 tree with these controls, `pnpm lint:deps` and ESLint report no entitlements finding; browser roots and schemas closures stay covered by `sql-free` (a browser-root import of `@offscreen/db` is still refused).
- **Checks:** the target's structure gate with `--allow-control-change <reviewed revision>` at the merge; `pnpm lint:deps`; `npx eslint packages/commerce/entitlements/src`.
