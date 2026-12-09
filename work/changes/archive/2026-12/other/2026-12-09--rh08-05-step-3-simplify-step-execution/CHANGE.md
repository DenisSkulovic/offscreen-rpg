# RH08-05 | Simplify the production model step `stepOperation` (step 3)

**State: BUILT, awaiting independent built-result review (Step 3 of RH08-05; RH08-05 overall is not complete).** No main join is authorized.
**Kind:** implementation (simplification of retained production code).
**Baseline:** `main` `675fd0241`. Branch `change/RH08-05-simplify-step-execution`, worktree `../offscreen-rpg-rh08-05-s3`.
**Integration target:** `main`, standalone squash, on owner authorization only.

## Outcome

`stepOperation(operationId, request, ports, signal)` is one function over five ports. It no longer models Usage: the artificial `bindStep` admission (executor tuple, lease, ordinals, logical, physical and quantity caps, recorded policy), the clock seam and the `attempt-timeout` / `quantity-overrun` / `policy-invalid` paths are gone. Story Play's `generate-step.ts` lost its dummy `bindStep` and its sleep clock.

## Required contract and who owns each part

| Required property                                                           | Owner                                                                                                                                 | Proof                                                                                                                   |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Executor and run fencing; unique attempt id; one attempt in flight          | Story Play `reserveStep` (`lockStepAttempt`, unique `usage_attempt_id`, step row key) and Usage `reserveAttempt`                      | `step-custody.integration.ts` (replay idempotent, concurrent identical reserves, foreign run writes nothing)            |
| Closed operation refuses new work; release vs authorize one winner          | Usage close and `authorizeDispatch` (`operation_closed`)                                                                              | Usage `custody.integration.ts` (close vs authorize, both orders); reserve after close is **not** named by a test        |
| One physical send per authorization; retry only after proven-unsent release | Lane (one send after `authorized`), Story Play `try_not_allowed` and workflow `maxStepTries` (2)                                      | unit `(1)` transient cases; `step-custody.integration.ts` `try_not_allowed`; release-unsent allows try+1                |
| Logical step bound, cumulative tokens                                       | Agents `runTurn` (`maxSteps`, budgets)                                                                                                | Agents turn tests                                                                                                       |
| Money and dispatch caps                                                     | Usage                                                                                                                                 | Usage tests                                                                                                             |
| Settlement before any applicable failure return; uncertain exposure         | Lane                                                                                                                                  | unit `(6)`, `(8)`, contradictory-evidence, authorization-unreleased, unresolved, held                                   |
| Quantity and cost validity                                                  | Lane                                                                                                                                  | unit quantity table; native `test:proposal`                                                                             |
| Cancellation, one deadline, bounded cleanup                                 | Lane: `request.remaining.deadlineAt`, 1 s settle margin, native `setTimeout`/`AbortController`, 10 s cleanup bound (values unchanged) | mocked `setTimeout` and `Date` tests: exact abort time, margin refusal, deadline during reserve, hung call, caller wins |
| Continuation qualification; tool-call identity cross-checks                 | Lane                                                                                                                                  | unit continuation and tool-call tests (kept)                                                                            |

## Deletion inventory

| Where                             | Removed                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `execute-generation.ts`           | `GenerationClock`, `GenerationPolicy`, `LaneExecutor`, `LaneAttempt`, `LaneBinding`, `LaneDenial`, `bindStep` and its lease/ordinal/cap handling, `assertPolicy`, `attemptCapMs`, `attempt-timeout`, `quantity-overrun`, `policy-invalid`, the reflective continuation-marker helpers (now one JSON-form comparison), redundant settlement mappings |
| `execution/index.ts`              | The six type exports above; adds `AttemptRef`                                                                                                                                                                                                                                                                                                       |
| Story Play `generate-step.ts`     | `clock` port, `bindStep` stub with dummy policy; the executor argument. The step deadline is carried in `remaining.deadlineAt`                                                                                                                                                                                                                      |
| Tests retired (modeled admission) | caps and ordinals, quantity cap, lane-side cap check, overrun, incomplete executor, concurrent steps, duplicate attempt id, re-delivered attempt, fresh port sets, recorded policy, non-bound executor, closed/caps, `bindStep` unknown, attempt-cap expiry, "different Run refused" (lane)                                                         |
| Fixtures                          | modeled `bindStep`, ordinals, leases, caps and policy in `agent-turn/fixtures.ts` and `durable/fixture-server.ts`; the fixture's reserve is now the one atomic admission, and `LaneExecutor` is a fixture-local type                                                                                                                                |
| Kept deliberately                 | `native.tokens` (Story Play financial evidence, tracing); Agents-owned `operationRef` and `remaining` token fields; `firstChunkMs` / `chunkMs` in the invoker; the 10 s cleanup bound (abort is not completion); the execution acceptance-before-persistence correction                                                                             |

## Footprint (baseline → built)

| Item                                  | Before |         After |
| ------------------------------------- | -----: | ------------: |
| `execute-generation.ts` lines         |  1,071 |           859 |
| lane unit test lines                  |  1,311 |           829 |
| lane native test lines                |  1,165 |         1,019 |
| Models execution type exports removed |      6 |             0 |
| Diff over 11 files                    |        | +581 / −1,714 |

Unit cases 81 → 71; native `test:proposal` 26 → 24.

## Proof (provider-free)

PASS: Models `typecheck`, `typecheck:proposal`, `typecheck:step-invoker`; lane unit 71/71; `test:proposal` 24/24; `test:step-invoker` 26/26; `test:openrouter` 15/15; `test:agent-turn` 44/44; `test:agent-durable` 29/29 (Temporal CLI 1.10.1); Story Play `typecheck` and unit 420/420; prettier on all changed files; eslint clean except one baseline error (`waitUntil` unused in `agent-turn-durable.test.ts`, present at the base).

Unchanged baseline failures, not touched by this Change: `typecheck:agent-turn` (`fixtures.ts`) and `typecheck:agent-durable` (`activities.ts`) report `LaneNativeRequest` missing `maxOutputTokens` for `StepRequest`.

## Limitations and NOT RUN

- NOT RUN: Story Play `step-custody.integration.ts` and `recovery.integration.ts` and Usage `custody.integration.ts` against a disposable Postgres in this build (no Story Play or Usage source changed except `generate-step.ts`; the tests were not rerun).
- Known gap kept visible: no test names Usage `reserveAttempt` after close (`operation_closed` at reserve). Authorize after close is covered.
- `pnpm check:structure` does not exist at this base, so it was not run.
- Stall policy, Agents architecture and the baseline typecheck defects are unchanged.
- No live or paid provider call.
