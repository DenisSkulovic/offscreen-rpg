# Agents requirements

The requirement set of `@offscreen/agents`, in the [requirement-set shape](../../../.agents/rules/documentation.md#requirement-sets). It states what must hold, not how the current code does it. Accepted architecture and cross-package policy live in the [Agents technical contract](../../../docs/technical/platform/agent-core.md); the source map, realization and known gaps live in the [package README](README.md); proof lives in tests and evidence.

**Standing.** Requirements-first consolidation candidate, prepared 2026-12-09 from `main` `19de59dea` for coordinator review. Statements restate accepted intent (Wave IV E1, Wave V E2 amendments, DUR-D01) and the needs of actual consumers. Statements marked **Needs clarification** are unresolved; the behavior they describe stays until its owner settles it.

## Purpose

Execute one admitted agent task: alternate guarded model generation steps with authorized tool calls, inside trusted limits, and return a truthful terminal outcome. The consumer is a domain package that owns authorization, money, persistence, recovery and publication. Today the production consumer is Story Play's writer; Models holds joint integration specimens in its tests.

## Required behavior

**Task execution.**

- Given a trusted definition (instructions, authorized tools, terminal kind), an admitted task (identities, inputs, limits) and host ports (generate one step, invoke one tool, read the clock, observe cancellation), the turn alternates generation steps and tool batches until it reaches a terminal outcome.
- A malformed definition, admission or limit set is refused as `invalid-admission` before any port is called.
- Each step makes exactly one generation request through the generation port. Agents never calls a provider, never retries a step and never lets an SDK-owned loop execute tools.
- The same turn function runs in-process and as Temporal Workflow code.

**Capability selection and non-amplification.**

- The model is offered exactly the definition's authorized tools for the current step, after narrowing. Nothing the model writes, and no admitted input or tool result, can add a tool, widen an allowlist, raise a limit or change the terminal.
- Composition from contributed tools refuses a duplicate tool name and an allowlist that names an unknown tool. Allowlists only narrow.
- Every proposed call is checked against the current step's exposure before any call in its batch runs. A batch with an unexposed, malformed, oversized or duplicate call, or more calls than allowed, is refused whole with no tool invoked.

**Working context.**

- The model receives native instructions and messages built only from trusted instructions, the admitted mission and input, and accepted messages of this task.
- Malformed or over-limit context is refused, never truncated or silently sanitized.
- Only complete call/result groups enter the context. A result never appears without its call, nor a call without its result.
- Provider continuation state is carried only where the supported routes are qualified for it; any other provider state is refused, not dropped. Policy: exactly the empty OpenRouter `reasoning_details` marker is admitted.
- Caller-supplied prior turns are optional. When supplied, each must be complete and produced under the task's current disclosure scope, or the context is refused.

> **Needs clarification.** Prior-turn history is accepted architecture ("caller-owned continuity is optional") but has no consumer: Story Play and the delegation specimens pass none, and conversations and compaction are deferred in the Wave IV backlog. Keep it, or retire it until a consumer needs it, is an owner decision.

**Tool input, invocation and effect classification.**

- A tool's input is checked against its declared schema and size bound before the operation runs. Invalid input is a `recoverable` no-effect result returned to the model.
- Each invocation ends in exactly one class: `ok`, `recoverable` (known no effect), `denied` or `failed` (each with effect `none` or `applied`), `cancelled` (with its known effect), or `unknown` (possibly applied, with a recovery reference).
- A `recoverable` result returns to the model as a tool error and consumes its attempt; the runtime never retries the call. `ok` and `recoverable` continue the task; `denied`, `failed`, `cancelled` and `unknown` end it.
- A write is classified as having no effect only on the owning operation's positive fact. A write that returns or throws without one is `unknown`. A read has no effect by nature.
- The effect is fixed before the output is projected for the model. A projection failure never rewrites it.
- `denied` means the owner refused authority. An unrecognized error, including a third-party permission error, is never reported as `denied` or as a known no-effect.
- Offscreen-authored tools use strict input objects without transforms, defaults or coercion. A pinned third-party binding (Mastra Workspace file and skill tools at one exact version) may apply its native schema defaults; it refuses unknown keys and exposes the raw input digest, the effective input and the pinned version.
- A third-party tool that swallows a provider failure must not report the remainder as a complete success: a denied or busy read surfaces as `denied` or `recoverable`.

**Effect identity, idempotency cooperation and uncertainty.**

- Every reserved tool call has a stable effect key derived from the turn identity and the call's ordinal in the task, never from the provider's call ID. The key is passed to the operation so the owner can deduplicate.
- Effect keys and step IDs are a consumer-relied format: `<turnId>:e<ordinal>` and `<turnId>:s<step>`. Story Play persists both and parses the ordinal back out of the effect key.
- A call ID repeated within a task is refused before any effect.
- An `unknown` tool outcome stops generation, keeps its recovery reference and prevents a `completed` outcome. Agents does not resolve it.
- The outcome lists every reserved effect key that never reached the tool port, so the consumer can prove those calls never ran.

**Terminal outcomes.**

- A definition selects one terminal kind. **Text:** a non-empty text answer. **Object:** a structured answer from the reserved, tool-free final step. **Tool:** a successful (`ok`) result of the definition's one named write tool, called alone in its batch, after which nothing more is generated.
- The outcome is closed: status `completed`, `limit-reached`, `denied`, `failed` or `cancelled`, with one code from a fixed set. `completed` requires an accepted terminal and no unresolved effect.
- The first stop is final. Later text, later results or a later cancellation never overwrite it, and model text never turns a denied, failed or over-limit task into success.
- Outside the final phase, a text answer under an object or tool terminal does not end the task; it moves the task to its final phase.
- A port that throws is mapped to `failed` (generation) or `unknown` (tool), never to success or a known no-effect.

> **Needs clarification.** The text and object terminals have no production consumer; Models tests exercise both. Product intent names an optional bounded research assistant that returns evidence handles or a draft proposal ([library and workbench](../../../docs/product/storyteller/library-and-workbench.md)), which is a protected future use of a structured terminal. Whether the text terminal is also intended is an owner question.

**Cancellation.**

- Nothing new starts after cancellation is observed. Cancellation and the deadline are checked before every step, before every tool call and before an answer is accepted.
- An in-flight tool call resolves to `cancelled` with its known effect, or to `unknown`. Known and unresolved effects are always kept in the outcome.

**Durable-host compatibility.**

- `./turn` is deterministic: its behavior depends only on its inputs and port results. It uses no wall clock, randomness, I/O, Node built-ins or runtime dependency other than Workflow-safe code, and imports `ai` for types only.
- Everything that crosses a port or the turn boundary (definition with manifest, step request, step observation, tool outcome, turn outcome) is plain JSON data with no secrets, closures, SDK instances or resource handles.
- Tool bindings are process-local, rebuilt from code in each process and never serialized.
- These types and the order of port calls are recorded in a durable consumer's Workflow history. A change to either is incompatible with executions already in flight; it must be declared to consumers, who drain or pin as they own.

**Composition and versioned references.**

- Composition produces a serializable record of the definition, its tools (name, semantic version, read/write kind, descriptor digest) and its terminal, deterministic for the same inputs, plus the process-local bindings for exactly the admitted tools.
- Skills are read through tools over an immutable, pinned skill set the consumer supplies. Activating a skill grants no authority, and no skill script runs.

> **Needs clarification.** The manifest also carries attachments, skill references, a model-policy reference, per-tool descriptor bytes and limit ceilings, and `resolveBindings` re-verifies a carried manifest against a fresh assembly. Story Play uses none of these: it fixes the definition as its own single attachment, passes skills through the Mastra workspace instead of the manifest, and binds composition integrity with its own digest at admission (DUR-D01 M06, `writing/composition-digest.ts`). Only Models test specimens call `resolveBindings`. Which of these the architecture still requires is a coordinator and owner decision.

## Invariants

- No model output, tool result or admitted input grants authority or raises a limit.
- An uncertain effect is never reported as no effect, and a known applied effect is never dropped from the outcome.
- A refusal before an operation starts means nothing ran.
- The first terminal stop is never overwritten.
- `./turn` stays Workflow-safe and deterministic.

## Bounds

All limits come from trusted admission, never from the model. Admitted values that are non-integer, negative, missing or unrecognized are refused, not clamped. Definition ceilings can lower an admitted limit, never raise it.

- **Limit:** steps per task, including the reserved final step.
- **Limit:** tool attempts per task, reserved for a whole batch before any call runs and never refunded.
- **Limit:** calls per step.
- **Limit:** serialized input bytes per call, and per-tool input bytes set by the binding.
- **Limit:** serialized output bytes per result, and cumulative result bytes per task.
- **Limit:** the task deadline, with a final time reserve inside which only the final step is offered.
- **Limit:** context size: instructions, mission and input, history, the whole step request, message and part counts, JSON depth and node count. Policy: `CONTEXT_CAPS`; a definition may only lower them.
- **Limit:** for a tool terminal, 1 to 3 submission attempts reserved for the final phase (policy).
- **Limit:** manifest size and counts (policy: `MANIFEST_CAPS`).
- **Allowance, not a limit:** each step request carries an output-token allowance and a remaining input-token figure for the generation port.

> **Needs clarification.** `maxCumulativeInputTokens` and `maxCumulativeOutputTokens` read as cumulative limits, but Agents passes the same figures on every step and never subtracts usage. Story Play uses only the per-step output allowance and the deadline; spend is bounded by Usage's cap and Story Play's dispatch bound. Either Agents enforces cumulative tokens from step observations, or the settings become a per-step allowance and cumulative bounds are named as Models and Usage obligations.

Configured values belong to consumers. Story Play's writer policy is in `packages/domain/story-play/src/writing/policy.ts`. `fixtureTurnLimits` is a test fixture, not production policy.

## Not required

- Provider calls, retries, routing, structured-output wire, quotes and provider continuation qualification on the wire: [Models](../models/README.md).
- Opening, funding, settling and recovering spend: [Usage](../../commerce/usage/README.md). Agents' attempt accounting is not a spend bound.
- Authorizing the player or story, persisting steps and effects, resolving `unknown` effects, sealing and publishing: the consumer ([Story Play](../../domain/story-play/README.md)).
- Workflow and Activity definitions, retry policy, Worker roles, deployment pinning and history size budgets: the durable consumer and the [Worker](../../../apps/worker/README.md).
- Effect deduplication: the owning operation, using the effect key.
- Story fiction, prompts and tool semantics: the domain.
- Telemetry: Agents emits none; consumers trace port calls.
- Streaming, parallel or asynchronous tools, conversations, compaction, delegation, approval, tool discovery, MCP and code mode: deferred with owners and triggers in the [Wave IV backlog](../../../work/designs/backlog/README.md#wave-iv-deferred-agent-capabilities). They are deferred, not withdrawn.
