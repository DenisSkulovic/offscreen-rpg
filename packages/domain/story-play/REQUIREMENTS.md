# packages/domain/story-play requirements

- **ID prefix:** `SP`
- **Kind:** server package
- **Owns:** how a story goes on: starting it, the Storyteller's work on each passage, the private workspace of that work, the publication of a passage with its Library changes, what a participant can do and read, illustrations, recovery and erasure.
- **Does not own:** a story's identity, members and settings ([Stories](../stories/REQUIREMENTS.md)); profiles and writing skills ([Storyteller](../storyteller/REQUIREMENTS.md)); documents and editions ([Document Collections](../../platform/document-collections/REQUIREMENTS.md)); reading a Library at an edition, and checking and saving its changes ([Library](../library/REQUIREMENTS.md)); the agent turn ([Agents](../../ai/agents/REQUIREMENTS.md)); one model call ([Model Execution](../../ai/model-execution/REQUIREMENTS.md), [Models](../../ai/models/REQUIREMENTS.md)); money ([Usage](../../commerce/usage/REQUIREMENTS.md)); HTTP ([API](../../../apps/api/REQUIREMENTS.md)); screens ([Story Play Web](../../web/story-play/REQUIREMENTS.md)).

## Purpose

Story Play lets a story go on, one passage at a time.
A participant begins a story or chooses an option; the Storyteller looks things up in the story's Library and writes the next passage in private; the passage and its Library changes are published together, and stay as they are.
Consumers: the API (commands, reads, progress, development inspection), the Worker (writing, recovery), `@offscreen/story-play-web`, `@offscreen/stories-web` and `@offscreen/story-workbench-web` (`./schemas`), `tools/db-migrations` (`./db`).

## Promises

- **SP-P1** **One start, one story; one choice, one next passage.** However often a start, a choice or a retry is sent, by a double click, a reload or after a lost answer, it counts once. What is refused leaves nothing behind.
  For: [one start, one story](../../../docs/product/experience/story-creation.md#invariants), [one choice, one continuation](../../../docs/product/story/options-and-choices.md#invariants), [command identity](../../../docs/system/data-integrity.md#required-behavior).
- **SP-P2** **What is published stays.** A passage appears together with the changes it makes to the Library, the story's own collection of notes: both at once, or neither. It is never changed afterwards and can be read again as it was. The one exception is a text or picture that has to go because of the law or for safety, which is not built yet.
  For: [publication](../../../docs/product/storyteller/library-and-workbench.md#publication), [history is immutable](../../../docs/product/story/continuity-and-history.md#invariants), [what must go, goes everywhere](../../../docs/product/policies/privacy-and-data.md#invariants).
- **SP-P3** **Nobody pays twice, or without a limit.** Work starts only when the account's allowance, the limit on what it may spend, covers the most that the work should cost. Work that fails counts too. If a supplier charges more than was held for a call, the full amount counts. A scripted story, which is made for tests and uses no real model, never spends real money.
  For: [charges and spending](../../../docs/product/policies/charges-and-spending.md#invariants), [financial integrity](../../../docs/system/financial-integrity.md#invariants).
- **SP-P4** **Only for those who take part.** Only a participant reads or steers a story, and a right that is taken away ends it. For everybody else the story does not exist. Its words reach no other story and no log.
  For: [who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story), [story membership](../../../docs/system/identity-and-access.md#story-membership), [no private content in telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants).
- **SP-P5** **The reader is told what is true.** Whether a passage is there, being written or failed, and why, is what really is so. A picture is shown only with the passage it was made for. A refusal says what kind it is.
  For: [states](../../../docs/product/experience/reading-and-choosing.md#states), [while the Storyteller works](../../../docs/product/experience/reading-and-choosing.md#while-the-storyteller-works), [illustrations](../../../docs/product/experience/reading-and-choosing.md#illustrations), [what participants see](../../../docs/product/storyteller/library-and-workbench.md#what-participants-see), [my stories](../../../docs/product/experience/stories-home.md#my-stories).
- **SP-P6** **Written from this story, in the participant's own words.** The Storyteller gets the Story Prompt, the text a story begins with, its own instructions and the chosen option, all word for word and with nothing hidden beside them. It can look up everything the story holds at that passage.
  For: [a profile and a story's direction](../../../docs/product/storyteller/profiles-and-settings.md#a-profile-and-a-storys-direction), [nothing hidden shapes the writing](../../../docs/product/storyteller/profiles-and-settings.md#invariants), [honoring choices](../../../docs/product/storyteller/role-and-authority.md#honoring-choices), [working from the story's sources](../../../docs/product/storyteller/memory-and-research.md#working-from-the-storys-sources).
- **SP-P7** **What the Storyteller writes is a proposal.** It can read, write in its own workspace and hand in a passage. It cannot publish, spend, or give anybody a right.
  For: [what the Storyteller never decides](../../../docs/product/storyteller/role-and-authority.md#what-the-storyteller-never-decides), [the model is not an authority](../../../docs/system/data-integrity.md#invariants), [model tools](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution).
- **SP-P8** **Work that was paid for is not lost.** When a server stops in the middle of a passage, another goes on from there. After a failure, a new try finds the notes and drafts that were made, and a passage handed in with mistakes can be corrected.
  For: [admitted work survives](../../../docs/system/durability-and-recovery.md#required-behavior), [the workspace](../../../docs/product/storyteller/library-and-workbench.md#the-workspace).
- **SP-P9** **A story never hangs.** Every passage that was begun ends, in a limited time, as a passage or as a failure that can be tried again. No story holds up another, however many are written at once, and nothing grows without a limit. In this first version, every passage offers at least two ways on.
  For: [work is bounded](../../../docs/system/performance-and-capacity.md#invariants), [many people at once](../../../docs/system/performance-and-capacity.md#design-load), [continuing a story](../../../docs/product/story/options-and-choices.md#continuing-a-story), [durability bounds](../../../docs/system/durability-and-recovery.md#bounds).
- **SP-P10** **An erased story cannot be read again.** Its passages and the Storyteller's work can no longer be read, and nothing brings them back. Not erased yet are titles, options, file names, the names of collections it used, and a copy of some passages in the records; nor its Library and its Story Prompt, which others keep. Nobody can ask for an erasure yet.
  For: [erasure reaches every copy](../../../docs/system/privacy-and-data-lifecycle.md#erasure), [when an account is deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted).
- **SP-P11** **What happened can be looked up.** On the developers' own installation, a story that was started for inspection shows its developer every part of its writing, and each look is recorded. Measurements never hold a story's words. Where real participants play, nobody can look yet, although operators are to be able to.
  For: [operator investigation](../../../docs/product/experience/operator-investigation.md#required-behavior), [developer access](../../../docs/system/identity-and-access.md#operator-and-developer-access), [attempts are observable](../../../docs/system/observability-and-operability.md#telemetry), [Story Workbench Web](../../web/story-workbench/REQUIREMENTS.md).
- **SP-P12** **One engine behind every app.** The programs that serve the pages and those that write the passages use the same rules from here. A scripted story takes the same way as a live one, and a wrong setting is refused.
  For: [scripted and live are separate](../../../docs/system/financial-integrity.md#required-behavior), [engineering environment](../../../docs/system/engineering-environment.md#invariants), [API](../../../apps/api/REQUIREMENTS.md), [Worker](../../../apps/worker/REQUIREMENTS.md).

## Interface

### Offers

| Name                                                                                                                                                          | Kind      | Statements                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ----------------------------------------- |
| `.`: `createStoryPlay`, `StoryPlay` with the services below; the types `Actor`, `Mode`, `Refusal`                                                             | function  | SP-39, SP-150                             |
| `.`: `composeStoryPlayConfig` with its types                                                                                                                  | function  | SP-122, SP-202, SP-239                    |
| `start`, `choose`, `retry`                                                                                                                                    | methods   | SP-11, SP-20, SP-40                       |
| Reads of a start, its offer, a story, the list and the passages                                                                                               | methods   | SP-18, SP-90, SP-94, SP-95, SP-97, SP-200 |
| Reads of the story's Library as of a passage                                                                                                                  | methods   | SP-96                                     |
| Asking for an illustration and reading it                                                                                                                     | methods   | SP-208, SP-217                            |
| Erasing a story                                                                                                                                               | method    | SP-130                                    |
| Subscribing to a story's changes; `toNoticeChannel`                                                                                                           | methods   | SP-100, SP-101                            |
| `./worker`: the Activities, `createStoryPlayWorkerServices`, `StoryWorkflowClient`, the recovery schedule, longest times, `providerRouting`, `toWriterModels` | functions | SP-50, SP-110, SP-221, SP-242, SP-259     |
| `./workflows`: `storyAttemptWorkflow`, `storyRecoveryWorkflow`, `storyIllustrationWorkflow`                                                                   | Workflows | SP-110, SP-242, SP-212                    |
| `./inspection`: `PreviewPublisherClient`, the inspection service's types                                                                                      | class     | SP-140 to SP-149, SP-252                  |
| `./schemas`, safe in a browser: the shapes of requests, answers, refusals, routes and inspection settings, and `checkTransportSuppliers`                      | schemas   | SP-39, SP-92, SP-193, SP-202, SP-203      |
| `./db`: the ten tables and their value lists                                                                                                                  | tables    | SP-160, SP-205                            |

### Errors

A refusal is a value, `{ refused: code }`; the last three rows are thrown.

| Error                                             | Means                                                                    | What changed                                   | Statements                    |
| ------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------- | ----------------------------- |
| `invalid_request` 400                             | The input is malformed or beyond a limit                                 | Nothing                                        | SP-268, SP-208, SP-306, SP-97 |
| `allowance_used_up` 402                           | The payer has no allowance left, or never had one                        | Nothing                                        | SP-36                         |
| `not_found` 404                                   | There is no such story, passage or attempt for this actor                | Nothing, for a command sent for the first time | SP-99, SP-272                 |
| `start_conflict` 409                              | The client key belongs to another start                                  | Nothing by this request                        | SP-16                         |
| `already_chosen`, `out_of_date` 409               | The passage has another continuation, or is no longer the current one    | Nothing                                        | SP-21, SP-23                  |
| `maximum_changed` 409                             | The work may now cost more than the screen knew                          | Nothing                                        | SP-32, SP-210                 |
| `not_retryable` 409                               | The attempt named is not a failed one that may be retried                | Nothing                                        | SP-40                         |
| `not_offered` 422                                 | The passage did not offer this option                                    | Nothing                                        | SP-23                         |
| `profile_unavailable` 422                         | The Storyteller cannot be used by this actor                             | Nothing                                        | SP-12                         |
| `mode_unavailable`, `inspection_unavailable` 422  | This deployment does not offer the mode, or inspection                   | Nothing                                        | SP-122, SP-142                |
| `writing_unavailable`, `writing_paused` 503       | The platform cannot pay for work now, or this payer's spending is frozen | Nothing                                        | SP-36, SP-211                 |
| `StoryPlayUnavailable`, code `unavailable`        | Something the call needs was not available                               | Nothing                                        | SP-240, SP-271                |
| `StoryPlayOutcomeUnknown`, code `outcome_unknown` | The answer to the commit was lost                                        | Unknown; the same command tells                | SP-271                        |
| `SubscriptionLimitReached`, code `rate_limited`   | A limit of open subscriptions is reached                                 | Nothing was opened                             | SP-198                        |

### Configuration

The package reads no environment variable; a host gives these to `composeStoryPlayConfig`.

| Setting                                                                                               | Required                                         | Checked by                  | Statements                            |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------- | ------------------------------------- |
| The database, and what the host does: start work, look it up, send notices, take previews and reports | yes; look-ups, previews and reports are optional | the type                    | SP-50, SP-111, SP-180, SP-181, SP-224 |
| Deployment: `development` or `release`                                                                | yes                                              | `offscreenDeploymentSchema` | SP-122, SP-142                        |
| Writer routes: for each mode the supplier, model, prices, output limit and cap                        | at least one mode                                | `writerRoutesSchema`        | SP-31, SP-202, SP-270, SP-203         |
| Whether built-in storytellers stay in memory                                                          | yes                                              | the type                    | SP-239                                |
| Developers who may inspect                                                                            | no                                               | `inspectionConfigSchema`    | SP-140, SP-142                        |
| Where illustrations are kept and how their work starts                                                | no: there are none without it                    | the type                    | SP-211                                |
| Suppliers whose costs are corrected later                                                             | no: none is corrected without it                 | the type                    | SP-316                                |

## Required behavior

A **step** is the work toward one passage: the opening step of a start, or one continuation.
An **attempt** is one try of a step, paid for by one Usage operation.
A step's **base** is the passage it goes on from, with the Library as it stood there.
An attempt runs as one **execution**: one run of its Workflow in Temporal, on whichever Workers.
The Storyteller's **turn** is its work within an attempt: model calls and tool calls, until it submits a proposal.
The beginning of an attempt, each of these calls and its end are the **parts** of the attempt.
An attempt is **sealed** once its proposal was accepted and waits for publication, and **fenced** once it was refused for good, because its participant had lost the right to play.
Documents **at hand** are those that the next step is given in full.

### Starting a story

- **SP-11** A signed-in actor can start a story from a Story Prompt alone.
  They may add a profile revision, a storyteller prompt that replaces its instructions for this story, and as many reference Libraries as [Stories](../stories/REQUIREMENTS.md#bounds) allows.
  Nothing else is asked for, not even a title (STY-6), and nothing else that shapes the writing is added. (for SP-P6)
- **SP-268** If a storyteller prompt is blank, is beyond its bound or names no profile revision, the start is refused with `invalid_request`.
  Without it, a story would be written without the instructions its participant believes it has. (for SP-P6)
- **SP-12** Where no profile is named, the story uses the current revision of the built-in `novelist` ([default](../../../docs/product/storyteller/profiles-and-settings.md#profiles)).
  If the actor may not select the revision they name, or `novelist` is unavailable, the start is refused with `profile_unavailable`, and nothing is created. (for SP-P4, SP-P6)
- **SP-15** A start creates the story through Stories, with the actor as its only participant, and admits its opening step in one transaction, or does neither.
  Without it, a story could exist that nobody is writing, or that nobody can open. (for SP-P1, SP-P9)
- **SP-16** A start is known by its actor and client key, compared as [Stories compares creations](../stories/REQUIREMENTS.md#required-behavior).
  The same start sent again gives the same story and step, with no new effect, however the first answer was lost.
  The same key with another request is refused with `start_conflict`, and nothing changes. (for SP-P1)
- **SP-18** After a lost answer, the actor can read by the client key what became of the start: not found, being started, failed with its retry, or playable with the story to open.
  Not found means only not saved yet: the same start sent again settles it. (for SP-P1, SP-P5)
- **SP-222** The catalogue of storytellers offers each profile with its instructions, so that a participant can read and edit them before starting. (for SP-P6)
- **SP-269** What a step keeps of its settings holds neither the Story Prompt, nor the storyteller prompt, nor the profile's instructions; all three are read from Stories.
  Without it, an erasure would have further copies to find. (for SP-P10)
- **SP-17** The Story Prompt reaches the Storyteller exactly as Stories keeps it, up to the longest that [Stories](../stories/REQUIREMENTS.md#bounds) allows: never cut, normalized or rewritten ([the prompt is kept](../../../docs/product/experience/story-creation.md#invariants)). (for SP-P6)

### Continuing a story

- **SP-20** A participant who may play can continue the story by choosing one option of its current passage; the command names the passage and the option. (for SP-P1)
- **SP-21** A passage has at most one continuation.
  Once one is admitted, a command with another option of that passage is refused with `already_chosen`, and nothing changes.
  Of commands sent at the same time for one passage, exactly one is admitted. (for SP-P1)
- **SP-22** The command that admitted a continuation, sent again, gives that continuation and its present state, with no new effect, whatever has changed since: the maximum, the allowance, another step or the story's passage. (for SP-P1)
- **SP-273** Whether a command was sent before is looked up after the actor's right to play is checked, and before everything else that could refuse it; so for a choice, a start and a retry.
  Without it, a repeat could be refused for something that came later, or be answered to somebody who may no longer play. (for SP-P1, SP-P4)
- **SP-23** A new command that names a passage other than the current one is refused with `out_of_date`; then one with an option that was not offered, with `not_offered`; then SP-21 applies.
  Nothing changes, and no option of a past passage starts a step from anywhere. (for SP-P1)
- **SP-24** The continuation keeps the chosen option exactly as it was offered, and the Storyteller is given it as the attempt the participant chose ([honoring choices](../../../docs/product/storyteller/role-and-authority.md#honoring-choices)). (for SP-P6)

### Admitting a step

- **SP-30** A step is admitted together with the opening of its Usage operation, or neither happens.
  A refused command leaves nothing behind on the server: no story and no prompt. (for SP-P1, SP-P3)
- **SP-31** The cap of a step, the most it may cost, is computed by the server from the story's execution policy, for the actor's own payer account and the story's mode.
  No value from a client, prompt, profile or model sets or raises it ([who pays](../../../docs/system/financial-integrity.md#required-behavior)). (for SP-P3)
- **SP-32** A command that starts a step carries the maximum that the story view gave for it (SP-91).
  If the present maximum is higher, the command is refused with `maximum_changed`, and nothing changes.
  If it is lower or equal, the step is admitted at the present one. (no reason found)
- **SP-33** Only a current participant who may play can start a step; reading, administering or inspecting a story does not allow it ([story membership](../../../docs/system/identity-and-access.md#story-membership)). (for SP-P4)
- **SP-36** Usage's refusals become the participant's ([USG-10, USG-119](../../commerce/usage/REQUIREMENTS.md#opening-an-operation)): `allowance_used_up` for an account limit or no allowance, which never says that a one-time allowance renews; `writing_unavailable` for the platform's limit or an unknown payer; `writing_paused` for a freeze.
  Any other answer is a defect. (for SP-P3, SP-P5)
- **SP-274** The allowance alone permits a live step: no feature and no count of earlier steps limits it, however many steps a funded, unrestricted account has started.
  How fast commands may come is limited by the API ([API-27](../../../apps/api/REQUIREMENTS.md)). (inspection) (for SP-P3)
- **SP-202** One function turns the writer route of a mode into the route that Usage counts under (source `llm`, supplier, model) and the provider that carries it out.
  A step's cap is set aside for that route alone, and each model call reserves under it.
  Without it, one step's money could be booked under two suppliers. (for SP-P3)
- **SP-270** A writer route, live or scripted, that names no billing supplier is refused when the configuration is read. (for SP-P3, SP-P12)
- **SP-241** The output limit handed over with the quote of a model call is the route's, the one the quote is priced at ([MEX-194](../../ai/model-execution/REQUIREMENTS.md#required-behavior)).
  Without it, the writer could be allowed a far longer answer than the money held for it covers. (for SP-P3)
- **SP-203** `checkTransportSuppliers`, which the Worker calls at its start, refuses a mode whose route names another supplier than the one its transport bills through ([MOD-38](../../ai/models/REQUIREMENTS.md#required-behavior)).
  Without it, real spending could be booked as scripted, or the other way round. (for SP-P3, SP-P12)
- **SP-37** A step in progress in another story or another account refuses no step. (for SP-P9)
- **SP-39** Every refusal is one code of a closed set, exported with the HTTP status it is answered with ([API-41](../../../apps/api/REQUIREMENTS.md)). (for SP-P5, SP-P12)
- **SP-272** For each code, the package says whether it proves that the command started nothing, and exports the check.
  `start_conflict` does not: that key may have started something.
  `not_found` proves it only for a first sending: a start, choice or retry admitted before is not found either, once its actor lost the story. (for SP-P1, SP-P5)
- **SP-271** When the answer to a command's commit is lost, the command throws `StoryPlayOutcomeUnknown`, and the same command sent again tells what happened (SP-22).
  When Usage could not begin or finish the transaction, it throws `StoryPlayUnavailable`, and nothing changed. (for SP-P1, SP-P5)

### Retrying a step

- **SP-40** After an attempt has failed, a participant who may play can retry the step; the command names the failed attempt.
  The retry is a new attempt of the same step, from the same base, option and settings, admitted and paid for like any other. (for SP-P9)
- **SP-41** The same retry of the same failed attempt, sent again, gives the same new attempt, with no new effect. (for SP-P1)
- **SP-43** Each step has one private workspace: its first attempt creates it, and a retry goes on in it as the failed attempt left it, without preparing again ([the workspace](../../../docs/product/storyteller/library-and-workbench.md#the-workspace)). (for SP-P8)
- **SP-44** Nothing retries a step by itself, and a failed attempt never becomes another option, another base or other options.
  Without it, the participant would pay again without having asked. (for SP-P3)
- **SP-45** When an attempt fails, its Usage operation is closed as failed, and what its calls cost counts against the participant's allowance ([failed attempts count](../../../docs/product/policies/charges-and-spending.md#invariants), [USG-7](../../commerce/usage/REQUIREMENTS.md#required-behavior)). (for SP-P3)
- **SP-46** A failed attempt records why it failed, as one of the closed reasons: a work limit, the deadline, an invalid proposal, a model failure, a pause of spending or a cancellation.
  The story view shows it, so that somebody who keeps meeting the same limit does not retry blindly. (for SP-P5)
- **SP-275** When the work limit ends an attempt, the reason is an invalid proposal only if its last work was a submission refused for its content.
  A submission that did not run, because another call failed, it came with others or it was over a limit, leaves it a work limit. (for SP-P5)
- **SP-276** When a model call is refused because the payer's spending is frozen, the attempt fails as `paused`; what it spent stays counted, and it may be retried. (for SP-P3, SP-P5)

### The Storyteller's step

- **SP-50** An attempt runs as durable work in the background, started after its admission has committed.
  Whether the start worked never changes the answer to the command; recovery makes a start that was lost. (for SP-P9)
- **SP-51** An attempt runs under exactly one execution, which goes on with it when it is delivered again.
  Each model call, tool effect, submission and publication checks that, and any other execution is refused with no effect. (for SP-P2, SP-P3)
- **SP-52** An attempt runs on the settings captured when its step was opened: the profile revision with its skills, the storyteller prompt, and the references with their editions. (for SP-P6)
- **SP-335** If the story's settings change while a step is open, that neither stops nor changes its attempts, a retry included; the change governs the passages begun after it ([changing the configuration](../../../docs/product/story/configuration.md#changing-the-configuration)). (not built)
  Without it, an adjustment would throw away a passage that is being paid for, and its step could never be retried. (for SP-P6, SP-P8)
- **SP-277** If a new version of the program changed the tools, the route or the work limits that an attempt was admitted with, the attempt is refused before its first model call ([model tools](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution)); a retry is admitted under the new ones. (not built)
  Without it, an attempt goes on under rules that nobody checked for it. (for SP-P7)
- **SP-234** A step's captured settings are read once for its briefing and at most once for each check of a submission, and publishing does not read them.
  Without it, many stories written at once would each load the same long texts again and again. (for SP-P9)
- **SP-53** The Storyteller is given a bounded orientation: the Story Prompt and the instructions (the storyteller prompt, else the profile's) word for word, the latest passage, and the chosen option or the task of the opening.
  It is never given the whole Library ([working from the sources](../../../docs/product/storyteller/memory-and-research.md#working-from-the-storys-sources)). (for SP-P6)
- **SP-278** The orientation also holds the full text of every document at hand, as the Library has it at the step's base. (for SP-P6)
- **SP-54** The Storyteller can only read the story's Library and references with the four tools of the Library ([LIB-17](../library/REQUIREMENTS.md#the-storytellers-tools)); read published passages; read, write, edit, move and delete files of the step's workspace; load a skill, if its profile has any; and submit.
  No tool gives access, spends or publishes ([skills grant nothing](../../../docs/product/storyteller/library-and-workbench.md#invariants)). (for SP-P7)
- **SP-55** The Library tools of a step are bound to the story's own Library at the step's base, and to each captured reference at its captured edition, so a read gives what was committed as of the base: nothing published later, nothing of another story, and nothing of another step's workspace ([stories stay apart](../../../docs/system/identity-and-access.md#invariants), [LIB-19](../library/REQUIREMENTS.md#the-storytellers-tools)). (for SP-P4, SP-P6)
- **SP-60** An attempt sends nothing beyond its work limits ([Agents](../../ai/agents/REQUIREMENTS.md#bounds)) or after its deadline; reaching one fails the attempt. (for SP-P3, SP-P9)

### Tool calls

- **SP-57** Each tool call has an identity of its own that stays the same when it is repeated, and an effect that was committed is never applied twice. (for SP-P8)
- **SP-279** A call whose effect is unknown fails the attempt, unless it was a submission that did seal it, which is published (SP-82).
  Its record stays `unknown` unless another copy of it committed the change (SP-249), nothing repeats it, and a retry goes on from what the workspace holds. (for SP-P8, SP-P9)
- **SP-280** A call that was stopped from outside, or failed for a reason of the server, before it changed anything leaves no record and gives no answer: its part ends with an error, and it can run again.
  This does not hold when another copy of it left a record (SP-249) or the story is erased (SP-204). (for SP-P8)
- **SP-281** The error of such a call names the tool and the kind of what was thrown, never its message.
  Without it, words of the story could reach the records of Temporal. (for SP-P4)
- **SP-282** These are answers, and are recorded: a refusal, a call that found the attempt ended, a result that could not be shown to the model, and a call of a withdrawn attempt (SP-64).
  A refused call that is repeated gets the same refusal, with its named problems, for as long as the story's text is kept. (for SP-P8, SP-P11)
- **SP-283** A read that was recorded without a result runs again, and the copy that has a result stores it. (for SP-P8)
- **SP-285** Each refusal of a tool of Story Play's own says in words what to do, beside its code; the Library's tools do the same ([LIB-26](../library/REQUIREMENTS.md#the-storytellers-tools)).
  Without it, the Storyteller spends paid calls on guessing. (for SP-P8)
- **SP-229** Every field of every tool of Story Play is described, enough to use it; the Library's likewise ([LIB-25](../library/REQUIREMENTS.md#the-storytellers-tools)).
  `submit` says what each part of a proposal does, the form of a Library path, and each count and size a proposal is held to, taken from where it is enforced. (for SP-P8)
- **SP-286** The bounds of a proposal are descriptions, not constraints of the tool call.
  Without it, a call beyond one would fail as a whole, instead of being told what to correct (SP-62). (for SP-P8)
- **SP-287** `submit` says that the passage is exactly what the participant reads, without a label or heading that announces it, that it is not also published as a document, and that documents in the Library stay.
  No code rewrites the text.
  Without it, a reader finds notes to the program in the passage. (for SP-P5)
- **SP-230** One call of `write_file`, `edit_file` or `submit` takes at most 256 KiB, path and text together.
  Each of the three states that bound, and a call over it is refused so that it can be corrected. (for SP-P8, SP-P9)
- **SP-288** Every other file tool takes at most 16 KiB for one call, which holds each of its arguments at its own limit; so do the Library's tools ([LIB-28](../library/REQUIREMENTS.md#bounds)).
  Without it, a file could be written that no call could read, move or delete. (for SP-P8)
- **SP-289** One model answer may propose at most 16 tool calls, which the Storyteller is told with its limits; an answer with more has none of them run and is told so ([AGT-12](../../ai/agents/REQUIREMENTS.md)).
  An answer without a tool call is reminded to make one ([AGT-81](../../ai/agents/REQUIREMENTS.md)), up to a fixed number of times. (for SP-P8, SP-P9)
- **SP-232** `passage_read` gives at most 10,000 UTF-16 units of a text in one call, never half a character, and says where the rest begins, which a further call can ask for; `library_read` pages in the same way ([LIB-27](../library/REQUIREMENTS.md#bounds)).
  Without it, a long passage could not be read to its end. (for SP-P6)

### Submitting a passage

- **SP-61** A step ends when the Storyteller submits one proposal: the passage in Markdown, a title if it has one, the options, the workspace files to publish, the documents to remove, and the documents to keep at hand. (for SP-P7)
- **SP-290** Each option has a label that names what is attempted and, if given, what the participant's side knows of its cost and its risk ([options](../../../docs/product/story/options-and-choices.md#options)). (for SP-P5)
- **SP-62** A proposal that could not be published is refused so that it can be corrected: one answer names every problem that was found, in words, with the field and the value it is about, and nothing is sealed. (for SP-P8)
- **SP-291** An accepted proposal seals the attempt, and the seal is final.
  It never fails to publish because of what it says: every rule that could refuse it (SP-231, SP-292 to SP-298) is checked before the seal. (for SP-P2, SP-P8)
- **SP-292** Refused for its form is a proposal with a number of options outside SP-192, a size beyond its bound, an empty passage, or text that cannot be stored (a NUL character). (for SP-P8)
- **SP-293** Refused for its changes is a proposal that names a missing workspace file, or whose changes the Library finds wrong ([LIB-33](../library/REQUIREMENTS.md#checking-and-saving-changes)), the documents it keeps at hand being those expected afterwards. (for SP-P8)
- **SP-294** Refused is also whatever the Library finds wrong in the paths of the changes and in the edition they would make ([LIB-34, LIB-36](../library/REQUIREMENTS.md#checking-and-saving-changes)). (for SP-P8)
- **SP-295** A file that the Library finds to be a copy ([LIB-35](../library/REQUIREMENTS.md#checking-and-saving-changes)) is refused, naming the document that holds its text.
  Without it, the Storyteller would not know what to publish instead, and could work from the wrong one. (for SP-P6)
- **SP-296** A document published at its own path with its text unchanged changes nothing, and is accepted; a passage that changes nothing else keeps the Library's edition ([LIB-39](../library/REQUIREMENTS.md#checking-and-saving-changes)). (for SP-P8)
- **SP-297** When a missing workspace file has the path of a Library document, the refusal says that the document is already there and stays unless a changed text is published. (for SP-P8)
- **SP-298** The passage is kept by itself and is no Library document: publishing the passage's file, or a text equal to the passage, is refused with that reason.
  Without it, the Storyteller would find the same text twice, as a passage and as a note. (for SP-P6)
- **SP-231** A proposal is refused, naming the size and the bound, if its passage and documents at hand would not fit, with the Story Prompt, into what the next step can be given ([Agents](../../ai/agents/REQUIREMENTS.md#bounds)).
  Without it, the story could not go on after that passage. (for SP-P9)

### Paying for model calls

- **SP-58** Every model call goes through [Model Execution](../../ai/model-execution/REQUIREMENTS.md#required-behavior), with the story as the scope of its texts, the story's lock and `admit` (SP-207).
  What it guarantees holds here: one recorded input and deadline, one reservation, one send and one settlement; what was answered is never sent again, and what was not sent is released. (for SP-P3, SP-P8)
- **SP-332** The turn goes on only with an answer that Model Execution accepted, and with the token counts the provider reported, also when the call is repeated ([MEX-70, MEX-192](../../ai/model-execution/REQUIREMENTS.md#required-behavior)).
  Two different provider ids for one call do not stop it: the answer is used, and its cost is an estimate (MEX-14, MEX-69). (for SP-P3, SP-P8)
- **SP-207** Model Execution asks through `admit`, before a call is sent and when it is settled, whether it may go on.
  The answer is yes only while the attempt runs, nobody asked to cancel it, the story exists and the participant may play.
  It is read under the story's lock and changes nothing ([MEX-6, MEX-105, MEX-190](../../ai/model-execution/REQUIREMENTS.md#required-behavior)). (for SP-P3, SP-P4)
- **SP-69** A turn that was cancelled never goes on from a model answer that comes or is found later; what that answer cost is still settled. (for SP-P3)
- **SP-206** A live model call tells the provider the highest price it may take (`max_price`).
  A scripted one does not, because no provider stands behind it. (for SP-P3)
- **SP-299** Each recorded failure of an attempt that ran first settles the calls it left open, in the transaction that closes its operation ([MEX-18, MEX-114](../../ai/model-execution/REQUIREMENTS.md#required-behavior)).
  Without it, a call sent by a process that died would hold the money for good. (for SP-P3)

### Stopping an attempt

- **SP-64** When it is found that an attempt's participant lost the right to play, or that its story was erased, no further model or tool call begins, and calls under way settle.
  Its cost is never taken as zero, its workspace stays, and it is recorded as cancelled ([liabilities survive](../../../docs/system/financial-integrity.md#invariants)). (for SP-P3, SP-P4)
- **SP-247** An attempt that is stopped from outside, by a Worker that ends, a lost sign of life or a cancelled execution, records no end: it can run again, or recovery decides.
  Without it, a deployment would read as if the participant had lost the story. (for SP-P8)
- **SP-301** A part stopped from outside ends with the stop, whatever it was doing, and nothing of what it threw leaves it.
  If it had seen that the attempt was withdrawn, that is still recorded as cancelled. (for SP-P4, SP-P8)

### The parts of an attempt

The order of the calls is Agents' ([AGT-68](../../ai/agents/REQUIREMENTS.md#invariants)); that each call is an Activity of its own is a [decision](../../../docs/decisions/0008-temporal-durable-execution.md#decision).

- **SP-242** The beginning of an attempt, each of its calls and its end run apart: after the loss of a Worker, no part whose result the execution has recorded runs again.
  Without it, every restart of a Worker walks through the whole turn again, and paid work can be lost on the way. (for SP-P8)
- **SP-243** An answer that the execution has taken in time stays taken: after the loss of a Worker, only work that has not begun is measured against the deadline.
  Without it, an answer that was paid for is refused because less time is left than when it came. (for SP-P8)
- **SP-244** After the loss of a Worker, the Storyteller can change a file that it had read and that has not changed since.
  A read answered from its record is the exception: the file may have to be read again.
  Without it, its next edit is refused, although it knows the file. (for SP-P8)
- **SP-245** Every model call of a turn is given the instructions and the first message that were composed once, when the attempt began.
  Without it, a call on another Worker could be told something else than the calls before it. (for SP-P6)
- **SP-246** If a part of an attempt still ends with an error after its last try, the turn records no failure: the attempt stays as it is, and recovery ends it (SP-112).
  Without it, a turn that does not know what its last call did would decide how the attempt ended. (for SP-P8)
- **SP-248** A submission that this execution has already sealed is answered as accepted when its call runs again, before the permission to go on is asked.
  Without it, the sealed attempt, which is no longer running, would look withdrawn. (for SP-P8)
- **SP-249** A tool call can run twice at once, when its first Worker was taken for lost.
  Both copies then give one answer: that of the copy that made the change or, if none did, of the one recorded first (exceptions: SP-266, SP-279 to SP-283).
  Without it, a refused copy could answer for a change that is made. (for SP-P8)
- **SP-266** If one copy of a tool call has made its change and has not stored its answer yet, the other copy answers with a plain success.
  Without it, the other copy would have to wait, or refuse a change that is made. (for SP-P8)
- **SP-264** In Temporal, each model call is named by its number in the turn, and each tool call by its own identity (SP-57).
  Without it, a new version of the program that makes two calls in another order would give one the recorded answer of the other. (for SP-P8)
- **SP-337** A change that would ask a recorded execution of the attempt, recovery or illustration Workflow for another part than it recorded, under another name or in another order, fails a test.
  Without it, a build that carried on such an execution would stop it where it stands, with paid work in it. (for SP-P8)
- **SP-261** A cancelled execution ends only when the part it was running has ended.
  Without it, recovery could end an attempt while its model call is still being answered. (for SP-P8)
- **SP-263** If a stored payload of the execution that a part needs is gone, the part is not tried again, and no model call is sent again for it.
  Without it, a loss that is final would be tried as if it could pass. (for SP-P3, SP-P9)
- **SP-250** When a turn ends, each tool call that was proposed and never ran is recorded once as not invoked, under its place in the turn; a tool that does not exist is recorded as `unknown`.
  This includes the calls of an answer thrown away, as far as [MEX-72](../../ai/model-execution/REQUIREMENTS.md#required-behavior) hands them back.
  Without it, a developer misses them. (for SP-P11)

### The workspace

- **SP-71** What is in a workspace, given to or answered by a model, or recorded of a tool call is never shown to a participant or to another story, and is no part of the story until it is published ([the model is not an authority](../../../docs/system/data-integrity.md#invariants)). (for SP-P4, SP-P5)
- **SP-72** Each change of a workspace is kept as a revision that never changes, in the same commit as the record of its call, so that the workspace can be read as it was at any point of the step. (for SP-P11)
- **SP-73** Once its step has published, a workspace takes no change.
  Without it, the record would show work that was no part of the passage. (for SP-P11)
- **SP-74** A workspace holds only the work of its own step; what the Storyteller keeps for later passages is published to the Library.
  A possibility is published there written as a possibility, never as something that happened. (inspection)
  Without it, the next passage would not find it, or take it for a fact. (for SP-P6)
- **SP-333** A path in a workspace is relative: a leading slash or `./` names the same file, and a folder exists only through its files.
  Without it, the Storyteller writes one file and hands in another. (for SP-P8)

### Publication

- **SP-80** A sealed attempt is published only by its own execution, while the participant who asked for it may still play, and when Usage reports its operation clear, all checked in the publishing transaction.
  An operation that is not clear is an error, never something to wait for. (for SP-P3, SP-P4)
- **SP-302** Publishing closes the attempt's Usage operation as delivered, in its own transaction, and writes nothing else about money. (for SP-P3)
- **SP-81** Publishing saves at once the passage with its title and options, the Library changes as one new edition ([LIB-37](../library/REQUIREMENTS.md#checking-and-saving-changes)), the documents at hand, and the end of the step and attempt, or none of them. (for SP-P2)
- **SP-82** A step publishes at most once; a repeated publication, also by two recovery passes at once, gives the passage that is there.
  A sealed attempt is published as it was sealed, never written anew, also when an answer was lost.
  Only a cancellation or a lost right ends it otherwise (SP-85, SP-131). (for SP-P2, SP-P8)
- **SP-83** Passages are numbered from 1 in the order they are published; a step's passage has the number after its base. (for SP-P2)
- **SP-84** Each passage keeps the profile revision it was written under and the Library edition it published ([history](../../../docs/product/story/continuity-and-history.md#history)). (for SP-P2)
- **SP-85** If the participant who asked for a passage may no longer play, it is not published, and its attempt is fenced, which reads as cancelled.
  It never revives, even if the right comes back; whoever may play can retry the step.
  A right that was lost and given back between two checks is not noticed yet ([STY-43](../stories/REQUIREMENTS.md)). (for SP-P4)

### Reading a story

- **SP-90** A participant who may read can read the story view: the current passage in full, and the state of its continuation, which is none, being written with what the Storyteller does now, or failed with the reason (SP-46) and its retry.
  Work under way or failed never takes the place of the latest passage in any read. (for SP-P5)
- **SP-89** Before passage 1 is published, the story view has no passage and gives the state of the opening step in the same words.
  A view that cannot be read whole fails, and says nothing half known. (for SP-P5)
- **SP-91** Where a control would start a step, the story view carries that step's maximum (SP-32). (no reason found)
- **SP-92** What the Storyteller does now (searching, reading, drafting, revising, submitting) is taken from the committed records of the attempt; nothing is reported that did not happen ([while the Storyteller works](../../../docs/product/experience/reading-and-choosing.md#while-the-storyteller-works)). (for SP-P5)
- **SP-94** A participant can read the story's passages, newest first, in pages, each with a cursor for older ones.
  An entry has the passage's number, title, a preview, its options and when it was published. (for SP-P2)
- **SP-95** A participant can read one passage by its number exactly as it was published: text, title, options, the option chosen from it, and what it was published with (SP-84).
  No later change of the story alters it, and its options start nothing. (for SP-P2)
- **SP-96** A participant can read the story's Library as of any passage: the list of its documents, one version of a document, and its versions up to that passage.
  Every document it held by then is shown ([what participants see](../../../docs/product/storyteller/library-and-workbench.md#what-participants-see)), as the Library reads the edition published with that passage ([LIB-4, LIB-9, LIB-10](../library/REQUIREMENTS.md#required-behavior)). (for SP-P5)
- **SP-306** A cursor of the Library list that the Library answers as invalid at the passage's edition ([LIB-6](../library/REQUIREMENTS.md#listing-documents)) is refused with `invalid_request`. (for SP-P4, SP-P5)
- **SP-307** Each version of a document is given with the passage it came with; one that is older than passage 1, from the Library's beginning, is given with passage 0. (for SP-P2)
- **SP-97** A signed-in actor can read the list of their stories in pages, newest membership first: each with its title, its state (being started, opening failed with its retry, or playable) and the name of its profile ([my stories](../../../docs/product/experience/stories-home.md#my-stories)).
  A cursor that is malformed or somebody else's is refused with `invalid_request`. (for SP-P4, SP-P5)
- **SP-233** A full page of the story list takes no more database reads than a page of one story, and reads no storyteller prompt.
  Without it, the home page of many people at once would keep the database busy. (for SP-P9)
- **SP-200** Before a start, a signed-in actor can read the most that a start in a mode would cost, which the start must repeat (SP-32).
  A value that is no mode is refused with `invalid_request`, and a mode that is not offered with `mode_unavailable`. (no reason found)
- **SP-98** No read admits, starts, retries, spends or changes anything ([reading is not steering](../../../docs/product/story/options-and-choices.md#invariants)). (for SP-P1, SP-P3)
- **SP-99** Each read and command checks the actor's present membership before it reads what is protected.
  A story that is missing and one the actor may not read are both answered `not_found`, with nothing that tells them apart. (for SP-P4)

### Illustrations

The generator is [Images](../../ai/images/REQUIREMENTS.md); the image job is [Model Execution's](../../ai/model-execution/REQUIREMENTS.md#image-jobs).

- **SP-208** A participant who may read and play can ask for an illustration of a published passage.
  A missing, erased or foreign story, a passage that is not published, and an actor without both rights get `not_found`; a malformed request gets `invalid_request`. (for SP-P4, SP-P5)
- **SP-209** A passage has at most one live illustration, pending or shown; asking again gives that one and opens nothing.
  A failed one is not live, and asking again makes a new one. (for SP-P1)
- **SP-210** A request for an illustration carries the maximum that the passage read gave: what the generator of the story's mode asks for an image ([MEX-164](../../ai/model-execution/REQUIREMENTS.md#image-jobs)), given only to an actor who may play.
  A request with another amount is refused with `maximum_changed` and the present one, and opens nothing. (no reason found)
- **SP-211** The story's mode decides the generator (SP-120).
  A mode without one is refused with `writing_unavailable`, and no other generator takes its place. (for SP-P3)
- **SP-309** `composeStoryPlayConfig` offers a generator only for the scripted mode in development, and none for the live mode. (inspection)
  Without it, a live story would show an invented picture, or send its passages to a supplier before that is [decided](#questions-for-the-owner). (for SP-P3, SP-P12)
- **SP-310** The scripted image is complete half a second after it was asked for: long enough to pass through each state, and no wait for a developer or a test.
  It serves only them. (no reason found)
- **SP-212** A request that is admitted opens, in one transaction, one funded operation with one allocation, one attempt and a deadline, the image job ([MEX-28](../../ai/model-execution/REQUIREMENTS.md#image-jobs)) and the illustration's record.
  Usage's refusals reach the participant as for a step (SP-36).
  The Workflow starts after that; a start that fails is no refusal (SP-221). (for SP-P1, SP-P3)
- **SP-213** A read of a passage says, when the story's mode has a generator, whether its illustration is none, failed, pending or shown with its size; otherwise it says nothing of illustrations. (for SP-P5)
- **SP-214** An image job may go on while its illustration's record is there, the story is live, the requester may still play and the passage is published.
  It must stop when the requester lost that right or the passage is missing, and is told `gone` when the record or its story is erased. (for SP-P4, SP-P10)
- **SP-312** The image job takes the story's lock where it changes something of the story.
  Without it, an image could appear in a story that is erased at that moment. (for SP-P10)
- **SP-215** A job that ends without an image makes its illustration failed, with the job's reason ([MEX-45](../../ai/model-execution/REQUIREMENTS.md#image-jobs)); one whose submission has an unknown outcome costs its quote.
  A Workflow that starts again never submits a second job. (for SP-P3, SP-P5)
- **SP-216** An illustration is shown only when its story is live, Usage reports the delivery clear, and the stored image is recorded ([MEX-43, MEX-136](../../ai/model-execution/REQUIREMENTS.md#image-jobs)); otherwise it fails, and its operation is closed as failed.
  Nothing of it is written after an erasure. (for SP-P3, SP-P5)
- **SP-313** What the generator is asked is made from the text of the published passage when it is sent, and is never stored; for a text that is erased, missing, damaged or blank there is none.
  Without it, a copy of the passage would outlive the story. (for SP-P5, SP-P10)
- **SP-217** A participant who may read, checked anew, can read the image of a shown illustration with its content type.
  All else is `not_found`: a missing, erased or foreign story, an illustration that is pending, failed or another passage's, a malformed request, and stored bytes that are not those recorded. (for SP-P4, SP-P5)
- **SP-240** When the image cannot be read for now ([MEX-59](../../ai/model-execution/REQUIREMENTS.md#image-jobs)), the read fails with `StoryPlayUnavailable`, never `not_found`.
  Without it, a reader would be told that a picture is gone that is only late. (for SP-P5)
- **SP-218** Erasing a story deletes its illustration records and hands their images over to be deleted ([MEX-47](../../ai/model-execution/REQUIREMENTS.md#image-jobs)), in the same transaction.
  A job under way ends as `gone` and closes its operation. (for SP-P3, SP-P10)

### Progress

- **SP-100** An open browser can subscribe to the changes of a story.
  A notice names the story and nothing else, and the browser then reads the story ([what a response carries](../../../docs/system/privacy-and-data-lifecycle.md#what-a-response-carries)). (for SP-P4, SP-P5)
- **SP-101** A subscription checks the right to read when it is opened and before each read it prompts, and closes when the right is lost ([story membership](../../../docs/system/identity-and-access.md#story-membership)). (for SP-P4)

### Recovery

- **SP-110** A pass that runs at a fixed interval starts admitted attempts that were not started.
  Of an attempt whose execution has ended, it settles the calls it left open, then publishes it if it is sealed, and otherwise ends it as failed (SP-112). (for SP-P8, SP-P9)
- **SP-111** An execution counts as ended only when the engine says so, or when its longest time is over and the engine does not know it.
  A lookup that fails changes nothing but the time of the examination ([unknown outcomes](../../../docs/system/durability-and-recovery.md#required-behavior)). (for SP-P8)
- **SP-115** Recovery sends, repeats and retries no model call: it settles an open one from the records ([MEX-18](../../ai/model-execution/REQUIREMENTS.md#required-behavior)), and it never starts an attempt again that has run. (for SP-P3)
- **SP-112** An attempt whose execution ended without a seal fails once its open calls are settled: for its deadline when it ran past it, otherwise as a model failure, and it may be retried.
  A tool call of unknown effect does not hold it up. (for SP-P9)
- **SP-113** An attempt that was not started in time is ended as failed only with proof that no execution ran it.
  Without it, an attempt that is being written could be ended from outside. (for SP-P8)
- **SP-114** A pass that does not finish within its time ends, so that it never keeps the next one from running. (for SP-P9)
- **SP-116** A pass takes the unfinished attempts that have waited longest since they were last examined, or since their admission, and equal ones by their id.
  None is examined again while another has waited longer, whatever came of it.
  Without it, attempts that cannot be ended would hold up all others. (for SP-P9)
- **SP-314** The time of an examination is recorded just before it, apart from every time that a deadline is judged by, and changes nothing else.
  The attempts that a pass did not reach keep their place. (for SP-P9)
- **SP-221** The recovery pass starts the Workflow of every pending illustration job again ([MEX-50](../../ai/model-execution/REQUIREMENTS.md#image-jobs)), so that a start that was lost is made good.
  One that is running is left alone. (for SP-P9)
- **SP-315** The recovery pass deletes images that were given up ([MEX-48](../../ai/model-execution/REQUIREMENTS.md#image-jobs)).
  Without it, the pictures of an erased story would stay. (for SP-P10)
- **SP-316** For the suppliers its host names, the recovery pass corrects estimated costs ([MEX-55](../../ai/model-execution/REQUIREMENTS.md#image-jobs)).
  Without it, an account goes on being charged a guess. (for SP-P3)
- **SP-317** The other tasks of a pass run beside the recovery of attempts, and what becomes of one changes nothing for the rest.
  Without it, a store or supplier that does not answer would hold up every story. (for SP-P9)

### Execution modes

- **SP-120** A story is live, with a real model provider, or scripted, without any provider; its mode is fixed at its start and holds for every later step.
  A started story whose mode is not recorded is a defect that fails what asked for it; no mode is assumed. (for SP-P3)
- **SP-121** Both modes take the same way through authorization, admission, durable execution, reservation, sending, settlement and publication; only the model behind it differs. (for SP-P12)
- **SP-122** The scripted mode is offered only in the development deployment and where it is configured.
  A mode that is not configured is refused with `mode_unavailable`, and no other takes its place. (for SP-P3, SP-P12)

### Storytellers in memory

- **SP-239** Within one process, every service reads a pinned storyteller through one Storyteller instance, which keeps the built-in ones in memory ([STL-48](../storyteller/REQUIREMENTS.md#required-behavior)) exactly when the host's `cacheBuiltinStorytellers` is on.
  Without it, many stories written at once would each load the same long texts from the database. (for SP-P9)

### Erasure

- **SP-130** One operation erases what Story Play holds of a story, by erasing the story's scope in the [store of texts](../../foundation/text-versioning/REQUIREMENTS.md#stored-texts) (TV-35): each passage, workspace revision, model input and output and tool record then reads as erased.
  Nothing takes its place, and an erased text is never revived (TV-40). (for SP-P10)
- **SP-318** The erasure also reaches what a participant or the Storyteller wrote outside those texts: the titles and options of passages, the paths of files and of documents at hand, the proposals of attempts, and the names of reference Libraries that a step keeps. (not built)
  Without it, an erased story still tells what it was about. (for SP-P10)
- **SP-204** Work of an erased story that ends after the erasure is settled as any other, and none of its text is stored readable or returned.
  This holds whether or not the attempt saw a request to cancel, and also for a write that did not know of the erasure. (for SP-P3, SP-P10)
- **SP-319** After an erasure, a model call is settled without its result, and the attempt fails as cancelled; an input is neither stored nor sent; a tool result is recorded without its text, and the Storyteller is told `cancelled`; a workspace change is not committed; a publication is refused. (for SP-P10)
- **SP-320** From the erasure on, nobody is given one of the erased texts, or a piece of a preview, in any read, inspection or stream.
  A piece of a preview that was given before is not called back. (for SP-P10)
- **SP-131** The erasure asks a running attempt to cancel (SP-64), which then fails as cancelled and closes its operation.
  It ends every other unfinished attempt itself, settling its open calls and closing its operation in the transaction that erases.
  If that cannot commit, nothing is erased, no attempt changes, and the caller can repeat it. (for SP-P3, SP-P10)
- **SP-322** Financial records stay after an erasure, and no settlement needs a text that is erased. (for SP-P3, SP-P10)
- **SP-334** A text or image that must go because of the law or for safety goes from every story: passages, workspaces, records, Library and illustrations ([what must go](../../../docs/product/policies/privacy-and-data.md#invariants)).
  The story says that something was removed, and the Storyteller is no longer given it. (not built)
  Without it, a text that nobody may keep lives on. (for SP-P2, SP-P10)

### Development inspection

- **SP-140** In the development deployment, a developer on the configured list can inspect a story that was opened for inspection when it started: for each step its attempts with their state and reason of failure, model calls with inputs and outputs, tool calls in the order they were recorded, workspace revisions with their differences, published changes and cost. (for SP-P11)
- **SP-336** In the differences of SP-140, the lines that replace others come after the lines they replace.
  Without it, a reader could take the new text for the old one. (for SP-P11)
- **SP-141** That the developer is on the list, that the story was opened for it and that the developer may read it is checked for every inspection read and every batch of a stream.
  A preview is refused as well once the story is erased (SP-320). (for SP-P4, SP-P11)
- **SP-323** Each disclosure is recorded in the audit before it is given; if it cannot be recorded, it is withheld, and the story is not affected. (for SP-P11)
- **SP-142** Outside the development deployment there is no inspection, read or stream, and a start that asks for it is refused with `inspection_unavailable` ([trust boundaries](../../../docs/system/security-boundaries.md#trust-boundaries)). (for SP-P4)
- **SP-143** Inspection gives no right to start, retry, spend, publish, recover or cancel. (for SP-P11)
- **SP-145** Each inspected attempt says of its model calls and its tool calls whether they are `recorded` or `not applicable`, when it has not run.
  Each stored text it shows is `present`, `erased` or `corrupt`.
  Without it, a text that is withheld or damaged would look like an empty one. (for SP-P11)
- **SP-146** Each inspected step gives the settings it was created with: their revision, the profile's id and revision, whether the story has its own storyteller prompt (never its text), the mode, and the passage it published. (for SP-P11)
- **SP-147** A developer can read the Library changes of one published passage, in the pages the Library gives the changes of its edition ([LIB-13](../library/REQUIREMENTS.md#reading-changes)). (for SP-P11)
- **SP-148** A developer can follow a story as a stream, whose first event names the story and the developer, with one event after each committed change (SP-180).
  Each event is checked and audited (SP-141, SP-323), and a denial ends the stream. (for SP-P11)
- **SP-149** A live preview (SP-181) comes in batches, and its pieces are numbered from 1 within their model call.
  Each batch names that call and its first and last piece, so that pieces lost before a later one of that call show as a gap.
  Without the call, two Workers of one attempt would both count from 1. (for SP-P11)
- **SP-252** When a model call is tried again, its pieces are numbered from 1 again and begin a new batch.
  If the first pieces of the new try are lost, its numbers can follow on from the old ones, and the two are joined.
  Without the new batch, the text of two tries would read as one. (for SP-P11)

### Attempt telemetry

The spans follow the OpenTelemetry conventions for generative AI where one names the fact.
The spans of model calls are [Model Execution's](../../ai/model-execution/REQUIREMENTS.md#best-effort) (MEX-53).

- **SP-223** The turn of an attempt has a span `invoke_agent storyteller` of the scope `offscreen.story-play`, a child of the span that is active when the attempt is prepared.
  Its model calls are children of it, and so is one span `execute_tool <tool>` for each tool call that it invokes. (for SP-P11)
- **SP-324** The span of a turn carries the attributes of the table below, and the status of an error when the turn failed.
  The Collector lets in only declared names, so an attribute with another name is lost with its whole span ([OBG-4](../../../infra/platform/observability/dev/REQUIREMENTS.md)). (for SP-P11)
- **SP-325** The span of a tool call carries the attributes of the table below, and the status of an error unless the call was `ok`. (for SP-P11)
- **SP-225** The model calls of an attempt are given the ids of its story and attempt to carry ([MEX-85](../../ai/model-execution/REQUIREMENTS.md#best-effort)), and each tool span carries them too, so that every span of an attempt is found by either. (for SP-P11)
- **SP-226** A call that Agents refuses without invoking it ([AGT-80](../../ai/agents/REQUIREMENTS.md)) has a tool span too, with the outcome `recoverable` and the code of the refusal. (for SP-P11)
- **SP-224** When an attempt is published or fails, the part that brought it there, be it its turn, a later publication, recovery or an erasure, gives the host one report, and no other gives one.
  It holds only the ids, the kind of step, the mode, the outcome, a failure's reason and the totals of SP-227. (for SP-P11)
- **SP-227** The report carries the totals that Usage holds at that moment: the calls sent or possibly sent, the tokens and cost settled, and how many costs are estimates.
  When the end of the turn ended the attempt, it also counts the tool calls and refused calls of the whole turn, also when several Workers ran it. (for SP-P11)
- **SP-327** Making a report waits at most 5 seconds for its reads and for the host.
  Without it, telemetry that hangs would hold up the end of a story's work. (for SP-P9)
- **SP-253** An attempt whose turn ended has one span `invoke_agent storyteller` for the whole turn, whichever Workers ran it, with the attributes and the parent of SP-223 and all its model and tool calls as children.
  Without it, one turn would lie in as many traces as it had parts. (for SP-P11)
- **SP-254** When recovery or erasure ends an attempt, no span of its turn is written; its calls are still found by the attempt they carry (SP-225).
  Without it, a developer who misses the span would look for a fault in the telemetry. (for SP-P11)
- **SP-255** The spans of refused calls (SP-226) are written when the turn ends, each with the time of its refusal.
  Without that time, all refusals would seem to have come at the end. (for SP-P11)
- **SP-257** If a part finds that the attempt it was to end has already ended, it gives neither a report nor a span, because it cannot know whether another one did.
  Without it, one end could be counted twice; if a report was lost, the end is still in the database (SP-182). (for SP-P11)

| Attribute                                           | On   | Value                                                                                  |
| --------------------------------------------------- | ---- | -------------------------------------------------------------------------------------- |
| `gen_ai.operation.name`                             | both | `invoke_agent` or `execute_tool`                                                       |
| `gen_ai.agent.name`                                 | turn | `storyteller`                                                                          |
| `offscreen.story.id`, `offscreen.story.attempt.id`  | both | the ids (SP-225)                                                                       |
| `offscreen.story.step.kind`, `offscreen.story.mode` | turn | the kind of step, the mode                                                             |
| `offscreen.story.attempt.outcome`                   | turn | `published`, `failed`, or `left` to another owner or a later publication               |
| `offscreen.story.attempt.reason`                    | turn | the reason, when it failed or was left                                                 |
| `offscreen.story.turn.code`                         | turn | how the turn ended (AGT-45), when it ran                                               |
| `gen_ai.tool.name`                                  | tool | the tool, `unknown` when it was not offered                                            |
| `offscreen.tool.ordinal`, `offscreen.tool.outcome`  | tool | its place in the turn, its outcome ([AGT-15, AGT-16](../../ai/agents/REQUIREMENTS.md)) |
| `error.type`                                        | tool | the code of a refusal or failure                                                       |

### What the package gives out

- **SP-150** The package exports exactly the names of [its entries](#offers), and nothing else. (for SP-P12)

## Services

Story Play is these twenty-three services ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). More than four, because they differ in consumer (participants, the Worker's attempt, the recovery schedule, developers, the image job), in transaction (admission, publication, ending an attempt, a tool call) and in size: no reader could hold them as a few. `ToolCallRunService` and `TurnRecordService`, in `tool-calls/`, stand here for a short time: the record of tool calls moves to Agents.

| Service                          | Responsible for                                                                                                                    | Statements                                                                                                               | May call                                                                   | Not its job                                                           |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `StoryAccessService`             | Who may read and play a story, the story's lock, everything read from Stories, and the story's recorded mode and inspection choice | SP-33, SP-99                                                                                                             | none                                                                       | Money, attempts and what a captured configuration means               |
| `SpendingService`                | What an attempt may draw: the finance transaction, the Usage operation and the model calls paid from it                            | SP-30, SP-36, SP-271, SP-274                                                                                             | `StoryAccess`                                                              | Deciding whether a step may be written                                |
| `StepAdmissionService`           | Opens a step of a story and admits an attempt at it, once                                                                          | SP-21 to SP-24, SP-31, SP-32, SP-37, SP-40, SP-41, SP-44, SP-120, SP-122, SP-197, SP-200, SP-202, SP-222, SP-269, SP-273 | `StoryAccess`, `Spending`, `TurnRecord`                                    | Creating a story or starting the Workflow                             |
| `StoryCommandService`            | A participant's paid commands: start, choose and retry                                                                             | SP-11, SP-12, SP-15 to SP-17, SP-20, SP-268                                                                              | `Spending`, `StepAdmission`                                                | What a step is made of                                                |
| `AttemptService`                 | An admitted attempt's whole life: one execution, permission to go on, its end and the report of it                                 | SP-45, SP-46, SP-64, SP-182, SP-207, SP-224, SP-227, SP-257, SP-276, SP-299, SP-327, SP-332                              | `Spending`, `StoryAccess`                                                  | What is written or published                                          |
| `WritePassageService`            | The two ends of an attempt: prepares it for its turn, and finishes it by publishing what was sealed or recording why it failed     | SP-50 to SP-52, SP-223, SP-226, SP-245, SP-253 to SP-255, SP-277, SP-324, SP-335                                         | `Attempt`, `Briefing`, `ModelStep`, `ToolCall`, `Publication`              | The turn between the two ends; attempt states                         |
| `BriefingService`                | What the Storyteller is told and given for one attempt                                                                             | SP-53, SP-55, SP-234, SP-278                                                                                             | `Library`, `StoryAccess`                                                   | Conducting the turn                                                   |
| `StorytellerTurnService`         | The loop of one prepared turn until it is sealed or runs out, over the steps it is given; it runs in the Workflow                  | SP-60, SP-243, SP-244, SP-246, SP-275                                                                                    | none                                                                       | What a step does, and any reading or writing                          |
| `ModelStepService`               | One paid model step of a turn and what its answer causes                                                                           | SP-58, SP-69, SP-181, SP-203, SP-206, SP-241, SP-331                                                                     | `Attempt`, `Spending`, `ToolCall`                                          | Running tools                                                         |
| `ToolCallService`                | The tools of a turn, and each call of one: its attempt, its permission and its span                                                | SP-54, SP-57, SP-225, SP-229, SP-248, SP-280 to SP-282, SP-285, SP-325                                                   | `Attempt`, `ToolCallRun`, `TurnRecord`                                     | What any one tool does                                                |
| `ToolCallRunService` (not built) | Runs one permitted call once and gives every copy of it one answer                                                                 | SP-249, SP-266, SP-279, SP-283                                                                                           | none                                                                       | Deciding whether a call may run; what any one tool does               |
| `TurnRecordService` (not built)  | Writes what a turn did where no call is run: its opening, a change committed elsewhere, calls that never ran                       | SP-250                                                                                                                   | none                                                                       | Running or answering a call                                           |
| `WorkspaceService`               | A step's private files                                                                                                             | SP-43, SP-71 to SP-74, SP-230, SP-288, SP-333                                                                            | `StoryAccess`, `TurnRecord`                                                | Recording a call that writes nothing                                  |
| `LibraryService`                 | A participant's reads of a story's Libraries as of a passage, and a passage's documents at hand                                    | SP-96, SP-306, SP-307                                                                                                    | `LibraryReading` (of Library), `StoryAccess`                               | Reading an edition; committing one; the Storyteller's reads (Library) |
| `SubmissionCheckService`         | Whether a submission could publish, judged against the workspace and the Library it would publish over                             | SP-61, SP-62, SP-192, SP-193, SP-231, SP-291 to SP-295, SP-297, SP-298                                                   | `Workspace`, `LibraryReading`, `LibraryChange` (of Library), `StoryAccess` | Sealing or writing anything                                           |
| `PublicationService`             | What publishing a sealed proposal writes, and the published passage a tool reads                                                   | SP-80 to SP-85, SP-232, SP-296, SP-302                                                                                   | `Attempt`, `SubmissionCheck`, `LibraryChange` (of Library), `StoryAccess`  | Judging a submission; committing the edition; ending an attempt       |
| `RecoveryService`                | The periodic pass that starts, finishes or ends what was left behind                                                               | SP-110 to SP-116, SP-199, SP-221, SP-314 to SP-317                                                                       | `Attempt`, `Publication`                                                   | Sending or repeating a model call                                     |
| `StoryErasureService`            | A story's end: everything of it is erased or closed, together                                                                      | SP-130, SP-131, SP-204, SP-318 to SP-320, SP-322, SP-334                                                                 | `StoryAccess`, `Attempt`                                                   | How one content is erased                                             |
| `StoryReadingService`            | A participant's reads of a story: view, list, passages, a start's state and offer                                                  | SP-18, SP-89 to SP-92, SP-94, SP-95, SP-97, SP-98, SP-233                                                                | `StoryAccess`, `Illustration`, `StepAdmission`                             | Library reads and changes                                             |
| `ProgressService`                | This process's open subscriptions and the notices that reach them                                                                  | SP-100, SP-101, SP-180, SP-198                                                                                           | `StoryAccess`                                                              | Sending a notice to other processes                                   |
| `InspectionService`              | The development view of a story, audited, with its streams                                                                         | SP-140 to SP-149, SP-252, SP-300, SP-323                                                                                 | `StoryAccess`, `Spending`, `LibraryReading` (of Library)                   | Changing the story                                                    |
| `IllustrationService`            | A participant's illustrations: asking, reading, restarting and discarding                                                          | SP-208 to SP-213, SP-217 to SP-219, SP-240, SP-309, SP-310                                                               | `StoryAccess`, `Spending`                                                  | Generating, storing or charging the image                             |
| `IllustrationAnswerService`      | What the story answers to the image job                                                                                            | SP-214 to SP-216, SP-312, SP-313                                                                                         | `StoryAccess`                                                              | Asking for a job                                                      |

Stored texts are the text store's, not Story Play's rows: a repository keeps a text's id, and the service that needs the words asks `TextStoreService` of `@offscreen/text-versioning`, which its constructor receives as `texts`. No service of Story Play stands between them, because it would only forward. Likewise only `StoryAccessService` reads from Stories; `StoryCommandService` alone also creates there.

These have five or six constructor dependencies:

- `StoryAccessService`: Six: `db` opens the transactions, `stories`, `members`, `captures` and `receipts` are what Stories says of a story, and `settings` is what Story Play recorded of it at its start; every other service asks about a story here.
- `StepAdmissionService`: Five: `access` locks and reads the story, `records` writes the step and its attempt, `turns` opens the turn the attempt's row refers to, which belongs to admission, `spending` sets the cost aside, and `settings` are the policy and routes.
- `StoryCommandService`: Five: Stories creates the story from a profile pin that Storyteller finds (`creation`, `profiles`); `spending`, `steps` and `host` are the transaction, the step and the launch every command ends in.
- `WritePassageService`: Five: `attempts` begins, reads and fails, `briefing` says what the Storyteller is told, `toolCalls` describes its tools, `modelStep` refuses a mode this Worker has no route for, and `publication` publishes.
- `BriefingService`: Five: `records`, `texts` and `library` are the three sources a briefing is composed from, `policy` gives its limits, and `access` reads the captured configuration, in its transaction.
- `ModelStepService`: Five: `attempts` reads the attempt and gives permission, `spending` funds the call, `models` is what this Worker writes with, `host` offers the preview, and `toolCalls` describes the tools a call offers and records the calls of an unused answer (SP-69).
- `SubmissionCheckService`: Five: `workspace`, `texts`, `library` and `changes` are what a proposal is read from and judged against, and `access` names the story's Library, reads the captured configuration and opens transactions.
- `PublicationService`: Six: `attempts` ends the attempt it delivers, `submission` reads the sealed proposal's files, `changes` commits the Library edition, `records` and `texts` hold the passage, and `access` names the story's Library and opens the passage read's transaction.
- `RecoveryService`: Six: `attempts`, `publication` and `host` are the three things done to a left attempt, `upkeep` is the list of other left work, and `policy` and `clock` decide deadline from model failure; only recovery asks that.
- `StoryReadingService`: Six: `illustration` and `steps` own what a view offers, `profiles` is what Storyteller alone knows of a profile name; `access`, `records` and `texts` are the read itself.
- `InspectionService`: Six: `access` and `allowlist` decide disclosure, `records`, `texts`, `spending` and `library` are the four places a story's records lie. Only inspection joins them.
- `IllustrationService`: Six: `spending` funds, `jobs` is Model Execution's image job, `host` starts and announces, `access`, `records` and `texts` (whether the story is erased) are the story's side; a request needs all six in its one transaction.

Two dependencies are lists of one shape, not bags: the Storyteller's tools (`ToolCallService`) and, for a story's end, what holds its content (`StoryErasureService`: the story's texts, then the illustrations). Recovery's upkeep is a third: tasks that each take the pass's row limit and signal (restarting pending illustrations, deleting disposed images, correcting costs). `StoryHostClient` is one boundary, what the application around Story Play does for it; it tells this process's listeners (`ProgressService`, `InspectionService`) through the listener type of `story/`, so no service is given either.

These statements hold for the package as a whole: SP-39 and SP-272 (one closed refusal set), SP-121 (both modes use every mechanism), SP-150 (the public surface), SP-160 to SP-165 and SP-328 (owned data), SP-172, SP-174, SP-176 (invariants and lock order), SP-205 (same-story references), SP-239 (one Storyteller instance, which the wiring holds), SP-247 and SP-301 (a stop from outside), SP-270 (the shape of a writer route), SP-286, SP-287, SP-289 and SP-290 (what the tools say), and SP-242, SP-258 to SP-265 (the steps of an attempt and their limits, which its Workflow in `worker/` holds).

## Files

Story Play is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list)). `writing/` and `steps/` group the services they lead; `watching/` holds no file of its own.

| Folder                     | Holds                                                                                                                    | May import from                                                                                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `db/tables/`               | Table declarations of the package                                                                                        | none                                                                                                                                                              |
| `schemas/`                 | Runtime shapes shared with the browser packages and the hosts, and the pure decisions on them                            | none                                                                                                                                                              |
| `story/`                   | What every group shares about a story: access, types, errors, bounds and the host boundary                               | `db/tables/`, `schemas/`                                                                                                                                          |
| `tools/`                   | The shape every Storyteller tool has, and how it refuses; each tool sits beside what it calls                            | `schemas/`, `story/`                                                                                                                                              |
| `spending/`                | What an attempt may draw                                                                                                 | `story/`, `schemas/`                                                                                                                                              |
| `attempts/`                | An admitted attempt's life                                                                                               | `db/tables/`, `schemas/`, `story/`, `spending/`                                                                                                                   |
| `tool-calls/`              | The record of tool calls: running a permitted call once, and writing what a turn did                                     | `db/tables/`                                                                                                                                                      |
| `library/`                 | Participants' reads of a story's Libraries, and the documents at hand                                                    | `db/tables/`, `schemas/`, `story/`                                                                                                                                |
| `steps/`                   | A participant's commands                                                                                                 | `schemas/`, `story/`, `spending/`, `steps/admission/`                                                                                                             |
| `steps/admission/`         | Opening a step and admitting its attempt                                                                                 | `db/tables/`, `schemas/`, `story/`, `spending/`, `tool-calls/`                                                                                                    |
| `writing/`                 | The two ends of writing a passage                                                                                        | `schemas/`, `story/`, `attempts/`, `writing/briefing/`, `writing/turn/`, `writing/turn/model-step/`, `writing/turn/tool-calls/`, `writing/publication/`, `tools/` |
| `writing/briefing/`        | What the Storyteller is told                                                                                             | `db/tables/`, `schemas/`, `story/`, `library/`, `tools/`                                                                                                          |
| `writing/turn/`            | The Storyteller's turn                                                                                                   | `schemas/`, `story/`, `attempts/`, `writing/briefing/`, `tools/`                                                                                                  |
| `writing/turn/model-step/` | One paid model step                                                                                                      | `schemas/`, `story/`, `spending/`, `attempts/`, `writing/turn/tool-calls/`, `writing/turn/`, `tools/`                                                             |
| `writing/turn/tool-calls/` | The tools of a turn and their spans                                                                                      | `schemas/`, `story/`, `attempts/`, `writing/turn/`, `tools/`, `tool-calls/`                                                                                       |
| `writing/turn/workspace/`  | The Storyteller's files and their tools                                                                                  | `db/tables/`, `schemas/`, `story/`, `tools/`, `tool-calls/`                                                                                                       |
| `writing/publication/`     | What may be published, publishing it and the tools that reach it                                                         | `db/tables/`, `schemas/`, `story/`, `attempts/`, `writing/turn/workspace/`, `tools/`                                                                              |
| `writing/recovery/`        | The recovery pass                                                                                                        | `db/tables/`, `schemas/`, `story/`, `attempts/`, `writing/publication/`                                                                                           |
| `erasure/`                 | A story's end                                                                                                            | `story/`, `attempts/`                                                                                                                                             |
| `reading/`                 | A participant's reads                                                                                                    | `db/tables/`, `schemas/`, `story/`, `steps/admission/`, `illustrations/`                                                                                          |
| `watching/listeners/`      | Open listeners: what waits for each, its permission function and its end                                                 | none                                                                                                                                                              |
| `watching/progress/`       | Subscriptions to a story's changes                                                                                       | `story/`, `watching/listeners/`                                                                                                                                   |
| `watching/inspection/`     | Development inspection                                                                                                   | `db/tables/`, `schemas/`, `story/`, `spending/`, `watching/listeners/`                                                                                            |
| `illustrations/`           | The story's part of an illustration                                                                                      | `db/tables/`, `schemas/`, `story/`, `spending/`                                                                                                                   |
| `worker/`                  | What the Worker registers with Temporal, and the Temporal calls both apps make; the `./worker` and `./workflows` entries | `story/`, `writing/`, `writing/recovery/`, `writing/turn/`, `writing/turn/model-step/`, `writing/turn/tool-calls/`, `./`, `watching/progress/`                    |
| `public/`                  | Re-exporting entries with no folder of their own                                                                         | `watching/inspection/`, `./`                                                                                                                                      |
| `./`                       | The wiring and the root entry                                                                                            | every folder                                                                                                                                                      |

| File                                                | Its job                                                                                                                                                                                                                                             | Must not hold                                                                                                                |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `db/tables/column.table.ts`                         | Declares the column types and CHECK fragments the table files share.                                                                                                                                                                                | A table of its own (the other files here)                                                                                    |
| `db/tables/progression.table.ts`                    | Declares passages, choices, settings, steps and attempts, with their closed value lists (SP-160, SP-165, SP-205).                                                                                                                                   | Which state may follow which (`attempts/attempt.rules.ts`, `writing/recovery/recovery.rules.ts`)                             |
| `db/tables/agent.table.ts`                          | Declares an agent's turns and their tool calls, with the states of a call, in generic words (SP-205, SP-328).                                                                                                                                       | A word or key of a story (the other files here)                                                                              |
| `db/tables/record.table.ts`                         | Declares workspace revisions and inspection audits.                                                                                                                                                                                                 | Workspace limits (`writing/turn/workspace/workspace.rules.ts`)                                                               |
| `db/tables/illustration.table.ts`                   | Declares the illustration record (SP-219).                                                                                                                                                                                                          | Anything of the image job (model execution's tables)                                                                         |
| `db/tables/index.ts`                                | The `./db` entry: exports the tables and value lists.                                                                                                                                                                                               | Table declarations                                                                                                           |
| `schemas/shapes.schema.ts`                          | Declares command inputs, options, step states and their closed lists (SP-193).                                                                                                                                                                      | Response shapes (`schemas/responses.schema.ts`)                                                                              |
| `schemas/responses.schema.ts`                       | Declares the responses of the story reads, the start outcomes and the commands.                                                                                                                                                                     | Library and inspection responses (`schemas/reads.schema.ts`)                                                                 |
| `schemas/reads.schema.ts`                           | Declares the responses of Library reads, inspection reads and the development stream.                                                                                                                                                               | Story view shapes (`schemas/responses.schema.ts`)                                                                            |
| `schemas/proposal.schema.ts`                        | Declares what `submit` takes and what a proposal is, with the text the model is told and the bounds (SP-61, SP-192, SP-193, SP-229).                                                                                                                | Checking a proposal (`schemas/proposal.rules.ts`)                                                                            |
| `schemas/proposal.rules.ts`                         | `checkProposal`, the reading of a sealed proposal as it was stored (SP-82), and the activity a list of committed tool calls shows (SP-92).                                                                                                          | Checks that need the Library or the workspace (`writing/publication/proposal-problem.rules.ts`)                              |
| `schemas/refusals.schema.ts`                        | Declares the closed set of refusal codes with their HTTP status, in two lists: those that prove nothing was started and those that do not (SP-39, SP-272).                                                                                          | The refusal result type (`story/story-play.types.ts`)                                                                        |
| `schemas/refusals.rules.ts`                         | `provesNothingStarted`: whether an answer is a refusal that proves nothing was started (SP-272).                                                                                                                                                    | The codes and their status (`schemas/refusals.schema.ts`)                                                                    |
| `schemas/catalogue.schema.ts`                       | Declares the responses of the catalogue reads the launch form uses.                                                                                                                                                                                 | Story reads (`schemas/responses.schema.ts`)                                                                                  |
| `schemas/environment.schema.ts`                     | Declares the deployment vocabulary and the inspection settings both apps validate.                                                                                                                                                                  | Writer routes (`schemas/writer-routes.schema.ts`)                                                                            |
| `schemas/writer-routes.schema.ts`                   | Declares the writer routes by mode.                                                                                                                                                                                                                 | Deriving a Usage route (`schemas/writer-route.rules.ts`)                                                                     |
| `schemas/writer-route.rules.ts`                     | The one derivation of a Usage route and host from a writer route (SP-202) and the transport supplier check (SP-203).                                                                                                                                | Prices and quotes (`writing/turn/model-step/writer-model.rules.ts`)                                                          |
| `schemas/index.ts`                                  | The `./schemas` entry (browser safe).                                                                                                                                                                                                               | Declarations                                                                                                                 |
| `story/story-access.service.ts`                     | `StoryAccessService`: read transactions and snapshots, the rights to read and play, the story lock, Stories' reads, the Library's name for a change, setting and mode (SP-33, SP-99, SP-120, SP-140).                                               | What a captured configuration means (its reader); profiles (Storyteller's service, given to who reads them)                  |
| `story/story-setting.repository.ts`                 | `StorySettingRepository`: the read of the setting one story's start recorded: its mode and whether it may be inspected (SP-120, SP-140); a started story without one has no mode.                                                                   | Writing the setting (`steps/admission/step-admission.repository.ts`)                                                         |
| `story/story-host.client.ts`                        | `StoryHostClient`: the one boundary to the application: starts, look-ups, previews, reports and notices. A start or notice that fails is logged, never raised (SP-50, SP-180, SP-181, SP-224).                                                      | Who subscribes (`watching/progress/progress.service.ts`, `watching/inspection/inspection.service.ts`)                        |
| `story/story-host.types.ts`                         | Declares what the host supplies, the listener of changed stories and the answer about an execution.                                                                                                                                                 | The Temporal calls that implement them (`worker/story-workflow.client.ts`)                                                   |
| `story/story-play.types.ts`                         | Declares actor, mode, step kind, policy, refusal, result and page shapes, and the not-found refusal.                                                                                                                                                | Shapes the browser parses (`schemas/`)                                                                                       |
| `story/story-play.errors.ts`                        | Declares `Refused`, `StoryPlayUnavailable`, `StoryPlayOutcomeUnknown` and `StoryErased`.                                                                                                                                                            | Choosing a refusal (the owning rules)                                                                                        |
| `story/running-attempt.types.ts`                    | Declares an attempt as its execution reads it.                                                                                                                                                                                                      | State that changes during a turn (the `*.state.ts` files)                                                                    |
| `story/attempt-end.types.ts`                        | Declares the report of an attempt's end and the tool call tally it carries (SP-224, SP-227).                                                                                                                                                        | Totalling the calls (`attempts/attempt-report.rules.ts`)                                                                     |
| `story/story-limits.types.ts`                       | Declares the fixed bounds of a tool call, a model step and a reading page, with the words that state them (SP-230, SP-232, SP-288, SP-289).                                                                                                         | Bounds of a proposal (`schemas/proposal.schema.ts`)                                                                          |
| `story/stored.schema.ts`                            | Declares what the jsonb columns of passages and steps hold, checked where read.                                                                                                                                                                     | Command inputs (`schemas/shapes.schema.ts`)                                                                                  |
| `story/stored-text.rules.ts`                        | What a stored text is to a reader (present, erased or corrupt), and the id a saved text got, refused when the story was erased meanwhile (SP-204).                                                                                                  | Reading or saving the text (the services, through the text store)                                                            |
| `story/step-context.mapper.ts`                      | Shapes a step's orientation facts, the chosen option included (SP-53, SP-231).                                                                                                                                                                      | Reading those facts (`writing/briefing/briefing.repository.ts`)                                                              |
| `tools/story-tool.types.ts`                         | Declares the shape of a Storyteller tool and the turn scope it is bound to.                                                                                                                                                                         | Any one tool (the `*.tool.ts` files)                                                                                         |
| `tools/tool-refusal.rules.ts`                       | What a tool refusal tells the model to do, for `passage_read` (SP-285).                                                                                                                                                                             | Refusals of the workspace (`writing/turn/workspace/workspace.rules.ts`) or of the Library's tools (Library)                  |
| `spending/spending.rules.ts`                        | Usage's reasons as the participant's refusals (SP-36).                                                                                                                                                                                              | Mode and maximum refusals (`steps/admission/step-admission.rules.ts`)                                                        |
| `spending/spending.service.ts`                      | `SpendingService`: both finance transactions, the payer, opening, binding, funding model steps, settling open calls, clearance, reading an operation and close (SP-30, SP-36).                                                                      | Whether a step may be written (`steps/admission/step-admission.rules.ts`)                                                    |
| `attempts/attempt.service.ts`                       | `AttemptService`: an admitted attempt's whole life, from its one execution to its end and the one report of it (SP-45, SP-46, SP-51, SP-207, SP-224, SP-257, SP-299).                                                                               | What a passage or the Library is made of (`writing/publication/publication.service.ts`)                                      |
| `attempts/attempt.repository.ts`                    | Every read, lock and state mark of the attempt row, the seal, the unfinished batch with its examination mark, and the clock of those times.                                                                                                         | Saving a newly admitted attempt (`steps/admission/step-admission.repository.ts`)                                             |
| `tool-calls/turn-record.service.ts` (not built)     | `TurnRecordService`: opens a turn, records a call whose change is committed elsewhere, and records the calls that never ran (SP-205, SP-250).                                                                                                       | Running or answering a call (`tool-calls/tool-call-run.service.ts`)                                                          |
| `tool-calls/tool-call-run.service.ts` (not built)   | `ToolCallRunService`: finds a record, answers a permitted call from it or runs its tool, and records what it came to, once (SP-57, SP-204, SP-249, SP-266, SP-279, SP-280, SP-283).                                                                 | Whether a call may run, and its span (`writing/turn/tool-calls/`)                                                            |
| `tool-calls/tool-call.repository.ts` (not built)    | Reads and writes turns and tool call records, with the id of a result text.                                                                                                                                                                         | Deciding an answer (`tool-calls/tool-call.rules.ts`)                                                                         |
| `tool-calls/tool-call.rules.ts` (not built)         | What a recorded or erased call answers, its digest and what is kept of one that ran (SP-57, SP-204, SP-280, SP-283).                                                                                                                                | The name or answer of any one tool (`writing/turn/tool-calls/tool-call.rules.ts`)                                            |
| `tool-calls/tool-call.types.ts` (not built)         | Declares a turn, a recorded call, a call's answer and what the consumer of the record supplies.                                                                                                                                                     | The shape of a row to insert (`tool-calls/tool-call.repository.ts`)                                                          |
| `tool-calls/tool-call.errors.ts` (not built)        | Declares `ErasedScope`, a result that has no scope left to be stored in.                                                                                                                                                                            | What a call answers then (`tool-calls/tool-call.rules.ts`)                                                                   |
| `attempts/attempt.rules.ts`                         | Whether an attempt can fail and with which reason, and how a sealed one stands: already answered, published, fenced or cancelled, with what an uncommitted end says (SP-46, SP-80, SP-82, SP-85).                                                   | What recovery does with an attempt (`writing/recovery/recovery.rules.ts`)                                                    |
| `attempts/attempt.types.ts`                         | Declares the attempt row with its step, what beginning, failing, publishing and reporting an attempt take and answer, and the delivery a publication hands in.                                                                                      | Deciding any of them (`attempts/attempt.rules.ts`)                                                                           |
| `attempts/attempt-report.rules.ts`                  | An attempt's totals from Usage's record, and the report of its end assembled from them (SP-224, SP-227).                                                                                                                                            | Sending the report (`story/story-host.client.ts`)                                                                            |
| `attempts/attempt-cancellation.state.ts`            | The stop of one run of a turn or of one part of it: the caller's signal, whose reason it passes on, or a withdrawn permission, which alone cancels the attempt (SP-64).                                                                             | Asking whether it may go on (`attempts/attempt.service.ts`)                                                                  |
| `attempts/attempt.errors.ts`                        | Declares `PublicationCancelled`.                                                                                                                                                                                                                    | `StoryErased` (`story/story-play.errors.ts`)                                                                                 |
| `library/library.service.ts`                        | `LibraryService`: the participant's list, document and history as of a passage, and the documents at hand (SP-96, SP-306, SP-307).                                                                                                                  | Reading an edition (`@offscreen/library`); the Storyteller's tools (`@offscreen/library/agent-tools`)                        |
| `library/library.repository.ts`                     | Reads a passage's edition and documents at hand.                                                                                                                                                                                                    | Documents and editions (`@offscreen/library`)                                                                                |
| `library/library.rules.ts`                          | The passage each version came with (SP-307).                                                                                                                                                                                                        | The Library a tool call names (`@offscreen/library/agent-tools`)                                                             |
| `library/library.types.ts`                          | Declares what a participant reads of a Library (SP-96).                                                                                                                                                                                             | Shapes the browser parses (`schemas/reads.schema.ts`)                                                                        |
| `steps/story-command.service.ts`                    | `StoryCommandService`: `start`, `choose` and `retry`, a participant's commands: parse, one finance transaction, then the launch (SP-11, SP-12, SP-15 to SP-20, SP-24).                                                                              | Rows of a step or attempt (`steps/admission/`)                                                                               |
| `steps/story-command.rules.ts`                      | What a start is refused with (SP-12, SP-16).                                                                                                                                                                                                        | Mode and maximum refusals (`steps/admission/step-admission.rules.ts`)                                                        |
| `steps/admission/step-admission.service.ts`         | `StepAdmissionService`: opens a step and admits its attempt, once, inside the caller's transaction; finds an opening step; answers the maximum (SP-21 to SP-23, SP-30 to SP-32, SP-40, SP-41, SP-200).                                              | Creating a story or launching (`steps/story-command.service.ts`)                                                             |
| `steps/admission/step-admission.repository.ts`      | Saves the setting, step, choice and admitted attempt; reads the opening step, latest passage, choice and retried attempt; gives deadlines from its clock.                                                                                           | The row of its turn (`tool-calls/tool-call.repository.ts`) and later states of an attempt (`attempts/attempt.repository.ts`) |
| `steps/admission/step-admission.rules.ts`           | Why a step may not be written, the Usage allocation and the policy and modes the routes give (SP-32, SP-122, SP-197).                                                                                                                               | Usage's refusals (`spending/spending.rules.ts`)                                                                              |
| `steps/admission/next-step.rules.ts`                | What a choice and a retry are: repeated, refused or new (SP-21 to SP-23, SP-40, SP-41).                                                                                                                                                             | Mode and maximum (`steps/admission/step-admission.rules.ts`)                                                                 |
| `steps/admission/step-capture.mapper.ts`            | A captured configuration as a step keeps it, without either prompt or the profile's instructions (SP-269).                                                                                                                                          | Reading the capture (Stories' capture service)                                                                               |
| `writing/write-passage.service.ts`                  | `WritePassageService`: from plain data, prepares an attempt for its turn, and finishes it by publishing or recording why it failed (SP-50 to SP-52, SP-223, SP-245, SP-250, SP-253, SP-257).                                                        | The turn (`writing/turn/storyteller-turn.service.ts`) and attempt states (`attempts/attempt.service.ts`)                     |
| `writing/attempt-trace.state.ts`                    | The content-free span of one turn, known before it is written, and at its end the spans of its refused calls (SP-223, SP-226, SP-253 to SP-255).                                                                                                    | The span of a call that ran (`writing/turn/tool-calls/tool-span.state.ts`)                                                   |
| `writing/briefing/briefing.service.ts`              | `BriefingService`: what the Storyteller is told and given for one attempt, and whether its configuration is still the admitted one (SP-52, SP-53, SP-234, SP-278).                                                                                  | Binding tools (`writing/turn/tool-calls/tool-call.service.ts`)                                                               |
| `writing/briefing/briefing.repository.ts`           | Reads the step's captured revision and tool capture, the base edition, and the row of the passage and the choice to continue from.                                                                                                                  | A stored text (`writing/briefing/briefing.service.ts`)                                                                       |
| `writing/briefing/briefing.types.ts`                | Declares the briefing.                                                                                                                                                                                                                              | Policy shapes (`story/story-play.types.ts`)                                                                                  |
| `writing/turn/storyteller-turn.service.ts`          | `StorytellerTurnService`: one prepared turn, conducted by Agents over the steps it is given, and how it ended. It loads in the Workflow sandbox (SP-60, SP-243, SP-244, SP-246, SP-250).                                                            | What a step does (`writing/turn/model-step/`, `writing/turn/tool-calls/`), and anything the sandbox refuses                  |
| `writing/turn/turn.types.ts`                        | Declares, as plain data, a prepared turn, the steps a turn is given and how it ended (SP-242).                                                                                                                                                      | The shape of a briefing (`writing/briefing/briefing.types.ts`)                                                               |
| `writing/turn/turn-progress.state.ts`               | What one turn has gathered so far: why a model call failed, whether the attempt was withdrawn, the files read, and the calls that were refused (SP-64, SP-244, SP-255).                                                                             | The counts of its calls (`writing/turn/tool-call-tally.state.ts`)                                                            |
| `writing/turn/turn.rules.ts`                        | The turn's admitted limits and how its end counts for the attempt (SP-46, SP-60).                                                                                                                                                                   | Tool bounds (`story/story-limits.types.ts`)                                                                                  |
| `writing/turn/tool-call-tally.state.ts`             | The counts of one turn's tool calls and the fate of its last submission.                                                                                                                                                                            | Deciding the turn's end (`writing/turn/turn.rules.ts`)                                                                       |
| `writing/turn/model-step/model-step.service.ts`     | `ModelStepService`: whether this Worker writes in a mode, and one funded model step, asked in plain data, with what its answer causes (SP-58, SP-69, SP-181, SP-203, SP-241, SP-250).                                                               | Reservation and settlement (`spending/spending.service.ts`)                                                                  |
| `writing/turn/model-step/writer-model.rules.ts`     | A writer model from its route: reservation route, quote, prices and provider routing (SP-202, SP-206, SP-241).                                                                                                                                      | Calling the model (Models' invoker)                                                                                          |
| `writing/turn/model-step/writer-model.types.ts`     | Declares a writer model and the models of a Worker by mode.                                                                                                                                                                                         | Building them (`writing/turn/model-step/writer-model.rules.ts`)                                                              |
| `writing/turn/tool-calls/tool-call.service.ts`      | `ToolCallService`: describes the tools of a turn, and for each call, asked in plain data, reads its attempt, binds its tool, asks its permission, answers a sealed submission and traces the call (SP-54, SP-57, SP-229, SP-248, SP-280 to SP-282). | What any one tool does (the `*.tool.ts` files), and the record of a call (`tool-calls/`)                                     |
| `writing/turn/tool-calls/tool-call.rules.ts`        | The submission's name and its sealed answer, and what kind of thing a failed call threw (SP-248, SP-281).                                                                                                                                           | What a recorded call answers (`tool-calls/tool-call.rules.ts`) or what a refusal says (`tools/tool-refusal.rules.ts`)        |
| `writing/turn/tool-calls/tool-span.state.ts`        | The content-free span of one tool call that ran, under the span of its turn (SP-225, SP-253).                                                                                                                                                       | The span of the turn (`writing/attempt-trace.state.ts`)                                                                      |
| `writing/turn/workspace/workspace.service.ts`       | `WorkspaceService`: a step's private files: list, find, read, and commit writes, moves and deletes, with the call recorded, under the story lock (SP-43, SP-71 to SP-74, SP-333).                                                                   | The filesystem Agents expects (`writing/turn/workspace/file.tool.ts`)                                                        |
| `writing/turn/workspace/workspace.repository.ts`    | Reads live files, locks the step, and inserts revisions, by text id.                                                                                                                                                                                | The call's row (`tool-calls/`) or the limits (`writing/turn/workspace/workspace.rules.ts`)                                   |
| `writing/turn/workspace/workspace.rules.ts`         | Path form, workspace limits, directory entries from paths and each refusal's words (SP-193, SP-285, SP-333).                                                                                                                                        | Reading files (`writing/turn/workspace/workspace.repository.ts`)                                                             |
| `writing/turn/workspace/workspace.types.ts`         | Declares a current file, a change and the call a write records.                                                                                                                                                                                     | Agents' filesystem shapes                                                                                                    |
| `writing/turn/workspace/workspace.errors.ts`        | Declares `WorkspaceRefusal`.                                                                                                                                                                                                                        | Its words to the model (`writing/turn/workspace/workspace.rules.ts`)                                                         |
| `writing/turn/workspace/file.tool.ts`               | The file tools and the captured profile's skill tools: binds them, each file call over a filesystem of its own (SP-54, SP-71 to SP-73).                                                                                                             | The filesystem itself (`writing/turn/workspace/step-filesystem.state.ts`)                                                    |
| `writing/turn/workspace/step-filesystem.state.ts`   | `StepFilesystem`: the filesystem Agents reads and writes one step's files through, for one tool call, and the effect the call reports (SP-57, SP-71 to SP-73).                                                                                      | SQL, locks or limits (`writing/turn/workspace/workspace.service.ts`)                                                         |
| `writing/turn/workspace/file-read.state.ts`         | Which files the Storyteller has read, taken from the turn for one call and given back to it, so a write needs a fresh read (SP-244).                                                                                                                | Workspace content (`writing/turn/workspace/workspace.repository.ts`)                                                         |
| `writing/publication/submission-check.service.ts`   | `SubmissionCheckService`: every problem of a submission, the words of the files a proposal names (SP-61, SP-62, SP-192, SP-193, SP-231).                                                                                                            | Writing anything (`writing/publication/publication.service.ts`)                                                              |
| `writing/publication/publication.service.ts`        | `PublicationService`: the sealed texts, the delivery of a passage with its Library edition inside the attempt's end, and the published passage a tool reads (SP-80 to SP-85).                                                                       | Judging (`writing/publication/submission-check.service.ts`); the edition (`@offscreen/library`)                              |
| `writing/publication/publication.repository.ts`     | Reads the sealed attempt and the rows of published passages; saves the passage.                                                                                                                                                                     | Attempt states (`attempts/attempt.repository.ts`)                                                                            |
| `writing/publication/publication.rules.ts`          | The passage length of a publication, in words (SP-193).                                                                                                                                                                                             | Content problems (`writing/publication/proposal-problem.rules.ts`)                                                           |
| `writing/publication/library-problem.rules.ts`      | The words the Storyteller reads for what the Library finds wrong in a proposal's changes and in their edition (SP-62, SP-293 to SP-295).                                                                                                            | Finding it (`@offscreen/library`)                                                                                            |
| `writing/publication/proposal-problem.rules.ts`     | What only a proposal can get wrong, against the workspace's files and the passage, and all of its problems, the Library's included, as one refusal (SP-62, SP-292, SP-297, SP-298).                                                                 | The words for what the Library finds (`writing/publication/library-problem.rules.ts`)                                        |
| `writing/publication/next-input.rules.ts`           | Whether the next step could carry the passage and the documents at hand (SP-231).                                                                                                                                                                   | Composing a step's orientation facts (`story/step-context.mapper.ts`)                                                        |
| `writing/publication/proposal-change.mapper.ts`     | A proposal and its files' texts as plain Library changes.                                                                                                                                                                                           | Turning them into an edition (`@offscreen/library`)                                                                          |
| `writing/publication/submit.tool.ts`                | The `submit` tool: checks the proposal with `SubmissionCheckService` and seals it through `AttemptService` (SP-61, SP-62).                                                                                                                          | The checks (`writing/publication/submission-check.service.ts`)                                                               |
| `writing/publication/passage-read.tool.ts`          | The `passage_read` tool: a published passage of the story (SP-232).                                                                                                                                                                                 | The participant's passage read (`reading/story-reading.service.ts`)                                                          |
| `writing/recovery/recovery.service.ts`              | `RecoveryService`: one bounded pass: each unfinished attempt started, left, published, failed or expired, then the other upkeep tasks beside it (SP-110 to SP-116, SP-199, SP-221).                                                                 | Heartbeats (`worker/recovery.activities.ts`) and what an upkeep task does                                                    |
| `writing/recovery/recovery.rules.ts`                | What recovery does with an attempt, when an execution has ended, the failure reason, and the limits of the pass, a try and an execution (SP-110 to SP-113, SP-199, SP-258, SP-262).                                                                 | Asking Temporal (`worker/story-workflow.client.ts`)                                                                          |
| `writing/recovery/recovery.types.ts`                | Declares an upkeep task and the pass's limits.                                                                                                                                                                                                      | The tasks themselves (`story-play-worker.module.ts` binds them)                                                              |
| `erasure/story-erasure.service.ts`                  | `StoryErasureService`: a story's end: in the attempts' transaction, locks the story and erases each of its contents in order, then announces it (SP-130, SP-131, SP-204).                                                                           | Failing an attempt (`attempts/attempt.service.ts`)                                                                           |
| `erasure/story-erasure.types.ts`                    | Declares what holds content of a story and erases it in a transaction.                                                                                                                                                                              | Who holds it (`story-play.module.ts`)                                                                                        |
| `reading/story-reading.service.ts`                  | `StoryReadingService`: the story view, the story list, passages, a start's state and the start offer, each authorized first (SP-18, SP-89 to SP-92, SP-97, SP-98, SP-233).                                                                          | Library reads (`library/library.service.ts`)                                                                                 |
| `reading/story-reading.repository.ts`               | The selects of the story view, lists, passages and a start's state, and in one read the openings of a page of stories (SP-233).                                                                                                                     | Writes; the opening step (`steps/admission/step-admission.repository.ts`)                                                    |
| `reading/story-view.mapper.ts`                      | Stored rows as the step state, passage and summary shapes (SP-90, SP-92).                                                                                                                                                                           | Authorization (`story/story-access.service.ts`)                                                                              |
| `watching/listeners/live-listeners.state.ts`        | `LiveListeners`: a service's open listeners by topic, their number for a holder and topic, and a notice to those of a topic or to all.                                                                                                              | Who may open one, or the limit (`watching/progress/progress.service.ts`)                                                     |
| `watching/listeners/live-listener.state.ts`         | `LiveListener`: one listener's waiting notices, up to its bound, its asking of the permission function and its end.                                                                                                                                 | What permits it (`watching/progress/progress.service.ts`, `watching/inspection/inspection.service.ts`)                       |
| `watching/progress/progress.service.ts`             | `ProgressService`: opens subscriptions within their limits, rechecks rights and delivers this process's and received notices (SP-100, SP-101, SP-180, SP-198).                                                                                      | Sending a notice (`story/story-host.client.ts`)                                                                              |
| `watching/progress/notice.rules.ts`                 | The channel of a story notice, the pattern of all of them and the story one names (SP-180).                                                                                                                                                         | Subscribing (`watching/progress/progress.service.ts`)                                                                        |
| `watching/progress/progress.errors.ts`              | Declares `SubscriptionLimitReached`.                                                                                                                                                                                                                | The limits (`watching/progress/progress.service.ts`)                                                                         |
| `watching/inspection/inspection.service.ts`         | `InspectionService`: audited disclosure, the step and change reads, and this process's event and preview subscribers (SP-140 to SP-149, SP-181).                                                                                                    | Shaping records (`watching/inspection/inspection-step.mapper.ts`)                                                            |
| `watching/inspection/inspection.repository.ts`      | Reads a story's step records and an attempt's story, and writes the audit row (SP-141).                                                                                                                                                             | Deciding who may see (`watching/inspection/inspection.service.ts`)                                                           |
| `watching/inspection/inspection-step.mapper.ts`     | Recorded rows, texts and expense as the inspected steps and published changes (SP-140, SP-145 to SP-147).                                                                                                                                           | Line differences (`watching/inspection/line-diff.rules.ts`)                                                                  |
| `watching/inspection/line-diff.rules.ts`            | The line difference of two texts (SP-336).                                                                                                                                                                                                          | Workspace records (`watching/inspection/inspection-step.mapper.ts`)                                                          |
| `watching/inspection/preview.rules.ts`              | Joining consecutive preview pieces, the queue bound and reading a channel message (SP-149, SP-252).                                                                                                                                                 | Holding the queue (`watching/inspection/preview-subscription.state.ts`)                                                      |
| `watching/inspection/preview-subscription.state.ts` | One developer's queue of preview batches.                                                                                                                                                                                                           | Permission before a batch (`watching/inspection/inspection.service.ts`)                                                      |
| `watching/inspection/preview-publisher.client.ts`   | The Worker's end of the preview channel: numbers the pieces of each model step and publishes them (SP-181, SP-252).                                                                                                                                 | Receiving them (`watching/inspection/inspection.service.ts`)                                                                 |
| `watching/inspection/inspection.types.ts`           | Declares the records read of a story and the event and preview source and publisher.                                                                                                                                                                | Browser response schemas (`schemas/reads.schema.ts`)                                                                         |
| `illustrations/illustration.service.ts`             | `IllustrationService`: a participant's request, a passage's offer and image, the restart of pending ones and the discarding of a story's records (SP-208 to SP-213, SP-217 to SP-219, SP-240).                                                      | What the story answers to the image job (`illustrations/illustration-answer.service.ts`)                                     |
| `illustrations/illustration-answer.service.ts`      | `IllustrationAnswerService`: the hooks of the image job: lock, admit, prompt, finish and notify (SP-214 to SP-216, SP-312, SP-313).                                                                                                                 | Asking for a job (`illustrations/illustration.service.ts`)                                                                   |
| `illustrations/illustration.repository.ts`          | Reads and writes the illustration record and the published passage it illustrates, with its clock (SP-219).                                                                                                                                         | The job's tables beyond the joined dimensions                                                                                |
| `illustrations/illustration.rules.ts`               | What a passage's illustration offers or shows, the prompt's text and the consumer key (SP-213, SP-214).                                                                                                                                             | Quoting the price (model execution)                                                                                          |
| `worker/index.ts`                                   | The `./worker` entry and the path of the Workflows' file.                                                                                                                                                                                           | Logic                                                                                                                        |
| `worker/story-play.workflow.ts`                     | The `./workflows` entry: the attempt, recovery and illustration Workflows, the last of which only calls the job's Activities in the order they answer (SP-50, SP-242, SP-258 to SP-265).                                                            | The loop of a turn (`writing/turn/storyteller-turn.service.ts`); any rule of the job                                         |
| `worker/attempt.activities.ts`                      | The four Activities of an attempt, each with cancellation and execution identity: prepare, a model call, a tool call and finish (SP-242, SP-301).                                                                                                   | What a step does (the service it calls)                                                                                      |
| `worker/recovery.activities.ts`                     | The recovery Activity: `RecoveryService.recover` with the cancellation signal.                                                                                                                                                                      | What a pass does (`writing/recovery/recovery.service.ts`)                                                                    |
| `worker/illustration.activities.ts`                 | The image job's Activities with the cancellation signal.                                                                                                                                                                                            | Hooks of the story (`illustrations/illustration-answer.service.ts`)                                                          |
| `worker/story-workflow.client.ts`                   | `StoryWorkflowClient`, Temporal for Story Play: starts the attempt and illustration Workflows, looks an execution up and keeps the recovery schedule (SP-50, SP-111).                                                                               | Whether an execution has ended (`writing/recovery/recovery.rules.ts`)                                                        |
| `worker/story-workflow.rules.ts`                    | The id of an attempt's Workflow, and the longest execution that Story Play starts for an attempt or an illustration ([WRK-68](../../../apps/worker/REQUIREMENTS.md#roles)).                                                                         | Calls to Temporal (`worker/story-workflow.client.ts`)                                                                        |
| `public/inspection.index.ts`                        | The `./inspection` entry.                                                                                                                                                                                                                           | Logic                                                                                                                        |
| `story-play.module.ts`                              | Creates the services that answer participants and connects them, and the parts both apps build on.                                                                                                                                                  | Logic; what only the Worker needs (`story-play-worker.module.ts`)                                                            |
| `story-play-worker.module.ts`                       | Creates the Worker's services and connects them: the writing of a passage with its tools, recovery with its upkeep, and the image job.                                                                                                              | Logic                                                                                                                        |
| `story-play-config.module.ts`                       | `composeStoryPlayConfig`: the apps' settings as Story Play's configuration, with the development image generator (SP-309, SP-310).                                                                                                                  | Deriving policy and modes (`steps/admission/step-admission.rules.ts`)                                                        |
| `story-play-config.types.ts`                        | Declares the environment the apps give and the configuration made of it.                                                                                                                                                                            | Shapes a service takes (that folder's types)                                                                                 |
| `index.ts`                                          | The root entry: the create functions, errors, refusal codes and public types.                                                                                                                                                                       | Logic                                                                                                                        |

## Owned data

The columns are in [the table declarations](src/db/tables/index.ts); the migrations are in [`tools/db-migrations`](../../../tools/db-migrations/README.md).
Texts lie in [Text Versioning](../../foundation/text-versioning/REQUIREMENTS.md#stored-texts), and the rows hold their ids.

| Data                                                                                   | Kept until                                                                                                                                                                                      | Erased by                                                  | Statements               |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------ |
| `story_passage`: number, title, options, documents at hand, what it was published with | Its story is erased                                                                                                                                                                             | SP-130 for the text; the rest [not yet](#defects-to-fix)   | SP-160 to SP-162, SP-318 |
| `story_choice`, `story_setting`                                                        | They stay: they hold no words, only a number, a mode and ids                                                                                                                                    | None                                                       | SP-120, SP-161           |
| `story_step` with the names of its references, `story_attempt` with its proposal       | Its story is erased                                                                                                                                                                             | [Not yet](#defects-to-fix), for the names and the proposal | SP-163, SP-318           |
| `agent_turn`, `agent_tool_call`, `story_workspace_revision`                            | Its story is erased                                                                                                                                                                             | SP-130 for the texts; paths [not yet](#defects-to-fix)     | SP-163, SP-328, SP-318   |
| `story_illustration`                                                                   | It fails and stays, or its story is erased                                                                                                                                                      | SP-218                                                     | SP-219                   |
| `story_inspection_audit`                                                               | The development database it is in: nothing is inspected elsewhere (SP-142), so no [record of an operator](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted) arises | None: it holds no words                                    | SP-323                   |

- **SP-160** Story Play alone decides a story's passages, options, choices, steps, attempts, tool calls, workspaces, the opening for inspection and its audit.
  A passage is known by its story and number, a step by its story and base, an attempt by its step and ordinal. (for SP-P12)
- **SP-161** A passage, its options, the choice made from it and the record of what it was published with are never changed or removed while the story exists, except by an erasure (SP-130) or a removal that the law or safety requires (SP-334) ([history is immutable](../../../docs/product/story/continuity-and-history.md#invariants)). (for SP-P2)
- **SP-162** For every passage, the story as it was then stays readable for as long as the story exists: the passage, the Library's edition, the documents at hand and the settings it was written with.
  Without it, a [fork](../../../docs/product/story/continuity-and-history.md#forks) could later start from nowhere. (for SP-P2)
- **SP-163** The records of each step (attempts, model inputs and outputs, tool calls and results, workspace revisions, failures and refusals) are kept for as long as the story exists, whether or not anybody looks at them ([operator investigation](../../../docs/product/experience/operator-investigation.md#required-behavior)). (for SP-P11)
- **SP-328** The order in which an attempt's tool calls were recorded is stored with them.
  Without it, a clock that steps back would change what is shown as done first (SP-92, SP-140). (for SP-P5, SP-P11)
- **SP-164** What is missing, erased, damaged or empty is told apart and reported as such ([TV-31](../../foundation/text-versioning/REQUIREMENTS.md)); nothing is made up to look complete. (for SP-P5, SP-P11)
- **SP-205** The database refuses a passage, attempt, tool call or workspace revision that names a text, step, turn or attempt of another story, and an attempt without the turn of its id.
  A model call has its attempt's operation and its story's scope, and only texts of that scope ([MEX-3, MEX-179](../../ai/model-execution/REQUIREMENTS.md#owned-data)). (for SP-P4)
- **SP-219** An illustration's record holds the passage, the requester, its state, the reason of a failure and the id of its job, and neither a prompt nor a text of the passage; the database allows one live record for each passage.
  The rest is the job's ([MEX-182, MEX-51, MEX-183](../../ai/model-execution/REQUIREMENTS.md#owned-data)). (for SP-P1, SP-P10)
- **SP-165** An index serves each of these reads: the current passage and its continuation, passages from the newest, a step by its base, and the unfinished attempts in recovery's order (SP-116).
  Without it, a read would take longer with every passage ([bounded work](../../../docs/system/performance-and-capacity.md#required-behavior)). (for SP-P9)

## Invariants

- **SP-172** An unknown outcome is never recorded as a success, as free, or as proof that nothing happened, and nothing waits for it to become known.
  A model call without a stated cost is settled at an estimate ([MEX-13](../../ai/model-execution/REQUIREMENTS.md#required-behavior)), a tool call stays `unknown`, and a commit whose answer was lost is read again from its record. (for SP-P3, SP-P9)
- **SP-174** No words of a story appear in logs, metrics, traces, messages between processes or readable execution history: no prompt, passage, file path, tool input or output, and no error message ([no private content in telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants)). (for SP-P4)
- **SP-176** Story Play takes its locks in the [order of the whole system](../../../docs/system/data-integrity.md#invariants), one after the other with Stories' changes of members and settings ([Stories](../stories/REQUIREMENTS.md#invariants)).
  Without it, two operations could wait for each other, or a passage appear for somebody just removed. (for SP-P4, SP-P9)

## Bounds

- **SP-192** **Limit:** in this increment, a passage offers 2 to 5 options; that is no rule of the product, which also knows passages with none ([options](../../../docs/product/story/options-and-choices.md#options)).
  Without it, a story could stop at a passage that offers nothing, because reading on is not built. (for SP-P9)
- **SP-193** **Limit:** the words of an option, the length of a passage, the number of documents at hand, and the number and size of a workspace's files stay within the values below. (for SP-P9)
- **SP-197** **Limit:** the model calls, tool calls, tokens and time of an attempt, and the cap of a step, come from the execution policy that its admission carries.
  The time runs from the moment the attempt begins, which is recorded once; how late it may begin has its own limit (SP-113). (for SP-P3, SP-P9)
- **SP-198** **Limit:** the open subscriptions of one user for one story, of one user, and of one process are limited, and so are the notices waiting in one.
  So one account takes only a small part of the places.
  One more subscription is refused; one more notice is dropped, because those that wait already make the browser read. (for SP-P9)
- **SP-199** **Limit:** a recovery pass has an interval, a number of rows and a longest time. (for SP-P9)
- **SP-258** **Limit:** one try of a part of an attempt has a longest time, and a part has a number of tries, with a growing wait between them.
  Without it, a part that hangs or keeps failing would hold the attempt without end. (for SP-P9)
- **SP-259** **Limit:** no try of a part may last longer than the Worker gives its work to end ([WRK-20](../../../apps/worker/REQUIREMENTS.md#required-behavior)).
  Without it, a deployment would cut off a call that is being paid for. (for SP-P8)
- **SP-260** **Limit:** a part whose Worker has given no sign of life for a fixed time counts as lost.
  The Worker that runs a part or a recovery pass gives that sign for it ([WRK-87](../../../apps/worker/REQUIREMENTS.md#temporal)).
  Without it, a turn whose Worker died would wait until the whole time of the part is over. (for SP-P9)
- **SP-262** **Limit:** the execution of an attempt ends within a fixed time of its start, whatever keeps it from going on; recovery then publishes what was sealed or ends the attempt as failed (SP-82, SP-112).
  Without it, a turn whose stored payload cannot be read would be tried again without end, while the participant waits. (for SP-P9)
- **SP-265** **Limit:** the history of the largest turn that the work limits allow (SP-197) stays below 10 MB.
  Without it, a long turn could reach the size at which Temporal ends an execution. (for SP-P8)

| Policy value                                                                      | Value                                                              | Serves         |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------ | -------------- |
| Label of an option; what is known of its cost and risk                            | 120 characters; 500                                                | SP-193         |
| Title of a passage; path of a workspace file                                      | 200 characters; 512                                                | SP-61          |
| Length of a passage                                                               | 100,000 UTF-16 units                                               | SP-193         |
| Documents at hand                                                                 | 20                                                                 | SP-193         |
| Files of a workspace; size of one                                                 | 512; 8 MiB                                                         | SP-193         |
| Work of an attempt, for every mode and kind of step                               | 40 model calls, 80 tool calls, 200,000 tokens, 5 minutes           | SP-197         |
| Cap of a step                                                                     | the route's ([writer routes](src/schemas/writer-routes.schema.ts)) | SP-197         |
| Reminders to call a tool                                                          | 2                                                                  | SP-289         |
| Subscriptions for one user and story; one user; one process                       | 2; 4; 20                                                           | SP-198         |
| Notices waiting in one subscription; time between two checks of the right to read | 16; 15 seconds                                                     | SP-198, SP-101 |
| Recovery pass: interval; rows; longest time                                       | 60 seconds; 100; 5 minutes                                         | SP-199         |
| Beginning (`attemptPrepare`): one try; tries                                      | 2 minutes; 5                                                       | SP-258         |
| Model call (`attemptModelStep`): one try; tries                                   | 5.5 minutes; 3, each repeat answered from the record               | SP-258         |
| Tool call (`attemptToolCall`): one try; tries                                     | 2 minutes; 3, each repeat answered from the record                 | SP-258         |
| End (`attemptFinish`): one try; tries                                             | 5 minutes; 5                                                       | SP-258         |
| Wait before the second try                                                        | 5 seconds, then twice as long each time                            | SP-258         |
| Errors that are not tried again                                                   | `PayloadDecodeError`, `PayloadTooLargeError`                       | SP-263         |
| No sign of life                                                                   | 30 seconds                                                         | SP-260         |
| Execution of an attempt                                                           | 15.5 minutes                                                       | SP-262         |

- The 15.5 minutes are the time of the turn, one try of a model call and one try of the end, and waiting for a Worker counts.
  That is safe, because no call is authorized later than 10 minutes after the admission, when the attempt's operation expires ([USG-20](../../commerce/usage/REQUIREMENTS.md)): the time in which it may begin, and the time of its work.
  What needs longer is left to recovery.
- A live Worker's sign of life reaches Temporal at most about every 24 seconds, so a running part can hear of a cancellation that much later.
- The largest turn hands Temporal about 245 payloads, each at most as large as what stays in the history ([TP-10](../../foundation/temporal-payloads/REQUIREMENTS.md#large-payloads)), about 8 MB together; 10 MB is reached at about 300.
  Higher work limits, or one more payload in each call, open that size again.
  The failures of repeated tries are not counted.

## Best effort

- **SP-180** After each commit that changes what the story view shows, the record of a tool call and an illustration shown or failed included, a notice to open browsers is tried.
  The next read makes up for a lost one, and a process that could not send one logs that, without naming the story. (for SP-P5)
- **SP-181** A live preview of what the model writes is offered to a developer who inspects the story: its text and the inputs of its tool calls, never its reasoning.
  That it is lost never blocks, retries, settles or cancels paid work, and it is no evidence. (for SP-P11)
- **SP-331** Each piece of a preview is offered as the model writes it, and never again from the finished answer; a host that offers no preview, or fails to take a piece, turns it off for the rest of that model call ([MOD-84](../../ai/models/REQUIREMENTS.md)). (for SP-P11)
- **SP-300** A gap in the numbers of a preview (SP-149) does not show the lost end of a call, a call that was lost whole, or pieces after the preview was turned off. (analysis)
  Without it, a developer would take a preview without a gap for a whole one. (for SP-P11)
- **SP-182** An attempt ends as it otherwise would when its spans and its report are switched off, absent or failing ([telemetry never changes an outcome](../../../docs/system/observability-and-operability.md#invariants)). (for SP-P9)

## Concerns

| Concern                   | Answer                                                             |
| ------------------------- | ------------------------------------------------------------------ |
| Authorization             | SP-33, SP-51, SP-80, SP-85, SP-99, SP-101, SP-141, SP-207, SP-273  |
| Untrusted input           | SP-23, SP-31, SP-39, SP-62, SP-268, SP-292 to SP-294               |
| Secrets and personal data | SP-71, SP-100, SP-174, SP-281                                      |
| Concurrent calls          | SP-21, SP-51, SP-82, SP-176, SP-249                                |
| Repetition and retry      | SP-16, SP-22, SP-41, SP-57, SP-58, SP-82, SP-242                   |
| A dependency fails        | SP-50, SP-111, SP-240, SP-246, SP-271, SP-279, SP-317              |
| Atomicity                 | SP-15, SP-30, SP-81, SP-131, SP-212                                |
| Retention and erasure     | SP-130, SP-161 to SP-163, SP-204, SP-218, SP-318, SP-322, SP-334   |
| Telemetry                 | SP-182, SP-223 to SP-227, SP-253 to SP-257, SP-324, SP-325, SP-327 |
| Paid or external calls    | SP-30, SP-31, SP-58, SP-60, SP-115, SP-212                         |

## Not required

- **Intended, held for later increments, not rejected.** What each needs above is kept:
  - [forks](../../../docs/product/story/continuity-and-history.md#forks), for which SP-162 keeps the past;
  - several participants in one story ([participation](../../../docs/product/story/participation.md#participants)); every statement above is for each participant;
  - rules families ([mechanics](../../../docs/product/story/mechanics.md));
  - adjustments during a story: another profile, a newer revision, a note of guidance ([adjusting a story](../../../docs/product/storyteller/profiles-and-settings.md#adjusting-a-story));
  - research assistants ([writing skills and research assistants](../../../docs/product/storyteller/library-and-workbench.md#writing-skills-and-research-assistants));
  - reading on, an ending that the Storyteller decides, and a passage with fewer than two options ([continuing a story](../../../docs/product/story/options-and-choices.md#continuing-a-story));
  - recaps, a search of the history, details in context, sound and film;
  - a participant's own export and deletion of a story ([own data is never restricted](../../../docs/product/policies/access-and-entitlements.md#invariants)), for which SP-130 is the means.
- Steering in a participant's own words ([options and choices](../../../docs/product/story/options-and-choices.md#not-required)).
- A search by meaning, a fixed set of Library documents, or keeping the Storyteller's private reasoning.
- Looking into the steps of a story in production: a later capability of operators, with its own grants. The [operator page](../../../docs/product/experience/operator-investigation.md#required-behavior) asks for it.
- Deleting the copies of an erased story in execution histories and in backups: they lapse, the histories with their large payloads after at most 7 days, the backups after 40, by the [bounds of the system](../../../docs/system/privacy-and-data-lifecycle.md#bounds) ([0016](../../../docs/decisions/0016-histories-lapse.md)).
- What the browser keeps of a refused start, and that no participant is shown an amount: [Stories Web](../../web/stories/REQUIREMENTS.md) and [Story Play Web](../../web/story-play/REQUIREMENTS.md).

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another.
The target is settled; only the way there is open.

- **Defect:** an erasure leaves words of the story in the rows of Story Play: the titles, options and paths at hand of passages, the paths of workspace files, the names of references that a step keeps, and the proposals of attempts, which can hold a whole passage. A reader still gets title and options, and inspection the paths. Target: [every copy](../../../docs/system/privacy-and-data-lifecycle.md#erasure) is erased. The way:
  - the transaction that erases blanks the title, options and paths at hand, and the names in `capture`; gives each workspace path a random id, because it is part of the primary key; and empties the proposals. It does that last, after running attempts were asked to cancel and the others failed: a submission sealed between the two would otherwise stay;
  - a migration lets the applications' database role change these columns of `story_passage`, `story_step` and `story_workspace_revision`, which it may not today, with a trigger that allows only this blanking and only in an erased scope, as `stored_text_guard_update` does for texts; and blanks the rows of stories erased before.

  Decides: the tech lead. Waits: SP-P10, SP-318.

- **Defect:** the erasure of a story does not reach what others keep of it: the documents of its Library ([Document Collections](../../platform/document-collections/REQUIREMENTS.md#erasure), DC-66, DC-162), and its title, Story Prompt, storyteller prompt and names of references ([Stories](../stories/REQUIREMENTS.md#defects-to-fix), STY-49). Decides: the tech lead, with both. Waits: SP-P10.
- **Defect:** an attempt fails before its first call when the settings of its story were changed after its step was opened, and so does each retry, although an adjustment [neither discards nor redoes](../../../docs/product/story/configuration.md#changing-the-configuration) a passage being written. No route changes the settings of a story yet, so nobody meets it. Target: the comparison of the two revisions goes. Decides: the tech lead, with the adjustments. Waits: SP-335.
- **Defect:** a text or an image that has to go because of the law or for safety cannot be removed from a story. [Document Collections](../../platform/document-collections/REQUIREMENTS.md) (DC-169) and [Stories](../stories/REQUIREMENTS.md) (STY-71) state their part. Target: SP-334. Decides: the tech lead, with both. Waits: SP-P2, SP-334.
- **Defect:** an answer that is cut off at the output limit of its model call ends the whole attempt, and the participant reads only that the writing model failed. They pay for it and can meet the same limit again. Target: they learn that the answer was too long, or the Storyteller is told and goes on within the limit. Decides: the tech lead, which of the two; [Models](../../ai/models/REQUIREMENTS.md#required-behavior) refuses such an answer today (MOD-14). Waits: SP-46, SP-241.
- **Defect:** when a refused copy of a submission is recorded, and the copy that sealed the attempt dies before it records, the next run of the call is answered with that refusal, although the passage is still published. Target: it is answered as accepted. Decides: the tech lead, how. Waits: SP-82, SP-248.
- **Defect:** nobody checks that an attempt still has the tools, the route and the limits it was admitted with. The limits are read from today's policy, and the digest that [Agents](../../ai/agents/REQUIREMENTS.md) gives each tool for this (AGT-40) is neither kept nor compared. An attempt that goes on after a new version was installed runs under other rules. Decides: the tech lead, how. Waits: SP-277.
- **Defect:** some calls that never ran are not recorded: those of a turn that recovery or an erasure ends, of an answer thrown away as late or as a model failure, of an attempt that was withdrawn while the Worker was lost, of a settlement that Usage refused, and of a turn whose end was recorded without them. A developer then sees fewer calls than the model proposed. Target: each is recorded once, however the attempt ends. Decides: the tech lead, how. Waits: SP-250.
- **Defect:** a read checks the right to read first and reads then, and the two do not see one state of the database. Somebody who is removed in between can still get a passage that is published after that. Target: both see one state, as in [Document Collections](../../platform/document-collections/REQUIREMENTS.md#invariants) (DC-74). Decides: the tech lead, how. Waits: SP-99.
- **Defect:** a start or a notice that fails is printed to the error output of the process, not through the application's logger, with the whole error and the id of the attempt, illustration or story. [No exception message](../../../docs/system/privacy-and-data-lifecycle.md#invariants) belongs there. The API catches these failures before, so nothing is known to have been printed. Decides: the tech lead, how. Waits: SP-174, SP-180.
- **Defect:** somebody who may read a story but not play it is offered the retry of a failed passage, with its maximum, and is refused when they take it. Next passages and illustrations are offered only to those who may play. No story has such a reader yet. Target: a retry is offered in the same way. Decides: the tech lead, before a story has two members. Waits: SP-90, SP-97.
- **Defect:** the [page](../../../docs/product/experience/story-creation.md#starting) tells a participant whether a start is waiting or being written, and Story Play calls both being written. It stands with [Stories Web](../../web/stories/REQUIREMENTS.md#open-questions). Decides: the tech lead, with Stories Web. Waits: SP-18.
- **Defect:** every story is listed as `Untitled story`. It stands with [Stories](../stories/REQUIREMENTS.md#defects-to-fix). Waits: SP-97.

### Questions for the owner

- **Needs clarification:** shall we drop the check of the highest price? When somebody chooses, starts, retries or asks for a picture, their browser sends back the most it may cost, a number they [never see](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much). If that number has gone up in the meantime, they are refused, and we cannot tell them why. Choosing is already their agreement. Recommended: yes, drop it; their allowance and the limit set when the work begins still bound the cost. SP-32, SP-91, SP-200 and SP-210 then go, and the [API](../../../apps/api/REQUIREMENTS.md), [Stories Web](../../web/stories/REQUIREMENTS.md) and [Story Play Web](../../web/story-play/REQUIREMENTS.md) follow; Stories and Usage do not carry the number. Decides: the owner. Waits: SP-32, SP-91, SP-200, SP-210.

May the text of a passage be sent to an outside supplier to make a picture of it, and do the pictures need a check of their own? That is the owner's, and stands [with the whole system](../../../docs/system/privacy-and-data-lifecycle.md#erasure). Until then a live story has no illustrations (SP-309), although the [page](../../../docs/product/experience/reading-and-choosing.md#illustrations) offers them.
Also open for the whole product: how long a passage may take, and when a wait is shown as [longer than expected](../../../docs/product/policies/responsiveness.md#required-behavior); and [who may ask for an erasure](../../../docs/system/privacy-and-data-lifecycle.md#not-required), which is given to no caller until then (SP-130).

### For the tech lead to find out

- **Needs clarification:** is it worth a statement that the scripted image takes half a second? No reader and no other unit depends on it. Decides: the tech lead. Waits: SP-310.
- **Needs clarification:** how many open stories does one API process have to serve? At 20 subscriptions each, the 5,000 people of the [design load](../../../docs/system/performance-and-capacity.md#design-load) would need about 250 processes. Decides: the tech lead, with a measurement. Waits: SP-198.
- **Needs clarification:** how does a story show, and how is the Storyteller told, that something was [removed by law or for safety](../../../docs/product/policies/privacy-and-data.md#invariants)? Decides: the tech lead, with [Stories](../stories/REQUIREMENTS.md#for-the-tech-lead-to-find-out) (STY-71) and Document Collections. Waits: SP-334.
- **Needs clarification:** how fast are the story view, the list and a publication, and how long does a passage take? Nothing was measured, and no objective is set. Decides: the tech lead, with a measurement at the design load. Waits: an objective under Bounds.
