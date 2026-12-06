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
