# MONO-REQ-02 | The strict enforcement target is the approved baseline

**Type:** Documentation
**State:** Done
**Blocked:** no
**Parent:** [Strict enforcement](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11

## Outcome

The engineering environment requirements state the strict target: strictest presets on all code, every tool-decidable convention enforced, one workspace shape, every file checked, one tool per architecture law, and no tolerated-violation records. The owner approved the text on 2026-12-11.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:** [engineering environment: engineering system, invariants, best effort, not required](../../../../docs/system/engineering-environment.md).
- **Open questions:** none; the owner settled the debt policy on 2026-12-11 (report everything, suppress nothing, fix afterwards).

## Scope

- **In scope:** `docs/system/engineering-environment.md`; the D-tier deviation rule and the test-runner convention in `.agents/rules/code-quality.md`.
- **Out of scope:** any control, configuration or code change (MONO-02 onward). The structure gate section of code quality keeps describing the built gate until MONO-07 changes it.
- **Removed or replaced:** "where the cost is proportionate", per-unit inherited-debt and unused-code allowances, and the best-effort report of debt in touched files leave the requirements.

## Specification impact

| Specification | Disposition   | Evidence or decision                                                                                                                                                                                                           |
| ------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Product       | Unchanged     | Engineering system only; no product behavior                                                                                                                                                                                   |
| System        | Changed       | Engineering environment: Strict checking, Conventions are enforced by tools, One way to do each recurring thing, Every file is checked, Architecture laws, No hidden debt, Quality admission, invariant No check inherits debt |
| Component     | Unchanged now | `@offscreen/config` requirement set is written by MONO-06                                                                                                                                                                      |
| Related pages | Changed       | Code quality: D-tier deviation, Vitest as the one runner                                                                                                                                                                       |
