# Agents requirements

The requirement set of `@offscreen/agents`, in the [requirement-set shape](../../../.agents/rules/documentation.md#requirement-sets). It states what must hold, not how the code does it. Selected architecture and cross-package policy live in the [Agents technical contract](../../../docs/system/platform/agent-core.md); the source map, realization and known gaps live in the [package README](README.md); proof lives in tests and evidence.

## Purpose

Execute one admitted agent task: alternate guarded model generation steps with authorized tool calls, inside trusted limits, and return a truthful terminal outcome. The consumer is a domain package that owns authorization, persistence, recovery and publication; Usage owns money. Today the production consumer is Story Play's writer; Models holds joint integration specimens in its tests.

## Required behavior

**Task execution.**

- Given a trusted definition (instructions, authorized tools, terminal kind), an admitted task (identities, inputs, limits) and host ports (generate one step, invoke one tool, read the clock, observe cancellation), the turn alternates generation steps and tool batches until it reaches a terminal outcome.
- A malformed definition, admission or limit set is refused before any port is called.
- Each step makes exactly one generation request through the generation port. Agents never calls a provider, never retries a step and never lets an SDK-owned loop execute tools.
- The same turn function runs in-process and inside a durable Workflow.

**Capability selection and non-amplification.**

- The model is offered exactly the definition's authorized tools for the current step, after narrowing. Nothing the model writes, and no admitted input or tool result, can add a tool, widen an allowlist, raise a limit or change the terminal.
- Assembling a definition's tool set refuses a duplicate tool name and any narrowing list that names an unknown tool. Narrowing only removes tools.

**Proposal admission and tool input validation.** These are two separate checks with different consequences.

- **Structural whole-batch admission** happens before any call in the batch runs. A batch that is empty, has more calls than allowed, would exceed the remaining tool attempts, names a tool not offered in this step, repeats a call ID already seen in the task, or has a malformed or oversized call is refused whole: no call in it runs and the task ends as an invalid proposal or a limit.
- **Per-call schema validation** happens at invocation, against the tool's declared input schema and size bound, before its operation runs. Invalid input is a `recoverable` no-effect result returned to the model; the task continues.

**Working context.**

- The model receives native instructions and messages built only from the task's authorized initial context (trusted instructions, admitted mission and input) and its complete active-task context: every accepted step and complete call/result group of the task so far. Nothing accepted in the task is silently dropped from later steps.
- Malformed or over-limit context is refused, never truncated or silently sanitized.
- Only complete call/result groups enter the context. A result never appears without its call, nor a call without its result.
- Provider continuation state is carried only where the selected routes are qualified for it; any other provider state is refused, not dropped. The admitted state is selected policy in the technical contract.
  - **Policy:** exactly one continuation marker is admitted, the empty `openrouter.reasoning_details` on an assistant tool-call part. Nonempty reasoning details and any other provider state are refused. Native reasoning continuation is not offered.
- Knowledge that must outlast the task is read through authorized tools from persistent domain knowledge, never carried as previous-task conversation.

**Tool invocation and effect classification.**

- Each invocation ends in exactly one class: `ok`, `recoverable` (known no effect), `denied` (the owner refused authority, with effect `none` or `applied`), `failed` (with effect `none` or `applied`), `cancelled` (with its known effect), or `unknown` (possibly applied, with a recovery reference).
- A `recoverable` result returns to the model as a tool error and consumes its attempt; the runtime never retries the call. `ok` and `recoverable` continue the task; `denied`, `failed`, `cancelled` and `unknown` end it.
- A write is classified as having no effect only on the owning operation's positive fact. A write that returns or throws without one is `unknown`. A read has no effect by nature.
- The effect is fixed before the output is projected for the model. A projection failure never rewrites it.
- Only the owner's authorization refusal is classified `denied`. An unrecognized error, including a third-party permission error, is never reported as an authority refusal or as a known no-effect.
- A third-party tool that swallows a provider failure must not report the remainder as a complete success.

**Third-party tool custody.** Offscreen-authored tools use strict input objects without transforms, defaults or coercion. A pinned third-party tool may apply its native deterministic schema defaults, and then:

- it refuses unknown input keys;
- for every invocation that passed pre-validation, the raw input identity, the effective validated input, the pinned tool version and the intent identity are recorded at the durable consumer boundary, with the step or effect record. Agents supplies them to the consumer; returning them in an invocation result is not by itself the record.
- the effect identity derives from the code-owned effect key, the raw input and the pinned version, never from the provider's call ID.

**Effect identity, idempotency cooperation and uncertainty.**

- Every tool call carries three distinct identities: the tool's semantic version, the provider's call ID (untrusted) and the domain effect key.
- Every reserved tool call has a stable effect key derived from the turn identity and the call's ordinal in the task, never from the provider's call ID. The key is passed to the operation so the owner can deduplicate.
- Effect keys and step IDs are a consumer-relied, persisted format: `<turnId>:e<ordinal>` and `<turnId>:s<step>`. Story Play persists both and parses the ordinal back out of the effect key.
- An `unknown` tool outcome stops generation, keeps its recovery reference and prevents a `completed` outcome. Agents does not resolve it.
- The outcome lists every reserved effect key that never reached the tool port, so the consumer can prove those calls never ran.

**Terminal outcomes.**

- A definition selects one terminal kind; all three are selected capabilities. **Text:** a non-empty text answer. **Object:** a structured answer from the reserved, tool-free final step. **Tool:** a successful (`ok`) result of the definition's one named write tool, called alone in its batch, after which nothing more is generated.
- Outside the final phase, a text answer under an object or tool terminal does not end the task; it moves the task to its final phase.
- Under a tool terminal, a batch that mixes the submission tool with other calls is refused before any effect. The turn ends only on the owner-confirmed effect of the submission, never on the call alone. A `recoverable` refusal of the submission lets the agent correct it in the same context and budget; an `unknown` outcome stops the turn for exact recovery. The reserved final step offers only the submission tool, within the reserved budget.
- The outcome is closed: one status and one code from a fixed set, plus the known and unresolved effects.
- **Completion requires a settled lifecycle:** an accepted terminal, no unresolved effect and no in-flight operation whose cleanup is unconfirmed. This holds whatever codes the outcome set uses.
- The outcome distinguishes, by status or code: success; invalid admission; an invalid model proposal or answer; refusal of authority by a tool owner; a limit reached; context incompatibility (for example refused provider state); generation or infrastructure failure; cancellation; and an uncertain effect. One status may group several of these, but the code must say which; a status of `denied` does not by itself mean an authority refusal.
- The first stop is final. Later text, later results or a later cancellation never overwrite it, and model text never turns a refused, failed or over-limit task into success.
- A port that throws is reported as a generation failure or, for a tool, as an uncertain effect; never as success or a known no-effect.

**Cancellation.**

- Nothing new starts after cancellation is observed. Cancellation and the deadline are checked before every step, before every tool call and before an answer is accepted.
- An in-flight tool call resolves to `cancelled` with its known effect, or to `unknown`. Known and unresolved effects are always kept in the outcome.

**Durable-host compatibility.**

- The turn is deterministic: its behavior depends only on its inputs and port results. It uses no wall clock, randomness, I/O or Node-only runtime, so it can run as Workflow code.
- Everything that crosses a port or the turn boundary is plain JSON data with no secrets, closures, SDK instances or resource handles.
- Tool bindings are process-local, rebuilt from trusted code in each process and never serialized.
- Serialized turn data and the order of port calls are recorded in a durable consumer's history. A change that alters serialized data or the replayed port-call sequence is incompatible with executions in flight and must be declared to consumers, who drain or pin as they own. Internal changes that alter neither need no compatibility handling.

**Composition and versioned references.**

- The execution definition carried into durable execution is the smallest serializable record of the task's instructions, its authorized tools (name, semantic version, read/write kind, model-visible descriptor identity) and its terminal.
- Before any tool binds for a durable step, the bindings composed from trusted code are verified against the admitted composition, so a changed tool, descriptor, terminal, skill set or policy is refused. The consumer owns this verification, and it must give integrity equal to or stronger than M06 ([A01](../../../docs/system/platform/agent-core.md#wave-iv-e1-selected-agent-foundation-owner-ratified-2026-12-04)).
- Node-side tool bindings are exported only through the package's composition entry; the turn entry carries no Node-only code.
- Skills are read through tools over an immutable, pinned skill set. Activating a skill grants no authority, and no skill script runs.

## Invariants

- No model output, tool result or admitted input grants authority or raises a limit.
- An uncertain effect is never reported as no effect, and a known applied effect is never dropped from the outcome.
- A refusal before an operation starts means nothing ran.
- The first terminal stop is never overwritten.
- Unknown actual resource usage is never counted as zero.
- The turn stays deterministic and Workflow-safe.

## Bounds

All limits come from trusted admission, never from the model. Admitted values that are non-integer, negative, missing or unrecognized are refused, not clamped. Definition ceilings can lower an admitted limit, never raise it.

- **Limit:** steps per task, including the reserved final step.
- **Limit:** tool attempts per task, reserved for a whole batch before any call runs and never refunded.
- **Limit:** calls per step.
- **Limit:** serialized input bytes per call, and per-tool input bytes.
- **Limit:** serialized output bytes per result, and cumulative result bytes per task.
- **Limit:** cumulative input tokens per task, counting the input retransmitted on every step.
- **Limit:** cumulative output tokens per task, including reasoning output.
- **Limit:** the task deadline.
- **Limit:** final generation capacity (output tokens and time) is reserved from the same admitted allowance. Exploration is admitted only against the unreserved remainder, including the worst-case input the next steps will retransmit; the final step must still fit the remaining input allowance.
- **Limit:** context size (instructions, mission and input, the whole step request, message and part counts, JSON depth and node count), definition size and counts, and for a tool terminal 1 to 3 reserved submission attempts.

Financial caps do not substitute for these limits: Usage bounds money; these bound work.

> **Needs clarification.** The authoritative owner of cumulative token accounting (Agents from step observations, Models, or Story Play's step records) and its simplest realization are to be decided jointly with Models and Story Play. The present code does not enforce the cumulative token limits ([README](README.md#realization-and-known-gaps)).

Configured values belong to consumers and to the technical contract's selected policy. Story Play's writer policy is in `packages/domain/story-play/src/writing/policy.ts`. The package's test fixture limits are not production policy.

## Not required

- Provider calls, retries, routing, structured-output wire, quotes and provider continuation qualification on the wire: [Models](../models/README.md).
- Opening, funding, settling and recovering spend: [Usage](../../commerce/usage/README.md). Agents' accounting is not a spend bound.
- Authorizing the player or story, persisting steps, effects and custody, resolving `unknown` effects, sealing and publishing: the consumer ([Story Play](../../domain/story-play/README.md)).
- Workflow and Activity definitions, retry policy, Worker roles, deployment pinning and history size budgets: the durable consumer and the [Worker](../../../apps/worker/README.md).
- Effect deduplication: the owning operation, using the effect key.
- Story fiction, prompts and tool semantics: the domain.
- Telemetry: Agents emits none; consumers trace port calls.
- Generic previous-turn conversation history ([A02](../../../docs/system/platform/agent-core.md#wave-iv-e1-selected-agent-foundation-owner-ratified-2026-12-04)): not provided until a real consumer requires it.
- Generic attachment, contribution and manifest reconstruction machinery (A01): composition verification belongs to the consumer.
- Streaming, parallel or asynchronous tools, conversations, compaction, delegation, approval, tool discovery, MCP and code mode: deferred with owners and triggers in the [Wave IV backlog](../../../work/backlog/README.md). They are deferred, not withdrawn.
