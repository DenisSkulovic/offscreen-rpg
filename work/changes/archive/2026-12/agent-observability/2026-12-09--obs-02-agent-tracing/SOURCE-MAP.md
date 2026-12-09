# OBS-02 | source map

Main `340b10e3ab932e94dba4aca1bef8eb4c26576991`. `packages/foundation/observability/src/startup.ts::startTelemetry` owns one global SDK, no autoDetectResources, disabled NOOP, catch on shutdown; leave unchanged. `packages/foundation/observability/package.json` existing config/startup public exports and `test/unit/startup.test.mjs` test conventions. `apps/worker/src/main.ts` uses traces false; ordinary composition changes later OBS-03. `packages/ai/models/src/execution/step-invoker.ts::callOptions`, `runStep`, `createStepInvoker.prepareWire` both native `experimental_streamTextLowMemory`, one reader, `maxRetries:0`, `include` false; `invokeStepOnModel` public at `execution/index.ts`. `packages/ai/models/test/integration/step-invoker.test.ts` uses `requireOffline`, typed synthetic model/scripted completion, network namespace and empty env; keep its provider-free constraints. `packages/ai/models/package.json` test:step-invoker command, `tsconfig.step-invoker-test.json`. `committee/pass-03.md` confirms original specimen lock/source and native integration, not current runtime qualification. Local specimen `/home/dskul/offscreen-eval-specimens/obs-native-1/app/instrumentation.mjs`, `package-lock.json`, `evidence/run1/main.json` exact hashes in pass 03. Use native source and source-compatible pins, no reimplemented SDK. `prepareWire` has one caller path: `story-play/src/writing/steps/reserve.ts::prepareStableWire` (calls it twice), from `generate-step.ts`.

## Bound pins

Bound 2026-12-09 from the specimen lock (`package-lock.json` sha256 `1e9a60df…c275`, `app/instrumentation.mjs` `8d483458…e71d`, matching pass 03), reinstalled in a scratch folder, and `pnpm-lock.yaml`.

| Package | Pin | Where |
| --- | --- | --- |
| `@opentelemetry/api` | **1.9.1** | Observability and Models `dependencies`. The lock also holds 1.10.0 for other consumers; the trace SDK, core and resources exclude it (`<1.10.0`) and `@ai-sdk/otel` depends on 1.9.1 exactly |
| `@opentelemetry/exporter-trace-otlp-proto` | 0.223.1 (already locked) | Observability `dependencies`; Models dev only if the fixture exports |
| `@opentelemetry/sdk-trace-base` | 2.12.1 (already locked) | already in Observability; Models `devDependencies` |
| `@opentelemetry/core` | 2.12.1 (already locked) | Models `dependencies` (`suppressTracing`) |
| `@opentelemetry/context-async-hooks` | 2.12.1 (already locked) | Models `devDependencies` (fixture context manager) |
| `@ai-sdk/otel` | 1.0.183 (new; depends on `ai@7.0.183`, `provider@4.0.39`) | Models `devDependencies` |
| `@arizeai/openinference-vercel` | 3.3.7 (new; brings `openinference-core@2.9.2`, `genai@0.4.6`, `semantic-conventions@2.18.1`) | Models `devDependencies`; peer `@opentelemetry/semantic-conventions >=1.41.1 <2` is met by the locked 1.43.0 |

Installed interface at 2.12.1: `SpanProcessor` is `onStart`, optional `onEnding`, `onEnd(ReadableSpan)`, `forceFlush`, `shutdown`. A finished span exposes every field T01 inspects; an explicit resource is not merged with defaults; scope is `{ name }` only.

Native capture options. Integration `new OpenTelemetry({ tracer, enrichSpan, usage, providerMetadata, toolChoice, schema, runtimeContext, headers, … })`; the specimen set `usage`, `providerMetadata`, `toolChoice`, `schema`, `runtimeContext` to true and left `headers` unset. Per call `telemetry: { isEnabled, recordInputs, recordOutputs, … }`. **No option excludes reasoning text**: with a synthetic reasoning part, `invokeStepOnModel` puts it in `gen_ai.output.messages` on the LLM and AGENT spans. A `wrapLanguageModel` middleware that drops `reasoning-*` stream parts on the fixture model removed it and kept the output (offline, in memory).
