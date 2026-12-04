# Models

**Current selected evolution:** [AI-D01 OpenRouter-first E1](../../../docs/technical/platform/inference.md#ai-d01-openrouter-first-e1), ratified 2026-12-04, offline real-adapter contract only; construction and qualification NOT RUN. No runtime factory/export, key access, provider network or app/Worker wiring. Exact pin and typed synthetic HTTP proof, strict streaming usage, option/header override diagnostics and fail-closed no-egress isolation are required. The canonical contract owns C01/H01/H02 and M01–M07/L01; preserve legacy precision, identity, recovery and custody until explicitly released.

**Historical selected contract:** Inference Foundation E1, owner-ratified 2026-11-30, exact candidate `54718c9bf7fd12dec1b4ce768d927915d4f03d19`; [independent DEFENDED pass 02](https://github.com/DenisSkulovic/offscreen-rpg/blob/0c11d82004f1a59d70ec698c934e86c49513ebda/work/designs/open/inference-foundation/committee/pass-02.md). Source construction and native/funded qualification NOT RUN. Not a grant, deployment, implementation commission or proof of implementation.

`@offscreen/models` is the maintained grouped workspace for Inference Foundation E1 Node-side execution. It lives at `packages/ai/models/`. The workspace retains the provider-free route, wire, normalization and recovery utilities. The historical authorized execution, transport and `operator-lookup` export were retired; future trusted model selection and actual authorized dispatch remain Models responsibilities, not a second generic agent engine. The selected E1 adds only test-side SDK composition and evidence. Internal provider-specific evidence stays inside this package, not separate workspaces. Excludes agent iteration, commercial policy and ledger authority.

**Source layout**

| Path | Responsibility |
| --- | --- |
| `src/index.ts` | Public package exports (routing, preflight). |
| `src/requests/` | E1 recipe registry and canonical JSON (`recipe-contract.ts`, `canonical-json.ts`); shared prompt/data helpers (`data.ts`); call-option and header validation (`options.ts`); prompt parsing and OpenRouter message assembly (`messages.ts`); wire types and `prepareWire` orchestration (`wire-types.ts`, `wire.ts`). |
| `src/execution/` | SDK-facing stored-result projection (`model-result.ts`). |
| `src/routing/` | Immutable E1 route descriptor, recipe envelopes, effective bounds, observation preflight. |
| `src/providers/openrouter/` | Bounded JSON and cost lexemes (`decimal.ts`); observation types and partial facts (`observation.ts`); generation identity (`identity.ts`); completion and lookup metering (`metering.ts`); stored content validation (`content.ts`); operator generation lookup (`generation-lookup.ts`); completion normalization facade (`normalize.ts`). |
| `test/` | Offline package tests against compiled `dist/` (including native workflow fixture sources). |

**Test layout**

| Area | Path | Discovery |
| --- | --- | --- |
| Unit | `test/unit/*.test.mjs` | `pnpm test` (after `tsc`; five files) |
| OpenRouter adapter contract | `test/integration/openrouter-adapter.test.ts` | `pnpm typecheck:openrouter` and `pnpm test:openrouter` only; not ordinary CI discovery |

`pnpm --filter @offscreen/models build` and `typecheck` compile `src`. `test` runs the unit files against compiled `dist/`. `test:openrouter` runs the real maintained `@openrouter/ai-sdk-provider` 3.1.0 V4 chat adapter through `ai` 7.0.183 against a synthetic HTTP fixture inside `unshare --user --map-root-user --net` with an empty environment (`env -i`). The test refuses to start (`OPENROUTER_OFFLINE_REQUIRED`) outside a loopback-only namespace or with an ambient environment, uses a dummy key, replaces global `fetch` with a sentinel, and sends only through an injected fixture fetch. Both SDK packages are dev dependencies; there is no runtime export, provider factory or application edge. No provider, credential, SQL or native Temporal call is made. The adapter suite is an offline component contract, not a deployed OpenRouter service or funded path. The native qualification suite was retired (DB-D01 R1); a future funded path is designed from scratch.

**Observed adapter behavior (pinned versions, offline):** compatibility `strict` is required for stream usage (`stream_options.include_usage`); the default `compatible` mode omits it. Caller `providerOptions.openrouter` and `headers` replace the pinned model, routing and `Authorization`; an empty `provider: {}` clears routing. An absent provider `usage` object is normalized to explicit zeros with no raw usage evidence, so a normalized zero is not proof of zero charge. A truncated stream ends with finish reason `other`, not `stop`. A pre-aborted signal still reaches `fetch`, which must refuse it. These are SDK facts, not production guarantees; no production strict-consumer, financial or stream-terminal guarantee is inferred.

[Contract](CONTRACT.md) · [Platform integration and proof](../../../docs/technical/platform/inference.md) · [Usage custody](../../commerce/usage/README.md). Retained Core uses the native Workflow-safe model proxy and never imports this Node package. The historic Worker adapter composition is retired; future real wiring is subject to C01 and H02.
**Retired (DB-D01 R6, 2026-12-03):** the guarded provider, Temporal plugin, OpenRouter transport, operator lookup and Activity binding, together with `@offscreen/usage` and the inference-custody CLI. This package keeps only provider-free routing, request/wire, normalization and result utilities. A future funded path is designed from scratch and must prove reserve-before-dispatch, single-use permit, exact budget and identity, idempotent settlement and unknown-effect reconciliation.
