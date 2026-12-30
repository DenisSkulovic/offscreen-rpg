# `@offscreen/image-jobs`: one funded image job

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Orders one paid image from a supplier and brings the job to its end, under the dispatch and settlement guarantees of [financial integrity](../../../docs/system/financial-integrity.md#required-behavior). A consumer (Illustrations, or any server-side code) opens the job's Usage operation and records the job in its own transaction, and supplies the hooks that lock and check its subject, give the prompt and receive the end. This package reserves, authorizes and submits once, polls, settles, stores the image privately and deletes it again when asked.

## Entries

- `@offscreen/image-jobs`: `createImageJobServices` (`submission` and `completion`, composed with the consumer's hooks), `createImageJobRecordServices` (`imageJobs`: quote a route, open, list pending by consumer key, queue disposals, read a delivered image; quoting and reading need the generators and storage passed in), `createStoredImageServices` (disposing of stored images) and the policy constants.
- `@offscreen/image-jobs/worker`: `createImageJobActivities`, the job's steps as Temporal Activities, and `ImageJobWorkflowClient`, which starts a job's Workflow under the id and the name its consumer gives.
- `@offscreen/image-jobs/workflows`: `imageJobWorkflow`, which a consumer exports from its own Workflows file under its own name. It loads in Temporal's sandbox.
- `@offscreen/image-jobs/db`: the `modelImageJob` and `modelImageJobDisposal` tables, for the migration registry and read-only joins. Only this package writes them.

## Source map

The services and the folders are listed in [Services](REQUIREMENTS.md#services) and [Folders](REQUIREMENTS.md#folders). Start reading at `imageJobWorkflow` in `src/worker/image-job.workflow.ts`. The specification tests in real PostgreSQL with a scripted supplier are in `test/integration/`.

## Refuses

Admitting the task, opening the operation, choosing the route, the prompt's text and what a result means belong to the consumer. Money belongs to [Usage](../../commerce/usage/README.md), the supplier's protocol to [Images](../images/README.md), the bytes to [Object Storage](../../foundation/object-storage/README.md), and paid text calls to [Model Execution](../model-execution/README.md). The package imports no code of a consumer.

## Development

```sh
pnpm --filter @offscreen/image-jobs build typecheck lint test:unit
pnpm test:integration --filter=@offscreen/image-jobs
```

The integration suite needs PostgreSQL ([check and test a change](../../../docs/guides/testing.md)).
