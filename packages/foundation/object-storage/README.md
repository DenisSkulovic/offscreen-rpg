# `@offscreen/object-storage` — write-once byte objects in an S3-compatible bucket

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

A thin layer over the AWS SDK's S3 client for every process that stores large immutable bytes: the `OBJECT_STORAGE_*` setting, a storage that creates an object only when its key is free and reads it back within a caller-chosen size, and an in-memory test double. Today its one capability is [Temporal Payloads](../temporal-payloads/README.md), which moves payloads too large for workflow history into the bucket; the API and Worker build the storage for it.

## Source map

| Path                             | Holds                                                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `src/object-storage.ts`          | The `ObjectStorage` port, `ObjectStorageError`, `maximumObjectBytes` and the input rules both storages share  |
| `src/config.ts`                  | `readObjectStorageConfig` and `createObjectStorage`, which builds the SDK client with one attempt per call     |
| `src/s3-object-storage.ts`       | The internal S3 adapter: conditional `PutObject`, bounded `GetObject`, the call deadline (`requestDeadlineMs`) |
| `src/memory-object-storage.ts`   | `MemoryObjectStorage`, the test double exported from `./testing`                                              |
| `test/unit/`                     | Specification tests; the S3 adapter is driven with real SDK commands and its client replaced at `send`        |
| `test/integration/s3.integration.mjs`   | The write-once and bounded-read statements against a real S3-compatible server                                |

## Using it

A host reads the setting once at startup and builds one storage for the process; it calls `destroy()` after it has stopped admitting work:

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

Tests use `new MemoryObjectStorage()` from `@offscreen/object-storage/testing`; its `delete(key)` also stands in for an expiry rule.

## Development

```bash
pnpm --filter @offscreen/object-storage typecheck
pnpm exec turbo run test --filter=@offscreen/object-storage   # unit; no server needed
OBJECT_STORAGE_TEST_ENDPOINT=http://127.0.0.1:<port> pnpm --filter @offscreen/object-storage test:integration
```

`test:integration` needs the S3 endpoint of a disposable loopback server that accepts the credentials in the environment, for example a throwaway container of the development image (the digest in [`compose.objects.yaml`](../../../compose.objects.yaml)) run as `server -dir=/data -s3` with its S3 port published on `127.0.0.1` only. Without an identity file SeaweedFS accepts any credentials. The suite refuses any host other than loopback, creates its own bucket and deletes it afterwards.

## Known gaps

- The integration suite is run by hand and only against SeaweedFS; neither CI nor any test runs the storage against Amazon S3 or another provider.
- The [application chart](../../../infra/kubernetes/charts/storyhand/README.md) gives the Worker the platform's binding (OS-4) as the `OBJECT_STORAGE_*` variables and the SDK's credential variables. The release API gets no object storage binding, because it runs without the story routes, which also need Temporal and Redis there.
