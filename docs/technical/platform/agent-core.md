# Agents

Source baseline: `07ff78b08d9a5d221d0484bbc8a9fa3451ac5aa0` (2026-12-03). The maintained workspace is [`@offscreen/agents`](../../../packages/ai/agents/README.md), formerly Agent Core. This is a generic execution foundation, not the product Storyteller. Earlier E1 architecture, the legacy mission engine and review records are historical; this page retains the applicable execution guarantees and the Wave IV foundation, not a commission to reconstruct retired consumers.

## Selected boundary

**AI-D01, owner-ratified 2026-12-04:** new domain agent work composes native AI SDK tools, messages, schema output and loops; actual durable workloads use native Temporal Workflow/Activity integration. Domain owns its instructions, schemas, effect authority and terminal policy. No new generic mission/registry/agent engine, universal execution DTO or production workload is selected. The [OpenRouter-first E1](inference.md#ai-d01-openrouter-first-e1) is offline adapter proof only, not a released runtime agent. The legacy mission contracts and Storyteller developer consumer were retired by AGF-00; H02 holds all new durable consumer/Worker activation. Apply retained strict-loop and streaming proof obligations in that contract before the first actual consumer. No paid path or new start is authorized here.

### Wave IV E1 selected agent foundation (owner-ratified 2026-12-04)

**Selected, not yet constructed or qualified.** The owner ratified the [Wave IV convergence record](../../../work/designs/committee/foundation-wave-iv/portfolio-convergence.md) at `94dd32a2a883dfda0a91f658d1cda76fb66f47c6`, after independent [portfolio review 01](../../../work/designs/committee/foundation-wave-iv/portfolio-review-01.md) and per the [acceptance record](../../../work/designs/committee/foundation-wave-iv/OWNER-ACCEPTANCE.md). The E1-B durable specimen and exact-Run owner clause, first excluded, were accepted the same day after [refocus 01](../../../work/designs/committee/foundation-wave-iv/refocus-01.md). The whole E1 Design is accepted. This governs **new** agent work. Construction is planned in [agent-foundation](../../../work/changes/open/agent-foundation/README.md) and is not commissioned; the owner's construction decision is pending the [2026-12-05 reconciliation](../../../work/designs/committee/foundation-wave-iv/portfolio-convergence.md#13-owner-directed-reconciliation-before-construction-2026-12-05).

**Replacement, not coexistence (owner, 2026-12-05).** The harness is application-owned and lightweight: native AI SDK, ordinary TypeScript, native Temporal, Zod and open Agent Skills, with authorization, eligibility and money owned elsewhere. No comprehensive agent framework is the central runtime. The accepted replacement leaves no superseded engine beside it: AGF-00 deletes the legacy mission boundary below, its storyteller-developer consumer and their dependencies before E1 acceptance, AI-D01 H01 closed by the owner for that scope on 2026-12-05 (D1); the census is refreshed at dispatch. Until then the legacy sections below describe the source as it still exists.

**Persistent knowledge; disposable working context.** The default is a fresh, bounded context per admitted task: the agent reads authoritative resources through tools, completes the task, and its working context ends. Caller-owned continuity is optional, never a prerequisite. Capacity is a ceiling, not a utilization target. Repeated exhaustion means the task, retrieval or budget needs fixing before compaction is considered. Terminal `text | object` results are for the consumer to validate and publish; they need not be conversational.

**Turn.** One deterministic, host-neutral turn function (`@offscreen/agents/turn`, Workflow-safe, importing only `ai` types) runs over injected ports `generateStep`, `invokeTool`, `now` and `isCancelled`.

- **Steps.** Each step is one logical generation through the Models guarded step (`stepOperation`; native `generateText`, `isStepCount(1)`, `maxRetries: 0`, a schema-only `ToolSet`, no SDK tool execution). It returns a terminal answer, accepted proposals, or a refused/failed/unknown/cancelled observation.
- **Batch admission.** The core preflights the whole proposal batch structurally and reserves its attempts before any effect.
- **Tool execution.** TOOL validates, authorizes per effect and invokes the trusted binding.
- **Tool input schemas (amendment, owner-ratified 2026-12-05, Wave V E2).** Offscreen-authored local tools use strict input objects without transforms, defaults or coercion. Pinned third-party tool bindings (Mastra Workspace file and skill tools at one exact version) may apply their native deterministic schema defaults. Such a binding refuses unknown keys, records both the raw provider input and the effective validated input, and derives effect identity from the code-owned effect key, the raw-input digest and the pinned tool version. A provider call ID never identifies an effect.
- **Context.** CTX assembles native `instructions` plus `ModelMessage[]` purely and commits only complete call/result groups. It admits exactly one provider continuation marker, the empty `openrouter.reasoning_details` on an assistant tool-call part; nonempty reasoning details and any other provider state are refused. Native reasoning continuation is a deferred CTX capability.

The SDK-owned loop (`ToolLoopAgent`/multi-step `generateText`) is not used for these turns. It would execute tools before batch admission and call the model outside the LLM/Usage policy.

**Tool outcomes.** Five classes:

| Outcome | When | Turn effect |
| --- | --- | --- |
| `ok` | Known success | Continues |
| `recoverable` | Owner-proven no effect: validation, `not-available` (covering both absent and undisclosable objects), stale revision, failed precondition | Returned to the model as a native `error-json` tool result. Consumes its attempt; never retried by the runtime |
| `denied` | Authority refused | Sticky stop |
| `failed` | Failure, with `effect: 'none' \| 'applied'` | Sticky stop |
| `unknown` | Effect possibly applied | Hold with a recovery reference |

Tool calls carry three identities: a semantic tool version, the untrusted call ID, and the domain business-intent ID. A no-effect refusal never binds a committed-write slot.

**Cancellation.**

- Nothing new starts after cancellation is observed.
- In-flight operations resolve to `cancelled` (with a known effect) or `unknown`.
- The public outcome is `cancelled` when cancellation came first. Known and unresolved effects are always retained.

**Terminal output.** A definition selects `text`, `object` or a terminal submission tool `{tool}`. Object answers come from a reserved, tool-free, final structured step in LLM-D01's structured mode. A terminal submission tool must be the only call in its batch; a mixed batch is refused before any effect. The turn ends only on that tool's **successful** owner-confirmed effect, never on the call alone, and nothing is generated afterwards. A recoverable refusal lets the agent correct its submission in the same context and budget. An unknown outcome stops the turn for exact recovery. The reserved final step exposes only the submission tool, within the reserved budget. *(Amended, owner-approved 2026-12-05, Wave V OD-3; the replaced text allowed only `text` or `object`. Not yet built: [WVW-06](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-05--wvw-06-agents-skills-retirement/CHANGE.md).)*

**Tool exposure.** A definition exposes its authorized tool set directly. Scoped group discovery (`select_tool_group_v1`) is retired by owner decision S-1 (2026-12-05) until an actual consumer needs it.

**Composition and skills.**

- `assembleAgent()` returns a serializable `AgentManifest` (refs, versions, digests, limits) plus process-local bindings. `resolveBindings` rebuilds the bindings in any process from code-owned contributions; it narrows and never widens. Node-side composition, tools and skills are exported only through `@offscreen/agents/composition`.
- Skills use the open Agent Skills format. A strict profile check runs once at publication. Discovery, catalog formatting and loading use Mastra's native skill source and tools over an exact immutable version captured by `SkillRef {name, digest}`. Activation never grants authority, and no scripts run (no sandbox is configured). *(Amended, owner-ratified 2026-12-05, Wave V E2. The replaced text said skills are parsed only from `{path, bytes}` sets through an injected source; it is recoverable at `3904ba3c1`. Qualification STO-E2-Q1 and FND-E2-Q2 are NOT RUN.)*

**Durable architecture (option 4).** The same turn core runs as a Temporal Workflow. Generation, tool, readback, open, observe and close are ordinary Activities that call the same owner functions, with `maximumAttempts: 1` for paid and mutating Activities.

- `@temporalio/vercel-ai-sdk` is not used for new agent work, and AGF-00 removes it. Its model Activity carries no task, attempt or Usage custody.
- *Owner-accepted 2026-12-04* after [refocus 01](../../../work/designs/committee/foundation-wave-iv/refocus-01.md) (E1-B test specimen only; production durable execution stays in `durable-agent-execution`): the durable executor is the exact Run (`Info.namespace`, `workflowExecution.workflowId`, `workflowExecution.runId`) read from each Activity's own `Info`. There is no continue-as-new, reset or replacement-Run inheritance without a future explicit Usage-owned transfer.
- No production Workflow, Worker role or namespace is selected.

**Limits.** The 4-step, 2-calls-per-step, 4-attempts, serial-effect and 1/4/8 KiB bounds are E1 fixture limits, not architecture.

**Gates.** C01, H01, H02, LLM-IR-H01/H02/H03, Usage, AUTHZ and ENT gates are unchanged. Deferred capabilities each have an owner and trigger in the [Wave IV backlog](../../../work/designs/backlog/README.md#wave-iv-deferred-agent-capabilities): streaming, parallel/async tools, conversations, compaction, stored skills, delegation, approval, discovery, MCP, code mode, configuration and production durability.

### Retired legacy mission engine (AGF-00)

The legacy Workflow-safe mission engine (`MissionV1`, `executeMission`, `executeTypedMission`, `missionWorkflowId`) and the `storyteller-developer` mission consumer were retired by AGF-00 and are no longer source. Their contracts, histories and review dispositions remain available at the pre-retirement revision [`3f698d4efd53`](https://github.com/DenisSkulovic/offscreen-rpg/tree/3f698d4efd530bcfcc89226cee0827bb6bba979a/packages/ai/agents) ([`docs/technical/platform/agent-core.md` at that revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/3f698d4efd530bcfcc89226cee0827bb6bba979a/docs/technical/platform/agent-core.md)). Historical receipts and evidence stay at their original revisions. The rules below are generally applicable to any agent work and survive the retirement.

- A mission ID, Workflow input or model response is not a permission grant. Reject invalid inputs and unknown tools before dispatch; requested tools cannot widen a trusted definition or host allowlist. Validate terminal output; denied, unfinished, failed or over-limit work cannot become success merely because the model produced text.
- Do not carry secrets, SDK instances or resource handles in serialized Workflow data. Propagate Temporal cancellation and preserve native infrastructure failures rather than restarting automatically.
- History retention bounds Workflow identity deduplication; it is not permanent business-effect idempotency. Actual side effects require independent authorization, stable effect identity and recovery. No provider dispatch or canonical game mutation is authorized by this page.

## Review findings and follow-through

Retain the substance of the original AC-M01–M04 review: workspace and release closure need candidate-bound checks after relocations; final text alone is insufficient proof of success; the native plugin downloader must be explicitly refused for these fixtures; normal tests remain offline and credential-free. Do not revive the retired four-app closure or obsolete Change machinery. Explicit native qualification must own its namespace, task queue and resources, use exact Workflow/Run handles (`followRuns: false`), refuse ambient credentials and unauthorized exporters, and discriminate actual scheduled/physical calls. No raw prompts, tool contents or credentials in diagnostics.

## Intentionally limited resolution and future gates

No persistent autonomous agent, domain memory system, general delegation, production tool access or public resume API is selected by these foundations. Decide those contracts with real consumers. Before any real tool effect, establish resource authorization, non-amplification, revocation, effect idempotency and uncertainty handling. Before production exposure, establish tenant isolation, egress, retention, capacity and dependency/security assurance. A model never commits authoritative application facts on its own.

## Evidence and limits

The 2026-11-29 native qualification of the retired mission engine (`7da9ad3de205122207d997f3954433717cbd89d6`) is historical evidence for source that no longer exists; it is not proof for the current HEAD, the Wave IV foundation or any paid or typed production consumer. Hard crash, server failover, exactly-once external effects and comprehensive dependency/security/license qualification were never established. No runtime tests are claimed by this documentation.

Original [contract at the pre-reset revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/0be3a9fa17433dbe4de911ecfe58acd551a69e19/docs/technical/platform/agent-core.md) and the [pre-retirement revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/3f698d4efd530bcfcc89226cee0827bb6bba979a/docs/technical/platform/agent-core.md) are available for historical rationale and exact review dispositions.
