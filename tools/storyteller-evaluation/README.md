# @offscreen/storyteller-evaluation

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Checks and plays the evaluation cases of the Storyteller in `content/storyteller-evaluation/cases/`.

```bash
pnpm evaluate check                        # are the cases whole?
pnpm evaluate                              # play and judge every case three times
pnpm evaluate --case long-callback         # play only the named cases
pnpm evaluate --held-out                   # play the held-out cases, and no other
pnpm evaluate --trials 1 --out run.json    # fewer trials; the record in a file of your choice
pnpm evaluate --replay                     # play the recorded trials from their recordings
```

**Playing** sends each case through the commands of Story Play and its Temporal Workflow, in a database of its own, three trials of every case and at most four at once, and prints how each trial ended: `played`, `failed` or `broken`, and each expectation that it missed, with the reason: what the trial left against it. It then writes the record of the run, by default to `out/evaluation/`, with everything that is needed to judge the run again. The command fails unless every trial was played and every expectation kept. The answers of the model are the ones written in the case, so a run costs nothing and says nothing about the quality of the writing. It needs Docker: without a named database it starts the [test services](../../docs/guides/testing.md) and stops them afterwards. An interrupt (Ctrl-C) ends every trial that is played, removes what the run started and fails the command.

`check` prints one line for each case that is whole. A case with a mistake is refused: each line on the standard error names the case, the file, the field and what is wrong, and the command exits with an error.

**Held-out cases** confirm that a change did more than fit the cases it was made for. Run `--held-out` only to confirm a change that is finished, never while you tune an instruction, and do not change an instruction because of what a held-out case showed without first writing an open case for that behavior. Every other run names the held-out cases that it left out. CI plays them only to show that they can be played.

**Recordings** are the answers of a model to one trial, kept in `recordings/<trial>.json` of its case. `--replay` answers the measured steps from them and fails a trial as `broken` when the turn no longer asks the same. No case has one yet, and no option of the command makes one: both come with [issue 777](https://github.com/DenisSkulovic/offscreen-rpg/issues/777). When you change an instruction, a tool or a schema on purpose, delete the recordings that no longer replay in the same change and report the change as not measured. A person reads a recording before it is committed, because the repository is public.

**To add a case,** make a folder with the [files of a case](REQUIREMENTS.md#the-files-of-a-case) and run the command. Its content is invented, never the text of a real person. To see what the tools of the Storyteller take, read their input schemas in [Story Play](../../packages/domain/story-play/REQUIREMENTS.md); `check` does not compare a call with them, but playing the case does.

## Source

`src/cli.ts` is the command, and [`evaluation.module.ts`](src/evaluation.module.ts) connects a run. [`CaseCatalogService`](src/cases/case-catalog.service.ts) reads the cases, [`case.schema.ts`](src/cases/case.schema.ts) is the form of `case.json`, and [`case.rules.ts`](src/cases/case.rules.ts) judges what the form alone cannot. [`EvaluationRunService`](src/run/evaluation-run.service.ts) has the planned trials played, writes recordings where it is asked to, judges the trials by [`expectation.rules.ts`](src/expectations/expectation.rules.ts) and writes the record that [`record.mapper.ts`](src/run/record.mapper.ts) builds; for each trial, [`TrialPreparationService`](src/trial/trial-preparation.service.ts) makes the story and [`TrialService`](src/trial/trial.service.ts) plays it. The folders are in the [folder list](REQUIREMENTS.md#folders).

## Known gaps

- The log of the Temporal server is turned off, so that its messages do not mix into the output. An error of the server shows only as the reason of a broken trial.
- Git does not read the global ignore file, because the command drops `HOME`: a file that only it hides makes the record say that files were changed.
- A profile that names skills cannot be played, because nothing publishes a skill into the database of a trial. No built-in profile names one today; a case of such a profile would end `broken`.
