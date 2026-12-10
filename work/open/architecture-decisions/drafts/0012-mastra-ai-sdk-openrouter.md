# 0012 | Agents run on the Vercel AI SDK with Mastra workspace tools, reaching models through OpenRouter

- **Status:** Accepted
- **Date:** 2026-12-10
- **Scope:** Architecture
- **Decided by:** Owner

## Context

The Storyteller writes passages as an agent: a bounded turn of model steps and tool calls that reads and edits working files, loads writing skills and submits a proposal. Each turn runs inside a Temporal workflow, and every model call spends money that Usage admits, permits once and settles. The choice of agent runtime and model access therefore touches durability, spending and tool authority at once, and these three choices were settled together.

The [first technical architecture](https://github.com/DenisSkulovic/offscreen-rpg/blob/fd4b424ac202cf0630e7d1164279fd6c08a40bf7/docs/technical/storyteller-runtime.md) chose OpenRouter as the hosted model gateway behind a narrow adapter. It judged that a self-run LiteLLM proxy would add an operated service with overlapping routing and budget behavior, and that LangGraph JS earned a place only if checkpointed branching proved necessary.

The Agent Core [technology comparison](https://github.com/DenisSkulovic/offscreen-rpg/blob/a26839bfc1985cf477e38b1fcb2247c2a0c37ecc/work/designs/archive/agent-core-monorepo-map/technology-selection/COMPARISON.md) measured the Vercel AI SDK, the OpenAI Agents SDK, Strands, Google ADK, LangChain and LangGraph, Mastra, Deep Agents and a custom loop against hard gates: one execution-progress authority alongside Temporal, spending custody on every physical model call, authorized tool effects and bounded context. The AI SDK was recommended for its simplicity and small footprint. Mastra was held in reserve because its broad stack brings its own resume and workflow machinery.

[AI-D01](https://github.com/DenisSkulovic/offscreen-rpg/blob/8cc16ef741a77c344daaff567a312d7d1e1e509a/work/designs/open/ai-foundation/OPENROUTER-E1.md) made OpenRouter the first and only provider, reached through its maintained AI SDK provider rather than a hand-written REST client. The [agent execution design](https://github.com/DenisSkulovic/offscreen-rpg/blob/7d2a7018a488046b47c1a4fd92e01eaf83f93c83/work/archive/2026-12/other/2026-12-10--agent-foundation/agent-execution/E1-DRAFT.md) and its [convergence record](https://github.com/DenisSkulovic/offscreen-rpg/blob/7d2a7018a488046b47c1a4fd92e01eaf83f93c83/work/archive/2026-12/other/2026-12-10--agent-foundation/reviews/portfolio-convergence.md) then chose an application-owned, lightweight turn loop over native AI SDK types. They did not use the AI SDK's own tool loop, because it runs tools before the whole batch is admitted and calls the model outside the spending policy. Mastra's agent runtime was judged to add processors, retries and storage that can make extra calls.

The [Wave V technology consolidation](https://github.com/DenisSkulovic/offscreen-rpg/blob/5a11570e9747c514f90d6a3970f2d1ecd24b2192/work/designs/committee/domain-wave-v/TECHNOLOGY-CONSOLIDATION.md) then replaced Storyhand's own workspace and skills machinery with Mastra's Workspace file tools and Agent Skills tools, adopted directly as pinned tool bindings. Mastra's Agent, Memory, Workflows and Server were left out.

## Decision drivers

- **Spending custody on every physical send.** Each model call is admitted, permitted once and settled, and an uncertain send is not retried ([durability and recovery](../system/durability-and-recovery.md#required-behavior), [financial integrity](../system/financial-integrity.md#required-behavior)).
- **One durable progress authority.** The same turn runs as Temporal workflow code, and Temporal alone records progress ([Agents required behavior](../../packages/ai/agents/REQUIREMENTS.md#required-behavior)).
- **Admitted, authorized tool effects.** A whole proposal batch is admitted before any effect, and each effect is authorized by its owner ([Agents required behavior](../../packages/ai/agents/REQUIREMENTS.md#required-behavior)).
- **Bounded work.** Steps, calls, attempts and context stay within admitted limits ([Agents bounds](../../packages/ai/agents/REQUIREMENTS.md#bounds)).
- **Model choice without per-provider accounts or an operated gateway.** Operability and cost.
- **Maintainability.** Little application-owned machinery where a maintained library provides the same thing.

## Considered options

**An application-owned turn loop on AI SDK types, Mastra's workspace and skill tools as bindings, OpenRouter through its AI SDK provider.** The loop makes exactly one guarded model call per step, admits each tool batch before any effect, and runs unchanged inside a Temporal workflow, so the spending, durability, authorization and bounds drivers all hold. Mastra supplies maintained file and skill tools without its runtime. OpenRouter gives many models through one account and one adapter. The cost is a turn loop that Storyhand owns and has to keep correct.

**Mastra as the whole agent runtime (Agent, Memory, Workflows).** Most capability out of the box, including model routing to OpenRouter. Its workflows and resume overlap Temporal as progress authority, and its agent loop runs tools and may make additional calls through processors, outside batch admission and the one-use spending permit. Fails the durability, admission and spending drivers without wrapping that would amount to a second runtime.

**The AI SDK's own tool loop.** The least code. It executes tools as the model proposes them, before the whole batch is admitted, and issues further model calls outside the spending policy. Fails the admission and spending drivers.

**Another agent SDK (OpenAI Agents SDK, Strands or LangGraph).** The OpenAI Agents SDK and Strands passed basic native execution in the comparison and stayed reserves, with open questions on version skew and an extra configuration activity. LangGraph's checkpoints duplicate Temporal's durability. None did better than the AI SDK on the drivers, and each adds a framework.

**Storyhand's own workspace and skills tools instead of Mastra's.** Full control of tool behavior. More code to maintain for capabilities a maintained library already covers. Fails the maintainability driver.

**Direct provider SDKs, or a self-run LiteLLM gateway, instead of OpenRouter.** Direct providers mean an account, adapter and billing relationship per provider. LiteLLM means operating a service whose routing and budgets overlap Usage. Both do worse on operability; OpenRouter adds a platform fee and a single external dependency.

## Decision

We will run agent turns in an application-owned loop built on the Vercel AI SDK's model, message and tool interfaces, use Mastra's Workspace file tools and Agent Skills tools as pinned tool bindings, and reach models only through OpenRouter via its AI SDK provider.

Mastra's Agent, Memory, Workflows and Server are not part of this decision, and neither is the AI SDK's own multi-step tool loop.

## Consequences

- Temporal stays the only progress record, and every model call passes through the guarded step that Usage controls.
- Storyhand owns the turn loop and its tests: admission, outcomes, context assembly and limits.
- Changing model or provider is a route choice inside OpenRouter, not new integration code.
- Mastra's tool schemas apply their own defaults, so the bindings record both the raw and the effective input for each effect. Known Mastra tool defects, such as host paths in write results and a stale-write check that is not atomic, have to be contained in the bindings.
- Mastra releases very often, so each upgrade of the pinned version needs the tool behavior rechecked.
- OpenRouter is a single point of failure for story writing and adds a fee on top of model prices. Structured output and tool support vary by underlying provider, so each route has to be checked.
- Streaming, delegation and conversations are not provided by this loop and need their own designs.

## Revisit when

- A required capability, such as streaming, delegation or conversations, would mean rebuilding in the owned loop what a framework provides within the spending and authorization gates.
- The pinned Mastra version can no longer be upgraded without changing tool behavior that the bindings rely on.
- OpenRouter's fees, availability, or data-policy controls stop meeting the cost or privacy requirements, or a direct provider account becomes required.

## Realized in

- [Agents selected boundary](https://github.com/DenisSkulovic/offscreen-rpg/blob/95ee240012257ed3c21e5df664e62678a5029407/docs/system/platform/agent-core.md#selected-boundary)
- [Agents required behavior](../../packages/ai/agents/REQUIREMENTS.md#required-behavior)
- [AI-D01 OpenRouter-first E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/95ee240012257ed3c21e5df664e62678a5029407/docs/system/platform/inference.md#ai-d01-openrouter-first-e1)
- [Building blocks](../architecture/building-blocks.md)
- [Context](../architecture/context.md)
- [Continuing a story](../architecture/runtime/continuing-a-story.md)
- [Cost control](../architecture/concepts/cost-control.md)
