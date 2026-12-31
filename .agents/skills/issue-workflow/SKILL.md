---
name: issue-workflow
description: 'Use when you own one whole issue (feature, fix, improvement, documentation, spike or operation) from its baseline through planning, construction or execution, verification, merge and closure. Not for one subtask (implementation) or an unsettled design (design-review).'
---

# Issue workflow

One issue is one independently mergeable, verifiable outcome ([work items](../../../WORKFLOW.md#work-items)). This skill sequences the steps; each step's rules live in the file it links.

1. **Confirm the issue and its authority.**
   - The issue is selected (the column Next of the board, or a direct owner selection), and you are on the actual target branch and HEAD it names.
   - Pick its [rigor level](../../../WORKFLOW.md#rigor-levels). A small settled edit needs no issue. A selection authorizes the issue's routine lifecycle, not its siblings and not live, paid or destructive actions ([decision rights](../../rules/decision-rights.md#completion-and-stop-conditions)).
   - Classify it under the [two kinds of change](../../../WORKFLOW.md#two-kinds-of-change). A requirements change needs its baseline written into the maintained specifications first. A request that needs several pull requests is not one issue: take it through [feature requests](../../references/feature-requests.md) first.

2. **Write the issue.**
   - Write or correct the GitHub issue as the [issues rule](../../rules/github-issues.md#how-an-issue-is-written) says, and tell in it [that work has begun](../../rules/github-issues.md#working-on-an-issue).
   - When the issue adds or moves a responsibility, write its [allocation table](../../rules/architecture-boundaries.md#responsibility-allocation--before-anything-is-specified) and get it independently reviewed before writing any requirement.
   - For delegated or multi-part work, follow [planning](../../references/planning.md): source investigation, mechanism map, dependencies, verification plan, [subtasks](../../references/planning.md#subtasks).
   - One issue is one [pull request](../../rules/pull-requests.md). Estimate its size now; work above the limits becomes several issues, planned as a sequence.
   - Get a [plan review](../../rules/review-policy.md#plan-review) when the rigor level requires one. The issue is Ready when it meets the [Definition of Ready](../../../WORKFLOW.md#work-items).

3. **Do the work.**
   - **Feature, fix, improvement:** delegated work follows [coordination](../../references/coordination.md), and each developer follows the [implementation skill](../implementation/SKILL.md). Otherwise one agent does the following in the issue's worktree:
     - reads the requirements, then the whole mechanism;
     - changes it in place;
     - keeps the [structure gate](../../project/PROJECT.md#commands) green;
     - runs the checks [verification](../../rules/verification.md) assigns.
   - **Documentation:** follow [documentation](../../rules/documentation.md#documentation-issues). A documentation issue never authorizes executable edits.
   - **Spike:** answer the stated question within its time box. Record the finding in its maintained owner or the design proposal it serves. Any code is a prototype, not a deliverable.
   - **Operation:** before any mutating step, verify the exact target and the permission for that environment. Prefer a dry run or read-only preflight. Stop rather than guess if the procedure is stale. If an operation reveals a needed source change, open a separate issue; never fix it inside the operation. Never retry an ambiguous irreversible step without a documented idempotency or reconciliation rule.
   - A material contradiction in the plan goes back to the tech lead.

4. **Verify and review.**
   - Record what ran in the pull request, or for an operation in a comment on the issue: commands, revision, environment, result, and anything NOT RUN.
   - An exit code of zero is not proof of the outcome. Check the observable postcondition.
   - Get the review of the actual diff that the [rigor level](../../../WORKFLOW.md#rigor-levels) asks for before merge, under the [review policy](../../rules/review-policy.md).

5. **Close.**
   - **Removals.** List what was removed and what was kept.
   - **Specifications and findings.**
     - Update the affected specifications, status and source maps under [documentation](../../rules/documentation.md#reconciliation-within-authorized-work).
     - Record lasting findings and deferred gaps with their maintained owner.
   - **Checks.** Run the [document check](../../project/PROJECT.md#commands) and the merge checks.
   - **Merge.** Merge and close under the [Git lifecycle](../../rules/git-lifecycle.md#closing-an-issue).
   - **The issue.** Close it as the [issues rule](../../rules/github-issues.md#closing) says.
   - **Failures and cancellations.**
     - A failed or blocked issue stays open with its exact next action.
     - A cancelled issue records the reason and keeps its unique findings.
   - **Unrun checks.** Never record an unrun check as passed.
   - **Design proposals.** When this issue completes a design proposal's approved increment, close the proposal too.
   - **What comes next.** Nothing starts automatically after closure, except the next issue of a [work session](../../references/delivery.md#before-the-session) that the owner approved.
