# Text versioning

**Status:** DOC-D01-01 exact-text v2 constructed 2026-12-04 and offline-tested (`pnpm --filter @offscreen/text-versioning test`: 150 unit and integration cases against the in-memory fixture and `LocalObjectStorage`). **Native object-storage qualification (DOC-H02), funded paths and application adoption are NOT RUN.** The retired v1 Markdown/JSON package qualification is historical and is not v2 proof ([historical README](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/packages/foundation/document-versioning/README.md)).

**Owns:** the [contract](CONTRACT.md#selected-exact-text-v2-evolution) for server-only `@offscreen/text-versioning`: immutable exact UTF-8 text revisions addressed by `{format:'text-v2', textId, generation, revisionId}` with a whole-record SHA-256, ODV1 zlib snapshots and single-hop COPY/ADD deltas, bounded origin reads, conditional writes with readback of the actual winner, and four-slot admission. Public API: `new TextVersioning(store)` with `create(textId, text)`, `revise(parent, text)` and `read(ref)`, plus `TextVersioningError` (`invalid-input`, `too-large`, `missing`, `corrupt`, `identity-conflict`, `busy`, `unavailable`, `internal`). It owns no head, branch, authorization, Library membership, publication, cache, service or SQL table; callers own those and Markdown/JSON meaning.

Text is limited to 524288 UTF-8 bytes; lone surrogates are refused and a BOM is preserved exactly. A text ID is an opaque lowercase UUID v4 or v5-shaped string. Keys are `text-versioning/v2/<textId>/genesis.bin` and `text-versioning/v2/<textId>/revisions/<revisionId>.bin` on an injected private `@offscreen/object-storage` (`putIfAbsent` and bounded `get` only). Old `document-versioning/v1/` objects are not read, migrated or deleted.

## Source layout

```text
src/
  index.ts             Public exports only
  text-versioning.ts   TextVersioning service: admission, create, revise, read
  model.ts             Types, error codes, limits
  revision.ts          Ref capture, text capture, logical record encode/decode
  encoding/            adaptive.ts (snapshot vs delta), delta.ts (COPY/ADD), physical.ts (ODV1 zlib)
  storage/             origin.ts (keys, bounded get/put), revision-reader.ts (verified read)
test/{unit,integration,fixtures}/
```

## Tests

`pnpm test` builds and runs `test/unit` and `test/integration` (child-process portability through `LocalObjectStorage` from `@offscreen/object-storage/testing`). The history proof (`test/unit/history.test.mjs`) prints savings, CPU, event-loop and RSS measurements without asserting measured values.

## Deferred obligations

- DOC-H02: native conditional race, missing/unavailable and recovery proof on a real S3-compatible store is NOT RUN.
- Library/content-packages adoption owns legacy v5-shaped SHA-256 IDs staying opaque and unchanged, and BOM-preserving or labeled-normalized ingress.
- Retention, erasure and reachability of shared full anchors need an explicit decision with Library/OBJ; there is no GC.
- Production scale/HA, deletion and application wiring are not claimed.
