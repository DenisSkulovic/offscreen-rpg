# Models

**Current selected evolution:** [AI-D01 OpenRouter-first E1](../../../docs/technical/platform/inference.md#ai-d01-openrouter-first-e1), ratified 2026-12-04, offline real-adapter contract only; construction and qualification NOT RUN. The public `./execution` entry (guarded transport, step invoker, preview handoff) exists at source scope with provider-free proof only; no key access, provider network or app/Worker wiring, and the exact-pin wire proofs C01/H01/H02 and header effect-id availability are NOT RUN. Exact pin and typed synthetic HTTP proof, strict streaming usage, option/header override diagnostics and fail-closed no-egress isolation are required. The canonical contract owns C01/H01/H02 and M01–M07/L01; preserve legacy precision, identity, recovery and custody until explicitly released.

**Historical selected contract:** Inference Foundation E1, owner-ratified 2026-11-30, exact candidate `54718c9bf7fd12dec1b4ce768d927915d4f03d19`; [independent DEFENDED pass 02](https://github.com/DenisSkulovic/offscreen-rpg/blob/0c11d82004f1a59d70ec698c934e86c49513ebda/work/designs/open/inference-foundation/committee/pass-02.md). Source construction and native/funded qualification NOT RUN. Not a grant, deployment, implementation commission or proof of implementation.

`@offscreen/models` is the maintained grouped workspace for Inference Foundation E1 Node-side execution. It lives at `packages/ai/models/`. Its one public entry is **`@offscreen/models/execution`** (`src/execution/index.ts`; the export map is `./package.json` and `./execution`). Everything else is private source exercised only by tests. The route, wire, normalization, metering, lookup and receipt utilities were retired in AGF-00 (2026-12-05); their last revision is [pinned](https://github.com/DenisSkulovic/offscreen-rpg/blob/3f698d4efd530bcfcc89226cee0827bb6bba979a/packages/ai/models/src), and the obligations they carried (C01) are in [platform inference](../../../docs/technical/platform/inference.md#c01-obligations-carried-from-the-retired-pre-sdk-utilities-owner-d2-2026-12-05). Future trusted model selection and authorized dispatch remain Models responsibilities, not a second generic agent engine. `ai` and `@openrouter/ai-sdk-provider` are runtime dependencies for the step invoker. Internal provider-specific evidence stays inside this package, not separate workspaces. Excludes agent iteration, commercial policy and ledger authority.

**Source layout**

| Path                        | Responsibility |
| --------------------------- | -------------- |
| `src/execution/execute-generation.ts` | Private owner loop (LLM-D01-01) and the AGF-01 private proposal lane (`openProposalLane`, `stepOperation`; see [CONTRACT](CONTRACT.md#private-proposal-lane-agf-01-source-scope)). Unexported, exercised only by tests. |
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
| Unit                        | `test/unit/{execute-generation,stream-guard,proposal-lane,preview-handoff,transport}.test.mjs` | `pnpm test` (after `tsc`; five files)                                                 |
| Step invoker (W6-05)        | `test/integration/step-invoker.test.ts` | `pnpm typecheck:step-invoker` and `pnpm test:step-invoker` only (same `unshare --net`/`env -i` isolation): scripted-transport send guard, wire identity, stream equivalence with the former `generateText` fixtures, effect id, single consumer, preview. |
| OpenRouter adapter contract | `test/integration/openrouter-adapter.test.ts` | `pnpm typecheck:openrouter` and `pnpm test:openrouter` only; not ordinary CI discovery |
| Generation policy (LLM-D01-01) | `test/integration/generation-policy.test.ts` | `pnpm test:generation` only (same `unshare --net`/`env -i` isolation); not ordinary CI discovery |
| Proposal lane (AGF-01) | `test/unit/proposal-lane.test.mjs`; `test/integration/proposal-lane.test.ts` | unit under `pnpm test`; native offline `pnpm typecheck:proposal` and `pnpm test:proposal` (same `unshare --net`/`env -i` isolation), not ordinary CI discovery |
| Joint agent turn (AGF-05) | `test/integration/agent-turn.test.ts`; `test/integration/agent-turn/fixtures.ts` | native offline `pnpm typecheck:agent-turn` and `pnpm test:agent-turn` (no network, no credentials): `@offscreen/agents` assembly, skills and `runTurn` over the real lane and pinned OpenRouter adapter. Test-only; not a runtime entry. |
| Durable specimen (AGF-06) | `test/integration/agent-turn-durable.test.ts`; `test/integration/durable/` | native offline `pnpm typecheck:agent-durable` and `TEMPORAL_CLI=<pinned 1.10.1 path> pnpm --filter @offscreen/models test:agent-durable`; see [Durable specimen](#durable-specimen-agf-06-e1-b). Test-only; not ordinary CI discovery. |

`pnpm --filter @offscreen/models build` and `typecheck` compile `src`. `test` runs the unit files against compiled `dist/`. `test:openrouter` runs the real maintained `@openrouter/ai-sdk-provider` 3.1.0 V4 chat adapter through `ai` 7.0.183 against a synthetic HTTP fixture inside `unshare --user --map-root-user --net` with an empty environment (`env -i`). The test refuses to start (`OPENROUTER_OFFLINE_REQUIRED`) outside a loopback-only namespace or with an ambient environment, uses a dummy key, replaces global `fetch` with a sentinel, and sends only through an injected fixture fetch. The invoker suites use a scripted transport and never reach a network; there is no application edge. No provider, credential, SQL or native Temporal call is made. The adapter suite is an offline component contract, not a deployed OpenRouter service or funded path. The native qualification suite was retired (DB-D01 R1); a future funded path is designed from scratch.

**Observed adapter behavior (pinned versions, offline):** compatibility `strict` is required for stream usage (`stream_options.include_usage`); the default `compatible` mode omits it. Caller `providerOptions.openrouter` and `headers` replace the pinned model, routing and `Authorization`; an empty `provider: {}` clears routing. An absent provider `usage` object is normalized to explicit zeros with no raw usage evidence, so a normalized zero is not proof of zero charge. A truncated stream ends with finish reason `other`, not `stop`. A pre-aborted signal still reaches `fetch`, which must refuse it. These are SDK facts, not production guarantees; no production strict-consumer, financial or stream-terminal guarantee is inferred.

[Contract](CONTRACT.md) · [Platform integration and proof](../../../docs/technical/platform/inference.md) · [Usage custody](../../commerce/usage/README.md). Retained Core uses the native Workflow-safe model proxy and never imports this Node package. The historic Worker adapter composition is retired; future real wiring is subject to C01 and H02.
**Retired (DB-D01 R6, 2026-12-03):** the guarded provider, Temporal plugin, OpenRouter transport, operator lookup and Activity binding, together with `@offscreen/usage` and the inference-custody CLI. This package keeps no public utilities (AGF-00 retired the routing, request/wire, normalization and result utilities). A future funded path is designed from scratch and must prove reserve-before-dispatch, single-use permit, exact budget and identity, idempotent settlement and unknown-effect reconciliation.

## Durable specimen (AGF-06, E1-B)

Test-only specimen of one agent turn run as a Temporal Workflow, under `test/integration/durable/` (fixture server, Workflow host, Activities, Worker entry) and `test/integration/agent-turn-durable.test.ts` (parent and gates D1-D8). It is not a production Worker and activates nothing: no runtime export, no app or Worker wiring, no shared Temporal, no provider, no credential, no funded operation.

**Run:** `TEMPORAL_CLI=<pinned 1.10.1 path> pnpm --filter @offscreen/models test:agent-durable`. The script runs inside `unshare --user --map-root-user --net` (loopback only) with `env -i` and a 300 s bound. The test starts and owns an ephemeral Temporal server through the CLI; typecheck is `pnpm --filter @offscreen/models typecheck:agent-durable`.

**Gates:** D1 Workflow bundle (without plugin; a Node import fails), D2 in-process/Workflow equivalence, D3 recovery after worker replacement, D4 replay (and determinism violation for the reordered Workflow), D5 uncertain mutation (heartbeat timeout, readback, `unknown-effect` hold), D6 cancellation, D7 owner fence, D8 history census (no sentinel secret, size budget). Gate definitions: the AGF-06 `TASKS.md`.

**Result:** 29 tests pass in about 55 s, offline.

**Limits:** the tool Activity has no Usage-fence verify endpoint, so tool fencing is evidenced by the commit log, not by a fence read. Skill state is per process. Synthetic Usage only; not money evidence. See [CONTRACT](CONTRACT.md#durable-specimen-agf-06-e1-b-test-scope).
