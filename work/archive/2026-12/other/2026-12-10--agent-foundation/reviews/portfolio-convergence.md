# Wave IV | Central convergence and evolutionary architecture revalidation

**Standing:** central author convergence, 2026-12-04 (Europe/Vilnius), Claude Code under the owner's Wave IV convergence commission. Repository `DenisSkulovic/offscreen-rpg`, `main`. Commission baseline `dfafed1c3701c9c7b1332989ac544b2aca569a40`; refreshed actual main `cc7200fd76a790d00fa1235c0e1e9cabac6510ea` (two newer commits, AUTHZ archive and DEV-D01-05 hold, neither touching agent scope). The candidate for review is the commit that publishes this file together with the five dossier amendments and the twelve backlog dossiers. **This is an author record, not an independent verdict, ratification, readiness or commission.** No source construction, installs, provider calls (paid or free), credentials, Temporal server, protected mutation or live operation was performed. No QUEUE change, launch or commission.

**Ratified and centrally corrected (2026-12-04):** the owner selected option A of [portfolio review 01](portfolio-review-01.md) (`083c20c13`). E1 is ratified as converged at frozen candidate `94dd32a2a883dfda0a91f658d1cda76fb66f47c6` (byte-preserved in Git), **excluding the E1-B durable specimen and the durable owner clause** pending focused re-defense of WIV-H01/H02. The clauses changed after that candidate are §2.2 option 3, §2.3, §2.4 (owner, restart, history rows), §3.1, §3.3, §3.5, §4, §5 E1-B and §6. [§12](#12-owner-ratification-and-centralized-correction-2026-12-04) records every correction and finding disposition. [Acceptance record](../BASELINE-APPROVAL.md).

**Owner-directed reconciliation (2026-12-05):** [§13](#13-owner-directed-reconciliation-before-construction-2026-12-05) records the confirmed harness direction, the context and headless-result clarifications, and the replacement postcondition with the H01 census. It supersedes the legacy-preservation lines of §3.1 and §3.3. The construction decision is pending.

Inputs, exact blobs at `cc7200fd7`: [TOOL](../agent-tools/E1-DRAFT.md) `37d0a836c3e6086a49ee471bf56fdb62515bc451`, [CTX](../agent-context/E1-DRAFT.md) `d79a10d5b1f6dd3f8c3979e533065e7efb12c44a`, [SKL](../agent-skills/E1-DRAFT.md) `49bdffe261ad218c4a86f185c4c2e6660e6ed015`, [CAP](../agent-capabilities/E1-DRAFT.md) `4ecfe2c45b338507aba395b004b1722e14e6b928`, [AGT](../agent-execution/E1-DRAFT.md) `21cdcaab27aa6f96cc14363bc84e701076ed77e5`; Wave III predecessors [LLM-D01](../../2026-12-10--llm-d01-llm-execution/E1-DRAFT.md) `97e34323ac6681d0e24c089afea36ae68ee51c69` (complete generation owner-ratified at `e2c486663` per pass 05; streaming correction awaiting focused review; WIV-L01), USG/AUTHZ/ENT ratified targets as cited by the five dossiers; canonical [Agents](../../../../../../docs/technical/platform/agent-core.md) `b3dc3c1c49ee921852832cd4b91a02856fe4d368` and [inference C01/H01/H02](../../../../../../docs/technical/platform/inference.md). The five investigations are reused; none was restarted.

## 0. Decision summary (owner TLDR)

**What changes.** The five author candidates agreed on a sound but *disposable-only* first agent: one in-process turn, plain-text answers, any tool error ends the turn, filesystem-loaded skills and process-local composition. That would force replacement (not extension) for the most ordinary next steps: a durable task, an editing agent that recovers from a stale revision, a structured answer, a stored skill. This convergence keeps every safety invariant and changes four structural choices so those next steps become additions:

1. **One host-neutral, Workflow-safe turn core.** The AGT loop is ordinary deterministic TypeScript over two injected async *ports* (`generateStep`, `invokeTool`). In-process the ports are direct calls; in Temporal the identical code runs inside a Workflow and the ports are ordinary Activities. Disposable and durable are two hosts of one loop, not two engines.
2. **Durable execution = explicit Workflow orchestration with ordinary Activities (option 4 below).** The pinned `@temporalio/vercel-ai-sdk@2.0.0` plugin is inspected and *not* used for new agent work: its model Activity is a raw `doGenerate` proxy without task, logical-attempt or financial custody (C01), with an unlimited default retry policy and an enabled downloader. Temporal and AI SDK both remain native; only the seam between them is ours, and it is a short ordinary function per Activity.
3. **Serializable manifest vs process-local bindings.** CAP returns a serializable agent manifest (versioned refs, ordered tool names, groups, skill digests, limits) plus process-local bindings resolved from it. Workflow history carries only the manifest; every Activity rebuilds bindings from trusted code and checks current authority.
4. **Five-class tool outcomes, structured terminal results.** Known recoverable no-effect outcomes (domain validation, not available, stale revision) return to the model as native tool error results; denied, failed and unknown remain sticky stops. Structured terminal output (LLM's existing schema mode) is selected into E1.

**E1 milestone (strengthened):** two synthetic agents (research, scoped editing) from the same mechanisms in-process through the actual Models proposal lane, **plus one provider-free native durable specimen** running the same turn core in a Temporal Workflow, recovering on a fresh Worker between completed model/tool operations without re-executing them. No production workload, Worker role, namespace, funded binding or provider call. C01/H01/H02 stay held.

**Decision requested next (not now):** one independent portfolio review of this candidate set, then a single consolidated owner acceptance (§11). Twelve deferred capabilities are recorded in the [backlog](../../../../../backlog/README.md) with reactivation triggers.

## 1. Material revalidation by dossier

"Fixture limit" = numeric or scope bound chosen for E1 proof and expected to grow by configuration. "Permanent restriction" = an architectural rule that must hold for every future evolution. A clause wrongly written as permanent is corrected here; nothing below weakens a safety rule.

| Dossier | Retained as selected | Changed by convergence | Reclassified as temporary fixture limit | Confirmed permanent restriction |
| --- | --- | --- | --- | --- |
| **TOOL** | Schema-only model-facing map, separate trusted binding, explicit per-call admission, three identities (semantic tool version, untrusted call ID, domain business-intent ID), singleton control batches, no SDK auto-execute | **Five outcome classes** (§3.2): recoverable known no-effect outcomes continue the turn as native tool error results. **Parallel-ready data shapes:** outcomes keyed by proposal ordinal, per-call result allocation reserved up front, owner-declared `exclusive`/`shared` concurrency metadata (binding-side, never model-visible) | Serial execution (`maxConcurrentEffects: 1`), 2 calls/step, 4 attempts/turn, 1/4/8 KiB bounds | Proposal is never authorization; fresh per-effect authority; uncertain effect never retried or regenerated; private context never in model input or history |
| **CTX** | Native `instructions` + `ModelMessage[]`, authorized lean projections, complete-turn retention only, pair integrity, refuse rather than truncate, no compaction in active turn | Assembly functions are **pure and Workflow-safe** (no Node or I/O imports); I/O-backed projections and reauthorization stay in owner Activities. Native tool *error* result parts (`error-text`/`error-json`) are admitted for recoverable outcomes. Completed turns are plain JSON-serializable native messages so a later durable store needs no format change | 16/32 KiB projection caps, 4-turn/8 KiB retained history, text/json parts only | Context is a derived view, never authority or truth; history never re-grants scope; Workflow history is execution evidence, not a conversation store |
| **SKL** | Open Agent Skills format, strict profile, `yaml@2.9.1`, SHA-256 bundle digest, progressive load, activation ≠ permission, no scripts | **Storage decoupled from loading:** `prepareSkillBundle(name, files: readonly {path, bytes}[])` is the only parser entrypoint; reading a directory is a separate thin source adapter. Runtime lookup is by `SkillRef {name, digest}` through an injected artifact source, so stored/object-storage bundles add a source, not a parser. Parser/digest code is Node-side only and never enters the Workflow closure | Repo-owned bundles only, text resources only, size ceilings | Digest-exact identity; skills never grant tools or authority; no host script execution |
| **CAP** | Ordinary typed composition, declared-order deterministic assembly, collision refusal, narrowing only, group selector with staged next-step exposure, Code Mode deferred | **Manifest/bindings split** (§3.4): `assembleAgent()` returns a serializable `AgentManifest` and process-local bindings; `resolveBindings(manifest, scope)` rebuilds bindings in any process. **Multiple simultaneous attachments** are first-class (E1 fixtures already use base + environment); provenance carries attachment ref. Discovery is one implementation of a generic *exposure-selection* control operation, so search-based discovery replaces the selector, not the staging rule | 1 group/step, 2 selections/turn, 16 visible descriptors, 16 KiB schemas | No executable stored configuration; no attachment lends authority to another; exposure ⊆ admission ⊆ authority |
| **AGT** | Explicit one-step loop through the Models proposal lane, whole-batch preflight and synchronous reservation, closed outcome codes, soft wrap-up with reserved final step, original deadline and allowance, sticky stop | **Host-neutral turn core** (not disposable-only). **Structured terminal output** selected. **Owner lifetime** defined for both hosts (§2.4). Batch preflight in the core is structural only (membership, IDs, counts, bytes); strict schema validation stays in the Models lane and TOOL invocation, so the core imports no `ai` runtime | 4 steps, 1 logical attempt/step, 2 concurrent fixture turns | No second inference/retry engine; no fresh allowance on retry, replay, continue-as-new or child; one terminal outcome per admitted task |

**Native SDK loop versus explicit loop (AGT, reconsidered).** `ToolLoopAgent`/multi-step `generateText` remains the right default *where the SDK may own the loop*. It is not selected because three independent requirements each defeat it: (a) every logical generation must pass the Models/LLM policy and Usage fences, but the SDK loop calls the raw model per step ([`tool-loop-agent.ts`](https://github.com/vercel/ai/blob/ai%407.0.183/packages/ai/src/agent/tool-loop-agent.ts) delegates to `generateText`); (b) admission of a whole proposal batch must precede any effect, but `generateText` executes valid calls before step-end callbacks ([`generate-text.ts`](https://github.com/vercel/ai/blob/ai%407.0.183/packages/ai/src/generate-text/generate-text.ts) 1640–1695 vs 1830ff); (c) the same loop must run inside a Workflow whose awaits are Activities. Inside each step the SDK stays fully native (`generateText`, `isStepCount(1)`, `maxRetries: 0`, schema-only `ToolSet`, `responseMessages`). The explicit loop is about 150 lines of counters and branching, not a framework.

**Structured terminal results (AGT/CTX, advanced into E1).** The agent definition selects `terminal: {kind:'text'} | {kind:'object', schema}`. For `object`, the terminal step is tool-free and uses LLM-D01's existing complete structured mode (`Output.object`, native parser, invalid output = failure). A text stop during exploration under an `object` definition consumes the reserved final-only step to produce the structured answer; the stop text stays in messages. Combined tools + output in one request and the "answer tool" pattern are later options, not needed for E1.

## 2. Native Temporal architecture

### 2.1 Inspected evidence

| Source | Exact evidence | Consequence |
| --- | --- | --- |
| `@temporalio/vercel-ai-sdk@2.0.0` installed `src/provider.ts` (git blob `6b29ee7424a16294a7fc2da258f5daf78a979726`) | `TemporalLanguageModel.doGenerate` proxies `invokeModel({modelId, options})` with default `startToCloseTimeout: '10 minutes'`, `heartbeatTimeout: '10 seconds'`, caller `ActivityOptions` spread; `supportedUrls: {'*': [/.*/]}` | Full `LanguageModelV4CallOptions` (prompt, tool schemas) become Activity input in history every step. No task, operation, logical-attempt or physical identity crosses the boundary unless smuggled through `providerOptions`/`headers`, which reach the provider wire and the LLM final-wire fence rejects. |
| same, `src/activities.ts` (`63bd3717c12495da71aaea8573a2f1e44ea95993`) lines 316–345 | Activity calls `provider.languageModel(modelId).doGenerate(...)` on a Worker-level `ProviderV4`; `prepareFileUrls` downloads unsupported URLs with default `createDownload()`; only `APICallError.isRetryable === false` is non-retryable; raw HTTP bodies stripped from results | A raw provider call with an ambient downloader. Making it safe would require wrapping the whole LLM/Usage policy inside a `ProviderV4` with no access to task custody, i.e. the C01 bypass the Wave III design forbids. |
| same, `src/plugin.ts` (`5063fc5fd50df3b7eb3ff84a3956fc0753270288`), `src/mcp.ts` (`0031ab671125d159e58bfdbf52cb1d92e22802f8`) | `AiSdkPlugin` registers fixed Activity names and refuses replacement; prepends Web-API polyfills to the Workflow bundle; `TemporalMCPClient.tools()` returns `type:'dynamic'` executable tools that pass SDK tool options into `callTool` Activity input; unknown tool is `ApplicationFailure.retryable` | Plugin is coherent for unfunded, trusted-tool demos. MCP wrapper violates TOOL rules (dynamic remote tools as authority map, execution options into history, retry on not-found). |
| `@temporalio/common@1.24.0` `retry-policy.d.ts` | `maximumAttempts` `@default Infinity` | Any Activity created without an explicit policy retries forever within schedule-to-close. Paid and mutating Activities must set `maximumAttempts: 1` explicitly. |
| `@temporalio/workflow@1.24.0` `interfaces.d.ts` | `firstExecutionRunId` (stable across the execution chain), `originalExecutionRunId` (stable across reset), `historySize`, `continueAsNewSuggested` | Durable owner binding can be the chain identity; history size is observable for budget enforcement. |
| `@temporalio/worker@1.24.0` | `Worker.runReplayHistory(options, history)` | Determinism of the turn core is provable offline from captured histories. |
| `@temporalio/testing@1.24.0` (present in store, **not in `pnpm-lock.yaml`**) | `TestWorkflowEnvironment.createLocal` downloads the latest CLI unless `server.executable` is an existing path | The durable specimen needs a new dev-only importer and a pre-provisioned pinned server binary; no download during a test. |
| Retained Agents source `packages/ai/agents/src/loop/generate-typed.ts` (`6e9bb5807288b27c4fbd497c76fbbe3f4ca08abe`), `tools/dispatch.ts`, `runtime/execute-typed.ts` | Legacy missions already run `generateText` *inside the Workflow* with `TemporalLanguageModel` (`retry: {maximumAttempts: 1}`, `WAIT_CANCELLATION_COMPLETED`, schedule-to-close 50 s), SDK `maxRetries: 0`, tools whose `execute` dispatches Activities; historical native qualification `7da9ad3de` (replay, fresh-Worker recovery, same Run ID) | Option 3 is proven feasible for a fixture, and AI SDK + Zod bundle into a Workflow with the plugin's polyfills. It relies on SDK auto-execution and has no Usage custody. Preserve until H01; do not extend. |

### 2.2 Options compared

| Option | What it is | Guarantees satisfied | Fails / costs | Disposition |
| --- | --- | --- | --- | --- |
| 1. Native in-process | Turn core in the API/Worker process; ports are direct calls; LLM-IR-H01 lexical owner | All E1 invariants; simplest; streaming-friendly | Process loss ends the turn: result unavailable, unknown effects held. No resume. | **Selected host for disposable tasks** (E1 in-process milestone). |
| 2. Whole turn as one Activity | Workflow admits task and runs one long Activity that executes option 1 | Durable admission, visibility, cancellation delivery via heartbeat, task-level dedupe | No recovery between steps; any retry re-runs model and tool work, so `maximumAttempts: 1` makes it equivalent to option 1 plus a durable envelope. Long heartbeating Activity. | **Permitted durable-trigger shape** for short tasks where resume is not required; not the recovery specimen. |
| 3. Native SDK loop in Workflow + plugin Activities | `generateText`/`ToolLoopAgent` in Workflow, `TemporalLanguageModel`, tools whose `execute` call Activities | Native replay and step recovery (historically qualified for fixtures) | Model Activity bypasses LLM/Usage (C01), cannot carry logical/physical identity, unlimited default retries, ambient downloader; SDK auto-executes tool calls before batch admission; LLM proposal validation would have to run inside the Workflow sandbox; `TemporalMCPClient` unsafe as authority map. (Per-step prompts in history are common to options 3 and 4, so they are not a differentiator; WIV-L03.) | **Rejected for new agent work.** Retained legacy paths only until H01. Reconsider only if a future plugin exposes per-call trusted context and owner-supplied Activities (backlog `durable-agent-execution`). |
| 4. Explicit Workflow orchestration + ordinary Activities | Same host-neutral turn core runs in the Workflow; `generateStep` = Models-owned Activity running the LLM proposal lane; `invokeTool` = TOOL/domain Activity; open/observe/close Activities for Usage | Every LLM/Usage/TOOL guarantee, because the Activities call the *same* owner functions as option 1; native replay, timers, cancellation, Worker recovery between completed operations | One small Workflow function and five thin Activity adapters; history carries bounded native messages | **Selected durable architecture** and the E1 durable specimen. Temporal's ordinary Workflow-as-orchestrator pattern; not a custom engine. |

### 2.3 Durable turn sequence (option 4)

```mermaid
sequenceDiagram
  participant D as Domain composition (trusted)
  participant W as Workflow: agentTurn (turn core)
  participant U as Activity: openAgentTask / closeAgentTask (Usage)
  participant M as Activity: generateAgentStep (Models LLM lane)
  participant T as Activity: invokeAgentTool (TOOL + domain op)
  D->>W: start(workflowId = f(taskId), manifest, admissionRef, deadlineAt)
  W->>U: open(admissionRef); Activity reads own Info (workflowNamespace, workflowId, runId)
  U-->>W: opened(operationId), executor = exact Run | existing → observation-only outcome (any Run)
  loop steps (counters in Workflow state)
    W->>M: step(operationId, stepId, logicalAttemptId, messages, exposure, finalOnly)
    M-->>W: answer | proposals | refused/failed/unknown (no permit, no raw body)
    W->>W: structural batch preflight + reservation (sync)
    W->>T: call(effectKey, toolRef, input, scopeRef) per admitted call
    T-->>W: ok | recoverable | denied | failed | unknown (bounded projection)
  end
  W->>U: close (nonCancellable scope)
```

### 2.4 Exact implications

| Concern | In-process host (option 1) | Durable host (option 4) |
| --- | --- | --- |
| **Original task admission** | Trusted domain composition admits task (actor/resource/purpose/revision, absolute `deadlineAt`, Usage open). Unchanged from LLM-IR-H01. | Domain admits before start; Workflow ID is a deterministic function of the domain task ID; start uses `WorkflowIdReusePolicy.REJECT_DUPLICATE` and conflict policy `FAIL` (duplicate start = observation). History retention bounds Workflow-ID dedupe, so permanent dedupe stays Usage's `(taskNamespace, taskId, admissionDigest)` operation identity. |
| **Owner lifetime** | Lexical fresh-open owner context, as LLM-IR-H01. | *(Corrected for WIV-H01; re-defended in refocus 01 and owner-accepted 2026-12-04.)*<br><br>**Owner = the exact Run `(workflowNamespace, workflowId, runId)`.** Each Activity reads these values from its own server-attested `Context.current().info` (`namespace`, `workflowExecution.workflowId`, `workflowExecution.runId`; the deprecated `workflowNamespace` is not read, refocus N2). The open Activity's values are recorded by Usage as the *executor identity*: the "namespace/Workflow/Run" binding anticipated by the [LLM E1](../../2026-12-10--llm-d01-llm-execution/E1-DRAFT.md) identity table and USG E1.<br><br>Every later Activity presents its own values, and Usage fences reserve/authorize/close against the recorded binding. **Refuse** when any field is absent or the tuple differs. Never accept executor identity from Activity input, Workflow arguments or any other caller-supplied value.<br><br>`firstExecutionRunId` and `originalExecutionRunId` are not used: they are invisible to Activities, and Temporal carries them into reset and continue-as-new runs.<br><br>Ownership is verified per Activity, never reconstructed from a token. No permit or owner context enters history.<br><br>**No authority passes to another Run in E1-B:** continue-as-new, reset and terminate-and-restart Runs fail the fence and can only observe or hold. An explicit Usage-owned executor transfer is deferred to [durable-agent-execution](https://github.com/DenisSkulovic/offscreen-rpg/blob/19ffdc5b582d09126b9a091a15eb48aa176fd39d/work/designs/backlog/durable-agent-execution/README.md). |
| **Logical vs physical attempts** | LLM policy counts logical attempts; Usage counts physical ordinals. | Step ordinal and `logicalAttemptId` are deterministic Workflow values passed as Activity input. An Activity attempt is **not** a logical attempt: `generateAgentStep` uses `maximumAttempts: 1`. Physical ordinals are allocated inside the Activity by Usage under key `(operationId, logicalAttemptId, physicalOrdinal)`, so an accidental re-execution resolves to the same reservation, never new authority. Timeout/Worker loss → `observeGeneration` Activity (Usage readback) → positively unsent may permit a new logical attempt only where the LLM policy allows (E1 proposal lane: no) → otherwise `generation-unresolved` hold. |
| **Financial custody** | Usage sole money authority; one envelope; T0/T1/T2 fences. | Unchanged. History holds only `operationId`, admission digest and dispositions. One-use dispatch permits are minted and consumed inside one Activity execution. Replay or a Worker change never resets counters, deadline or envelope, because counters are Workflow state. E1-B never continues-as-new (see the owner lifetime row). A future transfer must carry counters through the explicit Usage-owned executor transfer. |
| **Stable effect identity** | Domain business-intent ID independent of call ID and step. | Same ID, passed as `effectKey` Activity input; Activity attempt/Run IDs are additional fences, never the key. Mutating tool Activities default to `maximumAttempts: 1`; an owner may declare idempotent-with-readback to allow bounded retry. |
| **Current authorization** | Checked at each effect/disclosure. | Each `invokeAgentTool` and disclosure-bearing Activity rechecks current domain permission at execution; Workflow carries scope references, never decisions. Revocation between steps is observed at the next effect or send. |
| **Restart** | Process loss = result unavailable, unknown effects held, no recovery. | Replay rebuilds turn state from recorded Activity results; completed Activities are not re-executed. Crash mid-Activity → heartbeat/start-to-close timeout → failure (no retry) → readback Activity → known or `unknown-effect` hold. Code change for running Workflows needs patching or Worker Versioning (H02). |
| **Cancellation** (settled for WIV-M08; the common core rule follows the table) | `AbortSignal` cascade, positive cleanup or quarantine. The in-process ports close over the owner's `AbortSignal`, and `isCancelled()` returns `signal.aborted`. | Workflow cancellation → `CancellationScope` cancels in-flight Activity with `ActivityCancellationType.WAIT_CANCELLATION_COMPLETED` and heartbeats so the Activity's `cancellationSignal` reaches the SDK/operation; close/settle runs in `CancellationScope.nonCancellable`. A committed effect remains known; no rollback claim. |
| **Privacy** | No private values in model input. | History contains Activity inputs/results: bounded native messages (CTX caps), bounded tool projections, refs. Never credentials, permits, closures, provider bodies, raw errors, actor/payer facts. Before any non-synthetic content: payload codec encryption, namespace retention and access policy (H02, Temporal infrastructure owner). |
| **History budget** | n/a | E1 bound: ≤ 4 steps × (≤ 32 KiB input + ≤ 8 KiB output) + ≤ 8 KiB tool projections ≈ 170 KiB per turn, far below Temporal's per-payload and per-history limits. Long conversations must not live in history: completed turns go to a durable conversation store referenced by ID (backlog `agent-conversations`).<br><br>**In E1-B the Workflow never calls `continueAsNew`.** Before each step the host checks `historySize` against the admitted per-turn budget and checks `continueAsNewSuggested`. If either is exceeded, the turn ends with `limit-reached`/`context-limit` at the admitted limit, without a model send, and closes. Continue-as-new with carried counters requires the deferred executor transfer. |

**Cancellation rule (both hosts, WIV-M08).**

- **No new starts after cancellation.** The core calls `ports.isCancelled()` before every step and every tool start. After cancellation is observed, it schedules no generation, tool or skill operation.
- **Mapping in-flight operations.** A port returns `{kind:'cancelled'}` for an interrupted generation. An interrupted tool call is resolved by its owner:
  - `cancelled` with `effect: 'none' | 'applied'` when the result is positively known;
  - `unknown` with a recovery reference otherwise.
- **Turn outcome.** The public turn outcome is `cancelled` with code `cancelled` whenever cancellation was observed before any other sticky stop, even if a late `answer` arrives. The original first sticky fault is otherwise kept. Known applied effect IDs and unresolved recovery references are always retained in `effects`, so recovery routing never depends on the public status.
- **Durable host.** The durable host additionally runs the tool readback, the generation observation and `close` inside `CancellationScope.nonCancellable`.
- **No rollback.** Cancellation never claims a rollback.

**Not claimed:** replay or Activity retry is not exactly-once external execution; a timeout is not proof of no effect; Workflow-ID uniqueness is not permanent business dedupe.

## 3. Common technology, source shape and boundaries

### 3.1 Exact technology selection

| Concern | Selection (pins as installed/locked at `cc7200fd7`) | Scope |
| --- | --- | --- |
| Model/tool/message types | `ai@7.0.183`, `@ai-sdk/provider@4.0.39`, `zod@4.6.7` | Native everywhere; turn core imports `ai` **types only** |
| Provider adapter | `@openrouter/ai-sdk-provider@3.1.0` | Models only, dev-only until C01 |
| Skill parsing / identity | `yaml@2.9.1` (already in lockfile), `node:crypto` SHA-256 | SKL Node-side only |
| Durable orchestration | `@temporalio/workflow`, `activity`, `common` `1.24.0` | Turn core is Workflow-safe; Activity adapters Node-side |
| Durable specimen tooling | Models devDependencies `@temporalio/worker`, `testing`, `workflow`, `activity` and `client`, all `1.24.0`, from one lockfile custodian. **Host Temporal CLI binary** `temporal_cli_1.10.1_linux_amd64.tar.gz` (GitHub release asset digest `sha256:4c1500e2ce2d4de136e5fe8852d9b7f82eb62f19b6b383b3e0c040519a9d20b1`), installed manually outside any test, following the pinned host-tool convention in [infra/host/windows-wsl](../../../../../../infra/host/windows-wsl/README.md), and supplied to the test only as `server.executable = {type:'existing-path'}`. No `cached-download`, and no download at test time. This shares the *version* with DEV-D01-07 but is a different artifact: DEV-D01-07 pins the container image `temporalio/temporal:1.10.1@sha256:b228…`, which cannot run inside `unshare --net` (WIV-M07). | Models test scope only |
| Retained, not used by new work | `@temporalio/vercel-ai-sdk@2.0.0`, `@ai-sdk/mcp@2.0.66` | Legacy missions until H01; MCP backlog |
| Rejected for E1 | Mastra, OpenAI Agents SDK, LangChain/Deep Agents, `@ai-sdk/harness`, Cloudflare codemode, any registry/DSL | Evidence in AGT §3, TOOL §3, CAP §5 |

### 3.2 Shared seam vocabulary (proposed internal types, not public API)

```ts
// packages/ai/agents/src/turn/ports.ts: Workflow-safe, types only from 'ai'
import type { ModelMessage, JSONValue } from 'ai';

export type StepRequest = Readonly<{
  operationRef: string; stepId: string; logicalAttemptId: string;
  instructions: string; messages: readonly ModelMessage[];
  exposure: readonly string[];            // tool names for this step (from manifest)
  finalOnly: boolean; terminal: 'text' | 'object';
  remaining: Readonly<{ deadlineAt: number; inputTokens: number; outputTokens: number }>;
}>;
export type StepObservation =
  | { kind: 'answer'; text?: string; object?: JSONValue; responseMessages: readonly ModelMessage[] }
  | { kind: 'proposals'; calls: readonly { toolCallId: string; toolName: string; input: JSONValue }[];
      responseMessages: readonly ModelMessage[] }
  | { kind: 'refused' | 'failed' | 'unknown' | 'cancelled'; code: string };
export type ToolOutcome =
  | { kind: 'ok'; output: JSONValue }                         // known success, bounded projection
  | { kind: 'recoverable'; code: string; detail?: string }    // known no effect; model may correct
  | { kind: 'denied' | 'failed'; code: string; effect: 'none' | 'applied' }
  | { kind: 'cancelled'; effect: 'none' | 'applied' }        // known after cancellation (WIV-M08)
  | { kind: 'unknown'; recoveryRef: string };                 // possibly applied; hold
export interface TurnPorts {
  generateStep(request: StepRequest): Promise<StepObservation>;          // Models/LLM
  invokeTool(call: Readonly<{ ordinal: number; effectKey: string; toolName: string;
    toolCallId: string; input: JSONValue }>): Promise<ToolOutcome>;      // TOOL + domain
  now(): number;                                                          // host clock
  isCancelled(): boolean;   // in-process: signal.aborted; Workflow: CancellationScope.current().consideredCancelled
}
// Ports return business outcomes; they never throw for them. An unexpected throw is mapped by the
// core to `failed` (generation) or `unknown` (tool), never to success or a known no-effect.
```

`recoverable` is returned only when the owning operation positively establishes no effect; it becomes a native `tool-result` with `output: {type: 'error-json', value: {code, detail}}`, consumes its attempt, and never triggers a runtime retry. Object-level absence and unauthorized objects map to the same `recoverable: not-available` where disclosure policy requires indistinguishability. Task-level authority loss is `denied` (sticky). `failed` with `effect: 'applied'` covers a committed effect whose projection failed. In a batch, `recoverable` does not stop later calls; `denied`, `failed`, `unknown`, cancellation or deadline stop scheduling.

**Attempts versus the committed-write slot (WIV-M04).**

- An owner-proven no-effect refusal (`recoverable`, or `denied`/`failed` with `effect: 'none'`) consumes the attempted call, so the turn's attempt counter never refunds. It does **not** bind or consume the domain's single committed-write slot, and it does not record request facts against that slot.
- The slot's facts are bound only by an applied effect, or by an `unknown` outcome, which keeps the slot held for recovery.
- In the E1 editing fixture, a stale-revision refusal at `r1` followed by a re-read and an edit at `r2` therefore commits once, under the same stable business-intent ID, with a distinct call and attempt identity. An `unknown` write keeps the slot held: a later different-facts proposal is a conflict, never a second write.

### 3.3 Source shape (before → proposed; nothing created by this record)

*Legacy lines superseded by [§13.4](#134-construction-programme-amendment) (2026-12-05): the legacy files are deleted by AGF-00, not protected.*

```text
packages/ai/agents/                       (existing workspace; legacy root "." and "./workflow" exports unchanged)
  package.json                            M  + "./turn" (Workflow-safe) and + "./composition" (Node-side) exports; + yaml 2.9.1
  src/turn/index.ts                                      A  ./turn barrel: re-exports Workflow-safe modules ONLY
  src/turn/{run-turn,limits,outcome,ports}.ts            A  AGT turn core, Workflow-safe
  src/context/{assemble-model-context,message-window}.ts A  CTX pure assembly (in ./turn closure; legacy context/assemble.ts untouched)
  src/composition/{manifest,discovery}.ts                A  CAP manifest type/validation + exposure staging, Workflow-safe (in ./turn)
  src/composition/{index,assemble,bindings}.ts           A  ./composition barrel; assembleAgent, resolveBindings: Node-side
  src/tools/local-tool.ts                                A  TOOL binding, invocation, outcome classification (Node-side, ./composition)
  src/skills/{parse,bundle,source}.ts                    A  SKL Node-side only (./composition); source.ts = directory adapter
  src/{index,workflow}.ts, src/loop|missions|runtime|policy|telemetry/*, src/tools/{dispatch,registry,typed-read}.ts, src/context/assemble.ts  =  legacy, protected until H01
  test/unit/*.test.mjs, test/fixtures/{local-tools,skills}/          A  component proofs
packages/ai/models/
  src/execution/execute-generation.ts     M  + private proposal lane (LLM owner, Wave IV successor)
  package.json                            M  devDependencies: @offscreen/agents (workspace:*), @temporalio/{worker,testing,workflow,activity,client} 1.24.0; scripts
  test/integration/agent-turn.test.ts               A  joint in-process proof (single composition root)
  test/integration/agent-turn-durable.test.ts       A  durable specimen: test parent (fixture server, Temporal env, child Workers, history assertions)
  test/integration/durable/agent-turn.workflow.ts   A  test-only Workflow host over @offscreen/agents/turn
  test/integration/durable/activities.ts            A  test-only Activities: openAgentTask, generateAgentStep, invokeAgentTool, readbackAgentTool, observeGeneration, closeAgentTask
  test/integration/durable/worker.ts                A  child-process Worker entry (identity from argv), no fixture state
  test/integration/durable/fixture-server.ts        A  parent-owned loopback fixture: Usage, scripted model, tool store, counters, barriers
pnpm-lock.yaml                            M  one custodian for both manifests
apps/*, packages/domain/*, packages/commerce/*      =  unchanged; no Worker registration, no production export
```

Dependency direction stays Agents ↛ Models; Models → Agents is dev-only, for joint tests.

- **`./turn`** is Workflow-safe by construction and is proved so by bundling it in the specimen: `bundleWorkflowCode` rejects Node and disallowed imports. E1-A also proves it with a unit test that walks `dist/turn/` imports.
- **`./composition`** is the single curated Node-side surface. It is used by the Models joint test, by E1-B's test-only Activities and later by domain composition roots.
- Neither barrel re-exports the other. Skill parsing, binding resolution and SDK calls never enter the `./turn` closure (WIV-M02).

### 3.4 Stable responsibility boundaries

| Owner | Owns | Never owns |
| --- | --- | --- |
| Domain (future consumers) | Task meaning, admission, authorization, effect operations and their idempotency, publication, skills content for its procedures, choice of host per task | Model calls, money |
| CAP | `assembleAgent(definition, admittedTask, contributions) → {manifest, bindings}`; `resolveBindings(manifest, scope)`; exposure selection staging rules | Authority, execution, persistence of configuration |
| AGT | Turn core: identities, counters, deadline, batch admission, scheduling, wrap-up, terminal acceptance, closed outcomes; both hosts' adapters | Inference policy, tool execution, money |
| TOOL | Schema-only descriptors, trusted binding, per-call validation and invocation, five-class outcome, receipts | Scheduling, retries, model visibility policy |
| CTX | Pure native message assembly, history window, pairing (success and error results), disclosure-bounded projection | I/O, counters, storage |
| SKL | Bundle format, parsing from bytes, digest identity, artifact source interface, activation/resource tool semantics | Filesystem as identity, tool grants |
| Models/LLM | One logical step (complete; proposal lane added), structured/plain terminal, wire fence, logical attempts | Agent loop, effects |
| Usage | Operation open/close, executor binding fence, physical permits, settlement, recovery | Agent semantics |
| Temporal (native) | History, replay, timers, Activity dispatch/timeouts/cancellation, Workflow-ID uniqueness | Business dedupe, exactly-once effects |

### 3.5 Native versus custom

| Mechanism | Native used | Custom (and why native is insufficient) |
| --- | --- | --- |
| Messages, tools, schemas, parsing, structured output | AI SDK `ModelMessage`, `tool`, `ToolSet`, `generateText`, `Output.object` | none |
| Agent loop | SDK inside each step | ~150-line explicit loop: per-step LLM policy, pre-effect batch admission, Workflow portability (§1) |
| Durable orchestration | Workflow, Activities, `CancellationScope`, Workflow-ID policies, replay, continue-as-new | Five thin Activity adapters calling owner functions; plugin model Activity rejected (§2.1) |
| Retries | Activity retry policy set explicitly | None added; logical retries are LLM's existing policy |
| Skills | Open Agent Skills format, `yaml` parser | Strict profile validation and digest (portable spec has no identity) |
| Discovery | Native `ToolSet` subset per step (`activeTools`/filtered map) | Closed-enum group selector for E1.<br><br>**Correction (WIV-M03):** `ai@7.0.183` *does* ship provider-neutral native discovery: `toolSearch` over tools marked `deferLoading`, with next-step exposure. It is bound only by an SDK-owned multi-step generation; its `execute` throws otherwise. The selector is therefore justified only by the explicit loop, not by an absence of native support.<br><br>Native `toolApproval` and `experimental_toolCallers` are likewise the starting points for approval and programmatic calls ([discovery](../../../../../backlog/agent-tool-discovery/PROPOSAL.md), [approval](../../../../../backlog/agent-approval-continuation/PROPOSAL.md), [code mode](../../../../../backlog/agent-code-mode/PROPOSAL.md)). |

## 4. Future-change traces

| Future need | Where it lands | What stays unchanged | Backlog |
| --- | --- | --- | --- |
| Long-running, restartable task | Promote the specimen Workflow host to `src/workflows/` (`./workflows`) and its Activities to `src/activities/` (`./activities`), per the architecture vocabulary (WIV-L02). Register on a Worker role with a real namespace and queue. Add an explicit Usage-owned executor transfer before continue-as-new or reset. | Turn core, ports, LLM/TOOL owners | `durable-agent-execution` |
| Parallel independent reads | Raise `maxConcurrentEffects`; scheduler awaits all started calls; parallel Activities in Workflow | Outcome shapes, reservation, CTX ordering | `advanced-tool-execution` |
| UI shows agent progress | Event projection from turn core + LLM streaming lane; Temporal side channel or API stream | Complete-step admission semantics | `agent-streaming` |
| Persistent chat threads | PostgreSQL/Drizzle thread store owned by consumer; CTX consumes completed turns by reference | Message format, window rules | `agent-conversations` |
| Very long history | Admitted summarization step under same envelope | Pair integrity, reauthorization | `agent-memory-and-compaction` |
| Admin-published or stored skills | New artifact source implementation (object storage + publication) | Parser, digest, activation | `agent-skill-management` |
| Subagent research | Child turn with allocation carved from parent counters/envelope | Turn core reused as child | `agent-delegation` |
| Human approval before a write | Durable host waits on Signal/Update between admission and invoke | TOOL outcome classes, effect identity | `agent-approval-continuation` |
| 100+ tools, overlapping verbs | Search-based exposure selection behind same staging rule | Manifest, admission | `agent-tool-discovery` |
| Remote MCP server tools | Named transport adapter producing trusted bindings | Admission, outcome classes | `agent-mcp-integration` |
| Data-dependent multi-call programs | Isolated executor with per-call TOOL admission | Domain authority | `agent-code-mode` |
| Admin-configured agents, model policy choice | Validated data-only definitions resolved by `assembleAgent` | Code-owned contributions | `agent-configuration` |
| New provider or model | Models/AI route qualification | Everything in Agents | (Models owner) |
| First real domain (Workbench, Library) | Domain package contributes tools/skills/context and its admission | Generic Agents source | (domain Design) |

## 5. Bounded E1 milestone

**E1-A, in-process (unchanged core from author candidates, plus convergence deltas).** Research and editing agents assembled by the same `assembleAgent` from two attachments each, executed by the same turn core through the actual Models proposal lane in the existing no-egress native harness, with skills, group discovery stress and the AGT §7/§9b matrix. Added cases: (1) editing agent proposes stale revision → `recoverable: stale-revision` → model re-reads and edits once; one committed effect; (2) structured terminal definition produces a validated object through the reserved final-only step; (3) skill bundle prepared from an in-memory file set equals the directory-sourced digest.

**E1-B, durable specimen (new; owner-accepted 2026-12-04 after [refocus 01](refocus-01.md), as corrected at `91571df22` and amended at `69587857c`).** Provider-free, test-only, in Models `test/integration/`:

| Gate | Discriminating proof |
| --- | --- |
| D1 Workflow safety | `bundleWorkflowCode` of the specimen Workflow importing only `@offscreen/agents/turn` succeeds without the AI SDK plugin or polyfills; any Node-only import fails the bundle |
| D2 Equivalence | Same scripted research turn yields the same outcome, counters and native message group in-process and in the Workflow host |
| D3 Recovery between completed operations | Worker A completes the step-1 generation Activity, and the step-1 tool Activity commits in the parent fixture. Barrier **B1** holds that tool's reply. The parent sends A `shutdown`. A runs with a `shutdownGraceTime` longer than the B1 hold, so the held Activity is not cancelled (the installed default is 0, after which in-flight Activities are cancelled). A reports over IPC that it is draining and no longer polls. Only after that acknowledgment does the parent release B1. The tool Activity completes and A exits. Only then does the parent spawn Worker B, a new child process.<br><br>B must reconstruct the Workflow by replay, because it has no cache and A is gone. B resumes **the same Run ID** and the turn completes.<br><br>Parent counters: exactly 1 step-1 generation POST and 1 tool commit; step 2 executed only by B.<br><br>History (`fetchHistory()`): exactly one `ActivityTaskScheduled` per completed operation; `ActivityTaskStarted`/`Completed` for step 1 carry identity **A**; every `WorkflowTaskStarted` after the tool completion carries identity **B**; no second `ActivityTaskScheduled` for any completed operation. |
| D4 Replay determinism | `Worker.runReplayHistory` passes offline over the **captured D2, D3 and D5 histories**. A deliberately reordered test-only Workflow variant fails the D3 history with a determinism violation (negative). |
| D5 Uncertain mutation (post-commit, pre-acknowledgment) | The write Activity's tool operation commits in the parent fixture, which records commit evidence. Barrier **B2** then withholds the reply. The parent observes the commit and sends `SIGKILL` to Worker A.<br><br>The tool Activity declares a `heartbeatTimeout` and heartbeats while it waits, and the B1/B2 holds stay inside every Activity timeout. A heartbeat timeout produces `ActivityTaskTimedOut` (heartbeat) for attempt 1. `maximumAttempts: 1` means no second `ActivityTaskStarted`. Worker B replays, and the Workflow schedules `readbackAgentTool`. The parent fixture returns the recorded receipt, so the outcome is known applied.<br><br>Exactly one commit; no second write. A fixture variant whose readback is indeterminate yields an `unknown-effect` hold. |
| D6 Cancellation | Workflow cancel during a tool Activity: the Activity observes cancellation (`WAIT_CANCELLATION_COMPLETED`, heartbeat); readback and `close` run non-cancellable; no further generation or tool Activity is scheduled. Outcome `cancelled` per the §2.4 cancellation rule; known effects retained. |
| D7 Duplicate start and exact-Run owner fence | (a) A second start with the same task while running: Workflow-ID conflict, no second open. (b) An Activity of a **different Workflow execution** presenting the first operation's `operationRef`: refused by the fixture Usage fence, with no reservation. (c) After the first Run is terminated, **a different Run of the same Workflow ID** is started with a test-only reuse policy permitting it. The replacement Run receives the original `operationRef` as test Workflow input, so the negative cannot pass vacuously. Its `open` gets `existing` (observation only), and its `generateAgentStep`/`invokeAgentTool` with the original `operationRef` are refused. (d) Missing `workflowExecution` in Activity `Info` is refused. The namespace is read from the non-deprecated `Info.namespace` (the installed `workflowNamespace` is deprecated), and an empty value is refused. This is checked via a unit test of the Info→executor function with constructed `Info` objects. (e) Executor identity supplied in Activity input is ignored, and refused when it differs from `Info`. |
| D8 History census | Exported history contains no sentinel credential, permit, closure source or private actor field; total history bytes within the §2.4 budget |

**Specimen constraints (corrected for WIV-H02).**

1. **Topology.** A single test parent (`node --test`) runs inside `unshare --user --map-root-user --net`. Its runner first runs `ip link set lo up` (verified: a fresh namespace has `lo` DOWN with no address, and after `up` it has `127.0.0.1/8`). The parent then `exec`s `env -i` with exactly one allowed variable, `TEMPORAL_CLI` (path). The isolation guard admits only that variable and the runner's own.
   - The parent starts `TestWorkflowEnvironment.createLocal({ server: { executable: { type: 'existing-path', path } } })` on loopback. Before starting, it checks that the binary exists and that `temporal --version` reports `1.10.1`; otherwise it refuses.
   - The parent owns a `node:http` fixture server on `127.0.0.1`, built with no new dependency.
2. **All fixture authority lives in the parent and survives Worker `SIGKILL`.** This covers fixture Usage (operations, exact-Run executor bindings, reservations, dispositions), the scripted model (served as an OpenRouter-compatible endpoint), the tool record store and its commit log, operation counters and barriers. Commit evidence is recorded in the parent **before** a reply leaves it.
   - Workers hold no fixture state.
   - The real Models proposal lane runs inside the Worker. Its injected fixture fetch forwards only to the parent's loopback endpoint, and the global fetch sentinel stays in place.
3. **Workers A and B** are separate `child_process.fork` children of `test/integration/durable/worker.ts`. Each has a distinct Temporal `identity` (`agent-specimen-A`/`-B`) and the same namespace and task queue. Each gets a short `stickyQueueScheduleToStartTimeout`, so a Workflow task can never wait on a dead Worker's sticky queue. Each sets `shutdownGraceTime` longer than any barrier hold, and reports `draining` to the parent over IPC when shutdown begins.
4. **Barriers** B1 and B2 are parent endpoints that block a specific fixture reply until the parent releases them. They are released or the test fails within bounded timeouts. No sleeps are used for ordering.
5. **History assertions** are made on `fetchHistory()` event types, attempts and identities as listed in D3/D5. The captured D2, D3 and D5 histories are the D4 replay inputs.
6. **Never substituted:** a permissive or "unknown operation is owned" fixture, volatile fixture state inside a Worker, a shared-process "fresh Worker", graceful shutdown in place of `SIGKILL` for D5, or a Worker with cached Workflow state standing in for replay.

Contract-faithful test Usage is explicitly **not** evidence of real money fences or of the real USG executor-binding fence. There is no download at test time and no real namespace, Worker app, Helm, Compose or cluster. Hard server crash, failover, payload codec, Worker Versioning, continue-as-new and exactly-once effects are **not** claimed.

**Construction order (planned in the [Wave IV Change group](../implementation/EPIC.md); not commissioned):**

1. LLM-D01-01 predecessor accepted and landed.
2. Models proposal lane and structured terminal output.
3. TOOL/CTX/SKL/CAP component construction.
4. AGT turn core, in-process host and joint E1-A.
5. E1-B durable specimen, after focused re-defense, owner acceptance of the corrected clauses and EG-2/EG-3.

One lockfile and manifest custodian.

## 6. Remaining evidence before freeze and readiness

| Item | Owner | Status |
| --- | --- | --- |
| LLM-D01 owner ratification and LLM-D01-01 landing (proposal lane builds on it) | Wave III pipeline | Pending; dependency-gated, not planner-blocking |
| Compile-level confirmation that `ai` type-only imports keep `./turn` Workflow-bundle-safe | AGT (construction probe) | NOT RUN; historically supported by legacy bundle at `7da9ad3de` |
| EG-1 LLM-D01-01 accepted and landed (`execute-generation.ts` absent at `083c20c13`) | Wave III pipeline | **Holds** 2026-12-05: complete generation ACCEPT WITH CONDITIONS at `68235c758`; conditions owned by AGF-01 |
| EG-2 pinned host Temporal CLI binary | Wave IV group custodian; host-tool table | **Route selected** (§3.1: v1.10.1 linux amd64 archive digest `sha256:4c1500e2…20b1`, manual checksum-verified install outside tests, `existing-path` only). Install and the extracted-binary digest record NOT RUN (needs installation permission). |
| EG-3 Models dev importer `@offscreen/agents` + `@temporalio/{worker,testing,workflow,activity,client}@1.24.0`, lockfile, module-graph check | Wave IV group lockfile custodian | NOT RUN (needs dependency-installation permission) |
| Usage executor-binding fence for Activities (real, not fixture) | USG successor, C01/H02 | Deferred to `durable-agent-execution`; specimen models it |
| Native recoverable error result pairing on the OpenRouter wire fixture | Models/LLM | NOT RUN |
| All component and joint tests | Construction | NOT RUN; no runtime evidence produced here |

Preserved, not waived: C01, H01, H02, LLM-IR-H01/H02/H03, AI M01–M07/L01, USG monetary/ACL/recovery, AUTHZ G-AUTHZ-01–04, ENT gates, historical mission identities and receipts.

## 7. Recorded backlog inventory

All created unlaunched at [`work/designs/backlog/`](../../../../../backlog/README.md); no queue, launch or commission.

| Slug | Advanced into E1 | Deferred successor |
| --- | --- | --- |
| [durable-agent-execution](https://github.com/DenisSkulovic/offscreen-rpg/blob/19ffdc5b582d09126b9a091a15eb48aa176fd39d/work/designs/backlog/durable-agent-execution/README.md) | Test-only durable specimen, Workflow-safe core | Production Workflow host, Worker role, namespace, codec, versioning, real Usage fence, triggers |
| [agent-streaming](https://github.com/DenisSkulovic/offscreen-rpg/blob/19ffdc5b582d09126b9a091a15eb48aa176fd39d/work/designs/backlog/agent-streaming/README.md) | none | Streamed proposals, turn event projection, UI/durable streaming |
| [advanced-tool-execution](../../../../../backlog/advanced-tool-execution/PROPOSAL.md) | Five-class outcomes, parallel-ready shapes | Parallel calls, long-running/async tools, preliminary results, remote effects |
| [agent-conversations](../../../../../backlog/agent-conversations/PROPOSAL.md) | Serializable completed turns | Durable thread store, concurrency, retention |
| [agent-memory-and-compaction](../../../../../backlog/agent-memory-and-compaction/PROPOSAL.md) | none | Summarization, provider compaction, recall |
| [agent-skill-management](../../../../../backlog/agent-skill-management/PROPOSAL.md) | Bytes-based parser, artifact source interface | Stored/admin/user bundles, scripts |
| [agent-delegation](https://github.com/DenisSkulovic/offscreen-rpg/blob/19ffdc5b582d09126b9a091a15eb48aa176fd39d/work/designs/backlog/agent-delegation/README.md) | none | Agents-as-tools, handoffs, child allocation |
| [agent-approval-continuation](../../../../../backlog/agent-approval-continuation/PROPOSAL.md) | none | Human approval, durable waits, continuation |
| [agent-tool-discovery](../../../../../backlog/agent-tool-discovery/PROPOSAL.md) | Group selector, generic staging rule | Search, metadata/semantic discovery |
| [agent-mcp-integration](../../../../../backlog/agent-mcp-integration/PROPOSAL.md) | none | Remote MCP transport adapters |
| [agent-code-mode](../../../../../backlog/agent-code-mode/PROPOSAL.md) | none | Isolated programmatic tool composition |
| [agent-configuration](../../../../../backlog/agent-configuration/PROPOSAL.md) | Manifest/bindings split | Data-only stored definitions, model policy selection |

## 8. Dossier amendments made by this record

Each E1 draft gains one "Central convergence amendment" section naming exactly which earlier clauses it supersedes; untouched sections remain the author record. README standing lines point here. No peer designer edit is requested.

## 9. Independent review handoff

One independent portfolio review of the candidate commit (this file, five amendments, twelve backlog READMEs, catalog/index edits). Reviewer should challenge independently, not confirm: (a) option 4 versus option 3, including whether a plugin-compatible `ProviderV4` could carry custody without bypass; (b) the durable owner binding and per-Activity fence against LLM-IR-H01 and USG; (c) whether `recoverable` outcomes can leak unauthorized existence or create a model-driven retry storm within limits; (d) structured terminal via final-only step; (e) Workflow-safety of the `./turn` closure; (f) sufficiency of E1-B gates D1–D8 and the server-binary provisioning; (g) backlog completeness and absence of duplicated ownership. Only Critical/High block; record Medium/Low with owners.

## 10. Self-challenge

- *Is option 4 a homemade workflow engine?* No: Temporal supplies scheduling, persistence, replay, timers and cancellation; we write the Workflow function, which is what Temporal Workflows are. The rejected alternative is a plugin that would route paid calls around Usage.
- *Is the host-neutral core speculative abstraction?* The second host is built and proved in E1-B; the abstraction is two function parameters.
- *Do recoverable outcomes reopen the "no model-visible errors" safety decision?* Only for owner-proven no-effect outcomes, within existing attempt limits, with no runtime retry; every uncertain or denied path stays sticky.
- *Does E1 grow too much?* Additions: proposal-lane structured terminal (existing LLM mode), one outcome class, one manifest type, one parser signature, one specimen test suite. Rough scale: 1.3–1.8k source lines and 1.5–2.2k test lines across the group, an estimate not a quota.

## 11. Consolidated owner acceptance (after independent review only)

*Superseded:* the owner decided option A of [portfolio review 01](portfolio-review-01.md) on 2026-12-04; see [§12](#12-owner-ratification-and-centralized-correction-2026-12-04) and [OWNER-ACCEPTANCE](../BASELINE-APPROVAL.md). The original proposal follows unchanged.

Proposed exact decision wording, to be presented with the mandatory briefing once the review verdict exists: *"Accept Wave IV E1 as converged in `work/designs/committee/foundation-wave-iv/portfolio-convergence.md` at <reviewed SHA> and the five amended dossiers: native AI SDK explicit one-step loop through the Models proposal lane, host-neutral Workflow-safe turn core, option-4 durable architecture with a provider-free test-only durable specimen, five-class tool outcomes, structured terminal output, manifest/bindings composition and bytes-based skills; permit canonical promotion and implementation planning only. Not authorized: construction commission, production Workflow/Worker activation, funded or provider calls, C01/H01/H02 release, any backlog launch."* Alternatives: narrow (drop E1-B and keep the core Workflow-safe), defer structured terminal, or reject option 4 in favour of option 2 for first durable workloads.

## 12. Owner ratification and centralized correction (2026-12-04)

**Owner decision:** option A of [portfolio review 01](portfolio-review-01.md), recorded in [OWNER-ACCEPTANCE](../BASELINE-APPROVAL.md).

E1 is ratified as converged at `94dd32a2a883dfda0a91f658d1cda76fb66f47c6`, excluding E1-B and the durable owner clause. **Final acceptance (same day):** the corrected E1-B and exact-Run owner clauses are owner-accepted ([acceptance](../BASELINE-APPROVAL.md#final-acceptance-of-e1-b-owner-2026-12-04)). Canonical promotion and E1-A implementation planning are authorized.

This section is the central custodian's correction record. It was written by Claude Code, an author context distinct from the independent reviewer of `94dd32a2a`. The frozen candidate and review 01 are byte-preserved in Git.

### 12.1 Blocking corrections (focused re-defense required)

| Finding | Correction | Where |
| --- | --- | --- |
| WIV-H01 | The owner is the exact Run `(workflowNamespace, workflowId, runId)`, read from the Activity's own `Info`. Missing metadata or a mismatch is refused, and caller-supplied identity is never accepted. E1-B never continues-as-new: history growth ends the turn at the admitted limit. Reset, continue-as-new and replacement Runs inherit nothing; a future explicit Usage-owned executor transfer is recorded in the backlog. | §2.3, §2.4 (owner, financial custody, history budget rows), §5 D7 (a)–(e), AGT amendment §8, [durable-agent-execution](https://github.com/DenisSkulovic/offscreen-rpg/blob/19ffdc5b582d09126b9a091a15eb48aa176fd39d/work/designs/backlog/durable-agent-execution/README.md) |
| WIV-H02 | The test parent owns a loopback fixture inside the isolated namespace, with `lo` brought up. Workers A and B are separate child processes with distinct identities, and all fixture state lives outside them. Barriers B1 (completed-operation recovery) and B2 (post-commit, pre-acknowledgment `SIGKILL`) control ordering. B must replay. History events are asserted per D3/D5, and the captured D2/D3/D5 histories feed D4. Permissive or volatile substitutes are prohibited. | §5 D3–D5, specimen constraints |

D1, D2, D6 and D8 are unchanged in meaning; D6 now cites the §2.4 cancellation rule.

### 12.2 Medium and Low dispositions

| ID | Disposition |
| --- | --- |
| M01 | **Corrected.** The AGT amendment explicitly supersedes §6 step 6, the §6a "no recoverable errors" sentence and the §6a loop specimen. |
| M02 | **Corrected.** There are two curated subpaths: `./turn` (Workflow-safe) and `./composition` (Node-side). Legacy `.` and `./workflow` exports are preserved. The test-only Activities file and the complete dev importer are named (§3.3). |
| M03 | **Corrected.** The §3.5 discovery row now states the native mechanisms correctly. `toolSearch`/`deferLoading`, `toolApproval` and `experimental_toolCallers` are recorded as starting points in the discovery, approval and code-mode backlog dossiers. No capability is commissioned. |
| M04 | **Corrected.** A no-effect refusal consumes an attempted call, but does not bind or consume the committed-write slot (§3.2, TOOL amendment). |
| M05 | **Preserved** as a production durable obligation in `durable-agent-execution`. E1-B opens with `maximumAttempts: 1` and treats any `existing` as observation-only, including from the same Run. There is no permissive reopen. |
| M06 | **Preserved** as a production durable obligation in `durable-agent-execution`. No unverified manifest authority is introduced in E1: E1-B's `resolveBindings` rebuilds from the trusted fixture definition and refuses any manifest that is not identical to it. |
| M07 | **Corrected.** Host CLI binary versus DEV-D01-07 container artifact (§3.1). |
| M08 | **Settled.** `isCancelled()` port, `cancelled` tool outcome and the outcome mapping rule (§2.4, §3.2). |
| L01 | **Corrected.** LLM standing in Inputs. |
| L02 | **Corrected.** Future placement in `src/workflows`/`src/activities` (§4, backlog). |
| L03 | **Corrected.** §2.2 option 3. |
| L04 | **Recorded.** Combined tool-bearing structured generation and answer tools are in [advanced-tool-execution](../../../../../backlog/advanced-tool-execution/PROPOSAL.md). Multimodal agent context and tool results are in [agent-conversations](../../../../../backlog/agent-conversations/PROPOSAL.md). |
| L05 | **Preserved.** Any regenerating lane must use USG's fenced `definitelyUnsent` readback (`durable-agent-execution`). |

None of the Medium or Low corrections alters independently defended architecture. M08 adds one boolean port and one outcome kind inside the AGT-owned seam, and its rule follows AGT §6a's existing cancellation priority. No separate review is required for them.

### 12.3 Standing after correction

E1-A and the portfolio architecture are ratified and promoted to [Agents](../../../../../../docs/technical/platform/agent-core.md#wave-iv-e1-selected-agent-foundation-owner-ratified-2026-12-04). The focused independent re-defense ([refocus 01](refocus-01.md), candidate `91571df22`) is DEFENDED WITH CONDITIONS: H01 defended; H02 defended once C1 (`shutdownGraceTime`) and C2 (drain acknowledgment before B1) are recorded. Both conditions and the new findings N1 (heartbeat declaration), N2 (`Info.namespace`) and N3 (D7(c) input) are now recorded in §5 and the AGF-06 packet. E1-B and the durable owner clause are owner-accepted (2026-12-04, [acceptance](../BASELINE-APPROVAL.md#final-acceptance-of-e1-b-owner-2026-12-04)). E1-A planning is not blocked by E1-B.

## 13. Owner-directed reconciliation before construction (2026-12-05)

**Standing:** central custodian record by Claude Code, under the owner's "Final owner-directed design reconciliation before construction" assignment. Inspected `main` `2cc2f9c46b1001ae1e9b37ba41ee831a66da9c11` and `implementation/agent-foundation` `a9805fd50`. Design and construction-plan corrections only. **No construction is commissioned by this section.** Sections 0–12, the frozen candidates `94dd32a2a` and `91571df22`, [review 01](portfolio-review-01.md), [refocus 01](refocus-01.md), [readiness 01](../implementation/reviews/plan-review-01.md) and the [acceptance record](../BASELINE-APPROVAL.md) are preserved as written. Where they conflict with this section, this section governs.

### 13.1 What stands and what changed

| Category | Content |
| --- | --- |
| Previously recorded decisions (preserved) | E1 ratification at `94dd32a2a`; E1-B and exact-Run owner acceptance; refocus 01 conditions C1/C2/N1–N3; readiness 01 findings F01–F15 and dispositions; EG-2 and EG-3; all C01/H02, LLM-IR and AI M/L holds. |
| Current selected direction (owner, confirmed) | An application-owned, lightweight generic harness: native AI SDK, ordinary TypeScript composition, native Temporal Workflow/Activity integration, native messages and tool schemas, Zod, open Agent Skills, and the existing independent authorization, eligibility and financial authority. No comprehensive agent framework (Mastra, LangGraph, Deep Agents or similar) is the central runtime. Individual maintained components may be adopted later for a demonstrated problem without competing ownership. Framework selection is not reopened without material contradictory evidence. |
| Newly required | **Replacement, not accumulation** (§13.3) and the **context and product clarifications** (§13.2). |
| Construction decision | The owner clarified that the informed final construction decision is still pending this pass. The corrected construction scope (§13.4) awaits that decision. Nothing is commissioned. |

**Five-design verdicts.** No mechanism is reopened, and no material contradiction or substantive defect was found.

| Design | Verdict | Change made here |
| --- | --- | --- |
| TOOL | Retained | None to mechanisms. The author-era "legacy modules untouched" constraints are superseded by §13.3. |
| CTX | Retained | Clarification §13.2: fresh disposable context is the default; continuity stays optional and caller-owned; capacity is a ceiling. |
| SKL | Retained | None to mechanisms. The "unchanged legacy root/Workflow entry" lines in its source sketch are superseded by §13.3. |
| CAP | Retained | None. |
| AGT | Retained | Clarification §13.2 (headless terminal results; exhaustion as a decomposition signal). The "legacy `./workflow` and plugin unchanged until H01" clause is superseded by §13.3. |

### 13.2 Context engineering and product clarifications

**Persistent knowledge; disposable working context.** The default execution model is a fresh, bounded working context per independently admitted task. The agent investigates authoritative resources through tools, completes the task, and its transient context ends with it. This is already how E1 works: CTX's caller passes `[]` history for disposable tasks (CTX §6 "Disposable native messages: selected for one-off tasks"), refuses rather than truncates, pages owner reads, and bounds every tool result; AGT derives the remaining allowance before each step and reserves the final step from the same admitted allowance. The amendment only makes the default explicit:

- Optional caller-owned continuity (CTX's bounded completed-turn suffix) stays available for other future agents. It is never a prerequisite for ordinary execution.
- Persistent history, compaction, summarization, semantic memory and provider-managed conversations are not prerequisites and stay deferred.
- Priorities are concise initial instructions and an environment overview, selective retrieval, bounded tool outputs and resource paging, appropriate task decomposition, cumulative token and spending control, and enough capacity to conclude the admitted task.
- Model context capacity is a ceiling, not a utilization target. No mandatory utilization percentage or token threshold is introduced.
- Repeated context exhaustion in normal work is evidence of inadequate decomposition, retrieval policy or execution budgeting. It is not, by itself, a trigger for automatic compaction. The [agent-memory-and-compaction](../../../../../backlog/agent-memory-and-compaction/PROPOSAL.md) trigger now says so.

**Headless results.** A completed task need not produce a conversational answer for a human. The `text | object` terminal modes are results for the consumer to validate and publish. A Storyteller-like consumer (investigate, read references, prepare and edit working documents through its own tools, request authoritative mechanical operations, return a result for validation and publication) is expressible with E1's tools plus a `text` or `object` terminal. No Storyteller-specific abstraction enters the generic foundation. Campaign truth, resource permissions, financial authority, deterministic mechanics (dice, inventory, time) and publication transactions remain with their domain owners. This authorizes no Storyteller, Library, Workbench, Campaign or rules work.

### 13.3 Replacement postcondition and AI-D01 H01

**Postcondition.** By the agent-foundation integration and acceptance boundary, the superseded agent implementation is removed: no legacy mission engine, exports, obsolete tests, fixtures, dependencies, overrides or configuration remain beside the replacement. Temporary coexistence is allowed only on isolated construction branches. Historical knowledge stays in Git and in the canonical contract's history links.

**Census (read-only, 2026-12-05).**

| Area | Finding | Evidence |
| --- | --- | --- |
| Legacy Agents source | All 15 `src` files (1,768 lines): mission contracts/admission, `executeMission`/`executeTypedMission`, plugin-based generation loops, static tool registry/dispatch/typed read, limits, legacy `assembleContext`, telemetry. Superseded by the E1 turn core, TOOL, CTX and CAP. Nothing in it is independently useful once those land. | `packages/ai/agents/src/**` |
| Tests and fixtures | 5 unit tests and 5 fixtures (1,117 lines), `tsconfig.test.json`. They test only legacy code. | `test/unit/*`, `test/fixtures/*` |
| Exports and consumers | Root `.` and `./workflow`. Sole importer: `@offscreen/storyteller-developer` (types and `missionWorkflowId`). That package has **no consumer**: its hosts, `apps/agent-worker` and the API mission route, were demolished (HOR-WORKER-01 `8e337b2ee`, HOR-TOOLS-01 `d329d6e57`). | `git grep` over apps, packages, tools, scripts, manifests |
| Workflow identities | `agent-core-e1-<uuid>`, `agent-core-typed-e1-<uuid>`, type `storytellerDeveloperMissionV1`. No Worker registers them. A string-only validator for the first prefix survives in `tools/dev-environments` API-foundation journal code (no package import). | `typed-contracts.ts:192`, `client-primitives.ts:20`, `dev-api-foundation-journal.mjs:796` |
| Retained Workflow histories | Dev and release-lab Temporal: **0 executions in any status** in all 15 namespaces (14 dev, 1 lab); retention 24 h. Read-only visibility count through admintools. | `temporal workflow count`, 2026-12-05 |
| Local operator records | 32 legacy missions (2026-11-30): every intent has a result (34 completed, 2 duplicate, 2 mismatch); none unsettled. Synthetic model only. | `~/.local/state/offscreen-rpg/dev-environment-sessions/agent-worker-receipts/dev-3.jsonl` |
| Financial and recovery obligations | None. The legacy missions never used a provider. The historical paid path was retired after a custody inspection found no live obligation. | `1eb931bad` |
| Dependencies | Used only by legacy: `@temporalio/vercel-ai-sdk@2.0.0` and its seven `pnpm-workspace.yaml` overrides, `@temporalio/workflow`, `@ai-sdk/mcp` (never imported), `long`, `protobufjs` pins and `@ai-sdk/provider` (Agents). Storyteller-developer's `@temporalio/{client,common,proto}` importer entries go with it. | manifests, imports |
| Active branches | No branch other than `implementation/agent-foundation` has unmerged changes under Agents, Models or storyteller-developer. | `git log origin/main..<ref>` over all refs |
| Documentation | `agent-core.md` legacy sections, `agent-worker.md` storyteller-developer contract, `packages/README.md`, `packages/ai/README.md`, Agents README. | — |
| Models pre-SDK utilities | `src/{routing,requests,providers/openrouter}/**` and `execution/model-result.ts` (about 3,460 lines, 5 unit tests, 1,523 lines): the hand-rolled OpenRouter wire, route/reservation for the legacy `direct`/`read` recipes, normalization, metering, decimal and generation lookup. **No consumer** (root export used only by its own test); superseded by native SDK generation (LLM-D01-01) and a future from-scratch funded path (C01). AI-D01 pass 02 asked to preserve normalize/metering/decimal/generation-lookup "until H01/C01 release". | `src/index.ts`, AI-D01 pass 02 |

**H01 finding.** No outstanding obligation requires retaining the legacy Agents source, its Workflow identities or the storyteller-developer client. H01 can be closed for that scope by owner decision. The only judgment left is the Models pre-SDK utilities: the evidence shows no consumer or obligation, but their retention was tied to C01, so releasing them is an explicit owner decision (§13.5 D2). C01 itself stays held: it gates any funded construction, not the deletion of unused parsers. Closing H01 erases no evidence: Git keeps the source and receipts, and the guarantees (lossless decimals, missing usage is not zero, unknown is not failure) already live in [inference](../../../../../../docs/technical/platform/inference.md) and [spending](../../../../../../docs/technical/platform/spending-and-entitlements.md).

**Residual outside scope.** The `tools/dev-environments` API-foundation journal still validates the retired `agent-core-e1-` prefix. It is dev-tooling residue of HOR-TOOLS-01 and imports no agent package. It is recorded for the dev-environments owner (Low), not retired by Wave IV.

### 13.4 Construction programme amendment

- **New AGF-00 legacy retirement** ([packet](https://github.com/DenisSkulovic/offscreen-rpg/blob/4ee5f09dbd4ac577511eafdb0192c7446039db4a/work/changes/open/agent-foundation/agf-00-legacy-retirement/CHANGE.md)). A separate Change is justified: it deletes a second workspace, removes dependencies and overrides through the lockfile custodian, edits platform and package-map documentation, and depends on an owner H01 closure that AGF-02 does not need. Folding it into AGF-02 would widen a READY Change beyond `packages/ai/agents/` and tie it to a new owner gate.
- **Order.** AGF-00 is cut after AGF-02 is joined (without AGF-02's source the Agents build and test globs would be empty). It may then run beside AGF-03/04, with joins serialized on the Agents manifest and README. It must be joined before E1-A acceptance.
- **§3.3 shape (superseded lines).** `packages/ai/agents` ends with exactly two exports, `./turn` and `./composition`; no root export; dependencies `ai`, `zod` and `yaml` only. `src/{index,workflow}.ts`, `src/{loop,missions,runtime,policy,telemetry}/`, `src/tools/{dispatch,registry,typed-read}.ts` and `src/context/assemble.ts` are deleted, not protected. The §3.1 row "Retained, not used by new work" for `@temporalio/vercel-ai-sdk` and `@ai-sdk/mcp` becomes "removed"; MCP returns only through its backlog dossier.
- AGF-01 to AGF-06: no change to mechanisms. Their "legacy byte-equal" assertions become "no edits to legacy paths", which holds before and after AGF-00.
- All twelve deferred capabilities remain recorded, unlaunched, with unchanged owners and triggers. They are options driven by real consumers, not a prerequisite sequence.

### 13.5 Owner decisions this section prepares

*Decided 2026-12-05: D1–D4 approved, D3 with corrections ([acceptance](../BASELINE-APPROVAL.md#owner-decisions-d1d4-2026-12-05)). Construction remains held until Wave III closes.*

- **D1.** Close AI-D01 H01 for the legacy Agents source, Workflow identities and storyteller-developer, on the census above.
- **D2.** Include the Models pre-SDK utilities in AGF-00 (recommended), releasing the AI-D01 pass-02 preservation clause for them; or leave them to a later LLM/C01 decision.
- **D3.** Approve AGF-00's dependency removals (a lockfile change).
- **D4.** Accept the corrected construction scope and decide commissions.
