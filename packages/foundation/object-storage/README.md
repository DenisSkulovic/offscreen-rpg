# `@offscreen/object-storage` — write-once byte objects in an S3-compatible bucket

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

A thin layer over the AWS SDK's S3 client for every process that stores large immutable bytes: the `OBJECT_STORAGE_*` setting, a storage that creates an object only when its key is free and reads it back within a caller-chosen size, and an in-memory test double. Two capabilities use it: [Temporal Payloads](../temporal-payloads/README.md) moves payloads too large for workflow history into the bucket, and [Model Execution](../../ai/model-execution/README.md) keeps the images of image jobs there. The API and Worker build the storage for them.

## Source map

The files under `src/`, and what each is for, are listed in [Files](REQUIREMENTS.md#files). Beside it:

| Path                                  | Holds                                                                                                            |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `src/**/*.spec.ts`                    | Unit tests beside their files; the S3 adapter is driven with real SDK commands and its client replaced at `send` |
| `test/public/`                        | The exports, and the storage that the built factory returns, with the real SDK over connections in memory        |
| `test/integration/s3.integration.ts` | The write-once and bounded-read statements against a real S3-compatible server                                   |

## Using it

A host reads the setting once at startup and builds one storage for the process, after telemetry has started, or its calls are not measured; it calls `destroy()` after it has stopped admitting work:

```ts
const objects = createObjectStorage(readObjectStorageConfig(process.env));
// … hand `objects` to the capability that stores bytes …
objects.destroy();
```

Credentials come from the SDK's default provider chain (`AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` in development). A calling capability chooses keys of the form `<capability>/<…>`, opaque and free of private data, and acts on the result:

- `written` or `already-exists`: the key now holds an object. `already-exists` is not proof that the stored bytes are yours; a content-addressed key, as Temporal Payloads uses, makes that question moot.
- `unavailable` from a write: the outcome is unknown. Retry under the same key or read the key; never assume either outcome.
- `missing` from a read: the store answered that the key is absent. Every other read failure is `unavailable` and may pass.
- `delete(key)` resolves once the object is gone, also when there was none; `unavailable` means it may remain, so retry.

How many calls there were, how long they took and how they ended is the metric `offscreen_object_storage_operation_duration_seconds` ([query it](../../../docs/guides/development-observability.md)), by operation and outcome.

Tests use `new MemoryObjectStorage()` from `@offscreen/object-storage/testing`; its `delete(key)` also stands in for an expiry rule.

## Development

```bash
pnpm --filter @offscreen/object-storage typecheck
pnpm test:unit --filter=@offscreen/object-storage   # unit; no server needed
OBJECT_STORAGE_TEST_ENDPOINT=http://127.0.0.1:<port> pnpm test:integration --filter=@offscreen/object-storage
```

`test:integration` needs the S3 endpoint of a disposable loopback server that accepts the credentials in the environment, for example a throwaway container of the development image (the digest in [`compose.objects.yaml`](../../../compose.objects.yaml)) run as `server -dir=/data -s3` with its S3 port published on `127.0.0.1` only. Without an identity file SeaweedFS accepts any credentials. The suite refuses any host other than loopback, creates its own bucket and deletes it afterwards.

## Known gaps

- The integration suite runs only against SeaweedFS; no test runs the storage against Amazon S3 or another provider.
- The [application chart](../../../infra/kubernetes/charts/storyhand/README.md) gives the Worker the platform's binding (OS-4) as the `OBJECT_STORAGE_*` variables and the SDK's credential variables. The release API gets no object storage binding, because it runs without the story routes, which also need Temporal and Redis there.
