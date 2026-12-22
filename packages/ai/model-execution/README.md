# `@offscreen/model-execution`: one funded provider call

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Makes one paid model call, or runs an agent whose steps are paid model calls, under the dispatch and settlement guarantees of [financial integrity](../../../docs/system/financial-integrity.md#required-behavior). A consumer (Story Play, or any server-side code) admits its task and opens and binds its Usage operation, then names its text scope, the lock that serializes that scope's writers, and an `admit` re-check. This package records the call, reserves, authorizes and sends once, settles from the supplier's evidence, and replays or recovers the call from its records.

## Entries

- `@offscreen/model-execution`: `generateStep`, `settleOpenCalls`, `settleOpenCallsIn`, `everyCallAccepted` and the type `ModelCallInput`.
- Image jobs: `createImageJob` (the job's steps, composed with the consumer's hooks), `openImageJob`, `readJobImage`, `disposeImageJobs`, `drainImageDisposals`, `pendingImageJobs` (by consumer key), `imageJobAllocation`, `imageJobQuote` and the policy constants. The consumer's Workflow adapter calls the steps; this package has no Temporal dependency.
- `@offscreen/model-execution/db`: the `modelCall`, `modelImageJob` and `modelImageJobDisposal` tables, for the migration registry and read-only joins. Only this package writes them.

## Source map

```text
src/
  index.ts          # the public entry
  call.ts           # runModelCall: the per-call sequence and replay
  transitions.ts    # reserve, release and authorize (with the consumer's admit check)
  settle.ts         # settlement and early provider-id reports
  reconcile.ts      # estimated costs corrected from the suppliers' records
  delivery.ts       # the delivery check of an accepted call
  recovery.ts       # settleOpenCalls, settleOpenCallsIn, everyCallAccepted
  step.ts           # generateStep: an Agents step request as a funded call
  store.ts          # the call row, its recorded input and the scope binding
  image-job/        # the funded image job: types (consumer hooks), policy, open/read, authorize,
                    # send, status, finish (store and deliver), fail, disposal, activities
  db/tables.ts      # model_call, model_image_job, model_image_job_disposal
test/integration/   # specification tests in real PostgreSQL with a scripted provider
```

Start reading at `runModelCall` in `src/call.ts`, then `authorize` in `src/transitions.ts` and `settle` in `src/settle.ts`.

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
