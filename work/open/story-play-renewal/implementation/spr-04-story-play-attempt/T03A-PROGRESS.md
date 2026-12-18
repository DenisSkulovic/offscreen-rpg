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

## Not built
- Temporal workflow, activity and `./worker` entry; harness `storyteller`/`runAttempt` (T03b owns harness.ts).
- `orientation` (instructions and first message from the capture) is injected by the composition root; no Storyteller prompt text is built here.
- Erasure still marks attempts `failed/cancelled` directly (SPR-03); the attempt reads that as the cancellation request and `failAttempt` closes the operation. An erased story's attempt in `running` that is mid-call settles through T02's `attemptClearance`.
- Fault points (`before_send`, `record_input_fails`, `cancel`) are not wired.

## Findings
- Gate: `pnpm check:structure` FAILS on one eslint error, T02's `settleAttempt` restriction in `model-call/settle.ts` (protected control, needs the tooling issue); the 'Structure changed' lines are legacy files and document-collections `read.ts` (T01's DC-102), informational.
- The turn deadline is start deadline + work deadline, so an attempt started on time may run up to twice `deadlineMs` after admission; a separate start window in the policy would tighten it.
- No database suites run (not allowed in this task).
