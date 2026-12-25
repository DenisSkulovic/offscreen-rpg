# RS-05 | One way to write a server file and one shape for every package

**Type:** Improvement
**State:** In progress
**Blocked:** no
**Parent:** [Repository standard](../EPIC.md)
**Target branch:** `main`
**Branch:** none open; the first part is merged
**Selected by:** owner, 2026-12-25, with the epic

## Outcome

One [TypeScript rule](../../../../.agents/rules/typescript.md) fixes the order of a file, what a function's first word promises, and how outcomes, errors, logs and time are written. The [package shape](../../../../.agents/rules/architecture-boundaries.md#packages--standard-internal-shape) fixes every entry, folder and root file, and says what the approved code does.

## Requirements

- **Kind of change:** maintenance of the working rules. No product, system or component requirement changes.
- **Open questions:** the lint rules that hold these sentences change protected quality controls, so they need the owner's yes.

## Scope

- **In scope:** the rules.
- **Out of scope:** the other units. Each is converted in its own issue, together with its requirement set and its SQL.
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

The rules are written, and the example compiles with strict settings. Pricing, Cache and Entitlements are the first units in the new form: rules only, a connection, and a database.

Promises the conversion added because the code already kept them and nothing said so: MOD-88 (a cost in evidence is text), TV-81 (a database error reaches the caller), CA-35 (a message published during a gap is lost). The time of a feature's last change is now a `Date` and no longer text. One was corrected to the code: Text Versioning's TV-28 had promised a full frame beside every delta, and a small delta has none (TV-79).

The first part, with the foundation packages, is on `main` since 2026-12-25 (6e612a624c). The issue stays in progress until the remaining units are converted.

## Verification record

| Check                                                 | Result                |
| ----------------------------------------------------- | --------------------- |
| Entitlements: the new unit cases against the old code | FAIL, 31 of 70        |
| Entitlements: unit and database tests                 | PASS, 70 and 12 cases |
| Pricing: the new unit cases against the old code      | FAIL, 5 of 5          |
| Cache: the new unit cases against the old code        | FAIL, 43 of 62        |
| Cache: unit tests and a real Redis                    | PASS, 62 and 10 cases |
| Pricing and Billing: unit tests                       | PASS, 5 and 145 cases |
| Billing, and the API over it: database tests          | PASS, 20 and 8 cases  |
