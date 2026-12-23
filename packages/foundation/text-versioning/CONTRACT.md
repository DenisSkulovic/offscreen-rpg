# Text Versioning requirements

Component requirements of `@offscreen/text-versioning`, ID prefix `TV`. **Owns:** the frame format of versioned text, exact digest-verified reconstruction, the delta-chain admissibility predicates, the per-process bound on codec work, and the persistence of versioned text: scoped stored texts, their frames and delta relationships, bounded reconstruction, their integrity states and whole-scope erasure. **Does not own:** what a stored text means, who may read it, which earlier text a consumer reuses or uses as a delta base, how a consumer serializes its writers, or when erasure may happen ([Document Collections](../../platform/document-collections/REQUIREMENTS.md), [Story Play](../../domain/story-play/REQUIREMENTS.md)); connections and transactions ([`@offscreen/db`](../db/REQUIREMENTS.md)). Usage and development notes are in the [README](README.md).

## Purpose

A codec and a store for versioned UTF-8 text. The codec, the root entry, is storage-free: it encodes a text as a self-describing frame, optionally as a delta against a base text, and rebuilds the exact text from a chain of frames. The store, the `./store` and `./db` entries, keeps those frames in PostgreSQL inside its consumers' transactions, so that [Document Collections](../../platform/document-collections/REQUIREMENTS.md) and [Story Play](../../domain/story-play/REQUIREMENTS.md) share one implementation of stored text ([design](https://github.com/DenisSkulovic/offscreen-rpg/blob/ec3f474089452d50f87eb65d5253837ffdcf5c98/work/archive/2026-12/text-versioning/2026-12-20--text-persistence/PROPOSAL.md)).

## Required behavior

**Frames.** The frame format is persisted by the consumers. Its interface specification is the `Frame` and `ContentEncoding` types in [`src/encoding/frame.types.ts`](src/encoding/frame.types.ts).

- **TV-1** A frame names its encoding: `raw`, `zstd` or `zstd-delta`.
- **TV-2** A `raw` payload is the text's UTF-8 bytes and may be empty (the empty text). A `zstd` payload is a zstd frame of those bytes. A `zstd-delta` payload is a zstd frame of those bytes with the base text's UTF-8 bytes as dictionary. A compressed payload is never empty.
- **TV-3** Every compressed payload is a single standard zstd frame ([RFC 8878](https://www.rfc-editor.org/rfc/rfc8878)) with no wrapper, so stored content stays readable without this package: any conforming decoder reads a `zstd` payload alone and a `zstd-delta` payload with the base text's UTF-8 bytes as a raw-content dictionary.

**Text validity and digest.**

- **TV-4** `calculateDigest(text)` is the lowercase hexadecimal SHA-256 of the text's UTF-8 bytes. Consumers persist it.
- **TV-5** If a text or base text is not well-formed Unicode or exceeds the [text limit](#bounds), `calculateDigest` throws, and `TextEncodingService`'s `encodeFull`, `encodeDelta` and `decodeFrom` reject with, `RangeError` and produce nothing.

**Encoding.**

- **TV-6** `encodeFull(text)` returns one frame that decodes alone to exactly the text. When compression does not make the text smaller, the frame is `raw`.
- **TV-7** `encodeDelta(text, baseText)` returns one `zstd-delta` frame that decodes to exactly the text given exactly the base text.

**Decoding.**

- **TV-8** `decodeChain(framesRootFirst, expectedDigest)` decodes the frames in order, each delta against the text decoded before it, and returns the text only when its digest equals `expectedDigest`.
- **TV-9** `decodeFrom(baseText, framesAfterBase, expectedDigest)` does the same starting from an already decoded ancestor.
- **TV-10** If the chain is empty or starts with a delta, or a frame has an unknown encoding, a payload that is not a `Buffer`, an empty compressed payload or content that does not decode, or the result exceeds the text limit or fails the digest, the call fails with `CorruptContentError` and returns no text.
- **TV-23** If the decoded bytes are not well-formed UTF-8, the call fails with `CorruptContentError` and returns no text, even when they match `expectedDigest`; a decoded text is never repaired with replacement characters.

**Delta-chain admissibility.** The consumer supplies the facts about the base (`depth`, `chainBytes`, `liveDependents`); this package only applies the policy to them.

- **TV-11** `deltaAllowed(base, textBytes, policy?)` is true only when the base has fewer live dependents than the policy allows, the new delta stays within the maximum depth, and rebuilding the new text, counted as `(depth + 2) × textBytes`, stays within the reconstruction cap.
- **TV-12** `acceptDelta(base, { textBytes, deltaBytes, fullBytes? }, policy?)` is true only when the chain's delta bytes stay within the chain factor times the text size, and the delta is either under a quarter of the text or smaller than the full frame. Without `fullBytes` only the first two conditions are applied, so a caller encodes the full frame only after a `false`, and that frame is both the comparison and the fallback.

**Admission.** Constrained by [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants).

- **TV-13** A metered call holds one process-wide permit for its whole duration: every frame, the digest check and the result. Encoding is metered when the text or base exceeds the admission threshold; decoding is metered when any frame is compressed, or when a raw payload or the base exceeds the threshold.
- **TV-14** When every permit is held and the waiting queue is full, a further metered call is refused immediately with `CodecBusyError` and encodes or decodes nothing. Consumers treat it as transient.
- **TV-15** `calculateDigest` and unmetered calls never wait for a permit.

**Module format.**

- **TV-16** Every entry of the package loads both through `require()` from CommonJS consumers ([Document Collections](../../platform/document-collections/REQUIREMENTS.md), [Story Play](../../domain/story-play/REQUIREMENTS.md)) and through `import` from ES-module consumers on Node 24. The `./db` tables and the store's executors use the same Drizzle declarations as `@offscreen/db`, so a consumer's foreign keys to `stored_text` and its queries type-check without casts.

**Public surface.**

- **TV-25** The root entry, `@offscreen/text-versioning`, exports at runtime exactly `CHAIN_POLICY`, `CodecBusyError`, `CorruptContentError`, `MAX_TEXT_BYTES`, `acceptDelta`, `calculateDigest`, `createTextEncoding` and `deltaAllowed`. `createTextEncoding()` gives the `TextEncodingService`; all that a process creates share its one admission limiter. The types `ContentEncoding`, `DeltaBase`, `Frame` and `TextEncodingService` are part of the contract.
- **TV-45** Importing the root entry loads no database module; only `./store` and `./db` import `@offscreen/db` and `drizzle-orm` (inspection).
- **TV-43** `@offscreen/text-versioning/store` exports at runtime exactly `createTextStore`, which gives the `TextStoreService`; the types `PreparedText` and `TextStoreService` are part of the contract.
- **TV-44** `@offscreen/text-versioning/db` exports at runtime exactly `storedText` and `textScope`.

### Stored texts

Constrained by [data integrity](../../../docs/system/data-integrity.md#invariants) and [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#erasure). Every store operation runs on the executor or transaction the caller gives it and opens, commits or rolls back nothing itself.

- **TV-26** A stored text has an id the store mints. It belongs to exactly one scope, an id its consumer names (a story for Story Play, a collection for Document Collections), and its id, scope, digest and size never change.
- **TV-27** A caller of `TextStoreService`'s `putTexts` or `eraseScope` holds, in the same transaction, a lock that serializes every write and erasure of that scope. Story Play's story lock and Document Collections' collection lock are those locks. The store's bounds (TV-29) and its erased check (TV-30) rely on it, and the store takes no lock that serializes writers. (inspection)
- **TV-28** `prepareText(text, base?)` does no database work, so a caller can run it before taking its lock; a caller that learns the delta base only under its lock (Document Collections, after its version check) runs it there. It returns the text's digest, its full frame and, given a base text and that base's id, a delta frame against it. For an invalid or over-limit text or base it throws `RangeError` (TV-5).
- **TV-29** `putTexts` stores each prepared text in its scope, creating the scope if needed, and returns the new ids in input order. It keeps a prepared delta only when the base is a live text of the same scope with the prepared base digest and `deltaAllowed` and `acceptDelta` admit it, counting dependents added earlier in the same call; otherwise it stores the full frame. A write never fails because a delta is refused.
- **TV-30** When the scope is erased, `putTexts` stores every given text already erased, with no frame and no base, and reports the scope as erased.
- **TV-31** `readTexts` gives each requested id of the scope exactly one state: `present` with the exact text, which may be empty; `erased`; `missing` when the scope holds no text of that id, including an id of another scope; or `corrupt` when its chain is broken, starts with a delta, is longer than 33 rows or does not decode to its digest (TV-10, TV-23). It never returns a partial or repaired text. When codec capacity is exhausted it throws `CodecBusyError` and returns nothing.
- **TV-32** `readTexts` follows every chain the store has ever admitted: up to 32 deltas above a root, the deepest the chain policy allows now or allowed earlier.
- **TV-33** `findLiveTextsByDigest` gives, for each digest, the live text of the scope with that digest that was stored first (by creation, then id), and nothing for a digest with no live text.
- **TV-34** `isScopeErased` reports whether the scope is erased. A scope never written is not erased.
- **TV-35** `eraseScope` marks the scope erased, creating it if needed, then removes the frame and base of every text in it; id, scope, digest, size and the erased state remain. Erasing an erased scope succeeds and changes nothing. It does no codec work.

## Services

Text Versioning is these two services ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). A statement no row names holds for the package as a whole.

| Service               | Responsible for                                                                                              | Statements                                                | May call              | Not its job               |
| --------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- | --------------------- | ------------------------- |
| `TextEncodingService` | Compressing a text, making a delta against another, decoding and verifying a chain, within the memory permit | TV-1 to TV-3, TV-6 to TV-10, TV-13 to TV-15, TV-21, TV-23 | none                  | Storing anything          |
| `TextStoreService`    | Storing, reading and erasing the texts of one scope                                                          | TV-26, TV-28 to TV-35, TV-42                              | `TextEncodingService` | Locking the scope (TV-27) |

Whole package: TV-4, TV-5, TV-11, TV-12, TV-16 to TV-20, TV-22, TV-24, TV-25, TV-27, TV-36 to TV-41 and TV-43 to TV-45.

## Files

Text Versioning is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list)).

| Folder      | Holds                                                                 | May import from |
| ----------- | --------------------------------------------------------------------- | --------------- |
| `./`        | The root entry and the codec's wiring                                 | `encoding/`     |
| `public/`   | The entry that has no folder of its own                               | `store/`        |
| `encoding/` | Frames: digest, compression, decoding, chain policy, the permit       | none            |
| `store/`    | Stored texts in PostgreSQL, built on the root codec, and their wiring | `./`            |

| File                                | Its job                                                                                             | Must not hold                                                                         |
| ----------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `index.ts`                          | The root export (TV-25)                                                                             | Anything that loads a database module, which is `public/store.index.ts`               |
| `public/store.index.ts`             | The `./store` export (TV-43)                                                                        | Wiring, which is `store/text-store.module.ts`                                         |
| `text-encoding.module.ts`           | `createTextEncoding`, and the one encoding service, so one permit limiter, of the process           | The store's wiring, which is `store/text-store.module.ts`: the root loads no database |
| `encoding/text-encoding.service.ts` | `TextEncodingService`: the zstd calls, chain replay and the permit queue                            | Which frames are metered or acceptable, which are the rules files                     |
| `encoding/content.rules.ts`         | Whether a text is valid, its UTF-8 length and its digest (TV-4, TV-5)                               | Compression settings, which are `encoding/compression.rules.ts`                       |
| `encoding/compression.rules.ts`     | The zstd settings of a full frame, a delta and a decode (TV-21)                                     | The zstd calls, which are the service                                                 |
| `encoding/frame.rules.ts`           | Whether a stored frame can be decompressed, and whether a reconstruction is metered (TV-10, TV-13)  | Delta admissibility, which is `encoding/chain-policy.rules.ts`                        |
| `encoding/chain-policy.rules.ts`    | `CHAIN_POLICY`, `deltaAllowed` and `acceptDelta` (TV-11, TV-12)                                     | Which base a text has, which the consumer decides                                     |
| `encoding/frame.types.ts`           | The frame, the text limit and the admission limits                                                  | The chain policy, which is `encoding/chain-policy.rules.ts`                           |
| `encoding/encoding.errors.ts`       | `CorruptContentError` and `CodecBusyError`                                                          | When they are thrown, which is the service and `encoding/frame.rules.ts`              |
| `store/text-store.service.ts`       | `TextStoreService`: preparing, storing, reading and erasing texts                                   | SQL, which is `store/stored-text.repository.ts`                                       |
| `store/stored-text.repository.ts`   | Every statement on the two tables, the recursive chain read included                                | Whether a delta is kept or a chain is readable, which is `store/chain.rules.ts`       |
| `store/chain.rules.ts`              | Whether a prepared delta is kept, and what a chain's rows say before decoding (TV-29, TV-31)        | Decoding, which is `store/text-store.service.ts`                                      |
| `store/stored-row.mapper.ts`        | Prepared texts to rows, and result rows to base facts and chains                                    | The decision which row to write, which is the service                                 |
| `store/read-memo.state.ts`          | The decoded texts one `readTexts` call keeps, within its byte bound (TV-42)                         | Reading or decoding, which is the service                                             |
| `store/store.types.ts`              | The shapes the store's operations take, read and give, and the longest chain a read follows (TV-42) | Table declarations, which are `store/stored-text.table.ts`                            |
| `store/text-store.module.ts`        | `createTextStore`                                                                                   | The encoding's instance, which is `text-encoding.module.ts`                           |
| `store/stored-text.table.ts`        | The two tables, also the `./db` export (TV-44)                                                      | Grants and triggers, which are the migrations of `@offscreen/db`                      |

## Owned data

The store is the authority for scopes and stored texts. The schema is `src/store/stored-text.table.ts` and the migrations of [`@offscreen/db`](../db/REQUIREMENTS.md).

- **TV-36** Every delta base, and every consumer reference to a stored text, is a foreign key that includes the scope, so PostgreSQL refuses a reference to a text of another scope.
- **TV-37** PostgreSQL admits only these changes, whichever role issues them. A live text may become erased (frame and base removed, every other column unchanged). An erased text admits no change. A scope's erased mark is set once and never cleared. A live text is never inserted into an erased scope, even by a writer that holds no lock.
- **TV-38** The application runtime role cannot delete or truncate scopes or stored texts.
- **TV-39** Scopes and stored texts are kept for their consumer's lifetime. Nothing is deleted; erasure follows [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#erasure). (inspection)

## Invariants

- **TV-17** A returned text is exactly the text that was encoded: decoding never returns a text that failed digest verification, and never a partial text.
- **TV-18** The codec performs no I/O and holds no state other than the admission limiter (inspection).
- **TV-40** Erasure is never undone. No operation revives an erased text, gives its id to another text or returns its text, and digest reuse (TV-33) never returns it.
- **TV-41** Nothing crosses a scope. No delta base, digest reuse or read reaches a text of another scope.
- **TV-19** Changing the chain policy, the admission policy or the encoder's compression settings never changes the frame format and never makes a stored frame undecodable.
- **TV-24** An encoding name, once written, keeps its meaning: a different payload format takes a new name, and decoding keeps accepting every name ever written.

## Bounds

- **TV-20** **Limit:** a text is at most `MAX_TEXT_BYTES`, 8 MiB of UTF-8, on encoding and on decoding. It is at least the largest text a consumer stores: a document body ([DC-84](../../platform/document-collections/REQUIREMENTS.md#bounds)) and a working file in [Story Play](../../domain/story-play/REQUIREMENTS.md#bounds), both 8 MiB.
- **TV-21** **Limit:** decoding never uses a window larger than 128 MiB (2^27). A frame that requires more fails as corrupt instead of allocating.
- **Policy:** maximum chain depth, reconstruction cap, chain factor and dependents per base: `CHAIN_POLICY` in [`src/encoding/chain-policy.rules.ts`](src/encoding/chain-policy.rules.ts). A consumer may pass its own policy.
- **Policy:** admission threshold, permits and queue length: `DEFAULT_ADMISSION` in [`src/encoding/frame.types.ts`](src/encoding/frame.types.ts).
- **TV-42** **Limit:** `readTexts` reads at most 33 rows per chain and holds at most 64 MiB of decoded ancestors per call, and the number of database statements it issues does not grow with the number of ids.

## Best effort

- **TV-22** A delta is attempted to be much smaller than the full text when the base and the text share content. A poor delta is permitted: `acceptDelta` lets the consumer store a full frame instead, and delta size never affects correctness.

## Not required

- Deciding which earlier text is a delta's base or is reused, what a text means, who may read it, and how writers of a scope are serialized: the consumers ([Document Collections](../../platform/document-collections/REQUIREMENTS.md), [Story Play](../../domain/story-play/REQUIREMENTS.md)).
- Authorization, and any I/O in the codec entry.
- When erasure may happen, and erasing one text while others stay: no consumer needs it yet. Its mechanism is recorded with [DC-66](../../platform/document-collections/REQUIREMENTS.md), which will use it.
- Derived copies of stored text, such as search projections: their owners keep them and dispose of them ([DC-67](../../platform/document-collections/REQUIREMENTS.md#invariants)).
- Byte-identical frames for the same input across versions or settings. A stored text is identified by its id and checked by its digest, never by its payload bytes.
- Bounding memory the caller holds (texts, frames, results), the inputs of waiting callers, unmetered calls, or a caller's operation that makes several codec calls. Such an operation takes a permit per call and can be refused partway through; the consumer bounds it.
