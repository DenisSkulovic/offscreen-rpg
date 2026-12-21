# Test-driven development | the only way any change is built

**Owns:** the order in which every change is built (requirement, failing specification test, code), the evidence that the order was kept, and what a coordinator or reviewer does when it was not. **Does not own:** what a specification test is and how it is written ([verification](verification.md#tests-are-specification)), the two kinds of change ([process model](../../WORKFLOW.md#two-kinds-of-change)), the commit message format ([commit policy](git-commits.md)).

**This repository is built test-driven, and only test-driven. No other method is permitted, for any change, of any size, by any role or client, under any urgency. This is not optional and has no exceptions.**

The requirement text is the specification in human language. The specification test is the same specification in code. The code is an artifact derived from both, so it is written last. A change built in any other order has failed, even when it works, and is not accepted.

## The cycle

1. **Requirement.** Read the statements that own the behavior. Decide whether they change. If they do, edit them first, in place, and change nothing else in that step. If they stay valid, name them: they are what the change is judged against.
2. **Red.** Write or change the specification test of each changed or named statement. Run it against the code as it is now. It must fail, and fail for the reason the statement names: not a typo, an import error or a broken fixture. A test that passes before the code changes proves nothing: rewrite it until it fails for the right reason.
3. **Green.** Only now touch the code. Make the smallest change that makes those tests pass while every other requirement still holds.
4. **Refactor.** Simplify with every test green. No specification test changes in this step; if one has to, the requirement is changing, so go back to step 1.

Repeat the cycle for each statement. "I already know the fix" does not skip step 2: the failing test is what shows the fix is the right one.

## Evidence

- **Three commits, in order:** the requirement change; the tests, whose Evidence names each test that FAILS against the unchanged code and why; the code, whose Evidence names them passing. Never mix two of these layers in one commit, a work-in-progress commit included.
- **A handoff names, per statement, the failing run and the passing run** (the [subtask verification record](../references/planning.md#subtask-verification-record)).
- **No failing run, no acceptance.** A coordinator or reviewer who receives a change without it returns the change. Do not accept it "this once", and do not quietly repair it.
- **When a step was skipped, say so plainly, then do it now.** Run the new and changed tests against the base code (a scratch worktree of the base with the branch's tests copied in) and record what fails. A test that does not fail there gets rewritten.

## What never changes the order

- **Size.** A one-line fix, a label, a colour, a copy change.
- **Source and urgency.** A complaint from the owner in conversation, a demo tonight, a red build.
- **Removal.** Retiring a capability is a requirements change. Its statements retire first, and the tests that proved them go with them. A new test asserts the absence (the screen no longer offers it, the export map no longer names it) and fails while the capability is still there.
- **Kind of artifact.** Documentation, the harness, tooling, configuration, infrastructure and migrations each have requirements and tests, and the same order applies.
- **Budget.** If the whole cycle does not fit an agent's budget, the subtask is too large. Split it; never shorten the cycle.

The one change with no red step is one that changes no behavior: a private rename or an internal refactoring. Its judges are the unchanged specification tests, green before and green after. If any of them has to change, it is not that kind of change.

## Examples

These show the thinking and the steps. Their product details are illustrations, not requirements.

**A defect reported in conversation.** The owner says: "after I pick an option, the buttons stay disabled until I click something else."

- Thinking: which statement owns "the options become available when the next passage is ready"? It exists and is still right, so this is a defect against an unchanged requirement. Which specification test should have caught it? None covers "a change notice arrives, the screen updates without another action". The missing test comes first.
- Steps: name the statement. Commit the test that delivers a notice and expects enabled options; it is red, because the options stay disabled. Find the cause and fix it. Commit the fix; the test is green.
- Wrong: open the subscriber, spot the missing permission, fix it, then add a test that passes on the first run. That test never showed it could catch the defect.

**A quick UI change.** The owner says: "remove the dollar amounts from the start form."

- Thinking: is showing the amount required? Read the policy that owns it. It says the screen shows the step's maximum cost, so the requirement itself changes. That makes this a requirements change, not a tweak.
- Steps: rewrite the policy and every component statement that repeats it, and commit only that. Turn the tests that asserted the amount into tests that assert no amount appears. Run them: red, because the amount is still shown. Commit them. Remove the amount from the code; green. Commit.
- Wrong: delete the text from the component, watch the old tests fail, and "update" them to match the new screen. The tests then follow the code, and the policy still requires the amount.

**Retiring a capability.**

- Thinking: the capability has product statements, component statements in several units, persisted data and tests. Each unit gets the cycle, providers before consumers.
- Steps, per unit: retire or rewrite the statements and commit. Delete the tests of retired statements, change those of rewritten ones, and add a test that the capability is absent. Run them against the unchanged code: the absence test is red. Commit the tests. Delete the code and migrate the data; green. Commit.
- Wrong: delete code and tests together, reword the statements at the end and commit everything at once. A reworded statement can lose its "never" and come to mean the opposite, and no test notices, because no test ever failed against the old code.

**A change to the rules themselves.** The owner orders a new binding rule for agents.

- Steps: change the harness requirement that names what `AGENTS.md` must state and commit it. Add the harness test that checks for it; it is red, because the rule is not there. Commit the test. Write the rule; green. Commit.

**An internal rename.** Nothing observable changes. Run the unit's specification tests before (green), rename, and run them after (green). No requirement or test changes. Had one needed to change, this would not have been a rename.

## For coordinators

- Brief every subtask with its statements and this cycle, and require the three commits and the failing run in its record.
- Size subtasks so the whole cycle fits the agent's budget. An agent that runs out of turns mid-way is a planning defect, not a reason to accept a shortened cycle.
- Before merge, check the branch's history: requirement commits, then test commits with failing evidence, then code commits, unit by unit.
