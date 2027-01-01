# Evaluation | how the behavior of a model-backed feature is measured

**Owns:** what a case, a dataset, a grader and a run are, what each must contain, what a result may be said to show, and which evaluation a change needs. **Does not own:** the tests of the harness ([testing](../../rules/testing.md)), how an input is written and changed ([model inputs](model-inputs.md)), the tool that stores and shows runs ([tool for evaluation runs](../../project/PROJECT.md#stacks)), which cases and commands this project has ([evaluation of this project](../../project/PROJECT.md#stacks)), or when a paid call is allowed ([spending](../../project/PROJECT.md#sensitive-areas)). The options and the reasoning are in the [guide](../../knowledge/ai-agent-engineering.md#5-evaluation-is-a-process-before-it-is-a-tool).

Every sentence is binding. **A test proves the harness. Only an evaluation says anything about the model's behavior, and it gives a rate, never a proof.**

## Two kinds of evidence

|          | Harness test                                | Evaluation                                                    |
| -------- | ------------------------------------------- | ------------------------------------------------------------- |
| Question | Does our code do what its requirement says? | How often does the model, with these inputs, do what we want? |
| Model    | Scripted or recorded                        | The real one                                                  |
| Result   | Pass or fail                                | A rate over cases and trials                                  |
| Runs     | On every change, automatically, free        | Deliberately, under a ceiling                                 |

A run against a scripted or recorded model is a harness test, whatever it is called, and its result is never quoted as quality.

## A case

A case is a file under version control. It states:

- **The input** and the **starting state**, complete enough that two runs start identically;
- **What must be true at the end** and **what must not**, as facts about the final state, not as an expected sequence of calls;
- **The configuration it runs under,** where behavior depends on one;
- **Its origin:** the observed failure, the requirement or the scenario it comes from.

Content is invented for the purpose. **No text of a real user enters a case.**

## A dataset

- **Cases come from observed failures first,** then from the requirements and scenarios, then from deliberate coverage of typical, edge and hostile input.
- **Every behavior that one configuration wants has a case under a configuration that wants the opposite,** so that a fixed preference shows as a failure.
- **Some cases expect no action,** or an ending.
- **A part of the cases is held out:** no instruction is tuned while looking at them, and they are run only to confirm.
- **Two sets:** cases that pass reliably guard against regression and are expected to pass entirely; cases that do not yet pass measure progress. A case moves from the second to the first, never silently back.
- **A failure seen in use becomes a case** before it is repaired.

## Graders

**The reading round comes before any grader.** The person who owns the quality bar reads runs, notes what disappoints and groups the notes into named failure kinds. A grader is built only for a failure kind found there or named by a requirement.

Use the first kind in this list that can truthfully decide the fact:

1. **Code,** on the final state and the record of the run: validity, required and forbidden effects, limits, references that resolve, a named fact present or absent.
2. **A person,** for the quality bar itself. One named person owns it.
3. **A model as judge,** for one named failure kind that code cannot decide.

- **A verdict is pass or fail, with a reason.** A comparison of two outputs is judged in both orders.
- **A judge is not the model under test,** and it can answer that it cannot tell.
- **A judge is used only after it was measured against the person's labels** on outputs it was not developed on: how many real failures it catches and how many good outputs it passes, each stated. It is measured again when its model or its prompt changes.
- **No generic score** (helpfulness, coherence, overlap with a reference text) stands for quality.
- **A grader is code under the [testing rules](../../rules/testing.md):** it has tests with an output that must pass and one that must fail.

## A run

- **Each trial starts from a clean copy of the case's starting state** and shares nothing with another trial.
- **At least three trials for each case.** A result states the number of trials and, for what users rely on, how many cases passed in every trial.
- **The run records the identity of every [input](model-inputs.md#identity-and-record),** the model that answered, the dataset's version and the graders' versions.
- **A comparison is paired:** the same cases and trials under both versions, reported case by case, against the stored run of the version before.
- **A ceiling on calls and cost is stated before the run** and stops it.
- **Transcripts are read before a number is quoted:** at least the cases whose verdict changed. A case that never passes or never fails is first suspected of a broken grader or a broken case.
- **The result is kept** with everything above, so that a later run can be compared with it.

## What a result may be said to show

| Evidence                                 | May be claimed                                                                         | May not                                             |
| ---------------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Harness tests with a scripted model      | The loop, tools, validation and graders work                                           | Anything about the writing or deciding of the model |
| One run that looked right                | That output is possible                                                                | A rate, an improvement                              |
| Cases, three trials, code graders        | The rate of each graded fact on these cases, with its count                            | Quality outside what the graders check              |
| The same, paired with the version before | Which cases changed, and a difference when it is larger than the spread between trials | A small difference on a few dozen cases             |
| A calibrated judge                       | The rate of that failure kind, with the judge's own error                              | Overall quality                                     |
| Use by real people                       | What they did                                                                          | Why, without asking                                 |

## What a change needs

| Change                                                           | Harness tests | Evaluation                                                                                 |
| ---------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------ |
| Code of the harness that leaves every input's identity unchanged | Yes           | No                                                                                         |
| The wording of an instruction, a tool, a refusal or a schema     | Yes           | The cases it is for and their opposites; the regression set before it is released to users |
| A model, a provider or a setting                                 | Yes           | Every case, and the judges' calibration when the judge changes                             |
| A grader, or what a case expects at the end                      | Its own tests | The stored run is graded again; the model is not called again                              |
| A new case, or a changed input or starting state of one          | Its own tests | That case                                                                                  |

Where the [spending rule](../../project/PROJECT.md#sensitive-areas) does not allow the run, the change is reported as **not measured**, in those words, and the pull request names the run that is owed.

## Where a project has no cases yet

Until the [evaluation of this project](../../project/PROJECT.md#stacks) has cases and a command that runs them, a change of an input states its cases in the pull request, in the form of [a case](#a-case), and is reported as not measured. A failure seen in use is recorded the same way in its issue. Nothing is claimed about behavior from a single run in the meantime.

## Recorded answers

A real answer may be recorded and replayed in a harness test. The recording is keyed by the whole request, inputs and settings included, so that a changed input misses the recording and fails instead of passing on an answer to the old request. A recording holds invented content only.

## Use by real people

- **Every run records its variant,** from the first day, also while there is one.
- **A signal is named with what it is evidence of** before anything is decided from it.
- **A comparison on live use** assigns by a stable unit, never by request, fixes its guard measures before it starts and is analysed by that unit. Without enough use to tell a difference from noise it is not run.
