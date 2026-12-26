# packages/foundation/object-storage requirements

- **ID prefix:** `OBJ`
- **Kind:** server package
- **Owns:** the object storage setting, write-once creation and bounded reads of opaque byte objects in one S3-compatible bucket, the failure codes callers act on, the measurement of its calls, and an in-memory test double of the same contract.
- **Does not own:** what is stored, under which key and for how long (the calling capability, such as [Temporal Payloads](../temporal-payloads/REQUIREMENTS.md)); the bucket, its credentials and its expiry rules ([object storage platform](../../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md#required-behavior), [development object store](../../../infra/development/README.md)).

## Purpose

Store immutable byte objects in a private S3-compatible bucket, written once and read back within a caller-chosen size, so that a capability can keep large bytes out of its other stores. Consumers: [Temporal Payloads](../temporal-payloads/REQUIREMENTS.md), which moves large payloads out of workflow history (TP-10 to TP-14, TP-29 to TP-32); [Model Execution](../../ai/model-execution/REQUIREMENTS.md#image-jobs), which stores, reads and deletes the images of image jobs (MEX-157, MEX-46, MEX-160); the API and Worker composition roots, which build it; and the tests of both packages, through the test double.

## Interface

### Offers

| Name                      | Kind     | Statements                                            |
| ------------------------- | -------- | ----------------------------------------------------- |
| `createObjectStorage`     | function | OBJ-3, OBJ-4, OBJ-6, OBJ-32, OBJ-35, OBJ-45 to OBJ-47 |
| `readObjectStorageConfig` | function | OBJ-1, OBJ-2                                          |
| `maximumObjectBytes`      | constant | OBJ-30                                                |
| `ObjectStorageError`      | class    | OBJ-25, OBJ-42, OBJ-43                                |
| `ObjectStorage`           | type     | OBJ-10 to OBJ-24, OBJ-34, OBJ-40, OBJ-41              |
| `ObjectStorageConfig`     | type     | OBJ-1                                                 |
| `ObjectStorageErrorCode`  | type     | OBJ-25                                                |
| `PutIfAbsentResult`       | type     | OBJ-10, OBJ-11                                        |
| `MemoryObjectStorage`     | class    | OBJ-26, OBJ-27, OBJ-44                                |

### Errors

| Error                                                    | Means                                      | What changed                      | Statements             |
| -------------------------------------------------------- | ------------------------------------------ | --------------------------------- | ---------------------- |
| `missing`                                                | The key holds no object                    | Nothing                           | OBJ-18                 |
| `unavailable`                                            | The store failed, or the call was aborted  | A sent write may have been stored | OBJ-13, OBJ-39, OBJ-41 |
| `too-large`                                              | The bytes exceed the ceiling or the limit  | Nothing                           | OBJ-14, OBJ-17         |
| `invalid-key`                                            | The key or the stored key is not valid     | Nothing                           | OBJ-9                  |
| `TypeError`                                              | The bytes, content type or a name is wrong | Nothing                           | OBJ-6, OBJ-15          |
| `RangeError`                                             | The read limit is out of range             | Nothing                           | OBJ-20                 |
| `Error` "Object storage setting … is missing or invalid" | A setting is unset or malformed            | Nothing                           | OBJ-2                  |

### Configuration

| Setting                                                    | Required | Checked by                     | Statements   |
| ---------------------------------------------------------- | -------- | ------------------------------ | ------------ |
| `OBJECT_STORAGE_BUCKET`                                    | Yes      | `readObjectStorageConfig`      | OBJ-1, OBJ-2 |
| `OBJECT_STORAGE_REGION`                                    | Yes      | `readObjectStorageConfig`      | OBJ-1, OBJ-2 |
| `OBJECT_STORAGE_ENDPOINT`                                  | No       | `readObjectStorageConfig`      | OBJ-1, OBJ-2 |
| `OBJECT_STORAGE_PREFIX`                                    | No       | `createObjectStorage`          | OBJ-1, OBJ-6 |
| `OBJECT_STORAGE_FORCE_PATH_STYLE`                          | No       | `readObjectStorageConfig`      | OBJ-1, OBJ-2 |
| The SDK's default credentials, such as `AWS_ACCESS_KEY_ID` | No       | The AWS SDK, at the first call | OBJ-36       |

## Required behavior

### Setting and composition

Constrained by the platform's binding (OS-4 in the [object storage platform](../../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md#required-behavior)) and by [one owner per fact](../../../AGENTS.md#before-you-change-code-every-role): the API and Worker read the same setting the same way, because each reads the objects the other writes. The interface specification is `ObjectStorageConfig` in [`src/object-storage-config.rules.ts`](src/object-storage-config.rules.ts).

- **OBJ-1** `readObjectStorageConfig(env)` returns the bucket and region from `OBJECT_STORAGE_BUCKET` and `OBJECT_STORAGE_REGION`, the endpoint from `OBJECT_STORAGE_ENDPOINT` when set, the key prefix from `OBJECT_STORAGE_PREFIX` when set, and path-style addressing when `OBJECT_STORAGE_FORCE_PATH_STYLE` is `true` (off when unset or `false`).
- **OBJ-2** If the bucket or region is unset or empty, the endpoint is not an `http:` or `https:` URL, or the path-style setting is neither `true` nor `false`, the call throws an error that names the setting but not its value, and returns nothing.
- **OBJ-3** `createObjectStorage(config)` returns object storage for the configured bucket and prefix, over a new S3 SDK client for the configured region, endpoint and addressing style.
- **OBJ-35** Creating a storage with `createObjectStorage` sends no request.
- **OBJ-36** The client takes its credentials from the SDK's default provider chain; the setting carries none.
- **OBJ-4** The client that `createObjectStorage` builds makes one attempt per call.
  A failure returns to the caller, which decides whether to retry ([retries](../../../docs/system/durability-and-recovery.md#required-behavior)).
- **OBJ-6** If the bucket is not a valid S3 bucket name (3 to 63 lowercase letters, digits, `.` and `-`, starting and ending with a letter or digit), or the prefix is not a valid key (OBJ-7), `createObjectStorage` throws `TypeError`.
- **OBJ-32** The storage that `createObjectStorage` returns has `destroy()`, which closes its client's open connections.

### Keys

Constrained by [keys are opaque, server-generated and prefixed by capability](../../../.agents/rules/stack-server.md#object-storage) and by Amazon S3's [object key naming guidelines](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-keys.html).

- **OBJ-7** A valid key is one or more segments joined by `/`.
  Each segment consists of one or more S3 safe characters (letters, digits, `!`, `-`, `_`, `.`, `*`, `'`, `(` and `)`) and is neither `.` nor `..`.
- **OBJ-8** Where a prefix is configured, the object for key `k` is stored as `<prefix>/k`; otherwise as `k`.
- **OBJ-37** Storages with different prefixes on one bucket never read each other's objects.
- **OBJ-9** If a key is not valid, or the stored key exceeds 1024 UTF-8 bytes (the S3 limit), the call fails with `invalid-key` and sends no request.

### Write once

Constrained by write-once objects in the [stack rule](../../../.agents/rules/stack-server.md#object-storage). Temporal Payloads accepts an object that already exists under its content-addressed key (TP-30).

- **OBJ-10** When no object exists under the key, `putIfAbsent(key, bytes, contentType)` stores exactly those bytes with that content type and returns `written`.
- **OBJ-11** When an object already exists under the key, the call returns `already-exists` and the stored object is unchanged.
  `already-exists` says neither who wrote the object nor whether its bytes equal the caller's.
- **OBJ-12** Of concurrent `putIfAbsent` calls on one key, at most one returns `written`, and the stored bytes are that call's.
- **OBJ-13** If the store refuses the request, cannot be reached or fails in any other way, or the call is aborted after its request was sent, the call fails with `unavailable`.
  The object may have been stored: the caller settles that by reading the key, never by assuming either outcome ([unknown outcomes](../../../docs/system/durability-and-recovery.md#invariants)).
- **OBJ-14** If the bytes exceed the object ceiling, the call fails with `too-large` and sends no request.
- **OBJ-15** If the bytes are not a `Uint8Array` or the content type is empty, the call throws `TypeError` and sends no request.

### Bounded read

Constrained by [no unbounded reads](../../../docs/system/performance-and-capacity.md#required-behavior). Temporal Payloads reads each object with its referenced size as the limit and treats `missing` as permanent (TP-11, TP-12).

- **OBJ-16** When the object is at most `maxBytes` long, `get(key, maxBytes)` returns exactly its bytes.
- **OBJ-17** If the object is longer than `maxBytes`, the call fails with `too-large` and stops reading.
  When the store declares the length before the body, no body is read.
- **OBJ-18** Only the store's answer that the key does not exist in the bucket fails with `missing`.
- **OBJ-39** A missing bucket, a refusal, a failure while reading the body and every other failure of a read fail with `unavailable`, so a passing fault is never reported as permanent absence.
- **OBJ-19** If the store's answer is inconsistent (an invalid declared length, a body shorter or longer than declared, or a body that is not bytes), the call fails with `unavailable` and returns no bytes.
- **OBJ-20** If `maxBytes` is not an integer from 1 to the object ceiling, the call throws `RangeError` and sends no request.

### Delete

Consumer: Model Execution's disposal of an image job's stored image (MEX-160).

- **OBJ-34** `delete(key)` removes the object under the key.
- **OBJ-40** Deleting a key with no object also succeeds, so a repeated delete is safe.
- **OBJ-41** If the store fails a delete in any way, the call fails with `unavailable`.

### Cancellation and deadline

Constrained by [bounded work](../../../docs/system/performance-and-capacity.md#required-behavior).

- **OBJ-21** If the optional `AbortSignal` of a call is already aborted, the call fails with `unavailable` and sends nothing.
- **OBJ-22** If the signal aborts while the request or body is in progress, the request and body are abandoned and the call fails with `unavailable`.
- **OBJ-23** A call still in progress when the call deadline passes is aborted and fails with `unavailable`.
- **OBJ-24** A call returns or throws only after the request and body it started have settled; nothing it started continues afterwards.

### Failures

Constrained by [no credentials or private content in errors](../../../docs/system/privacy-and-data-lifecycle.md#invariants).

- **OBJ-25** A storage failure is an `ObjectStorageError` whose `code` is `missing`, `unavailable`, `too-large` or `invalid-key` and whose message is the code.
- **OBJ-42** An `ObjectStorageError` carries none of the object's bytes.
- **OBJ-43** The underlying error of a storage failure, if any, is the `cause` of its `ObjectStorageError`.

### Measurement

Constrained by [useful diagnostic coverage](../../../docs/system/observability-and-operability.md#required-behavior) and [bounded vocabularies](../../../docs/system/observability-and-operability.md#invariants). Admitted in development by OBG-40 of the [development Grafana group](../../../infra/platform/observability/dev/REQUIREMENTS.md).

- **OBJ-45** Each call that sent a request records the seconds until it ended in the histogram `offscreen.object_storage.operation.duration`, in buckets from 5 ms to 30 s.
- **OBJ-46** Its only attributes are `offscreen.object_storage.operation` (`put`, `get` or `delete`) and `offscreen.object_storage.outcome`: never a key, a bucket or an identity.
- **OBJ-47** The outcome is `completed` when the call returned, `cancelled` when it failed after the caller's signal aborted, and otherwise the code it failed with.
  `already-exists` is a completed put, and a call ended by its deadline is `unavailable`.

### Test double

Consumers: the tests of Temporal Payloads, including the expiry of a referenced object (TP-33), and of Model Execution's image jobs. Exported from `./testing`.

- **OBJ-26** `new MemoryObjectStorage()` keeps objects in memory and meets OBJ-7, OBJ-9 to OBJ-11, OBJ-14 to OBJ-17, OBJ-20, OBJ-21, OBJ-34, OBJ-40 and OBJ-41.
- **OBJ-27** After `delete(key)`, a `get` of the key fails with `missing`, so a test can expire an object.

### Public surface

The entries of the package's export map are the contract consumers import.

- **OBJ-33** `@offscreen/object-storage` exports at runtime exactly `createObjectStorage`, `maximumObjectBytes`, `ObjectStorageError` and `readObjectStorageConfig`, and the types `ObjectStorage`, `ObjectStorageConfig`, `ObjectStorageErrorCode` and `PutIfAbsentResult`.
- **OBJ-44** `@offscreen/object-storage/testing` exports exactly `MemoryObjectStorage`.
  The package has no other export.

## Services

None: the package only connects to an S3-compatible bucket with a client, its in-memory double and the rules both share; it has no operation of several steps.

## Files

| Folder     | Holds                                        | May import from |
| ---------- | -------------------------------------------- | --------------- |
| `./`       | Object storage over one S3-compatible bucket | none            |
| `testing/` | The in-memory double, the `./testing` export | `./`            |

| File                                      | Its job                                                                                                                                                     | Must not hold                                                                                  |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `index.ts`                                | The package's public names (OBJ-33)                                                                                                                         | The test double: `testing/index.ts`                                                            |
| `object-storage.types.ts`                 | The `ObjectStorage` port, `PutIfAbsentResult`, the owned storage a host destroys and the object ceiling (OBJ-30)                                            | Checking an input: `object-storage.rules.ts`                                                   |
| `object-storage.errors.ts`                | `ObjectStorageError` and its codes (OBJ-25)                                                                                                                 | Which failure gets which code: the client that sees it                                         |
| `object-storage.rules.ts`                 | The rules both storages share: names, stored key, inputs, declared length and an unreadable body's error (OBJ-6 to OBJ-9, OBJ-14 to OBJ-20, OBJ-37, OBJ-39) | Anything of the S3 SDK: `s3-error.rules.ts`                                                    |
| `object-storage-config.rules.ts`          | `ObjectStorageConfig` and `readObjectStorageConfig` (OBJ-1, OBJ-2)                                                                                          | Building the client: `object-storage.module.ts`                                                |
| `object-storage.module.ts`                | `createObjectStorage`: the SDK client with one attempt per call, and the storage over it (OBJ-3, OBJ-4)                                                     | A storage operation: `s3-object-storage.client.ts`                                             |
| `s3-object-storage.client.ts`             | `S3ObjectStorage`: conditional create, bounded read, delete and destroy on one bucket (OBJ-10 to OBJ-13, OBJ-18, OBJ-28, OBJ-32, OBJ-34, OBJ-39 to OBJ-41)  | Reading a body: `object-body.state.ts`; the deadline and measurement: `storage-call.client.ts` |
| `storage-call.client.ts`                  | `StorageCalls`: runs one call's request under its deadline, turns a failure into the caller's and measures it (OBJ-21 to OBJ-23, OBJ-39, OBJ-45 to OBJ-47)  | An S3 command: `s3-object-storage.client.ts`                                                   |
| `object-body.state.ts`                    | One response body being read into one destination, settled before it returns (OBJ-16, OBJ-17, OBJ-19, OBJ-22, OBJ-24, OBJ-31)                               | Sending a request: `s3-object-storage.client.ts`                                               |
| `call-deadline.state.ts`                  | One call's deadline joined with the caller's signal (OBJ-21 to OBJ-23)                                                                                      | What an abort means to a caller: `storage-call.client.ts`                                      |
| `s3-error.rules.ts`                       | What an S3 failure says: its status, and whether the key does not exist                                                                                     | The codes callers get: `s3-object-storage.client.ts`                                           |
| `testing/index.ts`                        | The `./testing` export                                                                                                                                      | Behavior: the file beside it                                                                   |
| `testing/memory-object-storage.client.ts` | `MemoryObjectStorage`, the contract in memory (OBJ-26, OBJ-27)                                                                                              | Anything a production host needs                                                               |

## Owned data

None: an object belongs to the calling capability, which chooses its key and lifetime; the package holds no data of its own.

## Invariants

- **OBJ-28** The storage that `createObjectStorage` returns sends only object creation, read and delete requests, so it never overwrites or lists objects.
- **OBJ-29** The package holds no module-level state: each storage belongs to the code that created it, and concurrent calls share nothing but their storage's settings. (inspection)

## Bounds

- **OBJ-30** **Limit:** an object is at most the object ceiling, `maximumObjectBytes` (32 MiB), on write and on read.
  Temporal Payloads relies on the value (TP-14, TP-22).
- **OBJ-31** **Limit:** a read holds at most `maxBytes` of the object's body in memory.
- **Policy:** the call deadline: `requestDeadlineMs` in [`src/call-deadline.state.ts`](src/call-deadline.state.ts).

## Best effort

None: every call ends with its result or a failure, and no work is started that could be lost unnoticed.

## Concerns

| Concern                   | Answer                                                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------- |
| Authorization             | None: a caller has the rights of the process's storage credentials; the store enforces them. |
| Untrusted input           | OBJ-2, OBJ-6, OBJ-9, OBJ-14, OBJ-15, OBJ-19, OBJ-20                                          |
| Secrets and personal data | OBJ-2, OBJ-36, OBJ-42                                                                        |
| Concurrent calls          | OBJ-12, OBJ-29                                                                               |
| Repetition and retry      | OBJ-4, OBJ-11, OBJ-40                                                                        |
| A dependency fails        | OBJ-13, OBJ-18, OBJ-39, OBJ-41, OBJ-23                                                       |
| Atomicity                 | OBJ-10, OBJ-12                                                                               |
| Retention and erasure     | None: the calling capability deletes, and bucket rules expire; see Not required.             |
| Telemetry                 | OBJ-45 to OBJ-47. The package logs nothing: the caller records its failure.                  |
| Paid or external calls    | OBJ-4, OBJ-23                                                                                |

## Not required

- Key naming, content addressing, verifying the bytes read, and keeping private data out of keys: the calling capability ([Temporal Payloads](../temporal-payloads/REQUIREMENTS.md#owned-data), [no private data in keys](../../../docs/system/privacy-and-data-lifecycle.md#invariants)).
- Encrypting content: the calling capability. Temporal Payloads encrypts before it stores (TP-15).
- Listing, overwriting or streaming objects, object metadata, and presigned URLs for browser transfer: the capability that first needs one adds it here as a requirements change ([stack rule](../../../.agents/rules/stack-server.md#object-storage)).
- Expiring objects: bucket lifecycle rules of the [object storage platform](../../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md#required-behavior) (OS-8).
- Creating buckets, credentials and their scope, and network isolation: the [object storage platform](../../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md#required-behavior) and the [development object store](../../../infra/development/README.md).
- Telling a refusal apart from an outage: no consumer acts differently on them, so both are `unavailable`.
- Calling `destroy()` when a host stops: the hosts that build the storage ([API](../../../apps/api/REQUIREMENTS.md): API-83, [Worker](../../../apps/worker/REQUIREMENTS.md): WRK-22).

## Open questions

None: every statement has a source and no consumer waits for a decision.
