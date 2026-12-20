# MEX-04 | Standalone funded agent

**State:** Done

**Standing:** Landed on `main` 2026-12-20 in the MEX-E1 squash that carries this record, with migration `0030_model_call_cutover`.

## Outcome

A generic agent runs funded model calls through `@offscreen/model-execution` with no story. The test is `packages/ai/model-execution/test/integration/standalone-agent.integration.ts`.

## Requirements

- MEX-21 and the [design's demonstration](../../PROPOSAL.md#demonstration-mex-04).
- It imports no Stories or Story Play package.

## Scope

- The one integration test file and its fixtures.
- No production code, and no demo script.

## Specification impact

None beyond MEX-21.

## Plan

Built in the MEX-02 subtask.

## Verification plan

The test runs on disposable PostgreSQL with Agents' `runTurn`, a local echo tool, the scripted provider and a scripted Usage operation. It checks:

- one reservation, one authorization and one settlement;
- the committed answer;
- a replay that makes no second send and no second charge.

## Footprint

`standalone-agent.integration.ts`: 202 lines. It shares the package's fixtures.

## Progress

3 of 3 PASS, by the developer, at `ba3622c76` and again on the real migration at `40b477311`.
