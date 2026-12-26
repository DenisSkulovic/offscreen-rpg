# <ISSUE-ID> | <one observable outcome>

<!-- Template. Delete these comments and any section that does not apply to the issue's type. Keep the record current: rewrite sections in place, never append corrections. -->

**Type:** Feature | Fix | Improvement | Documentation | Spike | Operation
**State:** Proposed | Ready | Selected | In progress | In verification | Done | Cancelled | Superseded (the value alone; qualifiers go on the next line)
**Blocked:** <no | what is missing and who owns it>
**Parent:** <epic, design proposal or initiative link, or none>
**Target branch:** <`main`, or the branch `implementation/<slug>` of an epic that has one>
**Branch:** <`change/<slug>`, once it exists; `pnpm check:work` refuses a record that is not closed after this branch is merged into `main`>
**Selected by:** <owner and date, or not selected>

## Outcome

<What will be true when this issue is done, stated so it can be shown false. For a spike, the question and its time box.>

## Requirements

- **Kind of change:** requirements change | maintenance (corrective, adaptive, perfective or preventive). See [two kinds of change](../../../../WORKFLOW.md#two-kinds-of-change).
- **Requirements built to:** <exact product, system and component requirement headings. For a requirements change, the baselined headings. For maintenance, the unchanged requirements the result is judged against.>
- **Open questions:** <decisions this issue does not make, and their owners>

## Scope

- **In scope:** <the mechanism, documents or operation this issue owns>
- **Out of scope:** <adjacent work, unapproved decisions and side effects excluded>
- **Investigated source:** <paths, callers and the revision inspected>
- **Removed or replaced:** <what disappears; or what temporarily coexists, with the obligation, its owner and when it goes>

## Specification impact

Every row is either changed, naming the owner and the change, or unchanged, with a concrete reason. "N/A" is not a disposition.

| Specification | Disposition  | Evidence or decision |
| ------------- | ------------ | -------------------- |
| Product       |              |                      |
| System        |              |                      |
| Component     |              |                      |
| Related pages | <dependents> |                      |

A documentation issue also names each file operation it performs (create, split, merge, move, retire) with the old and new heading, and the meaning each moved section must keep.

## Plan

<Approach and order of work. Subtasks, if any, are in `SUBTASKS.md` per [planning](../../../references/planning.md#subtasks).>

## Verification plan

- **Acceptance criteria:** <the normal case and at least one discriminating negative case>
- **Checks and verification points:** <the commands and where each must pass: local, epic branch or main checkpoint; always `pnpm check:structure` for code>
- **Not assigned here:** <heavy verification owned by a named later issue or the test lead>

## Operation details (Operation only)

- **Target and environment:** <exact environment and resource identity; disposable or not>
- **Permission:** <the explicit authorization for migrations, provider spend, destructive or external effects>
- **Procedure:** <preflight, exact commands with working directory, postcondition check>
- **Stop conditions:** <mismatch, timeout or ambiguity that halts the run>

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  |                |                  |              |                |
| Tests         |                |                  |              |                |
| Documentation |                |                  |              |                |

Estimate before building, and split the issue when it is above the [pull request limits](../../../rules/pull-requests.md#size); fill the actuals from `pnpm repo:footprint --base <ref>` at closure.

## Progress

<Current step, the next permitted action, and any blocker. Rewrite in place; do not append a log.>

## Verification record

<What ran: command, working directory, revision, environment, result, and anything NOT RUN with its reason and owner.>

## Closure

- **Specifications reconciled:** <for each affected heading and known dependent: changed with what, or unchanged with why>
- **Removed:** <code, tests and documents deleted>
- **Remaining:** <deferred gaps and the owner that records them>
