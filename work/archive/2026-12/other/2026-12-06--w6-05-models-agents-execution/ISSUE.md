# W6-05 | Models step adapter, transport, preview sink and Agents `notInvoked`

**State: DONE at source scope (2026-12-06).** Joined on `implementation/wave-vi-first-playable` from `change/w6-05-models-agents-execution`. The independent diff review returned ACCEPT WITH DEFERRED. Receipt in [PROOF](VERIFICATION.md#construction-receipt-2026-12-06). The paid-call wire proofs C01, H01 and H02 and the effect-id header availability proof stay HELD; they need separate paid-call permission. W6-10 installs the real preview publisher.
- [Group](../../../../open/first-playable/implementation/EPIC.md). Change branch `change/w6-05-models-agents-execution`, joined into `implementation/wave-vi-first-playable`.
- **Kind:** implementation.

**Outcome.** Models provides a production step adapter that Story Play activities (W6-07) can call. It makes exactly one guarded physical send per authorized step, through either a live or a scripted transport. It reports the provider effect id as early as the stream allows, without blocking. It streams preview text to an optional bounded handoff that can never stop or fail a funded step. Agents reports the tool ordinals that were reserved but never invoked.

**Measurable postconditions** (what W6-07 and W6-10 consume):
- **`@offscreen/models/execution`** exports:
  - the existing `stepOperation`, `GenerationPolicy`, the lane types and `createStreamGuard`;
  - `createTransport({kind: 'live', …} | {kind: 'scripted', script})`;
  - `createStepInvoker(...)` returning `prepareWire(request)` and `invokeNative(request, ctx)`;
  - `createPreviewHandoff(...)`.

  Today the package exports only `./package.json`.
- **Send path.** The fetch wrapper:
  - calls the caller's synchronous `consume(bytes)` port with the exact request bytes before any network I/O; on `false` it sends nothing;
  - fixes the endpoint and method;
  - uses `redirect: 'error'`;
  - bounds the request and response bytes and the deadline.
- **Effect id.** It is read from the configured response headers when the first byte arrives, and otherwise from the first `response-metadata` part. It is handed to a fire-and-forget `onEffectId` port that runs off the consumer path.
- **Closed transport factory.** The scripted module is loaded only on the `scripted` branch. The live branch never reaches it.
- **Preview** (exactly as in [LWP §8](../../../../open/first-playable/live-writer-progress/E2-CANDIDATE.md#8-models-preview-sink-amendment-owner-models)):
  - `emit()` is O(1) and never awaits the publisher.
  - Cap, denial, stall and failure turn preview off and generation continues; `emit()` returns `true`.
  - `emit()` returns `false` only for a deadline, a caller abort or a cleanup stop.
  - Publisher drain is excluded from `sinks`, from `cleanupUnconfirmed` and from `terminal`.
  - `previewAttempted` is set when a chunk is offered and stays set.
- **Agents.** `TurnOutcome.notInvoked: readonly effectKey[]` lists every reserved ordinal that never reached `invokeTool`: on a refused mixed batch, a halted turn and a classified fault. `toolAttempts` keeps its meaning.

## Authority and baseline

- **Design:**
  - DUR [§7.1](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#71-generation-step) step 3, the physical path;
  - DUR [§7.2](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#72-failure-windows-and-the-usage-attempt-as-the-fence), "Provider effect id as early as possible";
  - DUR [§7.3](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#73-tool-effects);
  - DUR [§10](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#10-funding-and-the-scripted-environment), the scripted transport;
  - DUR [§11](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#11-counterpart-obligations), the Models and Agents rows;
  - [LWP §8](../../../../open/first-playable/live-writer-progress/E2-CANDIDATE.md#8-models-preview-sink-amendment-owner-models).
- **Canon:** [inference](../../../../../docs/technical/platform/inference.md), C01, H01 and H02, "Dispatch and recovery guarantees".
- **Baseline:** `main` `9ec1a05f4`.
  - `packages/ai/{models,agents}` are byte-identical on `implementation/domain-wave-v` `26a3e2d2f` (see [SOURCE-MAP](SOURCE-MAP.md)).
  - Re-verify at dispatch.

## Scope

- **May change:**
  - `packages/ai/models/{src,test}/**`, its `package.json` scripts and exports, and its `README.md` and `CONTRACT.md`;
  - `packages/ai/agents/src/turn/{outcome,run-turn}.ts` and its turn tests.
- **Retired:**
  - the test-only `invokeNative` copies in `test/integration/durable/activities.ts:304` and `agent-turn/fixtures.ts:334`;
  - the helper copy `test/integration/proposal-lane/native.ts`.

  The tests import the promoted source instead.
- **Excluded:**
  - Story Play activities and the Usage ports (W6-07). `consume` and `onEffectId` are ports here.
  - The Redis publisher and `canDisclose` evaluation (W6-10, which owns the designation they read). The handoff takes a publisher port.
  - Startup refusal of `MODELS_TRANSPORT=scripted` in production. This belongs to the composition root (W6-07, `apps/worker`); Models receives an already validated value.
  - Exact-pin wire proofs C01, H01 and H02, and header effect-id availability. These are **HELD** and need separate paid-call permission ([PROOF](VERIFICATION.md)).

## Collisions and order

- **Early start:** this Change may start from `main` before Wave V merges. WVW-07, 08 and 09 do not write these packages; WVW-09 only reuses the `unshare --net` script pattern.
- **Shared exclusive writers:** `pnpm-lock.yaml` and the Models dependency block. The custodian moves `ai` and `@openrouter/ai-sdk-provider` from `devDependencies` to `dependencies`. W6-07 also moves `@temporalio/*` into the catalog, so that edit is serialized at join.
- **No migration.**

## Route

- **Tasks:** [TASKS](SUBTASKS.md), T01–T06.
- **Proof:** [PROOF](VERIFICATION.md).
- **Downstream:** W6-07 composes `stepOperation` and the invoker with Usage ports. W6-10 installs the preview publisher.

## Planned specification and implementation delta | planned-impact.v1

| Plane | Disposition | Evidence |
| --- | --- | --- |
| Product | unchanged | — |
| Technical | changed at closure: Models `README.md` and `CONTRACT.md` (a public `./execution` entry, the transport, the preview sink); inference.md "Realization" paragraph (production adapter exists at source scope; C01/H01/H02 still held); [agent-core](../../../../../docs/technical/platform/agent-core.md) outcome fields | PROOF G01–G02 |
| Code | changed: see SOURCE-MAP. Negative: a send without a consumed permit, a redirect, an oversize body, a second stream reader and the scripted module under `live` are all refused | PROOF |

Reconciliation ledger: completed at closure.
