# @offscreen/object-storage

Foundation workspace for **physical byte transport** only: opaque relative object keys, bounded reads, and write-once puts against either a trusted local directory or a private S3-compatible bucket.

## Accepted renewal target

Owner ratified OBJ-D01 on 2026-12-04 at [the exact defended E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/0f989a3ab5a5e861e7b9f643cb0cc8028d6a0bfc/work/designs/open/object-storage/E1.md) after [independent pass 02](../../../work/designs/open/object-storage/committee/pass-02.md). The target below is **not yet implemented or qualified**; the subsequent existing API/layout sections describe current source until construction reconciles them.

- Keep `@aws-sdk/client-s3@3.922.0`, the existing package and private S3-compatible provider direction. The runtime port is `putIfAbsent(key, bytes, contentType, signal?)` and `get(key, maxBytes, signal?)`, with `ObjectStorageError`, result type and hard 32 MiB ceiling. Curate the runtime export; `LocalObjectStorage` lives only at `./testing` after coordinated caller cutover. No new runtime dependency.
- Require a caller-owned `S3Client`, bucket and optional fixed prefix. Composition selects standard retry mode, maxAttempts 3, explicit isolated local credentials or native hosted workload identity, and drains before destroying its client. Adapter never creates buckets or destroys a borrowed client. Preserve historical effective prefix (trim and trailing slash handling) and validate complete stored key <=1024 UTF-8 bytes. No implicit fallback, user-selected endpoint, or namespace rewrite.
- Conditional PUT uses native `IfNoneMatch: '*'` only. `written` acknowledges conditional acceptance; 412 is `already-exists`, not equality or writer attribution. 409, unknown write, timeout or denial is `unavailable`; only confirmed absent key is `missing` on GET. Missing bucket/ambiguous 404/body failure never maps to missing. Caller verifies stable-key logical content after uncertainty. Abort is not proof of no remote commit.
- Direct GET assembly: validate caller cap and supplied nonnegative safe integer ContentLength, allocate exactly known length or caller cap if absent, copy each byte chunk immediately into an owned zero-initialized destination, check cap before declared-length overflow, require clean exact EOF and no cancellation. Return exact-sized backing bytes; unknown short results use one final exact-size copy. No retained chunk collection; assembly <= cap, transient short copy <= 2 x cap, excluding SDK/current input/runtime overhead and aggregate caller retention. Use native Node Readable, not arbitrary coercion. Thirty seconds is an abort deadline starting before dispatch, not a wall-clock settlement promise; combine signals, precheck abort, destroy rejected/stalled body, recheck across header/listener race, await actual owned local settlement and detach listeners/clear timer. Never detach an outstanding promise.
- Testing filesystem fixture preserves trusted temporary-root portability only, not S3 metadata, IAM, durability or already-dispatched filesystem cancellation equivalence. Preserve the existing DOC v1 portability test by changing both parent and child resolution with the declared testing export in OBJ's integrated source predecessor. DOC then branches from that result; DOC-H01 resolved for source replacement only, physical custody untouched; DOC-H02 remains native qualification-gated.
- Native qualification must demonstrate real conditional races and exact acknowledged winner, missing vs denied vs unavailable, unknown-write reconciliation, abort/settlement, checksum interoperability and privacy-safe logging, independent credential boundaries and retained bytes. No silent checksum disable, raw SDK causes, keys, payload or signatures in logs. G01 exact caller census and source packet readiness; G02 separately owned optional infrastructure realization (including explicit bootstrap with auto-create disabled and internal endpoint isolation); G03 actual native proof; G04 legacy retirement/future features excluded. No app wiring, media multipart/presigning, production fallback, resource mutation or legacy deletion through this approval.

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
  unit/
    local-object-storage.test.mjs
    bounded-body.test.mjs
    s3-object-storage.test.mjs
    proof-matrix.test.mjs
  fixtures/
    proof-matrix.mjs           Injected scoped-access proof (verification only)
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

- **Document Versioning** — `storage/origin.ts` binds private `ObjectStorage` implementations; the offline portability suite copies known physical keys into fresh `LocalObjectStorage` roots (`packages/foundation/document-versioning/test/integration/portability.test.mjs`).

## Tests

Ten scenarios across four `test/unit/*.test.mjs` files; proof helper under `test/fixtures/`. Tests import compiled production exports from `dist/`.

```bash
pnpm --filter @offscreen/object-storage typecheck
pnpm --filter @offscreen/object-storage test
```

(`test` script runs `tsc` then `node --test test/unit/*.test.mjs`.)

Injected SDK clients and disposable `mkdtemp` directories only — **not** live S3, IAM qualification, or native platform install proof. Historical archive paths under `packages/object-storage/` are revision-bound evidence, not current navigation.

## Trust boundary (local)

The configured `root` directory is trusted: operators must not point production roots at attacker-writable trees. Parent-directory symlinks are outside lexical key validation scope.
