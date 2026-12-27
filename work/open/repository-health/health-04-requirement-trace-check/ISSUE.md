# HEALTH-04 | Every requirement statement and every test name each other, checked

**Type:** Improvement
**State:** Done
**Blocked:** no (HEALTH-01 is done).
**Parent:** [Repository health](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-19 (whole epic)

## Outcome

`pnpm check:trace`, run in CI, reports for every unit with a requirement set:

1. a statement that is not `(not built)` and has no test whose title begins with its ID, and no `(inspection)`, `(analysis)` or `(demonstration)` method;
2. a test title citing an ID that does not exist;
3. a `(not built)` statement with no expected-failure test (`todo` in `node:test`, `it.fails` in Vitest) naming it, and an expected-failure test whose statement is not marked;
4. a unit (every workspace in `pnpm-workspace.yaml`, and every infrastructure unit with a README) with no requirement set, or whose README does not link its set in its first lines;
5. a set link (to product, system, source or another set) that does not resolve.

Untraced tests, meaning those with no ID, are reported per unit. They are leads, not errors: implementation tests are legitimate.

## Requirements

- **Kind of change:** requirements change to the process (the trace rules become a tool-enforced check), plus new tooling.
- **Requirements built to:**
  - [tests are specification](../../../../.agents/rules/verification.md#tests-are-specification);
  - [requirement sets](../../../../.agents/rules/documentation.md#requirement-sets);
  - [component requirements self-audit](../../../../.agents/skills/component-requirements/SKILL.md#self-audit) items 11 to 15;
  - the strict enforcement decision of 2026-12-11: land at full strength, report existing violations, never baseline them.
- **Open questions:**
  - Whether rules 1 to 5 block at landing (consistent with the strict decision) or after the per-unit fixes. Recommended: rules 2, 3 and 5 block at landing, because their fixes are mechanical. Rules 1 and 4 block per unit as each unit's conformance issue closes.
  - Whether e2e journeys cite product requirement IDs. Product pages carry none today.

## Scope

- **In scope:**
  - The check script, reusing the ID grammar `- **PFX-n**`.
  - Its CI step.
  - Unifying the three set names (`REQUIREMENTS.md`, `CONTRACT.md`, README section) to `REQUIREMENTS.md`, if the owner agrees: the check then knows where to look.
- **Out of scope:** fixing each unit's findings, which are routed per unit to [component requirements](https://github.com/DenisSkulovic/offscreen-rpg/blob/bd9e61fc0827f7ebf261e61a33d7f1cb8e3be902/work/open/component-requirements/EPIC.md) with the [unit reports](../evidence/) as their lists.
- **Investigated source:** the three unit reports at `e6c836bb8`.
- **Removed or replaced:** nothing.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                    |
| ------------- | ----------- | ------------------------------------------------------------------------------------------------------- |
| Product       | Unchanged   | No product behavior changes                                                                             |
| System        | Changed     | `engineering-environment.md` gains the trace check under the engineering system                         |
| Component     | Unchanged   | Sets are read, not changed. Their defects go to their owners.                                           |
| Related pages | Changed     | `verification.md`, the component requirements skill: the self-audit items the check now enforces say so |

## Plan

1. Write the check report-only, and publish its first report as the per-unit fix list.
2. Land rules 2, 3 and 5 as blocking after their mechanical fixes.
3. Turn rules 1 and 4 on per unit as each conformance issue closes.

## Verification plan

- **Acceptance criteria:**
  - On fixtures, each rule refuses its case and passes the corrected one.
  - On `main`, the blocking rules pass.
- **Checks:** `pnpm check:trace`; `pnpm check:structure`.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 0              | 0                |              |                |
| Tests         | ~150           | 0                |              |                |
| Documentation | ~30            | ~10              |              |                |

## Progress

Done (landing commit below). `scripts/repo-tools/check-trace.mjs` (`pnpm check:trace`, run by `pnpm docs:check` and so by the Documentation checks workflow), its witness `check-trace.test.mjs` (6/6), the engineering-environment requirement, and the self-audit pointer.

- **Blocking:** a test citing a missing or duplicated ID (0 today), and any finding a candidate adds against `main` (`--target origin/main`, the target tree scanned beside it; 1 s). Existing findings report until fixed, with no allowlist, as the no-hidden-debt rule requires.
- **Reported on `main` today:** rule 1 (statement without test or method) 73, rule 3 (`(not built)` and expected-failure test disagree) 40, rule 4 (unit without a set) 7; untraced tests 1123 in 28 units (leads). Each needs a judgement per statement, so they go to the units' conformance work. `TRACE_VERBOSE=1` lists them.
- **Not rebuilt:** link resolution of the sets; `pnpm docs:links` owns it.
- **Process slip:** the developer wrote the script before its witness, which therefore never failed first.
