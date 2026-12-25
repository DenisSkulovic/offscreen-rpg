# RS-03 | Every requirement set has one strict format, and a check refuses departures

**Type:** Improvement
**State:** In progress
**Blocked:** no
**Parent:** [Repository standard](../EPIC.md)
**Target branch:** `main`
**Branch:** none open; the first part is merged
**Selected by:** owner, 2026-12-25, with the epic

## Outcome

Every unit's `REQUIREMENTS.md` has the same opening, the same twelve sections in the same order and the same form of statement. A section that does not apply says why. `pnpm check:trace` refuses a new departure.

## Requirements

- **Kind of change:** requirements change of the [engineering environment](../../../../docs/system/engineering-environment.md): "Every component requirement set has the one format".
- **Open questions:** none for the format. What filling Interface and Concerns reveals in a unit is a question of that unit.

## Scope

- **In scope:** the [format rule](../../../../.agents/rules/requirement-sets.md), the template, the skill, the check, the one file name `REQUIREMENTS.md`, and Pricing, Entitlements, Models and Text Versioning as the first converted sets.
- **Out of scope:** the other sets. Each is converted with the code of its unit, so no unit is opened twice.
- **Investigated source:** the [study](../evidence/requirements-and-documentation.md) of 55 sets and 1,911 statements.
- **Removed or replaced:** "leave out any that would be empty" for units, three `CONTRACT.md` names, a requirements section in a README, and the copy of the statement rules in the skill.

## Specification impact

| Specification | Disposition | Evidence or decision                                                              |
| ------------- | ----------- | --------------------------------------------------------------------------------- |
| Product       | Unchanged   | No behavior changes                                                               |
| System        | Changed     | Engineering environment: one new statement                                        |
| Component     | Changed     | DOC-9 loses the retired file name; four sets take the format                      |
| Related pages | Changed     | Documentation, technical documentation, repository structure, the component skill |

## Plan

The requirement and the format, then the check with a refused case for each departure, then the check's code, then the first sets.

## Verification plan

- **Acceptance criteria:** a set in the format passes; each departure the requirement names is refused in a set that adds it, and reported in one that has it on the target.
- **Checks:** `check-trace-format.integration.ts`, the other trace witnesses, `pnpm docs:check`.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 250            | 5                |              |                |
| Tests         | 200            | 5                |              |                |
| Documentation | 450            | 170              |              |                |

## Progress

The rule, the check and four sets are built. 55 sets had 1,696 departures when the check was written; they are reported and do not block, and a new one is refused.

The first part, with the foundation packages, is on `main` since 2026-12-25 (6e612a624c). The issue stays in progress until the remaining units are converted.

## Verification record

| Check                                            | Result               |
| ------------------------------------------------ | -------------------- |
| 24 refused and accepted cases, without the check | FAIL                 |
| The trace witnesses with it                      | PASS, 82 cases       |
| `check:trace` against `origin/main`              | PASS, no new finding |
