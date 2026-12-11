# @offscreen/object-storage

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Foundation workspace for **physical byte transport** only: opaque relative object keys, bounded reads, and write-once puts against a private S3-compatible bucket through a caller-owned AWS SDK client. A trusted-directory filesystem adapter exists for tests only.

## Ownership and non-responsibilities

- Owns storing and retrieving raw bytes under caller-chosen keys.
- Does **not** parse documents, assign content hashes, compare canonical equality, enforce tenancy IAM, create buckets, or publish domain stories.
- `putIfAbsent` never intentionally replaces an existing final object; `already-exists` is not proof of byte equality or writer attribution.
- Lexical key validation rejects traversal and obvious bad paths; it does **not** establish confinement against parent-directory symlink races on local disk.

Hard ceiling: **32 MiB** per put and per maximum `get` budget. Callers choose a smaller read ceiling on each `get`.

Infrastructure binding, native qualification, and deployment are owned separately: [Object storage platform](../../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md).

## Public surface

Root export `"."` (`dist/index.js`) is exactly:

| Symbol | Role |
| --- | --- |
| `ObjectStorage` (type) | Port: `putIfAbsent(key, bytes, contentType, signal?)`, `get(key, maxBytes, signal?)` |
| `S3ObjectStorage` / `S3ObjectStorageConfig` | S3-compatible adapter; config is `{ client: S3Client, bucket, prefix? }` |
| `ObjectStorageError` / `ObjectStorageErrorCode` | Typed failures: `missing`, `unavailable`, `too-large`, `invalid-key` |
| `PutIfAbsentResult` | `'written' \| 'already-exists'` |
| `maximumObjectBytes` | 32 MiB constant |

Subpath `"./testing"` (`dist/testing.js`) exports `LocalObjectStorage` only: a trusted temporary-root fixture for tests. It keeps its own `exists` helper, which is not part of the port. It does not model S3 metadata, IAM, crash durability or cancellation of an already-dispatched filesystem operation. No helper functions or SDK aliases are exported.

## Composition

The caller builds the `S3Client` (credentials, endpoint, TLS, region) and owns its lifetime; the adapter never creates, configures or destroys it and reads no ambient environment. Recommended composition is the SDK standard retry mode with `maxAttempts` 3; this is the composer's setting, not forced on a borrowed client. Native handler timeouts and settlement are not established ([known gaps](#known-gaps)). The optional `prefix` is trimmed and stripped of trailing slashes once; the complete stored key must be at most 1024 UTF-8 bytes.

## Source layout

```
src/
  index.ts                 Public re-exports
  object-storage.ts        Port, errors, key and ceiling validation
  s3-object-storage.ts     Conditional PutObject, bounded GetObject
  local-object-storage.ts  Testing fixture: exclusive staged write + bounded file read
  testing.ts               ./testing entry
test/unit/
  bounded-body.test.mjs        Bounded GET assembly and cancellation
  s3-object-storage.test.mjs   Dispatch, keys, outcomes
  proof-matrix.test.mjs        Offline scoped access and concurrent create
  local-object-storage.test.mjs
```

## Write-once and read semantics

| Operation | Mechanism and outcome |
| --- | --- |
| S3 put | Only `PutObject` with `IfNoneMatch: '*'`. Success is `written`; HTTP 412 is `already-exists`; 409, denial, abort, timeout or any other failure is `unavailable`. A lost acknowledgement is not proof the object was not committed: the caller reads the stable key to reconcile. |
| S3 get | Only `GetObject`. An explicit `NoSuchKey` with HTTP 404 is `missing`; a missing bucket, generic 404, denial, body failure or anything ambiguous is `unavailable`. |
| Local put | `O_EXCL` staged file, fsync, hard link to the final name, unlink the stage; `EEXIST` is `already-exists`. |

Reads allocate one zero-initialized destination (the declared `ContentLength`, or the caller cap when absent), copy each chunk of a native Node `Readable` immediately, and return exact-size bytes. No chunk list is retained and the SDK whole-body helpers are not used. A valid length above the cap fails before the body is read; overflow, short bodies, invalid lengths and body errors fail with the body destroyed and settled. Each call has a 30 second abort deadline combined with the caller signal; it is an abort, not a wall-clock completion promise.

## Error codes

| Code | Typical meaning |
| --- | --- |
| `missing` | Object confirmed absent |
| `invalid-key` | Rejected before I/O |
| `too-large` | Put or read exceeds ceiling |
| `unavailable` | I/O, permission, abort, ambiguous or provider errors |

Malformed programmer input (non-byte body, empty content type, invalid constructor arguments) throws `TypeError`.

## Consumers

- **Text Versioning** — `storage/origin.ts` binds private `ObjectStorage` implementations; the offline portability suite copies known physical keys into fresh `LocalObjectStorage` roots (`packages/foundation/text-versioning/test/integration/portability.test.mjs`).

## Tests

Provider-free `test/unit/*.test.mjs` files against compiled `dist/` with actual SDK command objects, an injected `send`, native Node `Readable` bodies and disposable `mkdtemp` directories.

```bash
pnpm --filter @offscreen/object-storage typecheck
pnpm exec turbo run test --filter=@offscreen/object-storage
```

(`test` runs `tsc` then `node --test test/unit/*.test.mjs`.)

## Trust boundary (testing fixture)

The configured `root` directory is trusted: operators must not point production roots at attacker-writable trees. Parent-directory symlinks are outside lexical key validation scope.

## Known gaps

- Tests are provider-free. Behavior against a real S3-compatible service is not established: conditional races and the acknowledged winner, missing versus denied versus unavailable, unknown-write reconciliation, abort and settlement, checksum interoperability, IAM and credential boundaries, and retry and backoff settlement.
- Infrastructure binding (explicit bucket bootstrap with auto-create disabled, internal endpoint isolation) is owned by the [object storage platform](../../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md).
