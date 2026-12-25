# @offscreen/text-versioning

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Storage-free codec for versioned UTF-8 text: full and delta encoding with zstd, chain policy
predicates, digest-verified decoding and a per-process admission limiter. The encoder's
compression parameters and their reasons are commented in
[`src/encoding/compression.rules.ts`](src/encoding/compression.rules.ts). The services and files are listed in
[REQUIREMENTS.md](REQUIREMENTS.md#services).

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

Development: `pnpm test:unit --filter=@offscreen/text-versioning` runs the unit tests
after the package build, including a CommonJS `require()` round trip.

## Store

`@offscreen/text-versioning/store` keeps texts in PostgreSQL under a consumer's scope id (a story,
a collection): `createTextStore()` gives a `TextStoreService` with `prepareText`, `putTexts`,
`isScopeErased`, `findLiveTextsByDigest`, `readTexts` and `eraseScope`. The caller holds its own lock
for the scope; the store takes none. `@offscreen/text-versioning/db` exports the two tables,
`textScope` and `storedText`. Only these two entries import `@offscreen/db` and `drizzle-orm`.

The specification tests need a disposable PostgreSQL (loopback superuser, never a real instance):
`DB_TEST_ADMIN_URL=postgres://postgres:PASSWORD@127.0.0.1:PORT/postgres pnpm test:integration --filter=@offscreen/text-versioning`.
