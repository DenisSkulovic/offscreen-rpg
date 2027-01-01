# @offscreen/storyteller-evaluation

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Checks the evaluation cases of the Storyteller in `content/storyteller-evaluation/cases/`. Playing them is not built yet.

```bash
pnpm evaluate check
```

It builds the tool, then prints one line for each case that is whole. A case with a mistake is refused: each line on the standard error names the case, the file, the field and what is wrong, and the command exits with an error.

**To add a case,** make a folder with the [files of a case](REQUIREMENTS.md#the-files-of-a-case) and run the command. Its content is invented, never the text of a real person. To see what the tools of the Storyteller take, read their input schemas in [Story Play](../../packages/domain/story-play/REQUIREMENTS.md); `check` does not compare a call with them.

## Source

`src/cli.ts` is the command. [`CaseCatalogService`](src/cases/case-catalog.service.ts) reads the cases, [`case.schema.ts`](src/cases/case.schema.ts) is the form of `case.json`, and [`case.rules.ts`](src/cases/case.rules.ts) judges what the form alone cannot. The folders are in the [folder list](REQUIREMENTS.md#folders).

## Known gaps

- No case is played, so no result about the Storyteller exists: the statements marked `(not built)`.
- The inputs of the written answers were compared with the schemas of the tools by hand when the cases were written. A later change of a tool shows only when the cases are played.
