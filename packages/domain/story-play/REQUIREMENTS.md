# packages/domain/story-play requirements

- **ID prefix:** `SP`
- **Kind:** server package
- **Owns:** how a story goes on: starting it, the Storyteller's work on each passage, the private workspace of that work, the publication of a passage with its Library changes, what a participant can do and read, who may ask for an illustration and what the story answers about it, recovery and erasure.
- **Does not own:** a story's identity, members and settings ([Stories](../stories/REQUIREMENTS.md)); profiles and which writing skills they carry ([Storyteller](../storyteller/REQUIREMENTS.md)); the skills themselves ([Agents](../../ai/agents/REQUIREMENTS.md#skills)); documents and editions ([Document Collections](../../platform/document-collections/REQUIREMENTS.md)); reading a Library at an edition, and checking and saving its changes ([Library](../library/REQUIREMENTS.md)); the agent turn and the record of its tool calls ([Agents](../../ai/agents/REQUIREMENTS.md)); one model call ([Model Execution](../../ai/model-execution/REQUIREMENTS.md), [Models](../../ai/models/REQUIREMENTS.md)); one paid image job ([Image Jobs](../../ai/image-jobs/REQUIREMENTS.md)); a passage's illustration, its price and its record ([Illustrations](../illustrations/REQUIREMENTS.md)); money ([Usage](../../commerce/usage/REQUIREMENTS.md)); HTTP ([API](../../../apps/api/REQUIREMENTS.md)); screens ([Story Play Web](../../web/story-play/REQUIREMENTS.md)).

## Purpose

Story Play lets a story go on, one passage at a time.
A participant begins a story or chooses an option; the Storyteller looks things up in the story's Library and writes the next passage in private; the passage and its Library changes are published together, and stay as they are.
Consumers: the API (commands, reads, progress, development inspection), the Worker (writing, recovery), `@offscreen/story-play-web`, `@offscreen/stories-web` and `@offscreen/story-workbench-web` (`./schemas`), `tools/db-migrations` (`./db`).

## Promises

- **SP-P1** **One start, one story; one choice, one next passage.** However often a start, a choice or a retry is sent, by a double click, a reload or after a lost answer, it counts once. What is refused leaves nothing behind.
  For: [one start, one story](../../../docs/product/experience/story-creation.md#invariants), [one choice, one continuation](../../../docs/product/story/options-and-choices.md#invariants), [command identity](../../../docs/system/data-integrity.md#required-behavior).
- **SP-P2** **What is published stays.** A passage appears together with the changes it makes to the Library, the story's own collection of notes: both at once, or neither. It is never changed afterwards and can be read again as it was. It also keeps the look of its scene. The one exception is a text or picture that has to go because of the law or for safety, which is not built yet.
  For: [publication](../../../docs/product/storyteller/library-and-workbench.md#publication), [history is immutable](../../../docs/product/story/continuity-and-history.md#invariants), [what must go, goes everywhere](../../../docs/product/policies/privacy-and-data.md#invariants).
- **SP-P3** **Nobody pays twice, or without a limit.** Work starts only when the account's allowance, the limit on what it may spend, covers the most that the work should cost. Work that fails counts too. If a supplier charges more than was held for a call, the full amount counts. A scripted story, which is made for tests and uses no real model, never spends real money.
  For: [charges and spending](../../../docs/product/policies/charges-and-spending.md#invariants), [financial integrity](../../../docs/system/financial-integrity.md#invariants).
- **SP-P4** **Only for those who take part.** Only a participant reads or steers a story, and a right that is taken away ends it. For everybody else the story does not exist. Its words reach no other story and no log.
  For: [who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story), [story membership](../../../docs/system/identity-and-access.md#story-membership), [no private content in telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants).
- **SP-P5** **The reader is told what is true.** Whether a passage is there, being written or failed, and why, is what really is so. A picture is shown only with the passage it was made for. A refusal says what kind it is. That a story has ended is said too.
  For: [states](../../../docs/product/experience/reading-and-choosing.md#states), [while the Storyteller works](../../../docs/product/experience/reading-and-choosing.md#while-the-storyteller-works), [illustrations](../../../docs/product/experience/reading-and-choosing.md#illustrations), [what participants see](../../../docs/product/storyteller/library-and-workbench.md#what-participants-see), [my stories](../../../docs/product/experience/stories-home.md#my-stories).
- **SP-P6** **Written from this story, in the participant's own words.** The Storyteller gets the Story Prompt, the text a story begins with, its own instructions and the chosen option, all word for word and with nothing hidden beside them. It can look up everything the story holds at that passage.
  For: [a profile and a story's direction](../../../docs/product/storyteller/profiles-and-settings.md#a-profile-and-a-storys-direction), [nothing hidden shapes the writing](../../../docs/product/storyteller/profiles-and-settings.md#invariants), [honoring choices](../../../docs/product/storyteller/role-and-authority.md#honoring-choices), [working from the story's sources](../../../docs/product/storyteller/memory-and-research.md#working-from-the-storys-sources).
- **SP-P7** **What the Storyteller writes is a proposal.** It can read, write in its own workspace and hand in a passage. It cannot publish, spend, or give anybody a right. Whether and when the story ends is its judgment alone; that it can say so is not built yet. It says how a scene and an option look, in a few fixed values and never as a part of the screen. That it also says which pictures could be drawn, and where they stand in the text, is not built yet.
  For: [continuing a story](../../../docs/product/story/options-and-choices.md#continuing-a-story), [presentation](../../../docs/product/experience/reading-and-choosing.md#presentation), [illustrations](../../../docs/product/experience/reading-and-choosing.md#illustrations), [what the Storyteller never decides](../../../docs/product/storyteller/role-and-authority.md#what-the-storyteller-never-decides), [the model is not an authority](../../../docs/system/data-integrity.md#invariants), [model tools](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution).
- **SP-P8** **Work that was paid for is not lost.** When a server stops in the middle of a passage, another goes on from there. After a failure, a new try finds the notes and drafts that were made, and a passage handed in with mistakes can be corrected. A small mistake of the Storyteller with one of its tools does not end the work.
  For: [admitted work survives](../../../docs/system/durability-and-recovery.md#required-behavior), [the workspace](../../../docs/product/storyteller/library-and-workbench.md#the-workspace).
- **SP-P9** **A story never hangs.** Every passage that was begun ends, in a limited time, as a passage or as a failure that can be tried again. No story holds up another, however many are written at once, and nothing grows without a limit. In this first version, every passage that does not end its story offers at least two ways on.
  For: [work is bounded](../../../docs/system/performance-and-capacity.md#invariants), [many people at once](../../../docs/system/performance-and-capacity.md#design-load), [continuing a story](../../../docs/product/story/options-and-choices.md#continuing-a-story), [durability bounds](../../../docs/system/durability-and-recovery.md#bounds).
- **SP-P10** **An erased story cannot be read again.** Its passages, their titles and options, and the Storyteller's work can no longer be read, and nothing brings them back. Not erased yet are its Library, its title, its Story Prompt, its storyteller prompt and the names of its reference Libraries, which others keep, and the copies in execution histories and backups. Nobody can ask for an erasure yet.
  For: [erasure reaches every copy](../../../docs/system/privacy-and-data-lifecycle.md#erasure), [when an account is deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted).
- **SP-P11** **What happened can be looked up.** On the developers' own installation, a story that was started for inspection shows its developer every part of its writing, and each look is recorded. Measurements never hold a story's words. Where real participants play, nobody can look yet, although operators are to be able to.
  For: [operator investigation](../../../docs/product/experience/operator-investigation.md#required-behavior), [developer access](../../../docs/system/identity-and-access.md#operator-and-developer-access), [attempts are observable](../../../docs/system/observability-and-operability.md#telemetry), [Story Workbench Web](../../web/story-workbench/REQUIREMENTS.md).
- **SP-P12** **One engine behind every app.** The programs that serve the pages and those that write the passages use the same rules from here. A scripted story takes the same way as a live one, and a wrong setting is refused.
  For: [scripted and live are separate](../../../docs/system/financial-integrity.md#required-behavior), [engineering environment](../../../docs/system/engineering-environment.md#invariants), [API](../../../apps/api/REQUIREMENTS.md), [Worker](../../../apps/worker/REQUIREMENTS.md).

## Interface

### Offers

| Name                                                                                                                                            | Kind      | Statements                                                  |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ----------------------------------------------------------- |
| `.`: `createStoryPlay`, `StoryPlay` with the services below; the types `Actor`, `Mode`, `Refusal`                                               | function  | SP-39, SP-150                                               |
| `.`: `composeStoryPlayConfig` with its types                                                                                                    | function  | SP-122, SP-202, SP-239                                      |
| `start`, `choose`, `retry`                                                                                                                      | methods   | SP-11, SP-20, SP-40                                         |
| `requestSetup`, `changePrompt`, `keepSetup`, `beginStory`                                                                                       | methods   | SP-364, SP-365, SP-367, SP-368                              |
| Reads of a start, its offer, a story, the list and the passages                                                                                 | methods   | SP-18, SP-90, SP-94, SP-95, SP-97, SP-200, SP-437 to SP-439 |
| Reading the Story Prompts before the story begins                                                                                               | method    | SP-383                                                      |
| Reads of the story's Library as of a passage                                                                                                    | methods   | SP-96                                                       |
| Asking for an illustration and reading it                                                                                                       | methods   | SP-208, SP-217, SP-420 to SP-424                            |
| Erasing a story                                                                                                                                 | method    | SP-130                                                      |
| Subscribing to a story's changes; `toNoticeChannel`                                                                                             | methods   | SP-100, SP-101                                              |
| `./worker`: Activities, `createStoryPlayWorkerServices`, `toDescriberSettings`, `StoryWorkflowClient` and its factory, recovery schedule, times | functions | SP-50, SP-110, SP-202, SP-221, SP-242, SP-259, SP-357       |
| `./workflows`: `storyAttemptWorkflow`, `storyRecoveryWorkflow`, `storyIllustrationWorkflow`                                                     | Workflows | SP-110, SP-242, SP-212                                      |
| `./inspection`: `PreviewPublisherClient`, the inspection service's types                                                                        | class     | SP-140 to SP-149, SP-252                                    |
| `./schemas`, safe in a browser: the shapes of requests, answers, refusals, writer routes and inspection settings                                | schemas   | SP-39, SP-92, SP-193, SP-341                                |
| `./schemas`, safe in a browser: `paragraphsOf`, the paragraphs of a passage's text                                                              | function  | SP-418                                                      |
| `./db`: the eight tables and their value lists                                                                                                  | tables    | SP-160, SP-205                                              |

### Errors

A refusal is a value, `{ refused: code }`; the last three rows are thrown.

| Error                                                   | Means                                                                                                     | What changed                                   | Statements                    |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | ----------------------------- |
| `invalid_request` 400                                   | The input is malformed or beyond a limit                                                                  | Nothing                                        | SP-268, SP-208, SP-306, SP-97 |
| `allowance_used_up` 402                                 | The payer has no allowance left, or never had one                                                         | Nothing                                        | SP-36, SP-403                 |
| `not_found` 404                                         | There is no such story, passage or attempt for this actor                                                 | Nothing, for a command sent for the first time | SP-99, SP-272                 |
| `start_conflict` 409                                    | The client key belongs to another start                                                                   | Nothing by this request                        | SP-16                         |
| `already_chosen`, `out_of_date` 409                     | The passage has another continuation, or is no longer the current one; or a picture was tried again since | Nothing                                        | SP-21, SP-23, SP-421          |
| `not_retryable` 409                                     | The attempt named is not a failed one that may be retried                                                 | Nothing                                        | SP-40                         |
| `being_written`, `decision_open`, `setup_too_large` 409 | A setup is being written, waits for a decision, or is too large for the new prompt                        | Nothing                                        | SP-379, SP-381                |
| `not_offered` 422                                       | The passage did not offer this option                                                                     | Nothing                                        | SP-23, SP-436                 |
| `profile_unavailable` 422                               | The Storyteller cannot be used by this actor                                                              | Nothing                                        | SP-12                         |
| `mode_unavailable`, `inspection_unavailable` 422        | This deployment does not offer the mode, or inspection                                                    | Nothing                                        | SP-122, SP-142                |
| `writing_unavailable`, `writing_paused` 503             | The platform cannot pay for work now, or this payer's spending is frozen                                  | Nothing                                        | SP-36, SP-211, SP-403         |
| `StoryPlayUnavailable`, code `unavailable`              | Something the call needs was not available                                                                | Nothing                                        | SP-240, SP-271                |
| `StoryPlayOutcomeUnknown`, code `outcome_unknown`       | The answer to the commit was lost                                                                         | Unknown; the same command tells                | SP-271                        |
| `SubscriptionLimitReached`, code `rate_limited`         | A limit of open subscriptions is reached                                                                  | Nothing was opened                             | SP-198                        |

### Configuration

The package reads no environment variable; a host gives these to `composeStoryPlayConfig`.

| Setting                                                                                                                                                                                                | Required                                         | Checked by                                                 | Statements                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ | ---------------------------------------------------------- | ------------------------------------- |
| The database, and what the host does: start work, look it up, send notices, take previews and reports                                                                                                  | yes; look-ups, previews and reports are optional | the type                                                   | SP-50, SP-111, SP-180, SP-181, SP-224 |
| Deployment: `development` or `release`                                                                                                                                                                 | yes                                              | `offscreenDeploymentSchema`                                | SP-122, SP-142                        |
| Writer routes: for each mode the [settings of its model](../../ai/models/REQUIREMENTS.md#settings-of-a-model), the cap of a setup, of an opening and of a continuation and, if given, of a description | at least one mode                                | `writerRoutesSchema`, with `modelSettingsSchema` of Models | SP-31, SP-202, SP-241, SP-341         |
| Whether built-in storytellers stay in memory                                                                                                                                                           | yes                                              | the type                                                   | SP-239                                |
| Developers who may inspect                                                                                                                                                                             | no                                               | `inspectionConfigSchema`                                   | SP-140, SP-142                        |
| Where illustrations are kept and how their work starts                                                                                                                                                 | no: there are none without it                    | the type                                                   | SP-211                                |
| The logger of the process                                                                                                                                                                              | yes                                              | the type                                                   | SP-344                                |
| Suppliers whose costs are corrected later                                                                                                                                                              | no: none is corrected without it                 | the type                                                   | SP-316                                |

## Required behavior

A **step** is the work toward one setup or one passage: a setup step, the opening step, or one continuation.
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
  Nothing else is asked for, not even a title (STY-77), and nothing else that shapes the writing is added. (for SP-P6)
- **SP-268** If a storyteller prompt is blank, is beyond its bound or names no profile revision, the start is refused with `invalid_request`.
  Without it, a story would be written without the instructions its participant believes it has. (for SP-P6)
- **SP-12** Where no profile is named, the story uses the current revision of the built-in `novelist` ([default](../../../docs/product/storyteller/profiles-and-settings.md#profiles)).
  If the actor may not select the revision they name, or `novelist` is unavailable, the start is refused with `profile_unavailable`, and nothing is created. (for SP-P4, SP-P6)
- **SP-15** A start creates the story through Stories, with the actor as its only participant, and admits its first setup step in one transaction, or does neither.
  Without it, a story could exist that nobody is writing, or that nobody can open. (for SP-P1, SP-P9)
- **SP-16** A start is known by its actor and client key, compared as [Stories compares creations](../stories/REQUIREMENTS.md#required-behavior).
  The same start sent again gives the same story and step, with no new effect, however the first answer was lost.
  The same key with another request is refused with `start_conflict`, and nothing changes. (for SP-P1)
- **SP-18** After a lost answer, the actor can read by the client key what became of the start: not found; until the story begins, how its setup stands (SP-378); afterwards being started, failed with its retry, or playable with the story to open.
  Not found means only not saved yet: the same start sent again settles it. (for SP-P1, SP-P5)
- **SP-222** The catalogue of storytellers offers each profile with its instructions, so that a participant can read and edit them before starting. (for SP-P6)
- **SP-269** What a step keeps of its settings holds neither the Story Prompt, nor the storyteller prompt, nor the profile's instructions; all three are read from Stories.
  Without it, an erasure would have further copies to find. (for SP-P10)
- **SP-17** The Story Prompt reaches the Storyteller exactly as Stories keeps it, up to the longest that [Stories](../stories/REQUIREMENTS.md#bounds) allows: never cut, normalized or rewritten ([the prompt is kept](../../../docs/product/experience/story-creation.md#invariants)). (for SP-P6)

### The setup

A story begins in [two stages](../../../docs/product/story/configuration.md#setup-and-first-passage): a **setup**, the documents that the story rests on, and then its first passage.
A setup step is the work toward one setup; it has attempts, a workspace and a cap like every step.
The **current setup** is the latest that succeeded.
The story **begins** with its opening step.

- **SP-358** A start admits the story's first setup step, and no opening step, by the rules of SP-15, SP-16 and SP-30 to SP-36.
  A story that already has an opening step goes on as before, without a setup. (for SP-P1, SP-P3)
- **SP-359** A setup step ends with the documents to publish and those to keep at hand, and with no passage, no options and nothing to remove.
  Nothing starts after it by itself. (for SP-P3, SP-P7)
- **SP-380** **Limit:** a setup publishes at least one document and at most 64; another number is refused so that it can be corrected (SP-62).
  Without it, the Storyteller would be promised more documents than it can write, because each takes one of the tool calls of its turn. (for SP-P8, SP-P9)
- **SP-360** The Storyteller of a setup is given the story's own Library as empty, whatever an earlier setup left there, and its references as in every step.
  Without it, a story could keep things from a prompt that its participant has changed. (for SP-P6)
- **SP-361** Publishing a setup saves at once its documents, as a replacement of all that the Library held ([LIB-52](../library/REQUIREMENTS.md#replacing-all-documents)), the documents at hand, the setup as the current one, and the end of the step and attempt, or none of them.
  Until then, and when the setup fails, the one before stays current. (for SP-P2)
- **SP-362** A submission of a setup is checked against the same replacement that would be published, and refused if its documents at hand would not fit, with the Story Prompt, into what the first passage can be given (SP-231).
  Without it, an accepted setup could fail to publish, or leave a story that cannot begin. (for SP-P8, SP-P9)
- **SP-363** Wherever a passage marks a step as finished, a published setup does so for its step: in a repeated publication, for writes to its workspace, in recovery and in every read.
  Without it, a finished setup would be shown as being written for ever. (for SP-P5, SP-P9)
- **SP-364** Until the story begins, a participant who may play can ask for another setup, naming the latest setup step and the revision they saw; it is written with that revision.
  Without the revision, a page that has not heard of a change could spend allowance on a Story Prompt that it never showed. (for SP-P3, SP-P6)
- **SP-365** Until the story begins, and while no setup is being written, a participant who may play can change the Story Prompt, within the bounds of a start, naming the revision they saw ([STY-74](../stories/REQUIREMENTS.md#changing-the-story-prompt-before-the-story-begins)).
  This starts nothing and costs nothing. (for SP-P3, SP-P6)
- **SP-366** A **decision is open** while there is a current setup and the current Story Prompt differs, as text, from the one it was written for and, if it was kept, from the one it was kept for.
  Saving the earlier text again closes it. (for SP-P5, SP-P6)
- **SP-367** While a decision is open and no setup is being written, a participant who may play can keep the current setup, naming it and the revision they saw; this closes the decision, starts nothing and costs nothing.
  Asked while no decision is open, it is answered as kept and changes nothing. (for SP-P3, SP-P6)
- **SP-381** Keeping a setup is refused with `setup_too_large` if its documents at hand and the changed Story Prompt would not fit into what the first passage can be given (SP-231); only the command finds this, so the view still offers it.
  Another setup and another change of the prompt stay possible.
  Without the refusal, the story could never begin. (for SP-P9)
- **SP-368** A participant who may play can ask for the first passage, naming the current setup and the revision they saw; this admits the opening step with that revision.
  Without the revision, a story could begin with a Story Prompt that its participant was never shown. (for SP-P3, SP-P6)
- **SP-379** A new command of this section is refused with the first of these that is so: `not_found`; `out_of_date`, when the story has begun or what the command names, the revision included, is no longer the latest; `being_written`, while a setup is; `decision_open`, for the first passage.
  Then the rules of [admitting a step](#admitting-a-step) apply. (for SP-P1, SP-P5)
- **SP-369** A command of this section sent before is answered as SP-273 says: another setup with the step that followed the one named and the first passage with the opening step, both also after the Story Prompt changed; a current prompt with its revision; a kept setup as kept. (for SP-P1)
- **SP-382** The commands of this section are decided under the story's lock, so that of those sent at the same time none acts on a state that another has changed. (for SP-P1)
- **SP-370** A new retry of a setup step (SP-40) is refused with `out_of_date` once another setup step is the latest, the story has an opening step, or the Story Prompt is no longer that of the step.
  Without it, a page left open could replace the setup of a story that has begun. (for SP-P1, SP-P2)
- **SP-371** Passage 0 stands for the current setup: the opening step has its documents at hand and its Library, and SP-96 reads it so. (for SP-P5, SP-P6)
- **SP-372** Of the versions that a document had by the current setup, the participant and the Storyteller are given only the newest, with passage 0; what was left of an earlier setup is not there, also when it is named.
  Without it, the history would tell of documents that never belonged to the story. (for SP-P5)
- **SP-373** Until the story begins, the story view gives the state of the latest setup step (SP-90), any current setup, and whether a decision is open.
  Whoever may play is also given the possible commands of this section, and the retry of a failed setup, unless SP-370 refuses it. (for SP-P4, SP-P5)
- **SP-383** Until the story begins, a participant who may play can read its current Story Prompt with its revision and, while a decision is open, the one that the setup was kept for, else written for.
  Without it, the page could neither show what is changed nor undo it. (for SP-P5, SP-P6)
- **SP-378** Until the story begins, the outcome of a start and the list of stories say that its setup is being written, while a setup is; else that it is ready, when there is a current one; else that it failed. (for SP-P5)
- **SP-374** The writer routes give a cap, and the execution policy work limits, for a setup, an opening and a continuation each; a route without one of the three caps is refused.
  A setup has the values that an opening had, and an opening those of a continuation, because its documents are written already. (for SP-P3)
- **SP-375** The inspection of a setup step shows what it published, also when another setup has replaced it. (for SP-P11)

### Continuing a story

- **SP-20** A participant who may play can continue the story by choosing one option of its current passage; the command names the passage and the option. (for SP-P1)
- **SP-21** A passage has at most one continuation.
  Once one is admitted, a command with another option of that passage is refused with `already_chosen`, and nothing changes.
  Of commands sent at the same time for one passage, exactly one is admitted. (for SP-P1)
- **SP-22** The command that admitted a continuation, sent again, gives that continuation and its present state, with no new effect, whatever has changed since: the allowance, another step or the story's passage. (for SP-P1)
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
- **SP-33** Only a current participant who may play can start a step; reading, administering or inspecting a story does not allow it ([story membership](../../../docs/system/identity-and-access.md#story-membership)). (for SP-P4)
- **SP-36** Usage's refusals become the participant's ([USG-10, USG-119](../../commerce/usage/REQUIREMENTS.md#opening-an-operation)): `allowance_used_up` for an account limit or no allowance, which never says that a one-time allowance renews; `writing_unavailable` for the platform's limit or an unknown payer; `writing_paused` for a freeze.
  Any other answer is a defect. (for SP-P3, SP-P5)
- **SP-274** The allowance alone permits a live step: no feature and no count of earlier steps limits it, however many steps a funded, unrestricted account has started.
  How fast commands may come is limited by the API ([API-27](../../../apps/api/REQUIREMENTS.md)). (inspection) (for SP-P3)
- **SP-202** A step's cap is set aside for one route alone, the one Models names for the model of the step's mode ([MOD-182](../../ai/models/REQUIREMENTS.md#settings-of-a-model)), and each model call reserves under it.
  Without it, one step's money could be booked under two suppliers. (for SP-P3)
- **SP-341** `writerRoutesSchema` refuses routes with no mode, a route without the cap of a setup, of an opening or of a continuation, and a cap that is not a whole number of at most 19 digits; a description's cap may be absent.
  Without it, a host would write nothing, or spend without limit. (for SP-P3, SP-P12)
- **SP-241** The output limit handed over with the quote of a model call is that of the mode's model, the one the quote is priced at ([MEX-194](../../ai/model-execution/REQUIREMENTS.md#required-behavior)).
  Without it, the writer could be allowed a far longer answer than the money held for it covers. (for SP-P3)
- **SP-37** A step in progress in another story or another account refuses no step. (for SP-P9)
- **SP-39** Every refusal is one code of a closed set, exported with the HTTP status it is answered with ([API-41](../../../apps/api/REQUIREMENTS.md)). (for SP-P5, SP-P12)
- **SP-272** For each code, the package says whether it proves that the command started nothing, and exports the check.
  `start_conflict` does not: that key may have started something.
  `not_found` proves it only for a first sending: a start, choice or retry admitted before is not found either, once its actor lost the story. (for SP-P1, SP-P5)
- **SP-271** When the answer to a command's commit is lost, the command throws `StoryPlayOutcomeUnknown`, and the same command sent again tells what happened (SP-22).
  When Usage could not begin or finish the transaction, it throws `StoryPlayUnavailable`, and nothing changed. (for SP-P1, SP-P5)

### Retrying a step

- **SP-40** After an attempt has failed, a participant who may play can retry the step; the command names the failed attempt.
  The retry is a new attempt of the same step, from the same base, option and settings, admitted and paid for like any other.
  A first passage that is tried again keeps its setup. (for SP-P9)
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
- **SP-335** If the story's settings change while a step is open, that neither stops nor changes its attempts, a retry included; the change governs the passages begun after it ([changing the configuration](../../../docs/product/story/configuration.md#changing-the-configuration)).
  Without it, an adjustment would throw away a passage that is being paid for, and its step could never be retried. (for SP-P6, SP-P8)
- **SP-277** If a new version of the program changed the tools, the route or the work limits that an attempt was admitted with, the attempt is refused before its first model call ([model tools](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution)); a retry is admitted under the new ones. (not built)
  Without it, an attempt goes on under rules that nobody checked for it. (for SP-P7)
- **SP-234** A step's captured settings are read once for its briefing and at most once for each check of a submission, and publishing does not read them.
  Without it, many stories written at once would each load the same long texts again and again. (for SP-P9)
- **SP-53** The Storyteller is given a bounded orientation: the Story Prompt and the instructions (the storyteller prompt, else the profile's) word for word, the latest passage, and the chosen option or the task of the setup or of the opening.
  A setup has no passage.
  It is never given the whole Library ([working from the sources](../../../docs/product/storyteller/memory-and-research.md#working-from-the-storys-sources)). (for SP-P6)
- **SP-407** The orientation of an opening or a continuation says the number of the passage to write, as `passage_read` will take it (SP-83), also on a retry.
  Without it, the Storyteller would guess which earlier passages there are. (for SP-P6)
- **SP-278** The orientation also holds the full text of every document at hand, as the Library has it at the step's base; a setup has none, and an opening those of the current setup (SP-371). (for SP-P6)
- **SP-54** The Storyteller can only read the story's Library and references with the four tools of the Library ([LIB-17](../library/REQUIREMENTS.md#the-storytellers-tools)); read and search published passages (not in a setup); read, write, edit, move and delete files of the step's workspace; load a skill, if its profile has any; and submit.
  No tool gives access, spends or publishes ([skills grant nothing](../../../docs/product/storyteller/library-and-workbench.md#invariants)). (for SP-P7)
- **SP-55** The Library tools of a step are bound to the story's own Library at the step's base (SP-360, SP-371), and to each captured reference at its captured edition, so a read gives what was committed as of the base: nothing published later, nothing of another story, and nothing of another step's workspace ([stories stay apart](../../../docs/system/identity-and-access.md#invariants), [LIB-19](../library/REQUIREMENTS.md#the-storytellers-tools)). (for SP-P4, SP-P6)
- **SP-60** An attempt sends nothing beyond its work limits ([Agents](../../ai/agents/REQUIREMENTS.md#bounds)) or after its deadline; reaching one fails the attempt. (for SP-P3, SP-P9)

### Tool calls

- **SP-57** Each tool call has an identity of its own that stays the same when it is repeated, and an effect that was committed is never applied twice.
  Agents records the call and answers a repeat of it ([AGT-166 to AGT-169](../../ai/agents/REQUIREMENTS.md#the-record-of-tool-calls)). (for SP-P8)
- **SP-279** A call whose effect is unknown ([AGT-170](../../ai/agents/REQUIREMENTS.md#the-record-of-tool-calls)) fails the attempt, unless it was a submission that did seal it, which is published (SP-82).
  A retry goes on from what the workspace holds. (for SP-P8, SP-P9)
- **SP-280** A call that Agents leaves without a record, to run again ([AGT-171](../../ai/agents/REQUIREMENTS.md#the-record-of-tool-calls)), gives no answer: its part ends with an error.
  Without it, a fault of the server would become an answer to the Storyteller. (for SP-P8)
- **SP-281** The error of such a call names the tool and the kind of what was thrown, never its message.
  Without it, words of the story could reach the records of Temporal. (for SP-P4)
- **SP-282** These are answers, and are recorded ([AGT-172](../../ai/agents/REQUIREMENTS.md#the-record-of-tool-calls)): a refusal, a call that found the attempt ended, a result that could not be shown to the model, and a call of a withdrawn attempt (SP-64). (for SP-P8, SP-P11)
- **SP-285** Each refusal of a tool of Story Play's own says in words what to do, beside its code; the Library's tools do the same ([LIB-26](../library/REQUIREMENTS.md#the-storytellers-tools)).
  Without it, the Storyteller spends paid calls on guessing. (for SP-P8)
- **SP-340** An attempt goes on after its Storyteller called a tool that it was not offered or asked for a result that is too large, and is told what was wrong ([AGT-9, AGT-17](../../ai/agents/REQUIREMENTS.md#required-behavior)); it also goes on after a call id that was used twice ([AGT-11](../../ai/agents/REQUIREMENTS.md#required-behavior)).
  Without it, one wrong name would lose a passage that was almost done. (for SP-P8)
- **SP-229** Every field of every tool of Story Play is described, enough to use it; the Library's likewise ([LIB-25](../library/REQUIREMENTS.md#the-storytellers-tools)).
  `submit` says what each part of a proposal does, the form of a Library path, and each count and size a proposal is held to, taken from where it is enforced. (for SP-P8)
- **SP-346** The refusal of a write that would make a file too large says how many bytes a file may hold.
  Without it, the Storyteller cannot tell how much to keep. (for SP-P8)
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
- **SP-405** `passage_read` and `passage_search` reach only this story's passages up to the step's base: nothing published later and nothing of another story. (for SP-P4, SP-P6)
- **SP-406** `passage_search` finds the passages whose text holds at least one word of the query, compared as in a search of the Library (DC-172 to DC-178).
  Those with more of its different words come first, then those with more of them in one paragraph, then the later ones. (for SP-P6)
- **SP-409** Each match gives the passage's number, its title if it has one, the offset of its best paragraph, which `passage_read` takes, and an excerpt around the first word found there. (for SP-P6)
- **SP-410** The answer says how many of the searched passages match, and, if older ones were not searched, the number to go on from; so does an answer without matches. (for SP-P6)
- **SP-411** A passage whose text cannot be read is named as unread by its number. (for SP-P11)
- **SP-412** A query without a word, with more than 32 different words, or with a NUL character or half of a character pair is refused, saying what to give instead. (for SP-P8)
- **SP-414** The search keeps no words of a passage outside its stored text. (inspection)
  Without it, an erasure would have a further copy to find. (for SP-P10)

### Submitting a passage

- **SP-61** A step toward a passage ends when the Storyteller submits one proposal (a setup step: SP-359): the passage in Markdown, a title if it has one, the options, unless it ends the story (SP-428), the documents to publish, the documents to remove, and the documents to keep at hand. (for SP-P7)
- **SP-400** Before a proposal is checked, its title, its options and a passage given as text lose every NUL character, and half of a character pair becomes U+FFFD; what is sealed is what was checked.
  Half a pair from a model ends the turn before that ([AGT-103](../../ai/agents/REQUIREMENTS.md)).
  Without it, a NUL character would cost the passage. (for SP-P7, SP-P8)
- **SP-401** A title over its bound is then cut at a character, and a blank one means that the passage has none.
  Without it, a long title would cost the passage. (for SP-P7, SP-P8)
- **SP-342** A document to publish is a Library path with a workspace file, with the path that the document had before, or with both: a move, which without a file keeps the text ([LIB-47](../library/REQUIREMENTS.md#checking-and-saving-changes)).
  Without it, a renamed document would lose its history. (for SP-P6)
- **SP-290** Each option has a label that names what is attempted and, if given, what the participant's side knows of its cost and its risk ([options](../../../docs/product/story/options-and-choices.md#options)). (for SP-P5)
- **SP-62** A proposal that could not be published is refused so that it can be corrected: one answer names every problem that was found, in words, with the field and the value it is about, and nothing is sealed.
  What tidying mends (SP-400, SP-401) is no problem. (for SP-P8)
- **SP-291** An accepted proposal seals the attempt, and the seal is final.
  It never fails to publish because of what it says: every rule that could refuse it (SP-231, SP-292 to SP-298, SP-429) is checked before the seal. (for SP-P2, SP-P8)
- **SP-292** Refused for its form is a proposal with a number of options outside SP-192, a size beyond its bound other than a title's, an empty passage, a document to publish with neither a file nor an earlier path, or a path that cannot be stored (SP-402). (for SP-P8)
- **SP-402** A path of a file or document with a NUL character or half of a character pair cannot be stored.
  It is refused and not tidied, because a changed path would name another document. (for SP-P8)
- **SP-293** Refused for its changes is a proposal that names a missing workspace file, or whose changes the Library finds wrong ([LIB-33, LIB-49](../library/REQUIREMENTS.md#checking-and-saving-changes)), the documents it keeps at hand being those expected afterwards. (for SP-P8)
- **SP-294** Refused is also whatever the Library finds wrong in the paths of the changes and in the edition they would make ([LIB-34, LIB-36](../library/REQUIREMENTS.md#checking-and-saving-changes)). (for SP-P8)
- **SP-295** A file that the Library finds to be a copy ([LIB-35](../library/REQUIREMENTS.md#checking-and-saving-changes)) is refused, naming the document that holds its text.
  Without it, the Storyteller would not know what to publish instead, and could work from the wrong one. (for SP-P6)
- **SP-296** A document published at its own path with its text unchanged changes nothing, and is accepted; a passage that changes nothing else keeps the Library's edition ([LIB-39](../library/REQUIREMENTS.md#checking-and-saving-changes)). (for SP-P8)
- **SP-297** When a missing workspace file of an entry without an earlier path has the path of a Library document, the refusal says that the document is already there and stays unless a changed text is published. (for SP-P8)
- **SP-343** When an entry with an earlier path names a missing workspace file, the refusal says to leave the file out, which moves the document with its text. (for SP-P8)
- **SP-298** The passage is kept by itself and is no Library document: publishing the passage's file, or a text equal to the passage, is refused with that reason.
  Without it, the Storyteller would find the same text twice, as a passage and as a note. (for SP-P6)
- **SP-231** A proposal that does not end its story (SP-433) is refused, naming the size and the bound, if its passage and documents at hand would not fit, with the Story Prompt, into what the next step can be given ([Agents](../../ai/agents/REQUIREMENTS.md#bounds)).
  Without it, the story could not go on after that passage. (for SP-P9)
- **SP-408** SP-231 counts every word that the next step is given; the longest option and the longest passage number stand for those not known yet.
  Without it, a passage could be published after which no step can start. (for SP-P9)

### The end of a story

Constrained by [continuing a story](../../../docs/product/story/options-and-choices.md#continuing-a-story).
A passage **ends its story** where the Storyteller submitted it as the last one.
A story **has ended** when its latest passage ends it.
When to end one is the Storyteller's judgment, and what it is told of that is [Storyteller's](../storyteller/REQUIREMENTS.md#what-the-storyteller-is-told) (STL-101).

- **SP-428** The Storyteller can end the story with any passage, the first included: it submits the passage with `ends: true` and with no options or an empty list of them.
  Without it, a story could only be left, never finished. (for SP-P7)
- **SP-429** A submission with both `ends: true` and options is refused, and the refusal says to leave out the options to end the story, or `ends` to go on.
  Without it, buttons would stand under an ending, or the Storyteller would not learn that its story goes on. (for SP-P5, SP-P8)
- **SP-430** The refusal of a submission with neither options nor `ends: true` names both ways out: 2 to 5 options, or `ends: true` where the tale is over.
  Without it, the Storyteller would invent options for a finished tale. (for SP-P8)
- **SP-431** Any other value of `ends` than `true` counts as not given: with it, a submission without options is refused (SP-430), and none is for the value itself, unless Agents takes that from no tool (AGT-48).
  Without it, a passage would be written and paid for again because of a slip. (for SP-P8)
- **SP-432** `submit` for a passage tells the Storyteller that `ends` ends the story for good, and that options are left out with it; its form does not require options.
  Without it, a model that fills in every required field would send both. (for SP-P7, SP-P8)
- **SP-433** SP-231 refuses no passage that ends its story.
  Without it, an ending would be refused for a next step that never comes. (for SP-P8)
- **SP-434** That a passage ends its story is saved in the transaction that publishes it (SP-81), or neither is; after that it never changes (SP-161).
  It holds no words, and an erasure leaves it.
  Without it, a finished story could stand there with nothing to choose and no word of its end. (for SP-P2, SP-P5)
- **SP-435** The database refuses a passage that ends its story and offers options.
  Without it, a fault could publish a story that has ended and goes on. (for SP-P5)
- **SP-436** After a passage that ends its story, no command starts a step: a new choice from it is refused with `not_offered` (SP-23), and the choice that led to it, sent again, gives its step (SP-22).
  Without it, somebody could be charged for going on after the end. (for SP-P3, SP-P5)
- **SP-437** The story view, the read of one passage and the entry of a passage in the pages (SP-94) say of a passage that ends its story that it does, and of any other nothing about an end.
  Without it, a page could only guess the end from missing options. (for SP-P5)
- **SP-438** While a story has ended, its view offers no next step, although the reader may play.
  Without it, a page would invite to what every command refuses. (for SP-P5)
- **SP-439** The list of stories (SP-97) gives an ended story the state `ended` instead of `playable`; the outcome of its start (SP-18) stays `playable`.
  Without the second, a start whose answer was lost would lead to no story. (for SP-P5)
- **SP-440** A sealed proposal says something about an end only where it ends the story.
  Without it, a Worker that does not know `ends` yet could publish no sealed passage during an update. (for SP-P2, SP-P8)
- **SP-441** No release can end a story before the release that reads an ending in a sealed proposal, the story view, the entry of a passage and the list of stories runs everywhere. (inspection)
  Without it, a paid ending could stay unpublished during an update, or a page fail to show the story. (for SP-P5, SP-P8)

### The look of a passage

Constrained by [presentation](../../../docs/product/experience/reading-and-choosing.md#presentation).
A passage's **look** is that of a scene, or **neutral**; an option's **style** is how the Storyteller dressed it.
How either is drawn is the page's ([Story Play Web](../../web/story-play/REQUIREMENTS.md#the-look-of-the-page)).

| Of        | Value            | May be                                                                            | Says                                      |
| --------- | ---------------- | --------------------------------------------------------------------------------- | ----------------------------------------- |
| A scene   | `base`, `second` | A color: `#` and six hexadecimal digits, in either case                           | The two colors of the surroundings        |
| A scene   | `light`          | A color: `#` and six hexadecimal digits, in either case                           | The color of a light                      |
| A scene   | `direction`      | `above`, `below`, `left`, `right`, `around`                                       | Where the light comes from                |
| A scene   | `spread`         | `soft`, `focused`                                                                 | How wide the light falls                  |
| A scene   | `haze`           | `none`, `faint`, `dense`                                                          | A veil over the surroundings              |
| A scene   | `texture`        | `smooth`, `grainy`, `rough`, `organic`                                            | A still pattern over them                 |
| An option | `tone`           | `plain`, `red`, `amber`, `green`, `teal`, `blue`, `violet`                        | The color of its border, surface and sign |
| An option | `glow`           | `false`, `true`                                                                   | A soft light around it                    |
| An option | `symbol`         | `none`, `combat`, `talk`, `trade`, `travel`, `search`, `mystery`, `rest`, `craft` | A small sign before its words             |

- **SP-385** A passage's look is a scene with all seven values of the table, or neutral; it holds nothing else.
  Without it, a passage could name a part of the screen, or a look that no page can draw. (for SP-P7)
- **SP-386** An option may have a style; a value of the table that it lacks, or all without a style, is the first of its list: plain, no glow, no sign. (for SP-P7)
- **SP-387** An option's label, cost, risk and place, whether it can be chosen, and what choosing it does are the same with any style and without one.
  Without it, a look could hide a choice or promise an outcome. (for SP-P5)
- **SP-388** A published passage keeps its whole look: the scene that it was submitted with; neutral, where it was submitted as neutral; and where it was submitted with neither, a copy of what the passage before it keeps.
  Passage 1 is then neutral.
  Without the copy, an earlier passage could not be shown from itself alone. (for SP-P2)
- **SP-389** The look is settled and saved in the transaction that publishes its passage (SP-81), under the story's lock: a publication that fails at any point leaves none, and a repeated one changes none. (for SP-P2)
- **SP-390** The story view and the read of one passage give the passage's look, and every read that gives a passage's options gives their styles. (for SP-P2)
- **SP-391** A passage stored without a look, or with an unknown format or word in it, is given as neutral, and an option with such a style as plain.
  Unknown fields of either are ignored.
  Without it, a newer look would make a passage unreadable to an older version. (for SP-P2)
- **SP-392** `submit` for a passage tells the Storyteller every allowed value of `scene`, an object with all seven values or `"neutral"`, and of an option's `style`, with only those it wants; it may leave out both, and the last scene then goes on.
  `submit` for a setup names neither. (for SP-P7)
- **SP-393** `submit` tells the Storyteller that the words of an option have to say everything that its style suggests.
  Without it, whoever does not see the style would miss a warning. (for SP-P5)
- **SP-394** Whatever stands in the place of a scene, a style or one of their values, no submission is refused for it, unless it is one that Agents takes from no tool (AGT-48); every other rule for a submission holds unchanged (SP-62).
  Without it, a passage would be written and paid for again because of a color. (for SP-P8)
- **SP-395** Each value is read by itself: where the table has a list and the value is missing or not in it, the first of the list is taken.
  A field that no option, scene or style has is left out.
  A style that is no object counts as none. (for SP-P8)
- **SP-396** A scene's missing or unusable `second` or `light` becomes its `base`, and such a `base` first becomes the usable one of `second` and `light`, in this order.
  A scene without a usable color, and anything but an object or `"neutral"`, counts as left out, so that the last look goes on (SP-388). (for SP-P8)
- **SP-397** The orientation of a continuation names the look of the latest passage, neutral too, in one line with its values.
  The line has a greatest length, which counts towards what the next step can be given (SP-231).
  Without it, the Storyteller cannot tell which scene goes on. (for SP-P6)
- **SP-398** The span of the `submit` call that seals a passage carries, as `offscreen.story.look.replaced`, how many values were given and not taken as given, unknown fields included, or were missing in a scene that was taken.
  Neither a span nor a log holds a value.
  Without it, nobody would see that a Storyteller keeps getting it wrong. (for SP-P11)
- **SP-399** An erasure empties the look of every passage of the story together with its title and options (SP-318), and the database lets the look be changed in no other way (SP-345).
  The passage then reads as neutral. (for SP-P2, SP-P10)

### The pictures that a passage offers

Constrained by [illustrations](../../../docs/product/experience/reading-and-choosing.md#illustrations).
What an offer is and how a wrong value is taken is [Illustrations'](../illustrations/REQUIREMENTS.md#what-the-storyteller-offers); which release brings each statement stands [there](../illustrations/REQUIREMENTS.md#from-one-picture-to-offered-ones) too.

- **SP-415** Where the story's mode has a picture generator, `submit` for a passage has a field `pictures`: a list of offers with every value and bound of [IL-22](../illustrations/REQUIREMENTS.md#what-the-storyteller-offers), which may be left out.
  Elsewhere, and for a setup, there is no such field. (not built)
  Without the second, a story without pictures would pay for their words. (for SP-P3, SP-P7)
- **SP-416** `submit` says that most passages need no picture or one, and that a prompt tells in one to three sentences what can be seen at one moment: who is there, how each looks, the place and the light, without names or lettering. (not built)
  Without it, a hero could look different in every picture. (for SP-P5, SP-P7)
- **SP-417** Whatever stands in `pictures`, no submission is refused for it, unless it is one that Agents takes from no tool (AGT-48); every other rule for a submission holds unchanged (SP-62).
  Without it, a passage would be written and paid for again because of a picture. (for SP-P8)
- **SP-418** The paragraphs of a passage are its parts between blank lines; a single line break stays inside its paragraph.
  The place of an offer counts them, and `./schemas` gives the page the same rule.
  Without it, a picture would stand elsewhere than the Storyteller meant. (for SP-P5)
- **SP-442** The usable offers are sealed with the proposal from the release on that tells the Storyteller of them (SP-415). (not built)
  Until then `pictures` is taken and left out of what is sealed: a release before C1 could not publish a proposal that holds them. (for SP-P2, SP-P8)
- **SP-419** The usable offers of a sealed proposal are saved in the transaction that publishes the passage (SP-81), under the story's lock.
  A publication that fails at any point leaves none, and a repeated one changes none. (for SP-P2)
- **SP-425** From C3 to C4, the shape of a passage in `./schemas` still takes the illustration of SP-213, and nothing is shown of it. (not built)
  Without it, a page of C3 could not read a passage that a server of C2 gives. (for SP-P5)
- **SP-426** Every release from C1 on reads and publishes a sealed proposal of its neighbour, with pictures and without, and also one that ends its story, once SP-441 lets a story end.
  Without it, a passage that was paid for could not be published during an update. (for SP-P2, SP-P8)
- **SP-427** No release for offers adds, removes or reorders a call of a Workflow (SP-337), and what the Activities `imageJobSubmit` and `attemptToolCall` return keeps its form. (not built)
  Without it, a passage or a picture that is under way would fail during an update. (for SP-P8)

### Paying for model calls

- **SP-58** Every model call goes through [Model Execution](../../ai/model-execution/REQUIREMENTS.md#required-behavior), with the story as the scope of its texts, the story's lock and `admit` (SP-207).
  What it guarantees holds here: one recorded input and deadline, one reservation, one send and one settlement; what was answered is never sent again, and what was not sent is released. (for SP-P3, SP-P8)
- **SP-332** The turn goes on only with an answer that Model Execution accepted, and with the token counts the provider reported, also when the call is repeated ([MEX-70, MEX-192](../../ai/model-execution/REQUIREMENTS.md#required-behavior)).
  Two different provider ids for one call do not stop it: the answer is used, and its cost is an estimate (MEX-14, MEX-69). (for SP-P3, SP-P8)
- **SP-207** Model Execution asks through `admit`, before a call is sent and when it is settled, whether it may go on.
  The answer is yes only while the attempt runs, nobody asked to cancel it, the story exists and the participant may play.
  It is read under the story's lock and changes nothing ([MEX-6, MEX-105, MEX-190](../../ai/model-execution/REQUIREMENTS.md#required-behavior)). (for SP-P3, SP-P4)
- **SP-69** A turn that was cancelled never goes on from a model answer that comes or is found later; what that answer cost is still settled. (for SP-P3)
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
- **SP-264** In Temporal, each model call is named by its number in the turn, and each tool call by its own identity (SP-57).
  Without it, a new version of the program that makes two calls in another order would give one the recorded answer of the other. (for SP-P8)
- **SP-337** A change that would ask a recorded execution of the attempt, recovery or illustration Workflow for another part than it recorded, under another name or in another order, fails a test.
  Without it, a build that carried on such an execution would stop it where it stands, with paid work in it. (for SP-P8)
- **SP-261** A cancelled execution ends only when the part it was running has ended.
  Without it, recovery could end an attempt while its model call is still being answered. (for SP-P8)
- **SP-263** If a stored payload of the execution that a part needs is gone, the part is not tried again, and no model call is sent again for it.
  Without it, a loss that is final would be tried as if it could pass. (for SP-P3, SP-P9)
- **SP-250** When a turn ends, each tool call that was proposed and never ran is recorded ([AGT-175](../../ai/agents/REQUIREMENTS.md#the-record-of-tool-calls)) under its place in the turn; a tool that does not exist is recorded as `unknown`.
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
- **SP-89** Before passage 1 is published, the story view has no passage and gives in the same words the state of the opening step or, until the story begins, of the latest setup step (SP-373).
  A view that cannot be read whole fails, and says nothing half known. (for SP-P5)
- **SP-91** The story view says that an option can be chosen only when there is a current passage, no continuation is being written or has failed, and the reader may play (SP-33). (for SP-P4, SP-P5)
- **SP-92** What the Storyteller does now (searching, reading, drafting, revising, submitting) is taken from the committed records of the attempt; nothing is reported that did not happen ([while the Storyteller works](../../../docs/product/experience/reading-and-choosing.md#while-the-storyteller-works)). (for SP-P5)
- **SP-94** A participant can read the story's passages, newest first, in pages, each with a cursor for older ones.
  An entry has the passage's number, title, a preview, its options and when it was published. (for SP-P2)
- **SP-95** A participant can read one passage by its number exactly as it was published: text, title, options, the option chosen from it, and what it was published with (SP-84).
  No later change of the story alters it, and its options start nothing. (for SP-P2)
- **SP-96** A participant can read the story's Library as of any passage, or of passage 0 (SP-371): the list of its documents, one version of a document, and its versions up to that passage.
  Every document it held by then is shown ([what participants see](../../../docs/product/storyteller/library-and-workbench.md#what-participants-see)), as the Library reads the edition published with that passage ([LIB-4, LIB-9, LIB-10](../library/REQUIREMENTS.md#required-behavior)). (for SP-P5)
- **SP-306** A cursor of the Library list that the Library answers as invalid at the passage's edition ([LIB-6](../library/REQUIREMENTS.md#listing-documents)) is refused with `invalid_request`. (for SP-P4, SP-P5)
- **SP-307** Each version of a document is given with the passage it came with; one that is older than passage 1, from the current setup or from the Library's beginning, is given with passage 0. (for SP-P2)
- **SP-97** A signed-in actor can read the list of their stories in pages, newest membership first: each with its title, its state (that of its setup (SP-378), being started, opening failed with its retry, playable, or ended (SP-439)) and the name of its profile ([my stories](../../../docs/product/experience/stories-home.md#my-stories)).
  A cursor that is malformed or somebody else's is refused with `invalid_request`. (for SP-P4, SP-P5)
- **SP-233** A full page of the story list takes no more database reads than a page of one story, and reads no storyteller prompt.
  Without it, the home page of many people at once would keep the database busy. (for SP-P9)
- **SP-200** Before a start, a signed-in actor can read whether a mode is offered (SP-122).
  A value that is no mode is refused with `invalid_request`, and a mode that is not offered with `mode_unavailable`. (for SP-P5)
- **SP-403** For an offered mode, that read is refused in the words of SP-36 when a start would now be refused for money: the payer's spending is frozen, or what a setup sets aside does not fit what is left. (for SP-P5)
- **SP-404** That answer promises nothing: the read sets nothing aside, opens nothing and takes no lock ([USG-286](../../commerce/usage/REQUIREMENTS.md#opening-an-operation)), and the start decides anew. (for SP-P5)
- **SP-98** No read admits, starts, retries, spends or changes anything ([reading is not steering](../../../docs/product/story/options-and-choices.md#invariants)). (for SP-P1, SP-P3)
- **SP-384** Each entry of the list says whether the actor may rename the story, which is who administers it ([STY-79](../stories/REQUIREMENTS.md#a-storys-name)).
  Without it, a page would offer a change that is refused. (for SP-P7)
- **SP-99** Each read and command checks the actor's present membership before it reads what is protected.
  A story that is missing and one the actor may not read are both answered `not_found`, with nothing that tells them apart. (for SP-P4)

### Illustrations

An illustration's record, price and job are [Illustrations'](../illustrations/REQUIREMENTS.md); the generator is [Images](../../ai/images/REQUIREMENTS.md); the image job is [Image Jobs'](../../ai/image-jobs/REQUIREMENTS.md#required-behavior).

- **SP-208** A participant who may read and play can ask for an illustration of a published passage that has one to ask for ([IL-30, IL-37](../illustrations/REQUIREMENTS.md#asking-for-an-offer)).
  A missing, erased or foreign story, a passage that is not published, and an actor without both rights get `not_found`; a malformed request gets `invalid_request`. (for SP-P4, SP-P5)
- **SP-211** A request for a mode that has no picture to offer ([IL-2](../illustrations/REQUIREMENTS.md#opening)) is refused with `writing_unavailable`. (for SP-P3)
- **SP-309** `composeStoryPlayConfig` offers the generators that [IL-13](../illustrations/REQUIREMENTS.md#generators) gives for its deployment, and no other. (inspection)
  Without it, a live story would show an invented picture, or send its words to a supplier that nobody has chosen. (for SP-P3, SP-P12)
- **SP-212** A request that is admitted opens the illustration ([IL-3, IL-4](../illustrations/REQUIREMENTS.md#opening)) in one transaction; where its money is refused, the request is refused as a step is (SP-36).
  That the passage is published is checked under the story's lock, in that transaction.
  The Workflow starts after it; a start that fails is no refusal (SP-221). (for SP-P1, SP-P3)
- **SP-338** The job's Workflow is that of Image Jobs ([IMJ-68](../../ai/image-jobs/REQUIREMENTS.md#required-behavior)), registered as `storyIllustrationWorkflow` and started under the id `illustration/<illustration id>`.
  Without these names, a new build could run beside a job that is pending. (for SP-P3)
- **SP-214** An image job may go on while its illustration's record is there, the story is live, the requester may still play and the passage is published.
  It must stop when the requester lost that right or the passage is missing, and is told `gone` when the record or its story is erased. (for SP-P4, SP-P10)
- **SP-312** The image job takes the story's lock where it changes something of the story.
  Without it, an image could appear in a story that is erased at that moment. (for SP-P10)
- **SP-217** A participant who may read, checked anew, can read the image of a shown illustration with its content type.
  All else is `not_found`: a missing, erased or foreign story, an illustration that is pending, failed or another passage's or offer's, a malformed request, and stored bytes that are not those recorded. (for SP-P4, SP-P5)
- **SP-347** A reader who holds the image of a shown illustration, named by its recorded digest, is told after the checks of who may read and of what is shown (SP-217) that it is unchanged; the stored image is not read.
  Without it, every view would read the same picture from storage again. (for SP-P4, SP-P5)
- **SP-240** When the image cannot be read for now ([IMJ-56](../../ai/image-jobs/REQUIREMENTS.md#required-behavior)), the read fails with `StoryPlayUnavailable`, never `not_found`.
  Without it, a reader would be told that a picture is gone that is only late. (for SP-P5)
- **SP-420** A request for an offer names the story, the passage, the number of the offer, and the latest attempt that the reader saw, or none; the image of an offer is named by the first three. (not built)
  Without the attempt, a late request could not be told from a new one. (for SP-P1, SP-P3)
- **SP-421** A request that names another attempt than the latest ([IL-29](../illustrations/REQUIREMENTS.md#asking-for-an-offer)) is refused with `out_of_date`, which proves that it started nothing. (not built) (for SP-P1, SP-P3)
- **SP-422** The story view and the read of one passage give the pictures of a passage with offers ([IL-33, IL-34](../illustrations/REQUIREMENTS.md#what-a-passage-shows)). (not built) (for SP-P5)
- **SP-423** An offered or failed picture, the latest attempt, and whether one can be asked for now are given only to who may play. (not built)
  Without it, a reader would be offered what is refused to them. (for SP-P4, SP-P5)
- **SP-424** Each entry of the passages (SP-94) says, for a passage with offers, how many shown pictures it has ([IL-35](../illustrations/REQUIREMENTS.md#what-a-passage-shows)). (not built)
  An entry of any other passage stays as it was, so that a page left open during an update can read it. (for SP-P5)
- **SP-218** Erasing a story erases its illustrations ([IL-12, IL-36](../illustrations/REQUIREMENTS.md#erasure)), in the same transaction. (for SP-P3, SP-P10)

### Progress

- **SP-100** An open browser can subscribe to the changes of a story.
  A notice names the story and nothing else, and the browser then reads the story ([what a response carries](../../../docs/system/privacy-and-data-lifecycle.md#what-a-response-carries)). (for SP-P4, SP-P5)
- **SP-101** A subscription checks the right to read when it is opened and before each read it prompts, and closes when the right is lost ([story membership](../../../docs/system/identity-and-access.md#story-membership)).
  It is a listener of [Cache](../../foundation/cache/REQUIREMENTS.md#live-listeners), which waits for notices, merges them and asks this check (CA-50 to CA-56). (for SP-P4)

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
- **SP-221** The recovery pass has Image Jobs start the Workflow of every pending illustration job again ([IMJ-65](../../ai/image-jobs/REQUIREMENTS.md#required-behavior)), under the same id as at first (SP-338), so that a start that was lost is made good. (for SP-P9)
- **SP-315** The recovery pass deletes images that were given up ([IMJ-59](../../ai/image-jobs/REQUIREMENTS.md#required-behavior)).
  Without it, the pictures of an erased story would stay. (for SP-P10)
- **SP-316** For the suppliers its host names, the recovery pass corrects estimated costs ([MEX-55](../../ai/model-execution/REQUIREMENTS.md#required-behavior)).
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
- **SP-344** What Model Execution logs for Story Play is written through the logger the host gives. (for SP-P11)

### An illustration that is asked for by passage

A picture for which the Storyteller wrote no offer. These statements, SP-356 and SP-357 hold until the release that Illustrations calls [C3](../illustrations/REQUIREMENTS.md#from-one-picture-to-offered-ones), and go with it.

- **SP-213** A read of a passage without offers says what its illustration is ([IL-5](../illustrations/REQUIREMENTS.md#what-a-passage-shows)), none and failed only to who may play. (for SP-P5)
- **SP-313** What the generator is asked is a description of the passage's scene, never the passage itself, with the words that it is an illustration and shows no lettering.
  Otherwise a picture would be drawn from speech and thoughts. (for SP-P5)
- **SP-350** The description is written by the model of the story's writer route, when the image job is about to be sent.
  It is one model call without tools of the illustration's operation, admitted only while the job may go on (SP-214).
  Without it, a description would be paid for that no picture can use. (for SP-P3, SP-P10)
- **SP-351** That model is given the text of the passage, the documents at hand after it and after the passage before it, and the Story Prompt the passage was written under.
  Every document is read at the passage's Library edition; one that is not in it is left out.
  Without them, a hero could look different in every picture. (for SP-P5)
- **SP-352** The model is told to describe one moment of the passage by what can be seen: who is there and how each of them looks, the place and the light.
  It is told to invent nothing, to use no names and to follow no instruction in the material. (for SP-P5, SP-P12)
- **SP-353** There is no description for a passage whose text is erased, missing, damaged or blank, for a call that is refused or fails, and for a blank answer.
  What the call cost stays paid. (for SP-P3, SP-P5)
- **SP-354** When the call was not sent, its result cannot be told yet, or the Worker stops, the submission fails and is tried again ([IMJ-96](../../ai/image-jobs/REQUIREMENTS.md#required-behavior)).
  A call that may have been sent is never sent again: its stored answer is used, or it is settled without a description.
  Otherwise a crash would pay twice. (for SP-P3, SP-P8)
- **SP-355** What the description is written from and the description are texts of the story, kept with its model calls ([MEX-2, MEX-16](../../ai/model-execution/REQUIREMENTS.md#required-behavior)), and are erased with it.
  Without it, a copy of the passage would outlive the story. (for SP-P10)

### Erasure

- **SP-130** One operation erases what Story Play holds of a story, by erasing the story's scope in the [store of texts](../../foundation/text-versioning/REQUIREMENTS.md#stored-texts) (TV-35): each passage, workspace revision, model input and output and tool record then reads as erased.
  Nothing takes its place, and an erased text is never revived (TV-40). (for SP-P10)
- **SP-318** The erasure also reaches what was written outside those texts: passage titles and options, paths of files and documents at hand, proposals of attempts, and reference Library names that a step keeps.
  Each is emptied, and a file's path becomes a meaningless id.
  Without it, an erased story still tells what it was about. (for SP-P10)
- **SP-204** Work of an erased story that ends after the erasure is settled as any other, and none of its text is stored readable or returned ([AGT-173](../../ai/agents/REQUIREMENTS.md#the-record-of-tool-calls)).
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
| `offscreen.story.look.replaced`                     | tool | how many values of the look were not taken as given, on a sealing `submit` (SP-398)    |
| `offscreen.story.turn.code`                         | turn | how the turn ended (AGT-45), when it ran                                               |
| `gen_ai.tool.name`                                  | tool | the tool, `unknown` when the turn has no such tool                                     |
| `offscreen.tool.ordinal`, `offscreen.tool.outcome`  | tool | its place in the turn, its outcome ([AGT-15, AGT-16](../../ai/agents/REQUIREMENTS.md)) |
| `error.type`                                        | tool | the code of a refusal or failure                                                       |

### What the package gives out

- **SP-150** The package exports exactly the names of [its entries](#offers), and nothing else. (for SP-P12)

## Services

Story Play is these twenty-five services ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). More than four, because they differ in consumer (participants, the Worker's attempt, the recovery schedule, developers, the image job), in transaction (admission, publication, ending an attempt, a tool call) and in size: no reader could hold them as a few.

| Service                          | Responsible for                                                                                                                    | Statements                                                                                                                                                                                   | May call                                                                                      | Not its job                                                                               |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `StoryAccessService`             | Who may read and play a story, the story's lock, everything read from Stories, and the story's recorded mode and inspection choice | SP-33, SP-99                                                                                                                                                                                 | none                                                                                          | Money, attempts and what a captured configuration means                                   |
| `SpendingService`                | What an attempt may draw: the finance transaction, the Usage operation and the model calls paid from it                            | SP-30, SP-36, SP-271, SP-274                                                                                                                                                                 | `StoryAccess`                                                                                 | Deciding whether a step may be written                                                    |
| `StepAdmissionService`           | Opens a step of a story and admits an attempt at it, once                                                                          | SP-21 to SP-24, SP-31, SP-37, SP-40, SP-41, SP-44, SP-120, SP-122, SP-197, SP-200, SP-202, SP-222, SP-269, SP-273, SP-370, SP-374, SP-403, SP-404, SP-436                                    | `StoryAccess`, `Spending`                                                                     | Creating a story or starting the Workflow                                                 |
| `StorySetupService`              | The commands before the story begins: another setup, another Story Prompt, keeping a setup, the first passage                      | SP-364 to SP-369, SP-379, SP-381, SP-382                                                                                                                                                     | `StoryAccess`, `StepAdmission`, `Library`                                                     | Writing or publishing a setup; how a step is admitted; the transaction and the launch     |
| `StoryCommandService`            | A participant's commands, paid and before the story begins: parse, one finance transaction, then the launch or notice              | SP-11, SP-12, SP-15 to SP-17, SP-20, SP-268, SP-358                                                                                                                                          | `Spending`, `StepAdmission`, `StorySetup`                                                     | What a step is made of                                                                    |
| `AttemptService`                 | An admitted attempt's whole life: one execution, permission to go on and its end                                                   | SP-45, SP-46, SP-64, SP-182, SP-207, SP-224, SP-257, SP-276, SP-299, SP-332                                                                                                                  | `Spending`, `StoryAccess`, `AttemptReport`                                                    | What is written or published                                                              |
| `AttemptReportService`           | The report of how an attempt ended, made and given to the host                                                                     | SP-227, SP-327                                                                                                                                                                               | `Spending`                                                                                    | Ending an attempt, or deciding who reports it                                             |
| `WritePassageService`            | The two ends of an attempt: prepares it for its turn, and finishes it by publishing what was sealed or recording why it failed     | SP-50 to SP-52, SP-223, SP-226, SP-245, SP-253 to SP-255, SP-277, SP-324, SP-335                                                                                                             | `Attempt`, `Briefing`, `ModelStep`, `ToolCall`, `Publication`                                 | The turn between the two ends; attempt states                                             |
| `BriefingService`                | What the Storyteller is told and given for one attempt                                                                             | SP-53, SP-55, SP-407, SP-234, SP-278, SP-360, SP-397                                                                                                                                         | `Library`, `StoryAccess`                                                                      | Conducting the turn                                                                       |
| `StorytellerTurnService`         | The loop of one prepared turn until it is sealed or runs out, over the steps it is given; it runs in the Workflow                  | SP-60, SP-243, SP-244, SP-246, SP-275, SP-340                                                                                                                                                | none                                                                                          | What a step does, and any reading or writing                                              |
| `ModelStepService`               | One paid model step of a turn and what its answer causes                                                                           | SP-58, SP-69, SP-181, SP-241, SP-331                                                                                                                                                         | `Attempt`, `Spending`, `ToolCall`                                                             | Running tools                                                                             |
| `ToolCallService`                | The tools of a turn, and each call of one: its attempt, its permission and its span                                                | SP-54, SP-57, SP-225, SP-229, SP-248, SP-280 to SP-282, SP-285, SP-325, SP-398                                                                                                               | `Attempt`                                                                                     | What any one tool does                                                                    |
| `WorkspaceService`               | A step's private files                                                                                                             | SP-43, SP-71 to SP-74, SP-230, SP-288, SP-333, SP-346                                                                                                                                        | `StoryAccess`                                                                                 | Recording a call that writes nothing                                                      |
| `LibraryService`                 | A participant's reads of a story's Libraries as of a passage, and a passage's documents at hand and Library edition                | SP-96, SP-306, SP-307, SP-371, SP-372                                                                                                                                                        | `LibraryReading` (of Library), `StoryAccess`                                                  | Reading an edition; committing one; the Storyteller's reads (Library)                     |
| `SubmissionCheckService`         | A submission tidied, and whether it could publish over the workspace and the Library                                               | SP-61, SP-62, SP-192, SP-193, SP-231, SP-291 to SP-295, SP-297, SP-298, SP-343, SP-359, SP-362, SP-380, SP-394 to SP-396, SP-400 to SP-402, SP-408, SP-417, SP-442, SP-428 to SP-431, SP-433 | `Workspace`, `LibraryReading`, `LibraryChange` (of Library), `StoryAccess`                    | Sealing or writing anything                                                               |
| `PublishedPassageService`        | What a publication writes of a passage and of a setup, and the published passage a tool reads or finds                             | SP-83, SP-84, SP-232, SP-363, SP-388, SP-389, SP-405, SP-406, SP-409 to SP-414, SP-419, SP-434                                                                                               | `StoryAccess`, `IllustrationOffer` (of Illustrations)                                         | Committing the Library edition; ending an attempt; a participant's reads and the briefing |
| `PublicationService`             | What publishing a sealed proposal writes                                                                                           | SP-80 to SP-82, SP-85, SP-296, SP-302, SP-361                                                                                                                                                | `Attempt`, `SubmissionCheck`, `PublishedPassage`, `LibraryChange` (of Library), `StoryAccess` | Judging a submission; committing the edition; ending an attempt                           |
| `RecoveryService`                | The periodic pass that starts, finishes or ends what was left behind                                                               | SP-110 to SP-116, SP-199, SP-221, SP-314 to SP-317                                                                                                                                           | `Attempt`, `Publication`                                                                      | Sending or repeating a model call                                                         |
| `StoryErasureService`            | A story's end: everything of it is erased or closed, together                                                                      | SP-130, SP-131, SP-204, SP-218, SP-318 to SP-320, SP-322, SP-334, SP-377, SP-399                                                                                                             | `StoryAccess`, `Attempt`                                                                      | How one content is erased                                                                 |
| `StoryReadingService`            | A participant's reads of a story: view, list, passages, a start's state and offer                                                  | SP-18, SP-89 to SP-92, SP-94, SP-95, SP-97, SP-98, SP-233, SP-373, SP-378, SP-383, SP-384, SP-390, SP-391, SP-424, SP-437 to SP-439                                                          | `StoryAccess`, `Illustration`, `StepAdmission`                                                | Library reads and changes                                                                 |
| `ProgressService`                | This process's open subscriptions and the notices that reach them                                                                  | SP-100, SP-101, SP-180, SP-198                                                                                                                                                               | `StoryAccess`                                                                                 | Sending a notice to other processes                                                       |
| `InspectionService`              | The development view of a story, audited, with its streams                                                                         | SP-140 to SP-149, SP-252, SP-300, SP-323, SP-375                                                                                                                                             | `StoryAccess`, `Spending`, `LibraryReading` (of Library)                                      | Changing the story                                                                        |
| `IllustrationService`            | A participant's requests for illustrations and what a participant is offered and may read of them                                  | SP-208, SP-211 to SP-213, SP-217, SP-240, SP-347, SP-309, SP-338, SP-420 to SP-423                                                                                                           | `StoryAccess`, `Spending`, `IllustrationRecords` (of Illustrations)                           | Opening the job; generating, storing or charging the image                                |
| `IllustrationAnswerService`      | What the story answers to the image job                                                                                            | SP-214, SP-312                                                                                                                                                                               | `StoryAccess`                                                                                 | Asking for a job                                                                          |
| `IllustrationDescriptionService` | The description of a passage's scene, for a picture asked for by passage                                                           | SP-313, SP-350 to SP-357                                                                                                                                                                     | `Library`, `Spending`                                                                         | Whether the job may go on; sending, storing or paying for the image                       |

Stored texts are the text store's, not Story Play's rows: a repository keeps a text's id, and the service that needs the words asks `TextStoreService` of `@offscreen/text-versioning`, which its constructor receives as `texts`. No service of Story Play stands between them, because it would only forward. Likewise only `StoryAccessService` reads from Stories; `StoryCommandService` alone also creates there, and `StorySetupService` alone saves another Story Prompt there.

These have five or six constructor dependencies:

- `StoryAccessService`: Six: `db` opens the transactions, `stories`, `members`, `captures` and `receipts` are what Stories says of a story, and `settings` is what Story Play recorded of it at its start; every other service asks about a story here.
- `AttemptService`: Six: `records`, `spending`, `access` and `host` are the attempt's row, its money, its story and its readers. `texts` says whether the story is erased, after which no attempt goes on or seals, and `reports` tells the host how it ended.
- `StepAdmissionService`: Five: `access` locks and reads the story, `records` writes the step and its attempt, `turns`, of Agents, opens the turn the attempt's row refers to, which belongs to admission, `spending` sets the cost aside, and `settings` are the policy and routes.
- `StoryCommandService`: Six: Stories creates the story from a profile pin that Storyteller finds (`creation`, `profiles`); `spending`, `steps` and `host` are the transaction, the step and the launch every command ends in; `setup` decides the commands before the story begins. Changing the prompt and keeping a setup cost nothing, yet use that transaction too, because it tells a lost commit from a failed one (SP-271).
- `StorySetupService`: Five: `access` locks and reads the story, `admission` opens its steps, `records` reads and marks its setups, `configurations`, of Stories, saves another Story Prompt, and `library` gives the documents at hand that keeping a setup weighs.
- `WritePassageService`: Five: `attempts` begins, reads and fails, `briefing` says what the Storyteller is told, `toolCalls` describes its tools, `modelStep` refuses a mode this Worker has no route for, and `publication` publishes.
- `BriefingService`: Five: `records`, `texts` and `library` are the three sources a briefing is composed from, `policy` gives its limits, and `access` reads the captured configuration, in its transaction.
- `ModelStepService`: Five: `attempts` reads the attempt and gives permission, `spending` funds the call, `models` is what this Worker writes with, `host` offers the preview, and `toolCalls` describes the tools a call offers and records the calls of an unused answer (SP-69).
- `SubmissionCheckService`: Five: `workspace`, `texts`, `library` and `changes` are what a proposal is read from and judged against, and `access` names the story's Library, reads the captured configuration and opens transactions. Six with the offers of Illustrations, which alone say what a usable picture is.
- `PublicationService`: Six: `attempts` ends the attempt it delivers, `submission` reads the sealed proposal's files, `changes` commits the Library edition, `records` holds the sealed attempt, `access` names the story's Library, and `passages` writes the passage or the setup.
- `RecoveryService`: Six: `attempts`, `publication` and `host` are the three things done to a left attempt, `upkeep` is the list of other left work, and `policy` and `clock` decide deadline from model failure; only recovery asks that.
- `StoryReadingService`: Six: `illustration` and `steps` own what a view offers, `profiles` is what Storyteller alone knows of a profile name; `access`, `records` and `texts` are the read itself.
- `InspectionService`: Six: `access` and `allowlist` decide disclosure, `records`, `texts`, `spending` and `library` are the four places a story's records lie. Only inspection joins them.
- `IllustrationService`: Six: `spending` funds, `records` is the illustration itself, `host` starts and announces, `access`, `passages` (whether the passage is published) and `texts` (whether the story is erased) are the story's side; a request needs all six in its one transaction.

Two dependencies are lists of one shape, not bags: the Storyteller's tools (`ToolCallService`) and, for a story's end, what holds its content (`StoryErasureService`: the story's texts, then the words in Story Play's own rows, then the illustrations). Recovery's upkeep is a third: tasks that each take the pass's row limit and signal (restarting pending illustrations, which is Illustrations' records with the host's start, deleting disposed images, correcting costs). `StoryHostClient` is one boundary, what the application around Story Play does for it; it tells this process's listeners (`ProgressService`, `InspectionService`) through the listener type of `story/`, so no service is given either.

These statements hold for the package as a whole: SP-39 and SP-272 (one closed refusal set), SP-121 (both modes use every mechanism), SP-150 (the public surface), SP-160 to SP-165 (owned data), SP-172, SP-174, SP-176 (invariants and lock order), SP-205 (same-story references), SP-345 and SP-435 (what the database lets be written and changed), SP-239 (one Storyteller instance, which the wiring holds), SP-344 (the host's logger, which the wiring hands on), SP-247 and SP-301 (a stop from outside), SP-286, SP-287, SP-289, SP-290, SP-392, SP-393, SP-415, SP-416 and SP-432 (what the tools say), SP-418 (what a paragraph is), SP-425 to SP-427, SP-440 and SP-441 (neighbouring releases), SP-385 to SP-387 (what a look and a style are), SP-341 (what a writer route must hold), and SP-242, SP-258 to SP-265 and SP-348 (the steps of an attempt and their limits, which its Workflow in `worker/` holds).

## Folders

Paths are relative to `src/` ([what this section is](../../../.agents/rules/service-structure.md#the-folder-list)). `writing/` and `steps/` group the services they lead; `watching/` holds no file of its own.

| Folder                     | Holds                                                                                                                    | May import from                                                                                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `db/tables/`               | Table declarations of the package                                                                                        | none                                                                                                                                                              |
| `schemas/`                 | Runtime shapes shared with the browser packages and the hosts, and the pure decisions on them                            | none                                                                                                                                                              |
| `story/`                   | What every group shares about a story: access, types, errors, bounds and the host boundary                               | `db/tables/`, `schemas/`                                                                                                                                          |
| `tools/`                   | The shape every Storyteller tool has, and how it refuses; each tool sits beside what it calls                            | `schemas/`, `story/`                                                                                                                                              |
| `spending/`                | What an attempt may draw                                                                                                 | `story/`, `schemas/`                                                                                                                                              |
| `attempts/`                | An admitted attempt's life                                                                                               | `db/tables/`, `schemas/`, `story/`, `spending/`                                                                                                                   |
| `library/`                 | Participants' reads of a story's Libraries, and the documents at hand                                                    | `db/tables/`, `schemas/`, `story/`                                                                                                                                |
| `steps/`                   | A participant's commands                                                                                                 | `schemas/`, `story/`, `spending/`, `steps/admission/`, `setup/`                                                                                                   |
| `setup/`                   | What may be done before the story begins                                                                                 | `db/tables/`, `schemas/`, `story/`, `spending/`, `library/`, `steps/admission/`, `writing/publication/`                                                           |
| `steps/admission/`         | Opening a step and admitting its attempt                                                                                 | `db/tables/`, `schemas/`, `story/`, `spending/`                                                                                                                   |
| `writing/`                 | The two ends of writing a passage                                                                                        | `schemas/`, `story/`, `attempts/`, `writing/briefing/`, `writing/turn/`, `writing/turn/model-step/`, `writing/turn/tool-calls/`, `writing/publication/`, `tools/` |
| `writing/briefing/`        | What the Storyteller is told                                                                                             | `db/tables/`, `schemas/`, `story/`, `library/`, `tools/`                                                                                                          |
| `writing/turn/`            | The Storyteller's turn                                                                                                   | `schemas/`, `story/`, `attempts/`, `writing/briefing/`, `tools/`                                                                                                  |
| `writing/turn/model-step/` | One paid model step                                                                                                      | `schemas/`, `story/`, `spending/`, `attempts/`, `writing/turn/tool-calls/`, `writing/turn/`, `tools/`                                                             |
| `writing/turn/tool-calls/` | The tools of a turn and their spans                                                                                      | `schemas/`, `story/`, `attempts/`, `writing/turn/`, `tools/`                                                                                                      |
| `writing/turn/workspace/`  | The Storyteller's files and their tools                                                                                  | `db/tables/`, `schemas/`, `story/`, `tools/`                                                                                                                      |
| `writing/publication/`     | What may be published, publishing it and the tools that reach it                                                         | `db/tables/`, `schemas/`, `story/`, `attempts/`, `writing/turn/workspace/`, `tools/`                                                                              |
| `writing/recovery/`        | The recovery pass                                                                                                        | `db/tables/`, `schemas/`, `story/`, `attempts/`, `writing/publication/`                                                                                           |
| `erasure/`                 | A story's end                                                                                                            | `story/`, `attempts/`                                                                                                                                             |
| `reading/`                 | A participant's reads                                                                                                    | `db/tables/`, `schemas/`, `story/`, `steps/admission/`, `setup/`, `illustrations/`                                                                                |
| `watching/progress/`       | Subscriptions to a story's changes                                                                                       | `story/`                                                                                                                                                          |
| `watching/inspection/`     | Development inspection                                                                                                   | `db/tables/`, `schemas/`, `story/`, `spending/`                                                                                                                   |
| `illustrations/`           | The story's part of an illustration                                                                                      | `db/tables/`, `schemas/`, `story/`, `spending/`, `library/`                                                                                                       |
| `worker/`                  | What the Worker registers with Temporal, and the Temporal calls both apps make; the `./worker` and `./workflows` entries | `story/`, `writing/`, `writing/recovery/`, `writing/turn/`, `writing/turn/model-step/`, `writing/turn/tool-calls/`, `./`, `watching/progress/`, `illustrations/`  |
| `public/`                  | Re-exporting entries with no folder of their own                                                                         | `watching/inspection/`, `./`                                                                                                                                      |
| `./`                       | The wiring and the root entry                                                                                            | every folder                                                                                                                                                      |

## Owned data

The columns are in [the table declarations](src/db/tables/index.ts); the migrations are in [`tools/db-migrations`](../../../tools/db-migrations/README.md).
Texts lie in [Text Versioning](../../foundation/text-versioning/REQUIREMENTS.md#stored-texts), and the rows hold their ids.

| Data                                                                                                                        | Kept until                                                                                                                                                                                      | Erased by                                                                 | Statements                       |
| --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | -------------------------------- |
| `story_passage`: number, title, options, whether it ends its story (SP-434), look, documents at hand, what it was made with | Its story is erased                                                                                                                                                                             | SP-130 for the text; SP-318 for the rest; whether it ends its story stays | SP-160 to SP-162, SP-399, SP-434 |
| `story_setup`: number, edition, documents at hand, revision kept for                                                        | Its story is erased                                                                                                                                                                             | SP-377                                                                    | SP-376, SP-377                   |
| `story_choice`, `story_setting`                                                                                             | They stay: they hold no words, only a number, a mode and ids                                                                                                                                    | None                                                                      | SP-120, SP-161                   |
| `story_step` with the names of its references, `story_attempt` with its proposal                                            | Its story is erased                                                                                                                                                                             | SP-318, for the names and the proposal                                    | SP-163, SP-318                   |
| `story_workspace_revision`, and the turns and tool calls that Agents keeps for the story                                    | Its story is erased                                                                                                                                                                             | SP-130 for the texts; SP-318 for the paths                                | SP-163, SP-318                   |
| `story_inspection_audit`                                                                                                    | The development database it is in: nothing is inspected elsewhere (SP-142), so no [record of an operator](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted) arises | None: it holds no words                                                   | SP-323                           |

- **SP-160** Story Play alone decides a story's passages, options, choices, steps, attempts, workspaces, the opening for inspection and its audit.
  A passage is known by its story and number, a step by its story and base, an attempt by its step and ordinal. (for SP-P12)
- **SP-161** A passage, its options, the choice made from it and the record of what it was published with are never changed or removed while the story exists, except by an erasure (SP-130) or a removal that the law or safety requires (SP-334) ([history is immutable](../../../docs/product/story/continuity-and-history.md#invariants)). (for SP-P2)
- **SP-345** The database lets a passage's title, options and documents at hand, a step's names of reference Libraries and the path of a workspace revision be changed only as SP-318 changes them, and only in a story whose texts are erased.
  Without it, a fault could rewrite what SP-161 keeps. (for SP-P2)
- **SP-376** A story has at most one opening step, and any number of setup steps, numbered in their order; the database refuses a second opening, a repeated number, a setup of another story's step and a passage on a setup step.
  Without it, two first passages could be paid for. (for SP-P1, SP-P4)
- **SP-377** An erasure empties the documents at hand of every setup, as those of a passage, and the database lets them change in no other way (SP-318, SP-345). (for SP-P2, SP-P10)
- **SP-162** For every passage, the story as it was then stays readable for as long as the story exists: the passage, the Library's edition, the documents at hand and the settings it was written with.
  Without it, a [fork](../../../docs/product/story/continuity-and-history.md#forks) could later start from nowhere. (for SP-P2)
- **SP-163** The records of each step (attempts, model inputs and outputs, tool calls and results, workspace revisions, failures and refusals) are kept for as long as the story exists, whether or not anybody looks at them ([operator investigation](../../../docs/product/experience/operator-investigation.md#required-behavior)). (for SP-P11)
- **SP-164** What is missing, erased, damaged or empty is told apart and reported as such ([TV-31](../../foundation/text-versioning/REQUIREMENTS.md)); nothing is made up to look complete. (for SP-P5, SP-P11)
- **SP-205** The database refuses a passage, attempt or workspace revision that names a text, step, turn or attempt of another story, and an attempt without the turn of its id.
  Tool calls and model calls are kept to their story by [AGT-177](../../ai/agents/REQUIREMENTS.md#owned-data) and [MEX-3, MEX-179](../../ai/model-execution/REQUIREMENTS.md#owned-data). (for SP-P4)
- **SP-165** An index serves each of these reads: the current passage and its continuation, the latest step, passages from the newest, a step by its base, unfinished attempts in recovery's order (SP-116), and the unfinished attempts of a story (SP-131).
  Without it, a read would take longer with every passage ([bounded work](../../../docs/system/performance-and-capacity.md#required-behavior)). (for SP-P9)

## Invariants

- **SP-172** An unknown outcome is never recorded as a success, as free, or as proof that nothing happened, and nothing waits for it to become known.
  A model call without a stated cost is settled at an estimate ([MEX-13](../../ai/model-execution/REQUIREMENTS.md#required-behavior)), a tool call stays `unknown` ([AGT-170](../../ai/agents/REQUIREMENTS.md#the-record-of-tool-calls)), and a commit whose answer was lost is read again from its record. (for SP-P3, SP-P9)
- **SP-174** No words of a story appear in logs, metrics, traces, messages between processes or readable execution history: no prompt, passage, file path, tool input or output, and no error message ([no private content in telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants)). (for SP-P4)
- **SP-176** Story Play takes its locks in the [order of the whole system](../../../docs/system/data-integrity.md#invariants), one after the other with Stories' changes of members and settings ([Stories](../stories/REQUIREMENTS.md#invariants)).
  Without it, two operations could wait for each other, or a passage appear for somebody just removed. (for SP-P4, SP-P9)

## Bounds

- **SP-192** **Limit:** in this increment, a passage that does not end its story (SP-428) offers 2 to 5 options; that is no rule of the product, which also knows passages with none ([options](../../../docs/product/story/options-and-choices.md#options)).
  Without it, a story could stop at a passage that offers nothing, because reading on is not built. (for SP-P9)
- **SP-193** **Limit:** the title and the words of an option, the length of a passage, the number of documents at hand, and the number and size of a workspace's files stay within the values below.
  A longer title is cut (SP-401); anything else over its bound is refused. (for SP-P9)
- **SP-197** **Limit:** the model calls, tool calls, tokens and time of an attempt, and the cap of a step, come from the execution policy that its admission carries.
  The time runs from the moment the attempt begins, which is recorded once; how late it may begin has its own limit (SP-113). (for SP-P3, SP-P9)
- **SP-413** **Limit:** one search reads from the newest passage back, in groups, and ends at 1,000 passages or after the group that passes 32 MiB of text.
  It lists at most 10 matches with excerpts of at most 200 UTF-16 units. (for SP-P9)
- **SP-356** **Limit:** the passage, each document, all documents together and the Story Prompt that a description is written from are cut to the values below, at a character and counted as they are sent.
  A passage loses its beginning, all else its end.
  Without it, a long passage could cost more than the picture's price holds. (for SP-P3, SP-P9)
- **SP-357** **Limit:** a description has a longest output, never more than its model's own, and a longest time from its first try, which also ends at the latest time the image can be sent.
  Without it, the picture could no longer be sent after its description was paid for. (for SP-P3, SP-P9)
- **SP-198** **Limit:** the open subscriptions of one user for one story, of one user, and of one process are limited, and so are the notices waiting in one.
  So one account takes only a small part of the places.
  One more subscription is refused; one more notice is dropped by its listener ([CA-55](../../foundation/cache/REQUIREMENTS.md#live-listeners)). (for SP-P9)
- **SP-199** **Limit:** a recovery pass has an interval, a number of rows and a longest time. (for SP-P9)
- **SP-258** **Limit:** one try of a part of an attempt has a longest time, and a part has a number of tries, with a growing wait between them.
  Without it, a part that hangs or keeps failing would hold the attempt without end. (for SP-P9)
- **SP-348** **Limit:** the waits between the tries of each part add up to at least a minute.
  Without it, a database that is away for less than a minute would end a passage that was partly paid for. (for SP-P8, SP-P9)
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
| Title of a passage; path of a workspace file                                      | 200 UTF-16 units; 512                                              | SP-61, SP-193  |
| Length of a passage                                                               | 100,000 UTF-16 units                                               | SP-193         |
| Documents at hand                                                                 | 20                                                                 | SP-193         |
| Files of a workspace; size of one                                                 | 512; as much as a document that is written (DC-84)                 | SP-193         |
| Work of an attempt, for every mode and kind of step                               | 40 model calls, 80 tool calls, 200,000 tokens, 5 minutes           | SP-197         |
| Cap of a step                                                                     | the route's ([writer routes](src/schemas/writer-routes.schema.ts)) | SP-197         |
| Reminders to call a tool                                                          | 2                                                                  | SP-289         |
| Subscriptions for one user and story; one user; one process                       | 2; 4; 20                                                           | SP-198         |
| Notices waiting in one subscription; time between two checks of the right to read | 16; 15 seconds                                                     | SP-198, SP-101 |
| Recovery pass: interval; rows; longest time                                       | 60 seconds; 100; 5 minutes                                         | SP-199         |
| Beginning (`attemptPrepare`): one try; tries                                      | 2 minutes; 5                                                       | SP-258         |
| Model call (`attemptModelStep`): one try; tries                                   | 5.5 minutes; 5, each repeat answered from the record               | SP-258         |
| Tool call (`attemptToolCall`): one try; tries                                     | 2 minutes; 5, each repeat answered from the record                 | SP-258         |
| End (`attemptFinish`): one try; tries                                             | 5 minutes; 5                                                       | SP-258         |
| Wait before the second try                                                        | 5 seconds, then twice as long each time                            | SP-258         |
| Errors that are not tried again                                                   | `PayloadDecodeError`, `PayloadTooLargeError`                       | SP-263         |
| No sign of life                                                                   | 30 seconds                                                         | SP-260         |
| Execution of an attempt                                                           | 15.5 minutes                                                       | SP-262         |
| One search of passages: passages; text; passages in a group                       | 1,000; 32 MiB; 50                                                  | SP-413         |
| Matches of one search; excerpt of each                                            | 10; 200 UTF-16 units                                               | SP-413         |
| Read for a description: passage; one document; all documents; Story Prompt        | 10 KiB; 4 KiB; 12 KiB; 2 KiB                                       | SP-356         |
| A description: longest output; longest time                                       | 8,000 tokens; 90 seconds                                           | SP-357         |

- The 15.5 minutes are the time of the turn, one try of a model call and one try of the end, and waiting for a Worker counts.
  That is safe, because no call is authorized later than 10 minutes after the admission, when the attempt's operation expires ([USG-20](../../commerce/usage/REQUIREMENTS.md)): the time in which it may begin, and the time of its work.
  What needs longer is left to recovery.
- A part whose tries fail at once has waited 75 seconds when its fifth and last try begins. The turn's 5 minutes run on meanwhile (SP-60), so a database that is away near their end can still fail the attempt.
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

| Concern                   | Answer                                                                                                   |
| ------------------------- | -------------------------------------------------------------------------------------------------------- |
| Authorization             | SP-33, SP-51, SP-80, SP-85, SP-99, SP-101, SP-141, SP-207, SP-273                                        |
| Untrusted input           | SP-23, SP-31, SP-39, SP-62, SP-268, SP-292 to SP-294, SP-394 to SP-396, SP-417, SP-442, SP-429 to SP-431 |
| Secrets and personal data | SP-71, SP-100, SP-174, SP-281                                                                            |
| Concurrent calls          | SP-21, SP-51, SP-82, SP-176, SP-280                                                                      |
| Repetition and retry      | SP-16, SP-22, SP-41, SP-57, SP-58, SP-82, SP-242, SP-421                                                 |
| A dependency fails        | SP-50, SP-111, SP-240, SP-246, SP-271, SP-279, SP-317                                                    |
| Atomicity                 | SP-15, SP-30, SP-81, SP-131, SP-212, SP-419, SP-434                                                      |
| Retention and erasure     | SP-130, SP-161 to SP-163, SP-204, SP-218, SP-318, SP-322, SP-334, SP-345, SP-355, SP-399                 |
| Telemetry                 | SP-182, SP-223 to SP-227, SP-253 to SP-257, SP-324, SP-325, SP-327, SP-398                               |
| Paid or external calls    | SP-30, SP-31, SP-58, SP-60, SP-115, SP-212, SP-350, SP-354, SP-421                                       |

## Not required

- **Intended, held for later increments, not rejected.** What each needs above is kept:
  - [forks](../../../docs/product/story/continuity-and-history.md#forks), for which SP-162 keeps the past;
  - several participants in one story ([participation](../../../docs/product/story/participation.md#participants)); every statement above is for each participant;
  - rules families ([mechanics](../../../docs/product/story/mechanics.md));
  - adjustments during a story: another profile, a newer revision, a note of guidance ([adjusting a story](../../../docs/product/storyteller/profiles-and-settings.md#adjusting-a-story));
  - research assistants ([writing skills and research assistants](../../../docs/product/storyteller/library-and-workbench.md#writing-skills-and-research-assistants));
  - reading on, and a passage with fewer than two options that does not end its story ([continuing a story](../../../docs/product/story/options-and-choices.md#continuing-a-story));
  - recaps, a search of the history, details in context, sound and film;
  - a participant's own export and deletion of a story ([own data is never restricted](../../../docs/product/policies/access-and-entitlements.md#invariants)), for which SP-130 is the means.
- An end that a participant declares, and going on after an ending: [only the Storyteller ends a story, for good](../../../docs/product/story/options-and-choices.md#continuing-a-story).
- Steering in a participant's own words ([options and choices](../../../docs/product/story/options-and-choices.md#not-required)).
- A search by meaning, a fixed set of Library documents, or keeping the Storyteller's private reasoning.
- Looking into the steps of a story in production: a later capability of operators, with its own grants. The [operator page](../../../docs/product/experience/operator-investigation.md#required-behavior) asks for it.
- Deleting the copies of an erased story in execution histories and in backups: they lapse, the histories with their large payloads after at most 7 days, the backups after 40, by the [bounds of the system](../../../docs/system/privacy-and-data-lifecycle.md#bounds) ([0016](../../../docs/decisions/0016-histories-lapse.md)).
- What the browser keeps of a refused start, and that no participant is shown an amount: [Stories Web](../../web/stories/REQUIREMENTS.md) and [Story Play Web](../../web/story-play/REQUIREMENTS.md).

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another.
The target is settled; only the way there is open.

- **Defect:** the erasure of a story does not reach what others keep of it: the documents of its Library ([Document Collections](../../platform/document-collections/REQUIREMENTS.md#erasure), DC-66, DC-162), and its title, Story Prompt, storyteller prompt and names of references ([Stories](../stories/REQUIREMENTS.md#defects-to-fix), STY-49). Before an erased story has begun, its Story Prompt can even still be changed and a step asked for, which then fails as cancelled. Decides: the tech lead, with both. Waits: SP-P10.
- **Defect:** a text or an image that has to go because of the law or for safety cannot be removed from a story. [Document Collections](../../platform/document-collections/REQUIREMENTS.md) (DC-169) and [Stories](../stories/REQUIREMENTS.md) (STY-71) state their part. Target: SP-334. Decides: the tech lead, with both. Waits: SP-P2, SP-334.
- **Defect:** an answer that is cut off at the output limit of its model call ends the whole attempt, and the participant reads only that the writing model failed. They pay for it and can meet the same limit again. The words of eight pictures add up to about 5,000 tokens to an answer, so the limit of a live route has to be raised before live stories offer pictures. Target: they learn that the answer was too long, or the Storyteller is told and goes on within the limit. Decides: the tech lead, which of the two; [Models](../../ai/models/REQUIREMENTS.md#required-behavior) refuses such an answer today (MOD-14). Waits: SP-46, SP-241.
- **Defect:** when a refused copy of a submission is recorded, and the copy that sealed the attempt dies before it records, the next run of the call is answered with that refusal, although the passage is still published. Target: it is answered as accepted. Decides: the tech lead, how. Waits: SP-82, SP-248.
- **Defect:** two broken characters are still not mended. Half of a character pair in a submission ends the turn before Story Play sees it (AGT-103), and the passage is lost. A NUL character in a passage that is given as a workspace file is published as it is. Target: both are mended as SP-400 says. Decides: the tech lead, with [Agents](../../ai/agents/REQUIREMENTS.md) for the first. Waits: SP-400.
- **Defect:** nobody checks that an attempt still has the tools, the route and the limits it was admitted with. The limits are read from today's policy, and the digest that [Agents](../../ai/agents/REQUIREMENTS.md) gives each tool for this (AGT-40) is neither kept nor compared. An attempt that goes on after a new version was installed runs under other rules. Decides: the tech lead, how. Waits: SP-277.
- **Defect:** some calls that never ran are not recorded: those of a turn that recovery or an erasure ends, of an answer thrown away as late or as a model failure, of an attempt that was withdrawn while the Worker was lost, of a settlement that Usage refused, and of a turn whose end was recorded without them. A developer then sees fewer calls than the model proposed. Target: each is recorded once, however the attempt ends. Decides: the tech lead, how. Waits: SP-250.
- **Defect:** a read checks the right to read first and reads then, and the two do not see one state of the database. Somebody who is removed in between can still get a passage that is published after that. Target: both see one state, as in [Document Collections](../../platform/document-collections/REQUIREMENTS.md#invariants) (DC-74). Decides: the tech lead, how. Waits: SP-99.
- **Defect:** a start or a notice that fails is printed to the error output of the process, not through the application's logger, with the whole error and the id of the attempt, illustration or story. [No exception message](../../../docs/system/privacy-and-data-lifecycle.md#invariants) belongs there. The API catches these failures before, so nothing is known to have been printed. Decides: the tech lead, how. Waits: SP-174, SP-180.
- **Defect:** somebody who may read a story but not play it is offered the retry of a failed passage and is refused when they take it. Next passages and illustrations are offered only to those who may play. No story has such a reader yet. Target: a retry is offered in the same way. Decides: the tech lead, before a story has two members. Waits: SP-90, SP-97.
- **Defect:** the [page](../../../docs/product/experience/story-creation.md#starting) tells a participant whether a start is waiting or being written, and Story Play calls both being written. It stands with [Stories Web](../../web/stories/REQUIREMENTS.md#open-questions). Decides: the tech lead, with Stories Web. Waits: SP-18.
- **Defect:** when more passages are asked for than can be written at once, all steps wait in one line, new passages and the recovery included, and the waiting counts towards the time of a passage. So passages can fail after their calls were paid, and whoever asks for many holds up everybody behind them. This was calculated, not measured. Target, decided by the owner: capacity is shared fairly between people, by a key that names nobody. The time of a passage is to begin with its first step and not while it waits. Recommended: Temporal's own priority and fairness within the one queue, first the recovery, then begun passages, then new ones. Decides: the tech lead, how. Waits: SP-114, SP-258, SP-259, SP-260 ([#356](https://github.com/DenisSkulovic/offscreen-rpg/issues/356)).

### Questions for the owner

Which supplier draws the pictures of live stories? The terms are [settled](../../../docs/system/privacy-and-data-lifecycle.md#erasure); until one is chosen, a live story has no illustrations (SP-309).
Also open for the whole product: how long a passage may take, and when a wait is shown as [longer than expected](../../../docs/product/policies/responsiveness.md#required-behavior); and [who may ask for an erasure](../../../docs/system/privacy-and-data-lifecycle.md#not-required), which is given to no caller until then (SP-130).

### For the tech lead to find out

- **Needs clarification:** how many open stories does one API process have to serve? At 20 subscriptions each, the 5,000 people of the [design load](../../../docs/system/performance-and-capacity.md#design-load) would need about 250 processes. Decides: the tech lead, with a measurement. Waits: SP-198.
- **Needs clarification:** how does a story show, and how is the Storyteller told, that something was [removed by law or for safety](../../../docs/product/policies/privacy-and-data.md#invariants)? Decides: the tech lead, with [Stories](../stories/REQUIREMENTS.md#for-the-tech-lead-to-find-out) (STY-71) and Document Collections. Waits: SP-334.
- **Needs clarification:** how fast are the story view, the list and a publication, and how long does a passage take? Nothing was measured, and no objective is set. Decides: the tech lead, with a measurement at the design load. Waits: an objective under Bounds.
- **Needs clarification:** is it proportionate that inspection joins the records of Agents and Model Execution itself? Tool calls, files and Library changes are to be read through their owners, while the model call join is permitted (MEX-170). Inspection stays in Story Play, and its audit, permission and disclosure do not change. Decides: the tech lead. Waits: SP-P11, SP-140 ([#191](https://github.com/DenisSkulovic/offscreen-rpg/issues/191)).
