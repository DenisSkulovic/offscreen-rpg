# Test-driven development | the only way any change is built

**Owns:** the order in which every change is built (requirement, failing specification test, code), the evidence that the order was kept, and what a coordinator or reviewer does when it was not. **Does not own:** what a specification test is and how it is written ([verification](verification.md#tests-are-specification)), the two kinds of change ([process model](../../WORKFLOW.md#two-kinds-of-change)), the commit message format ([commit policy](git-commits.md)).

**This repository is built test-driven, and only test-driven. No other method is permitted, for any change, of any size, by any role or client, under any urgency. This is not optional and has no exceptions.**

The requirement text is the specification in human language. The specification test is the same specification in code. The code is an artifact derived from both, so it is written last. A change built in any other order has failed, even when it works, and is not accepted.

## The cycle

1. **Requirement.** Read the statements that own the behavior. Decide whether they change. If they do, edit them first, in place, and change nothing else in that step. If they stay valid, name them: they are what the change is judged against. If no statement owns the behavior, the gap goes to the requirement's owner before anything else.
2. **Red.** Write or change the specification test of each changed or named statement. Run it against the code as it is now. It must fail, and fail for the reason the statement names: not a typo, an import error or a broken fixture. A test that passes before the code changes proves nothing: rewrite it until it fails for the right reason. Where the code already does what the test asserts (a missing test for behavior that is built), red comes from the base before that behavior existed, or from a temporary mutation of the code under test that the test must catch; record which, and revert the mutation. A statement verified by `(inspection)`, `(analysis)` or `(demonstration)` ([verification methods](verification.md#tests-are-specification)) records that verification in place of red and green.
3. **Green.** Only now touch the code. Make the smallest change that makes those tests pass while every other requirement still holds.
4. **Refactor.** Simplify with every test green. No specification test changes in this step. If one has to, either the requirement is changing (go back to step 1) or the test was coupled to the implementation: rewrite it against its statement and say so in the handoff.

Repeat the cycle for each statement. "I already know the fix" does not skip step 2: the failing test is what shows the fix is the right one.

## Evidence

- **Three commits per unit, in order:** the requirement change; the tests, whose [`Evidence:` trailer](git-commits.md#format) names each test that FAILS against the unchanged code and why; the code, whose `Evidence:` names them passing. Several statements of one unit (a package, app, tool or the harness) may share these three commits; a change across several units repeats them per unit, providers before consumers. Never mix two of these layers in one commit, a work-in-progress commit included. The issue lands with a merge commit, never a squash ([merge](git-lifecycle.md#pull-request-to-main)).
- **A handoff names, per statement, the failing run and the passing run** (the [subtask verification record](../references/planning.md#subtask-verification-record)).
- **No failing run, no acceptance.** A coordinator or reviewer who receives a change without it returns the change. Do not accept it "this once", and do not quietly repair it.
- **When a step was skipped, say so plainly, then do it now.** Run the new and changed tests against the base code (a scratch worktree of the base with the branch's tests copied in) and record what fails. A test that does not fail there gets rewritten.

## What never changes the order

- **Size.** A one-line fix of a defect. A label, a colour or a copy change that a statement or a specification test holds. Only a [small](../../WORKFLOW.md#rigor-levels) change has no red step.
- **Source and urgency.** A complaint from the owner in conversation, a demo tonight, a red build.
- **Removal.** Retiring a capability is a requirements change. Its statements retire first, and their tests follow the [retirement table](verification.md#retiring-code-and-its-tests): a guarantee that is still required keeps or transfers its test. A new test asserts the absence (the screen no longer offers it, the export map no longer names it) and fails while the capability is still there.
- **Kind of artifact.** Documentation, the harness, tooling, configuration, infrastructure and migrations each have requirements and tests, and the same order applies.
- **Budget.** If the whole cycle does not fit an agent's budget, the subtask is too large. Split it; never shorten the cycle.

The one change with no red step is one that changes no behavior: a private rename, an internal refactoring or a [small](../../WORKFLOW.md#rigor-levels) change. When it adds, removes, renames or repurposes a folder, the package's [folder list](service-structure.md#the-folder-list) is edited and committed first, and `pnpm check:trace` refuses the code until it matches. Its judges are the unchanged specification tests, green before and green after. If one of them has to change what it asserts, it is not that kind of change.

## Examples

These show the thinking and the steps. Their product details are illustrations, not requirements.

**A defect reported in conversation.** The owner says: "after I pick an option, the buttons stay disabled until I click something else."

- Thinking: which statement owns "the options become available when the next passage is ready"? It exists and is still right, so this is a defect against an unchanged requirement. Which specification test should have caught it? None covers "a change notice arrives, the screen updates without another action". The missing test comes first.
- Steps: name the statement. Commit the test that delivers a notice and expects enabled options; it is red, because the options stay disabled. Find the cause and fix it. Commit the fix; the test is green.
- Wrong: open the subscriber, spot the missing permission, fix it, then add a test that passes on the first run. That test never showed it could catch the defect.

**A quick UI change.** The owner says: "drop the last-played date from each row of the story list."

- Thinking: is showing that date required? Read the statement that owns the list. It says each row shows when the participant last took part, so the requirement itself changes. That makes this a requirements change, not a tweak.
- Steps: rewrite that statement and every one that repeats it, and commit only that. Turn the test that asserted the date into a test that asserts no date appears. Run it: red, because the date is still shown. Commit it. Remove the date from the code; green. Commit.
- Wrong: delete the date from the component, watch the old test fail, and "update" it to match the new screen. The test then follows the code, and the requirement still asks for the date.

**Retiring a capability.**

- Thinking: the capability has product statements, component statements in several units, persisted data and tests. Each unit gets the cycle, providers before consumers.
- Steps, per unit: retire or rewrite the statements and commit. Delete the tests of retired statements, change those of rewritten ones, and add a test that the capability is absent. Run them against the unchanged code: the absence test is red. Commit the tests. Delete the code and migrate the data; green. Commit.
- Wrong: delete code and tests together, reword the statements at the end and commit everything at once. A reworded statement can lose its "never" and come to mean the opposite, and no test notices, because no test ever failed against the old code.

**A change to the rules themselves.** The owner orders a new binding rule for agents.

- Steps: change the harness requirement that names what `AGENTS.md` must state and commit it. Add the harness test that checks for it; it is red, because the rule is not there. Commit the test. Write the rule; green. Commit.

**An internal rename.** Nothing observable changes. Run the unit's specification tests before (green), rename, and run them after (green). No behavioral requirement or test changes; a renamed folder has its row in the [folder list](service-structure.md#the-folder-list) renamed first. Had a test needed to change, this would not have been a rename.

## For coordinators

- Brief every subtask with its statements and this cycle, and require the three commits and the failing run in its record.
- Size subtasks so the whole cycle fits the agent's budget. An agent that runs out of turns mid-way is a planning defect, not a reason to accept a shortened cycle.
- Before merge, check the branch's history: requirement commits, then test commits with failing evidence, then code commits, unit by unit. It lands with a merge commit, never squashed, so that history reaches the target.
