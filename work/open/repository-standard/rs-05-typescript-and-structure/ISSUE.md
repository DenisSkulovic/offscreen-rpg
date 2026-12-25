# RS-05 | One way to write a server file and one shape for every package

**Type:** Improvement
**State:** In progress
**Blocked:** no
**Parent:** [Repository standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/rs-standard`
**Selected by:** owner, 2026-12-25, with the epic

## Outcome

One [TypeScript rule](../../../../.agents/rules/typescript.md) fixes the order of a file, what a function's first word promises, and how outcomes, errors, logs and time are written. The [package shape](../../../../.agents/rules/architecture-boundaries.md#packages--standard-internal-shape) fixes every entry, folder and root file, and says what the approved code does.

## Requirements

- **Kind of change:** maintenance of the working rules. No product, system or component requirement changes.
- **Open questions:** the lint rules that hold these sentences change protected quality controls, so they need the owner's yes.

## Scope

- **In scope:** the rules.
- **Out of scope:** the code. Each unit is converted in its own issue, together with its requirement set and its SQL.
- **Investigated source:** the studies of [structure](../evidence/structure-and-boundaries.md), [TypeScript](../evidence/backend-typescript.md) and [overlooked topics](../evidence/overlooked-backend-topics.md).
- **Removed or replaced:** the TypeScript section of the code quality rule; the folders `src/workflows/`, `src/activities/` and `src/adapters/`, which no approved package has or needs; "one to four services", which six packages contradict.

## Specification impact

| Specification | Disposition | Evidence or decision                                  |
| ------------- | ----------- | ----------------------------------------------------- |
| Product       | Unchanged   | No behavior changes                                   |
| System        | Unchanged   | One link follows its target                           |
| Component     | Unchanged   | Sets change with the conversion of their unit         |
| Related pages | Changed     | TypeScript, structure, server, data and quality rules |

## Plan

Write the rules, then ask for the lint rules, then convert unit by unit, providers first.

## Verification plan

- **Acceptance criteria:** no two rules give a different answer; the model example compiles under the repository's strictness.
- **Checks:** `pnpm docs:check`, a compile of the example.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Documentation | 400            | 60               |              |                |

## Progress

The rules are written. The example compiles with strict settings.
