# AGT-A02-01 | Disposable task context

**State: DONE at source scope (2026-12-09).** Compact direct Change. [Built-result review 01](REVIEW-01.md): ACCEPT, candidate `76c0dc1a5`. Squash-joined to `main`. Not qualified or deployed.
**Kind:** implementation that removes retired machinery.
**Authority:** owner-ratified A02 (2026-12-09), recorded in [Agents requirements](../../../../../../packages/ai/agents/REQUIREMENTS.md#required-behavior) (Working context) and [agent-core](../../../../../../docs/technical/platform/agent-core.md). Coordinator commission "Agents | Implement A02: disposable task context".
**Integration target:** `main`, squash join.

## Baseline

| Ref                               | SHA                                                                                           |
| --------------------------------- | --------------------------------------------------------------------------------------------- |
| Planner-inspected and branch base | `444f66b6937b0e09c284cc0cc083a9cdd345aa1a`                                                    |
| Worktree / branch                 | `/home/dskul/projects/offscreen-rpg-agents-a02` · `change/agents-a02-disposable-task-context` |

**Custody.** No branch or worktree has unlanded edits to `packages/ai/agents/src/context` or `src/turn`. The `dev-07f` batches and `eng-quality-continuation` are landed or superseded on `main`. The detached `offscreen-rpg-r02-checkpoint` worktree was left untouched.

## Outcome

The model context for a task consists of:

1. trusted instructions;
2. exactly one trusted user wrapper `{mission, input, environment, approvedProcedures}`;
3. every accepted assistant and tool message of the active task, in order.

Generic previous-task history is removed.

**Removed:**

- `CompletedTurn`.
- `normalizeTurn`.
- `WindowInput`, `WindowResult` and the suffix selection in `selectWindow`.
- The history caps: `historyTurns`, `historyBytes`, `suppliedTurnBytes`, `suppliedHistoryBytes`.
- The history refusal codes: `history-scope-changed`, `too-many-turns`, `turn-too-large`, `history-too-large`.
- The completed-turn branch of `walkTurn`.
- `ModelContextInput.completedTurns`, `historyOmitted` and `scopeRef`.
- `ModelContext.retainedTurnCount`.
- The wrapper's `previousTurnsOmitted`.
- `AdmittedTurn.scopeRef`, `historyOmitted` and `completedTurns`, with their admission and forwarding.
- The retired size-refusal entries in `runTurn`.

`scopeRef` had no other use. Story Play derived it only to feed the history mechanism.

**Kept unchanged:**

- Message normalization and the continuation marker.
- Duplicate-call, duplicate-result, orphan and missing-result detection.
- Name matching and role checks.
- Field, aggregate-message, part and serialized-byte caps (`initialBytes` before any step, `stepBytes` after).
- Lower-only overrides, and refusal without truncation.
- Execution phases, limits, identities, effect accounting, terminals and port order.

**Reshaped:** `walkTurn` is now `validateActiveSequence`, with two helpers (`openCalls`, `answerCalls`). `activeWindow` validates the sequence and the aggregate bounds.

**Callers migrated, with no shims:**

- Story Play: `writing/run.ts` and `writing/policy.ts`.
- Agents: test fixtures.
- Models specimens: `agent-turn/fixtures.ts`, `agent-turn-durable.test.ts`, `durable/agent-turn.workflow.ts`.

## Proof

| Command                                                                                                | Result                                                                                                                     |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `turbo run build` for Agents, Models and Story Play dependents                                         | PASS                                                                                                                       |
| `@offscreen/agents` typecheck · unit suite                                                             | PASS · 133/133                                                                                                             |
| `@offscreen/models` typecheck                                                                          | PASS                                                                                                                       |
| `@offscreen/models` `test:agent-turn` (provider-free, network namespace)                               | PASS 44/44                                                                                                                 |
| `@offscreen/models` `test:agent-durable` (pinned Temporal CLI 1.10.1, loopback namespace, 300 s bound) | PASS 29/29                                                                                                                 |
| `@offscreen/models` `typecheck:agent-turn` · `typecheck:agent-durable`                                 | FAIL, 1 error each. Pre-existing: the same `maxOutputTokens` `StepRequest` error occurs on `444f66b69`. Not repaired here. |
| `@offscreen/story-play` typecheck                                                                      | PASS                                                                                                                       |
| `@offscreen/story-play` unit tests                                                                     | 408/413. The same 5 fail on `444f66b69` (live admission and authority tests). Not repaired here.                           |
| `pnpm check:structure` (after `--prune`)                                                               | PASS. The baseline only shrinks: `message-window.ts` complexity 4→3, max-depth 7→0, max-lines-per-function 2→1.            |

**Tests changed.**

- Removed: the suffix-window and disclosure-scope tests, which proved only retired cross-task behavior.
- Adapted to the active task:
  - native shape and the single wrapper;
  - complete retention of several active call/result groups;
  - the negative-sequence matrix, with an injected user message added (`turn-shape`) next to the injected system message;
  - mutation and aliasing.
- Kept: the byte-boundary, lower-only cap, continuation-marker and turn-core terminal, cancellation and effect tests.
- The identity refusal case `scopeRef: undefined` now uses `turnId: undefined`.

## Compatibility

`assembleModelContext` runs inside Workflow code. Its output reaches the `generateStep` Activity input and Story Play's step wire digest.

- **What changes:** the change alters the model-visible wrapper bytes, because `previousTurnsOmitted` is removed. It also changes the internal context and admission types. No persisted schema and no Activity or port order changes.
- **Replay:** Temporal does not compare Activity inputs on replay, so this is not a command-sequence non-determinism. Mixing builds within one attempt is still not allowed. The new code would build different wrapper bytes for the steps after the switch, so the steps of one attempt would differ.
- **Retries:** Story Play's `prepareStableWire` binds each step's wire digest. A retry of an already-scheduled step reuses the recorded Activity input, so it stays stable.
- **Activation:**
  - Ship this under a new `WORKER_BUILD_ID`.
  - Running attempts stay on their PINNED old deployment version until they drain, under Story Play's existing drain obligations.
  - Make the new version current only for new Runs.
  - Never reuse an old build ID for this code.
- **Story Play Workflow inputs:** no input carries the removed fields. `scopeRef` was built in code from `taskId`.

## Remaining

- **Deployment obligation:**
  - Activating this code needs a new `WORKER_BUILD_ID`.
  - Running attempts stay pinned to the old build until they drain.
  - Source integration does not authorize deployment.
- **Review M01, nonblocking local cleanup:** restore plain array copies of `overview` and `hostProcedures` before serialization in `assemble-model-context.ts`.
- **A01:** not started.
- **Pre-existing failures:** the two above belong to their owners.
