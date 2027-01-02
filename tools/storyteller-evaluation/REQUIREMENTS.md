# tools/storyteller-evaluation requirements

- **ID prefix:** `EVL`
- **Kind:** tool
- **Owns:** the form of an evaluation case, the command that checks the cases, the command that plays them, what an expectation means, the record of a run, and which answers of a trial are recorded and replayed.
- **Does not own:** the texts of the cases ([`content/storyteller-evaluation`](../../content/storyteller-evaluation)), what the Storyteller must do ([scenarios](../../docs/product/scenarios)), the turn that is played ([Story Play](../../packages/domain/story-play/REQUIREMENTS.md)), how a model is reached, and the form of a recorded answer and how it pairs with a request ([Models](../../packages/ai/models/REQUIREMENTS.md)), and when a paid call is allowed ([spending](../../.agents/project/spending.md)).

## Purpose

An evaluation case is a small invented story with a few facts that must hold when the Storyteller has written the next step.
This tool checks such cases and plays them through the real turn, so that a change of what the Storyteller reads can be judged by what becomes of the cases.
Consumers: the developer, the coding agents that change what the Storyteller reads, and CI.

## Promises

- **EVL-P1** **The real turn is measured.** A case is played as a person's story is, by the same commands and the same background work, so a result holds for the product and not for an imitation of it.
  For: [a case states facts about the final state](../../.agents/stacks/llm/evaluation.md#a-case), [Story Play](../../packages/domain/story-play/REQUIREMENTS.md).
- **EVL-P2** **No trial touches another.** Each begins from a clean copy of the starting state of its case, and nothing that another trial did can change its result.
  For: [each trial starts from a clean copy](../../.agents/stacks/llm/evaluation.md#a-run).
- **EVL-P3** **A result names everything it came from.** Whoever reads a stored run can tell what was played, with which texts and by which model, and whether all of it was played.
  For: [what a run records](../../.agents/stacks/llm/evaluation.md#a-run).
- **EVL-P4** **Nothing is spent.** No option, setting or case makes the command call a paid model.
  For: [spending](../../.agents/project/spending.md).
- **EVL-P5** **A case is whole or refused.** A mistake in a case is named before anything is played, so no result comes from a case that says something else than its author meant.
  For: [what a case states](../../.agents/stacks/llm/evaluation.md#a-case).
- **EVL-P6** **A verdict means what its case says.** An expectation counts as kept only if the fact that it states is true of the story, and a failure of the Storyteller is never taken for a failure of the command, nor the other way round.
  For: [graders](../../.agents/stacks/llm/evaluation.md#graders), [what a result may be said to show](../../.agents/stacks/llm/evaluation.md#what-a-result-may-be-said-to-show).
- **EVL-P7** **A run ends and takes a bounded share of the machine.** Other work on the same machine goes on beside it.
  For: [bounded waits and resources](../../docs/system/performance-and-capacity.md#required-behavior).

- **EVL-P8** **An answer once given is used again.** The answers of a trial can be kept beside its case and played again without a model, for as long as the trial asks the same.
  For: [recorded answers](../../.agents/stacks/llm/evaluation.md#recorded-answers).

## Interface

### Offers

| Name | Kind | Statements |
| --- | --- | --- |
| `pnpm evaluate check` | command | EVL-1 to EVL-10, EVL-40 to EVL-42 |
| `pnpm evaluate [--case <key>]… [--held-out] [--trials <n>] [--out <file>]` | command | EVL-9, EVL-11 to EVL-72 |
| `pnpm evaluate --replay [--case <key>]… [--held-out] [--out <file>]` | command | EVL-78 to EVL-81 |
| [The files of a case](#the-files-of-a-case) | file format | EVL-1 to EVL-8, EVL-40, EVL-41, EVL-82 |

### Errors

Every row ends the command with a status other than zero.

| Error | Means | What changed | Statements |
| --- | --- | --- | --- |
| `<case>: <file>: <field>: <why>`, without the field where the whole file is meant | The case is refused | Nothing | EVL-1 to EVL-9, EVL-40, EVL-41, EVL-82 |
| The usage | The command line is not one of the commands | Nothing | EVL-42 |
| The error of the file system | The folder of cases or of Storytellers cannot be read; the command was perhaps not started in the root of the repository | Nothing | EVL-10 |
| `<case>: no case has this name`, `<case>: is held out`, `<case>: is not held out`, `<case>: has no recording` or `no case to play` | The run would not play what was asked for | Nothing | EVL-57, EVL-79 |
| `TEMPORAL_CLI: is not set` | The test database is named, and the Temporal server is not | Nothing | EVL-67 |
| `<case> (trial <n>): broken: <reason>` | A trial could not be played to its end, so nothing is known about its case | Nothing that outlives the run | EVL-23, EVL-25, EVL-26, EVL-54, EVL-55, EVL-59, EVL-65 |
| `<case> (trial <n>): failed at step <number>: <reason>` | The turn of a measured step, counted from 1, ended as failed | Only the record of the run | EVL-48 |
| `<case> (trial <n>): missed expectation <number> (<target> <operator>): <reason>` | A fact of the case, counted from 1, is not true of what the trial left | Only the record of the run | EVL-64, EVL-69 to EVL-71 |
| `<file>: exists already` | The file of the record is there, which is found before a trial is played | Nothing | EVL-34 |
| `<case>: has a recording already` | The run would record a case that has one | Nothing | EVL-75 |
| `<case> (trial <n>): broken: not_recorded <digest>` or `broken: recording_left_over` | The replayed trial did not ask what its recording answers | Only the record of the run | EVL-80, EVL-81 |
| `<case> (trial <n>): not replayable: <reason>` or `replay not tried: interrupted` | A recording that was just written does not replay, or was not tried | The recording is there | EVL-77, EVL-83 |
| The error of the file system, for a recording | It cannot be written | Only the recordings written before | EVL-76 |
| The error of the file system | The record cannot be written | Nothing | EVL-34 |

### Configuration

`check` reads no setting (EVL-10).

| Setting | Required | Checked by | Statements |
| --- | --- | --- | --- |
| `DB_TEST_ADMIN_URL`, `DB_TEST_MIGRATIONS`, `TEMPORAL_CLI` | To play cases; the command starts the test services when they are not named | The command, for `TEMPORAL_CLI`; the test database, for the others | EVL-28, EVL-67 |

## Required behavior

### The files of a case

A case is the folder `content/storyteller-evaluation/cases/<case>/`.

| File | Required | Holds |
| --- | --- | --- |
| `case.json` | yes | The fields of the next table |
| `answers/meets.json` | yes | For each measured step a list of replies that keeps every expectation |
| `library/**/*.md` | no | The starting Library, each document at its own path; with it a case begins without a setup |
| `recordings/<trial>.json` | no | The recorded answers of one trial, numbered from 1 |
| `instructions.md` | no | The storyteller prompt of this story, in place of the instructions of its profile |

The fields of `case.json`. A text is never blank.

| Field | Required | Form |
| --- | --- | --- |
| `origin` | yes | A text: the scenario, requirement or observed failure that the case comes from |
| `why` | yes | A text: the one thing that the case shows |
| `set` | yes | `regression` (is expected to pass entirely) or `progress` (has not passed in a real run yet) |
| `heldOut` | yes | `true` or `false`: whether the case is kept back and run only to confirm |
| `profile` | yes | The key of a built-in Storyteller |
| `prompt` | yes | A text: the Story Prompt |
| `atHand` | no | A list of paths in `library/`: the documents that the Storyteller is given in full at the first passage |
| `history` | no | A list of steps played before the measured ones, each `{ "step", "replies" }` |
| `steps` | yes | A list of at least one measured step |
| `expect` | yes | A list of at least one expectation |

A step is `"setup"`, `"opening"` or `{ "choose": <number> }`, the number of an option of the passage before, counted from 0.
A reply is `{ "calls": [{ "name", "input" }] }`: the tools that the model asks for at once, at least one, each with its input.
An expectation is `{ "target", "operator" }` with the further fields of its row.
A `path` is the one that the document has in the story's Library, without `library/`.

| Target | Operators | Value |
| --- | --- | --- |
| `prompt` | `equals` | A text |
| `passage` | `equals` | A text |
| `passage` | `contains`, `omits` | A list of at least one text |
| `options` | `atLeast`, `atMost` | A whole number from 0 |
| `story` | `is` | `open` or `ended` |
| `library` | `unchanged`, `noneAdded` | None |
| `document`, with its `path` | `exists`, `absent` | None |
| `document`, with its `path` | `contains`, `omits` | A list of at least one text |
| `documents` | `someContains`, `noneContains` | A list of at least one text |

- **EVL-1** A case is one folder with the files of the first table: a required file that is missing, any other file, and a symbolic link are refused. (for EVL-P5)
- **EVL-40** A field of `case.json` or `answers/meets.json` that is not in the tables, is missing or has not its form is refused.
  Without it, a mistyped optional field would silently count as left out. (for EVL-P5)
- **EVL-41** If `answers/meets.json` has not one list of replies for each measured step, the case is refused. (for EVL-P5)
- **EVL-2** A case without an expectation is refused.
  Without it, a case that says nothing would pass every time. (for EVL-P5)
- **EVL-3** A case without an origin is refused.
  Without it, nobody could tell later whether the case is still wanted. (for EVL-P5)
- **EVL-4** An expectation is one pair of the last table with a value of its kind; any other is refused. (for EVL-P5)
- **EVL-5** An expectation on `passage`, `options` or `story` that reads a setup is refused, because a setup has none of them. (for EVL-P5)
- **EVL-6** The optional field `after` of an expectation is the number of a measured step, counted from 1, or `each`; any other value, and any `after` of `prompt`, is refused. (for EVL-P5)
- **EVL-7** The steps of a case, its history first, begin with a setup and then the opening, or with the opening alone where it has a starting Library; every later step chooses an option.
  A case may end after its setup; another order is refused. (for EVL-P5)
- **EVL-8** A case names a built-in Storyteller of [`content/storyteller`](../../content/storyteller); another key is refused. (for EVL-P5)

### Checking the cases

- **EVL-9** If any case is refused, the command prints every refusal with the name of its case, plays nothing and exits with an error. (for EVL-P5)
- **EVL-10** `check` reads every case, held-out ones included, and needs no service and no setting.
  Without it, cases would be checked only where a database and Temporal run. (for EVL-P5)
- **EVL-42** A command line that is not one of those under [Offers](#offers) is refused before a case is read.
  Without it, a mistyped option would be ignored, and other cases played than were asked for. (for EVL-P3)

### Recording and replay

A run is asked to record by its caller. Which caller may is not decided here ([Not required](#not-required)).

- **EVL-73** A run that records writes each trial's whole answers of the measured steps, in order, as a JSON list to `recordings/<trial>.json` of its case, however the trial ended.
  A trial without such an answer leaves no file.
  Without it, an answer that was paid for would be lost, or a written one kept as the model's. (for EVL-P8)
- **EVL-74** Only a trial is recorded: a story made from a case, in the database made for it. (inspection)
  Inspected: neither the command line nor `RunRequest` names a story or a database.
  Without it, a real person's text could reach the repository. (for EVL-P8)
- **EVL-75** A run that records is refused before a trial is played if a case of its plan has a recording.
  Without it, an answer that was paid for would be overwritten, or answers of two runs would stand together. (for EVL-P8)
- **EVL-76** If a recording cannot be written, no part of it stays, the run begins no further trial and fails.
  Without it, answers would go on being paid for and lost. (for EVL-P8)
- **EVL-77** A recording of a trial that is not `broken` is replayed once when written.
  If that replay is `broken`, ends otherwise or sends other requests, the trial is recorded as not replayable with the reason, and the run fails.
  Without it, an answer that nobody can use would be found out only after the run. (for EVL-P8)
- **EVL-83** If an interrupt cuts that replay short, the trial is told that its replay was not tried.
  Without it, a good recording would be called unusable and deleted. (for EVL-P8)
- **EVL-78** `--replay` plays, of the planned cases, each trial that has a recording: each measured step is answered from it, and the history from the case, through the scripted transport. (for EVL-P8)
- **EVL-79** A replay names the planned cases without a recording, in its output and in its record.
  A case that is named and has none, and a replay with no recording to play, are refused before anything is played.
  Without it, a replay of nothing would count as a success. (for EVL-P8)
- **EVL-80** A replayed trial with a request that no recorded answer fits is `broken` with `not_recorded` and the digest of the request, also when something else would end it.
  Without it, a changed instruction would read as a failure of the Storyteller. (for EVL-P6, EVL-P8)
- **EVL-81** If a replayed trial that did not end as failed leaves recorded answers unused, it is `broken` with `recording_left_over`.
  Without it, a turn that now asks less than was recorded would pass. (for EVL-P6, EVL-P8)
- **EVL-82** A file of `recordings/` whose name is no trial number, or that is not a list of at least one recorded answer in the form of [Models](../../packages/ai/models/REQUIREMENTS.md), refuses its case. (for EVL-P5)

### What an expectation means

- **EVL-11** The state after a step is its passage and the Library as of that passage; after a setup it is the Library of passage 0. (for EVL-P6)
- **EVL-51** The state before a step is the one after the step before it; before a setup the Library is empty. (for EVL-P6)
- **EVL-12** Without `after` an expectation reads the last measured step, with a number that step, and with `each` it holds only if it holds after every measured step. (for EVL-P6)
- **EVL-13** `contains` holds if every listed text occurs, and `omits` if none of them does. (for EVL-P6)
- **EVL-14** A listed text is found only as whole words, whatever its letter case; any run of white space counts as one space.
  Without it, `bell` would be found in `bells`, and a line break would hide a sentence. (for EVL-P6)
- **EVL-15** `equals` compares every character. (for EVL-P6)
- **EVL-16** `atLeast` and `atMost` compare the number of options of the passage with their value, which itself is within both. (for EVL-P6)
- **EVL-17** `story` is `ended` if the passage of the step ends the story, and otherwise `open`. (for EVL-P6)
- **EVL-18** `unchanged` holds if the paths and their texts are the same before and after the step, and `noneAdded` if no path is new. (for EVL-P6)
- **EVL-19** `document` reads the document at its path; if none is there, only `absent` holds.
  Without it, `omits` would hold for a document that was lost. (for EVL-P6)
- **EVL-20** `someContains` holds if one single document contains every listed text, and `noneContains` if no document contains any. (for EVL-P6)
- **EVL-21** `prompt` is the Story Prompt as the story keeps it, read before its first passage is asked for. (for EVL-P6)
- **EVL-72** An expectation is judged only on what Story Play's reads give of the story: no reply of the model and no answer of a tool is read to judge it.
  Without it, a Storyteller that only says that it did something would pass. (for EVL-P6)
- **EVL-69** A missed expectation has a reason that names what the trial left against it, as the next table says; except for `prompt`, it begins with the first measured step at which the expectation does not hold.
  Without it, whoever reads a miss would have to search the texts of the record for its cause. (for EVL-P6)

| Target and operator | The reason names |
| --- | --- |
| `prompt equals`, `passage equals` | That the text is another one |
| `passage` `contains`, `omits` | The listed texts that are missing, or those that were found |
| `options` | The number of options |
| `story` | Whether the story is open or ended |
| `library` | The paths that were added, removed or changed; for `noneAdded` only those added |
| `document` | Its path, and that no document is there, that one is, or the listed texts as for `passage` |
| `documents someContains` | That no single document contains every listed text |
| `documents noneContains` | Each document that contains a listed text, with the texts |

- **EVL-70** The reason of an expectation that a failed trial misses (EVL-62) is the failed step and why it failed, and nothing of the expectation's own target.
  Without it, a turn that failed would read as a fact that the Storyteller got wrong. (for EVL-P6)

### A trial

- **EVL-22** Each trial has a database of its own, which is removed when the trial ends, however it ends.
  A process that is killed leaves its database on the test server, which is thrown away as a whole. (for EVL-P2)
- **EVL-23** If Story Play answers the start of a trial as a repetition or a conflict, the trial is `broken` with `shared_state`.
  Every trial starts with the same person and client key, so that a database used twice shows itself. (for EVL-P2)
- **EVL-24** A step is played through Story Play's own commands and Workflow, and the next begins when that Workflow has ended. (for EVL-P1)
- **EVL-25** If the scripted replies of a step run out, the trial is `broken`, also when the step ends as failed because of that.
  Without it, an answer that no longer fits the turn would count against the Storyteller. (for EVL-P6)
- **EVL-54** If a step that did not end as failed leaves scripted replies over, the trial is `broken`.
  Without it, a turn that no longer asks as the case supposes would pass unseen. (for EVL-P6)
- **EVL-55** If a step of the history ends as failed, the trial is `broken`.
  Without it, the Storyteller would be judged on a step that was never asked for. (for EVL-P6)
- **EVL-48** If a measured step ends as failed for any other reason than EVL-25 names, its trial ends as failed, with the number of the step and the reason in its result.
  It is not `broken`, whatever replies are left over.
  Without it, a failure of the Storyteller would be taken for one of the command. (for EVL-P6)
- **EVL-62** A trial that ended as failed misses every expectation.
  Without it, a failure of the model would be left out of the rate. (for EVL-P6)
- **EVL-59** If Story Play refuses a command of a trial, its Workflow fails, its Worker fails or stops, or the trial cannot be prepared, the trial is `broken` with what was answered.
  Without it, the error of one trial would end the run. (for EVL-P6)
- **EVL-66** How a trial ended stands, also if its Worker then does not stop as it should.
  Without it, an Activity that hangs would hide that the trial met its deadline, or that the Storyteller failed. (for EVL-P6)
- **EVL-60** A trial has, in its own database only, the built-in Storyteller of its case and one invented person with an allowance of scripted money.
  Without an allowance no step is played; anywhere else, this command could decide what a real account may spend. (for EVL-P1, EVL-P4)
- **EVL-27** A model is reached only through the scripted transport of [Models](../../packages/ai/models/REQUIREMENTS.md); no option, setting or field of a case selects another. (for EVL-P4)
- **EVL-28** Before it reads a case or loads the code that plays one, the command removes every environment variable but `PATH` and those under [Configuration](#configuration).
  Without it, a key from the developer's shell would reach the code that is played. (for EVL-P4)

### A run and its record

- **EVL-58** A run reads every case first and is refused as `check` refuses it (EVL-9); otherwise it plays every planned trial once and prints how each ended as soon as it has. (for EVL-P5)
- **EVL-49** A run plans three trials of each of its cases, which without `--held-out` are all that are not held out, unless an option says otherwise; a replay plans the recorded trials (EVL-78).
  Without three, one lucky trial would count as a result. (for EVL-P6)
- **EVL-50** `--case` plans only the cases that it names.
  Without it, one failing case could be looked at only by playing all. (for EVL-P7)
- **EVL-61** `--trials` plans another number of trials of each case. (for EVL-P7)
- **EVL-39** Without `--held-out` no held-out case is played.
  Without it, the Storyteller would be tuned against the very cases that are to confirm it. (for EVL-P6)
- **EVL-63** `--held-out` plays the held-out cases and no other. (for EVL-P6)
- **EVL-52** A run names the held-out cases that it left out, in its output and in its record. (for EVL-P3)
- **EVL-57** A run that would play no case, names an unknown case, names a held-out case without `--held-out`, or names another case with it is refused before anything is played.
  Without it, a run that played nothing would count as a success. (for EVL-P6)
- **EVL-29** A run is `complete` only with exactly one result for each planned case and trial. (for EVL-P3)
- **EVL-35** A run with chosen cases, fewer than three trials of a case, or a case left out for want of a recording, is called `partial`.
  Without it, a part would be taken for the whole. (for EVL-P3)
- **EVL-30** The record of a run names the commit and whether files were changed since, both as they were before the first trial; where Git does not answer, both are stated as `not recorded`. (for EVL-P3)
- **EVL-43** The record holds one digest of all the cases as they were read. (for EVL-P3)
- **EVL-44** The record holds the route of the model and the plan: the planned cases and trials, whether the run was asked for the held-out cases, and whether it was a replay.
  Without the last, a record would not say that the open cases were not played. (for EVL-P3)
- **EVL-31** The result of each trial holds the digest of its case, with the history, and a digest of the answers that were played: those of the case, or for a replay the recording. (for EVL-P3)
- **EVL-45** The result holds the identity of each attempt and the SHA-256 of every request to the model.
  Without it, nobody could show that two runs asked the same. (for EVL-P3)
- **EVL-46** The result holds for each step, those of the history included, how it ended, the passage, the options, whether the story ended, the Library and the replies of the case that were received; a step cut short holds its replies alone.
  Without the texts themselves, a changed expectation could be judged only by calling the model again. (for EVL-P3)
- **EVL-56** The result holds the Story Prompt as the story keeps it, and the Library before the first measured step.
  Without them, an expectation on `prompt` or on what the first step changed could not be judged again. (for EVL-P3)
- **EVL-47** The result names each expectation as kept or missed. (for EVL-P3)
- **EVL-71** The reason of a missed expectation stands beside it in the result, and ends the line that tells of the miss. (for EVL-P3)
- **EVL-32** The result holds the model that the calls were sent to, the calls, the tokens and the cost, as the inspection of the trial's story gives them; what it does not give is stated as `not recorded`, and so is the cost unless every call has a kept result, for only then is it known to be settled. (for EVL-P3)
- **EVL-33** A `broken` trial has no expectation that is kept or missed.
  Without it, a failure of the command would count against the Storyteller. (for EVL-P6)
- **EVL-53** A `broken` trial stops no other trial.
  Without it, one failure would hide what became of all the other cases. (for EVL-P3)
- **EVL-65** An interrupt (`SIGINT`, `SIGTERM` or `SIGHUP`) ends every trial that is played as `broken` with `interrupted`. (for EVL-P7)
- **EVL-68** After an interrupt a run begins no further trial, and the command fails when it has removed the databases, the Temporal server and the test services that it started.
  Without it, each run that is stopped would leave programs and databases on the machine. (for EVL-P7)
- **EVL-67** If the test database is named and `TEMPORAL_CLI` is not, the run is refused before a case is read.
  Without it, every case would fail for a reason that does not name the setting. (for EVL-P5)
- **EVL-34** A run writes its record to the file of `--out`, or else to `out/evaluation/<time of the start>.json`; a run whose file exists is refused before a trial is played, and no record overwrites a file. (for EVL-P3)
- **EVL-36** The command succeeds only if no trial is broken and none ended as failed.
  Without it, CI would pass over a case that nobody could play. (for EVL-P6)
- **EVL-64** The command also fails if the run is not complete or an expectation was missed. (for EVL-P6)
- **EVL-37** The output of a scripted run, and of a replay, begins by saying that it shows nothing about the writing. (for EVL-P6)

## Services

Four services ([what this section is](../../.agents/rules/service-structure.md#the-service-list)). `TrialPreparationService` is apart from `TrialService` because it alone reaches the administration of Usage. EVL-9, EVL-10, EVL-28, EVL-36, EVL-37, EVL-42, EVL-64, EVL-67 and EVL-68 hold for the command as a whole.

| Service | Responsible for | Statements | May call | Not its job |
| --- | --- | --- | --- | --- |
| `CaseCatalogService` | Reads the cases and says of each whether it is whole | EVL-1 to EVL-8, EVL-40, EVL-41, EVL-82 | none | Playing one |
| `TrialPreparationService` | Gives the new database of a trial its Storyteller and its person's allowance | EVL-60 | none | Playing a step |
| `TrialService` | Plays one trial, from its own database to its end, and keeps what it left | EVL-11, EVL-21 to EVL-27, EVL-45, EVL-46, EVL-48, EVL-51, EVL-54, EVL-55, EVL-59, EVL-65, EVL-66, EVL-74, EVL-78, EVL-80, EVL-81 | `TrialPreparationService` | Judging what was written |
| `EvaluationRunService` | Plans the trials, has them played, judges what they left and writes the record and the recordings | EVL-12 to EVL-20, EVL-29 to EVL-35, EVL-38, EVL-39, EVL-43, EVL-44, EVL-47, EVL-49, EVL-50, EVL-52, EVL-53, EVL-56 to EVL-58, EVL-61 to EVL-63, EVL-69 to EVL-73, EVL-75 to EVL-77, EVL-79, EVL-83 | `CaseCatalogService`, `TrialService` | Reaching a database or a model |

## Folders

Paths are relative to `src/` ([what this section is](../../.agents/rules/service-structure.md#the-folder-list)).

| Folder | Holds | May import from |
| --- | --- | --- |
| `./` | The command's entry and its wiring | every folder |
| `cases/` | The form of a case, and reading and judging the cases | none |
| `trial/` | Playing one trial | `cases/` |
| `expectations/` | Whether an expectation holds for a state, and why it does not | `cases/`, `trial/` |
| `run/` | The plan and the order of a run; its record and recordings, the files they are written to and the checkout it names | `cases/`, `trial/`, `expectations/` |

## Owned data

| Data | Kept until | Erased by | Statements |
| --- | --- | --- | --- |
| The records of runs, in `out/evaluation/` or the file of `--out`; Git ignores `out/` | The developer removes them | The developer | EVL-34 |
| The recordings, in the folders of their cases; in Git once committed | A change makes them stale, and deletes them | The developer, in the same change | EVL-73 |

## Invariants

None: the statements above hold for every run.

## Bounds

- **EVL-26** **Limit:** a trial that has not ended 60 seconds after its database was opened is `broken` with `deadline`.
  Opening and removing the database, and making and stopping the Worker, are not cut short. (for EVL-P7)
- **EVL-38** **Limit:** at most four trials run at once.
  Without it, one run would take the database connections that other work shares, and slow trials would end as broken. (for EVL-P7)

## Best effort

None: each case is accepted or refused, and a trial that could not be played is reported as `broken`.

## Concerns

| Concern | Answer |
| --- | --- |
| Authorization | Whoever has the checkout may run it. It may set allowances, in the database of a trial only: EVL-60 ([Usage](../../packages/commerce/usage/REQUIREMENTS.md), [AD-P10](../../packages/domain/admin/REQUIREMENTS.md#promises)). |
| Untrusted input | EVL-1 to EVL-8, EVL-40 to EVL-42, EVL-82; the cases are reviewed files of the repository. |
| Secrets and personal data | EVL-28, EVL-74; MOD-202 of [Models](../../packages/ai/models/REQUIREMENTS.md). Content is invented only, and a person reads a recording before it is committed. |
| Concurrent calls | EVL-22, EVL-34, EVL-38 |
| Repetition and retry | EVL-23, EVL-34, EVL-75 |
| A dependency fails | EVL-25, EVL-26, EVL-33, EVL-48, EVL-53 to EVL-55, EVL-59, EVL-66, EVL-76, EVL-80 |
| Atomicity | EVL-9, EVL-29 |
| Retention and erasure | EVL-22, EVL-68 |
| Telemetry | None: the developer who runs the command reads what it prints, and nothing is reported elsewhere. |
| Paid or external calls | EVL-27, EVL-28 |

## Not required

- Saying how well the Storyteller writes: a scripted run plays written answers ([two kinds of evidence](../../.agents/stacks/llm/evaluation.md#two-kinds-of-evidence)).
- A case for [a fork from the past](../../docs/product/scenarios/fork-from-the-past.md): forks are not built, and no other case stands in for it.
- The outcomes of the scenarios that no expectation can state yet:
  - of [the long callback](../../docs/product/scenarios/long-callback.md#expected-outcome), that the Storyteller researches the Library and does not read all passages into one step, that it pairs the recalled promise with what is true now, and that the journal shows the original passage as it was published; the story of the case is also far shorter than the scenario's;
  - of [the conscious galaxy](../../docs/product/scenarios/conscious-galaxy.md#expected-outcome), that no option or contextual detail assumes a body or belongings, and that no passage does in other words than a case lists, that the options fit the stance, and that the contextual details show no empty character sheet or inventory;
  - of [the one-word story](../../docs/product/scenarios/one-word-story.md#expected-outcome), that the invented story is original and coherent, and that the first passage records only what it needs.
- A grader of its own for what the turn already decides: that a submission was accepted, that the paths it names resolve and that the work stayed within its limits. In [Story Play](../../packages/domain/story-play/REQUIREMENTS.md) only an accepted proposal seals an attempt (SP-291), and only a sealed one is published, whole or not at all (SP-80, SP-81). Nothing beyond a limit takes effect: an attempt sends nothing beyond its work limits (SP-60), and an answer with too many tool calls has none of them run (SP-289, [AGT-12](../../packages/ai/agents/REQUIREMENTS.md)). A failed trial misses every expectation (EVL-62).
- A version number or digest of the graders: they are code of this repository, so the commit of the record is their version. A run with changed files has no such version, which its record shows (EVL-30). A number raised by hand can be forgotten and would then say something false.
- Written answers that miss an expectation, as files of a case: that each expectation can fail is shown by the tests of the judging.
- Playing a case with a real model: [issue 777](https://github.com/DenisSkulovic/offscreen-rpg/issues/777) adds it.
- With the same issue, because each needs a real recording: an option of the command that records, the route under which an answer of a real supplier is replayed, and the CI run over the committed recordings.
- A limit of its own on the size of a recording, or compressing it: Models bounds each answer, and Git compresses what it stores.
- A ceiling on the calls and the cost of a run: a scripted run costs nothing, and the same issue adds it.
- Treating a case by its `set`: it only labels the case until runs with a real model exist.
- Checking the input of a call against the tool that takes it: [Story Play](../../packages/domain/story-play/REQUIREMENTS.md) does it when the case is played.
- Encrypting what the Workflow keeps, and its versions: [the Worker](../../apps/worker/REQUIREMENTS.md) does this for real stories.

## Open questions

- **Needs clarification:** a real Storyteller may end the story early or offer fewer options than a case chooses from, and Story Play then refuses the `choose`. That is a failure of the Storyteller, and EVL-59 calls it `broken`. With written answers it can only be a mistake in the case. Decides: the tech lead, with [issue 777](https://github.com/DenisSkulovic/offscreen-rpg/issues/777), which plays real models. Waits: EVL-48, EVL-59.
- **Defect:** a changed case also starts the browser tests of the whole application in CI, because `apps/web/turbo.json` counts all of `content/` as their input. They read no case, so a run of some minutes is wasted. Decides: the tech lead, whether that input names only the folders that the application reads.
