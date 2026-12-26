# TURN-01 | Each model call and each tool call of a turn is its own step

**State:** Baselined

**Type:** design proposal, architecturally significant. **Standing:** approved by the owner on 2026-12-26, with histories and their stored payloads expiring within 7 days instead of being deleted when a story is erased. Reviewed twice, and three prototypes are done. Steps 1 to 7 and the first parts of step 8 are on `main`; next are the switch itself and what follows it.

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

| Alternative                                                  | For                                                                                                                                                                                                    | Against                                                                                                                                                   |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. Keep one Activity and repair the defects**              | The smallest change: store every reading of the clock, the files read and the like, and use them in a second run. No product or system requirement rules it out                                        | It is a replay made by hand, beside an engine whose job that is. Everything new that a turn holds in memory is a new defect of the same kind              |
| **B. Loop as Workflow code, each call an Activity (chosen)** | The common shape, and what the owner's decisions 0008 and 0012 say. State and time of the loop are Temporal's. `@offscreen/agents` was built for it, and prototype 1 ran its real turn there unchanged | A larger change; about 5 seconds more in the very largest turn; more story text in the encrypted history; the trace of a turn needs a new shape           |
| **C. Temporal's Vercel AI SDK plugin**                       | Least code for the model call                                                                                                                                                                          | Passes by the guarded path for money, so [decision 0008](../../../docs/decisions/0008-temporal-durable-execution.md#context) declined it; still a preview |

**What B does not give.** The prototype showed an Activity that had committed and was run again because its Worker died before reporting. The records of model calls, tool calls and publication therefore stay, and so does recovery. Little code disappears; the gain is an ordinary shape in which finished steps stay finished.

**What is lost in a crash, today and with B:**

| The Worker stops                            | Today                                                                                                                        | With B                                                           |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Between two steps, well before the deadline | The turn walks through all recorded steps again; an edit of a file read before is refused                                    | It goes on at the next step                                      |
| While the model is writing                  | The answer is lost, an estimated cost counts, the attempt fails                                                              | The same: the call may have been sent, so it is never sent again |
| While a tool runs                           | A write that was committed answers from its record, any other call runs again; a later edit of a file read before is refused | The same, without that refusal                                   |
| Close to the deadline, back before it       | Recorded replies can be refused, and the attempt fails                                                                       | It goes on                                                       |
| Back only after the deadline                | The attempt fails unless its passage was already sealed; the workspace is kept for a retry                                   | The same, also when a reply had arrived just before              |

## Final shape

```text
storyAttemptWorkflow(attemptId)                       Workflow code, no I/O
  prepared = attemptPrepare(attemptId)                Activity
  if prepared is an end: return
  outcome  = StorytellerTurnService.conduct(prepared) runs in the Workflow, over the ports below
     generate step  -> attemptModelStep               Activity: one funded model call
     invoke tool    -> attemptToolCall                Activity: one tool call, recorded
     clock          -> the Workflow's time
     cancelled      -> true once an Activity answered "withdrawn", or failed
     call refused   -> kept in a list
  attemptFinish(outcome)                              Activity: publish what was sealed, or record why it failed
```

- **`StorytellerTurnService` keeps its name and gets the loop alone.** It is a class with its steps injected: Activities in the Workflow, the same operations called directly in the in-process tests. What cannot run in a Workflow leaves it: composing the tools goes to prepare, the spans of tool calls to the tool Activity and those of refused calls to finish, and prepare gives the deadline as a number. It gathers what `attemptFinish` needs from the answers: the reason of a failure, whether the last submission was refused, the counts, and the calls that never ran.
- **`WritePassageService` becomes the two ends,** prepare (bind the execution, check what was captured, brief, compose the definition) and finish. The number of services stays; the owner approves the changed lists of services and files with the requirements.
- **A crash is not a failed passage.** Agents turns an error of a port into an end of the turn. So the service keeps the first error of an Activity, answers "cancelled" to the turn, and throws the error after it. The Workflow then ends without `attemptFinish`, and recovery decides, as today. A cancelled Workflow does the same.
- **Each Activity finds everything from the attempt id and its input,** whichever Worker runs it, and checks the execution and the permission to go on. A tool call opens what its one tool needs. Today the descriptions of the tools come from binding them to a workspace and its skills, so a model step has to do that as well; step 4 finds out whether the prepared definition can hold the schemas, which would spare it.
- **The files read travel with the turn.** `attemptToolCall` takes the list of files read and gives it back; the Workflow holds it. The records cannot tell it (prototype 3). When a tool call answers from its record, a file read by it may be missing from the list; the Storyteller is then asked to read it again, which is safe.
- **One report of an end.** The try of `attemptFinish` that changes the attempt from running to ended reports it (SP-224); a repeat finds it ended and reports nothing. If the Worker dies between the two, the report is lost and the database still holds the end. SP-228, which asked for a report after an unacknowledged commit, is retired: a repeat cannot tell whether the end was reported.
- **A repeated submission.** A submission sealed by this run is answered as accepted before the permission to go on is asked, or it would look withdrawn.
- **Two copies of one tool call.** The copy that commits its effect attaches the result to the record. A copy that was refused or changed nothing never attaches anything to a record that is already there, and answers from that record instead. Both are decided under the story's lock.
- **Activity ids are the effect key and the step id.** Without them a replay does not notice two calls that changed places (prototype 1).
- **Previews** carry the step's number beside their own, and a new try of a step starts a new batch. Readers of the preview are changed with it.
- **One trace for a turn.** No process lives as long as a turn, so none can hold its span open. `attemptPrepare` fixes the trace, the start and the number of the span `invoke_agent`, which follows from the attempt id, and returns them as plain data. Every model call and tool call is its child, and `attemptFinish` writes the span itself, with the real start and the outcome (prototype 2). [Observability](../../../packages/foundation/observability/REQUIREMENTS.md) offers this to every package. Temporal's own package for it that fits our OpenTelemetry is experimental and makes no span of the turn, so it is not used. An attempt that recovery has to end gets no span of its turn; its calls still carry the attempt id.

| Activity           | One try at most | Tries                                    | After the last try |
| ------------------ | --------------- | ---------------------------------------- | ------------------ |
| `attemptPrepare`   | 2 minutes       | 5                                        | recovery decides   |
| `attemptModelStep` | 5.5 minutes     | 3; the call's record answers each repeat | recovery decides   |
| `attemptToolCall`  | 2 minutes       | 3; the call's record answers each repeat | recovery decides   |
| `attemptFinish`    | 5 minutes       | 5                                        | recovery decides   |

All four send a heartbeat every 5 seconds and count as lost after 30, wait 5 seconds before a second try and twice as long before each next one, and are waited for when they are cancelled. No try is longer than the time that the Worker gives its work to end (WRK-20): the smallest time it accepts for that lies above 5.5 minutes, and the default of 6 minutes stays. The half minute leaves time to settle a call that lasts until the deadline of the turn.

The execution as a whole ends after the deadline of the turn, one try of a model call and one try of the end, 15.5 minutes, instead of a day. This matters when a stored payload or its key is gone: Temporal then repeats the work of the Workflow until that limit, and recovery ends the attempt. An Activity whose stored input is gone is not tried again. No call is sent again in either case.

A heartbeat that is missed while the first copy still writes ends the call as today: the second copy settles it, and the answer of the first is not used.

**What disappears:** `ModelStepsState` in its present form, `FileReadState` as memory of one process, the Activity `attemptRun` and its test cases, and the defects of the one Activity and of the second run.

## Allocation

| Responsibility                                                          | Owner                                      | Covered by              | Rejected                                             |
| ----------------------------------------------------------------------- | ------------------------------------------ | ----------------------- | ---------------------------------------------------- |
| The loop of a turn, its limits and its order of calls                   | Agents                                     | AGT-1, AGT-5, AGT-69    | Story Play: copied by the next consumer              |
| Which Activities an attempt has, and their retries                      | Story Play                                 | SP-50, new              | Worker: it is a generic host                         |
| Record, money and single send of a model call                           | Model Execution                            | MEX-2, MEX-61, MEX-82   | Temporal's history: it is not the authority on money |
| Record and single effect of a tool call                                 | Story Play                                 | SP-57                   | Agents: it stores nothing                            |
| Which files of the workspace were read                                  | Story Play                                 | new, beside SP-230      | Agents: it knows no workspace of its own             |
| Whether an attempt may go on, asked at each call                        | Story Play                                 | SP-64, SP-207           | The Workflow alone: it reads no database             |
| Numbers of the pieces of a preview                                      | Story Play                                 | SP-149                  | Model Execution: a preview is the story's            |
| A span that is written later than it began, under a number known before | Observability                              | new                     | Story Play: every durable work needs it              |
| How long histories and their stored payloads live                       | Temporal platform, object storage platform | TMP-3, OS-8 (not built) | Story Play: it is no story's rule                    |

## Requirements that change

- **Story Play:** SP-50 (steps, and what a lost Worker repeats, as in the table above), SP-149 (preview numbers), SP-228 (retired), SP-223, SP-226 and SP-227 (where the trace and the counts of a turn come from), SP-234 (one briefing for all steps), the lists of services and files. New: finished steps stay finished after the loss of a Worker, with the files read. The defect of the unrecorded calls is fixed here, because `attemptFinish` receives them all.
- **Model Execution:** MEX-82 speaks of running a step again, not the turn; MEX-81 says that its tries for an unsent call count for each try of the step.
- **Durability and recovery (system):** a paid step is never _sent_ again by itself; running it again to read its record is allowed. Today it says that such a step is never retried.
- **Worker:** a Worker of the release refuses to start with story writing while the expiry of histories and of their stored payloads is not declared, or is longer together than the bound that the privacy page states. The longest execution and one day for the deletion itself count towards it, and the sum stays within the approved seven days. It also refuses payloads that expire before an execution and its history are over, and a retention that Temporal reports differently. WRK-59 is not needed for this and stays as it is.
- **Observability:** the span named above.
- **Agents:** none changes.
- **Decision 0008 and the concept page** say that erasing a story deletes its histories, and no code does. The records are not edited; the owner decides below.

**Left out, on purpose:** comparing the tools and limits with what was captured at admission (SP-52). Within a run the pinned build and the prepared definition now hold them still; between admission and start the gap remains and stays recorded as a defect.

## Load and limits

Prototype 1 measured the largest turn, 40 model steps and 80 tool calls, with Activities that do nothing, on this computer: 725 events of 51,200 allowed; 5.1 to 5.7 seconds for the whole turn, about 45 milliseconds for each call. The usual turn has far fewer steps, and one model call takes seconds.

| Size of a tool result | History, nothing moved out                                        |
| --------------------- | ----------------------------------------------------------------- |
| tiny                  | 0.5 MB                                                            |
| 2 KB                  | 4 MB                                                              |
| 16 KB                 | 28 MB, over Temporal's warning at 10 MB, under its limit of 50 MB |

Large payloads leave the history for object storage, which the prototype did not include. The durable test of step 8 measures the largest turn with it. At 128 KiB its history came to 17.6 MB, so a payload now leaves at 32 KiB, which keeps every mix under 10 MB, the failures of repeated tries not counted.

The price is more requests to object storage, measured with its in-memory stand-in:

| Turn                                                                    | Leaves at | Writes, no Worker lost | Reads, no Worker lost | Writes, one lost | Reads, one lost |
| ----------------------------------------------------------------------- | --------- | ---------------------- | --------------------- | ---------------- | --------------- |
| 11 model steps, nine texts of 10,000 characters (assumed to be typical) | 128 KiB   | 0                      | 0                     | 0                | 0               |
| the same                                                                | 32 KiB    | 7                      | 7                     | 11               | 7               |
| 40 model steps, 80 tool calls that write and read texts of that size    | 128 KiB   | 33                     | 33                    | 60               | 33              |
| the same                                                                | 32 KiB    | 40                     | 40                    | 72               | 42              |

The cost falls on turns whose conversation lies between 32 and 128 KiB. Each replay after a lost Worker encrypts the earlier inputs again and stores every large one as a new object, which nothing uses. Nothing expires these objects yet, so OS-8 is a condition for a release.

**Open, before a release:** how long a replay takes against real object storage is not measured. Each request has one try, and a Workflow Task has 10 seconds.

After a crash Temporal waits about 10 seconds before another Worker takes over the Workflow. That setting is left as it is.

**More story text is stored.** Every model step carries the conversation into the history, encrypted. Histories are kept three days in development, but stored large payloads never expire (OS-8, not built). An erased story must not live on there, so story writing stays off in the release environment until both expiries are declared, and the Worker checks it.

**Decided by the owner:** histories are not deleted at the moment a story is erased; they lapse, encrypted until then, within 7 days for histories and stored payloads together. A new decision record replaces that sentence of 0008. The seven days become a stated bound of the system's privacy page. Deleting each history at once would add an operation of its own that can fail, and would still leave the large payloads in object storage until they expire, for text that is unreadable outside our systems and gone within the week.

## Prototypes before the plan

1. **The loop in the sandbox: done.** The real turn runs unchanged in a Workflow. After a killed Worker it goes on at the same step, and only the step in flight runs twice. Recorded times stay. A history replays; an added call fails the replay, and two changed places are noticed only with explicit Activity ids. A port that lets an error through makes the Workflow end as if the passage had failed; keeping and throwing the error solves it.
2. **One trace: done, yes.** With the real payload converter, the calls of a turn joined one trace under one agent run, also after a killed Worker. A call that ran twice shows twice; one that died with its Worker may be missing. Phoenix was not part of it: nothing sends to it today (WRK-54, WRK-55).
3. **The files read from the records: done, no.** The table holds a digest of a call's input and no path. The list travels with the turn instead.

Not shown by a prototype: the converter, pinned builds and a cancelled Workflow. The durable tests of steps 7 and 8 cover them.

## Order of work

| Step | Pull request                                                                                                                                         | Depends on           |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| 1    | The requirements above, the decision on histories and the concept page                                                                               | the owner's approval |
| 2    | Observability can write a span under a number known before                                                                                           | 1                    |
| 3    | A tool call is safe to run again: a repeated submission, two copies, the files read given and returned                                               | 1                    |
| 4    | Prepare, turn and finish are separate, still inside the one Activity; errors are kept and thrown; spans and counts come from where they will be made | 1, 2                 |
| 5    | Previews are numbered by step                                                                                                                        | 1                    |
| 6    | The Worker checks the declared expiries before it writes stories in the release                                                                      | 1                    |
| 7    | The durable tests run with the converter and the pinned builds of the real Worker                                                                    | 1                    |
| 8    | The Workflow runs the turn over four Activities; the old Activity is deleted                                                                         | 3, 4, 5, 7           |
| 9    | Calls that never ran are recorded                                                                                                                    | 8                    |

Steps 2, 3, 5, 6 and 7 can be built at the same time. Until step 8 the running system keeps its present shape.

## Tests and switch-over

- About 90 calls in 16 integration files run an attempt in process. They keep doing so with the same `StorytellerTurnService`. To be honest evidence, the driver sends every input and answer of a step through JSON and wraps errors as Temporal does.
- With a real Temporal and the real Worker's converter: a Worker killed in each row of the table under Alternatives, each with the result that the table states. No case may send a call twice or pay twice.
- A recorded history is replayed in a test, so that a change of the loop that a running turn cannot survive fails ([HEALTH-20](../repository-health/health-20-workflow-replay/ISSUE.md)).
- Step 8 adds an integration case in `apps/worker` that checks the parent of every call in the trace. Observation of Activities belongs to the app, which the tests of a package cannot import. That the trace also continues the request which began the passage needs WRK-59.
- **Switch-over:** the Worker pins a run to the build that started it. Development databases hold nothing of value, and no release runs Temporal, so no story has to be carried over. Going back is reverting step 8.

## Risks

| Risk                                                     | Answer                                                                               |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| The loop's code must now stay the same for running turns | Pinned builds; the replay test with explicit Activity ids; a turn lasts five minutes |
| A model step is charged twice after a lost report        | Its record answers first; the durable test kills the Worker at that moment           |
| The history grows past the warning                       | Measured in step 8 with the largest turn                                             |
| The trace of a turn falls apart                          | Prototype 2; a test of the Worker checks each call's parent                          |
