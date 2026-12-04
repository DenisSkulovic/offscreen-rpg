# AI-D01 | Revised E1 scope: OpenRouter first

**Standing:** owner-directed scope adjustment, author proposal, 2026-12-04. Repository `DenisSkulovic/offscreen-rpg`, `main=e1cd343829cb9c2caf7b24e99c1668baa79974ba`. Parent design [E1-DRAFT](E1-DRAFT.md) and independent [pass 01](committee/pass-01.md) remain historical evidence at their exact candidate `b289dd5c357d4d90590b1fd36ba2381f110700e9`. This amendment supersedes their provider-free-only scope selection, adapter deferral and optional mock-only lookup as the next evolution; it does not supersede their architecture, safety, custody or proof requirements. Revised scope requires focused independent review and owner ratification before construction planning/commission. No implementation, live calls, deployment, or spending authorized by this document.

## Decision and immediate engineering result

Owner confirmed a real OpenRouter account and a valid key in local `.env`, and asked to include the provider integration now. Key presence is an owner report, not a balance/validity check or spend authority. Repository spending rule historically identifies `.env.openrouter`; do not inspect, print, relocate, commit or load either credential file for automated tests. No secret-file/config changes now. Resolve actual local key location in a later authorized run, not by guessing. Select OpenRouter as the first provider; no second provider, universal gateway, SDK facade, model catalog service or new Agents engine.

The maintained `@openrouter/ai-sdk-provider` **is** the adapter. Pin candidate `3.1.0` and exercise its real V4 Chat model against controlled HTTP responses, using the existing `ai@7.0.183`, `@ai-sdk/provider@4.0.39`, `zod@4.6.7`, Node 24 and TypeScript 5.9.3. First construction adds actual SDK integration tests and native composition in `@offscreen/models` (not another synthetic LanguageModel replacement). Initially dependencies `ai` and `@openrouter/ai-sdk-provider` are exact dev dependencies because this scope has no executable application integration; promote to runtime dependencies only with the separately approved funded composition. If pnpm needs a different resolved peer/dependency closure, stop and return exact diagnostics; do not silently upgrade existing AI SDK pins or change root overrides. No raw credentialed model factory/export, production provider instance, ambient key reader, runnable live test, HTTP route, Worker plugin, or unguarded provider transport in E1. Ordinary tests and CI must not contact the provider even if the user's actual key is present. Real adapter construction in test code with a fake key and injected fake fetch is distinct from a fake provider implementation. No production wrapper solely to make a source delta. This provides a concrete version-pinned provider integration and discriminating evidence before building the real authorized binding. If a later owner-approved scope requires a reusable private adapter module, the native composition below moves there with the final transport fence, not before.

## Exact upstream evidence and implications

- [Release 3.1.0](https://github.com/OpenRouterTeam/ai-sdk-provider/releases/tag/3.1.0) at `6b5b1bc2826f29ecb2ad2a745fb59d0b7ecce972`, [tagged manifest](https://github.com/OpenRouterTeam/ai-sdk-provider/blob/6b5b1bc2826f29ecb2ad2a745fb59d0b7ecce972/package.json), blob `783d9158bd340971e8ccb87a8a8c7009a5b23225`: ESM, Node >=22, peers ai ^7.0.0 and zod ^3.25.76 or ^4.1.8; upstream dev pins ai 7.0.103 and provider 4.0.16. Existing repository versions satisfy declared peer ranges; exact resolved package install/typecheck/behavior NOT RUN. Do not equate release compatibility with qualified installed bytes.
- [Tagged provider.ts](https://github.com/OpenRouterTeam/ai-sdk-provider/blob/6b5b1bc2826f29ecb2ad2a745fb59d0b7ecce972/src/provider.ts#L149-L264), blob `6ebf91d5ce1e66678101e9e5cac5f574f328ecac`: native `createOpenRouter` accepts explicit `apiKey`, `baseURL`, `headers`, `fetch`; Chat model factory passes fetch, URL and headers to SDK model. Use explicit `chat()` native V4 object, not global default, string ID, dynamic registry, or unverified provider facade conversion. Credential loading is lazy; omitted key may resolve ambient key. Always explicit dummy key in tests. No serialization/deserialization of model objects or restoration of custom transport across process/workflow boundaries.
- [Tagged chat/index.ts](https://github.com/OpenRouterTeam/ai-sdk-provider/blob/6b5b1bc2826f29ecb2ad2a745fb59d0b7ecce972/src/chat/index.ts), blob `7b38ec418117b1a854c70f41dc5d63d7f29dad18`: `getArgs` (~162–177) spreads extraBody after base fields, `doGenerate` (~236–265) and `doStream` (~546–590) spread call-level `providerOptions.openrouter` afterwards, combine headers, POST `/chat/completions` with injected fetch and abortSignal. **This exact tag permits override of configured fields.** Rolling README's later shallow merge behavior is not the selected version contract. Defaults are not authorization. Future funded transport must inspect actual final request before each physical send and reject any drift/unsupported option; no arbitrary extraBody, headers or call-level providerOptions authority. `supportedUrls` (~70–77) includes external image/application URLs; both remote forwarding and SDK downloads must be refused in the first text-only live lane. Injection of provider fetch alone cannot constrain SDK downloads elsewhere. Tests prohibit arbitrary file/URL input and assert no unexpected network path. No provider-defined tools, response-healing, web search, auto router, BYOK, debug, fallback or repair. These are native capabilities but not admitted by this scope.
- `doGenerate` (~480–535) returns native usage, providerMetadata with provider and cost where present, and response.id/modelId/body; metadata may substitute zero for missing totals and empty provider name. `doStream` (~1235–1293) produces usage/metadata finish and raw usage; source-level parsing/terminal behavior is not authoritative billing. Inspect absent versus zero, cost lexeme precision, response identity and interrupted stream independently. Existing `models/src/providers/openrouter/{metering,decimal,normalize,generation-lookup}.ts` remain untouched and own historical evidence; do not discard lossless facts, assume numbers are exact currency, or reintroduce fixed E1 prices. No new ledger or recovery protocol in this slice.

Representative native test composition (illustrative, exact pinned compile pending):

```ts
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import { generateText } from 'ai';

// Only in an isolated test; fakeFetch rejects unexpected URL/method/body/headers.
const provider = createOpenRouter({
  apiKey: 'fixture-only-not-a-real-key',
  baseURL: 'https://openrouter.ai/api/v1',
  fetch: fakeFetch,
});
const model = provider.chat('openai/gpt-4o-mini', {
  provider: {
    only: ['openai'],
    allow_fallbacks: false,
    require_parameters: true,
    data_collection: 'deny',
    zdr: true,
  },
  usage: { include: true },
});
const result = await generateText({
  model,
  prompt: 'Return the fixture answer.',
  maxOutputTokens: 32,
  maxRetries: 0,
  abortSignal: AbortSignal.timeout(1000),
});
```

Fixture model/limits/routing are controlled synthetic inputs, not selection of a live model, upstream endpoint availability, price or workload budget. Do not assume real provider accepts these constraints without actual later qualification. Use native `Output.object`, `tool`, `streamText` as already proven with native mocks; don't create another general client API. Fake HTTP handler returns actual OpenRouter-compatible JSON or SSE, not a mocked `doGenerate` result. In addition to injected fetch, run test subprocess with scrubbed credentials, deny unexpected global fetch and SDK download function, and deny actual network at execution boundary (e.g. isolated process network namespace or equivalent verified offline runner). No real key, no external inference even on test failure; if network isolation cannot be guaranteed, stop affected experiment rather than use live fallback. No request logs containing secrets or real prompts.

## Concrete footprint and acceptance

| Path | Immediate selected change after review/commission |
| --- | --- |
| `packages/ai/models/package.json` | Add exact dev dependencies `ai: 7.0.183`, `@openrouter/ai-sdk-provider: 3.1.0`; retain existing provider/Zod pins and exports. |
| `pnpm-lock.yaml` | Native pnpm lock update only for selected dependency closure; serialize with MONO/other manifest owners, verify lock diff and frozen install. |
| `packages/ai/models/test/integration/openrouter-adapter.test.mjs` (proposed) | Real SDK composition with fixture fetch and bounded JSON/SSE fixtures; conventional node:test suite. Keep fixture helpers local until demonstrated reuse. |
| `packages/ai/models/README.md`, AI technical owner | Describe actual native integration, no live path, transferred C01/H01/H02 and M01–M04/L01 obligations. Preserve historical guarantees and provenance. |
| `packages/ai/models/src/index.ts`, `src/requests/wire.ts`, `src/routing/*`, `src/providers/openrouter/*` | Protected in this slice; no raw credentialed export, no replacement or retirement of legacy logic. |
| Agents, storyteller-developer, apps, Worker, CI deployment, env files, databases | No changes or activation. No paid/free external calls. |

Estimated source delta: one focused adapter contract test file plus manifest/lock and documentation, not a new runtime package. Exact task map follows review and ratification. Existing models test script references integration glob; now it has a real integration test; verify actual current script and build closure before commission. First scope intentionally does not write an inactive credentialed factory simply for aesthetics.

Proof matrix (new adapter proof essential before component acceptance; no install or runtime result claimed now):

| Test | Required distinguishing result |
| --- | --- |
| Pin and compile | Frozen install matches versions, explicit V4 object passes exact ai types, no string/default resolution, package declared imports and graph check; no unrelated pin changes. |
| Real SDK nonstream and structured | Actual JSON POST through injected fetch only, correct endpoint/method, fake authorization, selected model, output/token limits, strict routing/privacy/usage fields; one physical fixture fetch, text and structured output correctly parsed. Malformed schema/response rejected or clearly incomplete. |
| Real SDK tool and SSE | Native tool call + final answer uses two explicit fixture responses, no unknown/invalid effect; native stream emits ordered deltas, finish, usage and ID where exposed. Assert exact token/cost/ID fields when present, no invented zero/ID. Use no external tool effect. |
| Failure and override | Demonstrate call-level option/header override and route-clearing on actual pin as a diagnostic; do not misrepresent SDK defaults as a guard. Unexpected method/URL/body/headers/second send rejected by fixture; HTTP error, invalid 200, cancellation, truncated stream/missing usage, no retry/fallback, capture actual behavior rather than normalize unknown to success. |
| No spend/reachability | Scrub credential environment; fake key only; no provider network egress or implicit downloads; ordinary CI and apps/worker do not have a new live invocation or credential binding; existing exports and relevant legacy unit tests preserved. Model/provider calls: none external. |
| Financial activation (separate C01) | Actual reserved operation/per-physical-send permit and final outbound request guard, exact route and current upper price bound, durable charge/unknown recovery, no raw model export, same safeguards for stream and Temporal. Must use real authority and fake transport negatives before any separate live authorization. |

The later paid path is one actual OpenRouter SDK binding in Models, with exact validated configuration passed from trusted Node composition and a mandatory transport authorization fence owned by AI + Usage; no need to build another adapter protocol. Keep the existing funding/entitlement contract and local spend policy. A small owner-operated live evaluation may follow only after explicit bounded permission, current model/prices/remaining allowance verified and persistent cumulative reservations/settlement are established. Saved key and previous experiments are not present permission. No automatic retries, switches or hidden charges. If missing metadata or cost ambiguity occurs, stop and retain exposure. Native Temporal workload/plugin, legacy removal and strict product loop/stream acceptance remain gated independently.

## Author impact defense and review request

The revised first scope adds a real maintained SDK dependency and fake-HTTP proof, not another execution framework. Alternative of mock-only selector has low value now given concrete provider; live smoke first is unsafe until spending custody exists; raw REST reimplementation duplicates SDK and risks precision/identity regressions. Real provider adapter behavior is a better discriminating experiment than another mocked model. Additional peer/dependency footprint is confined to Models tests; no second provider, registry or runtime composition required. Material new scope is adapter integration and wire/metadata behavior; no change to domain ownership, financial authority or legacy contracts. Old findings C01/H01/H02 remain gated. M01 applies (explicit V4 object, no default provider); M02 and M03 remain consumer obligations plus concrete adapter diagnostic tests here; M04 preserve exact history and transfer; L01 no speculative folders. Author recommendation: submit focused impact review of this bounded change, not a new general AI architecture review. Evidence is tagged source/manifest and previous local mock receipt, not actual installed adapter proof. Exact package availability/closure, compile and fake-HTTP execution NOT RUN; gate component acceptance and any newly discovered material incompatibility, no live calls. No ratification, construction or paid authorization implied by scope adjustment.
