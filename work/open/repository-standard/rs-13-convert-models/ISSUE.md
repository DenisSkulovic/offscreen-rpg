# RS-13 | Models follows the one format

**Type:** Refactor
**State:** Done
**Blocked:** no
**Parent:** [Repository standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/convert-models`
**Selected by:** owner, 2026-12-25: bring the backend code to the standard before any new feature

## Outcome

`packages/ai/models` has its requirements, tests and code in the one format, and lint holds it there.

## Requirements

- **Kind of change:** maintenance against [the set](../../../../packages/ai/models/REQUIREMENTS.md), whose first step rewrites the text into the format. What a caller is promised about cost, repetition, unknown outcomes and secrets does not change.
- **Reworded, because the old text contradicted the code:** a possibly sent step that is not accepted and gave no usable token total is `unknown`, and `failed` and `cancelled` give way to it (MOD-14, MOD-16, MOD-56, MOD-116); a deadline that passes before the permit is asked refuses the step (MOD-111); a record above its bound is not taken (MOD-81).
- **Stated for the first time, from what the code and its tests do:** the abort decides over the deadline (MOD-112), the stall bounds (MOD-126), the reasons of an unavailable record (MOD-133 to MOD-141) and the bounds of a USD decimal (MOD-167).
- **Defects found by the split:** the permit check takes any truthy answer for permission, where MOD-43 demands `true`; a stream that fails after a complete reply loses the cost and token counts it stated, where MOD-36 gives them (MOD-168); a step that fails after its reply arrived loses the finish reason (MOD-21) and is `unknown` although the reply gave a token total (MOD-116); an empty tool name passes for a name (MOD-100).
- **Defects found by the new tests:** the adapter's calls are taken for the provider's, though it puts `{}` in the place of an input that is cut off or names a prototype, and drops an unfinished call on `stop` (MOD-175), and its preview is closed like a whole one (MOD-128); a reply without a finish reason, or with one the adapter does not know, is taken for a finished one, and the adapter's own reason is given as the provider's (MOD-14, MOD-123); messages that carry one of two calls twice pass (MOD-103); a stated cost of zero is taken where only cached input has a price (MOD-163).
- **Settled by the tech lead:** `unknown` stays for a reply without a token total (MOD-116), because Model Execution sends neither kind again and knows by itself that a call was cancelled or late. Stream caps that cannot hold are refused when the services are created, not at each step (MOD-93; MOD-94 is retired). What also stops a stream is stated (MOD-169), and so is what a response message and a marked call may not be (MOD-170, MOD-171) and that empty input is `{}` (MOD-172). A call that came without an id of its own is proposed under the adapter's (MOD-174), as it always was. MOD-173 names a gap that stays open: a usage block the adapter cannot read. The source whose cancellation counts is the adapter's stream (MOD-80). The tool choice is always `auto` and no longer asked of the caller (MOD-97).
- **Names:** the codes of a result and of a record are snake_case; `decideCharge`, `buildOpenRouterRouting`, `resolveCharge` and `TransportRefusedError` replace the old names.

## Scope

- **In scope:** the package, and the consumers of what changes: Model Execution, Story Play and the Worker.
- **Out of scope:** what is sent to the provider; values that are stored; the known gaps in the package's README.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                           |
| ------------- | ----------- | ---------------------------------------------------------------------------------------------- |
| Product       | Unchanged   | No participant sees a difference                                                               |
| System        | Unchanged   | [Financial integrity](../../../../docs/system/financial-integrity.md#required-behavior) stands |
| Component     | Changed     | Models: format and split statements; one citation in Story Play                                |
| Related pages | Changed     | Citations in the package's README                                                              |

## Plan

1. The requirement set.
2. The tests in the one form, renamed with the statements they prove.
3. The code and its consumers, until they pass.

## Verification plan

- **Acceptance criteria:** the strict lint, the trace check and every test of the package pass; the unit and integration tests of its consumers pass. No check calls a provider.
- **Checks:** those, then the push checks.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Source        | 500            | 500              | 1166         | 821            |
| Tests         | 1500           | 1500             | 5781         | 3794           |
| Documentation | 350            | 200              | 340          | 179            |

## Progress

- 2026-12-25: started.
- 2026-12-25: the set has 172 statements where it had 86. Strict lint of the package 0. Models 755 unit cases; Model Execution 240 and 18 integration, Story Play 517 and 126, the Worker 159 and 6, Agents 236, the development group 256: all PASS. Of 38 deliberate breaks the tests caught 36 at once; one more after a stronger row, and the last was a second reading of the stream's error that nothing needed, which is removed.
- 2026-12-25: independent review: two High, two Medium and five Low findings, corrected or stated; its confirmation approved the result and named one Medium and two Low cases, which are corrected. No provider was called: a live reply is NOT RUN, and neither are the browser tests here, which CI runs.
