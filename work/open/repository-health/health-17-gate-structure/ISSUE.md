# HEALTH-17 | The structure gate script meets its nested-ternary rule

**Type:** Maintenance (perfective)
**State:** Done
**Blocked:** no.
**Parent:** [Repository health](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-19 "ok so procceed"

## Outcome

`scripts/repo-tools/check-structure.mjs` has no `no-nested-ternary` finding under its own quality lint config. Its behavior, output and exit status are unchanged.

## Requirements

- **Kind of change:** maintenance against the baseline.
- **Requirements built to:** the structure gate's existing behavior ([structure gate](../../../../.agents/rules/code-quality.md#structure-gate)); no requirement changes.
- **Verdict:** the two nested ternaries (key sort comparison, Knip allowance problems) are replaced by small named helpers in the same file.
- **Open questions:** none.

## Scope

- **In scope:** `scripts/repo-tools/check-structure.mjs`.
- **Out of scope:** any rule, threshold, glob, allowance, suppression file, ESLint config or baseline; splitting the file (see Progress).

## Specification impact

| Specification | Disposition | Evidence or decision |
| ------------- | ----------- | -------------------- |
| Product       | unchanged   | no behavior change   |
| System        | unchanged   | no behavior change   |
| Component     | unchanged   | no behavior change   |
| Related pages | unchanged   |                      |

## Plan

1. Replace the sort comparison ternary with a `compare` helper.
2. Replace the nested ternary in the inherited-list problems with a `candidateProblems` helper.

## Verification plan

- **Acceptance criteria:** `eslint -c eslint.quality.config.mjs` on the file reports no `no-nested-ternary`; the gate's output matches before and after apart from the control-change notice; `node --test scripts/repo-tools/check-structure.test.mjs` passes; the stdin invocation works.
- **Not assigned here:** the max-lines finding.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 0              | 0                | 0            | 0              |
| Tests         | 0              | 0                | 0            | 0              |
| Documentation | 45             | 0                | see commit   | 0              |
| Tooling       | 20             | 12               | see commit   | see commit     |

## Progress

Done. `max-lines` (671 > 300) is kept: the gate runs as one file piped from the target ref over stdin (pre-push, `structure.yml`, the merge in git-lifecycle), so a split would let a candidate's modules load under the target's entry. Splitting needs an invocation change, which is not selected.
