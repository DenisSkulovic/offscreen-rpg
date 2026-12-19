# SPR-04 T03a | progress

Branch `change/spr-04-t03a`; code in `packages/domain/story-play/src/renewal/attempt/`.

## Built

- `context.ts`: `AttemptContext`, `readAttempt` (attempt, step, operation mode).
- `begin.ts`: `begin(config, attemptId, executionRef)` binds the operation and sets `running` in one finance transaction; same-execution redelivery continues; other states returned.
- `close.ts`: `failAttempt` (failed + reason + `closeOperation(failed)`, one finance transaction; erasure's `cancelled` mark keeps its reason), `holdAttempt`.

- `submit.ts`: `submitBinding(db, context)`: `checkProposal`, workspace files exist, `spoiler-limit` (shared `proposalBeyondSpoilerLimit` in `publication/publish-proposal.ts`, also used by `publish`), all returned as a recoverable refusal; success stores the proposal and sets `sealed` in one statement.
- `cancellation.ts`: `cancelRequested` (attempt no longer `running`, which includes erasure's `failed/cancelled` mark, or `mayPlay` false).
- `turn.ts`: `runStoryteller(deps, context, deadlineAt)`: composes T01's tools plus `submit`, T01's tool runtime as `invokeTool`, T02's `runModelCall` as `generateStep` (unsent calls retried up to 3), maps turn codes to `sealed`/`failed(reason)`/`held`. Cancellation aborts the signal passed to the model call.
- `run.ts`: `runAttempt(deps, attemptId, executionRef, retry)`, `publishSealed` (pending retried with backoff until the run timeout, then left to recovery).
- L5: `admit.ts` opens the Usage operation with deadline = start deadline + work deadline; the turn's deadline is the same instant.

## Reconciliation commit

- Entry: `src/renewal/attempt/index.ts` exports `runAttempt(deps: AttemptDeps, run: AttemptRun)` with `AttemptRun = { attemptId, executionRef, retry: PublishRetry, signal: AbortSignal }`, plus `publishSealed`, `DEFAULT_PUBLISH_RETRY`. The outer signal aborts the turn; the attempt fails `cancelled` and closes its operation.
- Split for the structure gate: `deps.ts`, `model-step.ts`, `step-result.ts`, `turn-result.ts`, `turn-limits.ts`; `begin`, `submit`, `turn` shortened.
- E1 (SP-131 rewritten): migration 0022 and its snapshot gain `story_attempt.cancel_requested_at`; erasure records the request on `running` attempts and fails the others directly; `cancelRequested`, `failAttempt` (reason `cancelled`) and `submit` (will not seal) honor it.
- Sinks in `AttemptDeps` (optional): `diagnostics({activity, phase, attemptId})` around model calls, tool calls and publication; `preview(attemptId, text)` typed but NOT fed (the model call returns whole). `bestEffort` wiring is for the T05 merge.
- Harness adapted: `attempt-driver.ts` builds `AttemptDeps` (route llm/openai, quote 100000, orientation stub) and maps the end; no product hooks. `after_seal` and `before_publish_commit` are a trigger on `story_passage` insert (a failed publication write is a crash); `tool_unknown` is a trigger on `story_tool_call` insert (the turn reads a throw as unknown). The trigger function now returns `new` (it returned null, which would have dropped rows). Harness passes `config` to the driver.

## Not built

- Temporal workflow, activity and `./worker` entry (other lane).
- `orientation` text comes from the composition root (harness stub only).
- `recoverAttempts` (T04): the driver loads it dynamically from the attempt index.
- Fault `tool_unknown` on the terminal call is not distinct from a failed record of the submit.
- Preview feed; `bestEffort` wiring.

## Findings

- The turn deadline is start deadline + work deadline; a separate start window in the policy would tighten it.
- NOT RUN: every database suite and the spec suites against the attempt.

## Verification

Story Play typecheck PASS; spec tsconfig (`--noEmitOnError false`): only the missing T05 `inspection` module; `pnpm build` PASS; legacy unit 437/437; eslint and prettier on changed files PASS; `pnpm check:structure` PASS.
