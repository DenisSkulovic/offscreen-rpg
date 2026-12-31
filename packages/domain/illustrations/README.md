# `@offscreen/illustrations`: the pictures of published passages

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md), which also lists the [services](REQUIREMENTS.md#services) and [folders](REQUIREMENTS.md#folders).

The pictures that a passage offers to have drawn, read from what the Storyteller gave and saved with the passage. One illustration of a passage: its record, its price on the story's writer route, its funded [image job](../../ai/image-jobs/README.md) and what the job's end makes of it, the read of its image and its erasure. Who may ask, who pays and what a story answers while a job runs belong to [Story Play](../story-play/README.md), which composes this package; the package imports none of its code.

## Entries

- `@offscreen/illustrations`: `createIllustrationServices` (`records`, `offers`), `createIllustrationJobConsumer` (the hooks of the image job) and `createIllustrationGenerators`.
- `@offscreen/illustrations/db`: the `storyIllustration` and `storyIllustrationOffer` tables and their states, for the migration registry.
- `@offscreen/illustrations/schemas`: `pictureSchema`, `OFFER_BOUNDS` and `OFFER_SHAPES`, safe in a browser.

## Development

```sh
pnpm --filter @offscreen/illustrations build typecheck lint test:unit
```

The package's own reads and writes on PostgreSQL are proved in [`test/integration`](test/integration/); what needs a story or Temporal stands in [Story Play](../story-play/test/integration/), and what the tables refuse with their migrations in [`tools/db-migrations`](../../../tools/db-migrations/test/).
