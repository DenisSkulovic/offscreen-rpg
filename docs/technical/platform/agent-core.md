# Agents

The maintained workspace is [`@offscreen/agents`](../../../packages/ai/agents/README.md), formerly Agent Core: a generic task-execution library, not the product Storyteller. **This page owns the accepted architecture and the cross-package obligations of Agents.** The package's own required behavior, invariants and bounds have one home, its [requirement set](../../../packages/ai/agents/REQUIREMENTS.md); the source map, consumers and known gaps are in its [README](../../../packages/ai/agents/README.md).

## Selected boundary

**AI-D01, owner-ratified 2026-12-04:** new domain agent work composes native AI SDK tools, messages, schema output and loops; durable workloads use native Temporal Workflow/Activity integration. The domain owns its instructions, schemas, effect authority and terminal policy. No generic mission, registry or agent engine and no universal execution DTO is selected. The legacy mission contracts and Storyteller developer consumer were retired by AGF-00.

**Consumers.** Story Play's writer is the production-source consumer: its `attemptWorkflow` runs the turn core as Workflow code, with generation, tools and control as Activities ([DUR-D01](../../../work/designs/open/durable-agent-execution/README.md), ratified 2026-12-06). Models keeps joint agent integration specimens in its tests. Source integration is not funded execution or operational acceptance: activation, paid calls and qualification stay under the gates below and the consumer's own owners. No paid path or new start is authorized here.

### Wave IV E1 selected agent foundation (owner-ratified 2026-12-04)

**Standing.** The owner ratified the [Wave IV convergence record](../../../work/designs/committee/foundation-wave-iv/portfolio-convergence.md) at `94dd32a2a883dfda0a91f658d1cda76fb66f47c6`, after independent [portfolio review 01](../../../work/designs/committee/foundation-wave-iv/portfolio-review-01.md) and per the [acceptance record](../../../work/designs/committee/foundation-wave-iv/OWNER-ACCEPTANCE.md); E1-B and the exact-Run owner clause were accepted the same day after [refocus 01](../../../work/designs/committee/foundation-wave-iv/refocus-01.md). It was constructed by AGF-00 to AGF-06 at source scope ([register](../../../work/changes/open/agent-foundation/README.md)) and amended by Wave V E2, OD-3, A01 and A02 (below). A01 and A02 are selected; their implementation is not started. E1-A and E1-B acceptance remain as recorded in that register.

**Replacement, not coexistence (owner, 2026-12-05).** The harness is application-owned and lightweight: native AI SDK, ordinary TypeScript, native Temporal, Zod and open Agent Skills, with authorization, eligibility and money owned elsewhere. No comprehensive agent framework is the central runtime, and no superseded engine stays beside it.

**Persistent knowledge; disposable working context.** The default is a fresh, bounded context per admitted task: the agent reads authoritative resources through tools, completes the task, and its working context ends. Continuity across tasks comes from persistent domain knowledge, not from carried conversation (A02 below). Capacity is a ceiling, not a utilization target. Repeated exhaustion means the task, retrieval or budget needs fixing before compaction is considered. Terminal results are for the consumer to validate and publish; they need not be conversational.

**A02 (owner-ratified 2026-12-09): no generic previous-turn history.** Agents carries no generic previous-turn conversation history until a real consumer requires it; conversations and compaction stay deferred in the backlog. Each task's context is its authorized initial context (trusted instructions, admitted mission and input) plus the complete active-task context: every accepted step and complete call/result group of the task so far. Knowledge that must outlast a task is persistent domain knowledge that the agent reads through authorized tools.

**Turn.** One deterministic, host-neutral turn function (`@offscreen/agents/turn`, Workflow-safe, importing `ai` for types only) runs over injected ports `generateStep`, `invokeTool`, `now` and `isCancelled`.

- **Steps.** Each step is one logical generation through the Models guarded step (`stepOperation`; native `generateText`, `isStepCount(1)`, `maxRetries: 0`, a schema-only `ToolSet`, no SDK tool execution). It returns a terminal answer, accepted proposals, or a refused/failed/unknown/cancelled observation.
- **Batch admission.** The core preflights the whole proposal batch structurally and reserves its attempts before any effect.
- **Tool execution.** The consumer's tool port validates, authorizes per effect and invokes the trusted binding.
- **Tool input schemas (amendment, owner-ratified 2026-12-05, Wave V E2).** Offscreen-authored local tools use strict input objects without transforms, defaults or coercion. Pinned third-party tool bindings (Mastra Workspace file and skill tools at one exact version) may apply their native deterministic schema defaults. Such a binding refuses unknown keys, records both the raw provider input and the effective validated input, and derives effect identity from the code-owned effect key, the raw-input digest and the pinned tool version. A provider call ID never identifies an effect. The raw input identity, effective validated input, pinned version and intent identity are recorded by the durable consumer with its step or effect record; Agents supplies them.
- **Context.** Context assembly builds native `instructions` plus `ModelMessage[]` purely and commits only complete call/result groups. It admits exactly one provider continuation marker, the empty `openrouter.reasoning_details` on an assistant tool-call part; nonempty reasoning details and any other provider state are refused. Native reasoning continuation is deferred. Models qualifies the same marker on the provider side.

The SDK-owned loop (`ToolLoopAgent`/multi-step `generateText`) is not used for these turns. It would execute tools before batch admission and call the model outside the LLM/Usage policy.

**Tool outcomes and effects across the seam.** The five outcome classes, effect classification, cancellation and terminal-outcome rules are package requirements ([Agents requirements](../../../packages/ai/agents/REQUIREMENTS.md#required-behavior)). The cross-package obligations are:

- A `recoverable` result is owner-proven no effect: validation, `not-available` (covering both absent and undisclosable objects, so a refusal never discloses existence), stale revision or failed precondition. It returns to the model as a native `error-json` tool result, consumes its attempt and is never retried by the runtime.
- Tool calls carry three identities: a semantic tool version, the untrusted provider call ID, and the domain effect key. A no-effect refusal never binds a committed-write slot.
- The domain owner deduplicates by effect key, records effect facts and resolves `unknown` effects. Agents reports them and never resolves them.

**Terminal output (amended, owner-approved 2026-12-05, Wave V OD-3).** A definition selects `text`, `object` or a terminal submission tool `{tool}`. Object answers come from a reserved, tool-free, final structured step in Models' structured mode. A terminal submission tool must be the only call in its batch; a mixed batch is refused before any effect. The turn ends only on that tool's successful owner-confirmed effect, never on the call alone, and nothing is generated afterwards. A recoverable refusal lets the agent correct its submission in the same context and budget. An unknown outcome stops the turn for exact recovery. The reserved final step exposes only the submission tool, within the reserved budget. Built; Story Play uses the tool terminal.

**Tool exposure.** A definition exposes its authorized tool set directly. Scoped group discovery (`select_tool_group_v1`) is retired by owner decision S-1 (2026-12-05) until an actual consumer needs it.

**Composition and skills.**

- **A01 (owner-ratified 2026-12-09).** Durable execution carries the smallest serializable execution definition: instructions, the authorized tools (name, semantic version, read/write kind, model-visible descriptor identity) and the terminal. The consumer composes its tool bindings from trusted code in each process and verifies them against its admitted composition before any tool binds for a durable step, so a changed tool, descriptor, terminal, skill set or policy is refused. That verification must give integrity equal to or stronger than M06 (manifest integrity, [DUR-D01](../../../work/designs/open/durable-agent-execution/README.md)). Agents keeps no generic attachment, contribution, manifest or binding-reconstruction machinery. Bindings narrow and never widen. Node-side tools are exported only through `@offscreen/agents/composition`.
- Skills use the open Agent Skills format. A strict profile check runs once at publication. Discovery, catalog formatting and loading use Mastra's native skill source and tools over an exact immutable skill version. Activation never grants authority, and no scripts run (no sandbox is configured). *(Amended, owner-ratified 2026-12-05, Wave V E2. The replaced text said skills are parsed only from `{path, bytes}` sets through an injected source; it is recoverable at `3904ba3c1`. Qualification STO-E2-Q1 and FND-E2-Q2 are NOT RUN.)*

**Durable architecture (option 4).** The same turn core runs as a Temporal Workflow. Generation, tool, readback, open, observe and close are ordinary Activities that call the same owner functions, with `maximumAttempts: 1` for paid and mutating Activities.

- `@temporalio/vercel-ai-sdk` is not used for agent work; AGF-00 removed it. Its model Activity carries no task, attempt or Usage custody.
- *Owner-accepted 2026-12-04* after [refocus 01](../../../work/designs/committee/foundation-wave-iv/refocus-01.md): the durable executor is the exact Run (`Info.namespace`, `workflowExecution.workflowId`, `workflowExecution.runId`) read from each Activity's own `Info`. There is no continue-as-new, reset or replacement-Run inheritance without a future explicit Usage-owned transfer.
- The durable consumer owns its Workflow, Activities, Worker role, retry policy and deployment. Agents' serialized turn data and port-call order are recorded in that Workflow history. A change that alters either must be declared to consumers, who drain or pin in-flight executions; internal changes that alter neither need no compatibility handling. Story Play pins its Worker deployment and records drain obligations in its README.

**Limits.** The `fixtureTurnLimits` values (4 steps, 2 calls per step, 4 attempts, 1/4/8 KiB) are test fixtures, not architecture. Production values are consumer policy; Story Play's writer policy is in `packages/domain/story-play/src/writing/policy.ts`. Cumulative input tokens (including input retransmitted on every step), cumulative output tokens and the final-step reserve come from one admitted allowance ([AGT E1 §6](../../../work/designs/open/agent-execution/E1-DRAFT.md), [Wave IV convergence](../../../work/designs/committee/foundation-wave-iv/portfolio-convergence.md)). The authoritative owner of that accounting among Agents, Models and Story Play is not yet decided. Usage bounds money; it does not replace these work limits.

**Gates.** C01, H01, H02, LLM-IR-H01/H02/H03, Usage, AUTHZ and ENT gates are unchanged; [inference](inference.md#ai-d01-openrouter-first-e1) owns C01, H01, H02 and the retained strict-consumer and streaming obligations (M01–M07), which apply to Agents' consumers before activation. Deferred capabilities each have an owner and trigger in the [Wave IV backlog](../../../work/designs/backlog/README.md#wave-iv-deferred-agent-capabilities): streaming, parallel/async tools, conversations, compaction, stored skills, delegation, approval, discovery, MCP, code mode, configuration and production durability.

### Retired legacy mission engine (AGF-00)

The legacy Workflow-safe mission engine (`MissionV1`, `executeMission`, `executeTypedMission`, `missionWorkflowId`) and the `storyteller-developer` mission consumer were retired by AGF-00 and are no longer source. Their contracts, histories and review dispositions remain available at the pre-retirement revision [`3f698d4efd53`](https://github.com/DenisSkulovic/offscreen-rpg/tree/3f698d4efd530bcfcc89226cee0827bb6bba979a/packages/ai/agents) ([`docs/technical/platform/agent-core.md` at that revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/3f698d4efd530bcfcc89226cee0827bb6bba979a/docs/technical/platform/agent-core.md)). Historical receipts and evidence stay at their original revisions. The rules below are generally applicable to any agent work and survive the retirement.

- A task ID, Workflow input or model response is not a permission grant. Reject invalid inputs and unknown tools before dispatch; requested tools cannot widen a trusted definition or host allowlist. Validate terminal output; denied, unfinished, failed or over-limit work cannot become success merely because the model produced text.
- Do not carry secrets, SDK instances or resource handles in serialized Workflow data. Propagate Temporal cancellation and preserve native infrastructure failures rather than restarting automatically.
- History retention bounds Workflow identity deduplication; it is not permanent business-effect idempotency. Actual side effects require independent authorization, stable effect identity and recovery. No provider dispatch or canonical game mutation is authorized by this page.

## Review findings and follow-through

Retain the substance of the original AC-M01–M04 review: workspace and release closure need candidate-bound checks after relocations; final text alone is insufficient proof of success; the native plugin downloader must be explicitly refused for these fixtures; normal tests remain offline and credential-free. Do not revive the retired four-app closure or obsolete Change machinery. Explicit native qualification must own its namespace, task queue and resources, use exact Workflow/Run handles (`followRuns: false`), refuse ambient credentials and unauthorized exporters, and discriminate actual scheduled/physical calls. No raw prompts, tool contents or credentials in diagnostics.

## Intentionally limited resolution and future gates

Agents selects no persistent autonomous agent, domain memory system, general delegation or public resume API; decide those contracts with real consumers. A consumer that gives an agent real tool effects owns resource authorization, non-amplification, revocation, effect idempotency and uncertainty handling for them. Before production exposure, establish tenant isolation, egress, retention, capacity and dependency/security assurance. A model never commits authoritative application facts on its own.

## Evidence and limits

Evidence tiers stay distinct:

- **Source integration:** Story Play runs the turn core in source on `main`.
- **Package proof:** this package's unit suite is provider-free, in-process and scripted.
- **Joint specimens:** Models' in-process agent-turn suite and the AGF-06 provider-free durable specimen passed at their recorded revisions ([register](../../../work/changes/open/agent-foundation/README.md)); they do not certify current source.
- **Not established here:** funded execution with a real provider, operational acceptance, hard crash and server failover, exactly-once external effects, and comprehensive dependency/security/license qualification.

The 2026-11-29 native qualification of the retired mission engine (`7da9ad3de205122207d997f3954433717cbd89d6`) is historical evidence for source that no longer exists. Original [contract at the pre-reset revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/0be3a9fa17433dbe4de911ecfe58acd551a69e19/docs/technical/platform/agent-core.md) and the [pre-retirement revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/3f698d4efd530bcfcc89226cee0827bb6bba979a/docs/technical/platform/agent-core.md) are available for historical rationale and exact review dispositions.
