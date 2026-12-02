# Inference

**Selected contract:** owner-ratified 2026-11-30, exact candidate `54718c9bf7fd12dec1b4ce768d927915d4f03d19`; [independent DEFENDED pass 02](https://github.com/DenisSkulovic/offscreen-rpg/blob/0c11d82004f1a59d70ec698c934e86c49513ebda/work/designs/open/inference-foundation/committee/pass-02.md). Source construction and native/funded qualification NOT RUN. Not a grant, deployment, implementation commission or proof of implementation.

`@offscreen/inference` is selected for Node-only activation in this grouped leaf. The package manifest, TypeScript build and guarded inference source are present under `packages/ai/inference/`. Owns guarded inference orchestration, internal model routing, provider communication and adapters, immutable wire and normalized metering. Routing and provider adapters are **internal** responsibilities of this package (`src/routing/`, `src/providers/`), not separate workspaces. Excludes agent iteration, commercial policy and ledger authority.

**Source layout**

| Path | Responsibility |
| --- | --- |
| `src/index.ts` | Public package exports (routing, preflight, guarded plugin surface). |
| `src/plugin.ts` | Temporal AiSdk plugin composition around the guarded provider. |
| `src/operator-lookup.ts` | Stored-claim generation lookup adapter for operator recovery. |
| `src/requests/` | E1 recipe registry and canonical JSON (`recipe-contract.ts`, `canonical-json.ts`); shared prompt/data helpers (`data.ts`); call-option and header validation (`options.ts`); prompt parsing and OpenRouter message assembly (`messages.ts`); wire types and `prepareWire` orchestration (`wire-types.ts`, `wire.ts`). |
| `src/execution/` | Custody guard port and guarded provider (`guard-contract.ts`, `guarded-model.ts`); SDK-facing stored-result projection (`model-result.ts`). |
| `src/temporal/` | Activity context binding, time budgets and native skew checks (`activity-binding.ts`). |
| `src/routing/` | Immutable E1 route descriptor, recipe envelopes, effective bounds, observation preflight. |
| `src/providers/openrouter/` | Bounded JSON and cost lexemes (`decimal.ts`); transport (`transport.ts`); observation types and partial facts (`observation.ts`); generation identity (`identity.ts`); completion and lookup metering (`metering.ts`); stored content validation (`content.ts`); operator generation lookup (`generation-lookup.ts`); completion normalization facade (`normalize.ts`). |
| `test/` | Offline package tests against compiled `dist/` (including native workflow fixture sources). |

**Test layout**

| Area | Path | Discovery |
| --- | --- | --- |
| Unit | `test/unit/*.test.mjs` | `pnpm test` (after `tsc`) |
| Integration | `test/integration/*.test.mjs` | `pnpm test` |
| Native workflow fixture | `test/native/typed-inference.workflow.ts` | Bundled by `tools/verification/suites/packages/inference/native-cases.mjs`; not in `pnpm test` |

`pnpm --filter @offscreen/inference build` and `typecheck` compile `src`. `test` runs `node --test test/unit/*.test.mjs test/integration/*.test.mjs` against compiled `dist/` and sibling `packages/ai/agent-core/dist` where assigned; it does not invoke providers, SQL, or native Temporal. Private operator qualification is owned by `tools/verification/suites/packages/inference/qualify.mjs` (separate permission; not the package `test` script).

[Contract](CONTRACT.md) · [Platform integration and proof](../../../docs/technical/platform/inference.md) · [Usage custody](../../commerce/usage/README.md). Core calls the native Workflow-safe model proxy, never imports this package. Worker composition supplies the Node adapter.