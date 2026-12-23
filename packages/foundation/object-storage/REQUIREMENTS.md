# Object Storage requirements

Component requirements of `@offscreen/object-storage`, ID prefix `OBJ`. **Owns:** the object storage setting, write-once creation and bounded reads of opaque byte objects in one S3-compatible bucket, the failure codes callers act on, and an in-memory test double of the same contract. **Does not own:** what is stored, under which key and for how long (the calling capability, such as [Temporal Payloads](../temporal-payloads/REQUIREMENTS.md)); the bucket, its credentials and its expiry rules ([object storage platform](../../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md#required-behavior), [development object store](../../../infra/development/README.md)). The source map, development notes and known gaps are in the [README](README.md).

## Purpose

Store immutable byte objects in a private S3-compatible bucket, written once and read back within a caller-chosen size, so that a capability can keep large bytes out of its other stores. Consumers: [Temporal Payloads](../temporal-payloads/REQUIREMENTS.md), which moves large payloads out of workflow history (TP-10 to TP-14); the API and Worker composition roots, which build it; and Temporal Payloads' tests, through the test double.

## Required behavior

**Setting and composition.** Constrained by the platform's binding (OS-4 in the [object storage platform](../../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md#required-behavior)) and by [one owner per fact](../../../AGENTS.md#before-you-change-code-every-role): the API and Worker read the same setting the same way, because each reads the objects the other writes. The interface specification is `ObjectStorageConfig` in [`src/object-storage-config.rules.ts`](src/object-storage-config.rules.ts).

- **OBJ-1** `readObjectStorageConfig(env)` returns the bucket and region from `OBJECT_STORAGE_BUCKET` and `OBJECT_STORAGE_REGION`, the endpoint from `OBJECT_STORAGE_ENDPOINT` when set, the key prefix from `OBJECT_STORAGE_PREFIX` when set, and path-style addressing when `OBJECT_STORAGE_FORCE_PATH_STYLE` is `true` (off when unset or `false`).
- **OBJ-2** If the bucket or region is unset or empty, the endpoint is not an `http:` or `https:` URL, or the path-style setting is neither `true` nor `false`, the call throws an error that names the setting but not its value, and returns nothing.
- **OBJ-3** `createObjectStorage(config)` returns object storage for the configured bucket and prefix, over a new S3 SDK client for the configured region, endpoint and addressing style. Creating it sends no request. The client takes its credentials from the SDK's default provider chain; the setting carries none.
- **OBJ-4** The client that `createObjectStorage` builds makes one attempt per call. A failure returns to the caller, which decides whether to retry ([retries](../../../docs/system/durability-and-recovery.md#required-behavior)).
- **OBJ-6** If the bucket is not a valid S3 bucket name (3 to 63 lowercase letters, digits, `.` and `-`, starting and ending with a letter or digit), or the prefix is not a valid key (OBJ-7), `createObjectStorage` throws `TypeError`.
- **OBJ-32** The storage that `createObjectStorage` returns has `destroy()`, which closes its client's open connections. The API and Worker call it when they stop.

**Keys.** Constrained by [keys are opaque, server-generated and prefixed by capability](../../../.agents/rules/stack-server.md#object-storage) and by Amazon S3's [object key naming guidelines](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-keys.html).

- **OBJ-7** A valid key is one or more segments joined by `/`. Each segment consists of one or more S3 safe characters (letters, digits, `!`, `-`, `_`, `.`, `*`, `'`, `(` and `)`) and is neither `.` nor `..`.
- **OBJ-8** Where a prefix is configured, the object for key `k` is stored as `<prefix>/k`; otherwise as `k`. Storages with different prefixes on one bucket never read each other's objects.
- **OBJ-9** If a key is not valid, or the stored key exceeds 1024 UTF-8 bytes (the S3 limit), the call fails with `invalid-key` and sends no request.

**Write once.** Constrained by write-once objects in the [stack rule](../../../.agents/rules/stack-server.md#object-storage). Temporal Payloads accepts an object that already exists under its content-addressed key (TP-10).

- **OBJ-10** When no object exists under the key, `putIfAbsent(key, bytes, contentType)` stores exactly those bytes with that content type and returns `written`.
- **OBJ-11** When an object already exists under the key, the call returns `already-exists` and the stored object is unchanged. `already-exists` says neither who wrote the object nor whether its bytes equal the caller's.
- **OBJ-12** Of concurrent `putIfAbsent` calls on one key, at most one returns `written`, and the stored bytes are that call's.
- **OBJ-13** If the store refuses the request, cannot be reached or fails in any other way, or the call is aborted after its request was sent, the call fails with `unavailable`. The object may have been stored: the caller settles that by reading the key, never by assuming either outcome ([unknown outcomes](../../../docs/system/durability-and-recovery.md#invariants)).
- **OBJ-14** If the bytes exceed the object ceiling, the call fails with `too-large` and sends no request.
- **OBJ-15** If the bytes are not a `Uint8Array` or the content type is empty, the call throws `TypeError` and sends no request.

**Bounded read.** Constrained by [no unbounded reads](../../../docs/system/performance-and-capacity.md#required-behavior). Temporal Payloads reads each object with its referenced size as the limit and treats `missing` as permanent (TP-11, TP-12).

- **OBJ-16** When the object is at most `maxBytes` long, `get(key, maxBytes)` returns exactly its bytes.
- **OBJ-17** If the object is longer than `maxBytes`, the call fails with `too-large` and stops reading. When the store declares the length before the body, no body is read.
- **OBJ-18** Only the store's answer that the key does not exist in the bucket fails with `missing`. A missing bucket, a refusal, a failure while reading the body and every other failure fail with `unavailable`, so a passing fault is never reported as permanent absence.
- **OBJ-19** If the store's answer is inconsistent (an invalid declared length, a body shorter or longer than declared, or a body that is not bytes), the call fails with `unavailable` and returns no bytes.
- **OBJ-20** If `maxBytes` is not an integer from 1 to the object ceiling, the call throws `RangeError` and sends no request.

**Delete.** Consumer: Model Execution's disposal of an image job's stored image (MEX-48).

- **OBJ-34** `delete(key)` removes the object under the key. Deleting a key with no object also succeeds, so a repeated delete is safe. Any failure of the store fails with `unavailable`.

**Cancellation and deadline.** Constrained by [bounded work](../../../docs/system/performance-and-capacity.md#required-behavior).

- **OBJ-21** Each call takes an optional `AbortSignal`. If the signal is already aborted, the call fails with `unavailable` and sends nothing.
- **OBJ-22** If the signal aborts while the request or body is in progress, the request and body are abandoned and the call fails with `unavailable`.
- **OBJ-23** A call still in progress when the call deadline passes is aborted and fails with `unavailable`.
- **OBJ-24** A call returns or throws only after the request and body it started have settled; nothing it started continues afterwards.

**Failures.** Constrained by [no credentials or private content in errors](../../../docs/system/privacy-and-data-lifecycle.md#invariants).

- **OBJ-25** A storage failure is an `ObjectStorageError` whose `code` is `missing`, `unavailable`, `too-large` or `invalid-key` and whose message is the code. It carries none of the object's bytes; the underlying error, if any, is its `cause`.

**Test double.** Consumer: Temporal Payloads' tests, including the expiry of a referenced object (TP-17). Exported from `./testing`.

- **OBJ-26** `new MemoryObjectStorage()` keeps objects in memory and meets OBJ-7, OBJ-9 to OBJ-11, OBJ-14 to OBJ-17, OBJ-20, OBJ-21 and OBJ-34.
- **OBJ-27** After `delete(key)`, a `get` of the key fails with `missing`, so a test can expire an object.

**Public surface.** The entries of the package's export map are the contract consumers import.

- **OBJ-33** `@offscreen/object-storage` exports at runtime exactly `createObjectStorage`, `maximumObjectBytes`, `ObjectStorageError` and `readObjectStorageConfig`, and the types `ObjectStorage`, `ObjectStorageConfig`, `ObjectStorageErrorCode` and `PutIfAbsentResult`; `@offscreen/object-storage/testing` exports exactly `MemoryObjectStorage`. Nothing else is exported.

## Services

This package has no service, because it only connects to an S3-compatible bucket: a client for it, its in-memory double and the rules both share, with no operation of its own to orchestrate.

## Files

Paths are relative to `src/`.

| Folder     | Holds                                        | May import from |
| ---------- | -------------------------------------------- | --------------- |
| `./`       | Object storage over one S3-compatible bucket | none            |
| `testing/` | The in-memory double, the `./testing` export | `./`            |

| File                                      | Its job                                                                                                                                                | Must not hold                                                  |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| `index.ts`                                | The package's public names (OBJ-33)                                                                                                                    | The test double: `testing/index.ts`                            |
| `object-storage.types.ts`                 | The `ObjectStorage` port, `PutIfAbsentResult`, the owned storage a host destroys and the object ceiling (OBJ-30)                                       | Checking an input: `object-storage.rules.ts`                   |
| `object-storage.errors.ts`                | `ObjectStorageError` and its codes (OBJ-25)                                                                                                            | Which failure gets which code: the client that sees it         |
| `object-storage.rules.ts`                 | The input and declared-length rules both storages share (OBJ-7, OBJ-9, OBJ-14 to OBJ-20)                                                               | Anything of the S3 SDK: `s3-error.rules.ts`                    |
| `object-storage-config.rules.ts`          | `ObjectStorageConfig` and `readObjectStorageConfig` (OBJ-1, OBJ-2)                                                                                     | Building the client: `object-storage.module.ts`                |
| `object-storage.module.ts`                | `createObjectStorage`: the SDK client with one attempt per call, and the storage over it (OBJ-3, OBJ-4)                                                | A storage operation: `s3-object-storage.client.ts`             |
| `s3-object-storage.client.ts`             | `S3ObjectStorage`: conditional create, bounded read, delete and destroy on one bucket (OBJ-6, OBJ-8, OBJ-10 to OBJ-13, OBJ-18, OBJ-28, OBJ-32, OBJ-34) | Reading a body: `object-body.state.ts`                         |
| `object-body.state.ts`                    | One response body being read into one destination, settled before it returns (OBJ-16, OBJ-17, OBJ-19, OBJ-22, OBJ-24, OBJ-31)                          | Sending a request: `s3-object-storage.client.ts`               |
| `call-deadline.state.ts`                  | One call's deadline joined with the caller's signal (OBJ-21 to OBJ-23)                                                                                 | What an abort means to a caller: `s3-object-storage.client.ts` |
| `s3-error.rules.ts`                       | What an S3 failure says: its status, and whether the key does not exist                                                                                | The codes callers get: `object-storage.errors.ts`              |
| `testing/index.ts`                        | The `./testing` export                                                                                                                                 | Behavior: the file beside it                                   |
| `testing/memory-object-storage.client.ts` | `MemoryObjectStorage`, the contract in memory (OBJ-26, OBJ-27)                                                                                         | Anything a production host needs                               |

## Invariants

- **OBJ-28** The storage that `createObjectStorage` returns sends only object creation, read and delete requests. It never overwrites or lists objects.
- **OBJ-29** The package holds no module-level state: each storage belongs to the code that created it, and concurrent calls share nothing but their storage's settings. (inspection)

## Bounds

- **OBJ-30** **Limit:** an object is at most the object ceiling, `maximumObjectBytes` (32 MiB), on write and on read. Temporal Payloads relies on the value (TP-14, TP-22).
- **OBJ-31** **Limit:** a read holds at most `maxBytes` of the object's body in memory.
- **Policy:** the call deadline: `requestDeadlineMs` in [`src/call-deadline.state.ts`](src/call-deadline.state.ts).

## Not required

- Key naming, content addressing, verifying the bytes read, and keeping private data out of keys: the calling capability ([Temporal Payloads](../temporal-payloads/REQUIREMENTS.md#owned-data), [no private data in keys](../../../docs/system/privacy-and-data-lifecycle.md#invariants)).
- Encrypting content: the calling capability. Temporal Payloads encrypts before it stores (TP-15).
- Deleting, listing, overwriting or streaming objects, object metadata, and presigned URLs for browser transfer: the capability that first needs one adds it here as a requirements change ([stack rule](../../../.agents/rules/stack-server.md#object-storage)).
- Expiring objects: bucket lifecycle rules of the [object storage platform](../../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md#required-behavior) (OS-8).
- Creating buckets, credentials and their scope, and network isolation: the [object storage platform](../../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md#required-behavior) and the [development object store](../../../infra/development/README.md).
- Telling a refusal apart from an outage: no consumer acts differently on them, so both are `unavailable`.
