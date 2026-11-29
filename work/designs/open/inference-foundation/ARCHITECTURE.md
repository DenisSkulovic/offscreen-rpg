# Inference Foundation E1 | proposed target

**Authority:** design candidate only. Read README and CUSTODY together. The target is deliberately one route and one guarded model boundary; it does not replace the agent loop or become a new service.

## Composition and decision space

| Alternative | Judgment |
| --- | --- |
| Direct provider SDK inside Core Workflow | Reject: workflow determinism, secret/SQL ownership, retry/financial custody. |
| Wrap legacy Storyteller execution and pretend every mission is a generation | Reject: generation foreign keys, domain policy and publication coupling. |
| New remote inference service | Defer: additional admission and remote ambiguity, lifecycle, deployment, authentication. No separate scale requirement in E1. |
| General routing and provider packages | Defer: one fixed adapter/route does not justify separate packages per concern. |
| Vercel provider-compatible Node adapter at model Activity boundary | Preferred: reuse native loop and model Activity, put guard immediately before the irreversible effect. |

Proposed physical layout: activate `packages/ai/inference` as `@offscreen/inference` (Node-only; no Workflow import); internal route, wire, normalize and guarded-model modules. `ai/model-routing` and `ai/ai-providers` remain README-only. Extract common pure usage policy resolver into existing `@offscreen/usage-policy` while maintaining legacy import compatibility. Select the Node-only commerce custody owner `packages/commerce/usage-custody` (`@offscreen/usage-custody`), preserving existing legacy SQL declaration placement and adding generic tables at the new owner. See CUSTODY for the exclusive paid-lane cutover, migration ownership and remaining IF-E1-D02 evidence. Inference depends on this narrow authority port, not Story Engine. Core never imports either Node owner. Worker composition creates the provider and ledger clients. No API or public endpoint for paid transport.

```mermaid
flowchart TD
    M[Trusted admitted mission / pinned grant] --> W[Agent Core workflow + Vercel loop]
    W --> A[Temporal model Activity]
    A --> G[Guarded LanguageModelV4 doGenerate]
    G --> L[Shared SQL usage custody]
    G --> P[Fixed OpenRouter wire adapter]
    P --> R[Exact provider route]
    R --> G
    G --> L
    G --> A
    A --> W
    W --> T[Validated static domain tools / typed terminal proposal]
```

The guard is mandatory for every model invocation; the credential is only in trusted Node transport composition. Reject any model ID outside the static binding, any unsupported SDK modality, remote download, provider-executed tool, arbitrary provider options, fallback, redirect or client-supplied route override. No raw transport export with credentials accessible to general domain callers. The synthetic E1 profile continues to refuse credentials and remains history-compatible. New funded mission profile/Workflow type/queue is separately selected by D06 with Worker owner; no modification of existing production or synthetic workflow histories to reinterpret old payloads. D03 supplies an isolated provider-free consumer specimen, not deployment/profile commission. No live secret in Workflow, model option or Temporal payload.

## SDK interface and result contract

Current Core `src/loop/generate.ts` uses `TemporalLanguageModel`, `generateText`, `maxRetries: 0`, `isStepCount`, sticky denial/failure, and 10s fixture timeout. Current fixture `test/fixtures/model.mjs` implements `specificationVersion: 'v4'`, `doGenerate`, `doStream` refusal and provider factory `languageModel`. Prefer that interface, with exact native Activity context as attempt identity (CUSTODY). Existing timeout is not a real-provider default. Current `MissionV1` and `MissionOutcomeV1` are text-only; do not silently widen them or change history. For a new explicitly versioned consumer path carry trusted immutable operation reference and schema identity; Core's generic schema binding is a deterministic static registry selected by trusted definition, not a client-provided arbitrary schema. Core decides success only after local validation. D05 owns the actual scene schema. If the pinned plugin cannot carry identity or required options faithfully, use a narrowly typed custom model Activity proxy implementing the same V4 model contract, not a second agent loop. This choice is gated by IF-E1-D01; do not approve both as interchangeable implementation instructions.

Proposed internal result shape (specimen, not accepted TS API):

```ts
type InferenceReceipt = {
  operationId: string; attemptId: string; wireSha256: string;
  routeRevision: string; priceVersion: string;
  providerGenerationId: string | null;
  outcome: 'delivered' | 'refused-unsent' | 'failed-known-usage' | 'uncertain';
  usage: { input: number; output: number; reasoning: number | null;
    cachedRead: number | null; cachedWrite: number | null;
    chargedMicrousd: string } | null;
  resultRef: string | null; // immutable private result; not a public capability
};
```

Only a durably settled accepted result becomes a V4 successful response. Persist exact bounded normalized model result and settlement atomically before returning; a duplicate may return that same result, never make another POST. The SDK owns model/tool iteration, Core owns static registry, tool argument validation, deterministic reservation, denial precedence and terminal validation. Do not hide provider uncertainty as a tool result, ordinary retryable exception or successful empty string. Map safe typed failure to the mission boundary and stop later model calls even when error handling changes; SQL guard independently refuses. Temporal cancellation remains terminal Workflow status and is not swallowed as success; settle known usage despite cancellation. Domain read tools use separately authorized pinned inputs, not provider-run tools. Side-effecting domain tool replay and publication remain D05/D06/D04 custody.

Select terminal JSON schema native constraint where the route supports it. Require strict schema subset, bounded nonempty typed terminal JSON, parse and validate locally. Intermediate tool requests are ordinary native function calls, not magic strings; validate unique nonempty call IDs, known names, exact JSON arguments, no parallel provider requests in E1, no provider-executed results. The endpoint catalog does not advertise `parallel_tool_calls`; omit it rather than risk ignored/unsupported parameters. Accept at most one returned tool call per response; multiple calls are a charged-invalid result, no domain tool executes. Return tool-call parts to SDK only after settlement. For terminal text/JSON, reject length, refusal, content filter, ambiguous multiple choices, malformed or trailing JSON and incomplete calls. Invalid charged results settle usage; no auto-repair in E1. Test a tool round followed by terminal structured output on the actual pinned SDK. Prefer SDK native `Output` if compatible; otherwise explicit per-step schema binding and deterministic local validation, to be selected by D01 evidence. Do not assume simultaneous tools and strict output are supported just from separate feature flags.

## Route: one model, one provider, one pricing revision

Provisional configured E1 route: OpenRouter Chat Completions `openai/gpt-4.1-mini`, OpenAI endpoint only. Public endpoint catalog retrieved 2026-11-29 lists one OpenAI tag `openai`, dated upstream name `openai/gpt-4.1-mini-2025-04-14`, `max_tokens`, tools, tool_choice, structured_outputs, response_format, implicit caching; Azure is the other endpoint and is excluded. Catalog does not prove runtime response identity, ZDR eligibility or simultaneous schema/tool behavior. Refuse if catalog changes or required preflight evidence is missing; no actual mission evidence. Prefer this inexpensive non-reasoning baseline for interface/cost proof rather than optimize creative quality or route availability. No default if config missing. Direct OpenAI would reduce gateway ambiguity but would require separate credentials and usage reconciliation; existing OpenRouter mechanism and historical receipts favor reuse. Do not encode paid availability from this choice.

Route config immutable/versioned: internal route ID, exact gateway URL/path, model, upstream endpoint slug, allowed reported provider/model identities, permitted parameter set and schema subset, max input/output/context/response bytes, price upper bounds in integer microusd per million, supported usage fields, privacy/retention policy, effective/expiry UTC. No model list, fallback, dynamic URL, automatic price refresh or alias promotion. Provider list and current route metadata verified by authorized operator before grant activation; no secret or paid call needed for public documentation. Use `provider.only` plus singleton `order` if needed, `allow_fallbacks: false`, `require_parameters: true`, deny data collection and require route-specific ZDR where supported; if selected privacy/capability requirements cannot all pass, refuse rather than weaken. Endpoint slug must bind exact variant/region where relevant; provider brand alone is insufficient. Use no plugins, presets, transformations, response healing, web search or response caching. Disable SDK retries, manual retry, redirects and transport re-POST behavior; only one app transport invocation with frozen serialized bytes. Verify actual reported route/model; mismatch charged usage still recorded and account held. No auto-fallback or paid retry if OpenRouter cannot serve selected route.

Illustrative wire (the selected endpoint token and full message/schema conversion must be resolved in D01/D03):

```json
{"model":"openai/gpt-4.1-mini","messages":[{"role":"system","content":"fixed recipe"},{"role":"user","content":"bounded question"}],"tools":[{"type":"function","function":{"name":"read_source","description":"Read pinned source","parameters":{"type":"object","properties":{"id":{"type":"string"}},"required":["id"],"additionalProperties":false}}}],"max_tokens":1024,"stream":false,"provider":{"only":["openai"],"order":["openai"],"allow_fallbacks":false,"require_parameters":true,"data_collection":"deny","zdr":true,"max_price":{"prompt":0.4,"completion":1.6}}}
```

This is a structural fixture, not executable approved request. `max_price` uses USD per million tokens and limits listed token rates, not total request charge; pricing/fee upper bounds, exact endpoint privacy and usage remain D03 evidence gates. Terminal schema specimen: `response_format: {type: 'json_schema', json_schema: {name: 'result_v1', strict: true, schema: {type: 'object', properties: {answer: {type: 'string'}}, required: ['answer'], additionalProperties: false}}}`. Exact request identity includes actual wire bytes after all projection, max tokens, schemas/tool ordering, provider constraints and version. No second serializer after review/hash. Bounded non-streaming response body; capture provider ID as soon as response headers arrive and persist as diagnostic correlation without delaying settlement beyond deadline. Non-streaming selected to minimize parser surface; unknown without ID is a supported hold, not grounds for resend. Streaming internal alternative is deferred until exact early-ID and cost benefit justify it. Do not claim cancellation prevents charges.

## Provider prefix cache, not application response cache

OpenRouter documents automatic OpenAI prefix caching on eligible prompts from 1024 tokens, model-dependent rates; GPT-4.1 Mini public page lists $0.40/M input, $1.60/M output, $0.10/M cached reads. Public docs describe pre-GPT-5.6 OpenAI models as having no separate write surcharge. These are public observations on 2026-11-29, not selected tariff or proof of cache hit. E1 preserves stable instruction/tool/schema and immutable context order, changing task input and volatile counters last; D05 chooses useful context. Preserve exact serialized message and tool/schema digests and common-prefix byte metric without inferring tokens. No padding, global cross-tenant cache key, Redis KV preservation, prompt cache key guesses or response reuse. No provider cache discounts in reservation; actual route price bounds include larger of cold/write costs. Separate cache read/write fields nullable when absent, reported cost and derived cost; count all input in quota, reasoning is a subset of generated. Unknown required usage blocks; do not treat absent cache counts as zero unless documented semantics make it known. No discount claim until reported. TTL/eviction/hit rate not contractual; warm repeated useful prefix with changing suffix is a separately funded observation, not an acceptance gate requiring a hit. Private content sent to provider only if route data policy explicitly allows it. No raw prompts in traces/logs.

## Bounds and operational ownership

Start with operator-funded tiny fixture mission, maximum 3 model steps and 2 bounded static tools, no repair, sequential model calls, 1 in-flight funded dispatch per operation/run initially; global platform/account limits still apply. Per-request 8k input / 1,024 generated / 32KiB exact serialized bytes are conservative candidate smoke envelope from existing disabled preset, not general Storyteller capacity. For a multi-round fixture require explicit cumulative cap and final-request headroom; no multiplication by retries. Candidate HTTP 20s, Activity 40s, mission 150s with at least 10s reserved for settlement and remaining-time checks; exact SDK cancellation/heartbeat and DB queue/transaction budget must be proved (D01/D02). Never extend absolute deadline at retry or after clock reset. Start-to-close is not an operation deadline; use authoritative admission deadline and remaining native Activity deadline; local monotonic elapsed within attempt, DB UTC for durable time. Do not start HTTP if insufficient remaining send + settlement reserve; cancel body read on expiry; accounting recovery remains available after mission deadline. Settlement must not compete with unbounded new admissions; use bounded managed DB acquisition and reserved settlement capacity. No provider HTTP under SQL transaction. Scope telemetry: operation/attempt and exact Workflow/Run/Activity correlation only in bounded private logs; metric labels static route/profile/state/reason; counters and latency, reserved/settled/unknown liabilities, usage, cache read/write, response size, no credentials/prompt/raw result/headers, no high-cardinality IDs in metric labels. SDK telemetry remains disabled until sanitized and tested. Activity result/history private and bounded; real domain payload/history access, retention, encryption and evidence policy must be resolved before D06 adoption, not assumed from synthetic Core proof.
