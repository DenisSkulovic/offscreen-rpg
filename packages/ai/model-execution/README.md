# `@offscreen/model-execution`: one funded model call

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Makes one paid model call, or runs an agent whose steps are paid model calls, under the dispatch and settlement guarantees of [financial integrity](../../../docs/system/financial-integrity.md#required-behavior). A consumer (Story Play, or any server-side code) admits its task and opens and binds its Usage operation, then names its text scope, the lock that serializes that scope's writers, and an `admit` re-check. This package records the call, reserves, authorizes and sends once, settles from the supplier's evidence, and replays or recovers the call from its records.

## Entries

- `@offscreen/model-execution`: `generateStep`, `resolveOpenCalls`, `everyCallAccepted` and the type `ModelCallInput`.
- `@offscreen/model-execution/db`: the `modelCall` table, for the migration registry and read-only joins. Only this package writes it.

## Source map

```text
src/
  index.ts          # the public entry
  call.ts           # runModelCall: the per-call sequence and replay
  transitions.ts    # reserve, release and authorize (with the consumer's admit check)
  settle.ts         # settlement, early provider-id reports, the delivery check
  recovery.ts       # resolveOpenCalls, everyCallAccepted
  step.ts           # generateStep: an Agents step request as a funded call
  store.ts          # the call row, its recorded input and the scope binding
  db/tables.ts      # model_call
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
DB_TEST_ADMIN_URL=<disposable loopback superuser URL> pnpm --filter @offscreen/model-execution test:integration
```

The integration suite creates its own database and applies the real migration history, which creates `model_call`.
