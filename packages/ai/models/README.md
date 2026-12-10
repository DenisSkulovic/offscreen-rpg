# Models

**Requirements: [CONTRACT.md](CONTRACT.md#requirements).**

`@offscreen/models` is the Node-side model boundary. It lives at `packages/ai/models/`. Its one public entry is **`@offscreen/models/execution`** (`src/execution/index.ts`; the export map is `./package.json` and `./execution`). Everything else is private source exercised only by tests. Story Play's writer is the consumer and reaches the Worker through Story Play. Trusted model selection and authorized dispatch are Models responsibilities, not a second generic agent engine. `ai` and `@openrouter/ai-sdk-provider` are runtime dependencies for the step invoker. Provider-specific test evidence stays inside this package, not separate workspaces. Excludes agent iteration, commercial policy and ledger authority.

**Source layout**

| Path                        | Responsibility |
| --------------------------- | -------------- |
| `src/execution/execute-generation.ts` | The guarded step (`stepOperation`, called by Story Play); see [CONTRACT](CONTRACT.md#guarded-step). |
| `src/execution/stream-guard.ts` | Linear stream guard; admits text, tool-call and reasoning parts under its caps and refuses every other part. |
| `src/execution/native-mapping.ts` | Pure usage, cost, tool-call and content mapping helpers for `invokeNative` compositions. |
| `src/execution/transport.ts`, `transport-scripted.ts` | Closed `createTransport({kind: 'live' \| 'scripted'})`: permit-first guarded `fetch` (fixed URL and method, bounded request and response, `redirect: 'error'`, off-path effect id, wire capture). The scripted module loads only on the scripted branch. |
| `src/execution/step-invoker.ts` | `createStepInvoker` (`prepareWire`, `invokeNative`) over the single-consumer AI SDK stream; `invokeStepOnModel` runs the same path on an injected model. |
| `src/execution/preview-handoff.ts` | Bounded non-blocking preview handoff: `offer` is synchronous, a full queue or a failing publisher turns preview off, `drain` is bounded. |
| `src/execution/index.ts` | The public `./execution` entry. |
| `test/` | Offline package tests against compiled `dist/` (unit `.mjs`) and network-isolated integration suites. |

There is no `src/index.ts` root entry; consumers import `@offscreen/models/execution` only.

**Test layout**

| Area                        | Path                                          | Discovery                                                                              |
| --------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------- |
| Unit                        | `test/unit/{stream-guard,proposal-lane,preview-handoff,transport}.test.mjs` | `pnpm test` (after `tsc`; four files)                                                 |
| Step invoker        | `test/integration/step-invoker.test.ts` | `pnpm typecheck:step-invoker` and `pnpm test:step-invoker` only (same `unshare --net`/`env -i` isolation): scripted-transport send guard, wire identity, stream equivalence, effect id, single consumer, selected and restrictive stream caps over the real adapter wire, terminals, cancel reaching the body and source, delayed and missing cancel acknowledgement, native stall bounds, preview. |
| OpenRouter adapter contract | `test/integration/openrouter-adapter.test.ts` | `pnpm typecheck:openrouter` and `pnpm test:openrouter` only; not ordinary CI discovery |
| Guarded step | `test/unit/proposal-lane.test.mjs`; `test/integration/proposal-lane.test.ts` | unit under `pnpm test`; native offline `pnpm typecheck:proposal` and `pnpm test:proposal` (same `unshare --net`/`env -i` isolation), not ordinary CI discovery |
| Joint agent turn | `test/integration/agent-turn.test.ts`; `test/integration/agent-turn/fixtures.ts` | native offline `pnpm typecheck:agent-turn` and `pnpm test:agent-turn` (no network, no credentials): `@offscreen/agents` assembly, skills and `runTurn` over the real lane and pinned OpenRouter adapter. Test-only; not a runtime entry. |
| Durable specimen | `test/integration/agent-turn-durable.test.ts`; `test/integration/durable/` | native offline `pnpm typecheck:agent-durable` and `TEMPORAL_CLI=<pinned 1.10.1 path> pnpm --filter @offscreen/models test:agent-durable`; see [Durable specimen](#durable-specimen). Test-only; not ordinary CI discovery. |

`pnpm --filter @offscreen/models build` and `typecheck` compile `src`. `test` runs the unit files against compiled `dist/`. `test:openrouter` runs the real maintained `@openrouter/ai-sdk-provider` 3.1.0 V4 chat adapter through `ai` 7.0.183 against a synthetic HTTP fixture inside `unshare --user --map-root-user --net` with an empty environment (`env -i`). The test refuses to start (`OPENROUTER_OFFLINE_REQUIRED`) outside a loopback-only namespace or with an ambient environment, uses a dummy key, replaces global `fetch` with a sentinel, and sends only through an injected fixture fetch. The invoker suites use a scripted transport and never reach a network; there is no application edge. No provider, credential, SQL or native Temporal call is made. The adapter suite is an offline component contract, not a deployed OpenRouter service or funded path.

**Adapter behavior at the pinned versions (offline):** compatibility `strict` is required for stream usage (`stream_options.include_usage`); the default `compatible` mode omits it. Caller `providerOptions.openrouter` and `headers` replace the pinned model, routing and `Authorization`; an empty `provider: {}` clears routing. An absent provider `usage` object is normalized to explicit zeros with no raw usage evidence, so a normalized zero is not proof of zero charge. A truncated stream ends with finish reason `other`, not `stop`. A pre-aborted signal still reaches `fetch`, which must refuse it. These are SDK facts, not production guarantees; no production strict-consumer, financial or stream-terminal guarantee is inferred.

[Contract](CONTRACT.md) · [Usage custody](../../commerce/usage/README.md). Workflow code uses the native Workflow-safe model proxy and never imports this Node package. This package keeps no public routing, request/wire, normalization or result utilities. A funded path must prove reserve-before-dispatch, single-use permit, exact budget and identity, idempotent settlement and unknown-effect reconciliation.

## Durable specimen

Test-only specimen of one agent turn run as a Temporal Workflow, under `test/integration/durable/` (fixture server, Workflow host, Activities, Worker entry) and `test/integration/agent-turn-durable.test.ts` (parent and gates D1-D8). It is not a production Worker and activates nothing: no runtime export, no app or Worker wiring, no shared Temporal, no provider, no credential, no funded operation.

**Run:** `TEMPORAL_CLI=<pinned 1.10.1 path> pnpm --filter @offscreen/models test:agent-durable`. The script runs inside `unshare --user --map-root-user --net` (loopback only) with `env -i` and a 300 s bound. The test starts and owns an ephemeral Temporal server through the CLI; typecheck is `pnpm --filter @offscreen/models typecheck:agent-durable`.

**Gates:** D1 Workflow bundle (without plugin; a Node import fails), D2 in-process/Workflow equivalence, D3 recovery after worker replacement, D4 replay (and determinism violation for the reordered Workflow), D5 uncertain mutation (heartbeat timeout, readback, `unknown-effect` hold), D6 cancellation, D7 owner fence, D8 history census (no sentinel secret, size budget).

**Limits:** the tool Activity has no Usage-fence verify endpoint, so tool fencing is evidenced by the commit log, not by a fence read. Skill state is per process. Synthetic Usage only; not money evidence. See [CONTRACT](CONTRACT.md#durable-specimen-test-scope).

## Known gaps

- The exact-pin wire obligations and header effect-id availability are not proven against a live provider; the tests are provider-free.
- [CONTRACT](CONTRACT.md#not-required) records which provenance Models must preserve as an open question.
