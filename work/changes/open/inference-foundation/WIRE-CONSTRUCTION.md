# Provider wire construction | IF-E1-03–05

Authority: `packages/ai/inference/CONTRACT.md` (ratified candidate 54718c9b). Node-only package, no actual provider call in source checks. Static fixture only; later product recipes need D05/D06. Tests use literal nonsecret data, injected fetch function, no network. No adapter imports Story Engine or Storyteller. `@offscreen/inference` manifest/tsconfig follow agent-core ESM `rootDir:src/outDir:dist`, NodeNext, `type:module`, build/typecheck/test scripts, `node --test test/*.test.mjs`; direct `@ai-sdk/provider` 4.0.39 and `zod` 4.6.7, `@offscreen/usage-policy` workspace after 02 if shared types used; select no runtime policy import until 14. Add custody and Activity/plugin dependencies in 14 only. Private internal files not package exports; root index initially exports immutable route and pure envelope API, not transport or credentials.

## 1. Route, bounds and preflight

`src/route.ts`: readonly registered route ID `openrouter:gpt-4o-mini-openai-e1`, revision `if-text-e1.v1`, price version `openrouter-4o-mini-e1.v1`, origin exactly `https://openrouter.ai/api/v1/chat/completions`, model `openai/gpt-4o-mini`, base provider `openai`, returned model exact gateway ID, returned provider `OpenAI`, issuer `openrouter:production`. Price ceilings prompt 150000/output 600000/cacheRead 75000 microusd per million, no separate cache write surcharge (must be positively verified), zero request fee, 128000 input / 1024 output, 32768 UTF-8 serialized bytes, nonstream. Immutable normalized route object, hash in Node on canonical validated JSON. Do not assert exact upstream endpoint/region/snapshot or live availability. No fallback. `src/reservation.ts::envelopeForRecipe(kind)` returns decimal-string vector requests=1/2, input=128000/256000, generated=1024/2048, money=19815/39630, jobs=0; ceiling per request using bigint ceil div. `checkEffectiveBounds` checks every existing limit (including reasoning 0, retained read 0/8192 and count 0/1, rounds, in-flight >=1, per-request bytes min actual policy cap and 32768; narrower policy denies, no clamping). Context capacity not actual prompt size or hard invoice guarantee.

`src/preflight.ts`: `validateRouteObservation(route, observed, nowMs)` pure strict parsed record, selected semantic catalog row name/model/base provider, supported flags (tools,tool_choice,structured_outputs,response_format,max_tokens, implicit cache), advertised capacity and rate/fee bounds; exactly one positively eligible public row, explicit known absence of additional/private eligible variant. Known account config flags ZDR enforced/no exception, logging and response cache off, BYOK/extra services/auto-top-up off, isolated credential and external credit guard; observed exact identity/hash, effective/expires interval (expiry mandatory; caller cannot supply own verified receipt). Return static allowed/refused and canonical semantic observation bytes; ignore volatile uptime only. This validates recorded evidence, not collection of actual account facts; 15/paid activation owns protected observation provenance. Unknown, changed semantic value, expired, multiple variants or consumer requiring exact physical endpoint refuses. No automatic fetch of catalog here. Do not expose an operator-supplied JSON boolean as live authority. Preserve known charge if postdispatch route differs (05/10). `routeRevision` immutable version plus digest pinned at open/dispatch; actual fresh eligibility is later explicitly authorized.

## 2. Exact SDK projection and strict schemas

`src/recipe-contract.ts` contains private data-only specimen registry `direct.v1`, `read-then-result.v1`, `result_v1` schema object `{type:'object',properties:{answer:{type:'string'}},required:['answer'],additionalProperties:false}`; named tool `read_source`, description `Read pinned source`, input schema `{type:'object',properties:{id:{type:'string'}},required:['id'],additionalProperties:false}`. Canonical equality of trusted schemas via sorted object keys, preserve arrays; no schema inference from prompt. New Core path in 13 uses the complete exact fixture registry by value (no Node import), compare in 16; real schema selection future D05. The following literal is controlling for both implementations and the independent 07 authority digest. For strict subset only object/array/string/boolean/number/integer/null, objects all declared properties required and additionalProperties false, arrays exactly one items schema; refuse `$ref`, union, optional, unsupported validators/metadata, duplicate property names, depth >8, >64 properties total, schema >8192 UTF8 bytes. Root must closed object. E1 fixture uses just strings; local validation noncoercive strict object keys, finite values; limits are enforced separately. V4 tool `strict` true (or absent only if trusted fixture explicitly selected; choose strict true in 13). No tool/provider options, provider-executed tools, inputExamples, dynamic or file parts.

### 2.1 Exact approved recipe specimen (IR-H02)

The complete data-only `E1_RECIPE_REGISTRY` is the following object (array order is significant; JSON layout is not). Implement independently as immutable deep-frozen literal in `inference/src/recipe-contract.ts` and Workflow-safe `agent-core/src/missions/typed-contracts.ts`; export named constants from these internal modules, not a public mutable registry. `canonical-json.ts` serializes by recursively sorting own object keys in JS code-unit order, preserving arrays and scalar strings exactly, with no whitespace, JSON UTF8 and no BOM/newline. Hash **the complete object**, not an individual schema or the request. Expected SHA256 `sourceDigest` = `05a48763efdad0f56f43a62e65b811d1422f04788eff08a45b6e1333d5d357ae`. Custody 07 uses this independently pinned literal digest in its authority reader and verifies the actual route-map and binding/grant tuple against it; no import from Core/inference. Independent equality in 16 reads both compiled data-only modules, canonicalizes using independent test code, hashes both and checks the literal digest, exact bytes and custody constant. Do not change any field while keeping the revision. No arbitrary prompt registry.

```json
{
  "schemaVersion": 1,
  "modelId": "openrouter:gpt-4o-mini-openai-e1",
  "recipes": [
    {
      "id": "direct.v1",
      "instructions": "Return one JSON object with the answer field. Do not call tools.",
      "phases": [
        "terminal"
      ],
      "tool": null
    },
    {
      "id": "read-then-result.v1",
      "instructions": "Call read_source exactly once. Use its result to return one JSON object with the answer field.",
      "phases": [
        "tool",
        "terminal"
      ],
      "tool": {
        "name": "read_source",
        "description": "Read pinned source",
        "strict": true,
        "schema": {
          "type": "object",
          "properties": {
            "id": {
              "type": "string"
            }
          },
          "required": [
            "id"
          ],
          "additionalProperties": false
        }
      }
    }
  ],
  "result": {
    "name": "result_v1",
    "schema": {
      "type": "object",
      "properties": {
        "answer": {
          "type": "string"
        }
      },
      "required": [
        "answer"
      ],
      "additionalProperties": false
    }
  },
  "bounds": {
    "maxOutputTokens": 1024,
    "toolIdBytes": 128,
    "toolArgsBytes": 1024,
    "readIdBytes": 256,
    "readResultBytes": 8192,
    "terminalBytes": 8192
  }
}
```

`prepareWire` receives the server-resolved recipe ID and pinned `sourceDigest` with phase/prior call from `ResolvedInvocation`, requires the literal digest and recipe exists; actual V4 first system message content must equal the selected literal instructions string exactly (no trimming, normalization, interpolation, or equivalent wording). Require exact model, result name/schema and phase sequence/tool fields from registry. Core bindings independently refuse changed instructions before invoking SDK. User input remains variable bounded data, not a registry field. `recipe-contract.ts` exports private `isToolCallId(value:unknown):boolean` (nonempty string, valid Unicode scalars, UTF8 byte length <=128, no C0 U+0000..001F, DEL or C1 U+007F..009F; exact equality without trim/normalization) and `validateReadArguments(value:unknown)` (strict own data object, exactly one string `id`, nonblank, valid scalars, <=256 UTF8 bytes, canonical args <=1024 UTF8 bytes). These same helpers are used in wire and normalization. Actual prior V4 `LanguageModelV4ToolCallPart.input` is a parsed unknown value, not JSON text: validate then canonicalize and compare with exact settled `priorToolCall.inputJson`. Never coerce it to string. Generated `LanguageModelV4ToolCall.input` is JSON-encoded text: parse provider arguments with duplicate-aware `parseBoundedJson` from 05, validate, then canonicalize. Apply same duplicate-aware parse to terminal JSON text (including escaped-equivalent keys). Reject invalid tool-call ID, arguments, or terminal content before delivery; independently valid correlated usage still settles as known-invalid. Guard checks stored/reconstructed result using same private recipe/ID/shape predicates before returning to SDK, including duplicate replay. Core validates exact read arguments again before effects, and counts only its allowed read.

`src/wire.ts::prepareWire({options,phase,recipe,priorToolCall,byteLimit})` accepts actual pinned `LanguageModelV4CallOptions` and server-resolved phase, not a caller-chosen phase. Validate options own enumerable fields, allow undefined SDK placeholders; require `maxOutputTokens=1024`, responseFormat exact JSON schema/name both steps, `toolChoice` required named tool first/none second; direct terminal no tools. Reject meaningful unselected sampling/stop/reasoning/seed/etc options; allow absent/default-only providerOptions and SDK user-agent header only, ignore it rather than forward; reject every other supplied header; abortSignal used locally only. Validate role order: system text, user text-only parts (concatenate in order), terminal after tool recipe additionally exactly one assistant tool call (no extra text) and one paired tool text/JSON result representing bounded string, match prior settled ID/name and canonical arguments; result UTF-8 <=8192, tool args <=1024 bytes, no providerExecuted or per-part providerOptions. No extra messages. Direct/tool initial phase only system+user. Refuse unknown or missing role/part; no remote download. Use fixed ordered object shape for JSON body (model,messages, then tools/tool_choice OR response_format, max_tokens,stream,provider) from canonical contract; stable sorting within schema and tool args only; exact provider flags `only/order:['openai'],allow_fallbacks:false,require_parameters:true,data_collection:'deny',zdr:true,max_price:{prompt:0.15,completion:0.60,request:0}`; omit parallel_tool_calls, tools in terminal, response_format in tool. Encode once UTF-8; hash SHA256, return private immutable body string, byte length, hash, stable component hashes. Recompute same hash and byte count before consuming permit in 14; do not reserialize from mutated options. No prompt/result/body in logs. No provider response cache. Reject wire >min(byteLimit,32768). Prior tool IDs must pass the shared `isToolCallId` predicate in §2.1, not arbitrary key lookup. `canonical-json.ts` strict data serializer rejects coercion/accessors/cycles, strings with unpaired UTF16 surrogates; preserve input text otherwise. Use Node crypto only in Node package.

## 3. Response parser and exact cost

`src/providers/openrouter/decimal.ts`: bound whole response to 65536 decompressed bytes *before* parse; fatal UTF-8 decode. `parseBoundedJson` native JSON.parse validation plus lexical structural walk of original text: JSON strings scanned with escape handling, decoded by JSON.parse per token; track object keys in per-object Set and reject duplicates (including escaped-equivalent keys); arrays ordered; depth <=32, max 4096 values, numeric tokens exact JSON grammar, preserve numeric lexeme by structural path, consume entire input except JSON whitespace. No regex search for cost across nested strings. Numeric field required as JSON number (no quoted coercion). Cost decimal parse sign nonnegative, lexeme <=64 chars, exponent absolute <=18, mantissa <=32 digits; calculate `ceil(value*1_000_000)` using bigint scale, if integer cannot fit SQL bigint (<=9223372036854775807) classify unknown metering and stop rather than truncate. Keep exact original lexeme; preserve representable over-reservation actual. Zero only explicit zero, no negative/NaN/infinity. Token counts strict nonnegative safe integers, SQL bigint for financial counters. Required total=sum input+output, subset bounds cache read+write<=input if both known; reasoning<=output. Optional absent cache/reasoning null, not fabricated zero. Nonzero reasoning unexpected => known charged invalid, lane stop; invalid subset/total => unknown. Independent derived cost optional estimate (cache counts missing => null; no inference of hit), never replaces supplier charge.

`src/providers/openrouter/normalize.ts`: `normalizeCompletion(rawText, observedGenerationHeader, expectedPhase, recipe)` -> structural `ProviderObservation` defined in [CUSTODY-CONSTRUCTION §1](CUSTODY-CONSTRUCTION.md#1-shared-data-locks-and-transaction-boundary), without importing custody in 05. `known-valid` carries complete `KnownFacts` and plain bounded `StoredResult`; `known-invalid` carries complete facts and static code, no result; `unknown` carries trusted issuer, nullable generation ID and independently validated `PartialFacts` (all absent fields explicit null), static code. Authenticated transport response only; ID max 256 UTF-8 bytes, exact case-sensitive, no trim, reject control/NUL; disagreement gives no claim and null identity. Required model/provider strings, prompt/completion/total, cost; missing/invalid => unknown. Parse independently of content: unique receipt and complete metering can settle even if choices/content/route invalid. Exactly one choice, expected finish `tool_calls` for one named function call, `stop` for terminal; reject refusal, extra content/tool calls, unknown finish, invalid tool-call ID/arguments or schema under §2.1. Parse nested JSON strings with the same duplicate-aware parser before canonicalization. StoredResult uses exact phase, content:[{type:'tool-call',toolCallId,toolName:'read_source',input:canonicalJSON}] or content:[{type:'text',text:canonical validated JSON}], finishReason:'tool-calls'|'stop', usage:KnownUsage; no SDK metadata or undefined. Terminal result byte cap 8192, tool args cap 1024. V4 reconstruction belongs exclusively to 14 after confirmed durable delivery. Unknown or invalid output never returns success. `normalizeGenerationLookup` for 11/15 accepts only exact stored ID/model/provider and native token fields/total_cost, compatible prior immutable evidence; GET never automatic, no 404 refund. Usage units and original cost lexeme retained. Canonical sanitized evidence digest is defined by custody §1 and independently checked by 14; no raw response hash or prompt in telemetry.

## 4. Bounded transport

`src/providers/openrouter/transport.ts` internal `createTransport(fetchFn,credential)`; no root export. 14 consumes process-local permit before calling it. Fixed HTTPS URL, POST exactly prepared body string, fixed Content-Type application/json and Authorization Bearer secret; `redirect:'error'`, no retry, no cookie/auth passthrough; `AbortController` ties Activity cancellation and <=20s monotonic deadline including reader. Read response body via reader, count raw decompressed bytes; abort/cancel on overflow; check fatal decoder; only allowlisted generation header, HTTP status and bounded timing returned; no raw headers, raw exception/cause or credentials. Non-2xx without complete correlated known metering => unknown; no free 4xx assumption. Header/body correlation checked independently, no guessing generic request ID. Transport catches all failures into static outcome; remove listener/timeout and cancel reader in finally. Use fake fetch in tests (global fetch stub throws; counter 0 on preflight/guard negatives). GET reconciliation is distinct private bounded method in 11/15, no automatic follow-up. Never perform HTTP inside SQL transaction. The external gateway may internally retry; only one application POST guaranteed.
