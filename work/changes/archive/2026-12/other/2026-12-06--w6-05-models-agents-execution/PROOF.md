# W6-05 | Proof

Nothing here has been run yet. Every gate is provider-free: a dummy key, synthetic HTTP, and a network namespace that reaches only loopback. No gate needs PostgreSQL.

| Gate | When | What it covers | Command or owner |
| --- | --- | --- | --- |
| G01 source | Before join | Models and Agents build, typecheck and unit tests. The existing offline suites must pass on the promoted invoker. Module graph; lint | `pnpm --filter @offscreen/agents test`; `pnpm --filter @offscreen/models build test`; `test:openrouter`, `test:generation`, `test:proposal`, `test:agent-turn` (each preceded by its `typecheck:*`); `TEMPORAL_CLI=<pinned 1.10.1> pnpm --filter @offscreen/models test:agent-durable`; `pnpm repo:module-graph:test`; `pnpm lint` |
| G02 step invoker (T06) | Before join | The cases below | `pnpm --filter @offscreen/models test:step-invoker` |
| G03 durable composition | Group | The invoker under real T1/T2/B, `recover-step` and the codec | W6-07 and W6-11 |
| HELD-C01/H01/H02 | Before any paid call | Exact-pin wire behavior on the live route: final serialized request, no redirect, retry, fallback or download, ZDR and data-collection deny, price and usage presence; streaming exact-pin proof (AI SDK 7.0.183, LWP §8) | **Not run.** Needs separate owner paid-call permission |
| HELD-EID | Before funded activation | Whether the pinned route sends the generation id in a header (streaming and non-streaming), and its arrival before the body | **Not run.** Same permission |

## G02 cases

**Send guard:**
- `consume` returning `false` gives zero fixture requests and an `error` `LaneNativeResult`.
- These are each refused before the send:
  - a URL or method other than the fixed one;
  - a request over `maxRequestBytes`;
  - a fixture `302`, which gives a fetch `TypeError` and no follow;
  - a response over `maxResponseBytes`, which stops the guard and gives `cleanup` confirmed.

**Wire identity:**
- The sha256 from `prepareWire` equals the sha256 of the bytes the fixture received, for text, tool and object steps.
- Two `prepareWire` calls give identical bytes.

**`streamText` equivalence:** the former `generateText` fixtures through the new invoker give equal mapped results and equal error classification (`NoObjectGeneratedError`; `APICallError` as a stream `error` part).
- Capture makes zero requests.

**Effect id:**
- A header id reaches `onEffectId` exactly once, before the first `text-delta` is consumed.
- An `onEffectId` that never resolves does not delay stream completion or change the result.
- Without the header, the first `response-metadata` id is delivered.
- Without either, the port is not called (never invented).

**Transport factory:**
- `kind: 'live'` never loads `transport-scripted` (module-load spy).
- `kind: 'scripted'` receives the exact bytes after `consume`.
- An unknown kind throws.

**Single consumer:**
- A second `fullStream` read throws (LLM-PF-H01).
- `doStream` is called once per step.
- A tool-call step passes the guard. A part outside `ALLOWED_PARTS` is refused (`unsupported-part`).

**Preview** (LWP §8; also run in `test:generation` at T03):
- A publisher that throws, stalls, refuses or is capped gives a step result identical to a run without preview.
- `previewAttempted` is `true` exactly when a chunk was offered.
- The drain is bounded at 1 s, and `cleanupUnconfirmed` is unaffected.

**Agents (unit, T01):** `notInvoked` is correct on the mixed, halted and fault paths, and is `[]` when every reserved ordinal was invoked.

## Not owned here

These are owned elsewhere:
- **W6-07 composition root:** the production startup refusal of `MODELS_TRANSPORT=scripted`.
- **W6-07:** the Usage `consumePermit` port and the effect-id observation write.
- **W6-10:** the Redis preview publisher and designation-aware `canDisclose` (they read the inspection designation W6-10 owns).

## Construction receipt (2026-12-06)

Source: `change/w6-05-models-agents-execution` (base `implementation/wave-vi-first-playable` `0ab0ed888`). Provider-free. No network or paid call.
- **Unit tests: PASS.** `@offscreen/agents` 124/124; `@offscreen/models` 143/143.
- **Integration suites: PASS.** `test:step-invoker` 15/15; `test:agent-turn` 46/46; `test:generation` 31/31; `test:proposal` 26/26; `test:openrouter` 15/15.
- **Native: PASS.** `test:agent-durable` 29/29 with temporal-cli 1.10.1. The base branch also gives 29/29.
- **Typecheck and module graph:** typecheck clean; `repo:module-graph:test` 38/38.
- **Lockfile:** limited to moving `ai` and `@openrouter/ai-sdk-provider` into dependencies.
- **Settlement equivalence after the streaming switch:**
  - The first fix left a reasoning detail held with unmeasured spend. The coordinator rejected it: DUR §7.1 requires known expense to be recorded, and a held attempt blocks a single-flight lane.
  - Reasoning parts now pass the guard under the metadata cap and never reach the preview sink.
  - The continuation state is refused after the step settles with known quantity.
- **Independent diff review:** ACCEPT WITH DEFERRED.
  - Spend safety holds: the permit is consumed before any bytes, `maxRetries: 0`, `redirect: 'error'`, the transport union is closed, and there is one POST per attempt.
  - M1 (routing not enforced) is fixed: `createStepInvoker` refuses routing without `allow_fallbacks: false`, `zdr: true` and a non-empty `only`, with a negative test.
  - L1 and L2 are fixed.
- **Deferred:**
  - L3: optionally assert that `prepareWire` capture never calls `consume`.
  - The funded effect-id consumer (W6-07) must stay idempotent across header and metadata ids.
- **HELD:** C01, H01, H02 and effect-id header availability.

