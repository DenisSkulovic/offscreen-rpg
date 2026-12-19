# HEALTH-03 | Work records are checked, not trusted

**Type:** Improvement
**State:** Done
**Branch:** `change/health-03-work-check`
**Blocked:** no.
**Parent:** [Repository health](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-19 (whole epic)

## Outcome

`pnpm check:work`, run in `docs:check`, refuses each of these:

- a folder under `work/open/` without exactly one record (`INITIATIVE.md`, `PROPOSAL.md`, `EPIC.md` or `ISSUE.md`);
- a record whose first `**State:**` line is not a value of its type's state enum;
- a top-level item under `open/` in a terminal state (Done, Cancelled, Superseded), or a nested Done item whose parent is closed;
- a row in the `work/README.md` Open table that does not match the top-level folders and their states;
- an `ISSUE.md` missing the template's required headings once its state is In progress or later;
- an issue record that is not Done although its branch has been merged into `main`, when the record names the branch.

Today's drift is reconciled at the same time.

## Requirements

- **Kind of change:** requirements change to the process (state enums for every record type, the required fields), plus new tooling.
- **Requirements built to:** [WORKFLOW](../../../../WORKFLOW.md) work items and states; [work layout](../../../README.md); [issue record template](../../../../.agents/skills/issue-workflow/assets/issue-record.md).
- **Open questions:** none. The owner approved D3 (STATUS.md is a short page that the check keeps fresh; session minutes only on an unfinished hand-off), and Done stays inside its open epic, with WORKFLOW and the Git lifecycle corrected.

## Scope

- **In scope:**
  - The state enum for proposals, epics and initiatives (WORKFLOW defines issue states only). The State line becomes the enum value alone, with qualifiers on the next line.
  - The check itself.
  - Reconciling the current drift:
    - SPR-01 to SPR-06 still read `planned`;
    - cancelled SPG-01 and superseded GRAF-D01-04 are still under `open/`;
    - the leftover `open/domain-capabilities/`;
    - the four missing Open-table rows;
    - the stale STATUS.md;
    - the two Story Play worktrees and branches, which are removed only with the SPR-E1 closure.
- **Out of scope:** rewriting archived records (they are records). The meaning of any item's state: each owner decides its own.
- **Investigated source:** `work/open/**` at `e6c836bb8` ([state](../evidence/ci-and-work-state.md), [procedures](../evidence/procedures.md) findings 3 to 8).
- **Removed or replaced:** the template sections nobody fills, if the owner prefers deletion to enforcement.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                 |
| ------------- | ----------- | ------------------------------------------------------------------------------------ |
| Product       | Unchanged   | Work records are not product                                                         |
| System        | Unchanged   | No guarantee of the system changes                                                   |
| Component     | Unchanged   | The DOC set in `docs/test` gains the check's statements if the owner places it there |
| Related pages | Changed     | WORKFLOW states, `work/README.md`, issue template, STATUS.md, session rule           |

## Plan

1. Write the state enums and the Done rule.
2. Write the check report-only, and list every refusal.
3. Reconcile each refusal with its item's owner record.
4. Make the check blocking in `docs:check`.

## Verification plan

- **Acceptance criteria:**
  - The check passes on the reconciled tree.
  - Negative case: fixtures fail for a missing record, an unknown state, a terminal state under `open/` and a missing table row.
- **Checks:** `pnpm docs:check`.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 0              | 0                |              |                |
| Tests         | ~80            | 0                |              |                |
| Documentation | ~100           | ~150             |              |                |

## Progress

Built on `change/health-03-work-check`; not landed.

- Statements WK-9 to WK-15 in [work requirements](../../../REQUIREMENTS.md), proved by spec tests in `work/test/work.test.mjs` (fixture trees, one failing case per refusal).
- `pnpm check:work` (`scripts/repo-tools/check-work.mjs`), run first in `docs:check`.
- State enums in WORKFLOW (issue states gain Superseded; proposals are Exploring, Baselined, Done, Cancelled, Superseded); the State line is the value alone.
- The issue template gains an optional `**Branch:**` line. The merged-branch check (WK-14) sees a branch that is a strict ancestor of `main`; a squash merge leaves the branch unmerged by Git's test, so it does not fire for squashed branches.
- STATUS.md rewritten as a short page with an `**As of:**` date (at most 30 days old); session minutes are written only on an unfinished hand-off.
- Reconciled: every open record has a valid State line, SPR-01 and SPR-02 read Ready and SPR-03 to SPR-06 Proposed, HEALTH-06 reads Done, the SPG-D01 folder is archived as Superseded (its links rewritten), the Open table lists the three missing rows. `open/domain-capabilities/` was already gone.
- Not done: the two Story Play worktrees and branches stay until the SPR-E1 closure.

**Coordinator corrections before landing:** SPR-01 to SPR-06 are Done, not Ready or Proposed: each joined the renewal, merged to `main` in `e6c836bb8`, with only the epic's acceptance pending. SPG-D01's archive follows owner decision D6. WK-14 does not see squash merges, which is how this repository lands; it catches only a merged branch named in an open record. The new STATUS text was written from the previous page and not re-verified line by line.
