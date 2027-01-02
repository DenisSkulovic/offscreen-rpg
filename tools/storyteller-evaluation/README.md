# @offscreen/storyteller-evaluation

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Checks and plays the evaluation cases of the Storyteller in `content/storyteller-evaluation/cases/`.

```bash
pnpm evaluate check                        # are the cases whole?
pnpm evaluate                              # play every case once
pnpm evaluate --case long-callback         # play only the named cases
```

**Playing** sends each case through the commands of Story Play and its Temporal Workflow, in a database of its own, and prints how each story ended: `played`, `failed` or `broken`. The command fails when a case is broken. The answers of the model are the ones written in the case, so a run costs nothing and says nothing about the quality of the writing. It needs Docker: without a named database it starts the [test services](../../docs/guides/testing.md) and stops them afterwards. An interrupt (Ctrl-C) ends the trial that is played, removes what the run started and fails the command.

`check` prints one line for each case that is whole. A case with a mistake is refused: each line on the standard error names the case, the file, the field and what is wrong, and the command exits with an error.

**To add a case,** make a folder with the [files of a case](REQUIREMENTS.md#the-files-of-a-case) and run the command. Its content is invented, never the text of a real person. To see what the tools of the Storyteller take, read their input schemas in [Story Play](../../packages/domain/story-play/REQUIREMENTS.md); `check` does not compare a call with them, but playing the case does.

## Source

`src/cli.ts` is the command, and [`evaluation.module.ts`](src/evaluation.module.ts) connects a run. [`CaseCatalogService`](src/cases/case-catalog.service.ts) reads the cases, [`case.schema.ts`](src/cases/case.schema.ts) is the form of `case.json`, and [`case.rules.ts`](src/cases/case.rules.ts) judges what the form alone cannot. [`EvaluationRunService`](src/run/evaluation-run.service.ts) plays the planned cases one after another; for each, [`TrialPreparationService`](src/trial/trial-preparation.service.ts) makes the story and [`TrialService`](src/trial/trial.service.ts) plays it. The folders are in the [folder list](REQUIREMENTS.md#folders).

## Known gaps

- Nothing judges what was written: each case is played once, its expectations are not compared and no record of a run is kept. These are the statements marked `(not built)`.
- A profile that names skills cannot be played, because nothing publishes a skill into the database of a trial. No built-in profile names one today; a case of such a profile would end `broken`.
