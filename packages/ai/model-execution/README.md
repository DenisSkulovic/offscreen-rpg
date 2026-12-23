# `@offscreen/model-execution`: one funded provider call

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Makes one paid model call, or runs an agent whose steps are paid model calls, under the dispatch and settlement guarantees of [financial integrity](../../../docs/system/financial-integrity.md#required-behavior). A consumer (Story Play, or any server-side code) admits its task and opens and binds its Usage operation, then names its text scope, the lock that serializes that scope's writers, and an `admit` re-check. This package records the call, reserves, authorizes and sends once, settles from the supplier's evidence, and replays or recovers the call from its records.

## Entries

- `@offscreen/model-execution`: `createModelExecutionServices` (`calls`, `budget`, `reconciliation`), `RECONCILIATION_BUDGET_MS` and the types its callers use.
- Image jobs: `createImageJobServices` (`submission` and `completion`, composed with the consumer's hooks), `createStoredImageServices` (disposing of stored images), `createModelExecutionServices(...).imageJobs` (quote a route, open, list pending by consumer key, queue disposals, read a delivered image; quoting and reading need the generators and storage passed in), `imageJobAllocation`, `imageJobQuote` and the policy constants. The consumer's Workflow adapter calls the steps; this package has no Temporal dependency.
- `@offscreen/model-execution/db`: the `modelCall`, `modelImageJob` and `modelImageJobDisposal` tables, for the migration registry and read-only joins. Only this package writes them.

## Source map

The services and every file are listed in [Services](REQUIREMENTS.md#services) and [Files](REQUIREMENTS.md#files). Start reading at `ModelCallService` in `src/funded-call/model-call.service.ts`, then `CallBudgetService` in `src/call-budget/`. The specification tests in real PostgreSQL with a scripted provider are in `test/integration/`.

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
