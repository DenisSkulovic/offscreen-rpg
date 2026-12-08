# @offscreen/object-storage

Foundation workspace for **physical byte transport** only: opaque relative object keys, bounded reads, and write-once puts against a private S3-compatible bucket through a caller-owned AWS SDK client. A trusted-directory filesystem adapter exists for tests only.

## Accepted renewal target

Owner ratified OBJ-D01 on 2026-12-04 at [the exact defended E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/0f989a3ab5a5e861e7b9f643cb0cc8028d6a0bfc/work/designs/open/object-storage/E1.md) after [independent pass 02](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/object-storage/committee/pass-02.md). **Source status:** the target below is implemented as source by OBJ-D01-01 and proven with provider-free unit tests; native S3 qualification, infrastructure (G02), actual provider proof (G03, DOC-H02) and legacy retirement (G04) are **not run**. Source acceptance does not certify native activation.

- Keep `@aws-sdk/client-s3@3.922.0`, the existing package and private S3-compatible provider direction. The runtime port is `putIfAbsent(key, bytes, contentType, signal?)` and `get(key, maxBytes, signal?)`, with `ObjectStorageError`, result type and hard 32 MiB ceiling. Curate the runtime export; `LocalObjectStorage` lives only at `./testing` after coordinated caller cutover. No new runtime dependency.
- Require a caller-owned `S3Client`, bucket and optional fixed prefix. Composition selects standard retry mode, maxAttempts 3, explicit isolated local credentials or native hosted workload identity, and drains before destroying its client. Adapter never creates buckets or destroys a borrowed client. Preserve historical effective prefix (trim and trailing slash handling) and validate complete stored key <=1024 UTF-8 bytes. No implicit fallback, user-selected endpoint, or namespace rewrite.
- Conditional PUT uses native `IfNoneMatch: '*'` only. `written` acknowledges conditional acceptance; 412 is `already-exists`, not equality or writer attribution. 409, unknown write, timeout or denial is `unavailable`; only confirmed absent key is `missing` on GET. Missing bucket/ambiguous 404/body failure never maps to missing. Caller verifies stable-key logical content after uncertainty. Abort is not proof of no remote commit.
- Direct GET assembly: validate caller cap and supplied nonnegative safe integer ContentLength, allocate exactly known length or caller cap if absent, copy each byte chunk immediately into an owned zero-initialized destination, check cap before declared-length overflow, require clean exact EOF and no cancellation. Return exact-sized backing bytes; unknown short results use one final exact-size copy. No retained chunk collection; assembly <= cap, transient short copy <= 2 x cap, excluding SDK/current input/runtime overhead and aggregate caller retention. Use native Node Readable, not arbitrary coercion. Thirty seconds is an abort deadline starting before dispatch, not a wall-clock settlement promise; combine signals, precheck abort, destroy rejected/stalled body, recheck across header/listener race, await actual owned local settlement and detach listeners/clear timer. Never detach an outstanding promise.
- Testing filesystem fixture preserves trusted temporary-root portability only, not S3 metadata, IAM, durability or already-dispatched filesystem cancellation equivalence. Preserve the existing DOC v1 portability test by changing both parent and child resolution with the declared testing export in OBJ's integrated source predecessor. DOC then branches from that result; DOC-H01 resolved for source replacement only, physical custody untouched; DOC-H02 remains native qualification-gated.
- Native qualification must demonstrate real conditional races and exact acknowledged winner, missing vs denied vs unavailable, unknown-write reconciliation, abort/settlement, checksum interoperability and privacy-safe logging, independent credential boundaries and retained bytes. No silent checksum disable, raw SDK causes, keys, payload or signatures in logs. G01 exact caller census and source packet readiness; G02 separately owned optional infrastructure realization (including explicit bootstrap with auto-create disabled and internal endpoint isolation); G03 actual native proof; G04 legacy retirement/future features excluded. No app wiring, media multipart/presigning, production fallback, resource mutation or legacy deletion through this approval.

## Ownership and non-responsibilities

- Owns storing and retrieving raw bytes under caller-chosen keys.
- Does **not** parse documents, assign content hashes, compare canonical equality, enforce tenancy IAM, create buckets, or publish domain stories.
- `putIfAbsent` never intentionally replaces an existing final object; `already-exists` is not proof of byte equality or writer attribution.
- Lexical key validation rejects traversal and obvious bad paths; it does **not** establish confinement against parent-directory symlink races on local disk.

Hard ceiling: **32 MiB** per put and per maximum `get` budget. Callers choose a smaller read ceiling on each `get`.

Infrastructure binding, native qualification, and deployment are owned separately: [Object storage infrastructure](../../../docs/technical/platform/object-storage-infrastructure.md).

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

The caller builds the `S3Client` (credentials, endpoint, TLS, region) and owns its lifetime; the adapter never creates, configures or destroys it and reads no ambient environment. Recommended composition is the SDK standard retry mode with `maxAttempts` 3; this is the composer's setting, not forced on a borrowed client. Native handler timeouts and settlement are qualified in G03. The optional `prefix` is trimmed and stripped of trailing slashes once; the complete stored key must be at most 1024 UTF-8 bytes.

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

## Consumers (surviving)

- **Text Versioning** — `storage/origin.ts` binds private `ObjectStorage` implementations; the offline portability suite copies known physical keys into fresh `LocalObjectStorage` roots (`packages/foundation/text-versioning/test/integration/portability.test.mjs`).

## Tests

Provider-free `test/unit/*.test.mjs` files against compiled `dist/` with actual SDK command objects, an injected `send`, native Node `Readable` bodies and disposable `mkdtemp` directories.

```bash
pnpm --filter @offscreen/object-storage typecheck
pnpm exec turbo run test --filter=@offscreen/object-storage
```

(`test` runs `tsc` then `node --test test/unit/*.test.mjs`.) Native S3, IAM, retry/backoff settlement and DOC-H02 proof are **NOT RUN**. Historical archive paths under `packages/object-storage/` are revision-bound evidence, not current navigation.

## Trust boundary (testing fixture)

The configured `root` directory is trusted: operators must not point production roots at attacker-writable trees. Parent-directory symlinks are outside lexical key validation scope.
