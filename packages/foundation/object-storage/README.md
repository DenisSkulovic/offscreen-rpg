# @offscreen/object-storage

Foundation workspace for **physical byte transport** only: opaque relative object keys, bounded reads, and write-once puts against either a trusted local directory or a private S3-compatible bucket.

## Ownership and non-responsibilities

- Owns storing and retrieving raw bytes under caller-chosen keys.
- Does **not** parse documents, assign content hashes, compare canonical equality, enforce tenancy IAM, or publish domain stories.
- `putIfAbsent` never intentionally replaces an existing final object; `already-exists` is not proof of byte equality.
- `exists` is presence only, not proof of read authorization or successful bounded read.
- Lexical key validation rejects traversal and obvious bad paths; it does **not** establish confinement against parent-directory symlink races on local disk.

Hard ceiling: **32 MiB** per put and per maximum `get` budget. Callers choose a smaller read ceiling on each `get`.

Infrastructure binding, native qualification, and deployment are owned separately: [Object storage infrastructure](../../../docs/technical/platform/object-storage-infrastructure.md).

## Public surface

| Symbol | Role |
| --- | --- |
| `ObjectStorage` | Port: `putIfAbsent`, `get`, `exists` |
| `LocalObjectStorage` | Local root adapter |
| `S3ObjectStorage` | S3-compatible adapter (`requireBucket`, `ensureBucket` helpers) |
| `ObjectStorageError` / `ObjectStorageErrorCode` | Typed failures |
| `PutIfAbsentResult` | `'written' \| 'already-exists'` |
| `maximumObjectBytes` | 32 MiB constant |
| `assertObjectKey` | Shared key validation |
| `readBoundedBody` | Bounded consumption for SDK/stream bodies |

Package export: `"."` → `dist/index.js` (single entry).

## Source layout

```
src/
  index.ts                 Public re-exports
  object-storage.ts        Port, errors, key validation, bounded body helpers
  local-object-storage.ts  Exclusive staged write + bounded file read
  s3-object-storage.ts     Conditional PutObject, bounded GetObject
test/
  local-object-storage.test.mjs
  bounded-body.test.mjs
  s3-object-storage.test.mjs
  proof-matrix.test.mjs
  support/proof-matrix.mjs   Injected scoped-access proof (verification only)
```

## Write-once semantics

| Backend | Mechanism |
| --- | --- |
| Local | `O_EXCL` staged file → fsync staged contents → hard link to final name → unlink stage; `EEXIST` → `already-exists` |
| S3 | `PutObject` with `IfNoneMatch: '*'`; HTTP **412** → `already-exists`; HTTP **409** → `unavailable` (not silent overwrite) |

`ensureBucket` may create a missing bucket (bootstrap). `requireBucket` is HeadBucket-only at runtime.

## Bounded reads

`readBoundedBody` supports in-memory bytes/strings, Web `ReadableStream`, and async iterables (typical SDK streaming). It avoids `transformToString` / `transformToByteArray` so the whole object is not materialized before the ceiling is checked. Cancellation/`return` runs in `finally` when stopping early; provider-side buffering may still occur.

Local `get` reads in up to 64 KiB chunks with a `(maxBytes + 1)` per-iteration budget so oversize objects fail before returning success.

## Error codes (selected)

| Code | Typical meaning |
| --- | --- |
| `missing` | No object at key |
| `invalid-key` | Rejected before I/O |
| `too-large` | Put or read exceeds ceiling |
| `already-exists` | Put result only (via return value, not thrown) |
| `unavailable` | I/O, permission, empty body, conflicts, or provider errors |

## Consumers (surviving)

- **Documents** — `LocalDocumentStore` / `S3DocumentStore` wrap `LocalObjectStorage` / `S3ObjectStorage` with hash-keyed layout (`packages/foundation/documents/src/local-store.ts`, `s3-store.ts`).
- **Document Versioning** — portability tests copy known keys into fresh `LocalObjectStorage` roots (`packages/foundation/document-versioning/test/portability.test.mjs`).

## Tests

Ten scenarios across four `test/*.test.mjs` files; proof helper under `test/support/`. Tests import compiled production exports from `dist/`.

```bash
pnpm --filter @offscreen/object-storage typecheck
pnpm --filter @offscreen/object-storage test
```

(`test` script runs `tsc` then `node --test test/*.test.mjs`.)

Injected SDK clients and disposable `mkdtemp` directories only — **not** live S3, IAM qualification, or native platform install proof. Historical archive paths under `packages/object-storage/` are revision-bound evidence, not current navigation.

## Trust boundary (local)

The configured `root` directory is trusted: operators must not point production roots at attacker-writable trees. Parent-directory symlinks are outside lexical key validation scope.