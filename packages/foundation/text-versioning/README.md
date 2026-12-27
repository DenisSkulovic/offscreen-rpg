# @offscreen/text-versioning

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Versioned UTF-8 text: a storage-free codec (full and delta encoding with zstd, chain policy
predicates, digest-verified decoding, a per-process admission limiter) and a store that keeps the
frames in PostgreSQL under a consumer's scope id.

## Using it

```ts
import {
  calculateDigest,
  createTextEncoding,
} from '@offscreen/text-versioning';

const encoding = createTextEncoding();
const root = await encoding.encodeFull(v1);
const delta = await encoding.encodeDelta(v2, v1);
const text = await encoding.decodeChain([root, delta], calculateDigest(v2));
```

To read stored content without this package, write the payload to a file and use the reference
tool: `zstd -d --long=27 frame.zst` for `zstd`, and `zstd -d --long=27 --patch-from=base.txt frame.zst`
for `zstd-delta`.

`createTextStore()` from `@offscreen/text-versioning/store` gives a `TextStoreService` with
`prepareText`, `putTexts`, `putText`, `isScopeErased`, `findLiveTextsByDigest`, `readTexts`, `readText`
and `eraseScope`.
Call `prepareText` before taking the scope's lock. A consumer that learns the delta base only under
its lock (Document Collections, after its version check) calls it there.
`@offscreen/text-versioning/db` exports the two tables, `textScope` and `storedText`.

## Development

`pnpm test:unit --filter=@offscreen/text-versioning` runs the unit tests after the package build.
The integration tests need a disposable PostgreSQL (loopback superuser, never a real instance):
`eval "$(scripts/test-services.sh start)"`, then
`pnpm test:integration --filter=@offscreen/text-versioning`.
`test/qualification/codec.mts` is an opt-in codec capacity run; its header says how to run it.
The encoder's compression parameters and their reasons are commented in
[`src/encoding/compression.rules.ts`](src/encoding/compression.rules.ts).

## Known gaps

- Erasing one text while the others of its scope stay is not built (TV-82, TV-83, TV-85 to TV-87).
- A write can be refused by a full codec when its delta is not kept (TV-62).
- TV-53 (shared Drizzle declarations) is held by the type check of the consumers, not by a test.
