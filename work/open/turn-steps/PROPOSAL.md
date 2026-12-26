# TURN-01 | Each model call and each tool call of a turn is its own step

**State:** Exploring

**Type:** design proposal, architecturally significant. **Standing:** the direction was settled by the owner's request to follow the industry; the design waits for its independent review and the owner's approval. No code is written.

## Problem

The Storyteller's turn is a loop: ask the model, run the tools it asks for, ask again, until a passage is handed in. Story Play runs the whole loop, up to five minutes and forty model calls, inside **one** Temporal Activity. When a Worker stops in the middle, the Activity starts again from the beginning and finds its place from rows in PostgreSQL. The [decision](../../../docs/decisions/0008-temporal-durable-execution.md#decision) and the [concept page](../../../docs/architecture/concepts/durable-execution.md#how-it-works) want the loop to be Workflow code and each call an Activity. No reason for the departure was found.

What it costs today:

- A second run judges recorded steps by the clock of now. Close to the deadline it refuses the recorded reply, and work that was paid for is lost ([Story Play](../../../packages/domain/story-play/REQUIREMENTS.md#defects-to-fix)).
- What the first run held in memory is gone. Which files the Storyteller has read is one such thing, so after a crash its next edit is refused (read from the code, not observed).
- Every deployment and every restart repeats the walk through all recorded steps.
- Temporal shows one opaque block, not the step that is running or failed.

## What others do

| Source                                                                                                                                                                                    | Finding                                                                |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| [Temporal's agent loop](https://docs.temporal.io/ai-cookbook/agentic-loop-tool-call-openai-python)                                                                                        | The loop is Workflow code; model and tool calls are Activities         |
| [OpenAI Agents SDK](https://docs.temporal.io/develop/python/integrations/openai-agents) and [Vercel AI SDK](https://docs.temporal.io/develop/typescript/integrations/ai-sdk) integrations | The same split. The second is in preview                               |
| [Activity definition](https://docs.temporal.io/activity-definition)                                                                                                                       | Finer Activities repeat less after a failure and make a longer history |
| [Workflow limits](https://docs.temporal.io/workflow-execution/limits)                                                                                                                     | 51,200 events and 50 MB in a history                                   |

These pages were read as search summaries.

## Alternatives

| Alternative                                                  | For                                                                                                                                                                                                        | Against                                                                                                                                                                  |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **A. Keep one Activity and repair the two defects**          | The smallest change: store the time of each step and the files read, and use them in a second run                                                                                                          | More hand-made replay of what Temporal already does; departs from the decision and from common practice; every new thing held in memory is a new defect of the same kind |
| **B. Loop as Workflow code, each call an Activity (chosen)** | The common shape. Both causes go away: the time and the state of the loop are Temporal's. `@offscreen/agents` was built for it: its turn holds no Node or library code, and all it exchanges is plain JSON | A larger change; more story text in the encrypted history; the trace of a turn needs a new shape                                                                         |
| **C. Temporal's Vercel AI SDK plugin**                       | Least code for the model call                                                                                                                                                                              | Passes by the guarded path for money, so [decision 0008](../../../docs/decisions/0008-temporal-durable-execution.md#context) declined it; still a preview                |

**What B does not give.** An Activity can run again after it has committed but before it reported. The records of model calls, tool calls and publication therefore stay, and so does recovery. Little code disappears; the gain is correctness and an ordinary shape, not size.

## Final shape

```text
storyAttemptWorkflow(attemptId)                       Workflow code, no I/O
  prepared = attemptPrepare(attemptId)                Activity: bind the execution, check what was captured, brief, compose the tools
  if prepared is an end: return
  outcome  = conductTurn(prepared, ports)             pure: Agents' takeTurn over the ports below
     generate step  -> attemptModelStep               Activity: one funded model call
     invoke tool    -> attemptToolCall                Activity: one tool call, recorded
     clock          -> the Workflow's time
     cancelled      -> a flag that an Activity's answer or a cancelled Workflow sets
     call refused   -> kept in a list
  attemptFinish(outcome, refused calls)               Activity: publish what was sealed, or record why it failed
```

- **`conductTurn` is one plain function** in `writing/turn/`, called by the Workflow and by the test driver. It holds no rule of a story: it connects ports and gathers what `attemptFinish` needs.
- **Each Activity finds everything from the attempt id and its input.** It checks the execution and the permission to go on, as each call does today, and answers "withdrawn" when the story or the access is gone. Nothing depends on which Worker runs it.
- **The files read** are derived from the attempt's recorded tool calls, not from memory. `FileReadState` goes.
- **Retries.** `attemptPrepare` and `attemptFinish` retry. A model step or a tool call may run again only because its own record answers first: a call that may have been sent is never sent again ([MEX-81, MEX-82](../../../packages/ai/model-execution/REQUIREMENTS.md#required-behavior), [SP-57](../../../packages/domain/story-play/REQUIREMENTS.md#the-storytellers-step)).
- **Previews** are numbered within a model step, and carry the step's number, so that two Workers cannot collide.
- **Tracing.** The run's span can no longer stay open in one process. Trace context goes from the Workflow to its Activities by a Workflow interceptor (WRK-59, not built), with Temporal's maintained OpenTelemetry package if prototype 2 confirms it.

**Services.** `StorytellerTurnService` disappears: `conductTurn` takes its loop. `WritePassageService` becomes the two ends, prepare and finish. `ModelStepService` and `ToolCallService` keep their jobs. Twenty-one services instead of twenty-two.

**What disappears:** `StorytellerTurnService`, `ModelStepsState` with its rethrown errors, `FileReadState`, `AttemptCancellation` as a state shared by a turn, the Activity `attemptRun`, and two or three defects in the sets.

## Allocation

| Responsibility                                        | Owner                                      | Covered by              | Rejected                                             |
| ----------------------------------------------------- | ------------------------------------------ | ----------------------- | ---------------------------------------------------- |
| The loop of a turn, its limits and its order of calls | Agents                                     | AGT-1, AGT-5, AGT-69    | Story Play: copied by the next consumer              |
| Which Activities an attempt has, and their retries    | Story Play                                 | SP-50, new              | Worker: it is a generic host                         |
| Record, money and single send of a model call         | Model Execution                            | MEX-2, MEX-61, MEX-82   | Temporal's history: it is not the authority on money |
| Record and single effect of a tool call               | Story Play                                 | SP-57                   | Agents: it stores nothing                            |
| Trace context from a Workflow to its Activities       | Worker                                     | WRK-59                  | Story Play: every Workflow needs it                  |
| How long histories and their stored payloads live     | Temporal platform, object storage platform | TMP-3, OS-8 (not built) | Story Play: it is no story's rule                    |

## Requirements that change

- **Story Play:** SP-50 (steps, and what a lost Worker repeats), SP-149 (preview numbers), SP-223, SP-226 and SP-227 (where the trace and the counts of a turn come from), SP-234 (one briefing for all steps), the lists of services and files. New: a turn goes on after the loss of a Worker at any point with the time, the files read and the limits it had. The defects of the one Activity and of the second run go; the defect of the unrecorded calls is fixed here, because `attemptFinish` receives them all.
- **Model Execution:** MEX-82 speaks of running a step again, not the turn.
- **Worker:** WRK-59 is built.
- **Agents:** none changes. New test: the turn runs in Temporal's sandbox.
- **Concept page:** histories lapse with their retention; it says today that erasure removes them, and no code does that.

**Left out, on purpose:** comparing the tools and limits with what was captured at admission (SP-52). Within a run the pinned build and the prepared definition now hold them still; between admission and start the gap remains and stays recorded as a defect.

## Load and limits

The largest turn has 40 model steps and 80 tool calls: about 120 Activities and under 1,000 events, a fiftieth of the limit. Payloads over 128 KiB go to object storage, so a history stays near 7 MB in the worst case. These are estimates from the configured limits.

Each Activity adds a trip to Temporal and reads the attempt again. Against model calls of seconds this should not be felt; prototype 1 measures it.

**More story text is stored.** Every model step carries the whole conversation into the history, encrypted. Histories are kept three days in development, but the stored large payloads never expire (OS-8, not built). **The release environment must not write stories before TMP-3 and OS-8 are built**, or text outlives the thirty days after which it must be gone. The release environment runs no Temporal today.

## Prototypes before the plan

1. **The loop in the sandbox.** Agents' real turn, bundled for a Workflow, with stand-in Activities: does it load, does a killed Worker continue at the same step, does a recorded history replay, and what does an Activity cost in time? It would disprove B if the turn cannot be bundled or replay diverges.
2. **One trace.** Do a turn's Activities join one trace through the maintained interceptor, with the payload converter in place, and does Phoenix still show a turn as one agent run?
3. **The files read.** Do the recorded tool calls hold enough to say whether a file changed since it was read?

## Order of work

| Step | Pull request                                                                                              | Depends on           |
| ---- | --------------------------------------------------------------------------------------------------------- | -------------------- |
| 1    | The requirements above, and the concept page                                                              | the owner's approval |
| 2    | Agents' turn is proved in a Workflow sandbox                                                              | 1                    |
| 3    | The files read come from the records                                                                      | 1                    |
| 4    | Trace context reaches Activities                                                                          | 1                    |
| 5    | The turn as steps: Workflow, four Activities, `conductTurn`, the test driver; the old Activity is deleted | 2, 3, 4              |
| 6    | Calls that never ran are recorded                                                                         | 5                    |

Steps 2 to 4 can be built at the same time.

## Tests and switch-over

- About 90 calls in 16 integration files run an attempt in process. They keep doing so: only their driver changes, to call `conductTurn` with the same Activities. They stay fast, and they test the code that the Workflow runs.
- With a real Temporal: a Worker killed during a model call, during a tool call, between two steps, and close to the deadline; each ends with one passage, no call sent twice and nothing paid lost.
- A recorded history is replayed in a test, so that a change of the loop that a running turn cannot survive fails ([HEALTH-20](../repository-health/health-20-workflow-replay/ISSUE.md)).
- **Switch-over:** the Worker pins a run to the build that started it. Development databases hold nothing of value, and no release runs Temporal, so no story has to be carried over. Going back is reverting step 5.

## Risks

| Risk                                                               | Answer                                                                     |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| The loop's code must now stay the same for running turns           | Pinned builds; the replay test; a turn lasts five minutes                  |
| A model step is charged twice after a lost report                  | Its record answers first; the durable test kills the Worker at that moment |
| Slower turns                                                       | Measured in prototype 1                                                    |
| The trace of a turn falls apart and the quality evaluation with it | Prototype 2 before the plan                                                |
