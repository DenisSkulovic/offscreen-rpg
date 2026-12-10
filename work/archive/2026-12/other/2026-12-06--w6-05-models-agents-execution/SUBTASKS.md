# W6-05 | Task queue

- **Base:** `main` `9ec1a05f4`. Recheck the head before dispatch.
- **State:** PLANNED, not commissioned. **Selected task:** none.
- **DAG:** T02 → T03 → T04 → T05 → T06. T01 is independent and can run at any time.
- **Parallel:** T01 writes only `packages/ai/agents/{src/turn,test/unit}`. It runs in its own worktree beside T02–T05, which share the Models `dist/` and run serially.
- **Shared locks:** the custodian owns the Models dependency block and `pnpm-lock.yaml` (T02).
- **Offline rule:** every Models integration suite keeps its `unshare --net` / `env -i` isolation, dummy key and global-fetch sentinel. No task reads a real key or reaches a network.

## T01 | Agents `notInvoked` | PLANNER-READY

- **Requires:** the commission.
- **May write:** `agents/src/turn/{outcome,run-turn}.ts`, `agents/test/unit/turn-core.test.mjs`, the Agents README outcome row.
- **Read:**
  - `outcome.ts:20–100` (`TurnOutcome`, `createOutcomeRecorder`);
  - `run-turn.ts:214–240`;
  - [DUR §7.3](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#73-tool-effects).
- **Algorithm:**
  1. **Recorder:** add `notInvoked(key)` (deduplicated, in order of insertion) and `TurnOutcome.notInvoked: readonly string[]`, always present.
  2. **Reservation:** in `run-turn.ts`, after `recorder.reserveAttempts(calls.length)` (L217), the keys `${admitted.turnId}:e${first + i}` are the reserved set.
  3. **Mixed batch:** when `mixed` is true, record every key.
  4. **Halted loop:** at `if (halted()) return recorder.finish()` inside the loop (L226), first record the keys for ordinals `i…calls.length-1`.
  5. **Fault:** on a classified fault (L236–239), record the keys for ordinals `i+1…`.
  6. **Unchanged:** a submission that ends the turn early (`submitted`) records nothing, because no ordinal remains.
  7. **Deterministic:** no clock or random use, so the output is Workflow-safe.
- **Test:** cover each path:
  - mixed batch (3 keys);
  - halt before call 2 of 3;
  - fault on call 1 of 3 (keys 2 and 3);
  - an all-invoked batch gives `[]`.

  Update the whole-outcome `deepEqual` fixtures (L159 and similar) with `notInvoked: []`. Run `pnpm --filter @offscreen/agents test`.
- **Stop:** a path is found where an ordinal is reserved and its invocation state is ambiguous.

## T02 | Export map and helper promotion | PLANNER-READY

- **Requires:** the commission. **Custodian, before the build:** move `ai` (7.0.183) and `@openrouter/ai-sdk-provider` (3.1.0) from `devDependencies` to `dependencies`.
- **May write:**
  - `models/src/execution/{index.ts,native-mapping.ts}`;
  - the `package.json` `exports` entry `./execution` → `./dist/execution/index.{js,d.ts}`;
  - `test/integration/proposal-lane/native.ts` (deleted);
  - its importers: `proposal-lane.test.ts`, `agent-turn/fixtures.ts`, `durable/activities.ts`.
- **Read:**
  - `test/integration/proposal-lane/native.ts` (all of it, about 100 lines);
  - `tsconfig.json` (`rootDir: src`);
  - `README.md` "Source layout".
- **Algorithm:**
  1. Move `quantityFromUsage`, `costFromMetadata`, `laneToolCalls` and `laneContent` unchanged into `src/execution/native-mapping.ts`.
  2. In `index.ts`, export them along with `stepOperation`, `openProposalLane`, the `Lane*`, `GenerationPolicy`, `GenerationClock` and `ProposalLanePorts` types, and `createStreamGuard` and its types.
  3. Point the importers at `../../../dist/execution/index.js`.
- **Test:** `pnpm --filter @offscreen/models build test`, `typecheck:proposal`, `test:proposal`.
- **Stop:** the promoted helpers need a runtime `ai` import that the offline guard loads too early.

## T03 | Preview handoff and the `emit()` amendment | PLANNER-READY

- **Requires:** T02.
- **May write:**
  - `src/execution/preview-handoff.ts`;
  - `src/execution/execute-generation.ts` (only `emit`, the sink drain at L490–505, and `GenerationPorts` preview members);
  - `test/unit/{preview-handoff,execute-generation}.test.mjs`;
  - the preview cases in `test/integration/generation-policy.test.ts`. That file and `execute-generation.ts` are the only other users of `canDisclose` and `onPreview`.
- **Read:**
  - [LWP §8](../../../../open/first-playable/live-writer-progress/E2-CANDIDATE.md#8-models-preview-sink-amendment-owner-models), every bullet;
  - `execute-generation.ts:150–197` (`GenerationPorts`), `:320–413` (`emit`), `:490–505`, `:657`, `:680`.
- **Algorithm:**
  - **`createPreviewHandoff({maxChunks, maxBytes, publish: (chunk) => Promise<void>, drainMs: 1000})`:**
    - `offer(chunk)` is synchronous. It returns `void` and pushes to a bounded queue. It sets `off` on overflow, cap, a publisher throw or a publisher refusal. After `off`, it drops.
    - One internal pump awaits `publish`.
    - `drain()` awaits the pump for at most `drainMs`, then drops the rest.
    - `state()` returns `'on' | 'off'`.
  - **`emit()`** replaces the bodies at L349–413:
    1. Return `false` for an existing stop, `cleanupUnconfirmed`, or `remaining() <= 0` (sets a deadline stop).
    2. If preview is installed and on, set `previewAttempted = true`, update the counters and call `handoff.offer`.
    3. Return `true`.
  - **Removed:** the `canDisclose` port and the `sinks` array. `onPreview` becomes `preview?: PreviewHandoff`.
  - **Drain:** after the attempt, call `await handoff.drain()`. It never sets `cleanupUnconfirmed`, `stop` or `terminal`.
  - **Unchanged:** L657 and L680 (`previewAttempted` semantics).
- **Test:** run `pnpm --filter @offscreen/models test` and `test:generation`. Each of these cases gives the same `TaskOutcome` as a no-preview run:
  - a publisher that throws, stalls (a never-resolving promise) or refuses;
  - a hit cap;
  - a drain past 1 s.

  `emit` returns synchronously-resolved `true`; assert it via a publisher that never resolves. Existing stall, cap and denial tests are rewritten to the new meaning, not deleted.
- **Stop:** an existing caller depends on `canDisclose` or `onPreview` outside tests.

## T04 | Transport, fetch wrapper and effect id | PLANNER-READY

- **Requires:** T03.
- **May write:** `src/execution/{transport.ts,transport-scripted.ts}`, `test/unit/transport.test.mjs`.
- **Read:**
  - DUR [§7.1](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#71-generation-step) step 3, and §7.2 "Provider effect id";
  - `test/integration/agent-turn/fixtures.ts:158–186` (fetch injection);
  - `stream-guard.ts:55–64` (`recordRawBytes`).
- **Algorithm:**
  - **Factory.** `async createTransport(cfg)`. The `cfg` union is closed:
    - `live`: `{baseURL, apiKey, endpointPath: '/chat/completions', maxRequestBytes, maxResponseBytes, effectIdHeaders: readonly string[]}`;
    - `scripted`: `{script: (wire: Uint8Array) => Response | Promise<Response>, …bounds}`.

    `scripted` loads `transport-scripted.ts` with a dynamic `import()`; `live` never imports it. An unknown `kind` throws.
  - **`transport.fetchFor(ctx)`.** `ctx` carries `consume(bytes): boolean`, `onEffectId(id): void`, `signal`, `guard?` and `capture?`. The returned `fetch`:
    1. Builds a `Request`, then requires the exact `baseURL + endpointPath` and `POST`.
    2. Reads the body bytes and enforces `maxRequestBytes`.
    3. **Capture:** if `capture`, stores the bytes and throws `WireCaptured`, with no network call.
    4. **Permit:** calls `consume(bytes)`. On `false` it throws `TransportRefused('permit')` with no network call.
    5. **Send:** sends with `redirect: 'error'` and the caller's signal, via the live `fetch` or the script.
    6. **Effect id:** at response headers, the first non-empty configured header is passed to `queueMicrotask(() => onEffectId(id))` inside try/catch, so it is never awaited.
    7. **Response bound:** wraps the body stream to count bytes into `guard.recordRawBytes` and enforce `maxResponseBytes`.
  - **`response-metadata` id.** The first such stream part is reported by T05 through the same `onEffectId`. The port deduplicates.
- **Test:**
  - URL or method mismatch, an oversize body, `consume` false, a redirect (fixture 302), an oversize response;
  - the header id is delivered once without delaying the first chunk (the port blocks forever and the stream still completes);
  - `live` never resolves the scripted module (spy on the `import` hook or check module-graph presence);
  - capture makes zero network calls.
- **Stop:** the pinned provider does not call the injected `fetch` with a byte-exact body.

## T05 | Production step invoker | PLANNER-READY

- **Requires:** T04.
- **May write:**
  - `src/execution/{step-invoker.ts,stream-guard.ts}`;
  - `durable/activities.ts` and `agent-turn/fixtures.ts`, to use the invoker and delete their `invokeNative` and `nativeFailure` copies.
- **Read:**
  - `durable/activities.ts:286–333` (the specimen `invokeNative`, `ROUTING`, `nativeFailure`);
  - `stream-guard.ts:66–75` (`ALLOWED_PARTS`);
  - `execute-generation.ts:865–890` (`LaneNativeRequest` and `Result`).
- **Algorithm:** `createStepInvoker({transport, model: string, routing, caps})`.
  - **`prepareWire(request)`** runs the same `streamText` call as `invokeNative` with `capture` set, catches `WireCaptured`, and returns `{bytes, sha256, size}`. W6-07 binds this at T1.
  - **`invokeNative(request, ctx)`:**
    - Provider: `createOpenRouter({fetch: transport.fetchFor(ctx), compatibility: 'strict'})`, then `.chat(model, {provider: routing, usage: {include: true}})`, wrapped with a fresh guard middleware.
    - Call: `streamText` with the specimen's options (`stopWhen: isStepCount(1)`, `maxRetries: 0`, `toolChoice`, `output`, `abortSignal`).
    - Stream: consume `fullStream` exactly once.
      - `text-delta` goes to `ctx.preview?.offer`.
      - The first `response-metadata.id` goes to `ctx.onEffectId`.
    - Result: then await `result.response`, `usage`, `providerMetadata`, `toolCalls`, `content` and `output`, and map them through `native-mapping`, as the specimen does.
    - Errors use the specimen's `nativeFailure`.
  - **Guard.** Extend `ALLOWED_PARTS` with `tool-input-start`, `tool-input-delta`, `tool-input-end`, `tool-call` and the reasoning parts `reasoning-start`, `reasoning-delta` and `reasoning-end`, each counted against `metadataBytes` (reasoning is admitted only so the step settles with its measured usage, as the old `generateText` path did; the lane then refuses the continuation state, and reasoning bytes never reach the preview sink or any player event). All other parts stay refused.
- **Test:** the existing offline suites pass on the invoker (G01). `wire.sha256` from `prepareWire` equals the sha256 of the bytes the fixture received for the same request. **`streamText` equivalence:** the former `generateText` specimen fixtures run through the new invoker give the same mapped result and the same error paths: `NoObjectGeneratedError` for an invalid object, and `APICallError` arriving as a stream `error` part maps to the same `nativeFailure` classification.
- **Stop:**
  - Two serializations of the same request differ. That makes it a C01 issue: return it, never relax the check.
  - Any `LaneNativeResult` field needs a second stream reader.

## T06 | Offline step-invoker suite | PLANNER-READY

- **Requires:** T05.
- **May write:**
  - `test/integration/step-invoker.test.ts`;
  - `tsconfig.step-invoker-test.json`;
  - `package.json` scripts `typecheck:step-invoker` and `test:step-invoker`, copying the `test:proposal` isolation line;
  - the README test table.
- **Read:** `package.json` scripts; `test/integration/agent-turn/fixtures.ts:52–81` (the offline guard); [PROOF](VERIFICATION.md) G02.
- **Algorithm:** write the G02 cases.
- **Test:** `pnpm --filter @offscreen/models typecheck:step-invoker test:step-invoker`.
- **Stop:** a case needs a real provider. Record it as HELD in PROOF; do not run it.
