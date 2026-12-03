# Models

**Selected contract:** Inference Foundation E1, owner-ratified 2026-11-30, exact candidate `54718c9bf7fd12dec1b4ce768d927915d4f03d19`; [independent DEFENDED pass 02](https://github.com/DenisSkulovic/offscreen-rpg/blob/0c11d82004f1a59d70ec698c934e86c49513ebda/work/designs/open/inference-foundation/committee/pass-02.md). Source construction and native/funded qualification NOT RUN. Not a grant, deployment, implementation commission or proof of implementation.

`@offscreen/models` is the maintained grouped workspace for Inference Foundation E1 Node-side execution. It lives at `packages/ai/models/`. The workspace owns model configuration, authorized execution, provider adapters, normalized usage metering, and provider recovery (`operator-lookup` export). Internal routing and provider wire responsibilities stay inside this package (`src/routing/`, `src/providers/`), not separate workspaces. Excludes agent iteration, commercial policy and ledger authority.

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
| Unit | `test/unit/*.test.mjs` | `pnpm test` (after `tsc`) |
| Integration | `test/integration/*.test.mjs` | `pnpm test` |

`pnpm --filter @offscreen/models build` and `typecheck` compile `src`. `test` runs `node --test test/unit/*.test.mjs test/integration/*.test.mjs` against compiled `dist/` and sibling `packages/ai/agents/dist` where assigned; it does not invoke providers, SQL, or native Temporal. The native qualification suite was retired (DB-D01 R1); a future funded path is designed from scratch.

[Contract](CONTRACT.md) · [Platform integration and proof](../../../docs/technical/platform/inference.md) · [Usage custody](../../commerce/usage/README.md). Core calls the native Workflow-safe model proxy, never imports this package. Worker composition supplies the Node adapter.
**Retired (DB-D01 R6, 2026-12-03):** the guarded provider, Temporal plugin, OpenRouter transport, operator lookup and Activity binding, together with `@offscreen/usage` and the inference-custody CLI. This package keeps only provider-free routing, request/wire, normalization and result utilities. A future funded path is designed from scratch and must prove reserve-before-dispatch, single-use permit, exact budget and identity, idempotent settlement and unknown-effect reconciliation.
