# packages/ai/agents requirements

- **ID prefix:** `AGT`
- **Kind:** server package
- **Owns:** one bounded task given to a model, from its admission to its outcome: the order of the steps, which tool calls are run, the limits of the work, what the model is shown and what counts as finished; the composition of tools into an agent; the account of what a tool call changed; the versions of the skills that a task can be given: what a valid skill is, and how it is stored, verified, opened and named; and the record of an agent's turns and tool calls, with the one answer each call gets.
- **Does not own:** which skills a task is given, and who may read them (whoever gives the task), calls to a provider ([Models](../models/REQUIREMENTS.md)), the record and the payment of a step ([Model Execution](../model-execution/REQUIREMENTS.md)), money ([Usage](../../commerce/usage/REQUIREMENTS.md)), rights and recovery of what a tool does, and the scope that a turn belongs to: who may act in it, how it is locked and when it is erased ([Story Play](../../domain/story-play/REQUIREMENTS.md)).

## Purpose

Agents lets a package give a model a bounded task: steps of the model take turns with calls of the tools that the package allows, within limits that it sets, until the work is finished or stopped, and the package gets a truthful outcome.
It keeps the record of each tool call, so that a call that comes again gets the same answer.
Consumers: `@offscreen/story-play` (the Storyteller's turn, its tools, the skills they open, the record of its calls and the size of its next input), `@offscreen/library` (the Library's tools), `@offscreen/model-execution` (the form of a step's request and answer), `@offscreen/storyteller` (keeping and naming skills, `./skills` and `./db`), `tools/storyteller-publish` (preparing skills) and `tools/db-migrations` (`./db`).

## Promises

- **AGT-P1** **It ends, and says how.** Work given to a model ends as finished, with the result that was asked for and accepted, or as stopped, with one named reason. Half-finished work never passes for finished, and once the work has ended, nothing changes how. When the caller's own step or call breaks with a throw, the caller gets that back and no outcome.
  For: [unfinished work never becomes success](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution), [cancellation reaches running work](../../../docs/system/durability-and-recovery.md#required-behavior), [what a research assistant returns](../../../docs/product/storyteller/library-and-workbench.md#writing-skills-and-research-assistants), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-46, SP-61).
- **AGT-P2** **Never more work than was allowed.** How many steps, tool calls, tokens and bytes a task may use, and until when, is set before it starts. What reaches a limit is stopped or refused, and nothing that the model does raises one. What a step reads is known only when it has been sent, so the last step can pass that one allowance.
  For: [one admitted allowance](../../../docs/system/financial-integrity.md#bounds), [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-60, SP-197).
- **AGT-P3** **Something is kept for the end.** Before the work runs out, the model is told to finish, and steps, tool calls, tokens and time are kept back for that, so that what was paid for can still become the result that was asked for.
  For: [the reserve for the final step](../../../docs/system/financial-integrity.md#bounds), [failed attempts count](../../../docs/product/policies/charges-and-spending.md#invariants), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-61).
- **AGT-P4** **Only the tools it was given.** The model can use the tools that the task allows, as they were allowed, and no others. Its calls are checked before any of them runs, and nothing it writes or reads gives it a further tool.
  For: [model tools and agent execution](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution), [no authority from content](../../../docs/system/security-boundaries.md#invariants), [skills and assistants grant nothing](../../../docs/product/storyteller/library-and-workbench.md#invariants).
- **AGT-P5** **Asked once, and the same way again.** Each step is asked for once and each tool call is given to its tool once. Work that is run again with the same answers at the same times goes the same way as before, so that its owner can find what was already done and paid.
  For: [admitted work survives](../../../docs/system/durability-and-recovery.md#required-behavior), [effects happen once](../../../docs/system/data-integrity.md#invariants), [never charged twice](../../../docs/product/policies/charges-and-spending.md#invariants), [Model Execution](../model-execution/REQUIREMENTS.md) (MEX-82), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-57).
- **AGT-P6** **What happened is never guessed.** Whether a step was sent and whether a tool call changed something is known, or is said to be unknown. A change that was made is never denied, also when the call then failed.
  For: [unknown outcomes are read, never repeated](../../../docs/system/durability-and-recovery.md#required-behavior), [an unknown outcome is never made a known one](../../../docs/system/durability-and-recovery.md#invariants), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-57, SP-172).
- **AGT-P7** **The words arrive as they were written.** The instructions and the input reach the model unchanged, and so does everything that was said and done in the task before, in its order, with nothing left out and nothing made up. Agents adds only two things of its own: the instruction to finish, at the end of the instructions of a final step, and the reminder to call a tool. It changes only two labels: the id of a call when that id was used before, and, in a call that it refused, the name of a tool that does not exist. In place of a result that is too large it puts a note that says so.
  For: [both texts reach the Storyteller word for word](../../../docs/product/storyteller/profiles-and-settings.md#a-profile-and-a-storys-direction), [model output is untrusted](../../../docs/system/security-boundaries.md#trust-boundaries), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-53).
- **AGT-P8** **A mistake can be put right.** When the model proposes too many calls, calls a tool that it was not offered, sends a tool a wrong input, asks for a result that is too large, or meets a file that is missing or in the way, it is told what was wrong and what to do, and can go on. A model that repeats its mistake reaches the limits of the work.
  For: [failed attempts count](../../../docs/product/policies/charges-and-spending.md#invariants), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-57, SP-62, SP-230, SP-340).
- **AGT-P9** **Files and skills are at hand.** The model can find, read, write, move and delete the files of the workspace that it is given, and read the skills that it is given. It overwrites no file that it has not read. A skill is inert text that stays as it was stored, unless the law or safety requires it to go.
  For: [the workspace](../../../docs/product/storyteller/library-and-workbench.md#the-workspace), [writing skills](../../../docs/product/storyteller/library-and-workbench.md#writing-skills-and-research-assistants), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-43, SP-54), [Storyteller](../../domain/storyteller/REQUIREMENTS.md) (STL-P3, STL-P6).
- **AGT-P10** **Nothing private leaks or lingers.** The words of the instructions, the input and the answers go to nobody but the caller and the tools, no log or trace gets them from here, and what is handed on holds no secret. What the law or safety requires to go from a stored skill is gone wherever it is kept.
  For: [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials), [what must go, goes everywhere](../../../docs/product/policies/privacy-and-data.md#invariants), [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure).
- **AGT-P11** **The work can be followed.** Whoever looks into a piece of work can learn which tool calls ran, which were refused or never ran, and why the work ended. Looking changes nothing.
  For: [what the Storyteller did in order](../../../docs/product/experience/operator-investigation.md#required-behavior), [Storyteller attempts are observable in development](../../../docs/system/observability-and-operability.md#telemetry), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-57, SP-223, SP-226).
- **AGT-P12** **One way to give a model work.** Any server-side package can do it with the same few operations, and brings only its instructions, its tools and its limits. A task that is set up wrongly is refused before anything is paid.
  For: [a research assistant is a bounded helper](../../../docs/product/storyteller/library-and-workbench.md#writing-skills-and-research-assistants), [agents run in one loop](../../../docs/decisions/0012-mastra-ai-sdk-openrouter.md#decision), [Model Execution](../model-execution/REQUIREMENTS.md) (MEX-P10), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-60, SP-231).

## Interface

### Offers

`@offscreen/agents/turn`:

| Name                                                                                      | Kind                                                                                        | Statements                                     |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `createTurnService`                                                                       | function                                                                                    | AGT-1, AGT-5, AGT-68, AGT-77                   |
| `takeTurn`                                                                                | method                                                                                      | AGT-1, AGT-2, AGT-46, AGT-86                   |
| `assembleModelContext`                                                                    | function                                                                                    | AGT-25, AGT-74                                 |
| `SKILL_LIMITS`, sizes                                                                     | 32 files, 256 KiB in all, 64 KiB for `SKILL.md`, 32 KiB for another file                    | AGT-197                                        |
| `SKILL_LIMITS`, names                                                                     | A path of 256 characters and 4 segments, a name of 64 and a description of 1,024 characters | AGT-197                                        |
| `CONTEXT_CAPS`                                                                            | value                                                                                       | AGT-3, AGT-74                                  |
| `TurnService`, `TurnPorts`                                                                | type                                                                                        | AGT-1, AGT-5, AGT-18, AGT-80                   |
| `TurnDefinition`, `AdmittedTurn`, `TurnLimits`                                            | type                                                                                        | AGT-2, AGT-3, AGT-83, AGT-84                   |
| `TurnOutcome`, `TurnCode`                                                                 | type                                                                                        | AGT-1, AGT-19, AGT-20, AGT-45, AGT-46, AGT-130 |
| `StepRequest`, `StepObservation`, `StepUsage`                                             | type                                                                                        | AGT-6, AGT-7, AGT-37, AGT-87 to AGT-89         |
| `ProposedCall`, `ToolInvocation`, `ToolOutcome`                                           | type                                                                                        | AGT-10, AGT-15, AGT-16, AGT-94                 |
| `ContextCaps`, `ContextRefusalCode`, `ContextResult`, `ModelContext`, `ModelContextInput` | type                                                                                        | AGT-3, AGT-25, AGT-74                          |
| `ExecutionDefinition`, `Terminal`, `ToolDescriptor`                                       | type                                                                                        | AGT-39, AGT-40, AGT-42, AGT-75, AGT-124        |

`@offscreen/agents/composition`:

| Name                                                                                               | Kind     | Statements                                |
| -------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------- |
| `composeAgent`                                                                                     | function | AGT-39, AGT-41, AGT-119, AGT-121          |
| `bindings.toolsFor`                                                                                | method   | AGT-43, AGT-125, AGT-126                  |
| `bindings.invoke`                                                                                  | method   | AGT-127                                   |
| `bindLocalTool`                                                                                    | function | AGT-47 to AGT-49                          |
| `createToolServices`                                                                               | function | AGT-58, AGT-59, AGT-76                    |
| `workspaceTools.bindFileTools`                                                                     | method   | AGT-58, AGT-60, AGT-143, AGT-146          |
| `workspaceTools.bindSkillTools`                                                                    | method   | AGT-59, AGT-143                           |
| `invocationSettlement.settle`                                                                      | method   | AGT-76                                    |
| `withStatedBound`                                                                                  | function | AGT-160, AGT-161                          |
| `cutPage`                                                                                          | function | AGT-162                                   |
| `pagingNote`                                                                                       | function | AGT-163                                   |
| `offsetArgument`                                                                                   | value    | AGT-163                                   |
| `maxPageBytes`                                                                                     | function | AGT-164                                   |
| `LocalToolRefusal`                                                                                 | class    | AGT-53, AGT-137, AGT-151                  |
| `WORKSPACE_TOOLS_CONFIG`                                                                           | value    | AGT-60, AGT-141                           |
| `MASTRA_TOOL_VERSION`                                                                              | value    | AGT-66                                    |
| `Workspace`, `FileExistsError`, `FileNotFoundError`, `IsDirectoryError`                            | class    | AGT-79                                    |
| `AnyWorkspace`, `FileEntry`, `FileStat`, `FilesystemInfo`, `SkillSource`, `WorkspaceFilesystem`    | type     | AGT-79                                    |
| `AgentBindingsService`, `ComposeInput`, `CompositionRefusal`, `CompositionResult`, `VersionedTool` | type     | AGT-39, AGT-41, AGT-43, AGT-121           |
| `WorkspaceToolService`, `WorkspaceToolOptions`, `WorkspaceToolPolicy`                              | type     | AGT-58, AGT-59, AGT-146, AGT-151, AGT-158 |
| `InvocationSettlementService`                                                                      | type     | AGT-76                                    |
| `LocalOperation`, `LocalToolDescriptor`, `LocalToolBinding`                                        | type     | AGT-47, AGT-49, AGT-158                   |
| `EffectFact`, `ObserveEffect`                                                                      | type     | AGT-50, AGT-51                            |
| `InvocationContext`, `InvocationResult`, `InvocationCustody`                                       | type     | AGT-49, AGT-57, AGT-62, AGT-159           |

`@offscreen/agents/skills`:

| Name                                                              | Kind     | Statements       |
| ----------------------------------------------------------------- | -------- | ---------------- |
| `createSkillService`                                              | function | AGT-190, AGT-191 |
| `prepare`, `persist`, `publish`                                   | methods  | AGT-190, AGT-191 |
| `openSkills`, `listNames`                                         | methods  | AGT-193, AGT-194 |
| `SKILL_NAME_PATTERN`                                              | value    | AGT-191          |
| `SkillService`                                                    | type     | AGT-190          |
| `PreparedSkill`, `PrepareResult`, `PublishResult`, `SkillRefusal` | type     | AGT-190, AGT-191 |

`@offscreen/agents/db`:

| Name                         | Kind   | Statements                |
| ---------------------------- | ------ | ------------------------- |
| `agentTurn`, `agentToolCall` | tables | AGT-174, AGT-176, AGT-177 |
| `TOOL_CALL_STATES`           | value  | AGT-170, AGT-175          |
| `skillVersion`, `skillBlob`  | tables | AGT-192                   |

A consumer declares foreign keys to their keys, and may read both tables, read-only, through this entry.
Only Agents writes them.

`@offscreen/agents/persistence`:

| Name                                      | Kind     | Statements                |
| ----------------------------------------- | -------- | ------------------------- |
| `createTurnRecords`                       | function | AGT-165, AGT-175          |
| `open`, `recordApplied`, `recordNeverRun` | methods  | AGT-165, AGT-175          |
| `createToolCallRuns`                      | function | AGT-166, AGT-174          |
| `find`, `answer`, `record`                | methods  | AGT-166 to AGT-173        |
| `TurnRecordService`, `ToolCallRunService` | type     | AGT-165, AGT-166          |
| `TurnRef`, `RecordedCall`, `CallAnswer`   | type     | AGT-165, AGT-166, AGT-172 |

The caller of `answer` and `record` has already decided that the call may run.

### Errors

A turn answers its code in the outcome, and a tool call its kind and code in the result. Neither is thrown.
What a port of the turn throws is thrown on as it was (AGT-18).

| Error                                                                             | Means                                                                                         | What changed                                             | Statements                                |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------- |
| Turn code `invalid-admission`                                                     | The task, its limits or the definition's instructions or caps are refused                     | Nothing; no port was called                              | AGT-2, AGT-83 to AGT-86                   |
| Turn code `context-limit`                                                         | The context is over a cap, or the caller refused the step for it                              | What the calls before it did stands                      | AGT-4, AGT-24, AGT-88                     |
| Turn code `invalid-proposal`                                                      | The batch is malformed, or came in a step that offered no tool                                | What the calls before it did stands                      | AGT-10, AGT-180                           |
| Turn code `invalid-answer`                                                        | The answer does not have the form that the terminal asks for                                  | What the calls before it did stands                      | AGT-30                                    |
| Turn code `context-incompatible`                                                  | The response cannot be carried into the next step                                             | What the calls before it did stands                      | AGT-22, AGT-103, AGT-104                  |
| Turn code `generation-failed`                                                     | The step failed, or was refused for no limit                                                  | What the calls before it did stands                      | AGT-7, AGT-88                             |
| Turn code `generation-unresolved`                                                 | Nobody knows whether the step was sent                                                        | What the calls before it did stands                      | AGT-87                                    |
| Turn code `effect-denied`                                                         | The owner of a tool refused the right to use it                                               | What the calls before it did stands                      | AGT-16                                    |
| Turn code `effect-failed`                                                         | A tool failed, or its result is unusable                                                      | The call may have changed something; the outcome says so | AGT-16, AGT-185                           |
| Turn code `unknown-effect`                                                        | Nobody knows whether a call changed something                                                 | Unknown; the recovery reference is given                 | AGT-16, AGT-20                            |
| Turn code `step-limit`                                                            | No step is left                                                                               | What the calls before it did stands                      | AGT-33                                    |
| Turn code `generation-limit`                                                      | The tokens are used up, or the caller refused the step for it                                 | What the calls before it did stands                      | AGT-38, AGT-88                            |
| Turn code `capacity-limit`                                                        | The caller refused the step for lack of room                                                  | What the calls before it did stands                      | AGT-88                                    |
| Turn code `deadline`                                                              | The deadline has come                                                                         | What the calls before it did stands                      | AGT-115                                   |
| Turn code `cancelled`                                                             | The caller cancelled                                                                          | What the calls before it did stands                      | AGT-16, AGT-32, AGT-89                    |
| What a port threw, as it was                                                      | The port that generates a step, or runs a call, threw                                         | Unknown; no outcome is given                             | AGT-18                                    |
| `text-too-large`, `invalid-input`, `invalid-unicode`, `caps-invalid`              | `assembleModelContext`: the text is too large, empty or not well formed, or a cap is unusable | Nothing                                                  | AGT-25, AGT-74                            |
| `tool-collision`, `allowlist-unknown-tool`                                        | `composeAgent`: two tools of one name, or an allowed tool that is not bound                   | Nothing                                                  | AGT-41, AGT-119                           |
| `malformed`, `oversized`, `duplicate`, `invalid-terminal`                         | `composeAgent`: the definition is refused                                                     | Nothing                                                  | AGT-42, AGT-75, AGT-122 to AGT-124        |
| `Error`                                                                           | A tool, a workspace or a schema cannot be bound, or a tool that is not composed is asked for  | Nothing                                                  | AGT-47, AGT-60, AGT-122, AGT-126, AGT-143 |
| `recoverable` `tool-not-offered`                                                  | A call of the batch names a tool that the step did not offer                                  | Nothing; none of its calls ran                           | AGT-9                                     |
| `recoverable` `too-many-calls`, `tool-limit`                                      | The batch is too large                                                                        | Nothing; none of its calls ran                           | AGT-12                                    |
| `ok` with a note `result-too-large`                                               | The call succeeded, and its result is too large to be shown                                   | What the call did stands; the note says so               | AGT-17, AGT-184, AGT-186                  |
| `recoverable` `submission-not-run`, `several-submissions`                         | The submission was held back                                                                  | Nothing by the submission; the other calls ran           | AGT-107, AGT-108                          |
| `recoverable` `invalid-input`, `input-too-large`, `unknown-tool`                  | The call cannot be run as it is                                                               | Nothing                                                  | AGT-48, AGT-61, AGT-127, AGT-131          |
| `recoverable` `not-applied`, `invalid-pattern`                                    | Mastra said in words that it did nothing                                                      | Nothing                                                  | AGT-152, AGT-153                          |
| `recoverable` with the code of a file refusal                                     | A file is missing, in the way, unread, changed or read-only                                   | Nothing                                                  | AGT-64, AGT-139                           |
| `failed` `operation-error`, `projection-failed`, `operation-refused-after-effect` | The operation broke, its output is unusable, or it refused too late                           | The effect stands beside the code                        | AGT-52, AGT-137, AGT-138                  |
| `failed` `permission-error`, `workspace-config-mismatch`                          | The storage or the workspace of the call is not usable                                        | The effect stands beside the code                        | AGT-145, AGT-150                          |
| `Error` of an erased scope                                                        | The store gave no id for a result of a scope that was live a moment before                    | Nothing of the call is recorded                          | AGT-173                                   |
| Refusal `integrity-mismatch` of `persist`                                         | A skill, or a stored file of it, is not what its digest says                                  | Nothing of that skill                                    | AGT-191                                   |
| The other codes of `SkillRefusal`                                                 | A skill has a file, a name, a description or a size it may not have                           | Nothing                                                  | AGT-191, AGT-197                          |
| An error of `openSkills`                                                          | A skill version is missing, or two have one name                                              | Nothing                                                  | AGT-193                                   |

### Configuration

None: the package reads no setting; every limit comes with the task, the definition or the binding.

## Required behavior

### Taking a turn

Constrained by [model tools and agent execution](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution).
The interface specification is the types that [`src/turn/index.ts`](src/turn/index.ts) exports.
A turn is the work on one task. It goes in steps: in each, the model gives an answer or proposes a batch of tool calls. The terminal says what finishes the work: a text, an object, or an accepted call of one tool, the submission.

- **AGT-1** When a turn is taken, it resolves to one outcome with one code of `TurnCode`, whatever the model answers and whatever the ports that generate a step or run a tool answer.
  A port that throws is the one exception (AGT-18).
  The caller's clock and its answer about cancellation are plain reads, and must not throw. (for AGT-P1)
- **AGT-2** If a limit of the task is missing, unknown, no safe whole number, or outside its range, the turn ends with `invalid-admission`.
  Only `textReminders` may be missing, and `submissionAttempts` is 1 to 3; both exist only under a tool terminal.
  Limits are refused, never set right. (for AGT-P2, AGT-P12)
- **AGT-83** If the turn id is missing or empty, or the instructions or the input are missing, empty or not well-formed text, the turn ends with `invalid-admission`. (for AGT-P12)
- **AGT-84** If a turn is given a context cap that is unknown or no whole number, it ends with `invalid-admission`.
  Without it, a mistyped cap would bound nothing. (for AGT-P2, AGT-P12)
- **AGT-3** A definition can lower the context caps, and never raises them. (for AGT-P2)
- **AGT-85** If the task's limits leave no step, no output beyond the final reserve, or under a tool terminal no step or attempt beyond the reserved submissions, the turn ends with `invalid-admission`. (for AGT-P3, AGT-P12)
- **AGT-4** If the first context is over a context cap, the turn ends with `context-limit`. (for AGT-P2)
- **AGT-86** A turn that is refused, or whose first context is too large, has called no port.
  Without it, money could be spent on work that is refused. (for AGT-P12)

### Steps

- **AGT-5** Each step makes exactly one generation request through its port, and each tool call is given to the tool port at most once.
  Without it, one step could be paid twice, or one change made twice. (for AGT-P5)
- **AGT-6** A step request carries the step id, the instructions, the context messages, the names of the tools offered, whether the step is final, the terminal, the deadline and the tokens offered. (for AGT-P2, AGT-P7)
- **AGT-7** If the port says that a step failed, the turn ends with `generation-failed`. (for AGT-P1)
- **AGT-87** If the port says that the outcome of a step is unknown, the turn ends with `generation-unresolved`.
  Without it, a step that may have been sent would count as one that failed. (for AGT-P6)
- **AGT-88** If the port refuses a step with `generation-limit`, `capacity-limit` or `context-limit`, the turn ends with that code, and with `generation-failed` for any other refusal. (for AGT-P1)
- **AGT-89** If the port says that a step was cancelled, the turn ends with `cancelled`. (for AGT-P1)

### Tools offered to the model

Constrained by [model tools and agent execution](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution).

- **AGT-8** A step that is not final offers exactly the tools of the definition, and a final step offers none, or under a tool terminal only the submission tool.
  Without it, the model could go on researching in the step that has to finish. (for AGT-P3, AGT-P4)
- **AGT-9** If a step proposes a call of a tool that it did not offer, no call of the batch runs, and each gets the `recoverable` result `tool-not-offered`.
  Its detail says which calls of the batch are wrong, by their place, and names the tools that the step offered. (for AGT-P4, AGT-P8)
- **AGT-180** If a step that offered no tool proposes a call, the turn ends with `invalid-proposal`, and no call of the batch runs.
  Without it, the model would be told to call one of the tools offered, and there are none. (for AGT-P1, AGT-P4)

### Batches of tool calls

A batch is all the calls that one step proposes. It is admitted whole or not at all, before any call of it runs. Each call of an admitted batch uses up one tool attempt.

- **AGT-10** If a batch is empty, or one of its calls has an id that is missing, empty or too long, a tool name that is missing or empty, or an input that is no JSON or over the task's limit for one input, the turn ends with `invalid-proposal`.
  No call of the batch runs. (for AGT-P2, AGT-P4)
- **AGT-11** A call whose id was used before is admitted, run and answered like any other, and the model is not told of a mistake.
  Without it, a habit of a supplier would delay or lose work that has no mistake in it. (for AGT-P1)
- **AGT-187** A call id counts as used once it was proposed, also in a batch that was refused, and so does an id that replaced another (AGT-181). (for AGT-P6)
- **AGT-12** When an otherwise admissible batch has more calls than a step may propose, or than tool attempts are left, none of them runs or uses up an attempt.
  Each gets the `recoverable` result `too-many-calls` or `tool-limit`, whose detail names the number allowed or left and the number proposed. (for AGT-P2, AGT-P8)
- **AGT-183** A step whose batch was refused as a whole counts against the steps and tokens of the task like any other, and its calls use up no tool attempt.
  Without it, a model that repeats its mistake could go on without end. (for AGT-P2)
- **AGT-13** A tool attempt that was used up is never given back, also when its call did not run, as with a submission that is held back (AGT-107, AGT-108).
  Without it, two calls could get the same effect key. (for AGT-P2, AGT-P5)
- **AGT-93** Under a tool terminal, steps that are not final cannot use the tool attempts reserved for the submission. (for AGT-P3)

### Running tool calls

- **AGT-14** The calls of an admitted batch run one at a time, in the order proposed, except for the submission (AGT-29).
  Without it, two changes of one file could end in another order than the model is told. (for AGT-P6)
- **AGT-94** Each call reaches the tool port with its ordinal, its effect key, the tool name, the call id as the provider gave it and the input. (for AGT-P5, AGT-P11)
- **AGT-15** When every call of a batch has ended as `ok` or `recoverable`, the work goes on, unless AGT-28 has finished it.
  The step's response and one tool message with a result for each call, in the order proposed, join the context. (for AGT-P7, AGT-P8)
- **AGT-96** The model sees an `ok` output as JSON, and a `recoverable` outcome as an error with its code and its detail.
  Where Agents itself gives the code, a sentence says what to do. (for AGT-P8)
- **AGT-16** When a call ends as `denied`, `failed`, `cancelled` or `unknown`, the turn ends with `effect-denied`, `effect-failed`, `cancelled` or `unknown-effect`, and no later call of the batch runs.
  Without it, work could be built on a change that nobody is sure of. (for AGT-P1, AGT-P6)
- **AGT-17** If an `ok` output is over the limit of one result, or over what is left of the limit of all results of the task, a note takes its place: the code `result-too-large`, and a detail with the size of the output and the size that was allowed.
  The output counts nothing against the limit. (for AGT-P2, AGT-P8)
- **AGT-184** The call of such a note stays `ok`, and for a write the note says that the change was made and that the call is not to be repeated.
  Without it, the model could make the change a second time. (for AGT-P6, AGT-P8)
- **AGT-185** If an `ok` output is no JSON, the turn ends with `effect-failed`. (for AGT-P1)
- **AGT-18** If the port that generates a step or the one that runs a tool call throws, the turn calls no port again, and `takeTurn` rejects with what was thrown, unchanged.
  Without it, the caller would read an outcome for work whose fate only the caller can find out. (for AGT-P6)
- **AGT-80** Each call that is answered with `tool-not-offered`, `too-many-calls`, `tool-limit`, `submission-not-run` or `several-submissions` is told to the caller's optional port `callRefused`, with its tool name, its code and the ordinal that it has or would have had.
  A throw of the port changes nothing. (for AGT-P11)

### What the model is shown

Constrained by [trust boundaries](../../../docs/system/security-boundaries.md#trust-boundaries).

- **AGT-21** The context of each step begins with the trusted instructions and one user message that holds the input as written.
  Nothing is wrapped around the input and nothing in it is changed. (for AGT-P7)
- **AGT-102** After the input stand all responses and tool messages that the turn has accepted, in their order.
  None is dropped, summarized or shortened, and nothing in them is changed but what AGT-181 and AGT-182 say. (for AGT-P7)
- **AGT-181** When a batch joins the context, a call id that repeats an earlier one of the task or the batch is replaced, in the call and its result, by one that the task has not used.
  Without it, the supplier could match a result to the wrong call, or refuse the next step. (for AGT-P6, AGT-P7)
- **AGT-182** In a batch refused as a whole, the name of a tool that the definition does not have is replaced by `unknown`, in the call and in its result, and nothing else that is sent holds it.
  Without it, the supplier could refuse the next step, because it takes only names of a certain form. (for AGT-P7, AGT-P8)
- **AGT-22** If the tool calls in a step's response messages are not exactly the calls it proposes, in the same order, the turn ends with `context-incompatible`.
  Without it, the model would later be shown a call that never ran. (for AGT-P7)
- **AGT-103** If a step's response is anything but assistant messages of well-formed text and tool calls with JSON inputs, the turn ends with `context-incompatible`. (for AGT-P7)
- **AGT-23** The empty reasoning marker of OpenRouter on a tool call is carried into later steps unchanged.
  It is part of the model's own message, and its supplier may ask for it back. (for AGT-P7)
- **AGT-104** If a response carries any other state of the provider, the turn ends with `context-incompatible`.
  Without it, something the model needs could be left out and nobody would know. (for AGT-P7)
- **AGT-24** If messages that join the context take it over a context cap, the turn ends with `context-limit`. (for AGT-P2)
- **AGT-25** `assembleModelContext` answers the first context of a task for given instructions, input and caps, or the code of its refusal.
  Without it, a caller could keep a result that no later task can be given. (for AGT-P12)

### Finishing the work

A step is final when it has to finish the work. AGT-31, AGT-105 and AGT-109 say when.

- **AGT-26** Under the text terminal, an answer with text and nothing else finishes the work: the outcome is `ok` and holds the text. (for AGT-P1)
- **AGT-27** Under the object terminal, an object without text in a final step finishes the work: the outcome is `ok` and holds the object. (for AGT-P1)
- **AGT-28** Under a tool terminal, a submission that ends as `ok` finishes the work: the outcome is `ok` and holds the output of the tool, or the note in its place (AGT-17). (for AGT-P1)
- **AGT-105** Under an object or tool terminal, a text answer in a step that is not final joins the context, and the next step is final.
  The exception is AGT-81. (for AGT-P3, AGT-P8)
- **AGT-81** Under a tool terminal, as many text answers as `textReminders` allows, none when it is absent, are each followed by a user message instead.
  It says that every reply must call a tool, and names the submission tool. (for AGT-P8)
- **AGT-29** The submission of a batch runs after all other calls of the batch, wherever it stands among them.
  Without it, a result could be handed in before the work that it rests on is done. (for AGT-P1)
- **AGT-107** If another call of its batch did not end as `ok`, the submission does not run, and gets the `recoverable` result `submission-not-run`, which names the calls that did not succeed. (for AGT-P1, AGT-P8)
- **AGT-108** If a batch has more than one submission, none of them runs, and each gets the `recoverable` result `several-submissions`. (for AGT-P1, AGT-P8)
- **AGT-30** If a step gives any other answer, the turn ends with `invalid-answer`. (for AGT-P1)
- **AGT-31** The last step that the limits allow is final, and under a tool terminal as many last steps as submissions are reserved. (for AGT-P3)
- **AGT-109** The next step is also final when the tool attempts that are not reserved are used up, the time left is within the final time reserve, only the final reserve of output tokens is left, or fewer input tokens are left than twice what the latest step took. (for AGT-P3)
- **AGT-113** The instructions of a final step end with an instruction to finish now from the work that is known.
  It says how to finish, and nothing about what to write.
  Without it, words that nobody can see could shape the result. (for AGT-P3, AGT-P7)
- **AGT-33** If no step is left, or under a tool terminal as many final steps were sent as submissions are reserved, and nothing has finished the work, the turn ends with `step-limit`. (for AGT-P1, AGT-P2)

### Stopping

- **AGT-32** When the caller has cancelled the work before a step or a call starts, or before an answer is taken, nothing new starts and the turn ends with `cancelled`. (for AGT-P1)
- **AGT-115** When the deadline has come before a step or a call starts, or before an answer is taken, nothing new starts and the turn ends with `deadline`. (for AGT-P2)
- **AGT-34** The first stop is final: no later text, result or cancellation changes the code. (for AGT-P1)

### Counting tokens

Constrained by [one admitted allowance](../../../docs/system/financial-integrity.md#bounds).
Agents owns the allowance of the whole task. What one answer may hold, and what is held for it, is decided elsewhere ([Not required](#not-required)).

- **AGT-36** The turn adds up the input and the output tokens that its steps report. (for AGT-P2)
- **AGT-116** A step is offered all the tokens that the task has left, but the final reserve of output tokens only if the step is final. (for AGT-P2, AGT-P3)
- **AGT-37** If a step gives an answer or a batch without a usable count, everything that it was offered counts as used.
  Without it, a missing count would count as nothing, and the work could go on without end. (for AGT-P2)
- **AGT-38** If no input tokens are left, or none for the output of the next step, no step is sent and the turn ends with `generation-limit`.
  What a step reads is counted only afterwards, so one step can pass the input allowance, and it is then the last. (for AGT-P2)

### The record of tool calls

A scope is whatever a consumer keeps its turns under, and locks and erases as one.

- **AGT-165** A turn is recorded in its scope, and a call whose change the caller commits is recorded as applied, each in the transaction that the caller gives.
  Without it, a change could be committed without its record. (for AGT-P6, AGT-P11)
- **AGT-166** A call is identified by its turn and effect key.
  A recorded call that comes again is answered from its record, and its tool does not run (exception: AGT-169). (for AGT-P5)
- **AGT-167** A tool call can run twice at once, when its first runner was taken for lost.
  Both copies then give one answer: that of the copy that made the change or, if none did, of the one recorded first (exceptions: AGT-168 to AGT-173).
  Without it, a refused copy could answer for a change that is made. (for AGT-P5, AGT-P6)
- **AGT-168** If one copy of a tool call has made its change and has not stored its answer yet, the other copy answers with a plain success.
  Without it, the other copy would have to wait, or refuse a change that is made. (for AGT-P6)
- **AGT-169** A read that was recorded without a result runs again, and the copy that has a result stores it. (for AGT-P5)
- **AGT-170** A call whose effect is unknown is recorded `unknown` and answered so, and nothing runs it again.
  Its record stays `unknown` unless another copy of it committed the change. (for AGT-P5, AGT-P6)
- **AGT-171** A copy that was stopped from outside, or failed with an operation error, before it changed anything leaves no record, and is to run again.
  This does not hold when the permission to go on was taken away, another copy left a record (AGT-167) or the scope is erased (AGT-173). (for AGT-P6, AGT-P8)
- **AGT-172** Every other call that ran to an end, or names a tool that the turn does not have, is recorded with its digest and any success or refusal.
  A refusal that is repeated is the same, with its details, for as long as the scope's texts are kept. (for AGT-P8, AGT-P11)
- **AGT-173** A call that ends after its scope was erased keeps its record without a result text, and its result is not given back, unless its effect is unknown. (for AGT-P10)
- **AGT-174** A call's record and result text are stored in one transaction, under the consumer's lock of the scope.
  After the commit of a call that ran, the consumer is told.
  Without it, two copies could both be recorded. (for AGT-P5, AGT-P11)
- **AGT-175** Calls that never ran are recorded once each as not invoked, with a digest of the input and never the input.
  A call that is recorded already stays as it is. (for AGT-P10, AGT-P11)

### Composing an agent

The interface specification is the types that [`src/composition/index.ts`](src/composition/index.ts) exports.
A definition is the plain list of tools and the terminal. The bindings are the tools themselves and stay in the process.
A definition is checked once, when it is composed (AGT-121).
`takeTurn` takes a definition that `composeAgent` gave, as it was or carried as plain data, with the instructions and caps of the task, and does not check its tools or terminal again.
How much work a task may take is said only in its limits.

- **AGT-39** `composeAgent` lists the tools in the order given, and the same input always gives an identical definition.
  Without it, work that is taken up again would ask the model something else. (for AGT-P5)
- **AGT-40** A tool descriptor carries a SHA-256 digest of the tool's version, its kind and all that the model sees of it: name, description and input schema.
  Without it, nobody could notice that a tool is no longer the one that was allowed. (for AGT-P4)
- **AGT-41** If two bindings share a name, composition fails with `tool-collision`.
  Without it, a call could reach another tool than the model was shown. (for AGT-P4)
- **AGT-119** An allowlist only removes tools, and if it names one that is not bound, composition fails with `allowlist-unknown-tool`. (for AGT-P4, AGT-P12)
- **AGT-121** If the resulting definition is refused, composition fails with the code of that refusal. (for AGT-P12)
- **AGT-42** If a definition has a missing or unknown key, or a value of the wrong form, it is refused as `malformed`. (for AGT-P4, AGT-P12)
- **AGT-122** If a tool name is not of the form `[a-z][a-z0-9_]{0,63}`, or is `constructor` or `prototype`, the definition is refused as `malformed`.
  Without it, a name that the language itself knows could pass for a tool. (for AGT-P4)
- **AGT-123** If two tools of a definition share a name, it is refused as `duplicate`. (for AGT-P4)
- **AGT-124** If the terminal names a tool that is not one of the definition's own write tools, the definition is refused as `invalid-terminal`.
  Without it, work could be paid for that nothing can finish. (for AGT-P12)
- **AGT-43** The bindings give the model's definitions of exactly the tools that are asked for. (for AGT-P4)
- **AGT-125** The definition of a tool that Agents binds holds nothing that can be run.
  Without it, the library that sends the step would run the tool before anybody has admitted the call. (for AGT-P4)
- **AGT-126** If a definition is asked for of a tool that is not composed, the bindings throw. (for AGT-P4)
- **AGT-127** When a tool that is not composed is invoked, nothing runs, and the outcome is `recoverable` `unknown-tool`. (for AGT-P4)

### Names and codes that are kept

Consumers keep these: today [Story Play](../../domain/story-play/REQUIREMENTS.md) the effect keys, with its records, and [Model Execution](../model-execution/REQUIREMENTS.md) the ids of steps, from which it reads the number of the step.

- **AGT-44** The call with ordinal `n`, counted from 0 over the whole task in the order proposed, has the effect key `<turnId>:e<n>`, and step `n`, counted from 1, the id `<turnId>:s<n>`.
  Without it, a step that was already paid would not be found again (MEX-82). (for AGT-P5)
- **AGT-45** A turn code is never renamed and never gets another meaning. (inspection)
  Without it, the codes in older traces would be misread. (for AGT-P11)

### The outcome

- **AGT-46** The outcome holds an accepted text, object or submission output only with the code `ok`. (for AGT-P1)
- **AGT-19** The outcome lists, in the order proposed, every call that a step proposed and that never reached the tool port, also of a batch of which no call ran, each with its key `<turnId>:s<n>:c<i>` (`i` counts from 0 in the batch), its tool name and its input.
  Without it, nobody could record that these calls never ran (SP-250). (for AGT-P11)
- **AGT-20** The outcome lists the effect keys of the calls known to have changed something, which are a write that ended as `ok` and an outcome that says `applied`, and the recovery reference of every call that ended as `unknown`. (for AGT-P6)
- **AGT-130** The outcome holds the number of steps sent and of tool attempts used up, and the tokens counted. (no reason found)

### Tools whose work the domain writes

- **AGT-47** If the name of a tool is not one that AGT-122 allows, or its input schema is not a strict object, `bindLocalTool` throws.
  Without it, a wish that the tool does not know would be dropped, and the model would not learn of it. (for AGT-P8, AGT-P12)
- **AGT-48** If an input is no JSON, has a key `__proto__`, `constructor`, `prototype` or a symbol key at any depth, or is refused by the schema, the outcome is `recoverable` `invalid-input`, and its detail names what is wrong. (for AGT-P4, AGT-P8)
- **AGT-131** If an input is over the limit of the tool's own binding, the outcome is `recoverable` `input-too-large`. (for AGT-P2, AGT-P8)
- **AGT-160** `withStatedBound` ends a tool's description, after an empty line, with `One call takes at most <n> bytes of input.`
  The caller names `<n>`, and may add words that say what counts, after a comma.
  Without it, the model learns the limit only by breaking it. (for AGT-P8)
- **AGT-161** The detail of an `input-too-large` outcome of that tool is the same sentence, and every other outcome is as the tool gave it. (for AGT-P8)
- **AGT-133** If the call was aborted before it started, the outcome is `cancelled` with effect `none`. (for AGT-P6)
- **AGT-134** After a refusal by AGT-48, AGT-131 or AGT-133 the tool's operation has not run. (for AGT-P4, AGT-P6)
- **AGT-49** The operation of a tool receives the checked input, the abort signal of the call, an effect observer and the effect key of the call.
  With the key its owner recognizes a call that comes twice. (for AGT-P5, AGT-P6)
- **AGT-50** Once an effect is reported as applied, no later report replaces it, and one that is reported as unresolved is never replaced by a report of no effect. (for AGT-P6)
- **AGT-136** A read has the effect `none` unless another is reported. (for AGT-P6)
- **AGT-51** When the effect that stands at the end of a call is unresolved, or a write has reported none, the outcome is `unknown`, whatever the operation returned or threw.
  For file tools AGT-63 says what counts where nothing was reported. (for AGT-P6)
- **AGT-52** If a returned value does not pass the output schema, or is no JSON, the outcome is `failed` `projection-failed` with the effect that is known. (for AGT-P6)
- **AGT-186** If a returned value is over the output limit, the outcome is `ok` with the note of AGT-17 in its place, and where the call is known to have changed something, the note says what AGT-184 asks.
  Without it, a call that worked would end the work. (for AGT-P6, AGT-P8)
- **AGT-53** When an operation throws a `LocalToolRefusal` and is known to have had no effect, the outcome has the kind, the code and the detail of the refusal. (for AGT-P8)
- **AGT-137** If an operation throws a `LocalToolRefusal` after an applied effect, the outcome is `failed` `operation-refused-after-effect` with effect `applied`.
  Without it, the model would be told that nothing had happened. (for AGT-P6)
- **AGT-138** If an operation throws anything else and its effect is known, the outcome is `failed` `operation-error` with that effect.
  Without it, a broken tool could look like a right that was withdrawn. (for AGT-P6)
- **AGT-159** When an operation throws something that is no refusal and the outcome is `failed` `operation-error`, the result of the invocation holds what was thrown, beside the outcome that the model sees, which holds nothing of it.
  Without it, a consumer cannot say what failed. (for AGT-P6)
- **AGT-55** If a call is aborted while its operation runs and its effect is known, the outcome is `cancelled` with that effect, and the output is not returned. (for AGT-P1, AGT-P6)
- **AGT-56** An `unknown` outcome carries the recovery reference that the operation gave, or the effect key when it gave none. (for AGT-P6)
- **AGT-57** The result of an invocation holds the reported effect beside the outcome that the model sees.
  Without it, the caller could not record that a call which failed did change something. (for AGT-P6)
- **AGT-76** `invocationSettlement.settle` applies AGT-49 to AGT-53, AGT-55 to AGT-57, AGT-136 to AGT-138 and AGT-159 to an operation that checks its own input.
  Without it, such a tool would tell what it changed by rules of its own. (for AGT-P6)

### Long texts in pages

For a tool that reads a text too long for one answer. The caller names the page size, in UTF-16 code units, at least 2.

- **AGT-162** `cutPage` gives at most one page of a text from an offset, or from the start, and never half a character.
  An offset or an end inside a character moves back to its start, and `next` says where any rest starts.
  Without it, a long text could not be read whole. (for AGT-P7)
- **AGT-163** `pagingNote` says the page size and that `next` is passed as `offset` for the rest, and `offsetArgument` takes a whole number from 0 on, or none.
  Without it, the model would not learn how to read on. (for AGT-P8)
- **AGT-164** `maxPageBytes` gives an output limit that holds a page however its characters are escaped, and never less than 64 KiB.
  Without it, a full page could be withheld as too large (AGT-186). (for AGT-P7)

### File and skill tools

Constrained by [the workspace](../../../docs/product/storyteller/library-and-workbench.md#the-workspace) and [writing skills](../../../docs/product/storyteller/library-and-workbench.md#writing-skills-and-research-assistants).
The tools are those of Mastra's workspace ([decision](../../../docs/decisions/0012-mastra-ai-sdk-openrouter.md)). The checks of the group above hold for them too.

- **AGT-58** `bindFileTools` binds exactly `read_file`, `list_files` and `grep` as reads, and `write_file`, `edit_file`, `delete` and `move_file` as writes. (for AGT-P9)
- **AGT-139** `move_file` moves a file by one call of the filesystem's `moveFile`.
  Without it, a crash in the middle could leave the file twice, or nowhere.
  If a file stands at the destination, nothing moves, and the outcome is `recoverable` `file-exists`. (for AGT-P9)
- **AGT-141** `WORKSPACE_TOOLS_CONFIG` demands that a file is read before it is written over or edited.
  Without it, the notes of an earlier attempt could be lost unseen. (for AGT-P9)
- **AGT-59** `bindSkillTools` binds exactly `skill` and `skill_read`, both as reads, and reading a skill, a script in it included, runs nothing. (for AGT-P4, AGT-P9)
- **AGT-143** If a workspace has no static filesystem, `bindFileTools` throws, and if it has no skills, `bindSkillTools` throws.
  Without a static filesystem, nobody could tell whether a call changed a file. (for AGT-P6, AGT-P12)
- **AGT-60** If the tool configuration of a workspace differs from `WORKSPACE_TOOLS_CONFIG`, binding its file tools throws.
  Without it, the model could be given a tool that runs programs, or write over a file that it has not read. (for AGT-P4, AGT-P9)
- **AGT-145** If a call is given a workspace that binding would refuse, the outcome is `failed` `workspace-config-mismatch` with effect `none`. (for AGT-P4, AGT-P9)
- **AGT-146** For each call of a file tool the host is asked for a workspace, and is told the effect key and given an observer for what the call changes. (for AGT-P5, AGT-P6)
- **AGT-79** The composition entry exports Mastra's `Workspace`, filesystem errors and filesystem types from the module instance that its own tools use. (inspection)
  Without it, a file error of the host would not be recognized as one that the model can put right. (for AGT-P8)
- **AGT-61** If an input has a key that a Mastra tool does not declare, the outcome is `recoverable` `invalid-input`, and the tool does not run.
  Mastra itself would ignore the key. (for AGT-P8)
- **AGT-147** A valid input runs with the defaults of Mastra's own schema. (for AGT-P9)
- **AGT-62** A call of a file or skill tool whose input gets as far as the schema returns custody, a record of what was asked and what ran.
  It holds the raw input's digest, the input that ran or null, the tool version, and one digest of tool, version and raw input, and nothing else. (no reason found)
- **AGT-63** When nothing was reported, the effect of a file call is not known if it entered a filesystem method that changes files, and `none` if it did not.
  Without it, a write that was refused would end the work, or one that was made would be denied. (for AGT-P6, AGT-P8)
- **AGT-64** When Mastra refuses a call for a missing, existing, unread, changed or read-only file, or for a directory of the wrong kind, that error counts as a `recoverable` refusal with its own code. (for AGT-P8)
- **AGT-150** Mastra's `PermissionError` counts as `failed` `permission-error`, never as `denied`.
  Without it, trouble with the storage would look like a right that was withdrawn. (for AGT-P1)
- **AGT-151** Any other error is a refusal only if the mapping that the host gives at binding says so. (for AGT-P8)
- **AGT-152** When a write tool returns a text without having entered a method that changes files, the outcome is `recoverable` `not-applied` with that text.
  Mastra reports some failures only in words, and the model would take them for success. (for AGT-P6, AGT-P8)
- **AGT-153** When a search returns that it could not run its pattern, the outcome is `recoverable` `invalid-pattern` with those words. (for AGT-P8)
- **AGT-65** If a read tool returns although a file call of it was rejected with an error that the host's mapping calls a refusal, the outcome is that refusal.
  Without it, the model would take a part of the files for all of them. (for AGT-P8)
- **AGT-154** An error of Mastra's own that a read tool passes over leaves the result standing.
  Without it, every listing would fail, since Mastra first looks for a `.gitignore` that is seldom there. (for AGT-P9)
- **AGT-66** `MASTRA_TOOL_VERSION` equals the installed version of `@mastra/core`. (no reason found)

### Skills

Constrained by [writing skills](../../../docs/product/storyteller/library-and-workbench.md#writing-skills-and-research-assistants).
A skill is `SKILL.md` with documents beside it; each stored set of files is one version of it, numbered under its name.

- **AGT-190** The digest of its files is the identity of a skill version: publishing the same files again gives the same version.
  Without it, whoever publishes a skill again would get a new version in which nothing changed. (for AGT-P9)
- **AGT-191** If a skill holds anything but text files (`.md`, `.txt`, `.json`) under its permitted paths, or lacks a valid name or description, or if its files or those already stored for it are not what their digests say, it is refused with the reason and nothing of it is kept. (for AGT-P4, AGT-P9)
- **AGT-192** A skill version and its files never change and are never deleted, except by an erasure (AGT-196); the database role of the applications can do neither. (for AGT-P9)
- **AGT-193** Opening skill versions gives exactly those that are asked for, each under its skill's name, and nothing else; if one is missing, or two have one name, it throws. (for AGT-P4, AGT-P9)
- **AGT-194** Asked about some versions, the package answers with the skill's name for each of them that is stored, and with nothing for one that is not.
  Without it, whoever chooses a set of skills could not tell whether it can be opened together. (for AGT-P9)
- **AGT-195** A stored version can be read: its skill's name, description and files. (not built)
  Without it, a skill would shape the work out of sight. (for AGT-P9)
- **AGT-196** A file, name or description of a skill that has to go because of the law or for safety is erased wherever it is kept: from every version that holds it and from the memory of every process. (not built) (for AGT-P10)
- **AGT-198** If a stored file of a skill does not match its digest, reading it through the opened skills does not pass it on, and it is reported as damaged. (not built)
  Without it, a damaged text would reach the model as sound. (for AGT-P9)

### Public surface

The entries of the package's export map are the contract that consumers import.

- **AGT-77** Each entry exports at runtime exactly the functions, classes and values that [Offers](#offers) lists for it. (for AGT-P12)

## Services

Agents is these seven services ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)).

| Service                       | Responsible for                                                                | Statements                                                                                                                          | May call                      | Not its job                                 |
| ----------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------- |
| `TurnService`                 | Running one agent turn: its steps, tool batches and limits                     | AGT-1 to AGT-24, AGT-26 to AGT-38, AGT-44, AGT-46, AGT-67, AGT-68, AGT-80 to AGT-116, AGT-130, AGT-180 to AGT-185, AGT-187, AGT-199 | none                          | Calling a provider or running a tool itself |
| `WorkspaceToolService`        | Binding the file and skill tools of a workspace                                | AGT-58 to AGT-66, AGT-139 to AGT-154                                                                                                | `InvocationSettlementService` | Classifying what an invocation did          |
| `InvocationSettlementService` | Settling one invocation of any bound tool, a host's included, into its outcome | AGT-49 to AGT-57, AGT-76, AGT-136 to AGT-138, AGT-159, AGT-186                                                                      | none                          | Validating a tool input or binding a tool   |
| `AgentBindingsService`        | Which local tools a composed agent exposes, and invoking them                  | AGT-39 to AGT-43, AGT-47, AGT-48, AGT-119 to AGT-124, AGT-126, AGT-127, AGT-131 to AGT-134                                          | none                          | Running the turn                            |
| `TurnRecordService`           | Writing what a turn did where no call is run                                   | AGT-165, AGT-175                                                                                                                    | none                          | Running or answering a call                 |
| `ToolCallRunService`          | Running one permitted call once, and giving every copy of it one answer        | AGT-166 to AGT-174                                                                                                                  | none                          | Deciding whether a call may run             |
| `SkillService`                | What a valid skill is, and storing, opening and naming its versions            | AGT-190 to AGT-196, AGT-198                                                                                                         | none                          | Which skills a task is given                |

Whole package: AGT-25, AGT-45, AGT-69 to AGT-75, AGT-77, AGT-79, AGT-125, AGT-155, AGT-158, AGT-160 to AGT-164, AGT-176 to AGT-179, and the limit AGT-197.

`ToolCallRunService` takes four: `db` opens the transaction of a record, `calls` reads and writes it, `texts` stores its result, and `scopes` is all that the consumer supplies: the lock of a scope and who is told.

## Files

Agents is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list)).

| Folder         | Holds                                                                        | May import from                           |
| -------------- | ---------------------------------------------------------------------------- | ----------------------------------------- |
| `./`           | Canonical JSON                                                               | none                                      |
| `definition/`  | The execution definition                                                     | none                                      |
| `ports/`       | What crosses a turn's ports                                                  | `definition/`                             |
| `context/`     | The task's model context                                                     | `./`, `ports/`                            |
| `turn/`        | Running one turn, and the Workflow-safe entry                                | `./`, `definition/`, `ports/`, `context/` |
| `tools/`       | Bound tools and the invocation contract                                      | `./`, `ports/`, `context/`                |
| `composition/` | A composed agent, and the Node-side entry                                    | `definition/`, `tools/`                   |
| `skills/`      | Writing skills: preparing, storing and verifying one version, and opening it | `./`, `db/tables/`                        |
| `db/tables/`   | The tables of turns, calls and skills; the `./db` entry                      | none                                      |
| `tool-calls/`  | The record of tool calls                                                     | `db/tables/`, `ports/`, `tools/`          |
| `public/`      | Re-exporting entries with no folder of their own                             | `skills/`, `tool-calls/`                  |

| File                                     | Its job                                                                                                                                                      | Must not hold                                                                         |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `canonical-json.mapper.ts`               | JSON text, JSON copies, JSON byte size and canonical JSON, for limits, comparisons and digests                                                               | The hashing, which its callers do                                                     |
| `definition/definition.types.ts`         | The execution definition, the tool descriptor, the terminal and the definition refusals                                                                      | Their validation, which is `definition/definition.rules.ts`                           |
| `definition/definition.rules.ts`         | Validation of an untrusted execution definition and the definition caps (AGT-42, AGT-75, AGT-122 to AGT-124)                                                 | Building descriptors from bindings, which is `composition/tool-descriptor.mapper.ts`  |
| `definition/definition.errors.ts`        | The error that carries a definition refusal code                                                                                                             | Refusals returned as values, which are `definition/definition.types.ts`               |
| `ports/ports.types.ts`                   | The ports, their requests, observations and tool outcomes                                                                                                    | The turn outcome, which is `turn/outcome.types.ts`                                    |
| `context/context.types.ts`               | The context caps, the initial context and why messages are rejected                                                                                          | Caps values, which are `context/model-context.rules.ts`                               |
| `context/context.errors.ts`              | The error that carries why messages are rejected                                                                                                             | Initial context refusals, which are returned values                                   |
| `context/model-context.rules.ts`         | The context caps, byte and text checks and the initial context (AGT-3, AGT-21, AGT-25, AGT-74)                                                               | Reading of response messages, which is `context/response.rules.ts`                    |
| `context/json-copy.rules.ts`             | Strict reading of untrusted message data: plain records and bounded JSON copies                                                                              | What a response may hold, which is `context/response.rules.ts`                        |
| `context/response.rules.ts`              | Which response messages of a step join the context, and the ids and names of their calls there (AGT-22, AGT-23, AGT-103, AGT-104, AGT-181, AGT-182)          | Tool results, which are `context/tool-result.mapper.ts`                               |
| `context/tool-result.mapper.ts`          | The tool message of one batch, the sentence for each refusal code and the note for a result that is too large (AGT-15, AGT-17, AGT-96, AGT-184)              | Which outcomes end a turn, which is `turn/effects.state.ts`                           |
| `turn/index.ts`                          | The Workflow-safe public surface                                                                                                                             | Wiring, which is `turn/turn.module.ts`                                                |
| `turn/turn.module.ts`                    | The one factory of the turn                                                                                                                                  | Operations, which are `turn/turn.service.ts`                                          |
| `turn/turn.service.ts`                   | `TurnService`: the order of a turn, its steps and its batches, and every port call                                                                           | Decisions on an observation, which are `turn/step.rules.ts`                           |
| `turn/admission.rules.ts`                | Whether a task, its limits, the context caps and the initial context may start a turn (AGT-2 to AGT-4, AGT-83 to AGT-85, AGT-199)                            | Planning a step within the limits, which is `turn/budget.state.ts`                    |
| `turn/admission.types.ts`                | What a turn is admitted with: the definition, the task, its limits and the admission                                                                         | The definition shapes, which are `definition/definition.types.ts`                     |
| `turn/step.rules.ts`                     | Whether a batch is admitted, what an answer means and the code of an unsuccessful step                                                                       | Sentences written to the model, which are `turn/turn-wording.rules.ts`                |
| `turn/turn-wording.rules.ts`             | Every sentence a turn itself writes to the model: final-step instructions, refusal details and the reminder                                                  | Sentences for a tool outcome code, which are `context/tool-result.mapper.ts`          |
| `turn/turn.state.ts`                     | What one turn remembers between steps                                                                                                                        | Counting, which is `turn/budget.state.ts` and `turn/effects.state.ts`                 |
| `turn/budget.state.ts`                   | Steps, attempts and tokens spent, and the next step they allow (AGT-31, AGT-33, AGT-36 to AGT-38, AGT-109, AGT-116)                                          | Effects of calls, which are `turn/effects.state.ts`                                   |
| `turn/effects.state.ts`                  | Effect keys, proposed calls never invoked, applied and unresolved effects and result bytes (AGT-16 to AGT-20, AGT-44, AGT-185)                               | Attempt counting, which is `turn/budget.state.ts`                                     |
| `turn/outcome.types.ts`                  | The closed turn codes and the outcome (AGT-45, AGT-46, AGT-130)                                                                                              | Tool outcomes, which are `ports/ports.types.ts`                                       |
| `composition/index.ts`                   | The Node-side public surface                                                                                                                                 | Wiring, which is `composition/composition.module.ts`                                  |
| `composition/composition.module.ts`      | `composeAgent`, `createToolServices` and `bindLocalTool`: what connects the services and bindings                                                            | Which tools a composition holds, which is `composition/composition.rules.ts`          |
| `composition/composition.rules.ts`       | Which tools a composition holds and its definition: collisions, narrowing, validation (AGT-39, AGT-41, AGT-119, AGT-121)                                     | Creating the bindings service, which is `composition/composition.module.ts`           |
| `composition/composition.types.ts`       | The input and result of composition                                                                                                                          | The definition shapes, which are `definition/definition.types.ts`                     |
| `composition/tool-descriptor.mapper.ts`  | A binding as its descriptor and digest (AGT-40, AGT-75)                                                                                                      | Validation of descriptors, which is `definition/definition.rules.ts`                  |
| `composition/agent-bindings.service.ts`  | `AgentBindingsService`: the tool definitions of a step exposure and invocation by name (AGT-43, AGT-126, AGT-127)                                            | How one tool validates input, which is its tool file                                  |
| `tools/workspace-tool.service.ts`        | `WorkspaceToolService`: binds the file and skill tools (AGT-58 to AGT-60, AGT-143, AGT-145, AGT-146)                                                         | One Mastra call, which is `tools/mastra.tool.ts`                                      |
| `tools/invocation-settlement.service.ts` | `InvocationSettlementService`: runs one operation and settles it into its outcome and disposition (AGT-49, AGT-52, AGT-55, AGT-57, AGT-76, AGT-159, AGT-186) | What a thrown error means, which is `tools/settlement.rules.ts`                       |
| `tools/local.tool.ts`                    | `LocalTool`: a host-owned tool with exact input validation (AGT-47, AGT-158)                                                                                 | Classifying what the operation did, which is `tools/invocation-settlement.service.ts` |
| `tools/mastra.tool.ts`                   | `MastraBoundTool`: one Mastra tool call over its tracked workspace (AGT-146)                                                                                 | Creating the Mastra tools, which is `tools/workspace-tool.service.ts`                 |
| `tools/move-file.tool.ts`                | `MoveFileTool`: the move tool Mastra lacks (AGT-139)                                                                                                         | Settlement, which is `tools/invocation-settlement.service.ts`                         |
| `tools/invocation.types.ts`              | The invocation contract: effect facts, context, result, custody, binding and settlement input                                                                | Workspace options, which are `tools/workspace-tool.types.ts`                          |
| `tools/invocation.errors.ts`             | `LocalToolRefusal`                                                                                                                                           | Which errors are refusals, which is `tools/mastra-refusal.rules.ts`                   |
| `tools/stated-bound.mapper.ts`           | A tool binding as one that states the limit of a call's input, in its description and its refusal (AGT-160, AGT-161)                                         | Refusing the input, which is `tools/input-check.rules.ts`                             |
| `tools/paged-text.rules.ts`              | One page of a text on a whole character, where the rest starts, the output limit of a page and the words that tell the model of paging (AGT-162 to AGT-164)  | The offset argument, which is `tools/paged-text.schema.ts`                            |
| `tools/paged-text.schema.ts`             | The offset argument of a tool that reads in pages (AGT-163)                                                                                                  | Cutting the page, which is `tools/paged-text.rules.ts`                                |
| `tools/input-check.rules.ts`             | Refusals before an operation: cancellation, unsafe keys, size (AGT-48, AGT-131, AGT-133)                                                                     | Checks only a Mastra call makes, which are `tools/mastra-input.rules.ts`              |
| `tools/settlement.rules.ts`              | What a thrown error means once the effect is known (AGT-53, AGT-137, AGT-138)                                                                                | Holding the effect fact, which is `tools/effect-sink.state.ts`                        |
| `tools/effect-sink.state.ts`             | The effect fact of one invocation: never downgraded (AGT-50, AGT-51, AGT-56, AGT-136)                                                                        | The order of settlement, which is `tools/invocation-settlement.service.ts`            |
| `tools/mastra-input.rules.ts`            | The checked input and custody of one Mastra call (AGT-61, AGT-62, AGT-147)                                                                                   | Checks every tool makes, which are `tools/input-check.rules.ts`                       |
| `tools/mastra-tool.rules.ts`             | The shape the bindings rely on in a Mastra tool, and its check                                                                                               | Calling the tool, which is `tools/mastra.tool.ts`                                     |
| `tools/mastra-refusal.rules.ts`          | Which of Mastra's own errors are refusals (AGT-64, AGT-150)                                                                                                  | The host's mapping, which the host gives at binding                                   |
| `tools/provider-calls.state.ts`          | What one Mastra call did to its provider: mutations entered and read refusals (AGT-63, AGT-65, AGT-151 to AGT-154)                                           | Settling the outcome, which is `tools/invocation-settlement.service.ts`               |
| `tools/pinned-workspace.rules.ts`        | The pinned Workspace tool configuration, its file tool names and whether a workspace keeps it (AGT-60, AGT-141)                                              | Binding the tools, which is `tools/workspace-tool.service.ts`                         |
| `tools/workspace-tool.types.ts`          | The pinned version, binding options and the per-call provider                                                                                                | The tool configuration, which is `tools/pinned-workspace.rules.ts`                    |
| `db/tables/index.ts`                     | The `./db` entry                                                                                                                                             | Declarations, which are the table files beside it                                     |
| `db/tables/agent-turn.table.ts`          | Declares a turn and the scope it belongs to                                                                                                                  | A call of a turn (`db/tables/agent-tool-call.table.ts`)                               |
| `db/tables/agent-tool-call.table.ts`     | Declares a tool call of a turn, with its states and its keys (AGT-176, AGT-177)                                                                              | A word or key of a consumer, which declares its own keys to these                     |
| `db/tables/skill-version.table.ts`       | Declares a version of a skill with its tree (AGT-190, AGT-192)                                                                                               | Stored files (`db/tables/skill-blob.table.ts`)                                        |
| `db/tables/skill-blob.table.ts`          | Declares the stored bytes of a file, by their digest                                                                                                         | Which files a version holds (`db/tables/skill-version.table.ts`)                      |
| `db/tables/columns.table.ts`             | The column types the skill tables share                                                                                                                      | A table (the files beside it)                                                         |
| `public/persistence.index.ts`            | The `./persistence` entry                                                                                                                                    | Wiring, which is `tool-calls/tool-call.module.ts`                                     |
| `public/skills.index.ts`                 | The `./skills` entry                                                                                                                                         | Wiring (`skills/skill.module.ts`)                                                     |
| `skills/skill.module.ts`                 | `createSkillService`                                                                                                                                         | Operations (`skills/skill.service.ts`)                                                |
| `skills/skill.service.ts`                | `SkillService`: prepares a skill, records its version with verified files, opens versions and says their names (AGT-190, AGT-191, AGT-193, AGT-194)          | SQL (`skills/skill.repository.ts`)                                                    |
| `skills/skill.repository.ts`             | Skill version and skill blob rows and the lock of a name                                                                                                     | Verifying bytes (`skills/skill-tree.rules.ts`)                                        |
| `skills/skill-blob-store.repository.ts`  | Mastra's `BlobStore` over the skill blobs on one client, refusing deletion                                                                                   | SQL (`skills/skill.repository.ts`)                                                    |
| `skills/skill-profile.rules.ts`          | The strict file set and frontmatter of a skill (AGT-191, AGT-197)                                                                                            | Tree and blob digests (`skills/skill-tree.rules.ts`)                                  |
| `skills/skill-tree.rules.ts`             | The digest of a tree, and whether a tree and its blobs are exactly what their digests say (AGT-190, AGT-191)                                                 | Which files are allowed (`skills/skill-profile.rules.ts`)                             |
| `skills/skill-tree.schema.ts`            | The stored tree of a version, checked as it is read                                                                                                          | Digest checks (`skills/skill-tree.rules.ts`)                                          |
| `skills/skill.types.ts`                  | A prepared skill and the refusals and results of publication                                                                                                 | Row shapes (`db/tables/skill-version.table.ts`)                                       |
| `tool-calls/tool-call.module.ts`         | `createTurnRecords` and `createToolCallRuns`                                                                                                                 | Operations, which are the two services beside it                                      |
| `tool-calls/turn-record.service.ts`      | `TurnRecordService`: opens a turn, records a call whose change is committed elsewhere, and records the calls that never ran (AGT-165, AGT-175)               | Running or answering a call (`tool-calls/tool-call-run.service.ts`)                   |
| `tool-calls/tool-call-run.service.ts`    | `ToolCallRunService`: finds a record, answers a permitted call from it or runs its tool, and records what it came to, once (AGT-166 to AGT-174)              | Whether a call may run, which the consumer decides                                    |
| `tool-calls/tool-call.repository.ts`     | Reads and writes turns and tool call records, with the id of a result text                                                                                   | Deciding an answer (`tool-calls/tool-call.rules.ts`)                                  |
| `tool-calls/tool-call.rules.ts`          | What a recorded or erased call answers, its digest and what is kept of one that ran (AGT-168 to AGT-173)                                                     | The name or answer of any one tool, which is its consumer's                           |
| `tool-calls/tool-call.types.ts`          | Declares a turn, a recorded call, a call's answer and what the consumer of the record supplies                                                               | The shape of a row to insert (`tool-calls/tool-call.repository.ts`)                   |
| `tool-calls/tool-call.errors.ts`         | Declares `ErasedScope`, a result that has no scope left to be stored in                                                                                      | What a call answers then (`tool-calls/tool-call.rules.ts`)                            |

## Owned data

The columns are in [the table declarations](src/db/tables/index.ts); the migrations are in [`tools/db-migrations`](../../../tools/db-migrations/README.md).
Results lie in [Text Versioning](../../foundation/text-versioning/REQUIREMENTS.md#stored-texts), as texts of the call's scope, and a row holds the id.
Model Execution keeps the steps, and the consumer of a tool what the tool changes.

| Data                            | Kept until                                | Erased by                                            | Statements       |
| ------------------------------- | ----------------------------------------- | ---------------------------------------------------- | ---------------- |
| `agent_turn`, `agent_tool_call` | As long as the consumer keeps their scope | The consumer erases the texts of the scope (AGT-173) | AGT-176, AGT-178 |
| `skill_version`                 | Nothing that uses it names it any more    | [Nothing yet](#defects-to-fix)                       | AGT-190, AGT-192 |
| `skill_blob`                    | No skill version holds it                 | [Nothing yet](#defects-to-fix)                       | AGT-191, AGT-192 |

- **AGT-176** The order in which the calls were recorded is stored with them.
  Without it, a clock that steps back would change what is shown as done first. (for AGT-P11)
- **AGT-177** The database refuses a tool call that names a turn or a result text of another scope. (for AGT-P10)
- **AGT-178** The package removes no turn and no call. (inspection) (for AGT-P11)

## Invariants

- **AGT-67** No model output, tool result or input adds a tool, widens an allowlist, changes the terminal or raises a limit. (for AGT-P2, AGT-P4)
- **AGT-68** The same definition, task, clock readings and port answers give the same port calls in the same order and the same outcome.
  Without it, work that is taken up again after a crash would not find what was already paid for. (for AGT-P5)
- **AGT-69** The `./turn` entry loads no Node built-in and no runtime code of `ai`, Zod, Mastra or Temporal.
  Without it, the turn could not run as Workflow code, as the [decision](../../../docs/decisions/0012-mastra-ai-sdk-openrouter.md#decision-drivers) and the [concept of durable execution](../../../docs/architecture/concepts/durable-execution.md#how-it-works) want. (for AGT-P5)
- **AGT-70** Everything that crosses a port or the boundary of a turn is plain JSON data, with no function, class instance, secret or handle. (inspection) (for AGT-P10)
- **AGT-179** The `./persistence` entry loads no runtime code of `ai`, Zod, Mastra or Temporal, and the `./turn` and `./composition` entries load no storage.
  Without it, a program that only records would carry the agent's libraries, and a Workflow the database. (for AGT-P5, AGT-P12)
- **AGT-155** The package writes nothing to a log or a trace.
  What it handles is the caller's private text; the caller reports what may be told. (for AGT-P10)
- **AGT-71** Agents names no error, type or code of a unit that uses it. (inspection) (for AGT-P12)
- **AGT-72** A change of the step request, of the order of port calls or of the outcome is declared in its record as incompatible with work under way. (inspection)
  Without it, a new version could take up old work and go astray. (for AGT-P5)

## Bounds

The limits of a task come with it, never from the model. The limits that Usage sets on money do not replace them.

- **AGT-158** **Limit:** a binding that names no limit for its input or output has the default of its kind.
  Without it, a limit that was forgotten would be no limit. (for AGT-P2)
- **AGT-197** **Limit:** a skill keeps to `SKILL_LIMITS`: the number of its files, their sizes, and the lengths of a path, a name and a description. (for AGT-P2)
- **AGT-74** **Limit:** the context: the bytes of the instructions, of the input, of each step's whole context and of a call id, and the depth and number of nodes of each JSON value. (for AGT-P2)
- **AGT-75** **Limit:** a definition: the number of its tools, the size of each, and its whole serialized size.
  The size of a tool is the bytes of all that the model sees of it, and its descriptor carries it. (for AGT-P2, AGT-P12)
- **AGT-199** **Limit:** the limits of a task allow at most 10,000 steps and 10,000 tool attempts. (for AGT-P2)

| Policy value                                                                    | Value                                                                               | Serves                                                                   |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| The limits of a task: steps, attempts, calls, sizes, tokens, reserves, deadline | The caller's ([Story Play](../../domain/story-play/src/writing/turn/turn.rules.ts)) | AGT-2, AGT-10, AGT-12, AGT-17, AGT-31, AGT-36, AGT-109, AGT-115, AGT-183 |
| `CONTEXT_CAPS`                                                                  | [`model-context.rules.ts`](src/context/model-context.rules.ts)                      | AGT-74                                                                   |
| `DEFINITION_CAPS`                                                               | [`definition.rules.ts`](src/definition/definition.rules.ts)                         | AGT-75                                                                   |
| Most steps and tool attempts of a task                                          | 10,000, in [`admission.rules.ts`](src/turn/admission.rules.ts)                      | AGT-199                                                                  |
| Default input and output limits of a local tool                                 | [`local.tool.ts`](src/tools/local.tool.ts)                                          | AGT-158                                                                  |
| Default input and output limits of a file or skill tool                         | [`workspace-tool.service.ts`](src/tools/workspace-tool.service.ts)                  | AGT-158                                                                  |

## Best effort

None: every outcome is given whole, and what a tool may lose is for its owner to say.

## Concerns

| Concern                   | Answer                                                                                                          |
| ------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Authorization             | AGT-8, AGT-9, AGT-67. The package knows no user: what a call may do is decided by the owner of the tool.        |
| Untrusted input           | AGT-9 to AGT-11, AGT-22, AGT-30, AGT-42, AGT-48, AGT-61, AGT-103, AGT-104, AGT-131, AGT-180 to AGT-182, AGT-191 |
| Secrets and personal data | AGT-70, AGT-155                                                                                                 |
| Concurrent calls          | AGT-14, AGT-167, AGT-168, AGT-174. Each turn keeps its own state, and the services keep none.                   |
| Repetition and retry      | AGT-5, AGT-13, AGT-39, AGT-44, AGT-68, AGT-166, AGT-169, AGT-170, AGT-171, AGT-190                              |
| A dependency fails        | AGT-7, AGT-18, AGT-51, AGT-87, AGT-138, AGT-150, AGT-193                                                        |
| Atomicity                 | AGT-139, AGT-165, AGT-174, AGT-191. Everything else that a call changes is kept whole by the owner of the tool. |
| Retention and erasure     | AGT-173, AGT-178, AGT-192, AGT-196                                                                              |
| Telemetry                 | AGT-19, AGT-45, AGT-80, AGT-155                                                                                 |
| Paid or external calls    | AGT-5, AGT-86. The caller sends each step and holds the money for it.                                           |

## Not required

- Calling a provider, retries, routing and the form of the message: [Models](../models/REQUIREMENTS.md).
- The most that one answer may hold, and the money held for it: the route of the consumer ([Story Play](../../domain/story-play/REQUIREMENTS.md), SP-202), [Model Execution](../model-execution/REQUIREMENTS.md) (MEX-5) and [Models](../models/REQUIREMENTS.md). Agents says only what the whole task has left.
- Opening, funding and settling spending: [Usage](../../commerce/usage/REQUIREMENTS.md).
- Deciding what a person may do, keeping steps and files, finding out what a call of unknown effect did, and publishing: [Story Play](../../domain/story-play/REQUIREMENTS.md).
- Recognizing an effect that comes twice: the owner of the effect, by the effect key.
- Running again after a crash, and the limits on that: [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-50) and the [Worker](../../../apps/worker/README.md).
- Traces and logs of a turn: the caller, which sees every step and call ([Story Play](../../domain/story-play/REQUIREMENTS.md), SP-223).
- Instructions, input and the meaning of a tool: the caller.
- What an earlier task said or found: knowledge that outlasts a task is read through tools.
- Running tools at the same time, streaming, conversations, shortening a long context, handing work to research assistants, approvals, finding tools, MCP and code mode: deferred to the [issue of the agent capabilities](https://github.com/DenisSkulovic/offscreen-rpg/issues/165), not withdrawn.

## Open questions

### Defects to fix

Here a page above this set, a promise of it or the set of a consumer says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** a tool can reach the model as more than a description. AGT-125 holds for the tools that Agents binds. What a package hands in as a binding of its own, a function included, is passed on as it is, and the library that sends the step would run it before anybody has admitted the call. No package does so today. Target: Agents passes on only the description and the schemas, and [Models](../models/REQUIREMENTS.md#open-questions) refuses anything more. Decides: the tech lead, how. Waits: AGT-P4, AGT-43, AGT-125.
- **Defect:** nobody compares the tools of a task with those that were admitted ([Story Play](../../domain/story-play/REQUIREMENTS.md#defects-to-fix)). Waits: AGT-P4, AGT-40.
- **Defect:** reading a file of an opened skill does not compare it with its digest, so a damaged text would reach the model as sound. The harm is small today: nobody but the owner of the database can change a stored file. Decides: the tech lead, how. Waits: AGT-P9, AGT-198.
- **Defect:** no skill can be erased: nothing removes a version or a file, and the applications' database role may not. Target: what has to go goes everywhere. Decides: the tech lead, how, with the erasure of the packages that use skills. Waits: AGT-196.

### Questions for the owner

No question about a person, money or the product was found that a product page does not answer.

### For the tech lead to find out

- **Needs clarification:** who reads the rest of the outcome? Story Play reads the code and the calls that never ran. Nobody was found who reads the changes made, the steps and attempts used, or the tokens counted. The tokens leave out a last step that failed or whose outcome is unknown, although it may have been sent. Recommended: drop what stays unread. Decides: the tech lead. Waits: AGT-20, AGT-130.
- **Needs clarification:** who needs the custody of a file call? The decision for Mastra's tools has [both inputs recorded](../../../docs/decisions/0012-mastra-ai-sdk-openrouter.md#consequences). Story Play keeps only the digest of tool, version and input, and nobody was found who compares or reads it. Recommended: keep with the call what an operator needs to see, and drop the rest. Decides: the tech lead. Waits: AGT-62, AGT-66.
- **Needs clarification:** who needs to settle a call from outside? `invocationSettlement` is offered for tools that check their own input, and nothing in production uses it. Decides: the tech lead. Waits: AGT-76.
- **Needs clarification:** how much of a file does the model see at once? Mastra cuts what `read_file` shows after about 2,000 tokens, and a file is read on by lines, so the rest of a single very long line cannot be read. This set does not say so, and Story Play counts on reading whatever was written (SP-288). A read that was cut, or whose result was too large to be shown, still counts as read, so the file can then be overwritten unseen. Recommended: set the bound in `WORKSPACE_TOOLS_CONFIG`, state it, and settle when a file counts as read. Decides: the tech lead. Waits: AGT-P9, AGT-58.
