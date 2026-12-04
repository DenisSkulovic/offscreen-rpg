# AI-D01 | Native AI foundation, first target proposal

**Standing:** author proposal with bounded self-defense and local offline evidence, 2026-12-04; overall retirement/funded activation evidence-gated. Not independently reviewed, ratified, Ready, commissioned or funded. Source: `DenisSkulovic/offscreen-rpg` published `main=f2cb74638afd9e74da67c32d34fd752f6d958a3c`. Local installed SDK versions and committed consumer search subsequently reported by owner at `c2ba99442c0bff7461635fa89c694f10bfb2f6a3`; see sections 6–7. Other worktrees, live histories/obligations and native environments remain unobserved. [Assignment](README.md). Historical MDL/AGT dossiers are inputs, not separate commissions.

## Decision in brief

Propose one reusable **Node-side model boundary** (`@offscreen/models`) plus native AI SDK composition in actual consumers, rather than two generic execution frameworks. Retire the existing `@offscreen/agents` production-intended Mission protocol once the surviving synthetic consumer, histories and evidence are safely reconciled. Until that separate authorized closure, preserve the old contracts. A second reusable agent workspace is justified only by a real cross-consumer policy or a genuinely shared execution capability, not by the fact that tools and loops exist. Native SDK tools, messages, structured output, generation and loop result types are the common vocabulary. Domain-owned workflows and activities use native Temporal; no shared workflow runtime and no generic Storyteller protocol in AI.

Select a provider-free evolution first. Model selection and execution policy can be exercised with native mocks and isolated fake transport. Funded model construction/credential access is **not selected** before USG/ENT seam convergence and approved financial proof. Do not write a permissive permit implementation or a supposedly temporary funded route. Domain construction and deployment are separate commissions. The target funded architecture below is a boundary design, not a complete commercial protocol or authorization to implement it.

## 1. Actual baseline and disposition

Git recursive tree complete at the source revision. Under `src/` and `test/`, Models has 19 source + 5 test files, 142,669 bytes; Agents has 15 source + 10 fixture/test files, 94,218 bytes. Counts exclude manifests/docs, and measure stored UTF-8 bytes, not complexity or future deletion totals. Current manifests: Models `@ai-sdk/provider` 4.0.39 and Zod 4.6.7; Agents `ai` 7.0.183, `@ai-sdk/provider` 4.0.39, `@ai-sdk/mcp` 2.0.66, `@temporalio/vercel-ai-sdk` 2.0.0, `@temporalio/workflow` 1.24.0, `long`, `protobufjs`, Zod. Neither declares a runtime workspace dependency on the other. The old cycle in separate dossier descriptions is not a current manifest cycle.

| Actual source (relative to `packages/ai/`) | Useful idea | Proposed disposition (not edits) |
| --- | --- | --- |
| `models/src/index.ts`; `routing/route.ts` (`inferenceRoute`, `hashRouteDescriptor`), `reservation.ts` (`envelopeForRecipe`, `checkEffectiveBounds`), `preflight.ts` (`validateRouteObservation`) | Explicit model/provider identity, bounded exposure, deny drift/unsupported route | Replace frozen E1 route and recipe-specific envelopes with trusted configured aliases and conservative per-dispatch constraints. Commerce owns budget math and custody. Preserve evidence of old exact route, privacy and price refusal. Do not reuse E1 price literals. |
| `models/src/requests/{wire,wire-types,recipe-contract,canonical-json,data,messages,options}.ts` (`prepareWire`) | Canonical identity, bounded actual payload, rejects unsupported options | Retire custom E1 prompt/schema/wire serializer after native adapter proof; use SDK's message/tool/Output types and serialization. Only a narrowly justified request binding or transport validation survives, if native options cannot enforce a real invariant. Do not pin synthetic instructions/digests in foundation. |
| `models/src/providers/openrouter/{normalize,observation,identity,content,metering,generation-lookup,decimal}.ts` (`normalizeCompletion`, `normalizeGenerationLookup`, `parseCompletionMetering`) | Exact cost facts, external generation identity, conflicting/missing evidence, known-invalid vs unknown | Preserve original evidence and recovery obligation. Native adapter supplies content/usage; retain only verified provider-specific observation and lookup needed for financial recovery. Cost precision must not silently regress to floating point. Do not port custom bounded JSON parser, exact key grammar or hard-coded E1 rate calculation as generic policy; if SDK loses authoritative precision, prove the smallest lossless receipt extraction or reject that funded route. |
| `models/src/execution/model-result.ts` (`storedResultDeliverable`) | Correct terminal result independent of charge status | SDK output validation plus domain-specific semantic validation; remove E1-only `{answer}` and read_source result projection once no caller/history needs it. |
| `agents/src/index.ts`, `missions/{contracts,typed-contracts,validate}.ts`, `context/assemble.ts` | Serializable trusted inputs; bounded prompts; no authority in model/user input | Retire generic definitions/mission recipes/duplicate validators after synthetic consumer closure. Domain owns its workflow input and schemas; use Zod at ingress and actual authorization at effects. Preserve old IDs and payload meaning until explicit retirement. |
| `agents/src/loop/{generate,generate-typed}.ts`, `runtime/{execute,execute-typed}.ts`, `workflow.ts` | Native `generateText`, `TemporalLanguageModel`, no retry, deterministic workflow execution and cancellation | Keep native pattern, not two bespoke wrappers. Domains implement their own workflow functions; no generic run-mission workflow, no forced Temporal for direct calls. |
| `agents/src/tools/{dispatch,registry,typed-read}.ts`, `policy/limits.ts` (`createMissionLedger`, `reserveTool`, `resolveOutcome`) | Positive tool set; validate before effect; reserve per-run count before await; denial/failure cannot become success | Native `tool`, schema, static tool map and `isStepCount`; small caller-local count guard where required; domain authorizes each effect. SDK stops alone cannot bound parallel tools. Extract reusable policy only with a real caller/second consumer or trust boundary. No dynamic registry or synthetic dispatch envelope. |
| `agents/src/telemetry/summary.ts` | Sanitized status/counts | Native SDK telemetry where safe and existing observability owner; domain reports meaningful outcome. No custom event catalogue. |
| Models unit `decimal`, `normalize`, `wire`, `model-result`, `route`; Agents unit `admission`, `limits`, `registry`, `typed-contracts`, `fixtures`; Agents `test/fixtures/` | Valuable negative cases and conversation-driven mock, exact replay/cancel evidence | Migrate safety scenarios to native mocks and actual integration boundaries; do not retain literal wire SHA, fixture registry, 4096/1024 fixture limits as product invariants. Preserve original proof at its SHA, not as fresh PASS. |

Current `models` README/CONTRACT and `docs/technical/platform/inference.md` explicitly mark the guarded paid path, transport, plugin, operator lookup and Usage retired (DB-D01 R6); the README's older layout text is not proof of live functionality. No paid route in current root exports. `agents` exposes pure types and workflow-ID function at root, legacy `./workflow` runtime. `apps/worker/src/main.ts` currently reports no compiled workload and exits nonzero; Worker manifest has no Temporal/AI runtime dependency. API/Web manifests have no AI package dependency. `packages/platform/storyteller-developer/package.json` **does** depend on `@offscreen/agents`; `src/profile.ts` uses `AgentDefinitionV1`/`MissionV1` and synthetic text, `src/client-primitives.ts` uses `missionWorkflowId` and exact Run checks, `src/http-mission.ts` uses those contracts and native Temporal history/RPCs. This is a surviving developer-only consumer, not product Storyteller. Proposed closure: jointly retire orphaned synthetic platform package if verified no active caller or obligation; otherwise keep its existing frozen protocol in an explicitly isolated legacy owner (no new domain consumers) until retired. No silent ID rewrite, no namespace/history deletion, no new starts. Before closure, local pinned tree `git grep -n -E '@offscreen/(models|agents|storyteller-developer)|executeTypedMission|executeMission|missionWorkflowId|storytellerDeveloperMissionV1' HEAD -- apps packages tools scripts .github` plus manifest/lockfile/export/graph census and active branch integration check; distinguish matches in tests/history and real runtime consumers. Connector manifest/entrypoint inspection is not exhaustive full-repo content grep.

Historical evidence: [Inference investigation at 54718c9](https://github.com/DenisSkulovic/offscreen-rpg/blob/54718c9bf7fd12dec1b4ce768d927915d4f03d19/work/designs/open/inference-foundation/INVESTIGATION.md) documents exact SDK V4 seam, previous fixed OpenRouter wire and financial failure research; [Agent Core](../../../../docs/technical/platform/agent-core.md), [Models contract](../../../../packages/ai/models/CONTRACT.md), [TMP-D01](../../open/temporal-runtime/DESIGN.md), [old native run](../../../../evidence/runs/2026-11-29-durable-execution-e1.md). Historical native synthetic proof and retired funded design are distinct from this proposal. Historical recovery requirements survive any code removal. No source retirement before actual obligation check and authorized owner decision.

## 2. Professional reference and alternatives

Use [AI SDK generateText](https://ai-sdk.dev/docs/reference/ai-sdk-core/generate-text), [streamText](https://ai-sdk.dev/docs/reference/ai-sdk-core/stream-text), [tool calling](https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling), [Output](https://ai-sdk.dev/docs/reference/ai-sdk-core/output), [ToolLoopAgent](https://ai-sdk.dev/docs/reference/ai-sdk-core/tool-loop-agent), [middleware](https://ai-sdk.dev/docs/ai-sdk-core/middleware), [testing](https://ai-sdk.dev/docs/ai-sdk-core/testing), [Temporal integration](https://docs.temporal.io/develop/typescript/integrations/ai-sdk) and [OpenRouter AI SDK provider](https://github.com/OpenRouterTeam/ai-sdk-provider) (public docs read 2026-12-04; rolling docs can differ from exact pins). The V7 reference uses `isStepCount`, `instructions`, `Output.object`, `MockLanguageModelV4`; current source confirms those symbols except native test helper (confirmed upstream v7 docs). Temporal's docs show `AiSdkPlugin`, Workflow-side `temporalProvider.languageModel` and tools backed by Activities. Current repo uses explicit `TemporalLanguageModel` with Activity options; prefer that existing known shape rather than an implicit retry default. The official integration is preferable to a hand-coded workflow loop or custom provider transport. The maintained provider package is the preferred OpenRouter adapter candidate; exact compatible version and metadata/routing behavior require offline pin verification. Direct vendor AI SDK provider (e.g. `@ai-sdk/openai`) is also reasonable if it offers provable constraints and billing recovery. Do not select provider/vendor or prices merely because E1 used them.

| Option | Verdict |
| --- | --- |
| Raw provider SDK only | Good for provider-specific endpoints/lookup; unnecessary to rebuild portable tools, structured output and loop on it. |
| AI SDK + maintained provider adapter | Preferred default. Native `LanguageModel`, `ModelMessage`, `ToolSet`, `Output`, usage/errors; avoids a second provider protocol. |
| AI SDK + generic Agents engine | Reject now: no active product caller, duplicates SDK policy/lifecycle, duplicates domain definitions and state. A later real policy extraction is cheap. |
| AI SDK + Temporal plugin per durable workflow | Preferred when recovery and durable multi-step work are product requirements. Does not justify Temporal for direct calls. |
| Universal paid Activity wrapping whole agent | Reject: one retry can repeat all paid rounds/tools, loses step-level recovery. A one-call activity may be appropriate for a distinct simple workload, with same spend protection. |
| New agent framework / LangGraph / custom orchestration | No demonstrated gap; extra state model and integration surface. |

## 3. Target package ownership and code shape

After legacy closure, a single active AI workspace; no new workspace solely to re-export AI SDK. Proposed conditional target (actual file creation only with real functions and approved Change, not scaffolding):

```text
packages/ai/
  models/                         @offscreen/models (Node-only)
    README.md
    package.json
    src/
      index.ts                    curated model admission/composition surface
      models/
        catalog.ts                trusted alias -> allowed provider/model/settings
        resolve-model.ts          exact selection, no silent fallback
      adapters/
        openrouter.ts             maintained SDK composition, only if selected
        # actual provider receipt/lookup module only when required
      execution/
        authorized-model.ts       dispatch safety boundary (funded slice only)
      schemas/                    only if actual configuration validation merits files
    test/                         mock models, provider contract and negative tests
  agents/                         legacy during closure; no replacement framework
```

For provider-free evolution, compile a minimal configured selection with mock/injected native `LanguageModel` values and demonstrate native calls; do not create an empty authorized-model module, paid factory, mock ledger or credential environment. Names are proposal, exact implementation source tree resolved after review. Keep existing workspace identity rather than rename just for aesthetics. Public runtime surface should remain narrow: a model alias resolved by trusted composition, a native model bound to an authorized operation once paid path exists, no raw credentialed model export, no `ModelRequest` or `AgentResult` replacement for SDK types. Config is parsed at composition, credentials passed explicitly, never read ambient env in arbitrary library code; no client-supplied URLs, keys, arbitrary model IDs or provider options. Use an ordinary static config object or SDK provider registry only once more than one provider warrants it; no DB model registry, hot reload or failover engine in this slice. Alias and configured route/version are pinned per operation; don't mutate policy during a run. Revalidate current authority before each physical dispatch. Provider credentials never enter Next/browser, Workflow args/history or logs. Default reject remote URL downloads, arbitrary attachments, provider-executed tools, fallback, unapproved modalities or unbounded model settings; domain-approved object references may be supported later by controlled fetching, with no arbitrary network capability.

Dependency direction: domain Node function -> `@offscreen/models` + `ai`; domain workflow -> `ai` + `@temporalio/workflow` + `@temporalio/vercel-ai-sdk/workflow`; workflow imports Activities as types only. Worker composition uses domain workflow/activity registrations plus the official plugin and authorized provider composition. No workflow import of `@offscreen/models`, provider client, DB, Usage or Node APIs. Commerce -> DB/entitlements; AI funded boundary calls narrow Usage authority (or receives trusted composition binding if family graph requires it), never implements ledger. Do not introduce a circular dependency or commerce-to-AI model types; currency/authorization facts belong to Usage. Apps only wire dependencies and map HTTP; domain packages own prompts, tools, schemas, operations, output interpretation and effect persistence. OBS owns telemetry infrastructure; DEV/INFRA/WRK own native environment/host and workload activation. No new service, queue, pod or Temporal wrapper in AI-D01.

## 4. Representative native specimens (design, not executable funded path)

Examples assume a provider-free native model supplied by test/composition. `LanguageModel` below is the SDK type, not a new interface. A future funded model must be returned only by the approved authorization boundary. These examples use generic toy labels, not Storyteller product policy or defaults.

### Ordinary call and typed output

```ts
import { generateText, Output, type LanguageModel } from 'ai';
import { z } from 'zod';

export async function classify(
  model: LanguageModel,
  prompt: string,
  signal: AbortSignal,
) {
  const result = await generateText({
    model,
    instructions: 'Classify the supplied text.',
    prompt,
    output: Output.object({
      schema: z.strictObject({ category: z.enum(['a', 'b']) }),
    }),
    maxOutputTokens: 256,
    maxRetries: 0,
    abortSignal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  });
  return result.output;
}
```

Text-only is simply `generateText` without `output`, consuming `result.text`. A valid schema does not prove a correct or authorized result. Domain checks invariants before persistence. Finish reasons, invalid structured output, incomplete result and truncation remain visible to the caller; charged invalid output still needs settlement. Do not retry malformed output implicitly: another model round is a separately admitted spend.

### Interactive streaming

```ts
import { streamText, type LanguageModel } from 'ai';

export function streamAnswer(model: LanguageModel, prompt: string, signal: AbortSignal) {
  return streamText({
    model,
    prompt,
    maxOutputTokens: 512,
    maxRetries: 0,
    abortSignal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
  });
}
```

Consume native `textStream` for text or full event stream for tools/errors, and final usage/finish information at completion. Transport adapter belongs to API/consumer; use supported native stream piping when appropriate, no custom streaming framework. Disconnect propagates cancellation and stops unnecessary delivery, not proof of no charge. Partial text/output is preview only; final success requires schema/domain validation and, in funded mode, durable final charge/receipt decision. A future funded `doStream` guard must observe completion, error and cancellation independently of HTTP consumer consumption, abort upstream or drain in bounded owned lifecycle, and settle exactly once or leave exposure unknown. Do not mark success, refund or silently retry on missing terminal event. Native direct streaming is a distinct selected capability; resumable durable token streaming is deferred.

### Native tool loop, without a generic Agent class

```ts
import { generateText, isStepCount, tool, type LanguageModel } from 'ai';
import { z } from 'zod';

export async function answerWithLookup(
  model: LanguageModel,
  prompt: string,
  lookup: (id: string, signal: AbortSignal) => Promise<string>, // scoped service
  signal: AbortSignal,
) {
  let attempts = 0;
  let blocked = false;
  const limit = 2;
  const abortSignal = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
  const result = await generateText({
    model,
    prompt,
    maxOutputTokens: 512,
    maxRetries: 0,
    abortSignal,
    // Fail closed on invalid or provider-executed calls before another round.
    // Illustrative combined predicate; pin-test this exact combination at construction.
    stopWhen: [
      isStepCount(4),
      ({ steps }) => blocked || steps.some(step =>
        step.toolCalls.some(call => call.invalid || call.providerExecuted)),
    ],
    tools: {
      lookup: tool({
        description: 'Read an authorized item by ID',
        inputSchema: z.strictObject({ id: z.string().max(128) }),
        execute: async ({ id }) => {
          if (blocked || abortSignal.aborted || attempts >= limit) {
            blocked = true;
            throw new Error('tool-refused');
          }
          attempts += 1; // reserve before await; parallel calls cannot overshoot
          try {
            const value = await lookup(id, abortSignal);
            if (value.length > 4096) throw new Error('tool-output-limit');
            return value;
          } catch (error) {
            blocked = true;
            throw error;
          }
        },
      }),
    },
  });
  // Also reject unfinished tool calls and errors under the actual consumer contract.
  const invalidCall = result.steps.some(step =>
    step.toolCalls.some(call => call.invalid || call.providerExecuted));
  if (blocked || invalidCall || result.finishReason !== 'stop') {
    throw new Error('incomplete-answer');
  }
  return result.text;
}
```

Illustration of bound on tool dispatch, not full production tool policy. `stopWhen` is evaluated after a model step; it does not prevent multiple tool calls inside it. Schema validation occurs at SDK tool boundary; domain verifies account/tenant and object permission on every effect, not merely tool name. Model text/tool inputs never grant permissions. Build explicit tool map in trusted code; unknown/invalid/provider-executed calls never dispatch. No automatic repair/retry for invalid tool arguments in initial slice. Test SDK's actual invalid/unknown call behavior, including tool errors fed back to model; if fail-closed terminal and no further paid rounds required, use native step inspection and sticky stop/guard, not a universal outcome protocol. If a security-sensitive sibling call may already have started concurrently, authorization at that effect is independently mandatory. Mutating tools require domain-owned durable idempotency (stable operation/effect ID, uniqueness/conditional mutation), not just an in-memory counter or `toolCallId` alone. Separate local read-only tool operations from effectful workflows. `ToolLoopAgent` is appropriate when a real reusable configured agent emerges; `generateText` with `tools` and stop condition is enough here.

### Durable workflow

```ts
import { generateText, isStepCount, tool } from 'ai';
import { z } from 'zod';
import { ActivityCancellationType, ApplicationFailure, proxyActivities } from '@temporalio/workflow';
import { TemporalLanguageModel } from '@temporalio/vercel-ai-sdk/workflow';
import type * as activities from '../activities/lookup.js';

const { readItem } = proxyActivities<typeof activities>({
  startToCloseTimeout: '10s',
  scheduleToCloseTimeout: '20s',
  retry: { maximumAttempts: 1 },
});

export async function lookupWorkflow(input: { operationId: string; question: string }) {
  const result = await generateText({
    model: new TemporalLanguageModel('fixture-only', {
      startToCloseTimeout: '15s',
      scheduleToCloseTimeout: '30s',
      heartbeatTimeout: '2s',
      retry: { maximumAttempts: 1 },
      cancellationType: ActivityCancellationType.WAIT_CANCELLATION_COMPLETED,
    }),
    prompt: input.question,
    maxOutputTokens: 512,
    maxRetries: 0,
    stopWhen: isStepCount(3),
    tools: {
      lookup: tool({
        description: 'Read an item',
        inputSchema: z.strictObject({ id: z.string().max(128) }),
        execute: ({ id }) => readItem({ operationId: input.operationId, id }),
      }),
    },
  });
  if (result.finishReason !== 'stop') {
    throw ApplicationFailure.nonRetryable('incomplete-answer');
  }
  return result.text;
}
```

Workflow snippet demonstrates native transport and deterministic tool delegation, not full admission/limits/terminal policy (apply previous section). Exact constructor option type including `scheduleToCloseTimeout` needs pinned compile; existing source proves explicit start/heartbeat/retry/cancellation options. Use Workflow cancellation scopes and native Workflow execution timeout, not Node timers/AbortSignal.timeout in sandbox. Activities authorize with trusted operation context, validate input again and propagate cancellation to actual I/O. Use actual business operation key for Workflow ID and reject duplicate starts natively; history retention is not permanent financial/business idempotency. No Workflow-level restart of paid operation. Record bounded model/tool results in history, no secrets; version workflow changes and reconcile old histories. For large payloads, use domain-owned durable references when real workload proves need; not a new history framework.

Worker composition sketch uses the actual plugin shape: `Worker.create({ ...nativeWorkerOptions, plugins: [new AiSdkPlugin({ modelProvider: fixtureProvider, download: rejectDownload })], activities, workflowsPath })`. The existing test fixture `agents/test/fixtures/model.mjs:createFixturePlugin` returns a V4 provider that refuses unknown models, embedding, image and download; it refuses doStream. Register a native V4 mock provider only in provider-free proof, explicitly binding the specimen alias `fixture-only` (not the historical fixture ID). Real funded plugin must use authorized model boundary with Activity identity, not a raw provider. Domain package owns workflow and activity modules under standard layout; Worker wires them when a real workload is selected. Native Temporal Workflow Streams support in rolling docs uses `@temporalio/workflow-streams`, publishing live deltas externally while Workflow sees assembled results on Activity completion. Do not claim this is supported by installed 2.0.0 or silently add dependency. If durable token streaming becomes required, separately prove pinned compatibility, consumer disconnect/reconnect, completion and history behavior; initial durable lane exposes status/final result only.

## 5. Financial and failure boundary (mandatory seam, not a ledger design)

A native model wrapper or middleware is the **one material custom abstraction justified by trust/spend**. SDK callbacks/usage totals after generation cannot prevent spending; they are not custody. Prefer the SDK's `wrapLanguageModel` with per-physical-call `wrapGenerate`/`wrapStream` (verify V4 signature on pin); if one invocation can cause multiple HTTP sends, enforce the final transport boundary as well or refuse the adapter. Do not assume one middleware call equals one provider request. Native SDK and provider retries disabled initially; no gateway fallback, automatic redirects or implicit downloads, no repair calls or provider-executed billable tools. Provider request cap/rate constraints must be actually supported by selected route. Validate trusted configuration and effective SDK call options before dispatch. Per-step model/route cannot change outside authorized policy. Pin model/version/provider options and price ceiling sufficient for conservative upper bound; reserve includes context, tools, reasoning and any request/cache/other billable categories. If an upper bound cannot be established, fail closed. No client-controlled model selector, budget amount or authority proof.

For direct execution the trusted authenticated operation is bound in Node composition. For durable execution derive identity from admitted operation record and native Activity context (workflowId, runId, activityId, attempt), not a client-supplied model option. Verify mapping in Usage before spend; a new Run/attempt is not permission. Bind exact intended request/route/limits to single-use dispatch authority. No SQL lock over I/O. Before physical send: Usage atomically admits/reserves against effective entitlement and limits; durable dispatch authorization is consumed once and current authority/deadline checked. Concurrency cannot reserve the same budget twice; a second physical send requires new authorized exposure and is forbidden for an unresolved same attempt. An interruption after marker and before actual send can conservatively be unknown. Once remote may have accepted, errors/timeouts/abort are not proof of nonexecution. Track external request/generation ID where known, reported usage, provider/route and cost evidence. Known charged but invalid result is a charge, not success; unknown usage/cost is not zero. Do not return definitive funded success without durable receipt/settlement. If settlement commit is ambiguous, read/reconcile before any retry/return; repeat settlement idempotently, never repeat model call. Unknown attempts retain exposure until actual recovery evidence; lookup only by supported provider identity; lost ID may require operator reconciliation, not automatic retry/refund. Exact financial facts and rounding/units live with Usage, not JavaScript float approximation. Entitlements own eligibility/grants, not budget ledger. Provider SDK usage and `totalUsage` useful for metrics only, not a substitute for provider-specific authoritative billing evidence.

Seams to USG-D01/ENT-D01: before funded implementation settle atomically reserved operation vs per-round permit allocation, request fingerprint semantics, authoritative price/catalog version, dispatch marker/one-use identity, receipt/result atomicity, unknown settlement and reconciliation (including lost provider ID, stream interruption and ambiguous DB commit), concurrent limits and revocation semantics. USG owns transaction/data model, ENT owns grants, AI owns enforcing every outbound path. Existing unratified commerce stubs do not implement this. No invented custody interface or fake allowed permit. Provider-free mocks have no credentials and no network path, not a substitute for Usage proof. Failing closed while the commercial seam is absent is a deliberate release gate, not a requirement to stop provider-free design work.

## 6. Proof, limits, and next milestone

Initial author investigation performed no provider calls, runtime tests, installs, repository writes, cluster operations or DB migrations. Subsequently the owner ran the provider-free specimens below; no live provider, infrastructure or financial proof was run. Source reading and upstream documentation are not executable evidence. Historical tests inspected by named cases (e.g. `limits.test.mjs` third reservation refused, `normalize.test.mjs` unknown/known-invalid/ID mismatch, `wire.test.mjs` literal body, provider-executed tool refused); old pass receipts do not certify new design. The provider-free pin compile and eight runtime specimens now PASS as reported in section 7. Exact provider adapter compatibility, final fetch boundary, midstream failure/cancel settlement and native Temporal runtime remain unverified and are gated outside the first provider-free scope. Do not introduce SDK upgrade casually. Public rolling docs are not exact package declarations. Current source tree census, core entrypoints, relevant historical research and sampled tests inspected; not a complete line-by-line read of every source/test, lockfile, archived dossier or all consumers. Before destructive source retirement and packet readiness, complete exact local import/export/source census and obligation/history check. Existing provider precision/lookup code remains until proof of replacement or no surviving obligation.

Provider-free verification matrix for later approved specimen/construction:

| Proof | Discriminating observations |
| --- | --- |
| Text/structured | `MockLanguageModelV4` from `ai/test` returns valid text/object; malformed schema, truncation, invalid finish not accepted. No outgoing network. |
| Streaming | `simulateReadableStream` + mock `doStream`; ordered deltas, finish, usage; midstream error, disconnect/abort and no final usage cannot yield definitive success. Verify resource cancellation and no leaked stream. |
| Tools | Native `tool` schemas; valid call -> result -> final, invalid/unknown name/input no effect; parallel calls cap before await; sticky refusal/error does not become success; oversized result bounded; tool unauthorized at domain effect even if valid schema. |
| Model selection | Trusted alias, missing/disabled/unsupported route refused; no raw credentialed model export, remote download refused, caller cannot override provider options/identity. |
| Native Temporal | Disposable provider-free test environment; same Run after worker replacement with completed model/tool Activity not physically rerun; explicit timeout/cancellation no success; no second model start after ambiguous Activity; workflow bundle excludes Node/provider/DB; repeat starts safely mapped. No test-only Worker deployed. |
| Financial, separately owned activation gate | Real authority + fake provider transport: simultaneous requests, exact permit one-use, crash before/after send, retry/stream/unknown response, invalid result with known charge, missing provider ID, ambiguous settlement commit, idempotent replay, no duplicate send. Verify SDK/provider actual physical request counts and lossless monetary evidence. Live/funded qualification remains separately authorized; not part of this assignment. |

Proportionate follow-up: see section 7 for evidence and the author's scoped defense. Independent committee and owner ratification remain separate; no implementation planning/commission until the appropriate gate. Preserve WRK/TMP/DEV/INFRA current selection: no dummy production workload, no cluster/deployment activation, no generic Temporal runtime resurrection. At design promotion reconcile package READMEs and technical owners with accepted new target and remaining deferred obligations; do not rewrite their selected contracts prematurely. Candidate is not an implementation commission or a formal independent verdict.

## 7. Local pinned evidence and author defense (2026-12-04)

**Evidence revision:** owner terminal run at `c2ba99442c0bff7461635fa89c694f10bfb2f6a3`, published main independently verified at that SHA. Original target text blob `02bfee2b29e4886d3b60944a6dc0d378c05ae220`. Author: AI-D01 designer (not independent reviewer). The AI source/manifest and synthetic consumer anchors used in section 1 remain at their inspected blobs. API and Web manifests have advanced, inspected anew at this revision; neither imports an AI workspace. Worker main still reports no compiled workload. This evidence is not rebased onto future main revisions.

**Reproduction:** [exact local runner](specimens/offline-specimens.py), SHA-256 `e576f8a8dd27a4b11e6a1e0d63e20b099304a54a95cba721c54111a67342f552`. From primary main root, `python3 work/designs/open/ai-foundation/specimens/offline-specimens.py` (after this handoff is persisted). Requires existing installed dependencies; no install, tracked write or live service. Runner checks baseline ancestry and origin, searches committed HEAD, compiles temporary strict NodeNext specimens with skipLibCheck, executes temporary Node tests with scrubbed environment and fetch refusal. Existing dependency files are not individually integrity-verified. Reproduction on a newer SHA is a new observation, not the original receipt.

| Observation (owner-reported output) | Result and boundary |
| --- | --- |
| Installed pins | `ai 7.0.183`, `@ai-sdk/provider 4.0.39`, `@temporalio/vercel-ai-sdk 2.0.0`, `@temporalio/workflow 1.24.0`, `zod 4.6.7`, `typescript 5.9.3`; all six match. |
| Pinned type seams | PASS, no diagnostic: direct/structured/streaming calls, V4 middleware, native mock, TemporalLanguageModel options, typed activity proxy. Plugin constructor options type imported; plugin not instantiated or bundled. |
| Native text and structured output | PASS: exact text, one invocation, valid schema. |
| Invalid structured data | PASS: wrong field type rejected; truncation not exercised. |
| Native tool loop | PASS: one effect, two model rounds. |
| Parallel cap | PASS: three calls, two allowed effects, blocked third, one model round. |
| Invalid arguments / unknown tool | PASS: zero effects, one model round under explicit single-step stop; both returned `finishReason: tool-calls` and `toolCalls[].invalid: true`. This does NOT prove multi-round fail-closed behavior by default. |
| Stream | PASS: ordered `hello world`, finish `stop`, reported 3 input + 5 output = 8 tokens. Does not prove abort/drain, missing usage, provider billing or interrupted streams. |
| V4 middleware | PASS: both generation and streaming refused before inner mock invocation; not a financial permit or final transport test. |
| Cancellation | PASS: signal reaches mock generation; one invocation with maxRetries zero. No native Activity or stream cancellation proof. |

Runtime summary: 8 tests, 8 pass, 0 fail, 0 cancelled, 0 skipped; 141.451014 ms reported Node test duration. Typecheck passed separately. `NOT RUN: live provider, adapter wire/price proof, native Temporal worker/replay, financial custody, live history census.` No repository changes by runner. These are isolated native SDK calls against fake model responses, not implementation acceptance.

**Consumer census:** committed `git grep -n -I -E '@offscreen/(models|agents|storyteller-developer)|executeTypedMission|executeMission|missionWorkflowId|storytellerDeveloperMissionV1' HEAD -- apps packages tools scripts .github pnpm-lock.yaml` returned only AI package self-references, documentation, tests, and `packages/platform/storyteller-developer` (manifest dependency on Agents; `src/profile.ts`, `src/client-primitives.ts`, `src/http-mission.ts`, test, lockfile importer). No current app or additional production caller identified by this search. It does not cover uncommitted changes, other branch tips, dynamic references outside searched roots, older aliases, Temporal histories, or financial obligations. No implicit deletion authority.

### Bounded evolution to review

Keep one reusable Node-side model selection boundary as the target; native SDK is the shared agent programming model. The first independently useful, provider-free capability is trusted explicit alias selection returning native `LanguageModel` values from a closed composition-supplied map, plus reproducible native consumer specimens. A plain readonly Map and ordinary lookup are sufficient (unknown alias refuses, no default/fallback, no mutable caller options, no custom model result/request types). Do not build a provider registry, generic run method, factory that creates a paid client, stub permit, fake production route, empty adapter directory or provider credential config. Test-only mock values are injected only in isolated tests/specimens; neither apps nor worker wires the package into a reachable operation. The eventual funded composition replaces test binding with an actually authorized model, not raw provider clients. A trusted map may contain authorized bindings only in a future separately accepted funded path. Avoid a new workspace solely to re-export SDK types. If the selection function is not yet a useful shared runtime operation at construction review, keep native composition as the direct solution rather than invent a catalog abstraction merely for the test. No raw credentialed model export.

Until custody is verified, preserve legacy Models exports and Agents/Storyteller developer contracts; coexistence is deliberate transitional state, not permission for new consumers. Source retirement is a separately gated delta and must be atomic across the old synthetic consumer and its Agents dependency (or keep an isolated compatibility leaf if a real retained caller exists). Do not add a compatibility engine solely to preserve dead calls. Check old `@offscreen/agent-core` / `@offscreen/inference` names and workflow type/queue IDs in remaining scripts, infra, manifests, branches and runbooks; local custodian verifies required historical workflow access and all outstanding provider/financial receipts, including whether prior test-only environments are still retained. No deletion/termination of histories, namespaces, ledger or live resources. If a surviving obligation exists, preserve the minimal exact old reader/protocol and source provenance until an authorized closure. If none, retire the unused source/exports/tests and lockfile references together after owner acceptance, preserving immutable historical evidence. Before merge, rebuild workspace closure and run maintained relevant tests plus no-reference check. Rollback before source integration is ordinary scoped Git revert; never undo remote effects, history or settlement via Git. No service activation in this evolution.

### Skeptical defense of the proposed boundaries

| Ranked challenge | Evidence and consequence | Disposition |
| --- | --- | --- |
| 1. Retiring two old protocols could strand history or recovery. | Sole synthetic consumer found by current grep, but history/obligation census unavailable. Existing identity checks and provider precision/lookup have real safety value. | **HIGH for retirement only; EVIDENCE-GATED.** Keep legacy surfaces/reader until explicit closure. Owner/custodian + AI and Usage reconcile affected scope before deletion. |
| 2. Native middleware alone cannot guarantee spend control. | Mock refusal proves interception, not physical-send uniqueness. A provider adapter can send multiple HTTP requests, parse cost imprecisely, or hide billing on failure. | **CRITICAL for funded activation; EVIDENCE-GATED.** No credentials, real provider transport or permissive permit in initial scope. Joint USG/ENT seam and fake-transport/real-ledger negative proof precede funded construction and activation. |
| 3. Native loop may report invalid calls instead of throwing. | Actual invalid flag and tool-calls finish observed; the one-step negative specimen did not exercise another round. Existing sticky refusal guarantees are important. | Corrected section 4 specimen and explicit acceptance: strict consumers inspect every step for invalid, provider-executed or unfinished calls and domain tool failures, stop before another model round, reject terminal success; authorize every effect independently. Test exact combined predicate, including mixed valid/invalid siblings and attempted next round, before accepting a real strict loop. No universal mission ledger needed. This is consumer policy, not a released first-slice loop. |
| 4. Why not keep both packages unchanged, or use no AI workspace? | Current packages include 34 source files and 15 test/fixture files, much inherited synthetic protocol; no real consumer found. Native mock text, schema and tool tests discriminate actual SDK capability. | Keep old source only for real custody; prefer plain map/native composition. Retain one workspace identity for the eventual real trust boundary and model configuration, not a second universal agent executor. No new generic API if no useful selection function exists. |
| 5. Durable calls may require a shared runtime and live streaming. | Exact constructor and proxy signatures compile; existing synthetic Temporal evidence is historical. Direct streams work with no Temporal; durable streams, replay and Activity cancellation not tested here. | Ordinary direct/streaming consumer code now; native Temporal workflow owned by first real durable consumer with joint proof and Worker activation then. No new generic runtime. Durable resumable token streaming explicitly deferred; no claim it works at these pins. |

**Future change probes:** (a) Adding a second provider or changing model/vendor policy should alter trusted Node configuration, adapter and authorization evidence only, not domain message/tool schemas, Workflow replay identity or ledger ownership. Native SDK types reduce migration cost; provider-specific financial receipt extraction remains a real seam. (b) Storyteller with write tools and long-running work requires domain idempotency, durable Activities, stable operation IDs and explicit approval; keep these in the capability/commerce owners rather than serializing them through a generic Mission contract. Durable stream preview/reconnect may need native workflow streaming and a new joint proof, not another model gateway. (c) Media generation or embedding is not a text loop; add a separate native provider capability and corresponding cost/receipt limits when needed, do not force text `LanguageModel` to represent image/audio/batch jobs or add unused interfaces now. (d) A new entitlement or budget policy changes Usage transaction and authorization logic, not the consumer's tool schemas. No retries on unknown provider effects; a missing receipt retains exposure. (e) If multiple real consumers share the same strict tool policy, extract the small validated rule then, preserving independent effect authorization; no generic runtime, registry or workflow state schema now.

**First-scope acceptance:** exact selected pin compile and native mock positive/negative tests already demonstrate feasibility, not accepted implementation. Future construction proves selection success and unknown/disabled alias refusal with exact configured model, no fallback, no credential/provider network path or app/Worker activation; preserve legacy exports until authorized closure, run affected existing tests and workspace type/import checks. No replacement strict loop is shipped; if an illustrative loop is retained as a specimen, prove the exact multi-step sticky guard before using it as a reusable example. Stream abort/terminal policy and native Temporal execution proof belong to actual consumer qualification; funded dispatch/settlement is owned jointly with Usage/Entitlements. The first scope is not a funded provider selection or production model service. Deferred provider adapter choice, media, resumable durable stream, shared agent helpers and precise commercial interface transfer to the Models README/canonical AI and commerce technical owners at promotion; do not mark them selected or implemented.

**Author verdict:** DEFENDED for the bounded provider-free model-selection/native composition direction, with retirement and funded/durable activation explicitly excluded; **EVIDENCE-GATED** for legacy retirement and funded execution. The mixed-call exact guard is an acceptance obligation for a future strict loop, not a passed experiment. No independent review, owner ratification, accepted canonical contract, Change packet, implementation or live operation. Submit only the bounded direction to independent committee after this revision is published, preserving the holds; separately settle retirement custody and funded seam before those scopes can be accepted. If the committee finds a material blocker, revise rather than commission.
