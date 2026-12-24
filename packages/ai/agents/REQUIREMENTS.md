# Agents requirements

Component requirements of `@offscreen/agents`, ID prefix `AGT`. **Owns:** running one admitted agent task to a closed outcome (the step loop, tool-call admission, the task's work limits including cumulative token accounting, terminal acceptance), the task's model context, composing code-owned tools into a serializable execution definition, and classifying a tool invocation's effect. **Does not own:** provider calls ([Models](../models/README.md)), money ([Usage](../../commerce/usage/README.md)), authorization, persistence and recovery of steps and effects ([Story Play](../../domain/story-play/README.md)), or Workflow definitions. The package's files are [specified below](#files); development notes and known gaps are in the [README](README.md).

## Purpose

Let a domain package give a model a bounded task: alternate model steps with calls to tools the domain authorized, inside limits the domain admitted, and get back a truthful outcome, in-process or as durable Workflow code ([the agent turn is workflow code](../../../docs/architecture/concepts/durable-execution.md)). Consumer: Story Play's writer, which runs the turn inside its attempt Workflow and binds its tools through the composition entry.

## Required behavior

**Admission.** Constrained by [model tools and agent execution](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution). The interface specification is the types exported by [`src/turn/index.ts`](src/turn/index.ts).

- **AGT-1** A turn service made by `createTurnService(ports)` runs one turn with `takeTurn(definition, admitted)`. It takes a trusted definition (instructions, tool descriptors, terminal, ceilings), an admitted task (turn id, input, limits) and host ports (generate one step, invoke one tool, read the clock, observe cancellation), and resolves to an outcome. It does not throw for anything a port or the model does.
- **AGT-2** If the definition fails validation (AGT-42), the turn id or input is missing or empty, or a limit is missing, extra, not a safe integer, negative, or zero where it must be positive, the turn ends with `invalid-admission` and no port is called. Limits are refused, never clamped.
- **AGT-3** The definition's ceilings lower the admitted step and tool-attempt limits, never raise them. If the lowered limits leave no step, an output allowance no larger than the final reserve, or, under a tool terminal, fewer steps or attempts than the reserved submissions plus one, the turn ends with `invalid-admission` and no port is called.
- **AGT-4** If the initial context is over a context cap, the turn ends with `context-limit` and no port is called.

**Steps.**

- **AGT-5** Each step makes exactly one generation request through the port. The turn never retries a step and never calls a provider.
- **AGT-6** A step request carries the step id, the instructions, the context messages (AGT-21), the names of the tools offered in this step, whether the step is final, the terminal, the deadline, and the input and output token allowances of AGT-36.
- **AGT-7** If the port reports the step failed, the turn ends with `generation-failed`; unresolved, with `generation-unresolved`; refused for a limit (`generation-limit`, `capacity-limit` or `context-limit`), with that code; refused otherwise, with `generation-failed`; cancelled, with `cancelled`. If the port throws, the turn ends with `generation-failed`.

**Capabilities offered to the model.** Constrained by [model tools and agent execution](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution).

- **AGT-8** An ordinary step offers exactly the definition's tools. A final step offers none, or under a tool terminal only the submission tool.
- **AGT-9** If a step proposes a call to a tool not offered in that step, the turn ends with `invalid-proposal` and no call of the batch runs.

**Proposal batches.** A batch is admitted whole or not at all, before any call in it runs.

- **AGT-10** If a batch is empty, or has a call with a missing, empty or over-long call id, a non-string tool name, or an input that is not JSON or is over the per-call input limit, the turn ends with `invalid-proposal` and no call of the batch runs.
- **AGT-82** A batch with more calls than the per-step limit, otherwise admissible, runs none of them: each gets a recoverable result `too-many-calls` whose detail names the limit and the count, no tool attempt is reserved, and the turn continues.
- **AGT-11** If a call id repeats one already proposed in the task or in the same batch, the turn ends with `duplicate-conflict` and no call of the batch runs.
- **AGT-12** If the batch would take the task past its tool-attempt limit (under a tool terminal, outside the final phase: past the limit less the reserved submissions), none of its calls runs: each gets a recoverable result `tool-limit` whose detail names how many calls are left and how many were proposed, no attempt is reserved, and the turn continues, so the reserved submissions stay available.
- **AGT-13** An admitted batch reserves one attempt per call before its first call runs. Reserved attempts are never refunded.

**Tool calls.**

- **AGT-14** The calls of an admitted batch run one at a time, in proposal order, except that a submission runs last (AGT-29). Each invocation carries its ordinal, its effect key (AGT-44), the tool name, the provider's call id and the input.
- **AGT-15** `ok` and `recoverable` outcomes continue the task. When every call of the batch has one, the step's response and one tool message with a result per call, in proposal order, join the context: `ok` as a JSON result and `recoverable` as an error result holding its code and detail. The turn never retries a call itself. For a code Agents itself gives (input checks, unknown tool, workspace operations), the error result also holds a sentence saying what to do: no result reaches the model as a bare code.
- **AGT-16** A `denied` outcome ends the turn with `effect-denied`, `failed` with `effect-failed`, `cancelled` with `cancelled` and `unknown` with `unknown-effect`. No later call of the batch runs.
- **AGT-17** If an `ok` output is not JSON, is over the per-result limit, or takes the task's result bytes over the cumulative limit, the turn ends with `effect-failed`.
- **AGT-18** If the tool port throws, the call's outcome is `unknown` with recovery reference `recover:<effectKey>`.
- **AGT-19** The outcome lists, in order, the effect key of every call that was reserved but never passed to the tool port.
- **AGT-20** The outcome lists the effect key of every call known to have applied an effect (a write tool's `ok`, or any outcome reporting effect `applied`), and the recovery reference of every `unknown` outcome.

**Model context.** Constrained by [trust boundaries](../../../docs/system/security-boundaries.md#trust-boundaries): model output is untrusted and validated at runtime.

- **AGT-21** Every step's context is the trusted instructions, then one user message holding the input as written, with no wrapper or escaping, then every response and tool message the task has accepted, in order. Nothing accepted is dropped, summarized or truncated.
- **AGT-22** A step's response messages are accepted only if they are assistant messages of text and tool-call parts whose tool calls are exactly the step's proposals, in order, with JSON inputs and well-formed text. If not, the turn ends with `context-incompatible`.
- **AGT-23** The only provider state a response may carry is the empty OpenRouter reasoning-details marker on a tool-call part, which is carried into later steps unchanged. Any other provider state ends the turn with `context-incompatible`; it is never dropped silently.
- **AGT-24** If accepting a step's messages takes the context over a context cap, the turn ends with `context-limit`.
- **AGT-25** `assembleModelContext` returns the initial context for given instructions and input under given caps, or names the refusal. Story Play uses it to check a writer's context at admission.

**Terminals.** The definition selects one.

- **AGT-26** Under the text terminal, an answer with non-empty text completes the turn with `ok` and the text.
- **AGT-27** Under the object terminal, an object answer in the final step completes the turn with `ok` and the object. A text answer in an earlier step joins the context and makes the next step final.
- **AGT-28** Under a tool terminal, an `ok` outcome of the submission tool completes the turn with `ok` and the tool's output; nothing more is generated or called. A text answer outside the final phase joins the context and makes the next step final, except under AGT-81.
- **AGT-81** Under a tool terminal the admitted limit `textReminders` (none when absent) lets that many text answers outside the final phase each be followed by a user message saying that every reply must call a tool and naming the submission tool; the next step is then an ordinary one, within the same limits.
- **AGT-29** Under a tool terminal, a batch may call the submission tool beside other calls. The other calls run first, in proposal order, wherever the submission stands among them; the submission runs last, after their effects, and only if each of them gave `ok`. Otherwise it is not invoked and gets the `recoverable` result `submission-not-run`, whose detail names the calls that did not succeed. A batch with more than one submission invokes none of them: each gets `several-submissions`, saying to send one, and the other calls still run. Results join the context in proposal order, and each call keeps the ordinal and effect key of its place in the proposal.
- **AGT-80** Each call the turn refuses without invoking it (AGT-12, AGT-29, AGT-82) is told to the consumer's optional `callRefused` port with its ordinal, tool name and code; under AGT-12 and AGT-82, which reserve no attempt, the ordinal is the one the call would have had. The port changes nothing: a throw from it is ignored.
- **AGT-30** Any other answer (empty text, text in the final step of an object or tool terminal, an object outside the final step of the object terminal, both text and object, or neither) ends the turn with `invalid-answer`. A proposal in the final step of a text or object terminal ends it with `invalid-proposal`.
- **AGT-31** A step is final when it is the last step the limits allow, the task's ordinary tool attempts are spent, the time left is within the final time reserve, or the ordinary token allowances are spent (AGT-36). Its instructions end with an instruction to finish from the known work. Under a tool terminal the final phase has one step per reserved submission attempt (1 to 3); if it ends without an accepted submission, the turn ends with `step-limit`.

**Stopping.**

- **AGT-32** Cancellation and the deadline are checked before every step, before every call and before an answer is accepted. Once either is observed, nothing new starts and the turn ends with `cancelled` or `deadline`.
- **AGT-33** If the step limit is reached without an accepted terminal, the turn ends with `step-limit`.
- **AGT-34** The first stop is final: later text, results or cancellation never change the outcome's code.
- **AGT-35** A turn with an `unknown` outcome never completes with `ok`.

**Token accounting.** Constrained by [one admitted work allowance](../../../docs/system/financial-integrity.md#bounds).

- **AGT-36** The turn sums the input and output tokens each step reports. Each request offers the remaining input allowance; as output it offers the remaining output allowance less the final reserve, or in a final step the whole remaining output allowance. An ordinary step is offered only while it has output allowance left and the remaining input allowance is at least twice the latest step's input; otherwise the step is final.
- **AGT-37** A count a step does not report is counted as everything that step was offered, never as zero.
- **AGT-38** When no input allowance remains, or a final step would have no output allowance, no further step is sent and the turn ends with `generation-limit`.

**Execution definition and composition.** The interface specification is the types exported by [`src/composition/index.ts`](src/composition/index.ts).

- **AGT-39** `composeAgent` turns code-owned tool bindings with their versions, a terminal, ceilings and an optional allowlist into an execution definition and process-local bindings. The definition lists the tools in declared order and is plain JSON; the same input always gives an identical definition.
- **AGT-40** Each tool descriptor carries the tool's name, version, kind (read or write), the byte size of what the model sees (name, description, input JSON Schema), and a SHA-256 digest of the version, the kind and what the model sees. Changing any of them changes the digest. Story Play binds these digests into its admitted composition.
- **AGT-41** If two bindings share a name, composition fails with `tool-collision`; if the allowlist names a tool not bound, with `allowlist-unknown-tool`; if the resulting definition is invalid, with the validation's code. The allowlist only removes tools.
- **AGT-42** Execution definition validation accepts only plain data in the documented shape and refuses: a tool name outside `[a-z][a-z0-9_]{0,63}` or equal to `constructor` or `prototype`, a malformed version or digest, duplicate names, a ceiling outside its range, a tool terminal that is not one of the definition's own write tools, or a definition over the definition caps.
- **AGT-43** The bindings give the model's native tool definitions, without anything executable, for exactly the requested tool names, and throw for a name not composed. Invoking a name not composed returns `recoverable` `unknown-tool` and runs nothing.

**Formats consumers persist.** Story Play stores these in its step and effect records and as an attempt's `failure_code`.

- **AGT-44** Step `n` of a turn (from 1) has id `<turnId>:s<n>`. The call with ordinal `n` (from 0, counted across the task in proposal order) has effect key `<turnId>:e<n>`.
- **AGT-45** The outcome's code is one of a closed set, each documented with its meaning at `TurnCode` in [`src/turn/outcome.types.ts`](src/turn/outcome.types.ts). A code is never renamed or given another meaning; a new meaning gets a new code. (inspection)

**Outcome.**

- **AGT-46** The outcome holds the code; the accepted text, object or submission output, only with `ok`; the effect lists of AGT-19 and AGT-20; and the usage: steps sent, tool attempts reserved, input and output tokens counted.

**Local tool binding.** For tools whose operation the domain writes.

- **AGT-47** `bindLocalTool` refuses at construction a name outside the tool name rule of AGT-42 and an input schema that is not a strict object.
- **AGT-48** Before the operation runs: an aborted signal gives `cancelled` with effect `none`; an input that is not JSON, has a `__proto__`, `constructor`, `prototype` or symbol key, or is over the binding's input limit gives `recoverable` `invalid-input` or `input-too-large`; an input the schema rejects gives `recoverable` `invalid-input` naming the failing paths. In each case the operation does not run.
- **AGT-49** The operation receives the validated input, the call's abort signal, an effect observer and the call's effect key. A write operation reports its effect through the observer: known no effect, known applied with a receipt reference, or unresolved with an optional recovery reference.
- **AGT-50** A reported applied effect is never replaced by a later report, and an unresolved one is never replaced by known no effect.
- **AGT-51** The effect of a read is `none` unless reported otherwise. The effect of a write is known only from a report; a write that returns or throws without one is `unknown`, never `ok` or no effect.
- **AGT-52** A returned value becomes `ok` only when the effect is known and the value passes the output schema and output limit. Otherwise the outcome is `failed` `projection-failed` with the known effect, or `unknown` when the effect is not known. The effect is fixed before the output is checked.
- **AGT-53** A thrown `LocalToolRefusal` becomes its kind (`recoverable`, `denied` or `failed`) with its code only when the effect is known `none`; after an applied effect it becomes `failed` `operation-refused-after-effect` with effect `applied`. Any other thrown error becomes `failed` `operation-error` with the known effect. Without a known effect, both become `unknown`.
- **AGT-54** Only a `LocalToolRefusal` of kind `denied` becomes `denied`. No other error is reported as an authority refusal.
- **AGT-55** If the signal aborts while the operation runs, the outcome is `cancelled` with the known effect, or `unknown`; the output is not returned.
- **AGT-56** An `unknown` outcome carries the operation's recovery reference, or the effect key when it gave none.
- **AGT-57** The invocation result keeps the reported effect apart from the model-visible outcome.
- **AGT-76** `createToolServices().invocationSettlement.settle` applies AGT-49 to AGT-57 to an operation and output check the caller supplies, for a tool that validates its input itself.

**Mastra workspace and skill tools.** Constrained by [writing skills](../../../docs/product/storyteller/library-and-workbench.md#writing-skills-and-research-assistants).

- **AGT-58** `createToolServices().workspaceTools.bindFileTools` binds Mastra's file tools as `read_file`, `list_files` and `grep` (reads) and `write_file`, `edit_file` and `delete` (writes), and `move_file` (a write; Mastra has no move tool, so Agents builds it on the filesystem's `moveFile`). `move_file` takes `source` and `destination` paths in the workspace and makes one `moveFile` call that overwrites nothing: an existing destination is refused as `recoverable` `file-exists`, a missing source as `recoverable` `file-not-found`, each with effect `none`. One call is one mutation under one AGT-44 effect key. No other Mastra workspace tool is bound.
- **AGT-59** `createToolServices().workspaceTools.bindSkillTools` binds `skill` and `skill_read` as reads over the workspace's skills; `skill_search` is not bound. Reading a skill runs nothing.
- **AGT-60** A workspace whose tool configuration differs from `WORKSPACE_TOOLS_CONFIG` (another tool enabled, hooks or background execution, read-before-write off), or that has no static filesystem, is refused: binding throws, and a call given such a workspace returns `failed` `workspace-config-mismatch` with effect `none`.
- **AGT-79** The composition entry exports Mastra's `Workspace` and its filesystem error classes (`FileNotFoundError`, `FileExistsError`, `IsDirectoryError`) and filesystem types, from the same module instance its workspace tools use, so a domain's filesystem throws errors Mastra's tools recognize. A domain package imports them from here, never from `@mastra/core` (for SP-70).
- **AGT-61** An input key the Mastra tool does not declare is refused as `recoverable` `invalid-input` before the tool runs. A valid input runs with Mastra's own schema defaults applied.
- **AGT-62** Every call that passes the checks of AGT-48 returns custody: the SHA-256 of the canonical raw input, the effective input after Mastra's schema (or null if it did not validate), the pinned version, and the intent digest, the SHA-256 of canonical `{tool, toolVersion, raw}`. None of it depends on the provider's call id.
- **AGT-63** The host supplies the per-call workspace and receives an effect observer for its provider to report facts. If the call entered no mutating filesystem method and nothing was reported, its effect is `none`; if it entered one and nothing was reported, its effect is not known.
- **AGT-64** Mastra's own refusals (missing file or directory, existing file, wrong node type, non-empty directory, read required, stale file, read-only workspace) become `recoverable` with a code. Other errors are classified by the refusal mapping the host gives at binding, else they are not refusals. Both follow AGT-53. Mastra's `PermissionError` is never `denied`. A Mastra tool that reports a failure in what it returns instead of throwing is refused too, its words in the detail: a write tool that returns without having entered a mutating filesystem method (`not-applied`), and a search whose pattern it could not run (`invalid-pattern`).
- **AGT-65** If a read tool returns after its provider rejected a filesystem call with an error that is not one of Mastra's own and that the host's mapping classifies as a refusal, the call returns that refusal, not the partial result Mastra produced. Mastra's own errors that it swallows leave its result standing.
- **AGT-66** `MASTRA_TOOL_VERSION` equals the installed `@mastra/core` version.

**Public surface.** The entries of the package's export map are the contract consumers import.

- **AGT-77** `@offscreen/agents/turn` exports at runtime exactly `CONTEXT_CAPS`, `assembleModelContext` and `createTurnService`. Nothing else is exported.
- **AGT-78** `@offscreen/agents/composition` exports at runtime exactly `FileExistsError`, `FileNotFoundError`, `IsDirectoryError`, `LocalToolRefusal`, `MASTRA_TOOL_VERSION`, `WORKSPACE_TOOLS_CONFIG`, `Workspace`, `bindLocalTool`, `composeAgent` and `createToolServices` (the Mastra names per AGT-79). Nothing else is exported.

## Services

Agents is these four services ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). A statement no row names holds for the package as a whole, as do the bounds.

| Service                       | Responsible for                                                                | Statements                                                                        | May call                      | Not its job                                 |
| ----------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------- |
| `TurnService`                 | Running one agent turn: its steps, tool batches and limits                     | AGT-1 to AGT-38, AGT-44, AGT-46, AGT-67, AGT-68, AGT-73, AGT-74, AGT-80 to AGT-82 | none                          | Calling a provider or running a tool itself |
| `WorkspaceToolService`        | Binding the file and skill tools of a workspace                                | AGT-58 to AGT-66                                                                  | `InvocationSettlementService` | Classifying what an invocation did          |
| `InvocationSettlementService` | Settling one invocation of any bound tool, a host's included, into its outcome | AGT-49 to AGT-57, AGT-76                                                          | none                          | Validating a tool input or binding a tool   |
| `AgentBindingsService`        | Which local tools a composed agent exposes, and invoking them                  | AGT-39 to AGT-43, AGT-47, AGT-48, AGT-75                                          | none                          | Running the turn                            |

Whole package: AGT-45, AGT-69 to AGT-72 and AGT-77 to AGT-79.

## Files

Agents is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list)).

| Folder         | Holds                                         | May import from                           |
| -------------- | --------------------------------------------- | ----------------------------------------- |
| `./`           | Canonical JSON                                | none                                      |
| `definition/`  | The execution definition                      | none                                      |
| `ports/`       | What crosses a turn's ports                   | `definition/`                             |
| `context/`     | The task's model context                      | `./`, `ports/`                            |
| `turn/`        | Running one turn, and the Workflow-safe entry | `./`, `definition/`, `ports/`, `context/` |
| `tools/`       | Bound tools and the invocation contract       | `./`, `ports/`                            |
| `composition/` | A composed agent, and the Node-side entry     | `definition/`, `tools/`                   |

| File                                     | Its job                                                                                                                      | Must not hold                                                                         |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `canonical-json.mapper.ts`               | JSON text, JSON copies, JSON byte size and canonical JSON, for limits, comparisons and digests                               | The hashing, which its callers do                                                     |
| `definition/definition.types.ts`         | The execution definition, the tool descriptor, the terminal and the definition refusals                                      | Their validation, which is `definition/definition.rules.ts`                           |
| `definition/definition.rules.ts`         | Validation of an untrusted execution definition and the definition caps (AGT-42, AGT-75)                                     | Building descriptors from bindings, which is `composition/tool-descriptor.mapper.ts`  |
| `definition/definition.errors.ts`        | The error that carries a definition refusal code                                                                             | Refusals returned as values, which are `definition/definition.types.ts`               |
| `ports/ports.types.ts`                   | The ports, their requests, observations and tool outcomes                                                                    | The turn outcome, which is `turn/outcome.types.ts`                                    |
| `context/context.types.ts`               | The context caps, the initial context and why messages are rejected                                                          | Caps values, which are `context/model-context.rules.ts`                               |
| `context/context.errors.ts`              | The error that carries why messages are rejected                                                                             | Initial context refusals, which are returned values                                   |
| `context/model-context.rules.ts`         | The context caps, byte and text checks and the initial context (AGT-21, AGT-25, AGT-74)                                      | Reading of response messages, which is `context/response.rules.ts`                    |
| `context/json-copy.rules.ts`             | Strict reading of untrusted message data: plain records and bounded JSON copies                                              | What a response may hold, which is `context/response.rules.ts`                        |
| `context/response.rules.ts`              | Which response messages of a step join the context (AGT-22, AGT-23)                                                          | Tool results, which are `context/tool-result.mapper.ts`                               |
| `context/tool-result.mapper.ts`          | The tool message of one batch and the sentence for each refusal code (AGT-15)                                                | Which outcomes end a turn, which is `turn/effects.state.ts`                           |
| `turn/index.ts`                          | The Workflow-safe public surface                                                                                             | Wiring, which is `turn/turn.module.ts`                                                |
| `turn/turn.module.ts`                    | The one factory of the turn                                                                                                  | Operations, which are `turn/turn.service.ts`                                          |
| `turn/turn.service.ts`                   | `TurnService`: the order of a turn, its steps and its batches, and every port call                                           | Decisions on an observation, which are `turn/step.rules.ts`                           |
| `turn/admission.rules.ts`                | Whether a definition, task, limits and initial context may start a turn (AGT-2 to AGT-4)                                     | Planning a step within the limits, which is `turn/budget.state.ts`                    |
| `turn/admission.types.ts`                | What a turn is admitted with: the definition, the task, its limits and the admission                                         | The definition shapes, which are `definition/definition.types.ts`                     |
| `turn/step.rules.ts`                     | Whether a batch is admitted, what an answer means and the code of an unsuccessful step                                       | Sentences written to the model, which are `turn/turn-wording.rules.ts`                |
| `turn/turn-wording.rules.ts`             | Every sentence a turn itself writes to the model: final-step instructions, refusal details and the reminder                  | Sentences for a tool outcome code, which are `context/tool-result.mapper.ts`          |
| `turn/turn.state.ts`                     | What one turn remembers between steps                                                                                        | Counting, which is `turn/budget.state.ts` and `turn/effects.state.ts`                 |
| `turn/budget.state.ts`                   | Steps, attempts and tokens spent, and the next step they allow (AGT-31, AGT-33, AGT-36 to AGT-38)                            | Effects of calls, which are `turn/effects.state.ts`                                   |
| `turn/effects.state.ts`                  | Effect keys, calls never invoked, applied and unresolved effects and result bytes (AGT-16 to AGT-20)                         | Attempt counting, which is `turn/budget.state.ts`                                     |
| `turn/outcome.types.ts`                  | The closed turn codes and the outcome (AGT-45, AGT-46)                                                                       | Tool outcomes, which are `ports/ports.types.ts`                                       |
| `composition/index.ts`                   | The Node-side public surface                                                                                                 | Wiring, which is `composition/composition.module.ts`                                  |
| `composition/composition.module.ts`      | `composeAgent`, `createToolServices` and `bindLocalTool`: what connects the services and bindings                            | Which tools a composition holds, which is `composition/composition.rules.ts`          |
| `composition/composition.rules.ts`       | Which tools a composition holds and its definition: collisions, narrowing, validation (AGT-39, AGT-41)                       | Creating the bindings service, which is `composition/composition.module.ts`           |
| `composition/composition.types.ts`       | The input and result of composition                                                                                          | The definition shapes, which are `definition/definition.types.ts`                     |
| `composition/tool-descriptor.mapper.ts`  | A binding as its descriptor and digest (AGT-40)                                                                              | Validation of descriptors, which is `definition/definition.rules.ts`                  |
| `composition/agent-bindings.service.ts`  | `AgentBindingsService`: the tool definitions of a step exposure and invocation by name (AGT-43)                              | How one tool validates input, which is its tool file                                  |
| `tools/workspace-tool.service.ts`        | `WorkspaceToolService`: binds the file and skill tools (AGT-58, AGT-59)                                                      | One Mastra call, which is `tools/mastra.tool.ts`                                      |
| `tools/invocation-settlement.service.ts` | `InvocationSettlementService`: runs one operation and settles it into its outcome and disposition (AGT-49 to AGT-57, AGT-76) | What a thrown error means, which is `tools/settlement.rules.ts`                       |
| `tools/local.tool.ts`                    | `LocalTool`: a host-owned tool with exact input validation (AGT-47, AGT-48)                                                  | Classifying what the operation did, which is `tools/invocation-settlement.service.ts` |
| `tools/mastra.tool.ts`                   | `MastraBoundTool`: one Mastra tool call over its tracked workspace (AGT-62, AGT-63)                                          | Creating the Mastra tools, which is `tools/workspace-tool.service.ts`                 |
| `tools/move-file.tool.ts`                | `MoveFileTool`: the move tool Mastra lacks (AGT-58)                                                                          | Settlement, which is `tools/invocation-settlement.service.ts`                         |
| `tools/invocation.types.ts`              | The invocation contract: effect facts, context, result, custody, binding and settlement input                                | Workspace options, which are `tools/workspace-tool.types.ts`                          |
| `tools/invocation.errors.ts`             | `LocalToolRefusal`                                                                                                           | Which errors are refusals, which is `tools/mastra-refusal.rules.ts`                   |
| `tools/input-check.rules.ts`             | Refusals before an operation: cancellation, unsafe keys, size (AGT-48)                                                       | Checks only a Mastra call makes, which are `tools/mastra-input.rules.ts`              |
| `tools/settlement.rules.ts`              | What a thrown error means once the effect is known (AGT-53, AGT-54)                                                          | Holding the effect fact, which is `tools/effect-sink.state.ts`                        |
| `tools/effect-sink.state.ts`             | The effect fact of one invocation: never downgraded (AGT-50, AGT-51, AGT-56)                                                 | The order of settlement, which is `tools/invocation-settlement.service.ts`            |
| `tools/mastra-input.rules.ts`            | The checked input and custody of one Mastra call (AGT-61, AGT-62)                                                            | Checks every tool makes, which are `tools/input-check.rules.ts`                       |
| `tools/mastra-tool.rules.ts`             | The shape the bindings rely on in a Mastra tool, and its check                                                               | Calling the tool, which is `tools/mastra.tool.ts`                                     |
| `tools/mastra-refusal.rules.ts`          | Which of Mastra's own errors are refusals (AGT-64)                                                                           | The host's mapping, which the host gives at binding                                   |
| `tools/provider-calls.state.ts`          | What one Mastra call did to its provider: mutations entered and read refusals (AGT-63 to AGT-65)                             | Settling the outcome, which is `tools/invocation-settlement.service.ts`               |
| `tools/pinned-workspace.rules.ts`        | The pinned Workspace tool configuration, its file tool names and whether a workspace keeps it (AGT-60)                       | Binding the tools, which is `tools/workspace-tool.service.ts`                         |
| `tools/workspace-tool.types.ts`          | The pinned version, binding options and the per-call provider                                                                | The tool configuration, which is `tools/pinned-workspace.rules.ts`                    |

## Invariants

- **AGT-67** No model output, tool result or admitted input adds a tool, widens an allowlist, changes the terminal or raises a limit.
- **AGT-68** A turn is deterministic: the same inputs and port results give the same port calls in the same order and the same outcome. It reads time only through the clock port and uses no randomness or I/O.
- **AGT-69** The `./turn` entry loads no Node built-in and no runtime code of `ai`, Zod, Mastra or Temporal, so it runs as Workflow code.
- **AGT-70** Everything that crosses a port or the turn boundary is plain JSON data, with no functions, class instances, secrets or handles. Tool bindings are process-local and never serialized. (inspection)
- **AGT-71** Agents names no error, type or code of another unit; a host's refusals reach it only as `LocalToolRefusal` or through the host's refusal mapping. (inspection)
- **AGT-72** A change to the step request, the order of port calls or the serialized outcome is incompatible with Workflow executions in flight; the change's record declares it so consumers can drain or pin. (inspection)

## Bounds

All work limits come from trusted admission, never from the model ([work is bounded by construction](../../../docs/system/performance-and-capacity.md#required-behavior)). Usage's monetary caps do not replace them.

- **AGT-73** **Limit:** per task: steps (including the final step), tool attempts, result bytes, input and output tokens with the final step's output reserve, and the deadline; per step: calls; per call: input bytes and output bytes. Each is enforced as stated above. The input-token limit is checked before each step against reported counts, so the step that crosses it is the last one sent. Verified through the tests of the statements that enforce each limit (AGT-3, AGT-10, AGT-12, AGT-17, AGT-31, AGT-33, AGT-36 to AGT-38). (analysis)
- **AGT-74** **Limit:** the context: instructions bytes, input bytes, each step's serialized bytes, call-id bytes, and the depth and node count of every JSON value in it.
- **AGT-75** **Limit:** the definition: tool count, descriptor bytes, ceiling values and serialized size.
- **Policy:** context caps: `CONTEXT_CAPS` in [`src/context/model-context.rules.ts`](src/context/model-context.rules.ts), which a definition may lower; definition caps: `DEFINITION_CAPS` in [`src/definition/definition.rules.ts`](src/definition/definition.rules.ts); a binding's input and output limits default to its module's constants. Story Play's admitted values are its writer policy in `packages/domain/story-play/src/writing/policy.ts`.

## Not required

- Provider calls, retries, routing, structured-output wire and continuation qualification: [Models](../models/README.md).
- Opening, funding and settling spend: [Usage](../../commerce/usage/README.md).
- Authorizing the participant, persisting steps, effects and custody, resolving `unknown` effects, verifying the admitted composition before binding, sealing and publishing: the consumer ([Story Play](../../domain/story-play/README.md)).
- Effect deduplication: the operation that owns the effect, using the effect key.
- Workflow and Activity definitions, retry policy, history budgets and deployment pinning: the durable consumer and the [Worker](../../../apps/worker/README.md).
- Telemetry: Agents emits none; consumers trace port calls.
- Prompts, story fiction and tool semantics: the domain.
- History from earlier tasks: knowledge that outlasts a task is read through tools.
- Running tools in parallel, streaming, conversations, compaction, delegation to research assistants, approval, tool discovery, MCP and code mode: deferred in the [backlog](../../../work/backlog/README.md), not withdrawn.
