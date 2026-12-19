# HEALTH-01 | `main` is green by definition, and a red change cannot merge

**Type:** Fix
**State:** Proposed
**Blocked:** D1 (branch protection) is the owner's. The format, lint and dependency-rule part is MONO-FIX-INV.
**Parent:** [Repository health](../EPIC.md)
**Target branch:** `main`
**Selected by:** not selected

## Outcome

- The process rules define **green**: every required CI workflow passes at the exact commit that lands on `main`. A local run is evidence for a branch, not a substitute.
- Code checks and Documentation checks pass on `main`.
- With D1, GitHub refuses a merge to `main` while a required check is red.

## Requirements

- **Kind of change:** requirements change to the process (the Definition of Done and merge rules), plus corrective maintenance of the failing checks.
- **Requirements built to:** the [engineering environment](../../../../docs/system/engineering-environment.md) engineering system; [WORKFLOW Definition of Done](../../../../WORKFLOW.md); [git lifecycle](../../../../.agents/rules/git-lifecycle.md) enforcement points; [verification points](../../../../.agents/rules/verification.md).
- **Open questions:**
  - D1, for the owner.
  - Whether a localized red test may stay open under `verification.md:100` once green is required. **Proposed:** only with a recorded, owner-approved waiver naming the check and its expiry.

## Scope

- **In scope:**
  - The definition of green in WORKFLOW, `git-lifecycle.md` and `verification.md`, replacing "CI is detection only".
  - Adding `test` scripts to `packages/domain/story-play` and `tools/verification`.
  - The unit-test, infrastructure-contract and identity failures in run 50477301672, and the 35 broken links reported by `docs:check`.
  - The required-checks list for D1.
- **Out of scope:** formatting, lint, `lint:deps` and typecheck failures (MONO-FIX-INV); the manifest linter (MONO-06).
- **Investigated source:** CI runs 50477301672 and 50477301677 at `e6c836bb8` ([state](../evidence/ci-and-work-state.md)).
- **Removed or replaced:** the "detection only" wording in `git-lifecycle.md:61`.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                                             |
| ------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Product       | Unchanged   | No product behavior changes                                                                                                      |
| System        | Changed     | `engineering-environment.md` gains the merge gate statement                                                                      |
| Component     | Unchanged   | The failing tests are judged against their existing sets. A failure that shows a stale statement goes to its unit's owner first. |
| Related pages | Changed     | WORKFLOW, `git-lifecycle.md`, `verification.md`, `.githooks/pre-push` comment                                                    |

## Plan

1. Write the definition of green and the gate into the system page and the three rules.
2. Add the two `test` scripts. Run each unit once, and record which Story Play cases fail. Failures are fixed against their statements, never by editing the specification tests.
3. Fix the infrastructure and identity contract failures, each against its unit set.
4. Repair the broken links, pointing each at the page that now owns the fact.
5. After MONO-FIX-INV lands, confirm `main` CI is green, then ask the owner for D1.

## Verification plan

- **Acceptance criteria:**
  - Code checks and Documentation checks succeed on the `main` commit that closes this issue.
  - Negative case: with D1 on, a pull request with a failing check cannot merge.
- **Checks:** `gh run list --branch main`; `pnpm check:structure`.
- **Not assigned here:** e2e and browser suites outside CI (HEALTH-04 reports their trace).

## Footprint

| Lines         | Expected added                           | Expected removed | Actual added | Actual removed |
| ------------- | ---------------------------------------- | ---------------- | ------------ | -------------- |
| Product code  | unknown until the failures are localized |                  |              |                |
| Tests         | small                                    |                  |              |                |
| Documentation | ~60                                      | ~40              |              |                |

## Progress

Proposed. Next: owner selection, and D1.
