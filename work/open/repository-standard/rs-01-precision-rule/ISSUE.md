# RS-01 | The owner's standard of precision is a binding rule, with an index of the one format each

**Type:** Documentation
**State:** In progress
**Blocked:** no
**Parent:** [Repository standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/rs-standard`
**Selected by:** owner, 2026-12-25

## Outcome

Every coding agent reads at session start that this repository is built like a microwave: one strict specification, one format, identical units. The [engineering precision rule](../../../../.agents/rules/engineering-precision.md) says what follows from it and where the one format of each kind of artifact is.

## Requirements

- **Kind of change:** requirements change of the harness: AH-36 in the [harness requirements](../../../../.agents/REQUIREMENTS.md).
- **Open questions:** none. The owner ordered the analogy recorded on 2026-12-25.

## Scope

- **In scope:** the rule, its place in `AGENTS.md` and the file index, and its check.
- **Out of scope:** the formats themselves. The other issues of the epic change those and update the index.
- **Removed or replaced:** the analogy in passing in the requirements law of `AGENTS.md`.

## Specification impact

| Specification | Disposition | Evidence or decision             |
| ------------- | ----------- | -------------------------------- |
| Product       | Unchanged   | No behavior changes              |
| System        | Unchanged   | No guarantee changes             |
| Component     | Changed     | AH-36 is added                   |
| Related pages | Changed     | `AGENTS.md`, `.agents/README.md` |

## Plan

The harness requirement, its failing check, then the rule, one commit each.

## Verification plan

- **Acceptance criteria:** the harness check for AH-36 fails before the rule exists and passes after; `AGENTS.md` stays within AH-33.
- **Checks:** `pnpm docs:check`.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 0              | 0                | 0            | 0              |
| Tests         | 30             | 0                | 29           | 0              |
| Documentation | 100            | 5                | 90           | 5              |

## Progress

Built. It lands with the epic's first landing.

## Verification record

| Check                                      | Result                                                       |
| ------------------------------------------ | ------------------------------------------------------------ |
| AH-36 against the harness without the rule | FAILS, both cases, and AH-4 for the link to the missing file |
| `harness.check.ts` with the rule           | PASS, 27 cases                                               |
