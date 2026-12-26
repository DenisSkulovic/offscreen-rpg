# HEALTH-20 | A change that breaks a running Story Play workflow fails a test

**Type:** Improvement
**State:** Proposed
**Blocked:** no
**Parent:** [Repository health](../EPIC.md)
**Target branch:** `main`
**Branch:** none yet
**Selected by:** not selected

## Outcome

A recorded history of each Story Play Workflow is replayed by a test, and a change that a running Workflow could not survive fails it.

## Requirements

- **Kind of change:** maintenance.
- **Requirements built to:** SP-50, SP-110 and SP-214 of [Story Play](../../../../packages/domain/story-play/REQUIREMENTS.md), and the Workflow row of the [integration testing rule](../../../../.agents/rules/integration-testing.md), which lists the replay of a recorded history.
- **Open questions:** whether a broken replay is answered by a patched id or by letting the old Workflows end first.

## Findings

Story Play has no such test. Found in [FE-18](../../frontend-standard/fe-18-server-es-modules/ISSUE.md), which replayed histories by hand.

Six histories were recorded there from the build of `4c5c875775`, on a Temporal development server with stand-in Activities, and are kept in [evidence](evidence/); the name of the recording process is replaced. No text of a story is in them.

| History               | What ran                                          |
| --------------------- | ------------------------------------------------- |
| `attempt`             | `storyAttemptWorkflow`, ended well                |
| `attempt-open`        | the same, cut off while its Activity ran          |
| `attempt-failed`      | the same, its Activity failing three times        |
| `recovery`            | `storyRecoveryWorkflow`                           |
| `illustration`        | `storyIllustrationWorkflow`: submit, poll, finish |
| `illustration-cancel` | the same, cancelled past its deadline             |

The three `attempt` histories hold the one Activity `attemptRun`, which the Workflow no longer asks for: they must be recorded again before they can be replayed.

All six replayed on the ES module build with `Worker.runReplayHistory`. With one Activity name changed, the two illustration histories were refused.

## Scope

- **In scope:** one integration case in `packages/domain/story-play/test/integration/durable/`, and the histories as its fixtures.
- **Out of scope:** any change of a Workflow; versioning of Workers.

## Plan

Move the histories to the package's fixtures and replay each. State in the case how to record a new one.

## Verification plan

- **Acceptance criteria:** the six replay, and a history with a changed Activity name is refused.
- **Checks and verification points:** the integration suite of `story-play`, and `pnpm check:structure`.
