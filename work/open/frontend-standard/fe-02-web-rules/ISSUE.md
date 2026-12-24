# FE-02 | The web rules state one conventional shape in checkable sentences

**Type:** Documentation
**State:** Done
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-02-web-rules`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

Three short rules answer three questions: [how web code is shaped](../../../../.agents/rules/stack-web.md), [how it talks to the API](../../../../.agents/rules/web-data.md), [how a screen is built and operated](../../../../.agents/rules/web-interface.md). The wrong examples and stale notes of the single earlier rule are gone.

## Requirements

- **Kind of change:** maintenance of the harness; its requirements ([AH-9, AH-11, AH-29, AH-30, AH-33](../../../../.agents/REQUIREMENTS.md)) are unchanged and judge the result.
- **Open questions:** the three owner decisions in the [epic](../EPIC.md#owner-decisions). The rules hold without them.

## Scope

- **In scope:** the web rules, their routing, and the links of the requirement sets that cite them.
- **Out of scope:** code, lint, and the package requirements the target contradicts. Those change with their code: AW-20 (retry) in FE-05, DS-33 and the caller-shown pending state of Button in FE-04.
- **Removed or replaced:** the styling, data and form parts of `stack-web.md`; the kind `<name>.styles.ts`; the advice to use Server Actions, `useActionState` and `next/image`.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                 |
| ------------- | ----------- | ---------------------------------------------------------------------------------------------------- |
| Product       | Unchanged   | No behavior changes                                                                                  |
| System        | Unchanged   | No guarantee changes                                                                                 |
| Component     | Links only  | Nine web requirement sets cite the section that now states the rule                                  |
| Related pages | Changed     | `AGENTS.md`, `.agents/README.md`, architecture boundaries, code quality, testing, the frontend skill |

## Plan

Write from the five studies, have the result reviewed against the old rule and the installed source, correct, land.

## Verification plan

- **Acceptance criteria:** no protective statement of the old rule is lost; no sentence contradicts a requirement set without a named issue that resolves it.
- **Checks and verification points:** `pnpm docs:check`; independent review.
- **Not assigned here:** enforcement (FE-03).

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 0              | 0                | 0            | 0              |
| Tests         | 0              | 0                | 0            | 0              |
| Documentation | 400            | 150              | 480          | 150            |

## Progress

Done. The review found four High findings (a contradiction with AW-20, two ways to seed a route, a field removal that breaks open tabs, a statement that could be false after an unknown outcome). Three are corrected; the first stays open until FE-05 changes AW-20.

## Verification record

| Check                                                                                  | Result                                                                                                          |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `pnpm docs:check`                                                                      | PASS                                                                                                            |
| Independent review against the old rule, the requirement sets and the installed source | 0 Critical, 4 High, 7 Medium, 4 Low; corrected and confirmed, except the AW-20 contradiction, assigned to FE-05 |
