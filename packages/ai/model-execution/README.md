# `@offscreen/model-execution`: one funded provider call

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Makes one paid model call, or runs an agent whose steps are paid model calls, under the dispatch and settlement guarantees of [financial integrity](../../../docs/system/financial-integrity.md#required-behavior). A consumer (Story Play, or any server-side code) admits its task and opens and binds its Usage operation, then names its text scope, the lock that serializes that scope's writers, and an `admit` re-check. This package records the call, reserves, authorizes and sends once, settles from the supplier's evidence, and replays or recovers the call from its records.

## Entries

- `@offscreen/model-execution`: `createModelExecutionServices` (`steps.generateStep`, `openCalls`, `reconciliation`), `RECONCILIATION_BUDGET_MS` and the types its callers use.
- Image jobs: `createImageJobServices` (the job's steps, composed with the consumer's hooks), `createStoredImageServices` (reading and disposing of stored images), `createModelExecutionServices(...).imageJobs` (open, list pending by consumer key, queue disposals), `imageJobAllocation`, `imageJobQuote` and the policy constants. The consumer's Workflow adapter calls the steps; this package has no Temporal dependency.
- `@offscreen/model-execution/db`: the `modelCall`, `modelImageJob` and `modelImageJobDisposal` tables, for the migration registry and read-only joins. Only this package writes them.

## Source map

```text
src/
  index.ts          # the public entry
  model-execution.module.ts  # createModelExecutionServices
  funded-call/      # ModelCallService and its steps: record, replay, reserve and authorize,
                    # dispatch, send, the early provider id, and StepService (an Agents step)
  settling/         # finance transactions, settlement of the sent call, charge rules
  open-calls/       # OpenCallService: calls a run never saw the end of
  reconciling-costs/  # estimated costs corrected from the suppliers' records
  telemetry/        # the spans of funded calls
  image-job/        # the funded image job: submission (authorize, dispatch, send), tracking and
                    # completion (deliver), endings, records, stored images and their disposal
  db/               # model_call, model_image_job, model_image_job_disposal
test/integration/   # specification tests in real PostgreSQL with a scripted provider
```

Start reading at `ModelCallService` in `src/funded-call/model-call.service.ts`, then `CallDispatchService` beside it and `CallSettlementService` in `src/settling/`.

## Refuses

Admitting the task, opening the operation, choosing routes and allocations, membership and cancellation policy, what a result means, tool effects and workspaces belong to the consumer. Money belongs to [Usage](../../commerce/usage/README.md), the provider protocol to [Models](../models/README.md), the turn loop to [Agents](../agents/README.md), and text storage and erasure to [Text Versioning](../../foundation/text-versioning/README.md). The package imports no Stories or Story Play code.

## Known gaps

A crash between settlement and `onResult` loses the unused proposals of a cancelled call. This is inherited from Story Play.

## Development

```sh
pnpm --filter @offscreen/model-execution build typecheck lint test
DB_TEST_ADMIN_URL=<disposable loopback superuser URL> pnpm test:integration --filter=@offscreen/model-execution
```

The integration suite creates its own database and applies the real migration history, which creates `model_call`.
