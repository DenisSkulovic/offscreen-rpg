# `@offscreen/illustrations`: the pictures of published passages

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md), which also lists the [services](REQUIREMENTS.md#services) and [folders](REQUIREMENTS.md#folders).

The pictures that a passage offers to have drawn, read from what the Storyteller gave and saved with the passage. One illustration of a passage: its record, its price on the story's writer route, its funded [image job](../../ai/image-jobs/README.md) and what the job's end makes of it, the read of its image and its erasure. Who may ask, who pays and what a story answers while a job runs belong to [Story Play](../story-play/README.md), which composes this package; the package imports none of its code.

## Entries

- `@offscreen/illustrations`: `createIllustrationServices` (`records`, `offers`), `createIllustrationJobConsumer` (the hooks of the image job) and `createIllustrationGenerators`.
- `@offscreen/illustrations/db`: the `storyIllustration` and `storyIllustrationOffer` tables and their states, for the migration registry.
- `@offscreen/illustrations/schemas`: `illustrationSchema`, safe in a browser.

## Development

```sh
pnpm --filter @offscreen/illustrations build typecheck lint test:unit
```

The tests that need PostgreSQL and Temporal go through the story and stand in [Story Play](../story-play/test/integration/); what the tables refuse and keep is proved with their migrations in [`tools/db-migrations`](../../../tools/db-migrations/test/).
