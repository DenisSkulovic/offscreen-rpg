# Guarded inference | selected E1 contract

> **Retired (2026-12-03, DB-D01 R6):** the guarded provider, Temporal plugin, transport, operator lookup and `@offscreen/usage` described below are deleted; the text is the retired design and a requirement list for any future funded path, not current source.

**Selected contract:** owner-ratified 2026-11-30, exact candidate `54718c9bf7fd12dec1b4ce768d927915d4f03d19`; [independent DEFENDED pass 02](https://github.com/DenisSkulovic/offscreen-rpg/blob/0c11d82004f1a59d70ec698c934e86c49513ebda/work/designs/open/inference-foundation/committee/pass-02.md). Source construction and native/funded qualification NOT RUN. Not a grant, deployment, implementation commission or proof of implementation.

Owns the Node-side model boundary, wire, route, normalization and guard. [Platform inference](../../../docs/technical/platform/inference.md) routes consumers and remaining proof. The independent budget rules and the single financial authority are owned by `@offscreen/usage/budgets` and `@offscreen/usage`. Existing synthetic Workflow history stays unchanged.

## Package composition

**Maintained workspace (HOR-AI-09, 2026-12-03):** `packages/ai/models` (`@offscreen/models`). E1 selection below records the original Inference Foundation package identity at acceptance.

Selected physical layout: activate `packages/ai/inference` as `@offscreen/inference` (Node-only; no Workflow import); internal route, wire, normalize, guarded-model, routing and provider adapter modules. Entitlement resolution lives in `@offscreen/entitlements`; the typed E1 budget rule/metric registry and pure resolved allocation-plan contract live in `@offscreen/usage/budgets` per [entitlements](../../commerce/entitlements/CONTRACT.md). Custody consumes the complete trusted plan, not model-specific quota branches. Select the Node-only commerce custody owner `packages/commerce/usage` (`@offscreen/usage`), preserving existing legacy SQL declaration placement and adding generic tables at the new owner. See [usage custody](../../commerce/usage/CONTRACT.md) for the exclusive paid-lane cutover and migration ownership. Inference depends on this narrow authority port, not Story Engine. Core never imports either Node owner. Worker composition creates the provider and ledger clients. No API or public endpoint for paid transport.

```mermaid
flowchart TD
    M[Trusted admitted mission / pinned grant] --> W[Agent Core workflow + Vercel loop]
    W --> A[Temporal model Activity]
    A --> G[Guarded LanguageModelV4 doGenerate]
    G --> L[Shared SQL usage custody]
    G --> P[Fixed OpenRouter wire adapter]
    P --> R[Constrained gateway model and base provider]
    R --> G
    G --> L
    G --> A
    A --> W
    W --> T[Validated static domain tools / typed terminal proposal]
```

The guard is mandatory for every model invocation; the credential is only in trusted Node transport composition. Reject any model ID outside the static binding, any unsupported SDK modality, remote download, provider-executed tool, arbitrary provider options, fallback, redirect or client-supplied route override. No raw transport export with credentials accessible to general domain callers. The synthetic E1 profile continues to refuse credentials and remains history-compatible. New funded mission profile/Workflow type/queue is separately selected by D06 with Worker owner; no modification of existing production or synthetic workflow histories to reinterpret old payloads. D03 supplies an isolated provider-free consumer specimen, not deployment/profile commission. No live secret in Workflow, model option or Temporal payload.

## SDK interface and result contract

Current Core `src/loop/generate.ts` uses `TemporalLanguageModel`, `generateText`, `maxRetries: 0`, `isStepCount`, sticky denial/failure, and a 10s fixture timeout. Select the installed `AiSdkPlugin` + `ProviderV4.languageModel` + `LanguageModelV4.doGenerate` seam; reject the custom proxy alternative. See the [SHA-bound offline SDK specimen](https://github.com/DenisSkulovic/offscreen-rpg/blob/54718c9bf7fd12dec1b4ce768d927915d4f03d19/work/designs/open/inference-foundation/INVESTIGATION.md). `MissionV1` and its outcome remain text-only and history-compatible. New versioned consumer path uses a trusted static recipe and schema registry; D05 owns actual scene schemas. Use `generateText({output: Output.object({schema, name}), maxRetries: 0, ...})` and deterministic `prepareStep`. Two recipes only: direct terminal (one model step), or one required named static read tool then terminal (two model steps). First step sets `activeTools:[name]`, `toolChoice:{type:'tool',toolName:name}`; second sets `activeTools:[]`, `toolChoice:'none'`. Apply `isStepCount(1|2)` plus existing sticky denial and limit checks. No automatic repair or fallback. V4 responseFormat JSON is present in both steps; guard must not transmit it in tool phase. Phase selection is independently checked against durable operation recipe and prior settled attempt, not inferred from a prompt or a new Activity ID. Stop before tool execution if more than one call, wrong tool, invalid args, unexpected content or unsafe outcome. Terminal phase omits tools/tool_choice and transmits strict JSON schema only. Verify schema identity against trusted recipe, not arbitrary model options. Tool result is bounded and paired with exact earlier tool ID. No tool-capable direct recipe, second tool, or terminal tool call. Preserve deterministic local output validation and terminal success only after known settled valid result.

`Context.current().info` provides `namespace` (name, not UUID), `workflowExecution.workflowId/runId`, `activityId`, `activityType`, `workflowType`, `taskQueue`, `isLocal`, `attempt`, `scheduledTimestampMs`, `currentAttemptScheduledTimestampMs`, `scheduleToCloseTimeoutMs`, `startToCloseTimeoutMs`. Require remote `invokeModel`, expected type and task queue, attempt 1 for a fresh effect, exact namespace name and Workflow/Run identity. Bind namespace UUID from trusted Worker configuration verified by existing `verifyNamespace` DescribeNamespace; do not claim the SDK context contains UUID. Resolve operation by unique native tuple in SQL, no operation or payer ID in providerOptions. New mission admission must bind exact Run and open envelope before releasing Workflow model execution; D06 chooses its native submission/release mechanism, but an unbound Activity must refuse without transport. A new Run never inherits a permit. Native identity and history/replay proof remain required at qualification; synthetic context in design specimen is not a native execution proof.

Internal result shape (semantic specimen; exact TypeScript ABI is implementation planning):

```ts
type InferenceReceipt = {
  operationId: string;
  attemptId: string;
  wireSha256: string;
  routeRevision: string;
  priceVersion: string;
  providerGenerationId: string | null;
  outcome: 'delivered' | 'refused-unsent' | 'failed-known-usage' | 'uncertain';
  usage: {
    input: number;
    output: number;
    reasoning: number | null;
    cachedRead: number | null;
    cachedWrite: number | null;
    chargedMicrousd: string;
  } | null;
  resultRef: string | null; // immutable private result; not a public capability
};
```

Only a durably settled accepted result becomes a V4 successful response. Persist exact bounded normalized model result and settlement atomically before returning; a duplicate may return that same result, never make another POST. The SDK owns model/tool iteration, Core owns static registry, tool argument validation, deterministic reservation, denial precedence and terminal validation. Do not hide provider uncertainty as a tool result, ordinary retryable exception or successful empty string. Map safe typed failure to the mission boundary and stop later model calls even when error handling changes; SQL guard independently refuses. Temporal cancellation remains terminal Workflow status and is not swallowed as success; settle known usage despite cancellation. Domain read tools use separately authorized pinned inputs, not provider-run tools. Side-effecting domain tool replay and publication remain D05/D06/D04 custody.

Strict wire projection supports text-only system/user messages, assistant text or exactly one prior function call, and the paired bounded tool result. Reject files, URLs-as-file parts, images, provider-executed tools, MCP, streaming, arbitrary providerOptions and nonallowlisted options. `AiSdkPlugin` must have an explicit refusing download function; `prepareFileUrls` executes before `doGenerate`. Tool phase requires exact one named function via OpenAI-compatible tools and `tool_choice:{type:'function',function:{name}}`; omit response_format. Terminal phase requires `response_format:{type:'json_schema',json_schema:{name,strict:true,schema}}`; omit tools/tool_choice. Strict schema is a bounded closed object subset: required declared properties, additionalProperties false, primitive/array/nested-object shapes only when accepted by strict provider schema; unsupported constructs refuse before dispatch. Existing `projectOpenAiStrictSchema` may be reused only with equivalence and negative fixtures. Omit `parallel_tool_calls` (not advertised); validate at most one returned call, exact known ID/name and parsed arguments. JSON must be a single bounded complete result, no trailing text, refusal, length, filter, unknown finish or multiple choices. Known charged invalid result settles before failure. Normalize into bounded V4 content/finishReason/usage only, warnings fixed allowlist; omit raw request/response, headers, arbitrary providerMetadata, nested causes or provider errors. Cancellation may abort transport but never suppress SQL settlement; throw only static safe errors after outcome custody. The SDK strips raw bodies but preserves other metadata and may retain causes; it is not a redaction boundary. The user-provided SDK specimen passed tool and terminal options, but does not test our future wire serializer or DB guard.

## Route: one model, one provider, one pricing revision

Select OpenRouter Chat Completions `openai/gpt-4o-mini`, OpenAI base provider slug `openai`, observed catalog row name `OpenAI | openai/gpt-4o-mini`. Supersedes the previously proposed GPT-4.1 Mini for E1 only: its 1,047,576 context exceeds the existing 200,000 per-request input policy ceiling, so a full-context reservation cannot fit without changing policy. GPT-4o-mini's advertised 128,000 context fits, and it advertises function tools, function tool_choice, structured_outputs, response_format, max_tokens and implicit caching. No dated upstream snapshot advertised for this route; pin gateway model, base provider and request configuration, not an individual upstream endpoint or immutable weights. E1 interface and custody proof does not depend on creative model quality. Do not select another model automatically; GPT-4.1 Mini remains a later candidate after tighter input-bound evidence. Observed catalog row and URLs in the [reviewed investigation](https://github.com/DenisSkulovic/offscreen-rpg/blob/54718c9bf7fd12dec1b4ce768d927915d4f03d19/work/designs/open/inference-foundation/INVESTIGATION.md).

Immutable route revision contains gateway origin/model, base provider slug, observed catalog identity and feature flags, allowed response model/provider (`openai/gpt-4o-mini`, `OpenAI`), input/output context limits, price ceilings, data policy, required metering, effective/expiry UTC. Ignore volatile uptime metrics in semantic preflight. Require exactly one positively eligible observed catalog row under the selected base slug at preflight and reject observed catalog drift, additional eligible variants, unknown eligibility or altered price/config. This is a conservative admission observation, not a lease on gateway topology. Use fixed HTTPS `https://openrouter.ai/api/v1/chat/completions`, `provider.only:["openai"]`, `order:["openai"]`, `allow_fallbacks:false`, `require_parameters:true`, `data_collection:"deny"`, `zdr:true`, `max_price:{prompt:0.15,completion:0.60,request:0}`. Account/workspace must additionally enforce ZDR (no safety-retention exception), disable prompt/response logging, response caching, BYOK, extra services and auto-top-up; dedicated key and bounded external credits/guardrail. The per-request ZDR flag alone does not disable gateway response caching. No cache opt-in header, server tools, presets, transforms, plugins, file parsing, search, media, retries, redirects or fallback; fixed non-streaming, one choice. ZDR endpoint eligibility and account settings are mutable operational facts; exact selected ZDR row was not retrievable in this design session. Require explicit positive current endpoint and account preflight before any paid grant, otherwise refuse; no live readiness claim. Only synthetic nonprivate content for first paid qualification. D06 separately proves real-domain data policy and history custody. Public pricing and routing filters are not a hard all-provider invoice guarantee.

**Selected guarantee (H02):** exact application origin, frozen request bytes, requested gateway model ID, one allowed base provider, no application retry/fallback, explicit parameter/price/ZDR/data-collection restrictions. OpenRouter documents base slug matching multiple endpoint variants and may change topology after preflight; no guarantee of a particular upstream endpoint, region, service tier, dated weights, no gateway-internal retry, or independent proof of retention behavior. The base-slug wire fields stay as shown. Preflight pins the observed eligible row and account configuration and refuses visible divergence; actual route decision remains external. Successful response requires reported `model` and `provider` to match the selected gateway model and OpenAI provider; these are observations, not exact endpoint attestations. Do not infer endpoint ID from those fields or fail solely because response lacks a field never promised by the API. If actual model/provider mismatch or known policy anomaly, settle uniquely attributable known charge, withhold result, hold/stop lane; missing required identity/usage preserves uncertainty. Recheck catalog/account before each separately authorized funded qualification and validate the currently approved route revision at each dispatch. A future consumer requiring exact physical endpoint or residency must be refused until a separately verified enforceable route contract exists. First paid fixture remains synthetic nonprivate; D06 must positively establish suitable privacy for any real content under this narrower contract.

Wire examples (fixture, not approved request):

```json
{
  "model": "openai/gpt-4o-mini",
  "messages": [
    { "role": "system", "content": "fixed recipe" },
    { "role": "user", "content": "bounded question" }
  ],
  "tools": [
    {
      "type": "function",
      "function": {
        "name": "read_source",
        "description": "Read pinned source",
        "parameters": {
          "type": "object",
          "properties": { "id": { "type": "string" } },
          "required": ["id"],
          "additionalProperties": false
        },
        "strict": true
      }
    }
  ],
  "tool_choice": { "type": "function", "function": { "name": "read_source" } },
  "max_tokens": 1024,
  "stream": false,
  "provider": {
    "only": ["openai"],
    "order": ["openai"],
    "allow_fallbacks": false,
    "require_parameters": true,
    "data_collection": "deny",
    "zdr": true,
    "max_price": { "prompt": 0.15, "completion": 0.6, "request": 0 }
  }
}
```

Terminal substitutes `response_format: {type:'json_schema',json_schema:{name:'result_v1',strict:true,schema:{type:'object',properties:{answer:{type:'string'}},required:['answer'],additionalProperties:false}}}` for tools/tool_choice, includes previous assistant tool call and matching tool result for tool recipe. Hash exact final UTF-8 bytes once; send those bytes unchanged. Check raw body length before parse (64 KiB decompressed cap, reject overflow); no response-body logging. Correlate top-level `id` (generation ID) under the exclusive durable claim in [usage custody](../../commerce/usage/CONTRACT.md); capture allowlisted `X-Generation-Id` if present, but do not depend on a Chat Completions header being present or equate generic request ID to generation ID. Header/body disagreement holds. Complete authenticated response must provide one generation identity, model/provider, native `usage.prompt_tokens`, `completion_tokens`, `total_tokens` (sum), and `usage.cost` (USD credits) with safe nonnegative counts/decimal. Parse cost as exact decimal lexeme using bounded JSON decimal preservation, not binary float multiplication; persist original decimal and round upward once to integer microusd. Cache counts (`prompt_tokens_details.cached_tokens`, `cache_write_tokens`) nullable if unavailable; reasoning subset of completion (nonreasoning route, nonzero reasoning unexpected and stops). Check subsets and total; missing required fields, uncorrelated/truncated reply or impossible accounting means unknown, not a fabricated charge. Known valid metering with invalid content/route still settles actual charge and stops as appropriate. Known route mismatch must never expose result as success. Record actual authoritative gateway charge and optional independently derived price estimate/difference; never use estimate as charge or imply invoice reconciliation. GET generation by exact stored, exclusively owned generation ID can support separately authorized reconciliation: require matching ID/model/provider and native token/cost fields `native_tokens_prompt`, `native_tokens_completion`, `native_tokens_reasoning`, `native_tokens_cached`, `total_cost`; distinguish standardized token fields and absent details. No automatic repeat POST, no refund on 404 or missing ID. No full provider billing service in E1. Account funding credit purchase fees are outside per-call spend; no purchases authorized.

## Provider prefix cache, not application response cache

OpenRouter documents automatic OpenAI prefix caching on eligible prompts from 1024 tokens, model-dependent rates; GPT-4o-mini public endpoint lists $0.15/M input, $0.60/M output, $0.075/M cached reads. Public docs describe pre-GPT-5.6 OpenAI models as having no separate write surcharge. These are public observations on 2026-11-29, not selected tariff or proof of cache hit. E1 preserves stable instruction/tool/schema and immutable context order, changing task input and volatile counters last; D05 chooses useful context. Preserve exact serialized message and tool/schema digests and common-prefix byte metric without inferring tokens. No padding, global cross-tenant cache key, Redis KV preservation, prompt cache key guesses or response reuse. No provider cache discounts in reservation; actual route price bounds include larger of cold/write costs. Separate cache read/write fields nullable when absent, reported cost and derived cost; count all input in quota, reasoning is a subset of generated. Unknown required usage blocks; do not treat absent cache counts as zero unless documented semantics make it known. No discount claim until reported. TTL/eviction/hit rate not contractual; warm repeated useful prefix with changing suffix is a separately funded observation, not an acceptance gate requiring a hit. Private content sent to provider only if route data policy explicitly allows it. No raw prompts in traces/logs.

## Bounds and operational ownership

Select one or two model rounds, zero or one static read tool, no repair, one in-flight paid operation. Separate local 32 KiB exact serialized wire cap (smaller effective cap always wins) from conservative input reservation. Use full 128,000 advertised native single-request context bound plus separate 1,024 generated ceiling, not chars/4, bytes-as-guaranteed-tokens, or clamp to lower policy. This deliberately over-reserves for a narrow E1 fixture; it assumes one native text completion under the documented context limit and no extra processing features. Unexpected provider overrun is fully settled/held, not clipped. Cold prompt price 150,000 and completion 600,000 microusd/M; public cache write has no surcharge for this family, verify absence of unexpected per-request/other fees in preflight and enforce `max_price.request:0`. Per-round reserve ceil((128000×150000 + 1024×600000)/1000000) = 19,815 microusd. Direct envelope 128,000 input/1,024 generated/1 round/19,815 microusd; tool recipe 256,000 input/2,048 generated/2 rounds/39,630 microusd; zero reasoning, one bounded read (max 8 KiB result) in tool recipe. Require explicit separate new owner grant, platform policy, account/run and windows at least covering the envelope; do not raise any lower current limit or reuse the old disabled 8k/$0.01 smoke preset. Full-context reservation is not a recommendation to send 128k tokens. This qualification strategy is too pessimistic for ordinary per-turn economics; later tighter verified tokenizer/framing bounds can improve it without changing custody. If provider capacity/prices/fee or privacy contract no longer satisfies selected route, deny rather than estimate smaller. No implied permission to reserve or spend these amounts.

Select `TemporalLanguageModel` Activity options scheduleToCloseTimeout 50s, startToCloseTimeout 40s, heartbeatTimeout 2s, cancellationType WAIT_CANCELLATION_COMPLETED, retry.maximumAttempts 1; SDK maxRetries 0. Mission absolute deadline <=150s, tool timeout <=10s. Conservative Activity deadline = min(scheduledTimestampMs+scheduleToCloseTimeoutMs, currentAttemptScheduledTimestampMs+startToCloseTimeoutMs, operation deadline); the second timestamp is schedule time, deliberately earlier than actual start. Use checked wall time + monotonic remaining time, DB UTC for durable checks; invalid timestamps, unexpected timeout or clock difference >1s from authoritative DB time refuse. Admission/dispatch each <=3s, transport <=20s including body, at least 10s reserved for settlement, 2s skew/overhead margin before grant of send permit; refuse if remaining budget insufficient, recompute after confirmed commit before POST. Post-commit expiry/cancellation is conservative unknown even if no POST occurred. Cancel transport promptly on native signal, use independent bounded settlement budget without propagating the canceled signal to SQL, do not extend dispatch deadlines. No provider HTTP under SQL locks. Durable dispatched blocks future sends even if forced shutdown interrupts settlement; current synthetic shutdown settings unchanged, new funded profile's graceful drain/force policy must preserve settlement custody and be qualified by D06. One dedicated managed pool in paid Worker, see [usage custody](../../commerce/usage/CONTRACT.md). Telemetry: exact bounded private Workflow/Run/Activity and operation/attempt correlation; static metric labels route/profile/state/reason, usage/cost/cache and latency; no raw prompt/result/headers/credentials, no high-cardinality IDs as labels. SDK telemetry off. Result/history remains private and bounded; no real domain payload until D06 authorization, retention, encryption and evidence checks.

## Realized generation policy (LLM-D01-01, source scope)

Realized and provider-free tested, **not exported and not wired to any consumer**: `src/execution/execute-generation.ts` is the private owner loop (deadline, independent attempt/regeneration caps, retry hint handling, owner cancellation, no regeneration after a preview handoff attempt or an uncertain financial effect, cleanup-unconfirmed refusal of the next attempt) over injected ports; `src/execution/stream-guard.ts` is a linear `wrapStream` middleware that allows one `doStream`, counts events, text code units and metadata bytes, refuses unsupported part types, and sets a sticky stop that cancels the single source once. Raw-body bytes are reported by the transport through `recordRawBytes`; the guard cannot see them itself. Streaming uses the SDK `experimental_streamTextLowMemory` (single reader, no tee) in the test harness `test/integration/generation-policy.test.ts` (`pnpm --filter @offscreen/models test:generation`, network-isolated).

**Open L-G01 finding (caps not widened).** Through the real OpenRouter adapter an 8,192-code-unit stream in 4- or 16-unit events stops at the 64 KiB metadata cap (the adapter emits about three events per upstream chunk) and the 4-unit case would also exceed the 256 KiB raw-body cap; 64-unit events and typed V4 sources pass. The metadata measure or the M/B profile needs a planner decision before streaming is accepted for production-shaped chunking. Complete generation is unaffected. Not claimed: any C01, financial, Usage or consumer behaviour, process-memory bounds, or live-provider behaviour.
