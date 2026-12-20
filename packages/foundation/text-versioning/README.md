# @offscreen/text-versioning

Requirements: [CONTRACT.md](CONTRACT.md).

Storage-free codec for versioned UTF-8 text: full and delta encoding with zstd, chain policy
predicates, digest-verified decoding and a per-process admission limiter. The encoder's
compression parameters and their reasons are commented in [`src/index.ts`](src/index.ts).

```ts
import {
  digestOf,
  encodeFull,
  encodeDelta,
  decodeChain,
} from '@offscreen/text-versioning';

const root = await encodeFull(v1);
const delta = await encodeDelta(v2, v1);
const text = await decodeChain([root, delta], digestOf(v2));
```

To read stored content without this package, write the payload to a file and use the reference
tool: `zstd -d --long=27 frame.zst` for `zstd`, and `zstd -d --long=27 --patch-from=base.txt frame.zst`
for `zstd-delta`.

Development: `pnpm exec turbo run test --filter=@offscreen/text-versioning` runs the unit tests
after the package build, including a CommonJS `require()` round trip.

## Store

`@offscreen/text-versioning/store` keeps texts in PostgreSQL under a consumer's scope id (a story,
a collection) with six operations: `prepareText`, `putTexts`, `scopeErased`, `liveTextsByDigest`,
`readTexts` and `eraseScope`. The caller holds its own lock for the scope; the store takes none.
`@offscreen/text-versioning/db` exports the two tables, `textScope` and `storedText`. Only these two
entries import `@offscreen/db` and `drizzle-orm`; the root entry stays the codec alone.

| File                   | Holds                                                               |
| ---------------------- | ------------------------------------------------------------------- |
| `src/store/tables.ts`  | the tables (the `./db` entry)                                       |
| `src/store/prepare.ts` | `prepareText`, outside any transaction                              |
| `src/store/write.ts`   | `putTexts`: base admission, erased-scope tombstones                 |
| `src/store/read.ts`    | `readTexts`: one recursive statement, root-first decode with a memo |
| `src/store/scope.ts`   | `scopeErased`, `eraseScope`, `liveTextsByDigest`                    |
| `src/store/drizzle.ts` | narrows the `@offscreen/db` client to this package's Drizzle types  |
| `src/store/index.ts`   | the `./store` entry                                                 |

The specification tests need a disposable PostgreSQL (loopback superuser, never a real instance):
`DB_TEST_ADMIN_URL=postgres://postgres:PASSWORD@127.0.0.1:PORT/postgres pnpm --filter @offscreen/text-versioning test:integration`.
